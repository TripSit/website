import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { GetServerSidePropsContext } from "next";
import TeamWebchatPage, { getServerSideProps } from "@/pages/team/webchat";
import { writeStaffCookie } from "@/server/staff";

const environment = { ...process.env };
const ok = (body: object) =>
  ({ ok: true, status: 200, json: async () => body }) as Response;

beforeEach(() => {
  Object.assign(process.env, {
    STAFF_SITE_ORIGIN: "https://site.example",
    STAFF_KEYCLOAK_ISSUER: "https://auth.example/realms/TripSit",
    STAFF_KEYCLOAK_CLIENT_ID: "staff",
    STAFF_KEYCLOAK_CLIENT_SECRET: "secret",
    STAFF_COOKIE_SECRET: "ab".repeat(32),
    TRIPBOT_API_URL: "https://bot.example",
  });
  global.fetch = jest.fn();
  Object.defineProperty(AbortSignal, "timeout", {
    configurable: true,
    value: () => new AbortController().signal,
  });
});
afterEach(() => {
  process.env = { ...environment };
});

function sessionCookies() {
  const headers: Record<string, unknown> = {};
  writeStaffCookie(
    { setHeader: (k: string, v: unknown) => (headers[k] = v) } as never,
    "session",
    { accessToken: "token" },
    300,
  );
  const cookie = String(headers["Set-Cookie"]).split(";")[0];
  const split = cookie.indexOf("=");
  return { [cookie.slice(0, split)]: cookie.slice(split + 1) };
}

async function load(signedIn = true) {
  const res = { setHeader: jest.fn(), statusCode: 200 };
  const result = (await getServerSideProps({
    req: { cookies: signedIn ? sessionCookies() : {} },
    res,
    query: {},
  } as unknown as GetServerSidePropsContext)) as {
    props?: Record<string, unknown>;
    redirect?: { destination: string };
  };
  return { res, ...result };
}

describe("loading the webchat test page", () => {
  it("sends someone without a session to Discord sign-in and back", async () => {
    const { redirect } = await load(false);
    expect(redirect?.destination).toBe(
      "/api/staff/auth/login?to=team&page=%2Fteam%2Fwebchat",
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("gets a team member a test pass from TripBot", async () => {
    jest
      .mocked(fetch)
      .mockResolvedValueOnce(
        ok({ isTeamMember: true, displayName: "Moonbear" }),
      )
      .mockResolvedValueOnce(ok({ pass: "test-pass" }));
    const { props, res } = await load();
    expect(props).toEqual({
      access: "authorized",
      name: "Moonbear",
      isModerator: false,
      testPass: "test-pass",
    });
    expect(res.statusCode).toBe(200);
    expect(fetch).toHaveBeenLastCalledWith(
      "https://bot.example/api/v2/team/webchat-test",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer token" }),
      }),
    );
  });

  it("asks for no pass for someone without the team role", async () => {
    jest
      .mocked(fetch)
      .mockResolvedValueOnce({ ok: false, status: 403 } as Response);
    const { props } = await load();
    expect(props).toEqual({ access: "denied", name: "" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("shows the portal as unavailable when TripBot gives no pass", async () => {
    jest
      .mocked(fetch)
      .mockResolvedValueOnce(
        ok({ isTeamMember: true, displayName: "Moonbear" }),
      )
      .mockResolvedValueOnce({ ok: false, status: 503 } as Response);
    const { props, res } = await load();
    expect(props).toMatchObject({ access: "unavailable" });
    expect(props).not.toHaveProperty("testPass");
    expect(res.statusCode).toBe(503);
  });
});

describe("the webchat test page", () => {
  it("says it is a test and sends the pass with the request", async () => {
    const fetchMock = jest
      .mocked(fetch)
      .mockResolvedValue(
        ok({ status: "NEW", displayName: null, messages: [] }),
      );
    render(
      <TeamWebchatPage access="authorized" name="Moonbear" testPass="pass" />,
    );
    expect(
      screen.getByRole("complementary", { name: "This is a test" }),
    ).toHaveTextContent(/alert Tripsitters only, not Helpers/);
    fireEvent.change(await screen.findByLabelText("What should we call you?"), {
      target: { value: "Ally" },
    });
    fireEvent.change(
      screen.getByLabelText("What’s going on? Give us the details!"),
      { target: { value: "Testing" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Ask for support" }));
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) => String(url).endsWith("/request")),
      ).toBe(true),
    );
    const request = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith("/request"),
    );
    expect(JSON.parse(String(request?.[1]?.body))).toEqual({
      displayName: "Ally",
      triage: "",
      intro: "Testing",
      testPass: "pass",
    });
  });

  describe("never offers the public chat, where a test would reach real people", () => {
    const off = {
      ok: false,
      status: 503,
      json: async () => ({ error: "Guest chat is not available yet." }),
    } as Response;
    const chat = (status: string) =>
      ok({ status, displayName: "Ally", messages: [] });
    const open = () =>
      render(
        <TeamWebchatPage access="authorized" name="Moonbear" testPass="pass" />,
      );
    const resume = async () =>
      fireEvent.click(
        await screen.findByRole("button", { name: "Resume conversation" }),
      );
    const publicChat = () =>
      screen.queryByText(/public chat|backup chat|WidgetBot/i);

    it.each([
      ["is off", off],
      ["can’t open conversations", chat("UNAVAILABLE")],
    ])("when TripBot’s webchat %s, until it is back", async (_when, answer) => {
      jest.mocked(fetch).mockResolvedValue(answer);
      open();
      expect(
        await screen.findByRole("heading", {
          name: "The new chat isn’t available.",
        }),
      ).toBeVisible();
      expect(publicChat()).toBeNull();
      jest.mocked(fetch).mockResolvedValue(chat("NEW"));
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(
        await screen.findByLabelText("What should we call you?"),
      ).toBeVisible();
    });

    it("when a request fails to open", async () => {
      jest.mocked(fetch).mockResolvedValue(chat("FAILED"));
      open();
      await resume();
      expect(
        await screen.findByRole("button", { name: "Try again" }),
      ).toBeVisible();
      expect(publicChat()).toBeNull();
    });

    it("when an open conversation loses TripBot", async () => {
      jest.useFakeTimers();
      try {
        jest.mocked(fetch).mockResolvedValue(chat("OPEN"));
        open();
        await resume();
        await act(async () => {});
        jest.mocked(fetch).mockResolvedValue(off);
        await act(async () => {
          await jest.advanceTimersByTimeAsync(35000);
        });
        expect(screen.getByText(/We’ll keep trying\.$/)).toBeVisible();
        expect(publicChat()).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });
  });

  it("shows no chat to someone without access", () => {
    render(<TeamWebchatPage access="denied" name="" />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The team portal is for TripSit team members.",
    );
    expect(
      screen.queryByLabelText("What should we call you?"),
    ).not.toBeInTheDocument();
  });
});
