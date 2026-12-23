// src/utils/keycloakSession.ts
// Hands out the signed-in user's access token, refreshing it first when it is about to expire.
//
// Keycloak access tokens last five minutes, so a tab left open longer holds an expired one.
// Every request that sends the token must come through here: TripBot rejects an expired token
// with a 401. The appeal page and the header's profile button both run on /appeal, so the
// pending refresh is shared across the module, not per component, and one refresh serves both.

import { decodeJwtPayload } from "./jwt";

// Refresh when the token has less than this long left, so it can't expire in flight.
const REFRESH_MARGIN_MS = 60_000;

let pendingRefresh: Promise<string | null> | null = null;

function clearSession() {
  sessionStorage.removeItem("kc_token");
  sessionStorage.removeItem("kc_refresh_token");
  // The profile button's remembered team role: the next login may be someone else
  sessionStorage.removeItem("kc_team_member");
}

async function refresh(refreshToken: string): Promise<string | null> {
  try {
    const res = await fetch("/api/v2/keycloak/refresh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!res.ok) {
      clearSession();
      return null;
    }

    const newTokens = await res.json();
    sessionStorage.setItem("kc_token", newTokens.access_token);
    if (newTokens.refresh_token) {
      sessionStorage.setItem("kc_refresh_token", newTokens.refresh_token);
    }
    // Logout sends the ID token to Keycloak, so keep the newest one.
    if (newTokens.id_token) {
      sessionStorage.setItem("kc_id_token", newTokens.id_token);
    }
    globalThis.dispatchEvent(new Event("tokensUpdated"));
    return newTokens.access_token;
  } catch {
    // Everyone waiting on this refresh gets null rather than a rejection they may not handle.
    clearSession();
    return null;
  }
}

// Returns a usable access token, or null when there is no session or it can't be renewed.
// A session that can't be renewed is removed from sessionStorage.
export async function getValidAccessToken(): Promise<string | null> {
  if (pendingRefresh) return pendingRefresh;

  const savedToken = sessionStorage.getItem("kc_token");
  if (!savedToken) return null;

  let expiresAt: number;
  try {
    expiresAt = Number(decodeJwtPayload(savedToken).exp) * 1000;
  } catch {
    clearSession();
    return null;
  }
  if (expiresAt - Date.now() < REFRESH_MARGIN_MS) {
    const refreshToken = sessionStorage.getItem("kc_refresh_token");
    if (!refreshToken) {
      clearSession();
      return null;
    }
    pendingRefresh = refresh(refreshToken).finally(() => {
      pendingRefresh = null;
    });
    return pendingRefresh;
  }
  return savedToken;
}
