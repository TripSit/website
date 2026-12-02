import { getValidAccessToken } from "../keycloakSession";

const originalFetch = global.fetch;
const fetchMock = jest.fn();
const token = (exp: number) =>
  `header.${btoa(JSON.stringify({ exp }))}.signature`;
const expiringToken = () => token(Date.now() / 1000 + 30);

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

afterEach(() => {
  global.fetch = originalFetch;
  sessionStorage.clear();
});

test("returns a token with more than a minute left without refreshing", async () => {
  const fresh = token(Date.now() / 1000 + 3600);
  sessionStorage.setItem("kc_token", fresh);
  await expect(getValidAccessToken()).resolves.toBe(fresh);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("shares one refresh between callers, such as the appeal page and the header", async () => {
  const refreshed = token(Date.now() / 1000 + 300);
  sessionStorage.setItem("kc_token", expiringToken());
  sessionStorage.setItem("kc_refresh_token", "refresh");
  sessionStorage.setItem("kc_id_token", "old-id");
  const updated = jest.fn();
  globalThis.addEventListener("tokensUpdated", updated);
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({ access_token: refreshed, id_token: "new-id" }),
  });

  await expect(
    Promise.all([getValidAccessToken(), getValidAccessToken()]),
  ).resolves.toEqual([refreshed, refreshed]);
  globalThis.removeEventListener("tokensUpdated", updated);

  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(updated).toHaveBeenCalledTimes(1);
  // Keycloak didn't rotate the refresh token, so the old one is kept.
  expect(sessionStorage.getItem("kc_refresh_token")).toBe("refresh");
  expect(sessionStorage.getItem("kc_id_token")).toBe("new-id");
});

test("gives every waiting caller null, not a rejection, when the refresh can't be sent", async () => {
  sessionStorage.setItem("kc_token", expiringToken());
  sessionStorage.setItem("kc_refresh_token", "refresh");
  fetchMock.mockRejectedValue(new Error("Offline"));

  await expect(
    Promise.all([getValidAccessToken(), getValidAccessToken()]),
  ).resolves.toEqual([null, null]);
  expect(sessionStorage.getItem("kc_token")).toBeNull();
  expect(sessionStorage.getItem("kc_refresh_token")).toBeNull();
});

test.each([
  ["no refresh token", expiringToken(), null],
  ["an unreadable token", "not-a-token", "refresh"],
])("drops the session when it has %s", async (_case, access, refresh) => {
  sessionStorage.setItem("kc_token", access);
  if (refresh) sessionStorage.setItem("kc_refresh_token", refresh);
  await expect(getValidAccessToken()).resolves.toBeNull();
  expect(sessionStorage.getItem("kc_token")).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

test("returns null when nobody is signed in", async () => {
  await expect(getValidAccessToken()).resolves.toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});
