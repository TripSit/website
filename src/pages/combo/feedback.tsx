import type { GetServerSideProps } from "next";
import Link from "next/link";
import Head from "../../components/Head";
import ComboFrame from "../../components/comboChecker/ComboFrame";
import styles from "../../components/comboChecker/comboChecker.module.css";
import { SUBSTANCES } from "../../components/comboChecker/comboData";
import { substanceSlug } from "../../components/comboChecker/comboLinks";
import { LIMITS } from "../../components/comboChecker/comboFeedbackLimits";
import {
  EMPTY_VALUES,
  clientAddress,
  feedbackValues,
  readForm,
  submitFeedback,
  type FeedbackError,
  type FeedbackValues,
} from "../../utils/comboFeedback.server";

// Combo chart feedback (#196). A plain HTML form that posts back to this page, so it works
// without JavaScript and needs no /api route (TripBot's router takes /api on this host). The
// server files it as an issue in TripSit/drugs and posts it to the content team's Discord
// channel; see src/utils/comboFeedback.server.ts.

type Option = { slug: string; name: string };

type Props = {
  status: "form" | "sent" | "error";
  error: FeedbackError | null;
  issueNumber: number | null;
  values: FeedbackValues;
  options: Option[];
  started: number;
  fallbackUrl: string | null;
};

const PATH = "/combo/feedback";

export const getServerSideProps: GetServerSideProps<Props> = async ({
  req,
  query,
}) => {
  const now = Date.now();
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
      webhookUrl: process.env.COMBO_FEEDBACK_DISCORD_WEBHOOK_URL,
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
  "send-failed": "Something went wrong sending your feedback.",
};

const DRUGS_ISSUES = "https://github.com/TripSit/drugs/issues";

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
        "TripSit's drug team will review it."
      )}
    </output>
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

          {status === "sent" ? (
            <Sent issueNumber={issueNumber} />
          ) : (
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

              <p className={styles.formNotice}>
                <strong>Everything you send is public.</strong> It&apos;s posted
                as an issue in{" "}
                <a href={DRUGS_ISSUES}>
                  TripSit&apos;s drug database on GitHub
                </a>
                {
                  " and shared with the content team on Discord, including your name and contact details if you give them. Leave them out to stay anonymous."
                }
              </p>

              <button type="submit" className={styles.clearBtn}>
                Send feedback
              </button>
            </form>
          )}
        </main>
      </ComboFrame>
    </>
  );
}
