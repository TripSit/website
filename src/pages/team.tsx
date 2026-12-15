import { useEffect, useState } from "react";
import Link from "next/link";
import NextHead from "next/head";
import PageShell from "@/components/PageShell";
import { checkTeamAccess } from "@/utils/team";

export default function TeamPage() {
  const [access, setAccess] = useState<
    "checking" | "login" | "authorized" | "denied" | "unavailable"
  >("checking");

  useEffect(() => {
    let active = true;
    const token = sessionStorage.getItem("kc_token");
    const membership = token ? checkTeamAccess(token) : Promise.resolve(null);
    membership.then(
      (allowed) => {
        if (!active) return;
        if (allowed === null) setAccess("login");
        else setAccess(allowed ? "authorized" : "denied");
      },
      () => active && setAccess("unavailable"),
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <PageShell
      title="TeamTripSit - TripSit"
      description="The TripSit team area."
      path="/team"
    >
      <NextHead>
        <meta name="robots" content="noindex,nofollow" />
      </NextHead>
      <section className="mx-auto min-h-[60vh] max-w-5xl px-5 py-16">
        <h1 className="font-display text-3xl">TeamTripSit</h1>
        {access === "checking" && (
          <p role="status">Checking your Discord role…</p>
        )}
        {access === "authorized" && (
          <>
            <p className="mt-4">Welcome to the team area.</p>
            <a href="https://home.tripsit.me/" className="text-cyan">
              Open team portal
            </a>
          </>
        )}
        {access === "login" && <p>Sign in to check your TeamTripSit access.</p>}
        {access === "denied" && (
          <p role="alert">
            Your Discord account needs the TeamTripSit role to access this area.
          </p>
        )}
        {access === "unavailable" && (
          <p role="alert">
            We couldn’t verify your Discord role. Try signing in again.
          </p>
        )}
        {(access === "login" || access === "unavailable") && (
          <Link href="/login" className="text-cyan">
            Sign in with Discord
          </Link>
        )}
      </section>
    </PageShell>
  );
}
