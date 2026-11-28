"use strict";

/* Shared contact-form handler for Netlify Functions and Vercel Functions.
   The Discord webhook URL lives in DISCORD_WEBHOOK_URL, never in the browser. */

const RATE_MS = 60_000;
const GLOBAL_LIMIT = 60; // per instance, per minute, on top of the per-IP limit
const hits = new Map();
let windowStart = Date.now();
let windowCount = 0;

function json(status, body, extra = {}) {
  return {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extra,
    },
    body: JSON.stringify(body),
  };
}

function header(headers, name) {
  if (!headers) return "";
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) return headers[key];
  }
  return "";
}

function clientIp(headers) {
  const raw = header(headers, "x-nf-client-connection-ip")
    || header(headers, "x-forwarded-for")
    || header(headers, "x-real-ip")
    || "";
  return String(raw).split(",")[0].trim() || "unknown";
}

function parseBody(event) {
  let raw = event.body;
  if (raw == null) return {};
  if (event.isBase64Encoded) raw = Buffer.from(raw, "base64").toString("utf8");
  if (typeof raw === "object") return raw;
  if (typeof raw !== "string") return {};
  if (raw.length > 20_000) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function clean(value, max) {
  return typeof value === "string"
    ? value.replace(/\r\n/g, "\n").trim().slice(0, max)
    : "";
}

function webhookUrl() {
  const url = process.env.DISCORD_WEBHOOK_URL || process.env.DISCORD_WEBHOOK || "";
  return /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+$/.test(url)
    ? url
    : "";
}

async function handleMessage(event = {}) {
  const method = String(event.method || "POST").toUpperCase();

  if (method === "GET") {
    return json(200, { ok: true, configured: Boolean(webhookUrl()) });
  }
  if (method === "OPTIONS") {
    return { status: 204, headers: { Allow: "GET, POST, OPTIONS" }, body: "" };
  }
  if (method !== "POST") {
    return json(405, { ok: false, error: "Method not allowed" }, { Allow: "GET, POST, OPTIONS" });
  }

  const payload = parseBody(event);
  if (payload === null) return json(413, { ok: false, error: "Message is too long." });

  /* Honeypot: bots fill the hidden field, people do not. */
  if (payload.website) return json(200, { ok: true });

  const message = clean(payload.message, 1500);
  const name = clean(payload.name, 80) || "Anonymous";
  const page = clean(payload.page, 120);

  if (message.length < 2) {
    return json(400, { ok: false, error: "Write a message first." });
  }

  const hook = webhookUrl();
  if (!hook) {
    return json(503, { ok: false, error: "The message form is not set up yet." });
  }

  const now = Date.now();
  const ip = clientIp(event.headers || {});
  const last = hits.get(ip) || 0;
  if (now - last < RATE_MS) {
    const wait = Math.ceil((RATE_MS - (now - last)) / 1000);
    return json(
      429,
      { ok: false, error: "Please wait " + wait + "s before sending another message.", retryAfter: wait },
      { "Retry-After": String(wait) }
    );
  }

  if (now - windowStart > RATE_MS) {
    windowStart = now;
    windowCount = 0;
  }
  windowCount += 1;
  if (windowCount > GLOBAL_LIMIT) {
    return json(
      429,
      { ok: false, error: "Too many messages right now. Try again in a minute.", retryAfter: 60 },
      { "Retry-After": "60" }
    );
  }

  hits.set(ip, now);
  if (hits.size > 2000) {
    for (const [key, at] of hits) {
      if (now - at > RATE_MS * 5) hits.delete(key);
    }
  }

  const payloadForDiscord = {
    username: "Aishu site",
    allowed_mentions: { parse: [] },
    embeds: [{
      title: "New message from aishu site",
      color: 0xff8fb1,
      description: message,
      fields: [
        { name: "Name", value: name, inline: true },
        { name: "Page", value: page || "/", inline: true },
      ],
      timestamp: new Date().toISOString(),
      footer: { text: "aishu-portof" },
    }],
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let res;
    try {
      res = await fetch(hook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloadForDiscord),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      if (res.status === 429) {
        return json(
          429,
          { ok: false, error: "Slow down a little. Try again in a minute.", retryAfter: 60 },
          { "Retry-After": "60" }
        );
      }
      return json(502, { ok: false, error: "Couldn't deliver the message." });
    }
  } catch {
    return json(502, { ok: false, error: "Couldn't deliver the message." });
  }

  return json(200, { ok: true });
}

module.exports = { handleMessage };
