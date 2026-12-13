import type { NextApiRequest, NextApiResponse } from "next";
import {
  assertStaffOrigin,
  clearStaffCookie,
  newStaffLogin,
  readStaffCookie,
  staffArea,
  staffAreaPages,
  stateArea,
  staffConfig,
  StaffError,
  staffFailure,
  teamSession,
  tripbotRequest,
  writeStaffCookie,
  type StaffArea,
} from "@/server/staff";

const setCookie = "Set-Cookie";

// A team sign-in can return to the portal page it started from; nothing else.
const teamPage = /^\/team(?:\/[a-z-]{1,40})?$/;

function returnPage(area: StaffArea, page: unknown) {
  return area === "team" && typeof page === "string" && teamPage.test(page)
    ? page
    : staffAreaPages[area];
}

// Each area asks TripBot for its own permission, live, before a session exists.
async function hasAccess(area: StaffArea, accessToken: string) {
  if (area === "team") {
    const team = await teamSession(accessToken);
    return team?.isTeamMember === true;
  }
  const staff = await tripbotRequest(accessToken, "/session");
  return staff?.canManageAppeals === true;
}

function startLogin(req: NextApiRequest, res: NextApiResponse) {
  const area = staffArea(req.query.to);
  const login = newStaffLogin(area);
  writeStaffCookie(
    res,
    "login",
    {
      state: login.state,
      verifier: login.verifier,
      page: returnPage(area, req.query.page),
    },
    600,
  );
  return res.redirect(302, login.url);
}

function logout(req: NextApiRequest, res: NextApiResponse) {
  assertStaffOrigin(req);
  clearStaffCookie(res, "session");
  return res.redirect(303, staffAreaPages[staffArea(req.query.to)]);
}

// The state and PKCE verifier saved by startLogin must match what Keycloak sent back.
function pendingVerifier(req: NextApiRequest) {
  const pending = readStaffCookie(req, "login");
  const { state, code, error } = req.query;
  const valid =
    typeof pending?.verifier === "string" &&
    typeof state === "string" &&
    state === pending.state &&
    typeof code === "string" &&
    !error;
  if (!valid) {
    throw new StaffError(
      400,
      "Staff sign-in expired or was cancelled. Start sign-in again.",
    );
  }
  return { code, verifier: pending.verifier as string, page: pending.page };
}

async function exchangeCode(code: string, verifier: string) {
  const config = staffConfig();
  const response = await fetch(
    `${config.issuer}/protocol/openid-connect/token`,
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: `${config.origin}/api/staff/auth/callback`,
        code_verifier: verifier,
      }),
    },
  );
  if (!response.ok)
    throw new StaffError(401, "Staff sign-in failed. Start sign-in again.");
  const tokens = await response.json();
  const valid =
    typeof tokens.access_token === "string" &&
    Number.isInteger(tokens.expires_in) &&
    tokens.expires_in > 0;
  if (!valid) throw new StaffError(502, "Invalid sign-in response.");
  return {
    accessToken: tokens.access_token as string,
    expiresIn: tokens.expires_in as number,
  };
}

async function callback(req: NextApiRequest, res: NextApiResponse) {
  clearStaffCookie(res, "login");
  const cleared = String(res.getHeader(setCookie));
  const area = stateArea(req.query.state);
  const { code, verifier, page } = pendingVerifier(req);
  const { accessToken, expiresIn } = await exchangeCode(code, verifier);
  // Check live permission before a session exists, so only someone with access
  // to the area they signed in for ever holds one. Every page checks it again.
  if (!(await hasAccess(area, accessToken)))
    throw new StaffError(403, "Staff permission is required.");
  writeStaffCookie(res, "session", { accessToken }, Math.min(expiresIn, 3600));
  res.setHeader(setCookie, [cleared, String(res.getHeader(setCookie))]);
  return res.redirect(303, returnPage(area, page));
}

// The area's page reads this to explain why sign-in did not finish.
function signinOutcome(error: unknown) {
  if (!(error instanceof StaffError)) return "unavailable";
  if (error.status === 403) return "denied";
  if (error.status === 400 || error.status === 401) return "expired";
  return "unavailable";
}

function run(req: NextApiRequest, res: NextApiResponse) {
  const { action } = req.query;
  if (action === "logout") {
    if (req.method === "POST") return logout(req, res);
    res.setHeader("Allow", "POST");
    return res.status(405).end();
  }
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).end();
  }
  if (action === "login") return startLogin(req, res);
  if (action === "callback") return callback(req, res);
  return res.status(404).end();
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  try {
    return await run(req, res);
  } catch (error) {
    if (req.query.action === "callback") {
      const page = staffAreaPages[stateArea(req.query.state)];
      return res.redirect(303, `${page}?signin=${signinOutcome(error)}`);
    }
    return staffFailure(res, error);
  }
}
