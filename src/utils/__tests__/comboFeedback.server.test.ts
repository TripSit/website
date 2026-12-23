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
  feedbackIssue,
  feedbackValues,
  fromAnotherSite,
  looksAutomated,
  newIssueUrl,
  passedHumanCheck,
  rateKey,
  readForm,
  resetRateLimits,
  submitFeedback,
  validationError,
  type FeedbackValues,
} from "../comboFeedback.server";
import { feedbackEnabled } from "../comboFeedbackSwitch.server";

jest.mock("../comboFeedbackSwitch.server", () => ({
  feedbackEnabled: jest.fn(async () => true),
}));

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

  it("keeps the name and contact on one line each", () => {
    expect(
      feedbackValues(
        form({ name: "Sam\n\n<!--", contact: "a\tb\r\nc", message: "x\ny" }),
      ),
    ).toMatchObject({ name: "Sam <!--", contact: "a b c", message: "x\ny" });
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

  it.each([
    [{ "sec-fetch-site": "same-origin" }, false],
    [{ "sec-fetch-site": "none" }, false],
    [{ "sec-fetch-site": "same-site" }, true],
    [{ "sec-fetch-site": "cross-site" }, true],
    [{ origin: "https://tripsit.me", host: "tripsit.me" }, false],
    [{ origin: "https://evil.example", host: "tripsit.me" }, true],
    [{ origin: "null", host: "tripsit.me" }, true],
    [{}, false],
  ])("says whether %o was posted from another site: %s", (headers, other) => {
    expect(fromAnotherSite(request("", headers))).toBe(other);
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

  it("counts an IPv6 visitor's whole /64 as one address", () => {
    for (let i = 1; i <= 5; i += 1) {
      expect(allowSubmission(`2001:db8:1:2::${i}`, NOW)).toBe(true);
    }
    expect(allowSubmission("2001:db8:1:2:ffff::9", NOW)).toBe(false);
    expect(allowSubmission("2001:db8:1:3::1", NOW)).toBe(true);
  });

  it.each([
    ["203.0.113.9", "203.0.113.9"],
    // Documentation-range addresses; the rule doesn't recognise the IPv4-mapped form.
    // eslint-disable-next-line sonarjs/no-hardcoded-ip
    ["::ffff:203.0.113.9", "203.0.113.9"],
    ["2001:db8:0:0:1::A", "2001:db8:0:0::/64"],
    ["2001:db8::1", "2001:db8:0:0::/64"],
    ["2001:db8::", "2001:db8:0:0::/64"],
    ["2001:db8:0001:0002::6", "2001:db8:1:2::/64"],
    ["unknown", "unknown"],
  ])("keys %s as %s", (address, key) => {
    expect(rateKey(address)).toBe(key);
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
    expect(issue.body).toContain(
      "```text\nFrom: Sam\nContact: sam@example.org\n\nMDMA and SSRIs should be rated higher.\n```",
    );
  });

  it("keeps what the sender wrote inert, inside a fence it can't close", () => {
    const attack =
      "&#64;octocat nodejs/node#1 https://github.com/nodejs/node/issues/2\n" +
      "````\n<!-- ![x](https://example.org/x.png)";
    const issue = feedbackIssue(values({ message: attack }));
    const [before, inside, after] = issue.body.split(/^`````(?:text)?$/m);
    expect(inside).toContain(attack);
    expect(`${before}${after}`).not.toMatch(/octocat|nodejs|<!--|example\.org/);
  });

  it("wraps long lines, which GitHub wouldn't wrap in a code block", () => {
    const message = Array.from({ length: 60 }, (_, i) => `word${i}`).join(" ");
    const issue = feedbackIssue(values({ message }));
    const inside = issue.body.split(/^```(?:text)?$/m)[1];
    expect(inside.split("\n").every((line) => line.length <= 80)).toBe(true);
    expect(issue.body.replaceAll("\n", " ")).toContain(message);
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
    expect(issue.body).toContain("From: Anonymous\nContact: None given");
    expect(issue.body).toContain("\n\nsecond paragraph\n```");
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

// Cloudflare's siteverify answers with `verdict`; GitHub as `github` does.
const withTurnstile = (
  verdict: unknown = { success: true, action: "combo-feedback" },
) =>
  jest.fn(async (url: string | URL) =>
    String(url).startsWith("https://challenges.cloudflare.com/")
      ? new Response(JSON.stringify(verdict))
      : github()(String(url)),
  ) as unknown as typeof fetch;

describe("the human check", () => {
  it("asks Cloudflare, and wants this form's action", async () => {
    const fetchImpl = withTurnstile();
    await expect(passedHumanCheck("tok", "secret", fetchImpl)).resolves.toBe(
      true,
    );
    const [url, init] = jest.mocked(fetchImpl).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    );
    expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({
      secret: "secret",
      response: "tok",
    });
  });

  it.each([
    ["a failed check", { success: false }],
    ["a token from another page", { success: true, action: "webchat" }],
    ["a token with no action", { success: true }],
  ])("refuses %s", async (_case, verdict) => {
    await expect(
      passedHumanCheck("tok", "s", withTurnstile(verdict)),
    ).resolves.toBe(false);
  });

  it("accepts Cloudflare's test keys, which send no action", async () => {
    // What siteverify returns for the always-pass test secret.
    const verdict = {
      success: true,
      hostname: "example.com",
      metadata: { result_with_testing_key: true },
    };
    await expect(
      passedHumanCheck("XXXX.DUMMY.TOKEN.XXXX", "s", withTurnstile(verdict)),
    ).resolves.toBe(true);
  });

  it("refuses a missing or oversized token without asking", async () => {
    const fetchImpl = withTurnstile();
    await expect(passedHumanCheck("", "s", fetchImpl)).resolves.toBe(false);
    await expect(
      passedHumanCheck("x".repeat(2049), "s", fetchImpl),
    ).resolves.toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("refuses when Cloudflare can't be reached", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    const down = jest.fn(async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    await expect(passedHumanCheck("tok", "s", down)).resolves.toBe(false);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it("is needed for every submission once it's switched on", async () => {
    const send = (fields: URLSearchParams, fetchImpl: typeof fetch) =>
      submitFeedback(fields, {
        address: "198.51.100.1",
        now: NOW,
        token: "t",
        turnstileSecret: "s",
        fetchImpl,
      });
    const unticked = await send(humanForm(), withTurnstile());
    expect(unticked).toMatchObject({ kind: "error", error: "not-verified" });
    expect(unticked.kind === "error" && unticked.fallbackUrl).toMatch(
      /^https:\/\/github\.com\//,
    );
    await expect(
      send(humanForm({ "cf-turnstile-response": "tok" }), withTurnstile()),
    ).resolves.toEqual({
      kind: "sent",
      issue: { number: 42, url: "https://github.com/TripSit/drugs/issues/42" },
    });
  });
});

describe("a submission", () => {
  // An empty token string means "not configured", as an unset variable does.
  const send = (fields: URLSearchParams, token = "t", fetchImpl = github()) =>
    submitFeedback(fields, {
      address: "198.51.100.1",
      now: NOW,
      token,
      fetchImpl,
    });

  it("files the issue", async () => {
    await expect(send(humanForm())).resolves.toEqual({
      kind: "sent",
      issue: { number: 42, url: "https://github.com/TripSit/drugs/issues/42" },
    });
  });

  it("quietly drops one posted from another site", async () => {
    const fetchImpl = github();
    await expect(
      submitFeedback(humanForm(), {
        address: "198.51.100.1",
        now: NOW,
        token: "t",
        crossSite: true,
        fetchImpl,
      }),
    ).resolves.toEqual({ kind: "sent", issue: null });
    expect(fetchImpl).not.toHaveBeenCalled();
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
    expect(failed).toMatchObject({ kind: "error", error: "github-failed" });

    for (let i = 0; i < 4; i += 1) await send(humanForm());
    expect(await send(humanForm())).toMatchObject({
      kind: "error",
      error: "rate-limited",
    });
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
    delete process.env.TURNSTILE_SITE_KEY;
    delete process.env.TURNSTILE_SECRET_KEY;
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

  it("drops a form another site posted, without telling it", async () => {
    process.env.COMBO_FEEDBACK_GITHUB_TOKEN = "t";
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(github());
    const body = humanForm({ started: String(Date.now() - 60_000) }).toString();
    const req = request(body, {
      "content-type": "application/x-www-form-urlencoded",
      "sec-fetch-site": "cross-site",
    });
    await expect(getServerSideProps(context(req))).resolves.toEqual({
      redirect: { destination: "/combo/feedback?sent=0", statusCode: 303 },
    });
    expect(fetchSpy).not.toHaveBeenCalled();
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

  it("shows the human check only when both Turnstile keys are set", async () => {
    process.env.TURNSTILE_SITE_KEY = "site-key";
    await expect(get()).resolves.toMatchObject({
      props: { humanCheckKey: null },
    });
    process.env.TURNSTILE_SECRET_KEY = "secret-key";
    await expect(get()).resolves.toMatchObject({
      props: { humanCheckKey: "site-key" },
    });
  });

  it("refuses a form sent without the human check, keeping what was typed", async () => {
    process.env.COMBO_FEEDBACK_GITHUB_TOKEN = "t";
    process.env.TURNSTILE_SITE_KEY = "site-key";
    process.env.TURNSTILE_SECRET_KEY = "secret-key";
    const fetchSpy = jest.spyOn(globalThis, "fetch");
    const body = humanForm({
      started: String(Date.now() - 60_000),
      name: "Sam",
    }).toString();
    await expect(
      getServerSideProps(context(request(body))),
    ).resolves.toMatchObject({
      props: {
        status: "error",
        error: "not-verified",
        values: { name: "Sam" },
        humanCheckKey: "site-key",
      },
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("shows no form, and files nothing, while the team has it switched off", async () => {
    process.env.COMBO_FEEDBACK_GITHUB_TOKEN = "t";
    const fetchSpy = jest.spyOn(globalThis, "fetch");
    jest.mocked(feedbackEnabled).mockResolvedValueOnce(false);
    await expect(get()).resolves.toMatchObject({ props: { status: "closed" } });

    jest.mocked(feedbackEnabled).mockResolvedValueOnce(false);
    const body = humanForm({
      started: String(Date.now() - 60_000),
      name: "Sam",
    }).toString();
    await expect(
      getServerSideProps(context(request(body))),
    ).resolves.toMatchObject({
      props: {
        status: "error",
        error: "closed",
        values: { name: "Sam" },
        fallbackUrl: expect.stringContaining("github.com/TripSit/drugs"),
      },
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refuses a body it can't read", async () => {
    await expect(
      getServerSideProps(
        context(request("{}", { "content-type": "application/json" })),
      ),
    ).resolves.toMatchObject({ props: { status: "error", error: "too-long" } });
  });
});
