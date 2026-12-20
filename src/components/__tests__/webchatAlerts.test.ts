import {
  ATTENTION_ICONS,
  ATTENTION_TITLE,
  TabAlerts,
  readSoundOn,
  rememberSoundOn,
} from "../webchatAlerts";

// The module keeps one sound system for the page, so every test shares this one.
const sound = {
  state: "running",
  currentTime: 0,
  destination: {},
  resume: jest.fn(async () => {}),
  createOscillator: jest.fn(() => ({
    type: "",
    frequency: { value: 0 },
    connect: (node: unknown) => node,
    start: jest.fn(),
    stop: jest.fn(),
  })),
  createGain: jest.fn(() => ({
    gain: {
      setValueAtTime: jest.fn(),
      exponentialRampToValueAtTime: jest.fn(),
    },
    connect: (node: unknown) => node,
  })),
};
const notes = () => sound.createOscillator.mock.calls.length;

let hidden = false;
let focused = true;
const icons = () =>
  [...document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')].map(
    (link) => link.getAttribute("href"),
  );
const reply = (id: string) => ({ id, guest: false });
const AT = "2026-12-11T22:00:00.000Z";

beforeAll(() => {
  Object.defineProperty(window, "AudioContext", {
    configurable: true,
    value: jest.fn(() => sound),
  });
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  });
});
afterAll(() => {
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => false,
  });
});
beforeEach(() => {
  jest.useFakeTimers();
  hidden = false;
  focused = true;
  jest.spyOn(document, "hasFocus").mockImplementation(() => focused);
  sound.state = "running";
  sound.createOscillator.mockClear();
  sessionStorage.clear();
  localStorage.clear();
  document.head.innerHTML =
    '<link rel="icon" href="/favicon.ico"><link rel="shortcut icon" href="/assets/img/favicon.png">';
  document.title = "Live Chat - TripSit";
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test("flashes the title and icon of a tab the visitor has left, until they come back", () => {
  const alerts = new TabAlerts();
  hidden = true;
  focused = false;
  alerts.attention(AT, true);
  expect(document.title).toBe(ATTENTION_TITLE);
  expect(icons()).toEqual([ATTENTION_ICONS[0], ATTENTION_ICONS[0]]);
  // Both halves of the flash stand out, so a tab whose timers are slowed still does.
  jest.advanceTimersByTime(1000);
  expect(document.title).toBe("🔔 Live Chat - TripSit");
  expect(icons()).toEqual([ATTENTION_ICONS[1], ATTENTION_ICONS[1]]);
  jest.advanceTimersByTime(1000);
  expect(document.title).toBe(ATTENTION_TITLE);
  // Showing the tab isn't enough while another window has the focus.
  hidden = false;
  alerts.check();
  expect(document.title).toBe(ATTENTION_TITLE);
  focused = true;
  alerts.check();
  expect(document.title).toBe("Live Chat - TripSit");
  expect(icons()).toEqual(["/favicon.ico", "/assets/img/favicon.png"]);
  expect(document.querySelector("[data-plain-href]")).toBeNull();
  jest.advanceTimersByTime(5000);
  expect(document.title).toBe("Live Chat - TripSit");
});

test("flashes for a visitor who is in another window with the tab still showing", () => {
  const alerts = new TabAlerts();
  focused = false;
  alerts.attention(AT, true);
  expect(document.title).toBe(ATTENTION_TITLE);
  focused = true;
  alerts.check();
  expect(document.title).toBe("Live Chat - TripSit");
});

test("only chimes for a visitor who is looking at the chat", () => {
  const alerts = new TabAlerts();
  alerts.attention(AT, true);
  expect(notes()).toBe(4);
  expect(document.title).toBe("Live Chat - TripSit");
  expect(icons()).toEqual(["/favicon.ico", "/assets/img/favicon.png"]);
});

test("alerts once for each request, even after a reload", () => {
  const alerts = new TabAlerts();
  alerts.attention(AT, true);
  alerts.attention(AT, true);
  new TabAlerts().attention(AT, true);
  expect(notes()).toBe(4);
  new TabAlerts().attention("2026-12-11T22:01:00.000Z", true);
  expect(notes()).toBe(8);
  // TripBot stops sending it after two minutes.
  alerts.attention(null, true);
  alerts.attention(undefined, true);
  expect(notes()).toBe(8);
});

test("stays quiet when the visitor turned sounds off", () => {
  const alerts = new TabAlerts();
  hidden = true;
  alerts.messages([reply("1")], false);
  alerts.messages([reply("1"), reply("2")], false);
  alerts.attention(AT, false);
  expect(notes()).toBe(0);
  expect(document.title).toBe(ATTENTION_TITLE);
});

test("counts replies while the tab is hidden, with one soft chime for a burst of them", () => {
  const alerts = new TabAlerts();
  alerts.messages([reply("1")], true);
  hidden = true;
  alerts.messages([reply("1"), reply("2")], true);
  alerts.messages([reply("1"), reply("2"), reply("3"), reply("4")], true);
  expect(document.title).toBe("(3) Live Chat - TripSit");
  expect(notes()).toBe(1);
  // The visitor's own messages and ones already seen don't count.
  alerts.messages(
    [reply("1"), reply("2"), reply("3"), reply("4"), { id: "5", guest: true }],
    true,
  );
  expect(document.title).toBe("(3) Live Chat - TripSit");
  jest.advanceTimersByTime(10_000);
  alerts.messages(
    [reply("1"), reply("2"), reply("3"), reply("4"), reply("6")],
    true,
  );
  expect(notes()).toBe(2);
  hidden = false;
  alerts.check();
  expect(document.title).toBe("Live Chat - TripSit");
});

test("a request for attention and its message make one chime, with the count shown in the flash", () => {
  const alerts = new TabAlerts();
  alerts.messages([reply("1")], true);
  hidden = true;
  focused = false;
  alerts.attention(AT, true);
  alerts.messages([reply("1"), reply("2")], true);
  expect(notes()).toBe(4);
  expect(document.title).toBe(ATTENTION_TITLE);
  jest.advanceTimersByTime(1000);
  expect(document.title).toBe("🔔 (1) Live Chat - TripSit");
});

test("doesn't count the conversation as it first loads", () => {
  const alerts = new TabAlerts();
  hidden = true;
  alerts.messages([reply("1"), reply("2")], true);
  expect(document.title).toBe("Live Chat - TripSit");
  expect(notes()).toBe(0);
});

test("puts the title and icon back when the page closes", () => {
  const alerts = new TabAlerts();
  hidden = true;
  focused = false;
  alerts.attention(AT, true);
  alerts.stop();
  expect(document.title).toBe("Live Chat - TripSit");
  expect(icons()).toEqual(["/favicon.ico", "/assets/img/favicon.png"]);
  jest.advanceTimersByTime(3000);
  expect(document.title).toBe("Live Chat - TripSit");
});

test("plays nothing, then or later, when the browser won't allow sound yet", async () => {
  sound.state = "suspended";
  // The browser holds resume() until the visitor uses the page.
  sound.resume.mockImplementationOnce(() => new Promise(() => {}));
  new TabAlerts().attention(AT, true);
  await jest.advanceTimersByTimeAsync(300);
  expect(notes()).toBe(0);
});

test("remembers only that sounds were turned off", () => {
  expect(readSoundOn()).toBe(true);
  rememberSoundOn(false);
  expect(localStorage.getItem("tripsit.webchat.sound")).toBe("off");
  expect(readSoundOn()).toBe(false);
  rememberSoundOn(true);
  expect(localStorage).toHaveLength(0);
  expect(readSoundOn()).toBe(true);
});

test("discreet mode stops active alerts and suppresses new chimes, flashes and counts", () => {
  const alerts = new TabAlerts();
  hidden = true;
  focused = false;
  alerts.messages([reply("1")], false);
  alerts.attention(AT, false);
  expect(document.title).toBe(ATTENTION_TITLE);
  alerts.setQuiet(true);
  alerts.messages([reply("1"), reply("2")], true);
  alerts.attention("2026-12-11T22:01:00.000Z", true);
  jest.advanceTimersByTime(3000);
  expect(notes()).toBe(0);
  expect(document.title).toBe("Live Chat - TripSit");
  expect(icons()).toEqual(["/favicon.ico", "/assets/img/favicon.png"]);
  alerts.setQuiet(false);
  alerts.messages([reply("1"), reply("2")], true);
  expect(notes()).toBe(0);
});
