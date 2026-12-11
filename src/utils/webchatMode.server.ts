/** Which live chat /webchat shows. */
export type WebchatMode = "tripbot" | "widgetbot";

/**
 * Reads the server-only WEBCHAT_MODE variable on each request, so switching only needs the website container
 * restarted with the new value, not rebuilt. "widgetbot" brings back the old page, which is only the WidgetBot
 * embed, in place of TripBot's guest chat: the way back while something with TripBot's chat is being fixed.
 * Unset, or anything else, is TripBot's guest chat. See docs/webchat.md.
 */
export function webchatMode(value = process.env.WEBCHAT_MODE): WebchatMode {
  return value?.trim().toLowerCase() === "widgetbot" ? "widgetbot" : "tripbot";
}
