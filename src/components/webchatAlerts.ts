// Getting a visitor's attention when they've looked away from the chat: a volunteer pressing "Get their
// attention" in Discord, or replying while the tab is hidden. Sounds are made with the Web Audio API, so there
// is nothing to download, and browsers only allow them once the visitor has used the page.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

const soundKey = "tripsit.webchat.sound";
const attentionKey = "tripsit.webchat.attention";
export const ATTENTION_TITLE = "🔔 Are you still there?";
// One change a second: far slower than the three flashes a second that can trigger seizures.
const FLASH_EVERY = 1000;
// Several quick replies make one soft chime, not a string of them.
const REPLY_CHIME_GAP = 10_000;
// An exclamation mark in a circle, shown in place of the site's icon while the tab flashes.
const alertIcon = (circle: string, mark: string) =>
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
      // An amber ring, so the dark one shows on a dark tab strip too.
      `<circle cx="16" cy="16" r="14.5" fill="${circle}" stroke="#f2b94b" stroke-width="2"/>` +
      `<rect x="13.5" y="6" width="5" height="13" rx="2.5" fill="${mark}"/>` +
      `<circle cx="16" cy="24.5" r="2.75" fill="${mark}"/></svg>`,
  );
// The flash swaps between two alerts, never back to the plain tab: Chrome slows the timers of a tab that has been
// hidden for a while to about once a minute, and the tab should stand out for all of that minute.
export const ATTENTION_ICONS = [
  alertIcon("#f2b94b", "#14161a"),
  alertIcon("#14161a", "#f2b94b"),
] as const;

/** Whether alert sounds are on. They are unless the visitor turned them off in this browser. */
export function readSoundOn(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(soundKey) !== "off";
  } catch {
    return true;
  }
}
export function rememberSoundOn(on: boolean): void {
  try {
    if (on) localStorage.removeItem(soundKey);
    else localStorage.setItem(soundKey, "off");
  } catch {
    // Storage can be blocked; the choice then lasts until the page closes.
  }
}

type Tone = { frequency: number; start: number; length: number };
let context: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined" || !("AudioContext" in window)) return null;
  context ??= new AudioContext();
  return context;
}

/** Starts the sound system during a click or key press, which some browsers require before it can play. */
export function primeAudio(): void {
  if (context?.state === "running") return;
  audio()
    ?.resume()
    .catch(() => {});
}

// A function, so TypeScript reads the state afresh after awaiting a change to it.
const running = (sound: AudioContext) => sound.state === "running";

async function play(tones: Tone[], volume: number): Promise<void> {
  const sound = audio();
  if (!sound) return;
  if (!running(sound)) {
    // A page the visitor hasn't used yet can't play sound. Its resume() waits until they do, so it's given a
    // moment rather than awaited: a chime that played on their next click would only confuse them.
    await Promise.race([
      sound.resume().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 300)),
    ]);
    if (!running(sound)) return;
  }
  const now = sound.currentTime;
  for (const tone of tones) {
    const oscillator = sound.createOscillator();
    const gain = sound.createGain();
    const start = now + tone.start;
    oscillator.type = "sine";
    oscillator.frequency.value = tone.frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.length);
    oscillator.connect(gain).connect(sound.destination);
    oscillator.start(start);
    oscillator.stop(start + tone.length + 0.05);
  }
}

/** A volunteer asking for the visitor's attention: two rising notes, twice. */
export const attentionChime = () =>
  play(
    [
      { frequency: 659.25, start: 0, length: 0.45 },
      { frequency: 880, start: 0.2, length: 0.6 },
      { frequency: 659.25, start: 0.9, length: 0.45 },
      { frequency: 880, start: 1.1, length: 0.7 },
    ],
    0.3,
  );
/** A reply while the tab is hidden: one soft note. */
export const replyChime = () =>
  play([{ frequency: 880, start: 0, length: 0.4 }], 0.15);

export function forgetAlertPreferences() {
  rememberSoundOn(true);
  try {
    sessionStorage.removeItem(attentionKey);
  } catch {
    // Storage can be blocked.
  }
}

function handledAttention(): string | null {
  try {
    return sessionStorage.getItem(attentionKey);
  } catch {
    return null;
  }
}
function rememberAttention(at: string): void {
  try {
    sessionStorage.setItem(attentionKey, at);
  } catch {
    // Without storage a reload may alert once more.
  }
}

/** Whether the visitor is looking at this tab, rather than another tab, window or app. */
const looking = () => !document.hidden && document.hasFocus();

/**
 * The tab's title and icon while the visitor is away. Replies that arrive while the tab is hidden are counted in
 * its title; a volunteer's request for attention also flashes the title and icon until the visitor looks.
 */
export class TabAlerts {
  private known: Set<string> | null = null;
  private unread = 0;
  private plainTitle: string | null = null;
  // Set while a request for attention flashes the tab, until the visitor looks at it.
  private timer: ReturnType<typeof setInterval> | undefined;
  private phase = 0;
  private lastChime = 0;
  private handled: string | null = null;
  private quiet = false;

  setQuiet(quiet: boolean) {
    this.quiet = quiet;
    if (quiet) this.stop();
  }

  /** New volunteer replies while the tab is hidden: counted in the title, with a soft chime. */
  messages(messages: { id: string; guest: boolean }[], sound: boolean): void {
    const seen = this.known;
    this.known = new Set(messages.map((message) => message.id));
    if (this.quiet || !seen || !document.hidden) return;
    const fresh = messages.filter(
      (message) => !message.guest && !seen.has(message.id),
    ).length;
    if (!fresh) return;
    this.plainTitle ??= document.title;
    this.unread += fresh;
    this.paint();
    if (sound && Date.now() - this.lastChime >= REPLY_CHIME_GAP) {
      this.lastChime = Date.now();
      void replyChime();
    }
  }

  /** A volunteer pressed "Get their attention". Each request alerts once, even if the page reloads. */
  attention(at: string | null | undefined, sound: boolean): void {
    this.handled ??= handledAttention();
    if (!at || at === this.handled) return;
    this.handled = at;
    if (this.quiet) return;
    rememberAttention(at);
    if (sound) {
      // The volunteer's message chimes as well; this one replaces it.
      this.lastChime = Date.now();
      void attentionChime();
    }
    if (looking() || this.timer) return;
    this.plainTitle ??= document.title;
    this.phase = 0;
    this.timer = setInterval(() => {
      this.phase = 1 - this.phase;
      this.paint();
    }, FLASH_EVERY);
    this.paint();
  }

  /** Called when the tab is shown or focused: stops what the visitor has now seen. */
  check(): void {
    if (this.timer && looking()) this.stopFlashing();
    if (!document.hidden) this.unread = 0;
    this.paint();
  }

  /** Puts the title and icon back, as when leaving the page. */
  stop(): void {
    this.stopFlashing();
    this.unread = 0;
    this.paint();
  }

  private stopFlashing(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  private paint(): void {
    const flashing = this.timer !== undefined;
    // Only icons that are flashing, or have just stopped, are touched: setting one makes the browser load it again.
    for (const link of document.querySelectorAll<HTMLLinkElement>(
      'link[rel~="icon"]',
    )) {
      if (flashing) {
        link.dataset.plainHref ??= link.getAttribute("href") ?? "";
        link.setAttribute("href", ATTENTION_ICONS[this.phase]);
      } else if (link.dataset.plainHref !== undefined) {
        link.setAttribute("href", link.dataset.plainHref);
        delete link.dataset.plainHref;
      }
    }
    if (this.plainTitle === null) return;
    const plain = this.unread
      ? `(${this.unread}) ${this.plainTitle}`
      : this.plainTitle;
    if (flashing) document.title = this.phase ? `🔔 ${plain}` : ATTENTION_TITLE;
    else document.title = plain;
    // Back to normal: the page's title is read again next time, in case it changed.
    if (!flashing && !this.unread) this.plainTitle = null;
  }
}

/**
 * The webchat's tab alerts, with `sound` saying whether they may play a chime. Returns what to call with each
 * conversation update: its messages, and when a volunteer last asked for the visitor's attention.
 */
export function useTabAlerts(sound: boolean, quiet = false) {
  const [alerts] = useState(() => new TabAlerts());
  const soundOn = useRef(sound);
  useLayoutEffect(() => {
    alerts.setQuiet(quiet);
    if (!quiet) return;
    const previous = document.title;
    document.title = "TripSit";
    return () => {
      if (document.title === "TripSit") document.title = previous;
    };
  }, [alerts, quiet]);
  useEffect(() => {
    soundOn.current = sound;
  }, [sound]);
  useEffect(() => {
    const check = () => alerts.check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    document.addEventListener("pointerdown", primeAudio, { capture: true });
    document.addEventListener("keydown", primeAudio, { capture: true });
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
      document.removeEventListener("pointerdown", primeAudio, {
        capture: true,
      });
      document.removeEventListener("keydown", primeAudio, { capture: true });
      alerts.stop();
    };
  }, [alerts]);
  const noteMessages = useCallback(
    (messages: { id: string; guest: boolean }[]) =>
      alerts.messages(messages, soundOn.current),
    [alerts],
  );
  const noteAttention = useCallback(
    (at: string | null | undefined) => alerts.attention(at, soundOn.current),
    [alerts],
  );
  return { noteMessages, noteAttention };
}
