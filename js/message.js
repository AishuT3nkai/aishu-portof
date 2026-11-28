/* message.js: the contact form. Posts to /api/message (Netlify redirect or Vercel
   function), which forwards to the Discord webhook. The webhook URL never reaches
   the browser. One message per minute per visitor. */
(() => {
  "use strict";
  const form = document.getElementById("msg-form");
  if (!form) return;

  const nameInput = document.getElementById("msg-name");
  const messageInput = document.getElementById("msg-text");
  const honey = document.getElementById("msg-web");
  const button = form.querySelector('button[type="submit"]');
  const status = document.getElementById("msg-status");
  const successNode = document.getElementById("msg-success");
  const errorNode = document.getElementById("msg-error");
  const discordLink = document.getElementById("msg-discord");

  const WAIT = 60_000;
  const STORE_KEY = "aishu:last-message";
  let label = button ? button.textContent.trim() || "Send message" : "Send message";
  const successText = () => ((successNode && successNode.textContent) || "Sent! Thanks.").trim();
  const errorText = () => ((errorNode && errorNode.textContent) || "Couldn't send it. Try again in a moment.").trim();

  /* content.js fills the texts after fetching site.json. If it finished before
     this script, the button already has the new label; if not, this catches it. */
  document.addEventListener("site:ready", (event) => {
    const msg = event.detail && event.detail.message;
    if (msg && typeof msg.button === "string" && msg.button.trim()) label = msg.button.trim();
    if (button && !button.disabled) button.textContent = label;
  });

  function read(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, value); } catch { /* private mode */ }
  }

  function say(text, kind) {
    if (!status) return;
    status.textContent = text;
    status.className = "status" + (kind ? " " + kind : "");
    status.dataset.kind = kind || "";
  }

  function cooldownLeft() {
    const until = Number(read(STORE_KEY) || 0);
    return Math.max(0, until - Date.now());
  }

  function tick() {
    if (!button) return;
    const left = cooldownLeft();
    if (left > 0) {
      button.disabled = true;
      button.textContent = "Wait " + Math.ceil(left / 1000) + "s";
      if (status && status.dataset.kind !== "ok" && status.dataset.kind !== "warn") {
        say("One message per minute, please.", "warn");
      }
    } else {
      button.disabled = false;
      button.textContent = label;
      if (status && status.dataset.kind === "warn") say("");
    }
  }

  let ticker = null;
  function startTicker() {
    if (ticker) return;
    ticker = setInterval(() => {
      tick();
      if (cooldownLeft() <= 0) {
        clearInterval(ticker);
        ticker = null;
      }
    }, 1000);
  }

  /* A shared Discord link is already on the page; make sure it stays useful
     if the form is not deployed. */
  if (discordLink) discordLink.setAttribute("rel", "noopener");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!button || button.disabled) return;

    const message = (messageInput && messageInput.value || "").trim();
    if (message.length < 2) {
      if (messageInput) messageInput.focus();
      say("Write a message first.", "err");
      return;
    }

    /* Honeypot: real people never see this field. Pretend it worked. */
    if (honey && honey.value) {
      say(successText(), "ok");
      return;
    }

    const oldLabel = button.textContent;
    button.disabled = true;
    button.textContent = "Sending…";
    say("");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);

    try {
      const res = await fetch("/api/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: (nameInput && nameInput.value || "").trim(),
          message,
          page: location.pathname,
          website: (honey && honey.value) || "",
        }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error || "HTTP " + res.status);
        err.retryAfter = Number(data.retryAfter || 0);
        throw err;
      }
      if (messageInput) messageInput.value = "";
      write(STORE_KEY, String(Date.now() + WAIT));
      say(successText(), "ok");
      startTicker();
    } catch (err) {
      if (err && err.retryAfter) {
        write(STORE_KEY, String(Date.now() + err.retryAfter * 1000));
        say("Please wait " + err.retryAfter + "s before sending another one.", "warn");
        startTicker();
      } else if (err && err.name === "AbortError") {
        say("That took too long. Check your connection and try again.", "err");
      } else {
        say(errorText(), "err");
      }
    } finally {
      clearTimeout(timer);
      if (button) button.textContent = oldLabel;
      tick();
    }
  });

  tick();
  if (cooldownLeft() > 0) startTicker();
})();
