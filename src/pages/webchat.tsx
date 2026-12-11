import type { GetServerSideProps } from "next";
import Head from "../components/Head";
import PageShell from "../components/PageShell";
import Webchat from "../components/Webchat";
import WidgetBotChat from "../components/WidgetBotChat";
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
  if (mode === "widgetbot") {
    // The page as it was before TripBot's guest chat: the WidgetBot embed under the site header.
    return (
      <PageShell title={title} description={description} path="/webchat">
        <h1 className="sr-only">TripSit live chat</h1>
        <div className="h-[calc(100vh-5rem)]">
          <WidgetBotChat />
        </div>
      </PageShell>
    );
  }
  return (
    <main
      id="main"
      className={`${fontVariables} font-body text-ink antialiased`}
    >
      <Head title={title} description={description} path="/webchat" />
      <Webchat />
    </main>
  );
}
