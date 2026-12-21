import type { IncomingMessage } from "node:http";
import { RISK, getCombo } from "../components/comboChecker/comboData";
import { LIMITS } from "../components/comboChecker/comboFeedbackLimits";
import { substanceFromSlug } from "../components/comboChecker/comboLinks";

// Combo chart feedback (#196). The form at /combo/feedback needs no login: the server files
// each message as an issue in TripSit's drug database repository, where the drug team reviews
// ratings, and posts it to the content team's Discord channel. Filing needs
// COMBO_FEEDBACK_GITHUB_TOKEN, a token that can create issues there; posting needs
// COMBO_FEEDBACK_DISCORD_WEBHOOK_URL, a webhook for #content. Either is enough on its own.
// Everything sent is public on GitHub, which the form says.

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
  | "not-configured"
  | "send-failed";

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

function knownSlug(value: string | null): string {
  const slug = clean(value).toLowerCase();
  return substanceFromSlug(slug) ? slug : "";
}

// The form's fields, tidied. Unknown substances are dropped rather than refused.
export function feedbackValues(fields: URLSearchParams): FeedbackValues {
  return {
    name: clean(fields.get("name")),
    contact: clean(fields.get("contact")),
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

// Five submissions an hour from one address and thirty from everyone, so a flood can't bury
// the drug team's issue list or #content.
export function allowSubmission(address: string, now: number): boolean {
  const since = now - WINDOW_MS;
  overall = overall.filter((time) => time > since);
  for (const [key, times] of recent) {
    const kept = times.filter((time) => time > since);
    if (kept.length === 0) recent.delete(key);
    else recent.set(key, kept);
  }
  const mine = recent.get(address) ?? [];
  if (mine.length >= PER_ADDRESS || overall.length >= OVERALL) return false;
  recent.set(address, [...mine, now]);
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

// "@name" would notify that GitHub user, so a word joiner goes after every @.
function defuse(text: string): string {
  return text.replaceAll("@", "@⁠");
}

function quote(text: string): string {
  return text
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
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
    `**From:** ${defuse(values.name) || "Anonymous"}`,
    `**Contact:** ${defuse(values.contact) || "None given"}`,
    "",
    "**Feedback:**",
    "",
    quote(defuse(values.message)),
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

/* ---- The Discord post ---- */

export type DiscordMessage = {
  allowed_mentions: { parse: string[] };
  embeds: {
    title: string;
    url?: string;
    description: string;
    fields: { name: string; value: string; inline?: boolean }[];
  }[];
};

// One embed, under Discord's limits (description 4096, field 1024, embed 6000) because the
// form's are lower. Nobody is pinged, whatever the message says.
export function discordMessage(
  values: FeedbackValues,
  issue: FeedbackIssue,
  created: CreatedIssue | null,
): DiscordMessage {
  return {
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: issue.title,
        url: created?.url,
        description: values.message,
        fields: [
          { name: "Combination", value: combinationLine(values) },
          { name: "From", value: values.name || "Anonymous", inline: true },
          {
            name: "Contact",
            value: values.contact || "None given",
            inline: true,
          },
          {
            name: "GitHub issue",
            value: created
              ? `[#${created.number}](${created.url})`
              : "Not filed",
          },
        ],
      },
    ],
  };
}

export async function postToDiscord(
  message: DiscordMessage,
  webhookUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  // wait=true makes Discord confirm the message was saved instead of answering 204 early.
  const url = new URL(webhookUrl);
  url.searchParams.set("wait", "true");
  const response = await fetchImpl(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "tripsit-website-combo-feedback",
    },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Discord answered ${response.status}`);
  }
}

export type SubmitResult =
  | { kind: "sent"; issue: CreatedIssue | null }
  | { kind: "error"; error: FeedbackError; fallbackUrl: string | null };

// One submission, start to finish. Bots get a quiet "sent"; problems a person can fix come
// back as errors. It counts as sent once it reached GitHub or Discord; when neither took it,
// the person gets a filled-in GitHub link.
export async function submitFeedback(
  fields: URLSearchParams,
  {
    address,
    now,
    token,
    webhookUrl,
    fetchImpl,
  }: Readonly<{
    address: string;
    now: number;
    token: string | undefined;
    webhookUrl: string | undefined;
    fetchImpl?: typeof fetch;
  }>,
): Promise<SubmitResult> {
  if (looksAutomated(fields, now)) return { kind: "sent", issue: null };
  const values = feedbackValues(fields);
  const invalid = validationError(values);
  if (invalid) return { kind: "error", error: invalid, fallbackUrl: null };
  const issue = feedbackIssue(values);
  const fallbackUrl = newIssueUrl(issue);
  if (!token && !webhookUrl) {
    return { kind: "error", error: "not-configured", fallbackUrl };
  }
  if (!allowSubmission(address, now)) {
    return { kind: "error", error: "rate-limited", fallbackUrl };
  }
  let created: CreatedIssue | null = null;
  if (token) {
    try {
      created = await createIssue(issue, token, fetchImpl);
    } catch (error) {
      console.error("Combo feedback: couldn't create the GitHub issue", error);
    }
  }
  let posted = false;
  if (webhookUrl) {
    try {
      await postToDiscord(
        discordMessage(values, issue, created),
        webhookUrl,
        fetchImpl,
      );
      posted = true;
    } catch (error) {
      console.error("Combo feedback: couldn't post to Discord", error);
    }
  }
  if (created || posted) return { kind: "sent", issue: created };
  return { kind: "error", error: "send-failed", fallbackUrl };
}
