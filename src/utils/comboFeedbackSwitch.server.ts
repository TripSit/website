import { envOrDefault } from "./envOrDefault";
import { siteOrigin } from "./siteOrigin";

// The off switch for /combo/feedback. TripSit's team flips it in Discord with TripBot's
// `/team combo_feedback`, and TripBot says which way it is at this address.
const CHECK_EVERY_MS = 15_000;

let enabled = true;
let checkedAt = Number.NEGATIVE_INFINITY;

export function resetSwitch(): void {
  enabled = true;
  checkedAt = Number.NEGATIVE_INFINITY;
}

// When TripBot can't be reached, the last answer stands, so an outage neither closes the form
// nor reopens one the team closed. A server that has never had an answer leaves it open.
export async function feedbackEnabled(
  now: number,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (now - checkedAt < CHECK_EVERY_MS) return enabled;
  checkedAt = now;
  try {
    const response = await fetchImpl(
      new URL(
        "/api/v2/combo-feedback",
        envOrDefault(process.env.TRIPBOT_API_URL, siteOrigin),
      ),
      { signal: AbortSignal.timeout(3000) },
    );
    if (!response.ok) throw new Error(`TripBot answered ${response.status}`);
    const data = (await response.json()) as { enabled?: unknown };
    if (typeof data.enabled !== "boolean") {
      throw new TypeError("TripBot's answer has no state");
    }
    enabled = data.enabled;
  } catch (error) {
    console.error("Combo feedback: couldn't check the off switch", error);
  }
  return enabled;
}
