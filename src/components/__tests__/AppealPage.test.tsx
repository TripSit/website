import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import AppealPage from "@/pages/appeal";
import { checkTeamAccess } from "@/utils/team";
const replace = jest.fn().mockResolvedValue(true);
jest.mock("next/router", () => ({ useRouter: () => ({ replace }) }));
jest.mock("@/utils/team", () => ({ checkTeamAccess: jest.fn() }));
import { alertColour } from "@/components/appealUi";
import { consumeLoginState, getLoginUrl } from "@/utils/keycloak";

test.each([
  ["server", "An error occurred while submitting your appeal"],
  ["network", "Error submitting appeal."],
  ["expired", "Session expired."],
  ["empty", "Failed to submit appeal"],
])("shows a dismissible submission error for %s", async (failure, message) => {
  sessionStorage.setItem("kc_token", validToken());
  fetchMock
    .mockResolvedValueOnce(reply({ banned: true }))
    .mockResolvedValueOnce(reply({ appeal: null }));
  render(<AppealPage />);
  const submit = await screen.findByRole("button", { name: "Submit Appeal" });
  for (const label of [
    /why you were banned/i,
    /make amends/i,
    /avoid repeating/i,
  ]) {
    fireEvent.change(screen.getByRole("textbox", { name: label }), {
      target: { value: "Answer" },
    });
  }
  if (failure === "expired") sessionStorage.clear();
  else if (failure === "network")
    fetchMock.mockRejectedValueOnce(new Error("Offline"));
  else if (failure === "server")
    fetchMock.mockResolvedValueOnce(
      reply({ error: "Failed to create appeal due to a server error" }, false),
    );
  else fetchMock.mockResolvedValueOnce(reply({}, false));
  fireEvent.click(submit);
  expect(await screen.findByText(message, { exact: false })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByText(message, { exact: false })).toBeNull();
});

test("renders appeal status when optional details are absent", async () => {
  sessionStorage.setItem("kc_token", validToken());
  fetchMock
    .mockResolvedValueOnce(reply({ banned: true }))
    .mockResolvedValueOnce(
      reply({ id: "pending", status: "RECEIVED", created_at: daysAgo(0) }),
    );
  render(<AppealPage />);
  expect(await screen.findByText("Under Review")).toBeVisible();
  expect(screen.getByText(/Submitted:/)).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "View Your Appeal Content" }),
  ).toBeNull();
});

test("keeps the session when checking ban status fails", async () => {
  const access = validToken();
  sessionStorage.setItem("kc_token", access);
  window.history.replaceState({}, "", "/appeal?stale=true");
  fetchMock.mockResolvedValueOnce(reply({}, false));
  render(<AppealPage />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  expect(window.location.search).toBe("");
  expect(sessionStorage.getItem("kc_token")).toBe(access);
});

test("explains a failed ban check and lets the user retry or log in again", async () => {
  sessionStorage.setItem("kc_token", validToken());
  fetchMock.mockResolvedValueOnce(reply({}, false));
  render(<AppealPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "We couldn't check your ban status.",
  );
  expect(screen.getByRole("button", { name: "Log in again" })).toBeEnabled();

  fetchMock
    .mockResolvedValueOnce(reply({ banned: false }))
    .mockResolvedValueOnce(reply({ appeal: null }));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(
    await screen.findByRole("heading", { name: "Not Banned" }),
  ).toBeVisible();
  expect(screen.queryByText(/couldn't check your ban status/)).toBeNull();
});

// TripBot's /users/banned answers 200 with these when it can't ask Discord.
test.each([
  ["success: false", { success: false, banned: false, error: "Failed" }],
  ["no ban flag", { success: true }],
])(
  "treats a ban check with %s as failed, not as not banned",
  async (_, body) => {
    sessionStorage.setItem("kc_token", validToken());
    fetchMock.mockResolvedValueOnce(reply(body));
    render(<AppealPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn't check your ban status.",
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    expect(screen.queryByRole("heading", { name: "Not Banned" })).toBeNull();
  },
);

// TripBot counts an accepted appeal towards the 3 months between appeals, so someone
// banned again soon after one can't send another until then.
test.each([
  [0, "Appeal Again Later"],
  [1, "Submit Ban Appeal"],
])(
  "waits 3 months after an accepted appeal before offering the form (offset %s)",
  async (offset, heading) => {
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-17T12:00:00Z"));
    const threeMonths = 90 * 86_400_000;
    const createdAt = new Date(Date.now() - threeMonths - offset).toISOString();
    sessionStorage.setItem("kc_token", validToken());
    fetchMock
      .mockResolvedValueOnce(reply({ banned: true }))
      .mockResolvedValueOnce(
        reply({ ...appeal("ACCEPTED", 1), created_at: createdAt }),
      );
    render(<AppealPage />);
    expect(await screen.findByRole("heading", { name: heading })).toBeVisible();
    if (offset === 1) return;
    expect(screen.queryByRole("button", { name: "Submit Appeal" })).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent(
      new Date(Date.parse(createdAt) + threeMonths + 1).toLocaleString(),
    );
  },
);

test.each([
  [0, "Your Appeal Status"],
  [1, "Submit New Ban Appeal"],
])(
  "uses the submission time, not the denial time, for reappeals (offset %s)",
  async (offset, heading) => {
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-17T12:00:00Z"));
    const createdAt = new Date(
      Date.now() - 90 * 86_400_000 - offset,
    ).toISOString();
    sessionStorage.setItem("kc_token", validToken());
    fetchMock
      .mockResolvedValueOnce(reply({ banned: true }))
      .mockResolvedValueOnce(
        reply({ ...appeal("DENIED", 1), created_at: createdAt }),
      );

    render(<AppealPage />);

    expect(await screen.findByRole("heading", { name: heading })).toBeVisible();
    if (offset === 0) {
      expect(
        screen.getByText(/you can submit a new appeal from/i),
      ).toHaveTextContent(
        new Date(Date.parse(createdAt) + 90 * 86_400_000 + 1).toLocaleString(),
      );
      expect(
        screen.queryByRole("button", { name: "Submit Appeal" }),
      ).toBeNull();
    } else {
      expect(
        screen.getByRole("button", { name: "Submit Appeal" }),
      ).toBeEnabled();
    }
  },
);

test.each(["DENIED", "RECEIVED"])(
  "applies the shorter development waiting period to %s",
  async (status) => {
    const environment = process.env as Record<string, string | undefined>;
    const original = environment.NODE_ENV;
    environment.NODE_ENV = "development";
    try {
      sessionStorage.setItem("kc_token", validToken());
      fetchMock
        .mockResolvedValueOnce(reply({ banned: true }))
        .mockResolvedValueOnce(
          reply({
            id: "appeal",
            status,
            decided_at: daysAgo(1),
            created_at:
              status === "RECEIVED"
                ? new Date(Date.now() - 60000).toISOString()
                : daysAgo(1),
          }),
        );
      render(<AppealPage />);
      if (status === "DENIED") {
        expect(
          await screen.findByRole("heading", { name: "Submit New Ban Appeal" }),
        ).toBeVisible();
        expect(screen.getByText(/Submitted:/)).toBeVisible();
      } else {
        expect(
          await screen.findByRole("button", { name: "Send Reminder" }),
        ).toBeEnabled();
      }
    } finally {
      environment.NODE_ENV = original;
    }
  },
);

jest.mock("@/components/Header", () => () => null);
jest.mock("@/components/Footer", () => () => null);
jest.mock("@/utils/keycloak", () => ({
  getLoginUrl: jest.fn(async () => "#login"),
  consumeLoginState: jest.fn(() => "v".repeat(43)),
}));

const fetchMock = jest.fn();
const originalFetch = global.fetch;

test.each([
  [500, { error: "History unavailable" }],
  [404, { error: "Not found" }],
  [200, null],
  [200, []],
  [200, {}],
  [200, { id: "partial" }],
  [200, { id: 123, status: "RECEIVED", created_at: "2026-11-17" }],
  [200, { id: "appeal", status: "UNKNOWN", created_at: "2026-11-17" }],
  [200, { id: "appeal", status: "RECEIVED", created_at: "invalid" }],
  [
    200,
    { id: "appeal", status: "RECEIVED", created_at: "2026-11-17", reason: {} },
  ],
])(
  "keeps the form hidden for an invalid history response (%s, %#)",
  async (status, data) => {
    sessionStorage.setItem("kc_token", validToken());
    fetchMock
      .mockResolvedValueOnce(reply({ banned: true }))
      .mockResolvedValueOnce({ ok: status === 200, json: async () => data });
    render(<AppealPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn't check your appeal history.",
    );
    expect(screen.queryByRole("button", { name: "Submit Appeal" })).toBeNull();
    expect(sessionStorage.getItem("kc_token")).not.toBeNull();

    fetchMock
      .mockResolvedValueOnce(reply({ banned: true }))
      .mockResolvedValueOnce(
        reply({ appeal: null, message: "No appeals found" }),
      );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("button", { name: "Submit Appeal" }),
    ).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
  },
);

test("keeps a still-valid token without repeating the ban check on each interval", async () => {
  jest.useFakeTimers();
  const access = validToken();
  sessionStorage.setItem("kc_token", access);
  fetchMock
    .mockResolvedValueOnce(reply({ banned: false }))
    .mockResolvedValueOnce(reply({ appeal: null }));
  render(<AppealPage />);
  expect(
    await screen.findByRole("heading", { name: "Not Banned" }),
  ).toBeVisible();
  await act(() => jest.advanceTimersByTimeAsync(90000));
  expect(sessionStorage.getItem("kc_token")).toBe(access);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("keeps users logged in when their token's payload uses base64url characters", async () => {
  // Keycloak encodes {"exp":4102444800,"name":"Ana 🌸"} as base64url with a "-", which
  // atob rejects. The user's own name decides whether that happens.
  const access =
    "header.eyJleHAiOjQxMDI0NDQ4MDAsIm5hbWUiOiJBbmEg8J-MuCJ9.signature";
  sessionStorage.setItem("kc_token", access);
  fetchMock
    .mockResolvedValueOnce(reply({ banned: false }))
    .mockResolvedValueOnce(reply({ appeal: null }));
  render(<AppealPage />);
  expect(
    await screen.findByRole("heading", { name: "Not Banned" }),
  ).toBeVisible();
  expect(sessionStorage.getItem("kc_token")).toBe(access);
  expect(fetchMock).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({
      headers: expect.objectContaining({ Authorization: `Bearer ${access}` }),
    }),
  );
});

test("avoids overlapping ban checks when the token refreshes during a slow request", async () => {
  jest.useFakeTimers();
  sessionStorage.setItem("kc_token", token(Date.now() / 1000 + 75));
  sessionStorage.setItem("kc_refresh_token", "refresh");
  let completeBanCheck: (value: ReturnType<typeof reply>) => void = () => {};
  const pendingBanCheck = new Promise<ReturnType<typeof reply>>((resolve) => {
    completeBanCheck = resolve;
  });
  fetchMock.mockImplementation(async (url: string) => {
    if (url === "/api/v2/users/banned") return pendingBanCheck;
    if (url === "/api/v2/keycloak/refresh")
      return reply({ access_token: validToken() });
    return reply({ appeal: null });
  });
  render(<AppealPage />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  await act(() => jest.advanceTimersByTimeAsync(30000));
  expect(
    fetchMock.mock.calls.filter(([url]) => url === "/api/v2/users/banned"),
  ).toHaveLength(1);
  await act(async () => {
    completeBanCheck(reply({ banned: false }));
  });
  expect(
    await screen.findByRole("heading", { name: "Not Banned" }),
  ).toBeVisible();
});

test("checks the ban again with the new token after a background refresh", async () => {
  jest.useFakeTimers();
  sessionStorage.setItem("kc_token", token(Date.now() / 1000 + 75));
  sessionStorage.setItem("kc_refresh_token", "refresh");
  const refreshed = validToken();
  fetchMock.mockImplementation(async (url: string) => {
    if (url === "/api/v2/users/banned") return reply({ banned: false });
    if (url === "/api/v2/keycloak/refresh")
      return reply({ access_token: refreshed });
    return reply({ appeal: null });
  });
  render(<AppealPage />);
  expect(
    await screen.findByRole("heading", { name: "Not Banned" }),
  ).toBeVisible();
  // The token expires within a minute at the 30-second refresh, so it's replaced
  await act(() => jest.advanceTimersByTimeAsync(30000));
  const banChecks = fetchMock.mock.calls.filter(
    ([url]) => url === "/api/v2/users/banned",
  );
  expect(banChecks).toHaveLength(2);
  expect(banChecks[1][1]).toEqual(
    expect.objectContaining({
      headers: expect.objectContaining({
        Authorization: `Bearer ${refreshed}`,
      }),
    }),
  );
});
const token = (exp: number) =>
  `header.${btoa(JSON.stringify({ exp }))}.signature`;
const validToken = () => token(Date.now() / 1000 + 3600);
const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86400000).toISOString();
const reply = (body: object, ok = true) => ({ ok, json: async () => body });
const appeal = (status: string, age: number) => ({
  id: "appeal-1",
  status,
  created_at: daysAgo(age + 1),
  decided_at: daysAgo(age),
  response_message: "Moderator response",
  reason: "My reason",
  solution: "My solution",
  future: "My plan",
  extra: "Extra context",
});

beforeEach(() => {
  fetchMock.mockReset();
  replace.mockClear();
  jest.mocked(checkTeamAccess).mockReset().mockResolvedValue(false);
  jest.mocked(consumeLoginState).mockClear().mockReturnValue("v".repeat(43));
  jest.mocked(getLoginUrl).mockReset().mockResolvedValue("#login");
  global.fetch = fetchMock;
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  global.fetch = originalFetch;
  sessionStorage.clear();
  window.history.replaceState({}, "", "/");
});

test("exchanges a code when the server supplies only an access token", async () => {
  window.history.replaceState({}, "", "/appeal?code=minimal");
  fetchMock
    .mockResolvedValueOnce(reply({ access_token: validToken() }))
    .mockResolvedValueOnce(reply({ banned: false }))
    .mockResolvedValueOnce(
      reply({ id: "history", status: "RECEIVED", created_at: daysAgo(0) }),
    );
  render(<AppealPage />);
  expect(
    await screen.findByRole("heading", { name: "Appeal History" }),
  ).toBeVisible();
  expect(screen.getByText("Under Review")).toBeVisible();
  expect(sessionStorage.getItem("kc_refresh_token")).toBeNull();
  expect(sessionStorage.getItem("kc_id_token")).toBeNull();
});

test("keeps a denied appeal locked when no decision timestamp is available", async () => {
  sessionStorage.setItem("kc_token", validToken());
  fetchMock
    .mockResolvedValueOnce(reply({ banned: true }))
    .mockResolvedValueOnce(
      reply({ id: "denied", status: "DENIED", created_at: daysAgo(1) }),
    );
  render(<AppealPage />);
  expect(
    await screen.findByRole("heading", { name: "Your Appeal Status" }),
  ).toBeVisible();
  expect(screen.queryByRole("button", { name: "Submit Appeal" })).toBeNull();
});

test("shares a background token refresh with an appeal submission", async () => {
  jest.useFakeTimers();
  sessionStorage.setItem("kc_token", token(Date.now() / 1000 + 75));
  sessionStorage.setItem("kc_refresh_token", "refresh");
  let completeRefresh: (value: ReturnType<typeof reply>) => void = () => {};
  const pendingRefresh = new Promise<ReturnType<typeof reply>>((resolve) => {
    completeRefresh = resolve;
  });
  fetchMock.mockImplementation(async (url: string) => {
    if (url === "/api/v2/keycloak/refresh") return pendingRefresh;
    if (url === "/api/v2/users/banned") return reply({ banned: true });
    if (url === "/api/v2/appeals/create")
      return reply({ message: "Submission success" });
    return reply({ appeal: null });
  });
  render(<AppealPage />);
  const submit = await screen.findByRole("button", { name: "Submit Appeal" });
  for (const label of [
    /why you were banned/i,
    /make amends/i,
    /avoid repeating/i,
  ]) {
    fireEvent.change(screen.getByRole("textbox", { name: label }), {
      target: { value: "Answer" },
    });
  }
  await act(() => jest.advanceTimersByTimeAsync(30000));
  fireEvent.click(submit);
  expect(
    fetchMock.mock.calls.filter(([url]) => url === "/api/v2/keycloak/refresh"),
  ).toHaveLength(1);
  await act(async () => {
    completeRefresh(reply({ access_token: validToken() }));
  });
  expect(await screen.findByText("Submission success")).toBeVisible();
  expect(
    fetchMock.mock.calls.filter(([url]) => url === "/api/v2/appeals/create"),
  ).toHaveLength(1);
  expect(
    fetchMock.mock.calls.filter(([url]) => url === "/api/v2/keycloak/refresh"),
  ).toHaveLength(1);
});

test("handles credentials removed between initialization and the ban check", async () => {
  const getItem = Storage.prototype.getItem;
  let tokenReads = 0;
  jest.spyOn(Storage.prototype, "getItem").mockImplementation(function (
    this: Storage,
    key: string,
  ) {
    if (key === "kc_token") {
      tokenReads += 1;
      return tokenReads === 1 ? validToken() : null;
    }
    return getItem.call(this, key);
  });
  render(<AppealPage />);
  await waitFor(() => expect(tokenReads).toBeGreaterThan(1));
  expect(fetchMock).not.toHaveBeenCalled();
  expect(
    await screen.findByRole("button", { name: "Log in again" }),
  ).toBeVisible();
});

test.each(["missing token", "network error"])(
  "returns to login when the code exchange fails with %s",
  async (failure) => {
    window.history.replaceState({}, "", "/appeal?code=invalid");
    if (failure === "network error")
      fetchMock.mockRejectedValueOnce(new Error("Offline"));
    else fetchMock.mockResolvedValueOnce(reply({}, false));
    render(<AppealPage />);
    expect(
      await screen.findByRole("button", { name: "Login with Discord" }),
    ).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "We couldn't log you in. Please try logging in again.",
    );
    // The code works only once, so it isn't left in the URL.
    expect(window.location.search).toBe("");
    expect(sessionStorage.getItem("kc_token")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  },
);

test("doesn't show a login error to a visitor who hasn't tried to log in", async () => {
  render(<AppealPage />);
  expect(
    await screen.findByRole("button", { name: "Login with Discord" }),
  ).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("links to the ban appeal privacy notice before login", async () => {
  render(<AppealPage />);
  await screen.findByRole("button", { name: "Login with Discord" });
  expect(
    screen.getByRole("link", { name: "how we handle ban appeals" }),
  ).toHaveAttribute("href", "/tripbot/privacy#Website_appeals");
});

test("refreshes the session in the background, then returns to login if refresh fails", async () => {
  jest.useFakeTimers();
  const access = token(Date.now() / 1000 + 75);
  const refreshed = token(Date.now() / 1000 + 100);
  sessionStorage.setItem("kc_token", access);
  sessionStorage.setItem("kc_refresh_token", "refresh");
  fetchMock
    .mockResolvedValueOnce(reply({ banned: false }))
    .mockResolvedValueOnce(reply({ appeal: null }))
    .mockResolvedValueOnce(reply({ access_token: refreshed }))
    .mockResolvedValueOnce(reply({ banned: false }))
    .mockResolvedValueOnce(reply({ appeal: null }))
    .mockResolvedValueOnce(reply({}, false));
  render(<AppealPage />);
  expect(
    await screen.findByRole("heading", { name: "Not Banned" }),
  ).toBeVisible();
  await act(() => jest.advanceTimersByTimeAsync(30000));
  expect(sessionStorage.getItem("kc_token")).toBe(refreshed);
  expect(fetchMock).toHaveBeenNthCalledWith(
    4,
    "/api/v2/users/banned",
    expect.objectContaining({
      headers: expect.objectContaining({
        Authorization: `Bearer ${refreshed}`,
      }),
    }),
  );
  await act(() => jest.advanceTimersByTimeAsync(30000));
  expect(
    screen.getByRole("button", { name: "Login with Discord" }),
  ).toBeVisible();
  expect(sessionStorage.getItem("kc_refresh_token")).toBeNull();
});

test.each(["HTTP error", "network error"])(
  "reports a reminder %s",
  async (failure) => {
    sessionStorage.setItem("kc_token", validToken());
    fetchMock
      .mockResolvedValueOnce(reply({ banned: true }))
      .mockResolvedValueOnce(reply(appeal("RECEIVED", 4)));
    if (failure === "HTTP error")
      fetchMock.mockResolvedValueOnce(
        reply({ error: "Reminder unavailable" }, false),
      );
    else fetchMock.mockRejectedValueOnce(new Error("Offline"));
    render(<AppealPage />);
    const remind = await screen.findByRole("button", { name: "Send Reminder" });
    fireEvent.click(remind);
    expect(
      await screen.findByText(/reminder unavailable|failed to send reminder/i),
    ).toBeVisible();
    expect(remind).toBeEnabled();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  },
);

test("offers Discord login to a visitor without credentials", async () => {
  render(<AppealPage />);
  const login = await screen.findByRole("button", {
    name: "Login with Discord",
  });
  expect(getLoginUrl).not.toHaveBeenCalled();
  fireEvent.click(login);
  await waitFor(() => expect(window.location.hash).toBe("#login"));
  expect(getLoginUrl).toHaveBeenCalledTimes(1);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("shows a retryable login error when challenge preparation fails", async () => {
  jest.mocked(getLoginUrl).mockRejectedValue(new Error("Crypto unavailable"));
  render(<AppealPage />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Login with Discord" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "We couldn't log you in.",
  );
  expect(window.location.hash).toBe("");
  expect(fetchMock).not.toHaveBeenCalled();
});

test.each(["", "&state=unrelated"])(
  "rejects an authorization code without a matching pending login (%s)",
  async (query) => {
    window.history.replaceState({}, "", `/appeal?code=unsolicited${query}`);
    jest.mocked(consumeLoginState).mockReturnValue(null);
    render(<AppealPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn't log you in.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("kc_token")).toBeNull();
    expect(window.location.search).toBe("");
    expect(consumeLoginState).toHaveBeenCalledWith(query ? "unrelated" : null);
  },
);

test("exchanges an authorization code and uses the resulting session", async () => {
  window.history.replaceState({}, "", "/appeal?code=example");
  const access = validToken();
  fetchMock
    .mockResolvedValueOnce(
      reply({ access_token: access, refresh_token: "refresh", id_token: "id" }),
    )
    .mockResolvedValueOnce(reply({ banned: false }))
    .mockResolvedValueOnce(reply({ appeal: null }));
  render(<AppealPage />);
  expect(
    await screen.findByRole("heading", { name: "Not Banned" }),
  ).toBeVisible();
  expect(fetchMock).toHaveBeenNthCalledWith(
    1,
    "/api/v2/keycloak/token",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ code: "example", code_verifier: "v".repeat(43) }),
    }),
  );
  expect(fetchMock).toHaveBeenNthCalledWith(
    2,
    "/api/v2/users/banned",
    expect.objectContaining({
      headers: expect.objectContaining({ Authorization: `Bearer ${access}` }),
    }),
  );
  expect(sessionStorage.getItem("kc_refresh_token")).toBe("refresh");
  expect(sessionStorage.getItem("kc_id_token")).toBe("id");
  expect(window.location.search).toBe("");
});

test("refreshes an expired token before requesting ban status", async () => {
  sessionStorage.setItem("kc_token", token(0));
  sessionStorage.setItem("kc_refresh_token", "old-refresh");
  const access = validToken();
  fetchMock
    .mockResolvedValueOnce(
      reply({
        access_token: access,
        refresh_token: "new-refresh",
        id_token: "new-id",
      }),
    )
    .mockResolvedValueOnce(reply({ banned: true }))
    .mockResolvedValueOnce(reply({ appeal: null }));
  render(<AppealPage />);
  expect(
    await screen.findByRole("heading", { name: "Submit Ban Appeal" }),
  ).toBeVisible();
  expect(fetchMock).toHaveBeenNthCalledWith(
    1,
    "/api/v2/keycloak/refresh",
    expect.objectContaining({
      body: JSON.stringify({ refresh_token: "old-refresh" }),
    }),
  );
  expect(sessionStorage.getItem("kc_token")).toBe(access);
  expect(sessionStorage.getItem("kc_refresh_token")).toBe("new-refresh");
});

test.each([
  ["malformed", false],
  [token(0), false],
  [token(0), true],
])(
  "returns to login when the stored session is unusable (%#)",
  async (stored, refresh) => {
    sessionStorage.setItem("kc_token", stored);
    if (refresh) sessionStorage.setItem("kc_refresh_token", "expired-refresh");
    fetchMock.mockResolvedValue(reply({}, false));
    render(<AppealPage />);
    expect(
      await screen.findByRole("button", { name: "Login with Discord" }),
    ).toBeVisible();
    expect(sessionStorage.getItem("kc_token")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(refresh ? 1 : 0);
  },
);

test.each([
  [true, "ACCEPTED", 1, "Appeal Again Later"],
  [true, "ACCEPTED", 100, "Submit Ban Appeal"],
  [true, "DENIED", 1, "Your Appeal Status"],
  [true, "DENIED", 100, "Submit New Ban Appeal"],
  [false, "ACCEPTED", 1, "Appeal History"],
  [false, "DENIED", 1, "Appeal History"],
  [false, "RECEIVED", 1, "Appeal History"],
])(
  "renders the appropriate view for ban=%s, status=%s, age=%s",
  async (banned, status, age, heading) => {
    sessionStorage.setItem("kc_token", validToken());
    fetchMock
      .mockResolvedValueOnce(reply({ banned }))
      .mockResolvedValueOnce(reply(appeal(status, age)));
    render(<AppealPage />);
    expect(await screen.findByRole("heading", { name: heading })).toBeVisible();
    if (!banned) {
      expect(
        screen.getByText(
          /appeal accepted!|appeal was denied|appeal still pending/i,
        ),
      ).toBeVisible();
    }
  },
);

test("sends a reminder for an older pending appeal and reloads its status", async () => {
  sessionStorage.setItem("kc_token", validToken());
  const pending = appeal("RECEIVED", 4);
  fetchMock
    .mockResolvedValueOnce(reply({ banned: true }))
    .mockResolvedValueOnce(reply(pending))
    .mockResolvedValueOnce(reply({ message: "Reminder sent" }))
    .mockResolvedValueOnce(reply({ banned: true }))
    .mockResolvedValueOnce(reply({ ...pending, reminded_at: daysAgo(0) }));
  render(<AppealPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Send Reminder" }));
  expect(await screen.findByText(/last reminder:/i)).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Come back in 48 hours" }),
  ).toBeDisabled();
  expect(fetchMock).toHaveBeenNthCalledWith(
    3,
    "/api/v2/appeals/remind",
    expect.objectContaining({ method: "POST" }),
  );
});

test.each([
  ["production", false, -1],
  ["production", false, 0],
  ["production", true, -1],
  ["production", true, 0],
  ["development", false, -1],
  ["development", false, 0],
  ["development", true, -1],
  ["development", true, 0],
])(
  "checks the %s reminder boundary (already reminded: %s, offset: %s)",
  async (mode, reminded, offset) => {
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-17T12:00:00Z"));
    const environment = process.env as Record<string, string | undefined>;
    const original = environment.NODE_ENV;
    environment.NODE_ENV = mode as string;
    try {
      const cooldown = mode === "development" ? 30_000 : 172_800_000;
      const baseTime = new Date(
        Date.now() - cooldown - Number(offset),
      ).toISOString();
      sessionStorage.setItem("kc_token", validToken());
      fetchMock
        .mockResolvedValueOnce(reply({ banned: true }))
        .mockResolvedValueOnce(
          reply({
            ...appeal("RECEIVED", 5),
            created_at: reminded ? daysAgo(5) : baseTime,
            reminded_at: reminded ? baseTime : null,
          }),
        );
      render(<AppealPage />);
      const button = await screen.findByRole("button", {
        name: offset === 0 ? "Send Reminder" : "Come back in 48 hours",
      });
      if (offset === 0) expect(button).toBeEnabled();
      else expect(button).toBeDisabled();
      expect(
        screen.getByText(/Reminder available:/).parentElement,
      ).toHaveTextContent(
        new Date(Date.parse(baseTime) + cooldown).toLocaleString(),
      );
    } finally {
      environment.NODE_ENV = original;
    }
  },
);

test("enables the reminder when its cooldown expires with the page open", async () => {
  jest.useFakeTimers();
  const availableAt = Date.now() + 1000;
  sessionStorage.setItem("kc_token", validToken());
  fetchMock
    .mockResolvedValueOnce(reply({ banned: true }))
    .mockResolvedValueOnce(
      reply({
        ...appeal("RECEIVED", 5),
        reminded_at: new Date(availableAt - 172_800_000).toISOString(),
      }),
    );
  render(<AppealPage />);
  expect(
    await screen.findByRole("button", { name: "Come back in 48 hours" }),
  ).toBeDisabled();
  await act(() => jest.advanceTimersByTimeAsync(1000));
  expect(screen.getByRole("button", { name: "Send Reminder" })).toBeEnabled();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("shows a submission error and allows retrying", async () => {
  sessionStorage.setItem("kc_token", validToken());
  fetchMock
    .mockResolvedValueOnce(reply({ banned: true }))
    .mockResolvedValueOnce(reply({ appeal: null }))
    .mockResolvedValueOnce(
      reply({ error: "User not found in database" }, false),
    );
  render(<AppealPage />);
  const submit = await screen.findByRole("button", { name: "Submit Appeal" });
  const data = {
    reason: "Reason",
    solution: "Solution",
    future: "Plan",
    extra: "",
  };
  fireEvent.change(
    screen.getByRole("textbox", { name: /why you were banned/i }),
    { target: { value: data.reason } },
  );
  fireEvent.change(screen.getByRole("textbox", { name: /make amends/i }), {
    target: { value: data.solution },
  });
  fireEvent.change(screen.getByRole("textbox", { name: /avoid repeating/i }), {
    target: { value: data.future },
  });
  fireEvent.click(submit);
  expect(
    await screen.findByText(/your account could not be found/i),
  ).toBeVisible();
  expect(fetchMock).toHaveBeenNthCalledWith(
    3,
    "/api/v2/appeals/create",
    expect.objectContaining({ method: "POST", body: JSON.stringify(data) }),
  );
  await waitFor(() => expect(submit).toBeEnabled());
});

test("disables reminders for a newly submitted appeal", async () => {
  sessionStorage.setItem("kc_token", validToken());
  fetchMock
    .mockResolvedValueOnce(reply({ banned: true }))
    .mockResolvedValueOnce(
      reply({ ...appeal("RECEIVED", 0), created_at: daysAgo(0) }),
    );
  render(<AppealPage />);
  expect(
    await screen.findByRole("button", { name: "Come back in 48 hours" }),
  ).toBeDisabled();
  expect(screen.getByText(/you can send a reminder 48 hours/i)).toBeVisible();
});

test.each([
  [
    "a success worded without 'submitted'",
    true,
    "Thanks, we have it.",
    alertColour.success,
  ],
  [
    "an error that mentions 'success'",
    false,
    "Not successful: try again.",
    alertColour.danger,
  ],
])("colours %s by its outcome", async (_, ok, text, alertClass) => {
  sessionStorage.setItem("kc_token", validToken());
  fetchMock
    .mockResolvedValueOnce(reply({ banned: true }))
    .mockResolvedValueOnce(reply({ appeal: null }))
    .mockResolvedValueOnce(reply(ok ? { message: text } : { error: text }, ok))
    .mockResolvedValue(reply({ banned: true }));
  render(<AppealPage />);
  const submit = await screen.findByRole("button", { name: "Submit Appeal" });
  for (const label of [
    /why you were banned/i,
    /make amends/i,
    /avoid repeating/i,
  ]) {
    fireEvent.change(screen.getByRole("textbox", { name: label }), {
      target: { value: "Answer" },
    });
  }
  fireEvent.click(submit);
  const alert = (await screen.findByText(text)).closest('[role="alert"]');
  expect(alert).toHaveClass(alertClass);
});

const answerQuestions = () => {
  for (const label of [
    /why you were banned/i,
    /make amends/i,
    /avoid repeating/i,
  ]) {
    fireEvent.change(screen.getByRole("textbox", { name: label }), {
      target: { value: "Answer" },
    });
  }
};

// TripBot sends these refusals with a 200, success: false, a code in `error` and the
// reason in `message` (TripBot's src/api/v2/appeals/appeals.routes.ts).
test.each([
  [
    "COOLDOWN",
    "You must wait 3 months between appeal submissions",
    "You must wait 3 months between appeal submissions",
  ],
  [
    "USER_NOT_FOUND",
    "User not found in database",
    "Your account could not be found.",
  ],
  [
    "DATABASE_ERROR",
    "Failed to create appeal due to a server error",
    "An error occurred while submitting your appeal.",
  ],
])(
  "reports an appeal refused with a 200 (%s) as an error and keeps the answers",
  async (error, message, shown) => {
    sessionStorage.setItem("kc_token", validToken());
    fetchMock
      .mockResolvedValueOnce(reply({ banned: true }))
      .mockResolvedValueOnce(reply({ appeal: null }))
      .mockResolvedValueOnce(reply({ success: false, error, message }));
    render(<AppealPage />);
    const submit = await screen.findByRole("button", { name: "Submit Appeal" });
    answerQuestions();
    fireEvent.click(submit);
    const alert = (await screen.findByText(shown, { exact: false })).closest(
      '[role="alert"]',
    );
    expect(alert).toHaveClass(alertColour.danger);
    expect(screen.queryByText("Under Review")).toBeNull();
    expect(
      screen.getByRole("textbox", { name: /why you were banned/i }),
    ).toHaveValue("Answer");
    await waitFor(() => expect(submit).toBeEnabled());
    // Nothing was saved, so there's no new appeal to load.
    expect(fetchMock).toHaveBeenCalledTimes(3);
  },
);

test("shows the not-banned page when the ban was lifted before the appeal was sent", async () => {
  sessionStorage.setItem("kc_token", validToken());
  const message = "You are not currently banned from TripSit";
  fetchMock
    .mockResolvedValueOnce(reply({ banned: true }))
    .mockResolvedValueOnce(reply({ appeal: null }))
    .mockResolvedValueOnce(
      reply({ success: false, error: "NOT_BANNED", message }),
    )
    .mockResolvedValueOnce(reply({ banned: false }))
    .mockResolvedValueOnce(reply({ appeal: null }));
  render(<AppealPage />);
  const submit = await screen.findByRole("button", { name: "Submit Appeal" });
  answerQuestions();
  fireEvent.click(submit);
  expect(
    await screen.findByRole("heading", { name: "Not Banned" }),
  ).toBeVisible();
  expect(screen.getByText(message).closest('[role="alert"]')).toHaveClass(
    alertColour.danger,
  );
});

test.each([
  [
    "a sent reminder",
    { success: true, message: "Your reminder has been sent!" },
    alertColour.success,
  ],
  [
    "a reminder that mentions 'sent' but failed",
    {
      success: false,
      error: "REMIND_FAILED",
      message: "Something went wrong. Your reminder was not sent.",
    },
    alertColour.danger,
  ],
  [
    "a reminder sent too soon",
    {
      success: false,
      error: "REMIND_FAILED",
      message: "You can send another reminder in 12 hours",
    },
    alertColour.danger,
  ],
])("colours %s by its outcome", async (_, body, alertClass) => {
  sessionStorage.setItem("kc_token", validToken());
  const pending = appeal("RECEIVED", 4);
  fetchMock
    .mockResolvedValueOnce(reply({ banned: true }))
    .mockResolvedValueOnce(reply(pending))
    .mockResolvedValueOnce(reply(body))
    .mockResolvedValueOnce(reply({ banned: true }))
    .mockResolvedValueOnce(reply({ ...pending, reminded_at: daysAgo(0) }));
  render(<AppealPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Send Reminder" }));
  const alert = (await screen.findByText(body.message)).closest(
    '[role="alert"]',
  );
  expect(alert).toHaveClass(alertClass);
  // Only a reminder that was sent changes the appeal, so only then is it reloaded.
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledTimes(body.success ? 5 : 3),
  );
});

test("submits an appeal and refreshes its status", async () => {
  jest.useFakeTimers();
  sessionStorage.setItem("kc_token", validToken());
  fetchMock
    .mockResolvedValueOnce(reply({ banned: true }))
    .mockResolvedValueOnce(reply({ appeal: null }))
    .mockResolvedValueOnce(reply({}))
    .mockResolvedValueOnce(reply({ banned: true }))
    .mockResolvedValueOnce(reply(appeal("RECEIVED", 0)));
  render(<AppealPage />);
  const submit = await screen.findByRole("button", { name: "Submit Appeal" });
  fireEvent.change(
    screen.getByRole("textbox", { name: /why you were banned/i }),
    { target: { value: "Reason" } },
  );
  fireEvent.change(screen.getByRole("textbox", { name: /make amends/i }), {
    target: { value: "Solution" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: /avoid repeating/i }), {
    target: { value: "Plan" },
  });
  fireEvent.click(submit);
  expect(await screen.findByText("Under Review")).toBeVisible();
  expect(screen.getByText("Your appeal has been submitted.")).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(5);
  await act(() => jest.advanceTimersByTimeAsync(3000));
  expect(screen.queryByText("Your appeal has been submitted.")).toBeNull();
  expect(screen.getByText("Under Review")).toBeVisible();
});

test("shows and hides the submitted answers without Bootstrap's script", async () => {
  sessionStorage.setItem("kc_token", validToken());
  fetchMock
    .mockResolvedValueOnce(reply({ banned: true }))
    .mockResolvedValueOnce(reply(appeal("RECEIVED", 0)));
  render(<AppealPage />);
  const toggle = await screen.findByRole("button", {
    name: "View Your Appeal Content",
  });
  expect(toggle).toHaveAttribute("aria-controls", "appealContent");
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByText("My reason")).not.toBeVisible();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("My reason")).toBeVisible();
  fireEvent.click(toggle);
  expect(screen.getByText("My reason")).not.toBeVisible();
});

test("shows the loading spinner in the same box as the page that replaces it", async () => {
  // Logged out, the page renders straight away.
  const { unmount } = render(<AppealPage />);
  const page = (
    await screen.findByRole("heading", { name: "Ban Appeal" })
  ).closest("section") as HTMLElement;
  const loaded = {
    marginTop: page.style.marginTop,
    minHeight: page.style.minHeight,
  };
  unmount();

  // With a token, it shows a spinner until the ban check answers; this one never does.
  sessionStorage.setItem("kc_token", validToken());
  fetchMock.mockReturnValueOnce(new Promise(() => {}));
  render(<AppealPage />);
  const spinner = screen
    .getByText("Loading your appeal status...")
    .closest("section") as HTMLElement;
  // A different box moved the whole page down 80px when the spinner was swapped out.
  expect({
    marginTop: spinner.style.marginTop,
    minHeight: spinner.style.minHeight,
  }).toEqual(loaded);
  expect(loaded).toEqual({ marginTop: "80px", minHeight: "80vh" });
});

test("takes TeamTripSit members to the existing portal after login", async () => {
  window.history.replaceState({}, "", "/appeal?code=team&state=state");
  const access = validToken();
  jest.mocked(checkTeamAccess).mockResolvedValue(true);
  fetchMock.mockResolvedValueOnce(reply({ access_token: access }));
  render(<AppealPage />);
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/team"));
  expect(checkTeamAccess).toHaveBeenCalledWith(access);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
test("keeps appeals available when Discord membership cannot be checked", async () => {
  window.history.replaceState({}, "", "/appeal?code=ordinary&state=state");
  jest
    .mocked(checkTeamAccess)
    .mockRejectedValue(new Error("Discord unavailable"));
  fetchMock
    .mockResolvedValueOnce(reply({ access_token: validToken() }))
    .mockResolvedValueOnce(reply({ banned: false }))
    .mockResolvedValueOnce(reply({ appeal: null }));
  render(<AppealPage />);
  expect(
    await screen.findByRole("heading", { name: "Not Banned" }),
  ).toBeVisible();
  expect(replace).not.toHaveBeenCalled();
});
