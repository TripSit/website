import type { GetServerSideProps } from "next";
import Head from "../components/Head";
import PageShell from "../components/PageShell";
import Header from "../components/Header";
import { useEffect } from "react";
import Webchat, { forgetChatDetails } from "../components/Webchat";
import { expireChatDetails } from "../components/webchatPrivacy";
import WebchatBackup from "../components/WebchatBackup";
import styles from "../components/webchat.module.css";
import { fontVariables } from "../components/fonts";
import { webchatMode, type WebchatMode } from "../utils/webchatMode.server";

type Props = Readonly<{ mode?: WebchatMode }>;

const title = "Live Chat - TripSit";
const description =
  "Talk to TripSit's volunteers in our 24/7 live chat for on-the-spot harm reduction help. We're volunteers, not medical professionals.";

// Rendered per request (not at build time) so WEBCHAT_MODE takes effect on a restart.
export const getServerSideProps = (async () => ({
  props: { mode: webchatMode() },
})) satisfies GetServerSideProps<Props>;

export default function WebchatPage({ mode = "tripbot" }: Props) {
  useEffect(expireChatDetails, []);
  if (mode === "widgetbot") {
    // This mode never starts a private chat session.
    return (
      <PageShell title={title} description={description} path="/webchat">
        <h1 className="sr-only">TripSit live chat</h1>
        <div className={styles.shell}>
          <WebchatBackup forget={forgetChatDetails} />
        </div>
      </PageShell>
    );
  }
  return (
    <>
      <Header minimal />
      <main
        id="main"
        className={`${fontVariables} pt-20 font-body text-ink antialiased`}
      >
        <Head title={title} description={description} path="/webchat" />
        <Webchat />
      </main>
    </>
  );
}
