import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { RISK, getCombo } from "../components/comboChecker/comboData";
import {
  HUMAN_CHECK_ACTION,
  LIMITS,
} from "../components/comboChecker/comboFeedbackLimits";
import { substanceFromSlug } from "../components/comboChecker/comboLinks";

// Combo chart feedback (#196). The form at /combo/feedback needs no login: the server files
// each message as an issue in TripSit's drug database repository, where the drug team reviews
// ratings. Posting needs COMBO_FEEDBACK_GITHUB_TOKEN, a token that can create issues there.
// Everything sent is public on GitHub, which the form says. What people type goes into the
// issue as plain text, so a submission can't mention, link or reference anything on GitHub.

export const DRUGS_REPO = "TripSit/drugs";

// Bots submit as soon as the page loads; people take longer than this to write anything.
export const MIN_FILL_MS = 3000;
const MAX_FORM_AGE_MS = 24 * 60 * 60 * 1000;

export type FeedbackValues = {
  name: string;
  contact: string;
  message: string;
  // Chart substances' slugs ("mdma"), or "" when not given.
  first: string;
  second: string;
};

export type FeedbackError =
  | "missing-message"
  | "too-long"
  | "same-substance"
  | "rate-limited"
  | "not-verified"
  | "not-configured"
  | "closed"
  | "github-failed";

export const EMPTY_VALUES: FeedbackValues = {
  name: "",
  contact: "",
  message: "",
  first: "",
  second: "",
};

// Drops control characters other than tab and newline, which nobody types into a form.
function printable(text: string): string {
  return [...text]
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code === 9 || code === 10 || (code >= 32 && code !== 127);
    })
    .join("");
}

function clean(value: string | null): string {
  return printable((value ?? "").replaceAll("\r\n", "\n")).trim();
}

// Name and contact are one line each: a newline would let them start Markdown of their own.
function oneLine(value: string | null): string {
  return clean(value).replaceAll(/\s+/g, " ");
}

function knownSlug(value: string | null): string {
  const slug = clean(value).toLowerCase();
  return substanceFromSlug(slug) ? slug : "";
}

// The form's fields, tidied. Unknown substances are dropped rather than refused.
export function feedbackValues(fields: URLSearchParams): FeedbackValues {
  return {
    name: oneLine(fields.get("name")),
    contact: oneLine(fields.get("contact")),
    message: clean(fields.get("message")),
    first: knownSlug(fields.get("first")),
    second: knownSlug(fields.get("second")),
  };
}

export function validationError(values: FeedbackValues): FeedbackError | null {
  if (values.message.length < LIMITS.messageMin) return "missing-message";
  if (
    values.message.length > LIMITS.message ||
    values.name.length > LIMITS.name ||
    values.contact.length > LIMITS.contact
  ) {
    return "too-long";
  }
  if (values.first && values.first === values.second) return "same-substance";
  return null;
}

// A filled-in honeypot field, or a form sent too soon after it was served (or with no time,
// or a time from another day), is a bot. It's told the feedback was sent, so it learns nothing.
export function looksAutomated(fields: URLSearchParams, now: number): boolean {
  if (clean(fields.get("website")) !== "") return true;
  const started = Number(fields.get("started"));
  if (!Number.isFinite(started)) return true;
  const age = now - started;
  return age < MIN_FILL_MS || age > MAX_FORM_AGE_MS;
}

// Browsers say which site a form was posted from. Only this page posts the form, so anything
// else is another site making its visitors' browsers send feedback for it, and it's dropped
// like a bot's. Browsers too old for Sec-Fetch-Site still send Origin; curl sends neither.
export function fromAnotherSite(req: IncomingMessage): boolean {
  const site = req.headers["sec-fetch-site"];
  if (site) return site !== "same-origin" && site !== "none";
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    return new URL(origin).host !== req.headers.host;
  } catch {
    return true; // "null", sent from sandboxed frames and other opaque origins
  }
}

/* ---- Rate limits, per server process ---- */

const WINDOW_MS = 60 * 60 * 1000;
const PER_ADDRESS = 5;
const OVERALL = 30;
const recent = new Map<string, number[]>();
let overall: number[] = [];

export function resetRateLimits(): void {
  recent.clear();
  overall = [];
}

// An IPv6 visitor gets a whole /64 (one home or one server), or one machine could use a new
// address for every submission. IPv4 addresses, including IPv4-mapped IPv6, count one each.
export function rateKey(address: string): string {
  const plain = address
    .toLowerCase()
    .replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "");
  if (isIP(plain) !== 6) return plain;
  const [head, tail = ""] = plain.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = [
    ...left,
    ...new Array<string>(8 - left.length - right.length).fill("0"),
    ...right,
  ];
  const prefix = groups
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16));
  return `${prefix.join(":")}::/64`;
}

// Five issues an hour from one address and thirty from everyone, so a flood can't bury the
// drug team's issue list.
export function allowSubmission(address: string, now: number): boolean {
  const bucket = rateKey(address);
  const since = now - WINDOW_MS;
  overall = overall.filter((time) => time > since);
  for (const [key, times] of recent) {
    const kept = times.filter((time) => time > since);
    if (kept.length === 0) recent.delete(key);
    else recent.set(key, kept);
  }
  const mine = recent.get(bucket) ?? [];
  if (mine.length >= PER_ADDRESS || overall.length >= OVERALL) return false;
  recent.set(bucket, [...mine, now]);
  overall.push(now);
  return true;
}

// Cloudflare's header first, then the proxy chain's first hop, then the socket.
export function clientAddress(req: IncomingMessage): string {
  const header = (name: string) => {
    const value = req.headers[name];
    return (Array.isArray(value) ? value[0] : value) ?? "";
  };
  const candidates = [
    header("cf-connecting-ip").trim(),
    header("x-forwarded-for").split(",")[0].trim(),
    req.socket?.remoteAddress ?? "",
  ];
  return candidates.find((address) => address !== "") ?? "unknown";
}

// The posted form, or null if it isn't a urlencoded form or is too big.
export async function readForm(
  req: IncomingMessage,
): Promise<URLSearchParams | null> {
  const type = String(req.headers["content-type"] ?? "");
  if (!type.startsWith("application/x-www-form-urlencoded")) return null;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > LIMITS.bodyBytes) return null;
    chunks.push(buffer);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

/* ---- The issue ---- */

export type FeedbackIssue = { title: string; body: string; labels: string[] };

// "@name" in a title would read as a mention, so a word joiner goes after every @. Titles
// are plain text, so nothing else in them links or notifies.
function defuse(text: string): string {
  return text.replaceAll("@", "@⁠");
}

// GitHub doesn't wrap lines in a code block, so long ones are broken at spaces.
function wrap(text: string, width = 80): string {
  return text
    .split("\n")
    .map((line) => {
      const lines = [""];
      for (const word of line.split(" ")) {
        const last = lines.length - 1;
        if (lines[last] && lines[last].length + word.length >= width) {
          lines.push(word);
        } else {
          lines[last] = lines[last] ? `${lines[last]} ${word}` : word;
        }
      }
      return lines.join("\n");
    })
    .join("\n");
}

// GitHub renders nothing inside a code block: no mentions (not even &#64;name), references
// to other repositories' issues, links, images or HTML. The fence is longer than any run of
// backticks in the text, so the text can't close it early.
function fenced(text: string): string {
  const runs = text.match(/`+/g) ?? [];
  const longest = Math.max(0, ...runs.map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}text\n${wrap(text)}\n${fence}`;
}

function pairOf(values: FeedbackValues): [string, string] | null {
  const first = substanceFromSlug(values.first);
  const second = substanceFromSlug(values.second);
  return first && second ? [first, second] : null;
}

function combinationLine(values: FeedbackValues): string {
  const pair = pairOf(values);
  if (pair) {
    const rating = RISK[getCombo(pair[0], pair[1]).risk].label;
    return `${pair[0]} + ${pair[1]} (currently rated ${rating})`;
  }
  const one =
    substanceFromSlug(values.first) ?? substanceFromSlug(values.second);
  return one ?? "Not given";
}

export function feedbackIssue(values: FeedbackValues): FeedbackIssue {
  const pair = pairOf(values);
  const firstLine = values.message.split("\n")[0];
  const summary =
    firstLine.length > 60 ? `${firstLine.slice(0, 57).trimEnd()}…` : firstLine;
  const subject = pair ? pair.join(" + ") : defuse(summary);
  const title = `Combo feedback: ${subject}`;
  const body = [
    `**Combination:** ${combinationLine(values)}`,
    "",
    "What the sender wrote, as plain text:",
    "",
    fenced(
      [
        `From: ${values.name || "Anonymous"}`,
        `Contact: ${values.contact || "None given"}`,
        "",
        values.message,
      ].join("\n"),
    ),
    "",
    "---",
    "<sub>Sent with the combo feedback form at tripsit.me/combo/feedback, which needs no GitHub account. " +
      "The sender may not see replies here; use the contact details above, if any.</sub>",
  ].join("\n");
  return { title, body, labels: ["combination"] };
}

// GitHub's new-issue page, filled in, for when the server can't post the issue itself.
export function newIssueUrl(issue: FeedbackIssue): string {
  const params = new URLSearchParams({
    title: issue.title,
    body: issue.body,
    labels: issue.labels.join(","),
  });
  return `https://github.com/${DRUGS_REPO}/issues/new?${params}`;
}

export type CreatedIssue = { number: number; url: string };

export async function createIssue(
  issue: FeedbackIssue,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CreatedIssue> {
  const response = await fetchImpl(
    `https://api.github.com/repos/${DRUGS_REPO}/issues`,
    {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": "tripsit-website-combo-feedback",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify(issue),
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) {
    throw new Error(`GitHub answered ${response.status}`);
  }
  const data = (await response.json()) as {
    number?: unknown;
    html_url?: unknown;
  };
  if (typeof data.number !== "number" || typeof data.html_url !== "string") {
    throw new Error("GitHub's answer has no issue number");
  }
  return { number: data.number, url: data.html_url };
}

/* ---- The "Verify you are human" check ---- */

const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

// Cloudflare Turnstile. The widget's token means nothing until Cloudflare confirms it here,
// since anyone can post any string. Tokens are single-use and last five minutes; the widget
// renews them while the page is open, so slow writers aren't asked again.
export async function passedHumanCheck(
  token: string,
  secret: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!token || token.length > 2048) return false;
  try {
    const response = await fetchImpl(SITEVERIFY_URL, {
      method: "POST",
      body: new URLSearchParams({ secret, response: token }),
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await response.json()) as {
      success?: unknown;
      action?: unknown;
      metadata?: { result_with_testing_key?: unknown };
    };
    // Cloudflare's test keys answer without an action. Only a test secret gets that flag.
    const testing = data.metadata?.result_with_testing_key === true;
    return (
      data.success === true && (data.action === HUMAN_CHECK_ACTION || testing)
    );
  } catch (error) {
    console.error("Combo feedback: couldn't reach Turnstile", error);
    return false;
  }
}

export type SubmitResult =
  | { kind: "sent"; issue: CreatedIssue | null }
  | { kind: "error"; error: FeedbackError; fallbackUrl: string | null };

// One submission, start to finish. Bots get a quiet "sent"; problems a person can fix come
// back as errors; when GitHub can't be reached, the person gets a filled-in GitHub link.
export async function submitFeedback(
  fields: URLSearchParams,
  {
    address,
    now,
    token,
    crossSite = false,
    closed = false,
    turnstileSecret,
    fetchImpl,
  }: Readonly<{
    address: string;
    now: number;
    token: string | undefined;
    crossSite?: boolean;
    // The team has switched the form off (comboFeedbackSwitch.server.ts).
    closed?: boolean;
    // Set when the page shows the "Verify you are human" box; then every submission needs it.
    turnstileSecret?: string;
    fetchImpl?: typeof fetch;
  }>,
): Promise<SubmitResult> {
  if (crossSite || looksAutomated(fields, now)) {
    return { kind: "sent", issue: null };
  }
  const values = feedbackValues(fields);
  const invalid = validationError(values);
  if (invalid) return { kind: "error", error: invalid, fallbackUrl: null };
  const issue = feedbackIssue(values);
  const fallbackUrl = newIssueUrl(issue);
  if (closed) return { kind: "error", error: "closed", fallbackUrl };
  if (!token) return { kind: "error", error: "not-configured", fallbackUrl };
  if (
    turnstileSecret &&
    !(await passedHumanCheck(
      fields.get("cf-turnstile-response") ?? "",
      turnstileSecret,
      fetchImpl,
    ))
  ) {
    return { kind: "error", error: "not-verified", fallbackUrl };
  }
  if (!allowSubmission(address, now)) {
    return { kind: "error", error: "rate-limited", fallbackUrl };
  }
  try {
    return { kind: "sent", issue: await createIssue(issue, token, fetchImpl) };
  } catch (error) {
    console.error("Combo feedback: couldn't create the GitHub issue", error);
    return { kind: "error", error: "github-failed", fallbackUrl };
  }
}
