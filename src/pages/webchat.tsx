import Head from "../components/Head";
import Webchat from "../components/Webchat";
import { fontVariables } from "../components/fonts";

export default function Home() {
  return (
    <main
      id="main"
      className={`${fontVariables} font-body text-ink antialiased`}
    >
      <Head
        title="Live Chat - TripSit"
        description="Talk to TripSit's volunteers in our 24/7 live chat for on-the-spot harm reduction help. We're volunteers, not medical professionals."
        path="/webchat"
        noindex
      />
      <Webchat />
    </main>
  );
}
