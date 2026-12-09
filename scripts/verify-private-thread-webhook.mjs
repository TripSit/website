// Run in the development TripBot container; never prints tokens or support content.
import assert from "node:assert/strict";
import dotenv from "dotenv";
dotenv.config({ quiet: true });

const DEV_GUILD = "960606557622657026";
const base = "https://discord.com/api/v10";
let parent;
let webhook;
async function request(path, method = "GET", body, authenticated = true) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(authenticated
        ? { Authorization: `Bot ${process.env.DISCORD_CLIENT_TOKEN}` }
        : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const data = response.status === 204 ? null : await response.json();
  if (!response.ok)
    throw new Error(
      `${method} ${path.split("/").slice(0, 3).join("/")} HTTP ${response.status}, code ${data?.code}`,
    );
  return data;
}
async function main() {
  assert.notEqual(process.env.NODE_ENV, "production");
  assert.equal(
    process.env.DISCORD_GUILD_ID,
    DEV_GUILD,
    "Refusing any guild except the existing development guild",
  );
  assert.ok(process.env.DISCORD_CLIENT_TOKEN, "Development token missing");
  const bot = await request("/users/@me");
  try {
    parent = await request(`/guilds/${DEV_GUILD}/channels`, "POST", {
      name: "webchat-webhook-test",
      type: 0,
      permission_overwrites: [
        { id: DEV_GUILD, type: 0, deny: "1024" },
        { id: bot.id, type: 1, allow: "536881152" },
      ],
    });
    webhook = await request(`/channels/${parent.id}/webhooks`, "POST", {
      name: "Webchat compatibility test",
    });
    const thread = await request(`/channels/${parent.id}/threads`, "POST", {
      name: "Disposable private webhook test",
      type: 12,
      invitable: false,
      auto_archive_duration: 60,
    });
    assert.equal(thread.type, 12);
    const message = await request(
      `/webhooks/${webhook.id}/${webhook.token}?thread_id=${thread.id}&wait=true`,
      "POST",
      {
        content: "Automated webchat compatibility test. No support request.",
        username: "Test visitor (web)",
        allowed_mentions: { parse: [] },
      },
      false,
    );
    assert.equal(message.channel_id, thread.id);
    assert.equal(message.webhook_id, webhook.id);
    const readback = await request(
      `/channels/${thread.id}/messages/${message.id}`,
    );
    assert.equal(readback.content, message.content);
    console.log(
      "PASS: webhook posted into bot-created private thread; bot readback confirmed.",
    );
    await request(`/channels/${thread.id}`, "PATCH", {
      archived: true,
      locked: false,
    });
    await request(
      `/webhooks/${webhook.id}/${webhook.token}?thread_id=${thread.id}&wait=true`,
      "POST",
      {
        content: "Archived-thread test.",
        allowed_mentions: { parse: [] },
      },
      false,
    );
    assert.equal(
      (await request(`/channels/${thread.id}`)).thread_metadata.archived,
      false,
    );
    console.log(
      "PASS: posting unarchives an unlocked thread; application must enforce closure.",
    );
    await request(`/channels/${thread.id}`, "PATCH", {
      archived: true,
      locked: true,
    });
    const response = await fetch(
      `${base}/webhooks/${webhook.id}/${webhook.token}?thread_id=${thread.id}&wait=true`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: "Locked-thread test.",
          allowed_mentions: { parse: [] },
        }),
        signal: AbortSignal.timeout(20000),
      },
    );
    console.log(
      `OBSERVED: webhook into locked/archived thread returned HTTP ${response.status}.`,
    );
  } finally {
    if (webhook) await request(`/webhooks/${webhook.id}`, "DELETE");
    if (parent) await request(`/channels/${parent.id}`, "DELETE");
    console.log(
      "Temporary webhook and parent channel removed (including its threads).",
    );
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
