import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { Tooltip } from "@mui/material";
import { getLoginUrl, getPostLogoutUrl } from "@/utils/keycloak";
import { getValidAccessToken } from "@/utils/keycloakSession";
import { checkTeamAccess } from "@/utils/team";
import { BiBoxArrowRight, BiPersonFill } from "./icons";

const GUEST_AVATAR_PATH = "/assets/img/guest.png";

function safeAvatarUrl(value: unknown): string {
  if (typeof value !== "string") return GUEST_AVATAR_PATH;
  try {
    const url = new URL(value, globalThis.location.origin);
    const discordCdn =
      url.protocol === "https:" &&
      ["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname);
    if (
      !url.username &&
      !url.password &&
      (discordCdn || url.origin === globalThis.location.origin)
    ) {
      return url.href;
    }
  } catch {
    // Invalid avatar data falls back to the local guest image.
  }
  return GUEST_AVATAR_PATH;
}

// Remembers a member for the rest of the login, so later pages show the link at once.
// It only decides whether to show the link; /team checks the role itself.
const TEAM_MEMBER_KEY = "kc_team_member";

async function loadTeamMembership(): Promise<boolean> {
  const token = await getValidAccessToken();
  const isMember = token !== null && (await checkTeamAccess(token));
  if (isMember) sessionStorage.setItem(TEAM_MEMBER_KEY, "true");
  else sessionStorage.removeItem(TEAM_MEMBER_KEY);
  return isMember;
}

const ProfileButton: React.FC = () => {
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState<boolean>(false);
  const [isTeamMember, setIsTeamMember] = useState<boolean>(false);
  const [avatarUrl, setAvatarUrl] = useState<string>(GUEST_AVATAR_PATH);
  const [isLoadingAvatar, setIsLoadingAvatar] = useState<boolean>(false);
  const [loginFailed, setLoginFailed] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Check if user is logged in by checking for tokens
  useEffect(() => {
    const checkLoginStatus = () => {
      // The appeal page keeps the tokens in sessionStorage, and logout clears them there.
      setIsLoggedIn(!!sessionStorage.getItem("kc_token"));
    };

    // Check initially
    checkLoginStatus();

    // Listen for storage changes (localStorage only)
    globalThis.addEventListener("storage", checkLoginStatus);

    // Listen for focus events (when user returns from login)
    window.addEventListener("focus", checkLoginStatus);

    // Custom event listener for when tokens are set programmatically
    globalThis.addEventListener("tokensUpdated", checkLoginStatus);

    return () => {
      globalThis.removeEventListener("storage", checkLoginStatus);
      window.removeEventListener("focus", checkLoginStatus);
      globalThis.removeEventListener("tokensUpdated", checkLoginStatus);
    };
  }, []);

  // Fetch avatar when login status changes
  useEffect(() => {
    const fetchAvatar = async () => {
      // The stored token expires after five minutes, so a page opened later in the
      // session needs a refreshed one; TripBot rejects an expired token.
      const token = await getValidAccessToken();
      if (!token) {
        // No session, or it couldn't be renewed and has been cleared.
        setAvatarUrl(GUEST_AVATAR_PATH);
        setIsLoggedIn(false);
        return;
      }

      setIsLoadingAvatar(true);
      try {
        const response = await fetch("/api/v2/users/avatar", {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        });

        if (response.ok) {
          const data = await response.json();
          setAvatarUrl(safeAvatarUrl(data.avatarUrl));
        } else {
          // Error fetching avatar, use default
          setAvatarUrl(GUEST_AVATAR_PATH);
        }
      } catch {
        // Error fetching avatar, use default
        setAvatarUrl(GUEST_AVATAR_PATH);
      } finally {
        setIsLoadingAvatar(false);
      }
    };

    if (isLoggedIn) void fetchAvatar();
  }, [isLoggedIn]);

  // Look up the team role before the menu is opened, so the link doesn't pop in late
  useEffect(() => {
    const showTeamLink = async () => {
      try {
        setIsTeamMember(
          sessionStorage.getItem(TEAM_MEMBER_KEY) !== null ||
            (await loadTeamMembership()),
        );
      } catch {
        // Couldn't check; opening the menu tries again
      }
    };

    if (isLoggedIn) void showTeamLink();
  }, [isLoggedIn]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setIsDropdownOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleLogin = async () => {
    setLoginFailed(false);
    try {
      globalThis.location.href = await getLoginUrl();
    } catch {
      setLoginFailed(true);
    }
  };

  const handleLogout = () => {
    // Build the logout URL first: it sends the ID token to Keycloak as id_token_hint, so
    // Keycloak can end the session and return to this site without a confirmation page.
    const logoutUrl = getPostLogoutUrl();

    // Clear tokens from sessionStorage
    sessionStorage.removeItem("kc_token");
    sessionStorage.removeItem("kc_refresh_token");
    sessionStorage.removeItem("kc_id_token");
    sessionStorage.removeItem(TEAM_MEMBER_KEY);

    // Reset avatar
    setAvatarUrl(GUEST_AVATAR_PATH);

    // Update state
    setIsLoggedIn(false);
    setIsDropdownOpen(false);

    // Notify other components about token changes
    globalThis.dispatchEvent(new Event("tokensUpdated"));

    globalThis.location.href = logoutUrl;
  };

  // Picks up a role that was added or removed since the last check
  const recheckTeamLink = async () => {
    try {
      setIsTeamMember(await loadTeamMembership());
    } catch {
      // Couldn't check, so leave the link as it is
    }
  };

  const toggleDropdown = () => {
    if (isLoggedIn) {
      setIsDropdownOpen(!isDropdownOpen);
      if (!isDropdownOpen) void recheckTeamLink();
    } else {
      void handleLogin();
    }
  };

  // Legacy stylesheet is unlayered and beats Tailwind's @layer utilities on
  // the cascade, so colors that must hold are set inline (inline wins both)
  const showAvatar = isLoggedIn && !isLoadingAvatar;

  return (
    <div className="relative" ref={dropdownRef}>
      <Tooltip title={isLoggedIn ? "Account" : "Login"} placement="bottom">
        <button
          className="flex h-10 w-10 cursor-pointer appearance-none items-center justify-center overflow-hidden rounded-full bg-cover bg-center p-0 text-lg text-mute transition hover:text-cyan focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
          onClick={toggleDropdown}
          aria-label={isLoggedIn ? "Account menu" : "Login"}
          style={{
            border: "1px solid var(--color-line)",
            backgroundColor: "var(--color-surface)",
            ...(showAvatar && {
              backgroundImage: `url(${JSON.stringify(avatarUrl)})`,
            }),
          }}
        >
          {isLoadingAvatar ? (
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-line border-t-cyan" />
          ) : (
            !isLoggedIn && <BiPersonFill />
          )}
        </button>
      </Tooltip>

      {loginFailed && (
        <p
          className="absolute right-0 mt-2 w-56 rounded-lg bg-surface p-4 text-sm text-ink"
          role="alert"
        >
          Login is unavailable. Please try again.
        </p>
      )}

      {isLoggedIn && isDropdownOpen && (
        <div
          className="absolute right-0 top-full z-50 mt-2 min-w-32 overflow-hidden rounded-xl bg-surface p-1 shadow-2xl shadow-night/60"
          style={{ border: "1px solid var(--color-line)" }}
        >
          {isTeamMember && (
            <Link
              href="/team"
              className="flex items-center gap-2 rounded-lg px-4 py-2 text-sm text-ink transition hover:bg-violet/15 hover:text-cyan"
              onClick={() => setIsDropdownOpen(false)}
            >
              <BiPersonFill />
              Team
            </Link>
          )}
          <button
            className="flex w-full cursor-pointer appearance-none items-center gap-2 rounded-lg px-4 py-2 text-left text-sm text-ink transition hover:bg-violet/15 hover:text-cyan"
            onClick={handleLogout}
            style={{ border: "none", background: "none" }}
          >
            <BiBoxArrowRight />
            {"Logout"}
          </button>
        </div>
      )}
    </div>
  );
};

export default ProfileButton;
