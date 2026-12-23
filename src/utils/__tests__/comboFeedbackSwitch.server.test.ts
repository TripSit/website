/** @jest-environment node */
import { feedbackEnabled, resetSwitch } from "../comboFeedbackSwitch.server";

const NOW = 1_800_000_000_000;
const LATER = NOW + 15_000;

const answer = (body: unknown, status = 200) =>
  jest.fn(async () => Response.json(body, { status }));

beforeEach(() => {
  resetSwitch();
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  delete process.env.TRIPBOT_API_URL;
  jest.restoreAllMocks();
});

test.each([
  ["", "https://tripsit.me/api/v2/combo-feedback"], // how compose passes an unset variable
  ["https://bot.example", "https://bot.example/api/v2/combo-feedback"],
])("with TRIPBOT_API_URL=%j asks %s", async (url, address) => {
  process.env.TRIPBOT_API_URL = url;
  const on = answer({ enabled: true });
  await feedbackEnabled(NOW, on);
  expect(on).toHaveBeenCalledWith(new URL(address), expect.anything());
});

test("asks TripBot, at most every 15 seconds", async () => {
  const off = answer({ enabled: false });
  expect(await feedbackEnabled(NOW, off)).toBe(false);
  expect(await feedbackEnabled(NOW + 14_999, off)).toBe(false);
  expect(off).toHaveBeenCalledTimes(1);
  expect(off).toHaveBeenCalledWith(
    new URL("https://tripsit.me/api/v2/combo-feedback"),
    expect.anything(),
  );
  expect(await feedbackEnabled(LATER, answer({ enabled: true }))).toBe(true);
});

test.each([
  ["an error", answer({}, 500)],
  ["an older TripBot without the switch", answer({}, 404)],
  ["an answer without a state", answer({ enabled: "no" })],
  ["no connection", jest.fn(async () => Promise.reject(new Error("down")))],
])("keeps the last known state after %s", async (_label, broken) => {
  expect(await feedbackEnabled(NOW, broken)).toBe(true);
  await feedbackEnabled(LATER, answer({ enabled: false }));
  expect(await feedbackEnabled(LATER + 15_000, broken)).toBe(false);
});
