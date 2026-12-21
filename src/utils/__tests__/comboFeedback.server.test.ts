/** @jest-environment node */
import type { IncomingMessage } from "node:http";
import { Readable } from "node:stream";
import type { GetServerSidePropsContext } from "next";
import { getServerSideProps } from "@/pages/combo/feedback";
import { LIMITS } from "@/components/comboChecker/comboFeedbackLimits";
import {
  MIN_FILL_MS,
  allowSubmission,
  clientAddress,
  createIssue,
  discordMessage,
  feedbackIssue,
  feedbackValues,
  looksAutomated,
  newIssueUrl,
  postToDiscord,
  readForm,
  resetRateLimits,
  submitFeedback,
  validationError,
  type FeedbackValues,
} from "../comboFeedback.server";

const NOW = 1_800_000_000_000;

const values = (overrides: Partial<FeedbackValues> = {}): FeedbackValues => ({
  name: "",
  contact: "",
  message: "MDMA and SSRIs should be rated higher.",
  first: "",
  second: "",
  ...overrides,
});

const form = (fields: Record<string, string>) => new URLSearchParams(fields);

// A form as a person sends it: honeypot empty, page loaded a minute ago.
const humanForm = (fields: Record<string, string> = {}) =>
  form({
    started: String(NOW - 60_000),
    website: "",
    message: "MDMA and SSRIs should be rated higher.",
    ...fields,
  });

function request(
  body: string,
  headers: Record<string, string | string[]> = {
    "content-type": "application/x-www-form-urlencoded",
  },
  method = "POST",
): IncomingMessage {
  const stream = Readable.from([
    Buffer.from(body),
  ]) as unknown as IncomingMessage;
  Object.assign(stream, {
    headers,
    method,
    socket: { remoteAddress: "203.0.113.9" },
  });
  return stream;
}

const github = (
  status = 201,
  data: unknown = {
    number: 42,
    html_url: "https://github.com/TripSit/drugs/issues/42",
  },
) =>
  jest.fn(
    async () => new Response(JSON.stringify(data), { status }),
  ) as unknown as typeof fetch;

const WEBHOOK = "https://discord.com/api/webhooks/1/abc";

// GitHub answers with `githubStatus` (as `github` does), the webhook with `discordStatus`.
const both = (githubStatus = 201, discordStatus = 200) =>
  jest.fn(async (url: string | URL) =>
    String(url).startsWith(WEBHOOK)
      ? new Response("{}", { status: discordStatus })
      : github(githubStatus)(String(url)),
  ) as unknown as typeof fetch;

// The message a fetch mock was asked to post to Discord.
const posted = (fetchImpl: typeof fetch) => {
  const call = jest
    .mocked(fetchImpl)
    .mock.calls.find(([url]) => String(url).startsWith(WEBHOOK));
  return call ? JSON.parse(String(call[1]?.body)) : undefined;
};

beforeEach(() => resetRateLimits());

describe("the form's values", () => {
  it("are tidied, and substances off the chart are dropped", () => {
    expect(
      feedbackValues(
        form({
          name: "  Sam\u0007 ",
          contact: "sam#1234",
          message: "line one\r\nline\ttwo\u0000",
          first: "MDMA",
          second: "pregabalin",
        }),
      ),
    ).toEqual({
      name: "Sam",
      contact: "sam#1234",
      message: "line one\nline\ttwo",
      first: "mdma",
      second: "",
    });
    expect(feedbackValues(form({}))).toEqual(values({ message: "" }));
  });

  it.each([
    [values({ message: "too short" }), "missing-message"],
    [values({ message: "x".repeat(LIMITS.message + 1) }), "too-long"],
    [values({ name: "x".repeat(LIMITS.name + 1) }), "too-long"],
    [values({ contact: "x".repeat(LIMITS.contact + 1) }), "too-long"],
    [values({ first: "mdma", second: "mdma" }), "same-substance"],
    [values({ first: "mdma", second: "ssris" }), null],
    [values(), null],
  ])("checks %o", (input, error) => {
    expect(validationError(input)).toBe(error);
  });
});

describe("bot checks", () => {
  it.each([
    ["a filled-in honeypot", { website: "spam.example" }, true],
    ["no start time", { started: "" }, true],
    ["a start time that isn't a number", { started: "soon" }, true],
    [
      "a form sent too quickly",
      { started: String(NOW - MIN_FILL_MS + 1) },
      true,
    ],
    [
      "a form from yesterday",
      { started: String(NOW - 25 * 60 * 60 * 1000) },
      true,
    ],
    ["a person", {}, false],
  ])("treats %s as automated: %s", (_case, fields, automated) => {
    expect(looksAutomated(humanForm(fields), NOW)).toBe(automated);
  });
});

describe("rate limits", () => {
  it("allows five an hour from one address", () => {
    for (let i = 0; i < 5; i += 1) {
      expect(allowSubmission("198.51.100.1", NOW + i)).toBe(true);
    }
    expect(allowSubmission("198.51.100.1", NOW + 10)).toBe(false);
    expect(allowSubmission("198.51.100.2", NOW + 10)).toBe(true);
    // An hour later the first address may send again.
    expect(allowSubmission("198.51.100.1", NOW + 60 * 60 * 1000 + 5)).toBe(
      true,
    );
  });

  it("allows thirty an hour from everyone together", () => {
    for (let i = 0; i < 30; i += 1) {
      expect(allowSubmission(`192.0.2.${i}`, NOW)).toBe(true);
    }
    expect(allowSubmission("192.0.2.200", NOW)).toBe(false);
  });
});

describe("the request", () => {
  it.each([
    [
      { "cf-connecting-ip": "198.51.100.7", "x-forwarded-for": "192.0.2.250" },
      "198.51.100.7",
    ],
    [{ "x-forwarded-for": "198.51.100.8, 192.0.2.250" }, "198.51.100.8"],
    [{ "x-forwarded-for": ["198.51.100.9", "192.0.2.251"] }, "198.51.100.9"],
    [{}, "203.0.113.9"],
  ])("takes the client's address from %o", (headers, address) => {
    expect(clientAddress(request("", headers))).toBe(address);
  });

  it("falls back to a placeholder address when there's nothing to go on", () => {
    const req = request("", {});
    Object.assign(req, { socket: {} });
    expect(clientAddress(req)).toBe("unknown");
  });

  it("reads a urlencoded form", async () => {
    const fields = await readForm(request("message=hello+there&name=Sam"));
    expect(fields?.get("message")).toBe("hello there");
    expect(fields?.get("name")).toBe("Sam");
  });

  it("reads a form sent in string chunks", async () => {
    const req = Readable.from(["message=", "hi"]) as unknown as IncomingMessage;
    Object.assign(req, {
      headers: {
        "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
      },
    });
    expect((await readForm(req))?.get("message")).toBe("hi");
  });

  it("refuses other content types and oversized bodies", async () => {
    expect(
      await readForm(request("{}", { "content-type": "application/json" })),
    ).toBeNull();
    expect(await readForm(request("", {}))).toBeNull();
    expect(
      await readForm(request(`message=${"x".repeat(LIMITS.bodyBytes)}`)),
    ).toBeNull();
  });
});

describe("the issue", () => {
  it("names the pair and its current rating", () => {
    const issue = feedbackIssue(
      values({
        first: "mdma",
        second: "ssris",
        name: "Sam",
        contact: "sam@example.org",
      }),
    );
    expect(issue.title).toBe("Combo feedback: MDMA + SSRIs");
    expect(issue.labels).toEqual(["combination"]);
    expect(issue.body).toContain(
      "**Combination:** MDMA + SSRIs (currently rated Low Risk & Decrease)",
    );
    expect(issue.body).toContain("**From:** Sam");
    // No one on GitHub gets notified by an @ in someone's contact details.
    expect(issue.body).toContain("**Contact:** sam@⁠example.org");
    expect(issue.body).toContain("> MDMA and SSRIs should be rated higher.");
  });

  it("uses the start of the message as the title when no pair is given", () => {
    const issue = feedbackIssue(
      values({
        message: `@everyone ${"a".repeat(80)}\n\nsecond paragraph`,
        first: "mdma",
      }),
    );
    expect(issue.title).toMatch(/^Combo feedback: @⁠everyone a+…$/);
    expect(issue.title.length).toBeLessThan(80);
    expect(issue.body).toContain("**Combination:** MDMA\n");
    expect(issue.body).toContain("**From:** Anonymous");
    expect(issue.body).toContain("**Contact:** None given");
    expect(issue.body).toContain(">\n> second paragraph");
  });

  it("keeps a short first line whole and says when no combination is given", () => {
    const issue = feedbackIssue(values({ message: "Add 2C-B + MDMA please" }));
    expect(issue.title).toBe("Combo feedback: Add 2C-B + MDMA please");
    expect(issue.body).toContain("**Combination:** Not given");
  });

  it("can be filled in on GitHub's new-issue page", () => {
    const url = new URL(
      newIssueUrl(feedbackIssue(values({ first: "mdma", second: "ssris" }))),
    );
    expect(url.origin + url.pathname).toBe(
      "https://github.com/TripSit/drugs/issues/new",
    );
    expect(url.searchParams.get("title")).toBe("Combo feedback: MDMA + SSRIs");
    expect(url.searchParams.get("labels")).toBe("combination");
  });

  it("is posted to the drug database with the token", async () => {
    const fetchImpl = github();
    const issue = feedbackIssue(values());
    await expect(
      createIssue(issue, "secret-token", fetchImpl),
    ).resolves.toEqual({
      number: 42,
      url: "https://github.com/TripSit/drugs/issues/42",
    });
    const [url, init] = jest.mocked(fetchImpl).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://api.github.com/repos/TripSit/drugs/issues");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer secret-token",
    );
    expect(JSON.parse(String(init.body))).toEqual(issue);
  });

  it("fails when GitHub refuses or answers oddly", async () => {
    const issue = feedbackIssue(values());
    await expect(
      createIssue(issue, "t", github(401, { message: "Bad credentials" })),
    ).rejects.toThrow("401");
    await expect(
      createIssue(issue, "t", github(201, { id: 1 })),
    ).rejects.toThrow("no issue number");
  });
});

describe("the Discord post", () => {
  const pair = values({
    name: "@everyone",
    contact: "sam#1",
    first: "mdma",
    second: "ssris",
  });

  it("links the issue and pings nobody", () => {
    const message = discordMessage(pair, feedbackIssue(pair), {
      number: 42,
      url: "https://github.com/TripSit/drugs/issues/42",
    });
    expect(message.allowed_mentions).toEqual({ parse: [] });
    expect(message.embeds[0]).toMatchObject({
      title: "Combo feedback: MDMA + SSRIs",
      url: "https://github.com/TripSit/drugs/issues/42",
      description: "MDMA and SSRIs should be rated higher.",
    });
    expect(message.embeds[0].fields).toEqual([
      {
        name: "Combination",
        value: expect.stringMatching(/^MDMA \+ SSRIs \(currently rated /),
      },
      { name: "From", value: "@everyone", inline: true },
      { name: "Contact", value: "sam#1", inline: true },
      {
        name: "GitHub issue",
        value: "[#42](https://github.com/TripSit/drugs/issues/42)",
      },
    ]);
  });

  it("says when there's no issue, name or contact", () => {
    const message = discordMessage(values(), feedbackIssue(values()), null);
    expect(message.embeds[0].url).toBeUndefined();
    expect(message.embeds[0].fields.map((field) => field.value)).toEqual([
      "Not given",
      "Anonymous",
      "None given",
      "Not filed",
    ]);
  });

  it("is posted to the webhook, which confirms it", async () => {
    const fetchImpl = both();
    const message = discordMessage(values(), feedbackIssue(values()), null);
    await postToDiscord(message, `${WEBHOOK}?thread_id=7`, fetchImpl);
    const [url, init] = jest.mocked(fetchImpl).mock.calls[0];
    expect(String(url)).toBe(`${WEBHOOK}?thread_id=7&wait=true`);
    expect(init?.method).toBe("POST");
    expect(posted(fetchImpl)).toEqual(message);
    await expect(
      postToDiscord(message, WEBHOOK, both(201, 404)),
    ).rejects.toThrow("404");
  });
});

describe("a submission", () => {
  // An empty token or webhook means "not configured", as an unset variable does.
  const send = (
    fields: URLSearchParams,
    token = "t",
    fetchImpl = github(),
    webhookUrl = "",
  ) =>
    submitFeedback(fields, {
      address: "198.51.100.1",
      now: NOW,
      token,
      webhookUrl,
      fetchImpl,
    });

  it("files the issue", async () => {
    await expect(send(humanForm())).resolves.toEqual({
      kind: "sent",
      issue: { number: 42, url: "https://github.com/TripSit/drugs/issues/42" },
    });
  });

  it("quietly drops a bot's", async () => {
    const fetchImpl = github();
    await expect(
      send(humanForm({ website: "x" }), "t", fetchImpl),
    ).resolves.toEqual({
      kind: "sent",
      issue: null,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends back a problem the person can fix", async () => {
    await expect(send(humanForm({ message: "short" }))).resolves.toEqual({
      kind: "error",
      error: "missing-message",
      fallbackUrl: null,
    });
  });

  it("offers GitHub instead when it can't post", async () => {
    const noToken = await send(humanForm(), "");
    expect(noToken).toMatchObject({ kind: "error", error: "not-configured" });
    expect(noToken.kind === "error" && noToken.fallbackUrl).toMatch(
      /^https:\/\/github\.com\/TripSit\/drugs\/issues\/new\?/,
    );

    jest.spyOn(console, "error").mockImplementation(() => {});
    const failed = await send(humanForm(), "t", github(500, {}));
    expect(failed).toMatchObject({ kind: "error", error: "send-failed" });
    const bothFailed = await send(humanForm(), "t", both(500, 500), WEBHOOK);
    expect(bothFailed).toMatchObject({ kind: "error", error: "send-failed" });

    for (let i = 0; i < 3; i += 1) await send(humanForm());
    expect(await send(humanForm())).toMatchObject({
      kind: "error",
      error: "rate-limited",
    });
  });
});

describe("a submission with the Discord webhook", () => {
  const send = (token: string, fetchImpl: typeof fetch) =>
    submitFeedback(humanForm({ first: "mdma", second: "ssris" }), {
      address: "198.51.100.1",
      now: NOW,
      token,
      webhookUrl: WEBHOOK,
      fetchImpl,
    });
  const issue42 = {
    number: 42,
    url: "https://github.com/TripSit/drugs/issues/42",
  };

  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it("files the issue, then posts it to Discord with its link", async () => {
    const fetchImpl = both();
    await expect(send("t", fetchImpl)).resolves.toEqual({
      kind: "sent",
      issue: issue42,
    });
    expect(posted(fetchImpl).embeds[0].url).toBe(issue42.url);
  });

  it("is sent with Discord alone, and says no issue was filed", async () => {
    const noToken = both();
    await expect(send("", noToken)).resolves.toEqual({
      kind: "sent",
      issue: null,
    });
    expect(noToken).toHaveBeenCalledTimes(1);

    const githubDown = both(500);
    await expect(send("t", githubDown)).resolves.toEqual({
      kind: "sent",
      issue: null,
    });
    expect(posted(githubDown).embeds[0].fields.at(-1).value).toBe("Not filed");
  });

  it("is sent when the issue was filed but Discord failed", async () => {
    await expect(send("t", both(201, 500))).resolves.toEqual({
      kind: "sent",
      issue: issue42,
    });
    expect(console.error).toHaveBeenCalledWith(
      "Combo feedback: couldn't post to Discord",
      expect.any(Error),
    );
  });
});

describe("the page", () => {
  const context = (req: IncomingMessage, query: Record<string, string> = {}) =>
    ({
      req,
      res: {},
      query,
      resolvedUrl: "/combo/feedback",
    }) as unknown as GetServerSidePropsContext;
  const get = (query: Record<string, string> = {}) =>
    getServerSideProps(context(request("", {}, "GET"), query));

  afterEach(() => {
    delete process.env.COMBO_FEEDBACK_GITHUB_TOKEN;
    delete process.env.COMBO_FEEDBACK_DISCORD_WEBHOOK_URL;
    jest.restoreAllMocks();
  });

  it("fills in the pair from a pair page's link, and lists the chart's substances", async () => {
    const result = await get({ first: "mdma", second: "ssris" });
    expect(result).toMatchObject({
      props: {
        status: "form",
        values: { first: "mdma", second: "ssris", message: "" },
      },
    });
    const props = (
      result as {
        props: { options: { slug: string; name: string }[]; started: number };
      }
    ).props;
    expect(props.options).toContainEqual({ slug: "ghb-gbl", name: "GHB/GBL" });
    expect(props.started).toBeGreaterThan(0);
  });

  it("thanks the sender, with the issue number if there is one", async () => {
    await expect(get({ sent: "42" })).resolves.toMatchObject({
      props: { status: "sent", issueNumber: 42 },
    });
    await expect(get({ sent: "0" })).resolves.toMatchObject({
      props: { status: "sent", issueNumber: null },
    });
  });

  it("files a posted form and redirects, so a reload doesn't send it again", async () => {
    process.env.COMBO_FEEDBACK_GITHUB_TOKEN = "t";
    jest.spyOn(globalThis, "fetch").mockImplementation(github());
    const body = humanForm({ started: String(Date.now() - 60_000) }).toString();
    await expect(getServerSideProps(context(request(body)))).resolves.toEqual({
      redirect: { destination: "/combo/feedback?sent=42", statusCode: 303 },
    });
  });

  it("posts to Discord when only the webhook is set", async () => {
    process.env.COMBO_FEEDBACK_DISCORD_WEBHOOK_URL = WEBHOOK;
    const fetchImpl = both();
    jest.spyOn(globalThis, "fetch").mockImplementation(fetchImpl);
    const body = humanForm({ started: String(Date.now() - 60_000) }).toString();
    await expect(getServerSideProps(context(request(body)))).resolves.toEqual({
      redirect: { destination: "/combo/feedback?sent=0", statusCode: 303 },
    });
    expect(posted(fetchImpl).embeds[0].fields.at(-1).value).toBe("Not filed");
  });

  it("sends a bot to the same thank-you page, without an issue", async () => {
    const body = humanForm({ website: "spam.example" }).toString();
    await expect(getServerSideProps(context(request(body)))).resolves.toEqual({
      redirect: { destination: "/combo/feedback?sent=0", statusCode: 303 },
    });
  });

  it("ignores a repeated or missing pair in the address", async () => {
    const result = await getServerSideProps(
      context(request("", {}, "GET"), {
        first: ["mdma", "lsd"],
      } as unknown as Record<string, string>),
    );
    expect(result).toMatchObject({
      props: { status: "form", values: { first: "", second: "" } },
    });
  });

  it("shows the form again, filled in, when something's wrong", async () => {
    const body = humanForm({
      started: String(Date.now() - 60_000),
      name: "Sam",
    }).toString();
    await expect(
      getServerSideProps(context(request(body))),
    ).resolves.toMatchObject({
      props: {
        status: "error",
        error: "not-configured",
        values: { name: "Sam" },
      },
    });
  });

  it("refuses a body it can't read", async () => {
    await expect(
      getServerSideProps(
        context(request("{}", { "content-type": "application/json" })),
      ),
    ).resolves.toMatchObject({ props: { status: "error", error: "too-long" } });
  });
});
