import type { GetServerSideProps } from "next";
import Link from "next/link";
import Script from "next/script";
import { useEffect, useRef } from "react";
import Head from "../../components/Head";
import ComboFrame from "../../components/comboChecker/ComboFrame";
import styles from "../../components/comboChecker/comboChecker.module.css";
import { SUBSTANCES } from "../../components/comboChecker/comboData";
import { substanceSlug } from "../../components/comboChecker/comboLinks";
import {
  HUMAN_CHECK_ACTION,
  LIMITS,
} from "../../components/comboChecker/comboFeedbackLimits";
import { currentTheme } from "../../utils/theme";
import {
  EMPTY_VALUES,
  clientAddress,
  feedbackValues,
  fromAnotherSite,
  readForm,
  submitFeedback,
  type FeedbackError,
  type FeedbackValues,
} from "../../utils/comboFeedback.server";
import { feedbackEnabled } from "../../utils/comboFeedbackSwitch.server";

// Combo chart feedback (#196). A plain HTML form that posts back to this page, so it works
// without JavaScript and needs no /api route (TripBot's router takes /api on this host). The
// server files it as an issue in TripSit/drugs; see src/utils/comboFeedback.server.ts.

type Option = { slug: string; name: string };

type Props = {
  status: "form" | "sent" | "error" | "closed";
  error: FeedbackError | null;
  issueNumber: number | null;
  values: FeedbackValues;
  options: Option[];
  started: number;
  fallbackUrl: string | null;
  // Turnstile's public site key, when the "Verify you are human" box is switched on.
  humanCheckKey: string | null;
};

const PATH = "/combo/feedback";

export const getServerSideProps: GetServerSideProps<Props> = async ({
  req,
  query,
}) => {
  const now = Date.now();
  // Both keys, or the box stays off: a box the server can't check would only get in the way.
  const siteKey = process.env.TURNSTILE_SITE_KEY;
  const secret = process.env.TURNSTILE_SECRET_KEY;
  const humanCheck = siteKey && secret ? { siteKey, secret } : null;
  const options = SUBSTANCES.map((name) => ({
    slug: substanceSlug(name),
    name,
  }));
  const base: Props = {
    status: "form",
    error: null,
    issueNumber: null,
    values: EMPTY_VALUES,
    options,
    started: now,
    fallbackUrl: null,
    humanCheckKey: humanCheck?.siteKey ?? null,
  };

  if (req.method === "POST") {
    const fields = await readForm(req);
    if (!fields) {
      return { props: { ...base, status: "error", error: "too-long" } };
    }
    const result = await submitFeedback(fields, {
      address: clientAddress(req),
      now,
      token: process.env.COMBO_FEEDBACK_GITHUB_TOKEN,
      crossSite: fromAnotherSite(req),
      closed: !(await feedbackEnabled(now)),
      turnstileSecret: humanCheck?.secret,
    });
    if (result.kind === "sent") {
      // Post/Redirect/Get, so reloading the thank-you page doesn't send it twice.
      return {
        redirect: {
          destination: `${PATH}?sent=${result.issue?.number ?? 0}`,
          statusCode: 303,
        },
      };
    }
    return {
      props: {
        ...base,
        status: "error",
        error: result.error,
        values: feedbackValues(fields),
        fallbackUrl: result.fallbackUrl,
      },
    };
  }

  if (typeof query.sent === "string") {
    const issueNumber = Number.parseInt(query.sent, 10);
    return {
      props: {
        ...base,
        status: "sent",
        issueNumber: issueNumber > 0 ? issueNumber : null,
      },
    };
  }

  if (!(await feedbackEnabled(now))) {
    return { props: { ...base, status: "closed" } };
  }

  // Coming from a pair's page: /combo/feedback?first=mdma&second=ssris.
  const prefill = new URLSearchParams();
  for (const key of ["first", "second"] as const) {
    const value = query[key];
    if (typeof value === "string") prefill.set(key, value);
  }
  return { props: { ...base, values: feedbackValues(prefill) } };
};

const ERRORS: Record<FeedbackError, string> = {
  "missing-message": `Please write your feedback: at least ${LIMITS.messageMin} characters.`,
  "too-long": `That's more than the form takes. Keep your feedback under ${LIMITS.message.toLocaleString("en")} characters, your name under ${LIMITS.name} and your contact details under ${LIMITS.contact}.`,
  "same-substance":
    "Pick two different substances, or leave the combination empty.",
  "rate-limited":
    "We've had a lot of feedback in the last hour, so we can't send yours from here right now.",
  "not-configured": "We can't send feedback from this site at the moment.",
  closed: "Combo chart feedback is switched off at the moment.",
  "not-verified":
    "We couldn't confirm you're human. Tick “Verify you are human” and send it again.",
  "github-failed": "Something went wrong sending your feedback to GitHub.",
};

const DRUGS_ISSUES = "https://github.com/TripSit/drugs/issues";

type Turnstile = {
  render: (box: HTMLElement, options: Record<string, string>) => string;
  remove: (widget: string) => void;
};
const turnstile = () =>
  (globalThis as { turnstile?: Turnstile }).turnstile ?? null;

// Cloudflare Turnstile's "Verify you are human" box, checked by the server on every send. It
// adds a cf-turnstile-response field to the form. onReady runs again after a client-side
// navigation back to this page, so the box is drawn each time the page mounts.
function HumanCheck({ siteKey }: Readonly<{ siteKey: string }>) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (widget.current) turnstile()?.remove(widget.current);
      widget.current = null;
    },
    [],
  );
  return (
    <div className={styles.formField}>
      <div ref={box} />
      <noscript>
        <p className={styles.formHint}>
          The &ldquo;Verify you are human&rdquo; check needs JavaScript. Without
          it, you can{" "}
          <a href={`${DRUGS_ISSUES}/new?labels=combination`}>
            post your feedback on GitHub
          </a>{" "}
          instead.
        </p>
      </noscript>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        onReady={() => {
          const api = turnstile();
          if (!api || !box.current || widget.current) return;
          widget.current = api.render(box.current, {
            sitekey: siteKey,
            action: HUMAN_CHECK_ACTION,
            theme: currentTheme(),
          });
        }}
      />
    </div>
  );
}

function SubstanceSelect({
  name,
  label,
  value,
  options,
}: Readonly<{
  name: string;
  label: string;
  value: string;
  options: Option[];
}>) {
  const id = `feedback-${name}`;
  return (
    <div className={styles.formField}>
      <label htmlFor={id} className={styles.formLabel}>
        {label}
      </label>
      <select
        id={id}
        name={name}
        defaultValue={value}
        className={styles.formInput}
      >
        <option value="">None</option>
        {options.map((option) => (
          <option key={option.slug} value={option.slug}>
            {option.name}
          </option>
        ))}
      </select>
    </div>
  );
}

function Sent({ issueNumber }: Readonly<{ issueNumber: number | null }>) {
  return (
    <output className={styles.formNotice}>
      <strong>Thank you, your feedback has been sent.</strong>{" "}
      {issueNumber ? (
        <>
          It&apos;s now{" "}
          <a href={`${DRUGS_ISSUES}/${issueNumber}`}>
            issue #{issueNumber} in TripSit&apos;s drug database
          </a>
          {", where the drug team will review it. You can follow it there."}
        </>
      ) : (
        "The drug team reviews feedback on GitHub, in TripSit's drug database."
      )}
    </output>
  );
}

function Closed() {
  return (
    <p className={styles.formNotice}>
      <strong>{ERRORS.closed}</strong> Please try again later, or{" "}
      <a href={`${DRUGS_ISSUES}/new?labels=combination`}>
        post your feedback on GitHub
      </a>{" "}
      (you&apos;ll need a GitHub account).
    </p>
  );
}

export default function ComboFeedbackPage({
  status,
  error,
  issueNumber,
  values,
  options,
  started,
  fallbackUrl,
  humanCheckKey,
}: Readonly<Props>) {
  return (
    <>
      <Head
        title="Combo chart feedback - TripSit"
        description="Suggest a change to TripSit's drug combination chart. No account needed."
        path={PATH}
        noindex
      />
      <ComboFrame>
        <main className={styles.main}>
          <p className={styles.crumb}>
            <Link href="/combo">Drug Combinations</Link>
          </p>
          <h1 className={`${styles.title} ${styles.disp}`}>
            Combo chart feedback
          </h1>
          <p className={styles.subtitle}>
            Think a rating is wrong, a note is missing, or something on the
            chart could be clearer? Tell TripSit&apos;s drug team. You
            don&apos;t need an account.
          </p>

          {status === "sent" ? <Sent issueNumber={issueNumber} /> : null}
          {status === "closed" ? <Closed /> : null}
          {status === "form" || status === "error" ? (
            <form method="post" action={PATH} className={styles.form}>
              {error ? (
                <p role="alert" className={styles.formError}>
                  {ERRORS[error]}{" "}
                  {fallbackUrl ? (
                    <>
                      You can{" "}
                      <a href={fallbackUrl}>post it on GitHub yourself</a>{" "}
                      instead (you&apos;ll need a GitHub account), or try again
                      later.
                    </>
                  ) : null}
                </p>
              ) : null}

              <input type="hidden" name="started" value={started} />
              {/* Left empty by people; bots fill in every field they find. */}
              <div className={styles.formTrap} aria-hidden="true">
                <label htmlFor="feedback-website">Leave this empty</label>
                <input
                  id="feedback-website"
                  type="text"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                />
              </div>

              <fieldset className={styles.formPair}>
                <legend className={styles.formLabel}>
                  Which combination is it about? (optional)
                </legend>
                <div className={styles.formPairFields}>
                  <SubstanceSelect
                    name="first"
                    label="First substance"
                    value={values.first}
                    options={options}
                  />
                  <SubstanceSelect
                    name="second"
                    label="Second substance"
                    value={values.second}
                    options={options}
                  />
                </div>
              </fieldset>

              <div className={styles.formField}>
                <label htmlFor="feedback-message" className={styles.formLabel}>
                  Your feedback
                </label>
                <textarea
                  id="feedback-message"
                  name="message"
                  required
                  minLength={LIMITS.messageMin}
                  maxLength={LIMITS.message}
                  rows={8}
                  defaultValue={values.message}
                  aria-describedby="feedback-message-hint"
                  className={styles.formInput}
                />
                <p id="feedback-message-hint" className={styles.formHint}>
                  Suggesting a different rating? Include a reliable source: a
                  peer-reviewed study, a .gov or .edu page, a book or a harm
                  reduction organisation.
                </p>
              </div>

              <div className={styles.formField}>
                <label htmlFor="feedback-name" className={styles.formLabel}>
                  Your name (optional)
                </label>
                <input
                  id="feedback-name"
                  type="text"
                  name="name"
                  maxLength={LIMITS.name}
                  autoComplete="nickname"
                  defaultValue={values.name}
                  className={styles.formInput}
                />
              </div>

              <div className={styles.formField}>
                <label htmlFor="feedback-contact" className={styles.formLabel}>
                  How can we reach you? (optional)
                </label>
                <input
                  id="feedback-contact"
                  type="text"
                  name="contact"
                  maxLength={LIMITS.contact}
                  defaultValue={values.contact}
                  aria-describedby="feedback-contact-hint"
                  className={styles.formInput}
                />
                <p id="feedback-contact-hint" className={styles.formHint}>
                  A Discord username or an email address, if you&apos;d like a
                  reply.
                </p>
              </div>

              {humanCheckKey ? <HumanCheck siteKey={humanCheckKey} /> : null}

              <p className={styles.formNotice}>
                <strong>Everything you send is public.</strong> It&apos;s posted
                as an issue in{" "}
                <a href={DRUGS_ISSUES}>
                  TripSit&apos;s drug database on GitHub
                </a>
                {
                  ", including your name and contact details if you give them. Leave them out to stay anonymous."
                }
              </p>

              <button type="submit" className={styles.clearBtn}>
                Send feedback
              </button>
            </form>
          ) : null}
        </main>
      </ComboFrame>
    </>
  );
}
