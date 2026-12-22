import dynamic from "next/dynamic";
import type { Props as WidgetBotProps } from "@widgetbot/react-embed";
import { getWebchatGuest } from "./webchatGuest";

// The backup chat, shown when TripBot's guest chat can't be reached or can't open a conversation.
// Loaded only when it is shown. Visitors are signed in as a generated guest (such as "CalmWhale42")
// so they can type straight away; the guest is made inside this browser-only chunk, where it is saved.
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
        shard: "https://e.widgetbot.io",
        className: "widgetbot",
      };

/** The same chat and guest as a page of its own, where its storage isn't third-party. Browser only. */
export function widgetBotUrl() {
  const { shard, server, channel } = parameters;
  const { username, avatar } = getWebchatGuest();
  const guest = new URLSearchParams({ username, avatar });
  return `${shard}/channels/${server}/${channel}/?${guest}`;
}

const WidgetBotChat = () => <WidgetBot {...parameters} />;

export default WidgetBotChat;
