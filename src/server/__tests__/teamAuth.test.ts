/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from "next";
import {
  newStaffLogin,
  stateArea,
  teamSession,
  writeStaffCookie,
} from "../staff";
import authHandler from "@/pages/api/staff/auth/[action]";

const environment = { ...process.env };

function response() {
  const headers: Record<string, unknown> = {};
  const res = {
    setHeader: jest.fn((key: string, value: unknown) => {
      headers[key] = value;
    }),
    getHeader: (key: string) => headers[key],
    status: jest.fn(),
    json: jest.fn(),
    redirect: jest.fn(),
    end: jest.fn(),
  };
  res.status.mockReturnValue(res);
  return res as unknown as NextApiResponse & {
    json: jest.Mock;
    redirect: jest.Mock;
  };
}

function req(overrides: object = {}) {
  return {
    method: "GET",
    cookies: {},
    headers: {},
    query: {},
    ...overrides,
  } as NextApiRequest;
}

function cookieValue(res: NextApiResponse) {
  const cookie = String(res.getHeader("Set-Cookie")).split(";")[0];
  return cookie.slice(cookie.indexOf("=") + 1);
}

// Starts a sign-in through the route and returns what the callback needs.
async function startTeamLogin(query: Record<string, string> = {}) {
  const res = response();
  await authHandler(
    req({ query: { action: "login", to: "team", ...query } }),
    res,
  );
  const url = new URL(res.redirect.mock.calls[0][1]);
  return {
    url,
    state: url.searchParams.get("state") as string,
    cookies: { "__Host-staff_login": cookieValue(res) },
  };
}

function tokenThen(team: Partial<Response>) {
  jest
    .mocked(fetch)
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ access_token: "private-token", expires_in: 300 }),
    } as Response)
    .mockResolvedValueOnce(team as Response);
}

async function callback(state: string, cookies: Record<string, string>) {
  const res = response();
  await authHandler(
    req({ cookies, query: { action: "callback", state, code: "code" } }),
    res,
  );
  return res;
}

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
});
afterEach(() => {
  process.env = { ...environment };
  jest.restoreAllMocks();
});

describe("team sign-in", () => {
  it("sends team members straight to Discord and marks the state as a team sign-in", async () => {
    const { url, state } = await startTeamLogin();
    expect(url.searchParams.get("kc_idp_hint")).toBe("discord");
    expect(state).toMatch(/^team\.[\w-]{43}$/);
    expect(stateArea(state)).toBe("team");
  });

  it("leaves the appeal review sign-in on Keycloak's own form", () => {
    const login = newStaffLogin();
    const url = new URL(login.url);
    expect(url.searchParams.has("kc_idp_hint")).toBe(false);
    expect(stateArea(login.state)).toBe("appeals");
    expect(stateArea(undefined)).toBe("appeals");
  });

  it("checks the team role, not appeal permission, before a session exists", async () => {
    const { state, cookies } = await startTeamLogin({ page: "/team/terms" });
    tokenThen({
      ok: true,
      json: async () => ({ isTeamMember: true, displayName: "Moonbear" }),
    });
    const res = await callback(state, cookies);
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      "https://bot.example/api/v2/team/session",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer private-token",
        }),
      }),
    );
    expect(res.redirect).toHaveBeenCalledWith(303, "/team/terms");
    const setCookies = res.getHeader("Set-Cookie") as string[];
    expect(setCookies[1]).toContain("__Host-staff_session=");
    expect(setCookies[1]).not.toContain("private-token");
  });

  it.each([
    "https://evil.example/team",
    "//evil.example",
    "/dashboard/appeals",
    "/team/../dashboard",
  ])("returns to the portal home instead of %s", async (page) => {
    const { state, cookies } = await startTeamLogin({ page });
    tokenThen({ ok: true, json: async () => ({ isTeamMember: true }) });
    expect((await callback(state, cookies)).redirect).toHaveBeenCalledWith(
      303,
      "/team",
    );
  });

  it("refuses a session to someone without the team role", async () => {
    const { state, cookies } = await startTeamLogin();
    tokenThen({ ok: false, status: 403 });
    const res = await callback(state, cookies);
    expect(res.redirect).toHaveBeenCalledWith(303, "/team?signin=denied");
    expect(String(res.getHeader("Set-Cookie"))).not.toContain("staff_session");
  });

  it("refuses a session when TripBot does not confirm membership", async () => {
    const { state, cookies } = await startTeamLogin();
    tokenThen({ ok: true, json: async () => ({ isTeamMember: false }) });
    const res = await callback(state, cookies);
    expect(res.redirect).toHaveBeenCalledWith(303, "/team?signin=denied");
  });

  it("sends an expired team sign-in back to the portal, not appeal review", async () => {
    const { state } = await startTeamLogin();
    const res = await callback(state, {});
    expect(res.redirect).toHaveBeenCalledWith(303, "/team?signin=expired");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("still returns appeal sign-ins to appeal review", async () => {
    const login = newStaffLogin("appeals");
    const start = response();
    writeStaffCookie(
      start,
      "login",
      { state: login.state, verifier: login.verifier },
      600,
    );
    tokenThen({ ok: true, json: async () => ({ canManageAppeals: true }) });
    const res = await callback(login.state, {
      "__Host-staff_login": cookieValue(start),
    });
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      "https://bot.example/api/v2/appeals/staff/session",
      expect.anything(),
    );
    expect(res.redirect).toHaveBeenCalledWith(303, "/dashboard/appeals");
  });

  it("signs out back to the portal", async () => {
    const res = response();
    await authHandler(
      req({
        method: "POST",
        headers: { origin: "https://site.example" },
        query: { action: "logout", to: "team" },
      }),
      res,
    );
    expect(res.redirect).toHaveBeenCalledWith(303, "/team");
    expect(String(res.getHeader("Set-Cookie"))).toContain(
      "__Host-staff_session=;",
    );
  });
});

describe("team session check", () => {
  it.each([
    [401, "Your team session expired. Sign in again."],
    [403, "The team portal needs the Team TripSit role on Discord."],
    [418, "TripBot could not complete the request."],
  ])("explains a %i from TripBot", async (status, message) => {
    jest.mocked(fetch).mockResolvedValue({ ok: false, status } as Response);
    await expect(teamSession("token")).rejects.toMatchObject({
      status,
      message,
    });
  });

  it("reports a TripBot outage as unavailable", async () => {
    jest
      .mocked(fetch)
      .mockResolvedValue({ ok: false, status: 502 } as Response);
    await expect(teamSession("token")).rejects.toMatchObject({ status: 503 });
    jest.mocked(fetch).mockRejectedValue(new Error("network"));
    await expect(teamSession("token")).rejects.toMatchObject({ status: 503 });
  });
});
