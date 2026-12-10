import * as React from "react";
import dynamic from "next/dynamic";
import type { Props as WidgetBotProps } from "@widgetbot/react-embed";
import { getWebchatGuest } from "./webchatGuest";

// Signs visitors in as a generated guest (such as "CalmWhale42") so they can type straight
// away instead of first picking a name. The guest is added inside this browser-only chunk, so
// it is only ever made in the browser, where it is saved.
const WidgetBot = dynamic(
  () =>
    import("@widgetbot/react-embed").then(({ default: Embed }) => ({
      default: function GuestWidgetBot(props: WidgetBotProps) {
        return <Embed {...props} {...getWebchatGuest()} />;
      },
    })),
  {
    ssr: false,
    loading: () => <p>Loading...</p>,
  },
);

const parameters =
  process.env.NODE_ENV === "production"
    ? {
        server: "179641883222474752",
        channel: "1021385869262864464",
        shard: "https://emerald.widgetbot.io",
        className: "widgetbot",
      }
    : {
        server: "960606557622657026",
        channel: "1052634176161054782",
        className: "widgetbot",
      };

const Webchat = () => <WidgetBot {...parameters} />;

export default Webchat;
