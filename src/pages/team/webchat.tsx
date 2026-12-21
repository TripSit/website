import type { GetServerSideProps } from "next";
import NextHead from "next/head";
import Link from "next/link";
import { useEffect } from "react";
import { fontVariables } from "@/components/fonts";
import Header from "@/components/Header";
import TeamPortal from "@/components/team/TeamPortal";
import Webchat from "@/components/Webchat";
import { expireChatDetails } from "@/components/webchatPrivacy";
import type { TeamGate } from "@/server/team";

const page = "/team/webchat";

type Props = TeamGate & { testPass?: string };

export const getServerSideProps: GetServerSideProps<Props> = async (
  context,
) => {
  // Loaded here so the server-only modules never reach the page bundle.
  const { teamGate, teamSignIn } = await import("@/server/team");
  const gate = await teamGate(context);
  if (gate.access === "login") return teamSignIn(page);
  if (gate.access !== "authorized") return { props: gate };
  const { staffToken, teamWebchatPass } = await import("@/server/staff");
  try {
    const testPass = await teamWebchatPass(staffToken(context.req));
    return { props: { ...gate, testPass } };
  } catch {
    context.res.statusCode = 503;
    return { props: { ...gate, access: "unavailable" as const } };
  }
};

// TripBot's guest chat for signed-in team members, whatever WEBCHAT_MODE says
// for /webchat. The pass makes each request a test: TripBot alerts Tripsitters
// only, never Helpers, and marks it TEST in Discord.
export default function TeamWebchatPage({
  access,
  name,
  isModerator,
  testPass,
}: Readonly<Props>) {
  useEffect(expireChatDetails, []);
  if (access !== "authorized" || !testPass)
    return (
      <TeamPortal
        access={access}
        name={name}
        isModerator={isModerator}
        title="Webchat test"
        page={page}
      >
        {null}
      </TeamPortal>
    );
  return (
    <>
      <NextHead>
        <title>Webchat test — TripSit team</title>
        <meta name="robots" content="noindex,nofollow" />
      </NextHead>
      <Header minimal />
      <main
        id="main"
        className={`${fontVariables} pt-20 font-body text-ink antialiased`}
      >
        <aside
          aria-label="This is a test"
          className="mx-auto mt-5 w-[min(100%_-_40px,920px)] rounded-2xl border-2 border-amber bg-surface px-5 py-4 text-sm"
        >
          <p className="m-0">
            <strong>🧪 Test chat, for the team only.</strong> Requests you send
            here alert Tripsitters only, not Helpers, and Discord marks them
            TEST with your name. Don&apos;t send real guests here.
          </p>
          <p className="mt-2 mb-0">
            <Link href="/team" className="text-cyan underline">
              Back to the team portal
            </Link>
          </p>
        </aside>
        <Webchat testPass={testPass} />
      </main>
    </>
  );
}
