import NextHead from "next/head";
import Link from "next/link";
import type { ReactNode } from "react";
import { solidButton } from "@/components/buttonClasses";
import { fontVariables } from "@/components/fonts";
import Header from "@/components/Header";
import styles from "@/components/staff/staff.module.css";
import type { TeamAccess } from "@/server/team";

export const teamPages = [
  {
    href: "/team/agreement",
    label: "Team agreement",
    blurb: "What we agree to as members of Team TripSit.",
  },
  {
    href: "/team/terms",
    label: "Team terms of service",
    blurb: "The rules that come with team roles and access.",
  },
  {
    href: "/team/pad",
    label: "Team pad",
    blurb: "Our shared Etherpad at pad.tripsit.me, for notes and drafts.",
  },
  {
    href: "/team/webchat",
    label: "Webchat test",
    blurb: "Try the new guest webchat. Requests alert Tripsitters only.",
  },
];

// Shown only to members TripBot reports as holding the Moderator role.
export const moderatorPages = [
  {
    href: "/team/appeals",
    label: "Appeal review",
    blurb: "Ban appeals waiting for a moderator's decision.",
  },
  {
    href: "/team/moderation",
    label: "Moderation log",
    blurb: "Recent warnings, timeouts, kicks, bans and reports.",
  },
];

const accessMessages: Record<Exclude<TeamAccess, "authorized">, string> = {
  login: "Sign in with Discord to open the team portal.",
  denied:
    "The team portal is for TripSit team members. Your linked Discord account does not have the Team TripSit role.",
  unavailable: "The team portal is unavailable. Please try again later.",
  expired: "Sign-in expired or was cancelled. Please try again.",
};

const navLink =
  "text-mute transition hover:text-cyan aria-[current=page]:text-cyan focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan";

// The frame every team page shares. The page's own content renders only when
// getServerSideProps found a live team role, and never reaches anyone else.
export default function TeamPortal({
  access,
  name,
  isModerator = false,
  title,
  page,
  wide = false,
  children,
}: Readonly<{
  access: TeamAccess;
  name: string;
  isModerator?: boolean;
  title: string;
  page: string;
  wide?: boolean;
  children: ReactNode;
}>) {
  const width = wide ? "max-w-6xl" : "max-w-4xl";
  return (
    <div
      className={`${fontVariables} min-h-screen bg-night font-body text-ink`}
    >
      <Header hideAccount />
      <NextHead>
        <title>{`${title} — TripSit team`}</title>
        <meta name="robots" content="noindex,nofollow" />
      </NextHead>
      <div className="border-b border-line pt-20">
        <div
          className={`mx-auto flex ${width} flex-wrap items-center justify-between gap-4 px-[20px] py-[20px]`}
        >
          <span className="text-sm text-mute">Team portal</span>
          {access === "authorized" && (
            <>
              <nav aria-label="Team portal">
                <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-2 p-0 text-sm">
                  {[
                    { href: "/team", label: "Portal" },
                    ...teamPages,
                    ...(isModerator ? moderatorPages : []),
                  ].map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className={navLink}
                        aria-current={link.href === page ? "page" : undefined}
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
              <form method="post" action="/api/staff/auth/logout?to=team">
                <button type="submit" className={styles.button}>
                  Sign out
                </button>
              </form>
            </>
          )}
        </div>
      </div>
      <main className={`mx-auto ${width} px-[20px] py-10`}>
        <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-violet">
          Team portal
        </p>
        <h1 className="mt-0 font-display text-3xl">{title}</h1>
        {access === "authorized" ? (
          <>
            <p className="mb-6 text-sm text-mute">Signed in as {name}.</p>
            {children}
          </>
        ) : (
          <div className="mt-6 rounded-2xl border border-line bg-surface p-6">
            <p role={access === "login" ? undefined : "alert"}>
              {accessMessages[access]}
            </p>
            {access !== "unavailable" && (
              <form method="get" action="/api/staff/auth/login">
                <input type="hidden" name="to" value="team" />
                <input type="hidden" name="page" value={page} />
                <button
                  type="submit"
                  className={`${solidButton} ${styles.primary}`}
                >
                  Sign in with Discord
                </button>
              </form>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
