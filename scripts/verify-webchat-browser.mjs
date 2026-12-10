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
      ];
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
  await page.type("#chat-message", "Thanks for being here.");
  await page.click('button[type="submit"]');
  await page.waitForFunction(() =>
    document
      .querySelector('[role="log"]')
      .textContent.includes("Thanks for being here."),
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
    `PASS: indexable page, intake, conversation, volunteer link, send, resolved-but-open, resolve, paused/blocked, and WidgetBot fallback; no horizontal overflow at 320–1440px. Screenshots: ${directory}`,
  );
} finally {
  await browser.close();
}
