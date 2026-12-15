import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import NextHead from "next/head";
import PageShell from "@/components/PageShell";
import { prepareLoginUrl } from "@/utils/keycloak";

export default function LoginPage() {
  const started = useRef(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    prepareLoginUrl().then(
      (url) => window.location.replace(url),
      () => setFailed(true),
    );
  }, []);
  return (
    <PageShell
      title="Sign in - TripSit"
      description="Sign in to TripSit with Discord."
      path="/login"
    >
      <NextHead>
        <meta name="robots" content="noindex,nofollow" />
      </NextHead>
      <section className="mx-auto min-h-[60vh] max-w-5xl px-5 py-16">
        <h1 className="font-display text-3xl">Sign in to TripSit</h1>
        <p role="status">
          {failed
            ? "We couldn’t start sign-in. Please reload to try again."
            : "Taking you to sign-in…"}
        </p>
        <p>
          We check your linked Discord account’s TeamTripSit role to take team
          members to the team area.
        </p>
        <Link href="/" className="text-cyan">
          Return home
        </Link>
      </section>
    </PageShell>
  );
}
