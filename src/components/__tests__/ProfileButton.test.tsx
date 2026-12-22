import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import ProfileButton from "../ProfileButton";
import { getLoginUrl } from "@/utils/keycloak";

jest.mock("@/utils/keycloak", () => ({
  getLoginUrl: jest.fn(async () => "#login"),
  // Records the ID token that was still stored when the logout URL was built.
  getPostLogoutUrl: () =>
    `#logout-hint-${sessionStorage.getItem("kc_id_token") ?? "missing"}`,
}));

const originalFetch = global.fetch;
const fetchMock = jest.fn();
// Only the expiry is read client-side, so a token needs no real signature.
const token = (exp: number) =>
  `header.${btoa(JSON.stringify({ exp }))}.signature`;
const validToken = () => token(Date.now() / 1000 + 3600);
const expiredToken = () => token(Date.now() / 1000 - 60);
const reply = (body: object, ok = true) => ({ ok, json: async () => body });

beforeEach(() => {
  fetchMock.mockReset();
  jest.mocked(getLoginUrl).mockReset().mockResolvedValue("#login");
  global.fetch = fetchMock;
});

afterEach(() => {
  jest.restoreAllMocks();
  global.fetch = originalFetch;
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState({}, "", "/");
});

test("starts login when a guest clicks the profile button", async () => {
  render(<ProfileButton />);
  fireEvent.click(screen.getByRole("button", { name: "Login" }));
  await waitFor(() => expect(window.location.hash).toBe("#login"));
});

test("explains a failed login preparation without redirecting", async () => {
  jest.mocked(getLoginUrl).mockRejectedValue(new Error("Crypto unavailable"));
  render(<ProfileButton />);
  fireEvent.click(screen.getByRole("button", { name: "Login" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Login is unavailable.",
  );
  expect(window.location.hash).toBe("");
});

test("falls back to the guest avatar when credentials disappear before the avatar fetch", async () => {
  const originalGetItem = Storage.prototype.getItem;
  let tokenReads = 0;
  jest.spyOn(Storage.prototype, "getItem").mockImplementation(function (
    this: Storage,
    key: string,
  ) {
    if (key === "kc_token") {
      tokenReads += 1;
      return tokenReads === 1 ? "temporary-token" : null;
    }
    return originalGetItem.call(this, key);
  });
  render(<ProfileButton />);
  expect(
    screen.getByRole("button", { name: "Account menu" }).style.backgroundImage,
  ).toContain("/assets/img/guest.png");
  expect(await screen.findByRole("button", { name: "Login" })).toBeVisible();
  expect(fetchMock).not.toHaveBeenCalled();
});

test("refreshes an expired token before fetching the avatar", async () => {
  const refreshed = validToken();
  sessionStorage.setItem("kc_token", expiredToken());
  sessionStorage.setItem("kc_refresh_token", "old-refresh");
  fetchMock.mockImplementation(async (url: string) =>
    url === "/api/v2/keycloak/refresh"
      ? reply({ access_token: refreshed, refresh_token: "new-refresh" })
      : reply({ avatarUrl: "/avatar.png" }),
  );
  render(<ProfileButton />);
  const account = screen.getByRole("button", { name: "Account menu" });
  await waitFor(() =>
    expect(account.style.backgroundImage).toContain("/avatar.png"),
  );
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "/api/v2/keycloak/refresh",
    "/api/v2/users/avatar",
  ]);
  expect(fetchMock).toHaveBeenLastCalledWith("/api/v2/users/avatar", {
    headers: {
      Authorization: `Bearer ${refreshed}`,
      "Content-Type": "application/json",
    },
  });
  expect(sessionStorage.getItem("kc_token")).toBe(refreshed);
  expect(sessionStorage.getItem("kc_refresh_token")).toBe("new-refresh");
});

test("shows Login without calling TripBot when an expired session can't be renewed", async () => {
  sessionStorage.setItem("kc_token", expiredToken());
  sessionStorage.setItem("kc_refresh_token", "revoked-refresh");
  fetchMock.mockResolvedValue(reply({}, false));
  render(<ProfileButton />);
  expect(await screen.findByRole("button", { name: "Login" })).toBeVisible();
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "/api/v2/keycloak/refresh",
  ]);
  expect(sessionStorage.getItem("kc_token")).toBeNull();
  expect(sessionStorage.getItem("kc_refresh_token")).toBeNull();
});

test("closes the menu on a second click and clears session tokens on logout", async () => {
  sessionStorage.setItem("kc_token", validToken());
  sessionStorage.setItem("kc_refresh_token", "refresh");
  sessionStorage.setItem("kc_id_token", "id");
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({ avatarUrl: "/avatar.png" }),
  });
  render(<ProfileButton />);
  const account = screen.getByRole("button", { name: "Account menu" });
  await waitFor(() =>
    expect(account.style.backgroundImage).toContain("/avatar.png"),
  );
  fireEvent.click(account);
  fireEvent.mouseDown(account);
  expect(screen.getByRole("button", { name: "Logout" })).toBeVisible();
  fireEvent.click(account);
  expect(screen.queryByRole("button", { name: "Logout" })).toBeNull();
  fireEvent.click(account);
  fireEvent.click(screen.getByRole("button", { name: "Logout" }));
  expect(sessionStorage).toHaveLength(0);
  expect(screen.getByRole("button", { name: "Login" })).toBeVisible();
  // The logout URL was built before the ID token was cleared.
  expect(window.location.hash).toBe("#logout-hint-id");
});

test.each([
  [
    "https://cdn.discordapp.com/avatars/123/avatar.png",
    "https://cdn.discordapp.com/avatars/123/avatar.png",
  ],
  [
    "https://media.discordapp.net/avatars/123/avatar.webp",
    "https://media.discordapp.net/avatars/123/avatar.webp",
  ],
  ["javascript:alert(1)", "/assets/img/guest.png"],
  ["data:image/svg+xml,<svg></svg>", "/assets/img/guest.png"],
  // eslint-disable-next-line sonarjs/no-clear-text-protocols -- verifies insecure avatars are rejected
  ["http://cdn.discordapp.com/avatar.png", "/assets/img/guest.png"],
  [
    "https://cdn.discordapp.com.attacker.test/avatar.png",
    "/assets/img/guest.png",
  ],
  [
    "https://user:password@cdn.discordapp.com/avatar.png",
    "/assets/img/guest.png",
  ],
  ["https://[invalid", "/assets/img/guest.png"],
  [null, "/assets/img/guest.png"],
])(
  "validates avatar URL %s before quoting it for CSS",
  async (avatarUrl, expected) => {
    sessionStorage.setItem("kc_token", validToken());
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ avatarUrl }),
    });
    render(<ProfileButton />);
    const account = screen.getByRole("button", { name: "Account menu" });
    await waitFor(() =>
      expect(account.style.backgroundImage).toContain(expected),
    );
    expect(account.style.backgroundImage).toMatch(/^url\(".*"\)$/);
  },
);

test("ignores a token in localStorage, which logout doesn't clear", () => {
  localStorage.setItem("kc_token", "stale-token");
  render(<ProfileButton />);
  expect(screen.getByRole("button", { name: "Login" })).toBeVisible();
  expect(fetchMock).not.toHaveBeenCalled();
});

test("reacts to session changes and dismisses the account menu outside", async () => {
  const consoleError = jest.spyOn(console, "error");
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({ avatarUrl: "/avatar.png" }),
  });
  render(<ProfileButton />);
  expect(screen.getByRole("button", { name: "Login" })).toBeVisible();
  expect(fetchMock).not.toHaveBeenCalled();

  const sessionToken = validToken();
  sessionStorage.setItem("kc_token", sessionToken);
  fireEvent(window, new Event("tokensUpdated"));
  const account = screen.getByRole("button", { name: "Account menu" });
  await waitFor(() =>
    expect(account.style.backgroundImage).toContain("/avatar.png"),
  );
  expect(fetchMock).toHaveBeenCalledWith("/api/v2/users/avatar", {
    headers: {
      Authorization: `Bearer ${sessionToken}`,
      "Content-Type": "application/json",
    },
  });

  fireEvent.click(account);
  expect(screen.getByRole("button", { name: "Logout" })).toBeVisible();
  fireEvent.mouseDown(document.body);
  expect(screen.queryByRole("button", { name: "Logout" })).toBeNull();

  sessionStorage.clear();
  fireEvent.focus(window);
  const login = screen.getByRole("button", { name: "Login" });
  expect(login).toBeVisible();
  expect(login.style.backgroundImage).toBe("");
  expect(login.style.backgroundColor).toBe("var(--color-surface)");
  expect(consoleError).not.toHaveBeenCalled();
});

test.each(["HTTP error", "network error"])(
  "uses the guest avatar after an avatar %s",
  async (error) => {
    if (error === "HTTP error") fetchMock.mockResolvedValue({ ok: false });
    else fetchMock.mockRejectedValue(new Error("Offline"));
    sessionStorage.setItem("kc_token", validToken());
    render(<ProfileButton />);
    const account = screen.getByRole("button", { name: "Account menu" });
    await waitFor(() =>
      expect(account.style.backgroundImage).toContain("/assets/img/guest.png"),
    );
  },
);

test.each([
  ["a member", reply({ isTeamMember: true }), true],
  ["a non-member", reply({ isTeamMember: false }), false],
  ["a failed check", reply({}, false), false],
])("account menu Team link for %s", async (_who, membership, shown) => {
  sessionStorage.setItem("kc_token", validToken());
  fetchMock.mockImplementation(async (url: string) =>
    url === "/api/v2/users/team"
      ? membership
      : reply({ avatarUrl: "/avatar.png" }),
  );
  render(<ProfileButton />);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
  });
  expect(fetchMock).toHaveBeenCalledWith(
    "/api/v2/users/team",
    expect.anything(),
  );
  if (!shown) {
    expect(screen.queryByRole("link", { name: "Team" })).toBeNull();
    return;
  }
  const link = screen.getByRole("link", { name: "Team" });
  expect(link).toHaveAttribute("href", "/team");
  link.addEventListener("click", (event) => event.preventDefault());
  fireEvent.click(link);
  expect(screen.queryByRole("link", { name: "Team" })).toBeNull();
});
