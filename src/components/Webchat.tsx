import {
  ReactNode,
  SubmitEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import styles from "./webchat.module.css";
import WebchatBackup from "./WebchatBackup";
import { forgetWebchatGuest } from "./webchatGuest";
import {
  maxRequestCount,
  readDisplayName,
  readRequestCount,
  rememberDisplayName,
  rememberRequestCount,
} from "./webchatPrivacy";
import WebchatEmojiPicker from "./WebchatEmojiPicker";
import WebchatPicture, { ChatMedia } from "./WebchatPicture";
import WebchatResources from "./WebchatResources";
import {
  forgetAlertPreferences,
  readSoundOn,
  rememberSoundOn,
  replyChime,
  useTabAlerts,
} from "./webchatAlerts";

type ChatMessage = {
  id: string;
  author: string;
  text: string;
  at: string;
  guest: boolean;
  // Pictures a volunteer shared. A guest's own messages never have any: guests send text only.
  media?: ChatMedia[];
};
type ChatState = {
  status: string;
  notice?: string;
  privacyAvailable?: boolean;
  displayName: string | null;
  messages: ChatMessage[];
  intake?: { triage: string; intro: string } | null;
  // Whether the guest can send messages. Older TripBot versions leave it out (see canWrite).
  writable?: boolean;
  // When a volunteer pressed "Get their attention", for two minutes after. Older TripBot versions leave it out.
  attentionAt?: string | null;
};
type SessionData = {
  displayName: string | null;
  startedAt: string | null;
  expiresAt: string;
  conversation: ChatState;
  note: string;
  protection?: { networkRecorded: boolean; networkBanActive: boolean };
};

const privateStatuses = new Set([
  "OPEN",
  "OWNED",
  "RESOLVED",
  "CLOSED",
  "ARCHIVED",
  "PREPARING",
  "FAILED",
]);
const confirmedStatuses = new Set([
  "OPEN",
  "OWNED",
  "RESOLVED",
  "CLOSED",
  "ARCHIVED",
]);

function hasPrivateContent(chat: ChatState | null): boolean {
  return Boolean(
    chat &&
    (privateStatuses.has(chat.status) || chat.intake || chat.messages.length),
  );
}

function canStreamChat(chat: ChatState | null, backup: string | null): boolean {
  return Boolean(chat && !backup && confirmedStatuses.has(chat.status));
}

function canSendMessage(
  busy: boolean,
  connected: boolean,
  pending: boolean,
  draft: string,
): boolean {
  return !busy && connected && (pending || Boolean(draft.trim()));
}
class ChatError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}
export function forgetChatDetails() {
  rememberDisplayName("");
  rememberRequestCount(0);
  forgetAlertPreferences();
  forgetWebchatGuest();
}

const base = "/api/v2/webchat";
const active = new Set(["OPEN", "OWNED"]);
const statusText: Record<string, string> = {
  PREPARING: "Opening your conversation…",
  FAILED: "We couldn’t open your conversation",
  OPEN: "Waiting for a volunteer",
  OWNED: "A volunteer is helping",
  RESOLVED: "A volunteer marked this resolved",
  CLOSED: "Conversation ended",
  ARCHIVED: "Conversation archived",
  DELETED: "Conversation deleted",
  EXPIRED: "Your session has expired",
  PAUSED: "Webchat is paused",
  BLOCKED: "Webchat access is blocked",
};
const cannotConnect = "Chat could not connect. Please try again.";
const unconfirmed =
  "We couldn’t confirm your message arrived. Wait a few seconds, then press “Check delivery”. It won’t be sent twice.";
const backupReason = {
  outage: "Our chat service isn’t responding right now.",
  unavailable: "Our chat service can’t open new conversations right now.",
  chosen: "Volunteers in public chat can’t see your earlier conversation.",
};
async function api<T>(
  path: string,
  method = "GET",
  body?: object,
  timeout = 25000,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    // Offline, blocked, or timed out
    throw new ChatError(0, cannotConnect);
  }
  const result = await response.json().catch(() => null);
  // An answer that isn't JSON came from something other than TripBot, such as a proxy's error page.
  if (!response.ok || !result || typeof result !== "object")
    throw new ChatError(
      response.ok ? 0 : response.status,
      result?.error ?? result?.message ?? cannotConnect,
      result?.code,
    );
  return result;
}

// The session, and its cookie, are created just before the first request, not when the page opens. A request
// whose answer is slow or lost can then still be picked up from the session.
async function openRequest(
  body: object,
  newSession: boolean,
  onSubmit: () => void,
): Promise<ChatState> {
  const session = newSession
    ? await api<ChatState>("/session", "POST", {})
    : await loadChatState();
  // Paused, unavailable, or already past the form (perhaps in another tab): there's nothing to send.
  if (session.status !== "NEW") return session;
  onSubmit();
  return api<ChatState>("/request", "POST", body);
}

const formText = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
};

// TripBot didn't answer: no response, a server or proxy error, a missing route, a rate limit or a
// refused origin. A pause or block by the support team is a real answer, not an outage.
function isOutage(failure: unknown): boolean {
  if (!(failure instanceof ChatError)) return true;
  if (["PAUSED", "BLOCKED"].includes(failure.code ?? "")) return false;
  return (
    failure.status === 0 ||
    failure.status >= 500 ||
    [403, 404, 429].includes(failure.status)
  );
}

// Opening the page creates nothing: without a session cookie TripBot answers NEW, and the session is
// created when the visitor asks for support (POST /request).
const loadChatState = (timeout?: number) =>
  api<ChatState>("/session", "GET", undefined, timeout);

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
// Today's messages show the time; older ones also show the day.
function sentAt(at: string): string {
  const date = new Date(at);
  const options: Intl.DateTimeFormatOptions = {
    hour: "numeric",
    minute: "2-digit",
  };
  if (!sameDay(date, new Date())) {
    options.month = "short";
    options.day = "numeric";
  }
  return date.toLocaleString([], options);
}

// Not URL.canParse, which older phones' browsers lack.
function isWebAddress(text: string): boolean {
  try {
    return new URL(text).host !== "";
  } catch {
    return false;
  }
}
const trailing = new Set([".", ",", "!", "?", ";", ":", "'", '"', ")", "]"]);
// Web links in volunteers' messages become links that open in a new tab, without telling the
// linked site where the visitor came from. Everything else stays text.
function withLinks(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(/https?:\/\/[^\s<>]+/g)) {
    let url = match[0];
    while (
      url.length &&
      trailing.has(url[url.length - 1]) &&
      !(url.endsWith(")") && url.includes("("))
    )
      url = url.slice(0, -1);
    if (isWebAddress(url)) {
      parts.push(
        text.slice(last, match.index),
        <a
          key={match.index}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
        >
          {url}
        </a>,
      );
      last = match.index + url.length;
    }
  }
  parts.push(text.slice(last));
  return parts;
}

// A message's words, with volunteers' links made clickable, and any pictures a volunteer shared.
function MessageBody({ message }: Readonly<{ message: ChatMessage }>) {
  const pictures = message.guest ? [] : (message.media ?? []);
  return (
    <>
      {message.text && (
        <p>{message.guest ? message.text : withLinks(message.text)}</p>
      )}
      {pictures.map((media, index) => (
        <WebchatPicture
          key={`${message.id}-${index}`}
          src={`${base}/media/${message.id}/${index}`}
          media={media}
        />
      ))}
    </>
  );
}

const onlyText =
  "Only text can be sent here, so pictures and files can’t be added.";
// Pasting or dropping a picture or file into the message box is refused, with a word why. Text still pastes.
function refuseFiles(
  event: { preventDefault: () => void },
  data: DataTransfer | null,
  report: (message: string) => void,
) {
  const types = Array.from(data?.types ?? []);
  if (!types.includes("Files") || types.includes("text/plain")) return;
  event.preventDefault();
  report(onlyText);
}

// An ended conversation. Asking for help again picks the same conversation back up while TripBot still
// has it, so the team can see what was said; only an expired session starts over.
function EndedNotice({
  status,
  busy,
  onRestart,
}: Readonly<{ status: string; busy: boolean; onRestart: () => void }>) {
  const expired = status === "EXPIRED";
  let label = expired ? "Start a new conversation" : "I need help again";
  if (busy) label = "Starting…";
  return (
    <div className={styles.callout}>
      <p>
        {expired
          ? "This conversation is no longer available. You can start a new request."
          : "This conversation has ended. If you need help again, we’ll pick it back up here so the team can see what you talked about."}
      </p>
      <button type="button" disabled={busy} onClick={onRestart}>
        {label}
      </button>
    </div>
  );
}

// A volunteer's "resolved" leaves the chat open until the guest ends it, where TripBot says so.
const canWrite = (chat: ChatState | null): boolean =>
  chat !== null && (chat.writable ?? active.has(chat.status));
const inConversation = (chat: ChatState | null): chat is ChatState =>
  chat !== null && chat.status !== "NEW";

function connectionLabel(
  status: string | undefined,
  connected: boolean,
): string {
  if (status === "PAUSED") return "Webchat paused";
  if (status === "BLOCKED") return "Access blocked";
  if (status === "EXPIRED" || status === "DELETED") return "Session ended";
  return connected ? "Connected" : "Connecting…";
}

const longDate = (at: string | null) =>
  at
    ? new Date(at).toLocaleString([], {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Not yet";
const yesNo = (value: boolean | undefined) => (value ? "Yes" : "No");

// What TripBot stores for this browser's session, shown on the page with a copy to download.
function SessionDataPanel({ data }: Readonly<{ data: SessionData | null }>) {
  if (!data) return null;
  return (
    <section className={styles.sessionData} aria-label="Your data">
      <dl>
        <dt>Chosen name</dt>
        <dd>{data.displayName ?? "None"}</dd>
        <dt>Conversation started</dt>
        <dd>{longDate(data.startedAt)}</dd>
        <dt>This browser’s access ends</dt>
        <dd>{longDate(data.expiresAt)}</dd>
        <dt>Messages in the conversation</dt>
        <dd>{data.conversation.messages.length}</dd>
        <dt>Network record kept</dt>
        <dd>{yesNo(data.protection?.networkRecorded)}</dd>
        <dt>Network blocked</dt>
        <dd>{yesNo(data.protection?.networkBanActive)}</dd>
      </dl>
      <p>{data.note}</p>
      <a href={`${base}/privacy`} download="tripsit-chat-data.json">
        Download a copy
      </a>
    </section>
  );
}

// The status pill's colour: connected, still connecting, or no chat to be had right now.
function connectionTone(status: string | undefined, connected: boolean) {
  if (["PAUSED", "BLOCKED", "EXPIRED", "DELETED"].includes(status ?? ""))
    return "off";
  return connected ? "on" : "waiting";
}

function ChatHeader({
  title,
  intro,
  connection,
}: Readonly<{
  title: string;
  intro: string;
  connection?: { text: string; tone: string };
}>) {
  return (
    <header className={styles.heading}>
      <div className={styles.topBar}>
        <div className={styles.headerControls}>
          {connection ? (
            <output className={styles.connection} data-tone={connection.tone}>
              <span>{connection.text}</span>
            </output>
          ) : null}
          <WebchatResources />
        </div>
      </div>
      <div className={styles.titles}>
        <h1>{title}</h1>
        <p>{intro}</p>
      </div>
    </header>
  );
}

// The team's test page never offers public chat: a "test" there would reach the real channel, unmarked.
function GuestOnly({
  testPass,
  instead = null,
  children,
}: Readonly<{ testPass?: string; instead?: ReactNode; children: ReactNode }>) {
  return testPass ? instead : children;
}

function TestUnavailable({ retry }: Readonly<{ retry: () => void }>) {
  return (
    <section className={styles.shell} aria-label="TripSit support chat">
      <ChatHeader
        title="The new chat isn’t available."
        intro="There’s nothing to test right now."
      />
      <div className={styles.notice}>
        <p>
          <output>
            TripBot’s webchat is switched off or isn’t responding.
          </output>
        </p>
        <button type="button" onClick={retry}>
          Try again
        </button>
      </div>
    </section>
  );
}

// Explain why public chat is offered before loading third-party content.
function BackupView({
  reason,
  retry,
  forget,
  onJoin,
}: Readonly<{
  reason: string;
  retry: () => void;
  forget: () => void;
  onJoin: () => void;
}>) {
  return (
    <section className={styles.shell} aria-label="TripSit support chat">
      <ChatHeader
        title="A place to talk it through."
        intro="Talk to our volunteer support team."
      />
      <aside className={styles.notice} aria-label="Before we talk">
        <p>
          We’re volunteers, not medical professionals. If this is a medical
          emergency please contact your local emergency services: we do not call
          EMS on behalf of anyone.
        </p>
      </aside>
      <p className={styles.hint}>
        <output>{reason}</output>
      </p>
      <WebchatBackup retry={retry} forget={forget} onJoin={onJoin} />
    </section>
  );
}

// testPass: from the team portal's test page. TripBot then alerts Tripsitters
// only and marks the request as a test.
export default function Webchat({
  testPass,
}: Readonly<{ testPass?: string }> = {}) {
  // Keep private requests paused while the public chat choice is visible.
  const [backup, setBackup] = useState<string | null>(null);
  const backupShown = useRef(false);
  const showBackup = useCallback((reason: string) => {
    backupShown.current = true;
    setBackup(reason);
  }, []);
  // What the visitor wrote, so trying again after a failed opening doesn't mean writing it all again.
  const [retryIntake, setRetryIntake] = useState<{
    triage: string;
    intro: string;
  } | null>(null);
  const loaded = useRef(false);
  // Whether this page already has a session: TripBot's cookie is HttpOnly, so the page can't look.
  const haveSession = useRef(false);
  const pollFailures = useRef(0);
  const [unreachable, setUnreachable] = useState(false);
  const [chat, setChat] = useState<ChatState | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [displayName, setDisplayName] = useState("");
  const firstIntake = useRef(true);
  const [saveName, setSaveName] = useState(false);
  const saveOnConfirmation = useRef(false);
  const countOnConfirmation = useRef<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  // This tab's request is on its way, sent when nothing was open: the conversation that follows is its own,
  // so it shows without Resume. One opened anywhere else stays hidden.
  const ownRequest = useRef(false);
  const [discreet, setDiscreet] = useState(false);
  const [cleared, setCleared] = useState(false);
  const privateContent = hasPrivateContent(chat);
  const concealed = privateContent && !revealed;
  const [requestCount, setRequestCount] = useState(0);
  const [shareContext, setShareContext] = useState(false);
  const contextEnabled = useRef(false);
  const [pending, setPending] = useState<{
    requestId: string;
    text: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const privacyRevision = useRef(0);
  const [sessionData, setSessionData] = useState<SessionData | null>(null);
  const [retry, setRetry] = useState(0);
  const deleted = useRef(false);
  const log = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const nearBottom = useRef(true);
  const [soundOn, setSoundOn] = useState(readSoundOn);
  const { noteMessages, noteAttention } = useTabAlerts(
    soundOn,
    discreet || concealed || Boolean(backup),
  );
  useEffect(() => {
    if (!chat || backup) return;
    noteAttention(chat.attentionAt);
    noteMessages(chat.messages);
  }, [chat, backup, noteAttention, noteMessages]);
  const acceptState = useCallback((state: ChatState) => {
    if (deleted.current) return;
    loaded.current = true;
    // TripBot can't open a conversation right now; one already open keeps working.
    if (state.status === "UNAVAILABLE") {
      backupShown.current = true;
      setBackup(backupReason.unavailable);
    }
    setChat(state);
    if (["NEW", "EXPIRED", "DELETED"].includes(state.status)) {
      setRevealed(false);
    } else if (ownRequest.current) setRevealed(true);
    setRequestCount(contextEnabled.current ? readRequestCount() : 0);
    setConnected(true);
    if (firstIntake.current && state.status === "NEW") {
      firstIntake.current = false;
      setDisplayName(readDisplayName());
    }
    if (confirmedStatuses.has(state.status)) {
      setRetryIntake(null);
      if (saveOnConfirmation.current && state.displayName) {
        rememberDisplayName(state.displayName);
      }
      saveOnConfirmation.current = false;
      if (contextEnabled.current && countOnConfirmation.current !== null) {
        const count = Math.max(readRequestCount(), countOnConfirmation.current);
        rememberRequestCount(count);
        setRequestCount(count);
      }
      countOnConfirmation.current = null;
    }
  }, []);

  const streamConnected = useRef(false);
  const streamRevision = useRef(0);
  const [streamAttempt, setStreamAttempt] = useState(0);
  const streamEligible = canStreamChat(chat, backup);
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
    if (backup) return;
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
      // Nothing has loaded because TripBot can't be reached: the visitor gets the backup chat, not a dead page.
      if (!loaded.current && isOutage(failure)) {
        showBackup(backupReason.outage);
        return false;
      }
      if (initial)
        setError(
          failure instanceof Error
            ? failure.message
            : "Chat could not connect.",
        );
      // After about half a minute without an answer, offer the backup chat; keep trying meanwhile.
      pollFailures.current += 1;
      if (pollFailures.current >= 3) setUnreachable(true);
      delay = Math.min(delay * 2, 30000);
      return true;
    };
    let polling = false;
    let stopped = false;
    const poll = async (initial = false) => {
      if (deleted.current || backupShown.current) return;
      polling = true;
      try {
        const revision = streamRevision.current;
        const state = await loadChatState(loaded.current ? undefined : 8000);
        if (cancelled || deleted.current) return;
        if (revision === streamRevision.current) acceptState(state);
        pollFailures.current = 0;
        setUnreachable(false);
        delay = streamConnected.current ? 30000 : 5000;
        stopped = ["DELETED", "EXPIRED"].includes(state.status);
      } catch (failure) {
        stopped = !onPollFailure(failure, initial);
      }
      polling = false;
      if (!stopped && !cancelled) timer = setTimeout(schedulePoll, delay);
    };
    function schedulePoll() {
      if (document.hidden) timer = setTimeout(poll, 30000);
      else void poll();
    }
    // Coming back to the tab checks at once instead of waiting out a hidden tab's slower checks.
    const checkNow = () => {
      if (document.hidden || polling || stopped || cancelled) return;
      clearTimeout(timer);
      void poll();
    };
    document.addEventListener("visibilitychange", checkNow);
    void poll(true);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkNow);
    };
  }, [acceptState, retry, showBackup, backup]);

  useEffect(() => {
    if (nearBottom.current && log.current)
      log.current.scrollTop = log.current.scrollHeight;
  }, [chat?.messages, concealed]);

  function chooseContext(enabled: boolean) {
    contextEnabled.current = enabled;
    setShareContext(enabled);
    if (!enabled) {
      countOnConfirmation.current = null;
      rememberRequestCount(0);
    }
    setRequestCount(enabled ? readRequestCount() : 0);
  }
  async function requestHelp(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setCleared(false);
    saveOnConfirmation.current = false;
    countOnConfirmation.current = null;
    const revision = privacyRevision.current;
    const data = new FormData(event.currentTarget);
    setRetryIntake({
      triage: formText(data, "triage"),
      intro: formText(data, "intro"),
    });
    const requestNumber = shareContext
      ? Math.min(readRequestCount() + 1, maxRequestCount)
      : 0;
    setBusy(true);
    setError("");
    try {
      const state = await openRequest(
        {
          displayName: data.get("displayName"),
          triage: data.get("triage"),
          intro: data.get("intro"),
          ...(testPass ? { testPass } : {}),
          ...(shareContext
            ? {
                browserContext: {
                  requestNumber,
                  utcOffsetMinutes: new Date().getTimezoneOffset(),
                },
              }
            : {}),
        },
        !haveSession.current,
        () => {
          // A privacy reset may have happened while the session was opening.
          if (revision !== privacyRevision.current) return;
          ownRequest.current = true;
          saveOnConfirmation.current = saveName;
          countOnConfirmation.current = shareContext ? requestNumber : null;
        },
      );
      haveSession.current = true;
      acceptState(state);
    } catch (failure) {
      await recoverRequest(failure);
    } finally {
      ownRequest.current = false;
      setBusy(false);
    }
  }
  async function recoverRequest(failure: unknown) {
    if (failure instanceof ChatError && failure.code === "UNAVAILABLE") {
      showBackup(backupReason.unavailable);
      return;
    }
    // A lost response may still have created the request. Resume before permitting another submission.
    let state: ChatState | null = null;
    try {
      state = await api<ChatState>("/session");
    } catch {
      setConnected(false);
    }
    if (state && state.status !== "NEW") {
      acceptState(state);
      return;
    }
    // TripBot couldn't take the request at all, so a volunteer in the backup chat can.
    if (isOutage(failure)) {
      showBackup(backupReason.outage);
      return;
    }
    setError(
      failure instanceof Error
        ? failure.message
        : "Your request could not be confirmed.",
    );
  }
  async function send(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !canWrite(chat)) return;
    const message = pending ?? {
      requestId: crypto.randomUUID(),
      text: draft.trim(),
    };
    if (!message.text) return;
    setPending(message);
    setBusy(true);
    setError("");
    let refresh = true;
    try {
      const result = await api<{ uncertain: boolean }>(
        "/messages",
        "POST",
        message,
      );
      if (result.uncertain) setError(unconfirmed);
      else {
        setDraft("");
        setPending(null);
        nearBottom.current = true;
      }
    } catch (failure) {
      // TripBot answered that nothing was posted (including a closed chat or a rate limit), so the
      // message stays in the box to change or send again. Otherwise it may have arrived.
      if (
        failure instanceof ChatError &&
        (failure.code === "NOT_SENT" ||
          (failure.status >= 400 && failure.status < 500))
      ) {
        setPending(null);
        setError(failure.message);
      } else {
        refresh = false;
        setError(unconfirmed);
      }
    } finally {
      setBusy(false);
    }
    if (!refresh) return;
    const state = await api<ChatState>("/session").catch(() => null);
    if (state) acceptState(state);
  }
  // `retrying`: a request that never finished opening. TripBot closes it, and the form keeps what was written.
  async function restartConversation(retrying = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const state = await api<ChatState>("/session", "POST", { restart: true });
      haveSession.current = true;
      if (state.status === "NEW") leavePrivateView();
      countOnConfirmation.current = null;
      if (!retrying) {
        setRetryIntake(null);
        setSaveName(false);
        saveOnConfirmation.current = false;
        if (state.status === "NEW") {
          firstIntake.current = false;
          const previous =
            chat?.status === "EXPIRED" ? null : chat?.displayName;
          setDisplayName(cleared ? "" : (previous ?? readDisplayName()));
        }
      }
      // An older TripBot can't restart a failed request.
      else if (state.status === "FAILED")
        setError(
          "We couldn’t start again. A volunteer in our backup chat can help instead.",
        );
      streamRevision.current += 1;
      setSessionData(null);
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
  async function showSessionData() {
    setError("");
    const revision = ++privacyRevision.current;
    try {
      const data = await api<SessionData>("/privacy");
      if (revision === privacyRevision.current) setSessionData(data);
    } catch (failure) {
      if (revision === privacyRevision.current)
        setError(failure instanceof Error ? failure.message : cannotConnect);
    }
  }
  // Deleting cleared the session cookie, so this only goes back to the form: as on a first visit, nothing is
  // created until the visitor asks for support.
  function startAfterDeletion() {
    leavePrivateView();
    countOnConfirmation.current = null;
    deleted.current = false;
    haveSession.current = false;
    streamRevision.current += 1;
    setRetryIntake(null);
    setSessionData(null);
    setError("");
    setChat({ status: "NEW", displayName: null, messages: [] });
    setRetry((value) => value + 1);
  }
  function forgetDetails() {
    firstIntake.current = false;
    privacyRevision.current += 1;
    saveOnConfirmation.current = false;
    countOnConfirmation.current = null;
    setSaveName(false);
    setDisplayName("");
    setRetryIntake(null);
    setSessionData(null);
    contextEnabled.current = false;
    setShareContext(false);
    setRequestCount(0);
    forgetChatDetails();
    setSoundOn(true);
    setCleared(true);
  }
  function retryPrivate() {
    backupShown.current = false;
    loaded.current = false;
    pollFailures.current = 0;
    leavePrivateView();
    setBackup(null);
    setUnreachable(false);
    setError("");
    setConnected(false);
    setChat(null);
    setRetry((value) => value + 1);
  }
  function leavePrivateView() {
    privacyRevision.current += 1;
    ownRequest.current = false;
    setRevealed(false);
    setConfirmDelete(false);
    setSessionData(null);
  }
  function toggleSound() {
    const on = !soundOn;
    setSoundOn(on);
    rememberSoundOn(on);
    // A click lets the browser play it, so the visitor hears what they've turned on.
    if (on) void replyChime();
  }
  async function endConversation(remove = false) {
    setBusy(true);
    setError("");
    try {
      if (remove) {
        await api("/session", "DELETE");
        deleted.current = true;
        forgetDetails();
        leavePrivateView();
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
  const writable = canWrite(chat);
  // The message box grows with the message, up to its CSS max-height, and then scrolls.
  useLayoutEffect(() => {
    const box = composer.current;
    if (!box) return;
    box.style.height = "auto";
    const height = box.scrollHeight + box.offsetHeight - box.clientHeight;
    if (box.scrollHeight > 0) box.style.height = `${String(height)}px`;
  }, [draft, writable, concealed]);
  const connectionText = connectionLabel(chat?.status, connected);
  const canSend = canSendMessage(busy, connected, Boolean(pending), draft);
  let sendLabel = "Send message";
  if (pending) sendLabel = "Check delivery";
  if (busy) sendLabel = "Sending…";
  const backupButton = (
    <GuestOnly testPass={testPass}>
      <button
        type="button"
        className={styles.secondary}
        onClick={() => showBackup(backupReason.chosen)}
      >
        Use the backup chat
      </button>
    </GuestOnly>
  );
  if (backup)
    return (
      <GuestOnly
        testPass={testPass}
        instead={<TestUnavailable retry={retryPrivate} />}
      >
        <BackupView
          reason={backup}
          retry={retryPrivate}
          forget={forgetDetails}
          onJoin={() => {
            leavePrivateView();
            setRetryIntake(null);
            setDraft("");
            setPending(null);
          }}
        />
      </GuestOnly>
    );
  const controls = (
    <fieldset className={styles.privacyControls} aria-label="Privacy controls">
      {privateContent && !concealed && (
        <button
          type="button"
          className={styles.secondary}
          onClick={leavePrivateView}
        >
          Hide conversation
        </button>
      )}
      <button
        type="button"
        className={styles.secondary}
        aria-pressed={discreet}
        onClick={() => setDiscreet(!discreet)}
      >
        Discreet mode {discreet ? "on" : "off"}
      </button>
      <button
        type="button"
        className={styles.secondary}
        onClick={forgetDetails}
      >
        Forget saved details
      </button>
      {cleared && (
        <p className={styles.hint} aria-live="polite">
          Webchat preferences reset. Your private session is separate.
        </p>
      )}
    </fieldset>
  );
  if (concealed)
    return (
      <section className={styles.shell} aria-label="TripSit support chat">
        <ChatHeader
          title="Conversation hidden"
          intro="Only resume on a device you trust."
        />
        <div className={styles.notice}>
          <p>
            Anyone with this browser session can resume. Hiding the chat or
            forgetting saved details does not end the session.
          </p>
          <button type="button" onClick={() => setRevealed(true)}>
            Resume conversation
          </button>
        </div>
        {controls}
      </section>
    );
  return (
    <section
      className={`${styles.shell} ${inConversation(chat) ? styles.inConversation : ""}`}
      aria-label="TripSit support chat"
    >
      <ChatHeader
        title={
          inConversation(chat)
            ? "Your conversation"
            : "A place to talk it through."
        }
        intro="One conversation with our volunteer support team."
        connection={{
          text: connectionText,
          tone: connectionTone(chat?.status, connected),
        }}
      />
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
      {controls}
      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}
      {unreachable && inConversation(chat) && (
        <div className={styles.notice}>
          <p>
            <output>
              We’re having trouble reaching our chat service. We’ll keep trying
              <GuestOnly testPass={testPass} instead=".">
                , or you can talk to a volunteer in our backup chat now.
              </GuestOnly>
            </output>
          </p>
          {backupButton}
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
          <div className={styles.optionCards}>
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
          </div>
        </aside>
      )}
      {chat?.status === "NEW" && (
        <form onSubmit={requestHelp} className={styles.intake}>
          <h2>Tell us what’s going on</h2>
          <div className={styles.fields}>
            <div className={styles.field}>
              <label htmlFor="chat-name">What should we call you?</label>
              <input
                id="chat-name"
                name="displayName"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                aria-describedby="chat-name-help"
                autoComplete="off"
                maxLength={32}
                required
                disabled={busy}
              />
              <p id="chat-name-help" className={styles.hint}>
                A nickname is fine. On a shared device, leave name saving off.
              </p>
              <label className={styles.contextOption}>
                <input
                  type="checkbox"
                  checked={saveName}
                  disabled={busy}
                  onChange={(event) => {
                    setSaveName(event.target.checked);
                    if (!event.target.checked) rememberDisplayName("");
                  }}
                />
                <span>Remember my name for 30 days on this device</span>
              </label>
            </div>
            <div className={styles.field}>
              <label htmlFor="chat-triage">
                What substance? How much taken? How long ago?
              </label>
              <input
                autoComplete="off"
                id="chat-triage"
                name="triage"
                defaultValue={retryIntake?.triage}
                maxLength={120}
                aria-describedby="triage-help"
                disabled={busy}
              />
              <p id="triage-help" className={styles.hint}>
                Leave this blank if your situation isn’t about a substance.
              </p>
            </div>
            <div className={`${styles.field} ${styles.wide}`}>
              <label htmlFor="chat-intro">
                What’s going on? Give us the details!
              </label>
              <textarea
                autoComplete="off"
                id="chat-intro"
                name="intro"
                defaultValue={retryIntake?.intro}
                rows={4}
                maxLength={1100}
                required
                disabled={busy}
              />
              <p className={styles.hint}>
                Your name, answers and messages are shared with TripSit
                volunteers in a private Discord thread.{" "}
                <Link href="/tripbot/privacy#Guest_webchat">
                  Privacy policy
                </Link>
                .
              </p>
            </div>
          </div>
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
              If you choose this, we save a request count for 30 days in this
              browser and share it with volunteers along with your local time.
              You can get help without sharing.
            </p>
          </div>
          <button type="submit" disabled={busy || !connected}>
            {busy ? "Opening your chat…" : "Ask for support"}
          </button>
        </form>
      )}
      {inConversation(chat) && (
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
          <div className={styles.chatCard}>
            <div className={styles.toolbar}>
              <h2>{statusText[chat.status] ?? "Your conversation"}</h2>
              {writable && (
                <div className={styles.toolbarActions}>
                  <button
                    className={`${styles.secondary} ${styles.sound}`}
                    type="button"
                    disabled={discreet}
                    aria-pressed={soundOn && !discreet}
                    title="Play a sound when a volunteer replies while you’re away, or asks if you’re still there"
                    onClick={toggleSound}
                  >
                    <span aria-hidden="true">
                      {soundOn && !discreet ? "🔔" : "🔕"}
                    </span>
                    <span className={styles.soundLabel}>Sound</span>
                  </button>
                  <button
                    className={styles.secondary}
                    type="button"
                    disabled={busy}
                    onClick={() => void endConversation()}
                  >
                    I’m good now!
                  </button>
                </div>
              )}
            </div>
            {chat.status === "FAILED" && (
              <div className={styles.callout}>
                <p>
                  We couldn’t finish opening your chat. You can try again
                  <GuestOnly testPass={testPass} instead=".">
                    , or talk to a volunteer in our backup chat.
                  </GuestOnly>
                </p>
                <div className={styles.actions}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void restartConversation(true)}
                  >
                    {busy ? "Starting…" : "Try again"}
                  </button>
                  {backupButton}
                </div>
              </div>
            )}
            {!writable &&
              ["EXPIRED", "ARCHIVED", "CLOSED", "RESOLVED"].includes(
                chat.status,
              ) && (
                <EndedNotice
                  status={chat.status}
                  busy={busy}
                  onRestart={() => void restartConversation()}
                />
              )}
            {chat.status === "DELETED" && (
              <div className={styles.callout}>
                <p>
                  Your conversation was deleted. If you’d like to talk again,
                  you can start a new one.
                </p>
                <button type="button" onClick={startAfterDeletion}>
                  Start a new conversation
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
                  <span className={styles.dots} aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                  <p>You’re in the right place.</p>
                  <p className={styles.hint}>
                    Your request is with the team. A volunteer will reply here
                    as soon as they’re available. You can add anything else
                    below.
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
                    <time dateTime={message.at}>{sentAt(message.at)}</time>
                  </div>
                  <MessageBody message={message} />
                </article>
              ))}
            </div>
            {writable && (
              <form className={styles.composer} onSubmit={send}>
                <label htmlFor="chat-message" className={styles.visuallyHidden}>
                  Your message
                </label>
                <div className={styles.composeRow}>
                  <textarea
                    autoComplete="off"
                    id="chat-message"
                    ref={composer}
                    rows={1}
                    maxLength={2000}
                    value={draft}
                    placeholder="Write a message…"
                    readOnly={Boolean(pending)}
                    enterKeyHint="send"
                    aria-describedby="chat-message-keys"
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      // Enter sends, as in most chats, and Shift+Enter starts a new line. An input
                      // method that is still composing (Japanese, Chinese, …) keeps its Enter.
                      if (
                        event.key !== "Enter" ||
                        event.shiftKey ||
                        event.nativeEvent.isComposing
                      )
                        return;
                      event.preventDefault();
                      if (canSend) event.currentTarget.form?.requestSubmit();
                    }}
                    onPaste={(event) =>
                      refuseFiles(event, event.clipboardData, setError)
                    }
                    onDrop={(event) =>
                      refuseFiles(event, event.dataTransfer, setError)
                    }
                    disabled={busy}
                  />
                  <WebchatEmojiPicker
                    textarea={composer}
                    value={draft}
                    maxLength={2000}
                    onChange={setDraft}
                    disabled={busy || Boolean(pending)}
                  />
                  <button
                    type="submit"
                    className={styles.send}
                    disabled={!canSend}
                  >
                    {sendLabel}
                  </button>
                </div>
                <div className={styles.composeMeta}>
                  <p id="chat-message-keys" className={styles.keysHint}>
                    Enter sends. Shift+Enter starts a new line.
                  </p>
                  {pending !== null && !busy && (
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
                  <span className={styles.count}>{draft.length}/2,000</span>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
      <footer className={styles.privacy}>
        <details>
          <summary>Privacy and your conversation</summary>
          <p>
            Your conversation is stored in Discord and removed on TripSit’s
            support-ticket schedule, normally six days. TripBot stores your
            chosen name and session details, with a brief message cache. Losing
            or clearing your browser session removes your access. Deleting your
            conversation removes the Discord thread straight away. The support
            team’s notes follow the normal moderation schedule.{" "}
            <Link href="/tripbot/privacy#Guest_webchat">Privacy policy</Link>.
          </p>
          <p>
            Name saving and sharing extra context are separate choices. Each
            saved item expires 30 days after its last confirmed opt-in and is
            cleared when you next open Webchat or use it. Forget saved details
            clears Webchat preferences on this device. It does not end your
            session or delete messages. Anyone using this browser can resume a
            hidden conversation. Discreet mode silences private chat alerts and
            uses a neutral tab title for this visit.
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
                <button
                  className={styles.secondary}
                  type="button"
                  disabled={busy}
                  onClick={() => void showSessionData()}
                >
                  Show what’s stored
                </button>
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
                      Delete your conversation from Discord, along with your
                      chosen name and this browser’s access to it? The support
                      team keeps its own notes about the conversation for
                      moderation until they’re removed on the normal schedule.
                      This can’t be undone.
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
                <SessionDataPanel data={sessionData} />
              </>
            )}
        </details>
      </footer>
    </section>
  );
}
