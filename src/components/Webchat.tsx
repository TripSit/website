import { SubmitEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import styles from "./webchat.module.css";
import ThemeSwitch from "./ThemeSwitch";

type ChatMessage = {
  id: string;
  author: string;
  text: string;
  at: string;
  guest: boolean;
};
type ChatState = {
  status: string;
  notice?: string;
  privacyAvailable?: boolean;
  displayName: string | null;
  messages: ChatMessage[];
  intake?: { triage: string; intro: string } | null;
};
class ChatError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}
const nameKey = "tripsit.webchat.displayName";
function readDisplayName(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(nameKey)?.slice(0, 32) ?? "";
  } catch {
    return "";
  }
}
function rememberDisplayName(name: string) {
  try {
    if (name) localStorage.setItem(nameKey, name);
    else localStorage.removeItem(nameKey);
  } catch {
    /* Browser storage can be disabled; chat must still work. */
  }
}
const countKey = "tripsit.webchat.requestCount";
const maxRequestCount = 1000000;
function readRequestCount(): number {
  if (typeof window === "undefined") return 0;
  try {
    const count = Number(window.localStorage.getItem(countKey));
    return Number.isSafeInteger(count) && count >= 0 && count <= maxRequestCount
      ? count
      : 0;
  } catch {
    return 0;
  }
}
function rememberRequestCount(count: number) {
  try {
    if (count) localStorage.setItem(countKey, String(count));
    else localStorage.removeItem(countKey);
  } catch {
    /* The count is best-effort and never needed for chat access. */
  }
}
const base = "/api/v2/webchat";
const active = new Set(["OPEN", "OWNED"]);
const statusText: Record<string, string> = {
  PREPARING: "Opening your conversation…",
  FAILED: "Your request needs attention",
  OPEN: "Waiting for a volunteer",
  OWNED: "A volunteer is helping",
  RESOLVED: "Conversation resolved",
  CLOSED: "Conversation ended",
  ARCHIVED: "Conversation archived",
  DELETED: "Conversation deleted",
  EXPIRED: "Your session has expired",
  PAUSED: "Webchat is paused",
  BLOCKED: "Webchat access is blocked",
};
async function api<T>(path: string, method = "GET", body?: object): Promise<T> {
  const response = await fetch(`${base}${path}`, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(25000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new ChatError(
      response.status,
      result.error ??
        result.message ??
        "Chat could not connect. Please try again.",
      result.code,
    );
  return result;
}

async function loadChatState(initial: boolean): Promise<ChatState> {
  try {
    return await api<ChatState>("/session");
  } catch (failure) {
    if (!initial || !(failure instanceof ChatError) || failure.status !== 401)
      throw failure;
    return api<ChatState>("/session", "POST", {});
  }
}

function connectionLabel(
  status: string | undefined,
  connected: boolean,
): string {
  if (status === "PAUSED") return "Webchat paused";
  if (status === "BLOCKED") return "Access blocked";
  if (status === "EXPIRED" || status === "DELETED") return "Session ended";
  return connected ? "Connected" : "Connecting…";
}

export default function Webchat() {
  const [chat, setChat] = useState<ChatState | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [displayName, setDisplayName] = useState(readDisplayName);
  const [requestCount, setRequestCount] = useState(0);
  const [shareContext, setShareContext] = useState(false);
  const contextEnabled = useRef(false);
  const [pending, setPending] = useState<{
    requestId: string;
    text: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [retry, setRetry] = useState(0);
  const deleted = useRef(false);
  const availability = useRef(false);
  const log = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const acceptState = useCallback((state: ChatState) => {
    if (!deleted.current) {
      availability.current = false;
      setChat(state);
      setRequestCount(contextEnabled.current ? readRequestCount() : 0);
      setConnected(true);
      if (state.displayName) {
        setDisplayName(state.displayName);
        rememberDisplayName(state.displayName);
      }
    }
  }, []);

  const streamConnected = useRef(false);
  const streamRevision = useRef(0);
  const [streamAttempt, setStreamAttempt] = useState(0);
  const streamEligible = Boolean(
    chat &&
    ["OPEN", "OWNED", "CLOSED", "RESOLVED", "ARCHIVED"].includes(chat.status),
  );
  useEffect(() => {
    if (
      !streamEligible ||
      deleted.current ||
      typeof EventSource === "undefined"
    )
      return;
    const source = new EventSource(`${base}/events`);
    let reconnect: ReturnType<typeof setTimeout> | undefined;
    const reopen = () => setStreamAttempt((value) => value + 1);
    source.addEventListener("state", (event) => {
      try {
        const state = JSON.parse(
          (event as MessageEvent<string>).data,
        ) as ChatState;
        if (
          !state ||
          typeof state.status !== "string" ||
          !Array.isArray(state.messages)
        )
          return;
        streamRevision.current += 1;
        streamConnected.current = true;
        acceptState(state);
      } catch {
        /* A malformed event cannot replace the current conversation. */
      }
    });
    source.onerror = () => {
      streamConnected.current = false;
      if (!deleted.current) setRetry((value) => value + 1);
      if (source.readyState === EventSource.CLOSED && !reconnect)
        reconnect = setTimeout(reopen, 10000);
    };
    return () => {
      streamConnected.current = false;
      clearTimeout(reconnect);
      source.onerror = null;
      source.close();
    };
  }, [acceptState, streamEligible, streamAttempt]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let delay = 5000;
    const onPollFailure = (failure: unknown, initial: boolean): boolean => {
      if (cancelled || deleted.current) return false;
      setConnected(false);
      setRequestCount(contextEnabled.current ? readRequestCount() : 0);
      if (
        failure instanceof ChatError &&
        ["PAUSED", "BLOCKED"].includes(failure.code ?? "")
      ) {
        availability.current = true;
        setChat({
          status: failure.code ?? "PAUSED",
          notice: failure.message,
          displayName: null,
          messages: [],
          privacyAvailable: false,
        });
        delay = 30000;
        return true;
      }
      if (failure instanceof ChatError && [401, 410].includes(failure.status)) {
        setChat({
          status: failure.status === 410 ? "DELETED" : "EXPIRED",
          displayName: null,
          messages: [],
        });
        return false;
      }
      if (initial)
        setError(
          failure instanceof Error
            ? failure.message
            : "Chat could not connect.",
        );
      delay = Math.min(delay * 2, 30000);
      return true;
    };
    const poll = async (initial = false) => {
      if (deleted.current) return;
      try {
        const revision = streamRevision.current;
        const state = await loadChatState(initial || availability.current);
        if (cancelled || deleted.current) return;
        if (revision === streamRevision.current) acceptState(state);
        delay = streamConnected.current ? 30000 : 5000;
        if (["DELETED", "EXPIRED"].includes(state.status)) return;
      } catch (failure) {
        if (!onPollFailure(failure, initial)) return;
      }
      if (!cancelled) timer = setTimeout(schedulePoll, delay);
    };
    function schedulePoll() {
      if (document.hidden) timer = setTimeout(poll, 30000);
      else void poll();
    }
    void poll(true);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [acceptState, retry]);

  useEffect(() => {
    if (nearBottom.current && log.current)
      log.current.scrollTop = log.current.scrollHeight;
  }, [chat?.messages]);

  function chooseContext(enabled: boolean) {
    contextEnabled.current = enabled;
    setShareContext(enabled);
    if (!enabled) rememberRequestCount(0);
    setRequestCount(enabled ? readRequestCount() : 0);
  }
  function recordRequest(state: ChatState, requestNumber: number) {
    if (!contextEnabled.current) return;
    if (
      !["OPEN", "OWNED", "CLOSED", "RESOLVED", "ARCHIVED"].includes(
        state.status,
      )
    )
      return;
    const count = Math.max(readRequestCount(), requestNumber);
    setRequestCount(count);
    rememberRequestCount(count);
  }
  async function requestHelp(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const requestNumber = shareContext
      ? Math.min(
          Math.max(requestCount, readRequestCount()) + 1,
          maxRequestCount,
        )
      : 0;
    setBusy(true);
    setError("");
    try {
      const state = await api<ChatState>("/request", "POST", {
        displayName: data.get("displayName"),
        triage: data.get("triage"),
        intro: data.get("intro"),
        ...(shareContext
          ? {
              browserContext: {
                requestNumber,
                utcOffsetMinutes: new Date().getTimezoneOffset(),
              },
            }
          : {}),
      });
      acceptState(state);
      recordRequest(state, requestNumber);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Your request could not be confirmed.",
      );
      // A lost response may still have created the request. Resume before permitting another submission.
      try {
        const state = await api<ChatState>("/session");
        acceptState(state);
        recordRequest(state, requestNumber);
      } catch {
        setConnected(false);
      }
    } finally {
      setBusy(false);
    }
  }
  async function send(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !chat || !active.has(chat.status)) return;
    const message = pending ?? {
      requestId: crypto.randomUUID(),
      text: draft.trim(),
    };
    if (!message.text) return;
    setPending(message);
    setBusy(true);
    setError("");
    try {
      const result = await api<{ uncertain: boolean }>(
        "/messages",
        "POST",
        message,
      );
      if (result.uncertain)
        setError(
          "Delivery is unconfirmed. Check the conversation before continuing; your message will not be resent automatically.",
        );
      else {
        setDraft("");
        setPending(null);
        nearBottom.current = true;
      }
      acceptState(await api<ChatState>("/session"));
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Delivery could not be confirmed. Check delivery before trying again.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function restartConversation() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const state = await api<ChatState>("/session", "POST", { restart: true });
      streamRevision.current += 1;
      contextEnabled.current = false;
      setShareContext(false);
      acceptState(state);
      setDraft("");
      setPending(null);
      setRetry((value) => value + 1);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "A new conversation could not be started. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function endConversation(remove = false) {
    setBusy(true);
    setError("");
    try {
      if (remove) {
        await api("/session", "DELETE");
        deleted.current = true;
        rememberDisplayName("");
        setDisplayName("");
        rememberRequestCount(0);
        setRequestCount(0);
        setChat({ status: "DELETED", displayName: null, messages: [] });
      } else acceptState(await api<ChatState>("/resolve", "POST", {}));
      setDraft("");
      setPending(null);
      setConfirmDelete(false);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "The action could not be confirmed. Please check the conversation state.",
      );
    } finally {
      setBusy(false);
    }
  }
  const writable = chat && active.has(chat.status);
  const connectionText = connectionLabel(chat?.status, connected);
  let sendLabel = "Send message";
  if (pending) sendLabel = "Check delivery";
  if (busy) sendLabel = "Sending…";
  return (
    <section
      className={`${styles.shell} ${chat && chat.status !== "NEW" ? styles.inConversation : ""}`}
      aria-label="TripSit support chat"
    >
      <header className={styles.heading}>
        <div>
          <Link className={styles.brand} href="/" aria-label="TripSit home">
            TripSit
          </Link>
          <h1>
            {chat && chat.status !== "NEW"
              ? "Your conversation"
              : "A place to talk it through."}
          </h1>
          <p>One conversation with our volunteer support team.</p>
        </div>
        <div className={styles.headerControls}>
          <output className={styles.connection}>{connectionText}</output>
          <ThemeSwitch className={styles.themeSwitch} />
        </div>
      </header>
      <aside className={styles.notice} aria-label="Before we talk">
        <p>
          We’re volunteers, not medical professionals. If this is a medical
          emergency please contact your local emergency services: we do not call
          EMS on behalf of anyone.
        </p>
        {writable && (
          <p>
            When you’re feeling better, use the “I’m good now!” button to let
            the team know you’re okay.
          </p>
        )}
      </aside>
      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}
      {chat?.notice && (
        <output className={styles.notice} aria-label="Webchat availability">
          {chat.notice}
        </output>
      )}
      {!chat && (
        <div className={styles.loading}>
          <p>Connecting to TripSit…</p>
          <button
            type="button"
            onClick={() => {
              setError("");
              setRetry((value) => value + 1);
            }}
          >
            Try connecting again
          </button>
        </div>
      )}
      {(!chat || ["NEW", "PAUSED", "BLOCKED"].includes(chat.status)) && (
        <aside className={styles.resources} aria-label="Other support options">
          <h2>Other support options</h2>
          <p>
            Not in an emergency, but still want to talk to a mental health
            advisor? Warm lines provide non-crisis mental health support and
            guidance from trained volunteers.{" "}
            <a
              href="https://warmline.org/warmdir.html#directory"
              target="_blank"
              rel="noreferrer"
            >
              Find a warm line
            </a>
          </p>
          <p>
            The wonderful people at the Fireside project can also help you
            through a rough trip.{" "}
            <a
              href="https://firesideproject.org/"
              target="_blank"
              rel="noreferrer"
            >
              Visit the Fireside Project
            </a>
          </p>
        </aside>
      )}
      {chat?.status === "NEW" && (
        <form onSubmit={requestHelp} className={styles.intake}>
          <h2>Tell us what’s going on</h2>
          <label htmlFor="chat-name">What should we call you?</label>
          <input
            id="chat-name"
            name="displayName"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            aria-describedby="chat-name-help"
            autoComplete="nickname"
            maxLength={32}
            required
            disabled={busy}
          />
          <p id="chat-name-help" className={styles.hint}>
            This browser remembers your name for next time. You can change it.
          </p>
          <label htmlFor="chat-triage">
            What substance? How much taken? How long ago?
          </label>
          <input
            id="chat-triage"
            name="triage"
            maxLength={120}
            aria-describedby="triage-help"
            disabled={busy}
          />
          <p id="triage-help" className={styles.hint}>
            Leave this blank if your situation isn’t about a substance.
          </p>
          <label htmlFor="chat-intro">
            What’s going on? Give us the details!
          </label>
          <textarea
            id="chat-intro"
            name="intro"
            rows={4}
            maxLength={1100}
            required
            disabled={busy}
          />
          <p className={styles.hint}>
            Your name, answers and messages are shared with TripSit volunteers
            in a private Discord thread.{" "}
            <Link href="/tripbot/privacy#Guest_webchat">Privacy policy</Link>.
          </p>
          <div>
            <label className={styles.contextOption}>
              <input
                type="checkbox"
                checked={shareContext}
                onChange={(event) => chooseContext(event.target.checked)}
                aria-describedby="chat-context-help"
                disabled={busy}
              />{" "}
              Share my local time and request count (optional)
            </label>
            <p id="chat-context-help" className={styles.hint}>
              If you choose this, we save a resettable request count in this
              browser and share it with volunteers along with your local time.
              You can get help without sharing.
            </p>
          </div>
          <button type="submit" disabled={busy || !connected}>
            {busy ? "Opening your chat…" : "Ask for support"}
          </button>
        </form>
      )}
      {chat && chat.status !== "NEW" && (
        <div className={styles.conversation}>
          {chat.intake && (
            <details className={styles.requestSummary}>
              <summary>
                Your request{chat.displayName ? `, ${chat.displayName}` : ""}
              </summary>
              <dl>
                <div>
                  <dt>You’ve taken</dt>
                  <dd>{chat.intake.triage || "No substance details given"}</dd>
                </div>
                <div>
                  <dt>Your issue</dt>
                  <dd>{chat.intake.intro}</dd>
                </div>
              </dl>
            </details>
          )}
          <div className={styles.toolbar}>
            <h2>{statusText[chat.status] ?? "Your conversation"}</h2>
            {writable && (
              <button
                className={styles.secondary}
                type="button"
                disabled={busy}
                onClick={() => void endConversation()}
              >
                I’m good now!
              </button>
            )}
          </div>
          {chat.status === "FAILED" && (
            <p>
              Your request was saved, but we couldn’t finish opening the
              conversation. Please contact{" "}
              <a href="mailto:discord@tripsit.me">discord@tripsit.me</a> for
              help. Don’t submit the request again.
            </p>
          )}
          {["EXPIRED", "ARCHIVED", "CLOSED", "RESOLVED"].includes(
            chat.status,
          ) && (
            <div>
              <p>
                {chat.status === "EXPIRED"
                  ? "This conversation is no longer available. You can start a new request using your saved name."
                  : "This conversation is read-only. Start a new request with fresh substance details and a new question."}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void restartConversation()}
              >
                {busy ? "Starting…" : "Start a new conversation"}
              </button>
            </div>
          )}
          <div
            ref={log}
            className={styles.messages}
            role="log"
            aria-label="Conversation"
            aria-live="polite"
            aria-relevant="additions text"
            onScroll={() => {
              const element = log.current;
              if (element)
                nearBottom.current =
                  element.scrollHeight -
                    element.scrollTop -
                    element.clientHeight <
                  80;
            }}
          >
            {chat.messages.length >= 100 && (
              <p className={styles.hint}>Showing the latest 100 messages.</p>
            )}
            {writable && chat.messages.length === 0 && (
              <div className={styles.waiting}>
                <p>You’re in the right place.</p>
                <p className={styles.hint}>
                  Your request is with the team. A volunteer will reply here as
                  soon as they’re available. You can add anything else below.
                </p>
              </div>
            )}
            {chat.messages.map((message) => (
              <article
                key={message.id}
                className={message.guest ? styles.guest : styles.message}
              >
                <div className={styles.byline}>
                  <strong>
                    {message.guest
                      ? `${chat.displayName} (you)`
                      : message.author}
                  </strong>
                  <time dateTime={message.at}>
                    {new Date(message.at).toLocaleTimeString([], {
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </time>
                </div>
                <p>{message.text}</p>
              </article>
            ))}
          </div>
          {writable && (
            <form className={styles.composer} onSubmit={send}>
              <label htmlFor="chat-message">Your message</label>
              <textarea
                id="chat-message"
                rows={2}
                maxLength={2000}
                value={draft}
                readOnly={Boolean(pending)}
                onChange={(event) => setDraft(event.target.value)}
                disabled={busy}
              />
              <div className={styles.sendRow}>
                <span className={styles.hint}>{draft.length}/2,000</span>
                {pending && !busy && (
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() => {
                      setPending(null);
                      setDraft("");
                      setError("");
                    }}
                  >
                    Continue without resending
                  </button>
                )}
                <button
                  type="submit"
                  disabled={busy || !connected || (!pending && !draft.trim())}
                >
                  {sendLabel}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
      <footer className={styles.privacy}>
        <details>
          <summary>Privacy and your conversation</summary>
          <p>
            Your conversation is stored in Discord and removed on TripSit’s
            support-ticket schedule, normally six days. TripBot stores your
            chosen name and session details, with a brief message cache. Losing
            or clearing your browser session removes your access. Your chosen
            name is also saved in this browser for future requests; deleting
            your conversation clears it. The saved name and optional request
            count have no automatic expiry.{" "}
            <Link href="/tripbot/privacy#Guest_webchat">Privacy policy</Link>
            {"."}
          </p>
          <p>
            {shareContext
              ? `Opted-in requests recorded in this browser: ${requestCount}. `
              : "The optional request count is only read or updated after you choose to share it. "}
            Resetting clears the saved count and turns off saving and sharing.
            Deleting your conversation also clears the saved name and count. The
            count is resettable browser history, not verified user history;
            local time uses your device setting. Clearing the count does not
            change previous Discord intakes, which follow the conversation
            deletion schedule.
          </p>
          <p>
            To protect volunteers from abuse, TripBot stores a keyed network
            hash with your session. Moderators can block that network until they
            remove the ban. Clearing browser storage or deleting a conversation
            does not remove a network ban. Shared networks may affect other
            visitors. Contact{" "}
            <a href="mailto:discord@tripsit.me">discord@tripsit.me</a> about a
            block.
          </p>
          <button
            type="button"
            className={styles.secondary}
            disabled={busy}
            onClick={() => {
              chooseContext(false);
            }}
          >
            Reset request count
          </button>
          {chat &&
            chat.privacyAvailable !== false &&
            !["EXPIRED", "DELETED"].includes(chat.status) && (
              <>
                <a href={`${base}/privacy`} target="_blank" rel="noreferrer">
                  View my session data
                </a>
                <button
                  className={styles.secondary}
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete my conversation
                </button>
                {confirmDelete && (
                  <div className={styles.deleteConfirm}>
                    <p>
                      Delete your conversation and staff discussion from
                      Discord, plus your guest session data? This cannot be
                      undone.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void endConversation(true)}
                    >
                      Delete permanently
                    </button>
                    <button
                      type="button"
                      className={styles.secondary}
                      onClick={() => setConfirmDelete(false)}
                    >
                      Keep my conversation
                    </button>
                  </div>
                )}
              </>
            )}
        </details>
      </footer>
    </section>
  );
}
