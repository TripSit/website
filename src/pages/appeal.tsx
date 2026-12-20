import { useRouter } from "next/router";
import { checkTeamAccess } from "@/utils/team";
import React, { useEffect, useEffectEvent, useState, useRef } from "react";
import Head from "../components/Head";
import Header from "../components/Header";
import Footer from "../components/Footer";
import AppealForm from "../components/AppealForm";
import {
  alert,
  alertClose,
  answerBox,
  badge,
  button,
  buttonSize,
  card,
  cardBody,
  cardHeader,
  cardTitle,
  column,
  container,
  display,
  lead,
  row,
  spinner,
  text,
} from "../components/appealUi";
import Link from "next/link";
import { consumeLoginState, getLoginUrl } from "../utils/keycloak";
import { getValidAccessToken } from "../utils/keycloakSession";
import {
  BiBell,
  BiCheckCircle,
  BiCheckCircleFill,
  BiClock,
  BiClockHistory,
  BiDiscord,
  BiExclamationTriangleFill,
  BiEye,
  BiInfoCircle,
  BiXCircleFill,
} from "../components/icons";

interface Appeal {
  status: string;
  created_at: string;
  decided_at?: string;
  reminded_at?: string;
  response_message?: string;
  reason?: string;
  solution?: string;
  future?: string;
  extra?: string;
}

const INVALID_APPEAL_HISTORY = "Invalid appeal history";

function parseLatestAppeal(data: unknown): Appeal | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(INVALID_APPEAL_HISTORY);
  }
  if ("appeal" in data && data.appeal === null && !("id" in data)) {
    return null;
  }
  const appeal = data as Record<string, unknown>;
  if (
    typeof appeal.id !== "string" ||
    !appeal.id ||
    typeof appeal.status !== "string" ||
    !["RECEIVED", "ACCEPTED", "DENIED"].includes(appeal.status) ||
    typeof appeal.created_at !== "string" ||
    !Number.isFinite(Date.parse(appeal.created_at))
  ) {
    throw new Error(INVALID_APPEAL_HISTORY);
  }
  const optionalText = [
    "decided_at",
    "reminded_at",
    "response_message",
    "reason",
    "solution",
    "future",
    "extra",
  ];
  if (
    optionalText.some(
      (key) => appeal[key] != null && typeof appeal[key] !== "string",
    )
  ) {
    throw new Error(INVALID_APPEAL_HISTORY);
  }
  return appeal as unknown as Appeal;
}

type BanStatus =
  | "unknown"
  | "can_appeal"
  | "has_appeal"
  | "not_banned"
  | "can_reappeal"
  | "appeal_later";

interface Notice {
  text: string;
  kind: "success" | "error";
}

// What TripBot's appeal routes send back. A request TripBot refuses (a cooldown, a user
// who isn't banned, a database error, a reminder it couldn't post) can still arrive with
// a 200: then `success` is false, `error` is a code and `message` says why.
interface AppealReply {
  success?: boolean;
  error?: string;
  message?: string;
}

const succeeded = (res: Response, reply: AppealReply) =>
  res.ok && reply.success !== false;

// The reason a request failed: in `message` for a refusal sent with a 200, in `error`
// for one sent with an error status.
const failureReason = (res: Response, reply: AppealReply) =>
  res.ok ? reply.message : reply.error;

function reminderAvailableAt(appeal: Appeal): Date {
  const baseTime = new Date(appeal.reminded_at ?? appeal.created_at).getTime();
  const cooldown =
    process.env.NODE_ENV === "development" ? 30_000 : 48 * 60 * 60 * 1000;
  return new Date(baseTime + cooldown);
}

// TripBot takes a new appeal only once 3 months (30 seconds in development) have passed
// since the last one was sent, whatever became of it.
function nextAppealAt(appeal: Appeal): Date {
  const cooldown =
    process.env.NODE_ENV === "development" ? 30_000 : 90 * 24 * 60 * 60 * 1000;
  // TripBot's cutoff is inclusive, so eligibility starts the next millisecond.
  return new Date(Date.parse(appeal.created_at) + cooldown + 1);
}

// What a banned user can do next, based on their latest appeal (if any)
function statusForBannedUser(appeal: Appeal | null): BanStatus {
  if (!appeal) {
    return "can_appeal";
  }
  const canReappeal = Date.now() >= nextAppealAt(appeal).getTime();
  // The last appeal was accepted, so it was for an earlier ban. It still counts towards
  // TripBot's wait, and a form sent before then would only be refused.
  if (appeal.status === "ACCEPTED") {
    return canReappeal ? "can_appeal" : "appeal_later";
  }
  // A denied appeal can be retried once the waiting period is over
  if (appeal.status === "DENIED" && canReappeal) {
    return "can_reappeal";
  }
  // Still pending (RECEIVED), or denied and still inside the waiting period
  return "has_appeal";
}

const AppealHead = () => (
  <Head
    title="Ban Appeal - TripSit"
    description="Banned from TripSit? Log in with Discord to check your ban status and send an appeal to our team."
    path="/appeal"
    noindex
  />
);

const AppealPage: React.FC = () => {
  const router = useRouter();
  const codeExchangeStarted = useRef(false);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [banStatus, setBanStatus] = useState<BanStatus>("unknown");
  const [latestAppeal, setLatestAppeal] = useState<Appeal | null>(null);
  const [reminderNow, setReminderNow] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<Notice | null>(null);
  // Set when logging in or checking the ban fails, so the page can say so instead of
  // falling back to the login screen or an empty page.
  const [loginFailed, setLoginFailed] = useState(false);
  const [banCheckFailed, setBanCheckFailed] = useState(false);
  const [appealHistoryFailed, setAppealHistoryFailed] = useState(false);
  const [reminding, setReminding] = useState(false);
  const [remindMessage, setRemindMessage] = useState<Notice | null>(null);
  const [showAppealContent, setShowAppealContent] = useState(false);

  useEffect(() => {
    if (!latestAppeal) return;
    const availableAt = reminderAvailableAt(latestAppeal).getTime();
    if (!Number.isFinite(availableAt)) return;
    const timer = globalThis.setTimeout(
      () => setReminderNow(Date.now()),
      Math.max(0, availableAt - Date.now()),
    );
    return () => globalThis.clearTimeout(timer);
  }, [latestAppeal]);

  // Use ref to prevent concurrent checkBan calls
  const isCheckingBanRef = useRef<boolean>(false);

  async function getAuthHeaders() {
    const validToken = await getValidAccessToken();

    if (!validToken) {
      throw new Error("No valid token available");
    }

    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${validToken}`,
    };
  }

  async function exchangeCodeForToken(code: string) {
    if (codeExchangeStarted.current) return;
    codeExchangeStarted.current = true;
    try {
      const params = new URLSearchParams(globalThis.location.search);
      const codeVerifier = consumeLoginState(params.get("state"));
      if (!codeVerifier) {
        setLoginFailed(true);
        return;
      }
      const res = await fetch("/api/v2/keycloak/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, code_verifier: codeVerifier }),
      });
      const data = res.ok ? await res.json() : {};
      if (data.access_token) {
        // Store both tokens
        sessionStorage.setItem("kc_token", data.access_token);
        if (data.refresh_token) {
          sessionStorage.setItem("kc_refresh_token", data.refresh_token);
        }
        setToken(data.access_token);

        if (data.id_token) {
          sessionStorage.setItem("kc_id_token", data.id_token);
        }

        // Dispatch event for ProfileButton
        globalThis.dispatchEvent(new Event("tokensUpdated"));
        try {
          if (await checkTeamAccess(data.access_token)) {
            await router.replace("/team");
            return;
          }
        } catch {
          // A role-service failure must not prevent someone from appealing a ban.
        }
        void checkBan();
      } else {
        setLoginFailed(true);
      }
    } catch {
      setLoginFailed(true);
    } finally {
      // A code works only once, so remove it from the URL whether or not the login worked.
      if (globalThis.location.pathname === "/appeal") {
        document.title = "Ban Appeal - TripSit";
        globalThis.history.replaceState({}, "", globalThis.location.pathname);
      }
      setLoading(false);
    }
  }

  async function startLogin() {
    setLoginFailed(false);
    try {
      globalThis.location.href = await getLoginUrl();
    } catch {
      setLoginFailed(true);
    }
  }

  function canShowReminder(appeal: Appeal): boolean {
    return reminderNow >= reminderAvailableAt(appeal).getTime();
  }

  async function checkBan() {
    // Prevent concurrent executions
    if (isCheckingBanRef.current) {
      return;
    }

    isCheckingBanRef.current = true;
    setBanCheckFailed(false);
    setAppealHistoryFailed(false);

    let checkingHistory = false;
    try {
      // Reset appeal state at start to prevent stale data
      setLatestAppeal(null);

      // Verify we have a token in sessionStorage before attempting API calls
      const savedToken = sessionStorage.getItem("kc_token");
      if (!savedToken) {
        setBanStatus("unknown");
        setBanCheckFailed(true);
        setLoading(false);
        return;
      }

      // Get auth headers once and reuse them for all requests in this function
      const headers = await getAuthHeaders();

      // Check ban status (no Discord ID needed - comes from token)
      const banRes = await fetch("/api/v2/users/banned", {
        headers,
      });

      if (!banRes.ok) {
        throw new Error("Failed to check ban status");
      }

      const currentBanStatus = await banRes.json();
      // When TripBot can't reach Discord it still answers 200, with success: false and
      // banned: false. That isn't "not banned", and reading it that way told banned people
      // there was nothing to appeal.
      if (
        currentBanStatus?.success === false ||
        typeof currentBanStatus?.banned !== "boolean"
      ) {
        throw new Error("Failed to check ban status");
      }

      // Check for appeal history (works for both banned and not banned users)
      checkingHistory = true;
      const appealsRes = await fetch("/api/v2/appeals/latest", {
        headers,
      });

      if (!appealsRes.ok) {
        throw new Error("Failed to check appeal history");
      }
      const appeal = parseLatestAppeal(await appealsRes.json());
      setLatestAppeal(appeal);

      if (!currentBanStatus.banned) {
        setBanStatus("not_banned");
        setLoading(false);
        return;
      }

      // User is banned - determine appeal status
      setBanStatus(statusForBannedUser(appeal));
    } catch {
      setBanStatus("unknown");
      setBanCheckFailed(true);
      setAppealHistoryFailed(checkingHistory);
    } finally {
      setLoading(false);
      isCheckingBanRef.current = false;
    }
  }

  async function submitAppeal(data: {
    reason: string;
    solution: string;
    future: string;
    extra?: string;
  }) {
    setSubmitting(true);
    try {
      const headers = await getAuthHeaders();

      const res = await fetch("/api/v2/appeals/create", {
        method: "POST",
        headers,
        body: JSON.stringify(data),
      });

      const reply: AppealReply = await res.json();
      if (succeeded(res, reply)) {
        setMessage({
          text: reply.message ?? "Your appeal has been submitted.",
          kind: "success",
        });
        setBanStatus("has_appeal");
        // Refresh to get the new appeal
        void checkBan();
        setTimeout(() => setMessage(null), 3000);
      } else {
        // The form stays up with the answers in it, so the user can try again.
        let userMessage =
          failureReason(res, reply) ?? "Failed to submit appeal";

        // Make technical error messages more user-friendly
        if (userMessage.includes("User not found in database")) {
          userMessage =
            "Your account could not be found. Please try logging out and logging in again.";
        } else if (
          userMessage.includes("Failed to create appeal due to a server error")
        ) {
          userMessage =
            "An error occurred while submitting your appeal. Please try again later.";
        }

        setMessage({ text: userMessage, kind: "error" });
        // Unbanned since the page loaded: show the page for someone who isn't banned.
        if (reply.error === "NOT_BANNED") void checkBan();
      }
    } catch (e) {
      if (e instanceof Error && e.message === "No valid token available") {
        setMessage({
          text: "Session expired. Please refresh the page and log in again.",
          kind: "error",
        });
      } else {
        setMessage({ text: "Error submitting appeal.", kind: "error" });
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function sendReminder() {
    setReminding(true);
    setRemindMessage(null);

    try {
      const res = await fetch("/api/v2/appeals/remind", {
        method: "POST",
        headers: await getAuthHeaders(),
      });

      const reply: AppealReply = await res.json();

      if (succeeded(res, reply)) {
        setRemindMessage({
          text: reply.message ?? "Your reminder has been sent!",
          kind: "success",
        });
        // Refresh the appeal data to get updated reminded_at
        void checkBan();
      } else {
        setRemindMessage({
          text: failureReason(res, reply) ?? "Failed to send reminder",
          kind: "error",
        });
      }
    } catch {
      setRemindMessage({ text: "Failed to send reminder", kind: "error" });
    } finally {
      setReminding(false);
    }
  }

  const getStatusBadge = (status = "Unknown") => {
    switch (status) {
      case "ACCEPTED":
        return <span className={badge("success")}>Accepted</span>;
      case "DENIED":
        return <span className={badge("danger")}>Denied</span>;
      case "RECEIVED":
        return <span className={badge("warning")}>Under Review</span>;
      default:
        return <span className={badge("secondary")}>{status}</span>;
    }
  };

  // Effect events: the effects below call these when a token arrives, but shouldn't re-run
  // just because the functions are new on each render.
  const checkBanForNewToken = useEffectEvent(() => {
    void checkBan();
  });
  const logInWithCode = useEffectEvent((code: string) => {
    void exchangeCodeForToken(code);
  });

  // Check if we already have a token in session storage, also handle refreshing tokens.
  useEffect(() => {
    const checkToken = async () => {
      const code = new URLSearchParams(globalThis.location.search).get("code");
      if (code) {
        logInWithCode(code);
        return;
      }
      const validToken = await getValidAccessToken();
      if (validToken) {
        // Ensure token state is set BEFORE any other operations
        setToken(validToken);
        checkBanForNewToken();
        // Clean up any lingering auth query params from URL
        if (globalThis.location.search) {
          document.title = "Ban Appeal - TripSit";
          globalThis.history.replaceState({}, "", globalThis.location.pathname);
        }
      } else {
        setLoading(false);
      }
    };

    void checkToken();
  }, []);

  // Set up background token refresh when we have a token
  useEffect(() => {
    if (!token) return;
    // Set up new interval to refresh every 30 seconds
    // setInterval ignores a callback's return value, so hand it a plain function and let
    // the refresh promise run on its own.
    const refreshInterval = setInterval(() => {
      void getValidAccessToken().then((refreshedToken) => {
        // Only update token state if it actually changed to prevent unnecessary re-renders
        if (refreshedToken && refreshedToken !== token) {
          setToken(refreshedToken);
          checkBanForNewToken();
        } else if (!refreshedToken) {
          // Token is now invalid, clear it
          setToken(null);
          clearInterval(refreshInterval);
        }
        // If refreshedToken === token, do nothing (no state change needed)
      });
    }, 30000); // 30 seconds
    return () => clearInterval(refreshInterval);
  }, [token]);

  if (loading) {
    return (
      <>
        <AppealHead />
        <Header />
        <main>
          {/* The same box as the logged-out view that usually replaces it: every view
              clears the 80px fixed header with marginTop. Without it, swapping the spinner
              for the page moved everything down 80px (a layout shift of 0.19). */}
          <section
            className="flex items-center"
            style={{ minHeight: "80vh", marginTop: "80px" }}
          >
            <div className={container}>
              <div className={`${row} justify-center`}>
                <div className={`${column.half} text-center`}>
                  <output
                    className={`${spinner("large")} ${text.primary}`}
                    style={{ width: "3rem", height: "3rem" }}
                  >
                    <span className="sr-only">Loading...</span>
                  </output>
                  <p className={`mt-4 ${text.muted}`}>
                    Loading your appeal status...
                  </p>
                </div>
              </div>
            </div>
          </section>
        </main>
        <Footer />
      </>
    );
  }

  return (
    <>
      <AppealHead />
      <Header />
      <main>
        {!token && (
          <section
            className="py-12"
            style={{
              minHeight: "80vh",
              display: "flex",
              alignItems: "center",
              marginTop: "80px",
            }}
          >
            <div className={`${container} relative`}>
              <div className={`${row} justify-center`}>
                <div className={`${column.intro} text-center`}>
                  <h1>Ban Appeal</h1>
                  <div className={`${card()} mt-6`}>
                    <div className={cardBody}>
                      <p className="last:mb-0">
                        At TripSit, we believe in second chances.
                      </p>
                      <p className="last:mb-0">
                        If you feel you&apos;ve grown and addressed the issues
                        that resulted in your ban, we&apos;re open to
                        reconsidering.
                      </p>
                      <p className="last:mb-0">
                        To appeal your ban, you will need a TripSit account
                        linked to the service you want to be unbanned from.
                      </p>
                      <p className="last:mb-0">
                        For a majority of people: Go ahead and make a new
                        TripSit account below by logging in with your Discord
                        account. If you already have a TripSit account and need
                        to link to Discord, just log in with Discord.
                      </p>
                      <p className="last:mb-0">
                        Remember to revisit this page to check the status of
                        your appeal in the future.
                      </p>
                      <p className="last:mb-0">
                        Logging in lets TripBot find your Discord account and
                        check your ban status. See{" "}
                        <Link href="/tripbot/privacy#Website_appeals">
                          how we handle ban appeals
                        </Link>
                        .
                      </p>
                    </div>
                  </div>
                </div>
              </div>
              {loginFailed && (
                <div className={`${row} mt-6 justify-center`}>
                  <div className={column.intro}>
                    <div className={alert("danger", "mb-0")} role="alert">
                      <BiExclamationTriangleFill className="me-2" /> We
                      couldn&apos;t log you in. Please try logging in again.
                    </div>
                  </div>
                </div>
              )}
              <div className="mt-6 text-center">
                <button
                  type="button"
                  onClick={() => void startLogin()}
                  className="btn-get-started scrollto"
                  style={{
                    borderRadius: "50px",
                    padding: "12px 30px",
                    fontSize: "16px",
                    fontWeight: "600",
                    textTransform: "none",
                    backgroundColor: "#1f75b3", // white on #2487ce was 3.9:1
                    color: "#fff",
                    border: "none",
                  }}
                >
                  Login with Discord
                </button>
              </div>
            </div>
          </section>
        )}

        {token && banCheckFailed && (
          <section className="py-12" style={{ marginTop: "80px" }}>
            <div className={container}>
              <div className={`${row} justify-center`}>
                <div className={`${column.main} text-center`}>
                  <h1>Ban Appeal</h1>
                  <div className={alert("danger", "mt-6 mb-4")} role="alert">
                    <BiExclamationTriangleFill className="me-2" />{" "}
                    {`We couldn't check your ${appealHistoryFailed ? "appeal history" : "ban status"}. This is usually`}
                    temporary, so please try again. If it keeps failing, log in
                    again.
                  </div>
                  <div className="flex justify-center gap-4">
                    <button
                      type="button"
                      className={button("primary")}
                      onClick={() => void checkBan()}
                    >
                      Try again
                    </button>
                    <button
                      type="button"
                      onClick={() => void startLogin()}
                      className={button("outline-light")}
                    >
                      Log in again
                    </button>
                  </div>
                  {loginFailed && (
                    <p className={`mt-4 ${text.danger}`} role="alert">
                      We couldn&apos;t start login. Please try again.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {token && banStatus === "can_appeal" && (
          <section className="py-12" style={{ marginTop: "80px" }}>
            <div className={container}>
              <div className={`${row} justify-center`}>
                <div className={column.main}>
                  <div className="mb-12 text-center">
                    <h1 className={display}>Submit Ban Appeal</h1>
                    <p className={`${lead} ${text.muted}`}>
                      Please answer all questions honestly and thoroughly. This
                      information helps our moderators understand your
                      situation.
                    </p>
                  </div>
                  <AppealForm
                    onSubmit={(data) => void submitAppeal(data)}
                    submitting={submitting}
                  />
                </div>
              </div>
            </div>
          </section>
        )}

        {token && banStatus === "can_reappeal" && (
          <section className="py-12" style={{ marginTop: "80px" }}>
            <div className={container}>
              <div className={`${row} justify-center`}>
                <div className={column.main}>
                  <div className="mb-12 text-center">
                    <h1 className={display}>Submit New Ban Appeal</h1>
                    <p className={`${lead} ${text.muted}`}>
                      You can submit a new appeal since enough time has passed
                      since your previous submission.
                    </p>
                  </div>

                  {/* Show previous appeal information */}
                  <div className={`${card({ border: "warning" })} mb-6`}>
                    <div className={cardHeader("warning")}>
                      <h5 className="mb-0 text-inherit">
                        <BiClockHistory className="me-2" />
                        Previous Appeal
                      </h5>
                    </div>
                    <div className={cardBody}>
                      <div className={row}>
                        <div className={column.third}>
                          <strong>Status:</strong>{" "}
                          {getStatusBadge(latestAppeal?.status)}
                        </div>
                        <div className={column.third}>
                          <strong>Submitted:</strong>
                          <br />
                          <small className={text.muted}>
                            {latestAppeal?.created_at
                              ? new Date(
                                  latestAppeal.created_at,
                                ).toLocaleString()
                              : "Unknown"}
                          </small>
                        </div>
                        {latestAppeal?.decided_at && (
                          <div className={column.third}>
                            <strong>Decided:</strong>
                            <br />
                            <small className={text.muted}>
                              {new Date(
                                latestAppeal.decided_at,
                              ).toLocaleString()}
                            </small>
                          </div>
                        )}
                      </div>
                      {latestAppeal?.response_message && (
                        <div className="mt-4">
                          <div className={alert("danger")} role="alert">
                            <strong>Moderator Response:</strong>
                            <br />
                            <span style={{ whiteSpace: "pre-wrap" }}>
                              {latestAppeal.response_message}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <AppealForm
                    onSubmit={(data) => void submitAppeal(data)}
                    submitting={submitting}
                  />
                </div>
              </div>
            </div>
          </section>
        )}

        {token && banStatus === "appeal_later" && latestAppeal && (
          <section className="py-12" style={{ marginTop: "80px" }}>
            <div className={container}>
              <div className={`${row} justify-center`}>
                <div className={column.main}>
                  <div className="mb-12 text-center">
                    <h1 className={display}>Appeal Again Later</h1>
                  </div>
                  <div className={card()}>
                    <div className={cardBody}>
                      <p className="mb-2">
                        <strong>Your last appeal:</strong>{" "}
                        {getStatusBadge(latestAppeal.status)}
                      </p>
                      <p className={`mb-0 ${text.muted}`}>
                        <small>
                          <strong>Submitted:</strong>{" "}
                          {new Date(latestAppeal.created_at).toLocaleString()}
                        </small>
                      </p>
                      <div className={alert("info", "mt-4 mb-0")} role="alert">
                        <BiClock className="me-2" />
                        You&apos;ve been banned again since your last appeal was
                        accepted. Appeals must be 3 months apart, so you can
                        send a new one from{" "}
                        {nextAppealAt(latestAppeal).toLocaleString()}.
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {token && banStatus === "has_appeal" && (
          <section className="py-12" style={{ marginTop: "80px" }}>
            <div className={container}>
              <div className={`${row} justify-center`}>
                <div className={column.main}>
                  <div className="mb-12 text-center">
                    <h1 className={display}>Your Appeal Status</h1>
                  </div>

                  <div className={card()}>
                    <div className={cardBody}>
                      <div className={`${row} items-center`}>
                        <div className={column.twoThirds}>
                          <h5 className="mb-4 text-inherit">
                            Current Appeal Status
                          </h5>
                          <p className="mb-2">
                            <strong>Status:</strong>{" "}
                            {getStatusBadge(latestAppeal?.status ?? "RECEIVED")}
                          </p>
                          <p className={`mb-1 ${text.muted}`}>
                            <small>
                              <strong>Submitted:</strong>{" "}
                              {latestAppeal?.created_at
                                ? new Date(
                                    latestAppeal.created_at,
                                  ).toLocaleString()
                                : "Unknown"}
                            </small>
                          </p>

                          {latestAppeal?.status === "RECEIVED" && (
                            <p className={`mb-1 ${text.muted}`}>
                              <small>
                                <strong>Reminder available:</strong>{" "}
                                {reminderAvailableAt(
                                  latestAppeal,
                                ).toLocaleString()}
                              </small>
                            </p>
                          )}

                          {latestAppeal?.reminded_at && (
                            <p className={`mb-0 ${text.muted}`}>
                              <small>
                                <strong>Last reminder:</strong>{" "}
                                {new Date(
                                  latestAppeal.reminded_at,
                                ).toLocaleString()}
                              </small>
                            </p>
                          )}
                        </div>
                        <div className={`${column.third} md:text-right`}>
                          {latestAppeal?.status === "RECEIVED" &&
                            (() => {
                              const canRemind = canShowReminder(latestAppeal);
                              const buttonClass = button(
                                canRemind
                                  ? "outline-primary"
                                  : "outline-secondary",
                              );

                              let buttonContent;
                              if (reminding) {
                                buttonContent = (
                                  <>
                                    <span
                                      className={`me-2 ${spinner("small")}`}
                                      aria-hidden="true"
                                    ></span>
                                    {"Sending..."}
                                  </>
                                );
                              } else if (canRemind) {
                                buttonContent = (
                                  <>
                                    <BiBell className="me-2" />
                                    Send Reminder
                                  </>
                                );
                              } else {
                                buttonContent = (
                                  <>
                                    <BiClock className="me-2" />
                                    Come back in 48 hours
                                  </>
                                );
                              }

                              return (
                                <button
                                  onClick={() => void sendReminder()}
                                  disabled={reminding || !canRemind}
                                  className={buttonClass}
                                >
                                  {buttonContent}
                                </button>
                              );
                            })()}
                        </div>
                      </div>

                      {latestAppeal !== null &&
                        [
                          latestAppeal.reason,
                          latestAppeal.solution,
                          latestAppeal.future,
                          latestAppeal.extra,
                        ].some(Boolean) && (
                          <div className="mt-6">
                            <div className="grid">
                              <button
                                className={button("outline-info")}
                                type="button"
                                aria-expanded={showAppealContent}
                                aria-controls="appealContent"
                                onClick={() =>
                                  setShowAppealContent((shown) => !shown)
                                }
                              >
                                <BiEye className="me-2" />
                                View Your Appeal Content
                              </button>
                            </div>
                            <div
                              className="mt-4"
                              id="appealContent"
                              hidden={!showAppealContent}
                            >
                              <div
                                className={`${card({ light: true })} ${cardBody}`}
                              >
                                <h6 className="mb-4">Your Submitted Appeal</h6>

                                {latestAppeal.reason && (
                                  <div className="mb-4">
                                    <strong>
                                      Do you know why you were banned?
                                    </strong>
                                    <div className={answerBox}>
                                      {latestAppeal.reason}
                                    </div>
                                  </div>
                                )}

                                {latestAppeal.solution && (
                                  <div className="mb-4">
                                    <strong>
                                      Have you taken any steps to make amends?
                                    </strong>
                                    <div className={answerBox}>
                                      {latestAppeal.solution}
                                    </div>
                                  </div>
                                )}

                                {latestAppeal.future && (
                                  <div className="mb-4">
                                    <strong>
                                      What will you do to avoid repeating the
                                      behavior?
                                    </strong>
                                    <div className={answerBox}>
                                      {latestAppeal.future}
                                    </div>
                                  </div>
                                )}

                                {latestAppeal.extra && (
                                  <div className="mb-0">
                                    <strong>
                                      Anything else you&apos;d like to add?
                                    </strong>
                                    <div className={answerBox}>
                                      {latestAppeal.extra}
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        )}

                      {latestAppeal?.status === "RECEIVED" &&
                        !canShowReminder(latestAppeal) &&
                        !latestAppeal?.reminded_at && (
                          <div
                            className={alert("info", "mt-4 mb-4")}
                            role="alert"
                          >
                            <BiInfoCircle className="me-2" />
                            You can send a reminder 48 hours after submitting
                            your appeal.
                          </div>
                        )}

                      {/* Coloured by the outcome, not the wording: a failed reminder
                          says "Your reminder was not sent." */}
                      {remindMessage && (
                        <div
                          className={alert(
                            remindMessage.kind === "success"
                              ? "success"
                              : "danger",
                            "mt-4 mb-4",
                          )}
                          role="alert"
                        >
                          {remindMessage.text}
                        </div>
                      )}
                    </div>
                  </div>

                  {latestAppeal?.status === "DENIED" && (
                    <div className={`${card({ border: "danger" })} mt-6`}>
                      <div className={cardHeader("danger")}>
                        <h5 className={`mb-0 ${text.danger}`}>
                          <BiXCircleFill className="me-2" />
                          Appeal Denied
                        </h5>
                      </div>
                      <div className={cardBody}>
                        {latestAppeal?.response_message && (
                          <p className="mb-4">
                            <strong>Moderator Response:</strong>
                            <br />
                            <span style={{ whiteSpace: "pre-wrap" }}>
                              {latestAppeal.response_message}
                            </span>
                          </p>
                        )}
                        <small className={text.muted}>
                          <em>
                            You can submit a new appeal from{" "}
                            {nextAppealAt(latestAppeal).toLocaleString()}.
                          </em>
                        </small>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {token && banStatus === "not_banned" && (
          <section className="py-12" style={{ marginTop: "80px" }}>
            <div className={container}>
              <div className={`${row} justify-center`}>
                <div className={column.main}>
                  {latestAppeal ? (
                    <>
                      <div className="mb-12 text-center">
                        <h1 className={display}>Appeal History</h1>
                        <p className={`${lead} ${text.success}`}>
                          <BiCheckCircle className="me-2" />
                          You are not currently banned from the server.
                        </p>
                      </div>

                      <div className={card()}>
                        <div className={cardHeader()}>
                          <h5 className="mb-0 text-inherit">
                            Your Latest Appeal
                          </h5>
                        </div>
                        <div className={cardBody}>
                          <p className="mb-4">
                            <strong>Status:</strong>{" "}
                            {getStatusBadge(latestAppeal.status)}
                          </p>

                          {latestAppeal.status === "ACCEPTED" && (
                            <div className={alert("success")} role="alert">
                              <h6>
                                <BiCheckCircleFill className="me-2" />
                                {"Appeal Accepted!"}
                              </h6>
                              {latestAppeal.response_message && (
                                <p className="mb-4">
                                  <strong>Moderator Response:</strong>{" "}
                                  <span style={{ whiteSpace: "pre-wrap" }}>
                                    {latestAppeal.response_message}
                                  </span>
                                </p>
                              )}
                              <a
                                href="https://discord.gg/TripSit"
                                target="_blank"
                                rel="noopener noreferrer"
                                className={button("success", buttonSize.small)}
                              >
                                <BiDiscord className="me-2" />
                                Join Discord
                              </a>
                            </div>
                          )}

                          {latestAppeal.status === "DENIED" && (
                            <div className={alert("warning")} role="alert">
                              <h6>
                                <BiExclamationTriangleFill className="me-2" />
                                {"Appeal was Denied"}
                              </h6>
                              {latestAppeal.response_message && (
                                <p className="mb-2">
                                  <strong>Moderator Response:</strong>{" "}
                                  <span style={{ whiteSpace: "pre-wrap" }}>
                                    {latestAppeal.response_message}
                                  </span>
                                </p>
                              )}
                              <small className={text.muted}>
                                <em>
                                  Note: Your ban may have been lifted separately
                                  from the appeal process.
                                </em>
                              </small>
                            </div>
                          )}

                          {latestAppeal.status === "RECEIVED" && (
                            <div className={alert("info")} role="alert">
                              <h6>
                                <BiClock className="me-2" />
                                Appeal Still Pending
                              </h6>
                              <p className="mb-0">
                                Your appeal is still being reviewed by
                                moderators.
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mb-12 text-center">
                        <h1 className={display}>Not Banned</h1>
                      </div>

                      <div className={card()}>
                        <div className={`${cardBody} text-center`}>
                          <div className="mb-6">
                            <BiCheckCircleFill
                              className={`text-[3rem] ${text.success}`}
                            />
                          </div>
                          <h5 className={cardTitle}>You&apos;re all good!</h5>
                          <p className={`last:mb-0 ${text.muted}`}>
                            You are not currently banned from the server.
                            There&apos;s nothing to appeal!
                          </p>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {message && (
          <div className={`${container} mt-6`}>
            <div className={`${row} justify-center`}>
              <div className={column.main}>
                <div
                  className={`${alert(message.kind === "success" ? "success" : "danger")} pr-12`}
                  role="alert"
                >
                  {message.kind === "success" ? (
                    <BiCheckCircleFill className="me-2" />
                  ) : (
                    <BiExclamationTriangleFill className="me-2" />
                  )}
                  {message.text}
                  <button
                    type="button"
                    className={alertClose}
                    aria-label="Close"
                    onClick={() => setMessage(null)}
                  >
                    {/* Bootstrap's close glyph, which the button used to draw as a background */}
                    <svg
                      viewBox="0 0 16 16"
                      className="block h-[1em] w-[1em]"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      <path d="M.293.293a1 1 0 0 1 1.414 0L8 6.586 14.293.293a1 1 0 1 1 1.414 1.414L9.414 8l6.293 6.293a1 1 0 0 1-1.414 1.414L8 9.414l-6.293 6.293a1 1 0 0 1-1.414-1.414L6.586 8 .293 1.707a1 1 0 0 1 0-1.414z" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
      <Footer />
    </>
  );
};

export default AppealPage;
