import { useState } from "react";
import Link from "next/link";
import WidgetBotChat, { widgetBotUrl } from "./WidgetBotChat";
import WebchatResources from "./WebchatResources";
import styles from "./webchat.module.css";

// This gate is shared by the automatic fallback and the operator-selected
// WidgetBot mode. Nothing from the private intake is passed to the embed.
export default function WebchatBackup({
  retry,
  forget,
  onJoin,
}: Readonly<{ retry?: () => void; forget: () => void; onJoin?: () => void }>) {
  const [joined, setJoined] = useState(false);
  const [cleared, setCleared] = useState(false);
  return (
    <>
      <div className={styles.notice}>
        <h2>
          {joined ? "Public Discord chat" : "Before you join public chat"}
        </h2>
        <p>
          WidgetBot connects you to a public Discord channel using a generated
          guest name. Other people can read what you post. Avoid sharing
          identifying details. Your private conversation and answers stay
          separate.
        </p>
        <p>
          Joining loads WidgetBot, a third-party service.{" "}
          <Link href="/tripbot/privacy#Guest_webchat">Privacy policy</Link>
        </p>
        {joined && (
          // Browsers that block third-party cookies stop the embed from logging visitors in.
          <p>
            Can’t log in below?{" "}
            <a href={widgetBotUrl()} target="_blank" rel="noopener noreferrer">
              Open chat in a new tab
            </a>
          </p>
        )}
        <div className={styles.actions}>
          {joined ? (
            <button type="button" onClick={() => setJoined(false)}>
              Hide public chat
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onJoin?.();
                setJoined(true);
              }}
            >
              Join public chat
            </button>
          )}
          {retry ? (
            <button type="button" className={styles.secondary} onClick={retry}>
              Retry private chat
            </button>
          ) : (
            <WebchatResources />
          )}
        </div>
      </div>
      {joined && (
        <div className={styles.backup}>
          <WidgetBotChat />
        </div>
      )}
      <details className={styles.privacy}>
        <summary>Privacy controls</summary>
        <p>
          Forget saved Webchat details and close the embed. This does not end a
          private session or delete messages in either service.
        </p>
        <button
          type="button"
          className={styles.secondary}
          onClick={() => {
            setJoined(false);
            forget();
            setCleared(true);
          }}
        >
          Forget saved details
        </button>
        {cleared && !joined && (
          <p aria-live="polite">Webchat preferences reset for this visit.</p>
        )}
      </details>
    </>
  );
}
