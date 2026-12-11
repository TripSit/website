// Local browser acceptance check. Synthetic API responses never reach Discord.
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";

const origin = process.env.WEBCHAT_TEST_ORIGIN || "http://127.0.0.1:3010";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname));
const directory = await mkdtemp(join(tmpdir(), "tripsit-webchat-browser-"));
const browser = await puppeteer.launch({
  headless: true,
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = {
    status: "NEW",
    displayName: null,
    messages: [],
    intake: null,
  };
  // Simulates TripBot being down for the backup-chat check at the end.
  let outage = false;
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    const url = new URL(request.url());
    // Analytics and the home link's data prefetch can hang without internet access and would
    // block waiting for an idle network. Neither is part of the chat.
    if (
      url.hostname === "static.cloudflareinsights.com" ||
      url.pathname.startsWith("/_next/data/")
    )
      return request.abort();
    if (!url.pathname.startsWith("/api/v2/webchat")) return request.continue();
    // A volunteer's picture, which TripBot passes on from Discord.
    if (url.pathname.startsWith("/api/v2/webchat/media/"))
      return request.respond({
        status: 200,
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120"><rect width="160" height="120" fill="#46d8ec"/></svg>',
      });
    if (outage)
      return request.respond({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Guest chat is not available yet." }),
      });
    if (url.pathname.endsWith("/request")) {
      const body = JSON.parse(request.postData());
      assert.deepEqual(Object.keys(body.browserContext).sort(), [
        "requestNumber",
        "utcOffsetMinutes",
      ]);
      assert.equal(body.browserContext.requestNumber, 1);
      assert.ok(Number.isInteger(body.browserContext.utcOffsetMinutes));
      state.status = "OPEN";
      state.displayName = body.displayName;
      state.intake = { triage: body.triage, intro: body.intro };
      state.messages = [
        {
          id: "1",
          author: "Volunteer",
          // A long address checks links and wrapping on narrow screens.
          text: "Hi, welcome to TripSit. We’re here with you. Our combination chart: https://tripsit.me/combo/chart/en?highlight=a-long-address-for-wrapping.",
          at: new Date().toISOString(),
          guest: false,
        },
        {
          id: "3",
          author: "Volunteer",
          text: "",
          at: new Date().toISOString(),
          guest: false,
          media: [{ kind: "image", name: "calm.png", width: 160, height: 120 }],
        },
      ];
    }
    // "I need help again" picks the ended conversation back up.
    if (
      url.pathname.endsWith("/session") &&
      request.method() === "POST" &&
      JSON.parse(request.postData() || "{}").restart
    ) {
      state.status = "OPEN";
      state.messages.push({
        id: "4",
        author: "TripBot",
        text: "Hey Browser test (web guest), thanks for asking for help again. We can continue talking here: what’s up?",
        at: new Date().toISOString(),
        guest: false,
      });
    }
    if (url.pathname.endsWith("/messages")) {
      state.messages.push({
        id: "2",
        author: "Browser test (web)",
        text: JSON.parse(request.postData()).text,
        at: new Date().toISOString(),
        guest: true,
      });
      return request.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ uncertain: false }),
      });
    }
    if (url.pathname.endsWith("/resolve")) state.status = "CLOSED";
    return request.respond({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(state),
    });
  });
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewport({ width, height: 900 });
    await page.goto(`${origin}/webchat`, { waitUntil: "networkidle0" });
    await page.waitForSelector("#chat-name");
    assert.equal(await page.$('meta[name="robots"][content*="noindex"]'), null);
    assert.ok(await page.$('a[href="https://firesideproject.org/"]'));
    assert.ok(
      await page.$('a[href="https://warmline.org/warmdir.html#directory"]'),
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
      `Horizontal overflow at ${width}`,
    );
    await page.screenshot({
      path: `${directory}/intake-${width}.png`,
      fullPage: true,
    });
  }
  await page.type("#chat-name", "Browser test");
  await page.type("#chat-intro", "Synthetic UI test; no support needed.");
  await page.click('input[type="checkbox"]');
  await page.click('button[type="submit"]');
  await page.waitForSelector("#chat-message");
  assert.deepEqual(
    await page.$eval('[role="log"] a', (link) => [
      link.href,
      link.target,
      link.rel,
    ]),
    [
      "https://tripsit.me/combo/chart/en?highlight=a-long-address-for-wrapping",
      "_blank",
      "noopener noreferrer",
    ],
  );
  await page.click("details summary");
  assert.ok(
    (await page.content()).includes("Synthetic UI test; no support needed."),
  );
  assert.equal(
    await page.evaluate(() =>
      localStorage.getItem("tripsit.webchat.requestCount"),
    ),
    "1",
  );
  // The volunteer's picture loads through TripSit.
  await page.waitForFunction(() => {
    const picture = document.querySelector('[role="log"] img');
    return picture?.complete && picture.naturalWidth > 0;
  });
  assert.equal(
    await page.$eval(
      '[role="log"] img',
      (picture) => new URL(picture.src).pathname,
    ),
    "/api/v2/webchat/media/3/0",
  );
  await page.type("#chat-message", "Thanks for being here. ");
  // An emoji goes in where the cursor is.
  await page.click('button[aria-label="Add an emoji"]');
  await page.waitForSelector("#chat-emoji");
  await page.setViewport({ width: 390, height: 900 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
    "Emoji picker overflow at 390",
  );
  await page.screenshot({ path: `${directory}/emoji-390.png` });
  await page.setViewport({ width: 1440, height: 900 });
  await page.click('button[aria-label="green heart"]');
  assert.equal(
    await page.$eval("#chat-message", (box) => box.value),
    "Thanks for being here. 💚",
  );
  const boxHeight = () =>
    page.$eval("#chat-message", (box) => box.getBoundingClientRect().height);
  const oneLine = await boxHeight();
  // Shift+Enter starts a new line, and Enter sends.
  await page.keyboard.down("Shift");
  await page.keyboard.press("Enter");
  await page.keyboard.up("Shift");
  await page.keyboard.type("Second line.");
  assert.equal(
    await page.$eval("#chat-message", (box) => box.value),
    "Thanks for being here. 💚\nSecond line.",
  );
  // The message box grows with the message, and shrinks again once it's sent.
  assert.ok(
    (await boxHeight()) > oneLine + 10,
    "The message box should grow with a second line",
  );
  await page.keyboard.press("Enter");
  await page.waitForFunction(() =>
    document
      .querySelector('[role="log"]')
      .textContent.includes("Thanks for being here."),
  );
  await page.waitForFunction(
    (height) =>
      document.querySelector("#chat-message").getBoundingClientRect().height <=
      height + 1,
    {},
    oneLine,
  );
  for (const width of [1440, 390, 320]) {
    await page.setViewport({ width, height: 900 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
      `Chat overflow at ${width}`,
    );
    await page.screenshot({
      path: `${directory}/conversation-${width}.png`,
      fullPage: true,
    });
  }
  // Resources open beside the chat, which stays open.
  for (const width of [1440, 390, 320]) {
    await page.setViewport({ width, height: 900 });
    await page.click('button[aria-controls="chat-resources"]');
    await page.waitForSelector("#chat-resources");
    assert.ok(await page.$("#chat-message"));
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
      `Resources overflow at ${width}`,
    );
    await page.screenshot({ path: `${directory}/resources-${width}.png` });
    await page.keyboard.press("Escape");
    await page.waitForFunction(
      () => !document.querySelector("#chat-resources"),
    );
  }
  await page.setViewport({ width: 1440, height: 900 });
  // The Sound button turns chimes off and on again.
  const sound = 'button[aria-pressed][title*="sound"]';
  assert.equal(await page.$eval(sound, (b) => b.textContent), "🔔Sound");
  await page.click(sound);
  assert.equal(
    await page.$eval(sound, (b) => b.getAttribute("aria-pressed")),
    "false",
  );
  await page.click(sound);
  assert.equal(
    await page.$eval(sound, (b) => b.getAttribute("aria-pressed")),
    "true",
  );
  // A volunteer's "Get their attention" flashes the tab's title and icon while the visitor is away.
  const plainTitle = await page.title();
  const icons = () =>
    page.$$eval('link[rel~="icon"]', (links) =>
      links.map((link) => link.getAttribute("href")),
    );
  const plainIcons = await icons();
  assert.ok(plainIcons.length > 0);
  const away = (value) =>
    page.evaluate((value) => {
      window.away = value;
      Object.defineProperty(document, "hidden", {
        configurable: true,
        get: () => window.away,
      });
      document.hasFocus = () => !window.away;
      document.dispatchEvent(new Event("visibilitychange"));
      if (!value) window.dispatchEvent(new Event("focus"));
    }, value);
  await away(true);
  state.attentionAt = new Date().toISOString();
  state.messages.push({
    id: "5",
    author: "TripBot",
    text: "🔔 Volunteer is checking in: are you still there? Reply here when you can.",
    at: new Date().toISOString(),
    guest: false,
  });
  await page.waitForFunction(() => document.title.startsWith("🔔"), {
    timeout: 15000,
  });
  const flashing = await icons();
  assert.ok(flashing.every((href) => href.startsWith("data:image/svg+xml")));
  const firstTitle = await page.title();
  await page.waitForFunction(
    (title) => document.title !== title && document.title.startsWith("🔔"),
    {},
    firstTitle,
  );
  await away(false);
  await page.waitForFunction(
    (title) => document.title === title,
    {},
    plainTitle,
  );
  assert.deepEqual(await icons(), plainIcons);
  delete state.attentionAt;
  // A volunteer's "resolved" leaves the chat open until the visitor ends it.
  state.status = "RESOLVED";
  state.writable = true;
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForSelector("#chat-message");
  delete state.writable;
  await page.evaluate(() =>
    [...document.querySelectorAll("button")]
      .find((button) => button.textContent === "I’m good now!")
      .click(),
  );
  await page.waitForFunction(() => !document.querySelector("#chat-message"));
  // Needing help again reopens the same conversation instead of a new request.
  await page.evaluate(() =>
    [...document.querySelectorAll("button")]
      .find((button) => button.textContent === "I need help again")
      .click(),
  );
  await page.waitForSelector("#chat-message");
  assert.ok(
    (await page.content()).includes("thanks for asking for help again"),
  );
  assert.equal(await page.$("#chat-name"), null);
  for (const status of ["PAUSED", "BLOCKED"]) {
    state.status = status;
    state.messages = [];
    state.intake = null;
    state.notice = "Webchat availability test";
    state.privacyAvailable = true;
    await page.reload({ waitUntil: "networkidle0" });
    await page.waitForFunction(() =>
      document.body.textContent.includes("Webchat availability test"),
    );
    assert.equal(await page.$("#chat-message"), null);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    assert.ok(await page.$('a[href="https://firesideproject.org/"]'));
    await page.screenshot({
      path: `${directory}/${status.toLowerCase()}-320.png`,
      fullPage: true,
    });
  }
  // TripBot can't open a conversation, or can't be reached: the page connects the visitor to the
  // WidgetBot backup chat instead of a dead end.
  for (const [width, reason] of [
    [1440, "unavailable"],
    [1440, "outage"],
    [390, "outage"],
    [320, "outage"],
  ]) {
    Object.assign(state, { status: "UNAVAILABLE", notice: undefined });
    outage = reason === "outage";
    await page.setViewport({ width, height: 900 });
    await page.goto(`${origin}/webchat`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      (text) => document.body.textContent.includes(text),
      {},
      reason === "outage"
        ? "chat service isn’t responding"
        : "can’t open new conversations",
    );
    await page.waitForSelector('iframe[src*="widgetbot"]', { timeout: 20000 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
      `Backup chat overflow at ${width}`,
    );
    await page.screenshot({
      path: `${directory}/backup-${reason}-${width}.png`,
      fullPage: true,
    });
  }
  assert.deepEqual(errors, []);
  console.log(
    `PASS: indexable page, intake, conversation, volunteer link and picture, emoji, resources, send, sound toggle, attention flash, resolved-but-open, resolve, help again, paused/blocked, and WidgetBot fallback; no horizontal overflow at 320–1440px. Screenshots: ${directory}`,
  );
} finally {
  await browser.close();
}
