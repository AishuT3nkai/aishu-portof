/* content.js: reads data/site.json and fills every page.
   The HTML you see in the repo is the fallback: if the JSON fails to load,
   the site keeps the text that was written by hand. Edit in the panel, not here. */
(() => {
  "use strict";
  const self = document.currentScript || document.querySelector('script[src$="content.js"]');
  if (!self) return;
  const ROOT = new URL("../", self.src);
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const get = (obj, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
  const str = (v) => (typeof v === "string" ? v : "");

  /* Resolve a path from site.json against the site root, so "assets/x.webp" and
     "about/index.html" work on every page. Only http(s) is allowed. */
  function safeUrl(value) {
    if (typeof value !== "string" || !value.trim()) return "";
    try {
      const u = new URL(value, ROOT);
      return u.protocol === "http:" || u.protocol === "https:" ? u.href : "";
    } catch {
      return "";
    }
  }

  function el(tag, cls, txt) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }

  function applyText(data) {
    $$("[data-text]").forEach((node) => {
      const v = get(data, node.dataset.text);
      if (typeof v === "string") node.textContent = v;
    });
    $$("[data-href]").forEach((node) => {
      const url = safeUrl(get(data, node.dataset.href));
      if (url) node.setAttribute("href", url);
    });
    $$("[data-img]").forEach((node) => {
      const src = safeUrl(get(data, node.dataset.img));
      if (src) node.setAttribute("src", src);
    });
  }

  function applySeo(data) {
    const page = document.body.dataset.page;
    const seo = page && get(data, "seo." + page);
    if (!seo) return;
    if (seo.title) document.title = seo.title;
    const desc = $('meta[name="description"]');
    if (desc && seo.description) desc.setAttribute("content", seo.description);
    const ogTitle = $('meta[property="og:title"]');
    if (ogTitle && seo.title) ogTitle.setAttribute("content", seo.title);
    const ogDesc = $('meta[property="og:description"]');
    if (ogDesc && seo.description) ogDesc.setAttribute("content", seo.description);
    const ogImage = $('meta[property="og:image"]');
    const img = safeUrl(get(data, "brand.ogImage"));
    if (ogImage && img) ogImage.setAttribute("content", img);
  }

  function renderHomeCards(data) {
    const wrap = $('[data-render="home-cards"]');
    const cards = get(data, "home.cards");
    if (!wrap || !Array.isArray(cards)) return;
    wrap.replaceChildren(...cards.map((card, i) => {
      const a = el("a", "card " + (i % 2 ? "tl" : "tr"));
      const href = safeUrl(card && card.href);
      if (href) a.setAttribute("href", href);
      a.append(
        el("h2", null, str(card && card.title)),
        el("p", null, str(card && card.text)),
        el("span", "go", str(card && card.linkLabel))
      );
      return a;
    }));
  }

  function renderParagraphs(data) {
    const wrap = $("#about-paragraphs");
    const paragraphs = get(data, "about.paragraphs");
    if (!wrap || !Array.isArray(paragraphs)) return;
    wrap.replaceChildren(...paragraphs.map((p) => el("p", null, str(p))));
  }

  function renderSimpleList(data, path, mode) {
    const list = $('[data-render="' + mode + '"]');
    const items = get(data, path);
    if (!list || !Array.isArray(items)) return;
    list.replaceChildren(...items.map((item) => {
      const li = el("li");
      if (mode === "journey") {
        const left = el("span");
        left.append(el("b", null, str(item && item.role)), el("small", null, str(item && item.detail)));
        li.append(left, el("span", "dur", str(item && item.duration)));
      } else {
        li.append(document.createTextNode(str(item && item.name) + " "));
        li.append(el("span", null, str(item && item.note)));
      }
      return li;
    }));
  }

  function renderServers(data) {
    const wrap = $('[data-render="servers"]');
    const items = get(data, "servers.items");
    if (!wrap || !Array.isArray(items)) return;
    const joinLabel = str(get(data, "servers.joinLabel")) || "Join the server →";
    const shown = items.filter((s) => s && s.visible !== false);
    if (!shown.length) {
      wrap.replaceChildren(el("p", "empty", "No servers to show right now."));
      return;
    }
    wrap.replaceChildren(...shown.map((s, i) => {
      const a = el("a", "card " + (i % 2 ? "tr" : "tl"));
      const href = safeUrl(s.invite);
      if (href) {
        a.setAttribute("href", href);
        a.setAttribute("target", "_blank");
        a.setAttribute("rel", "noopener");
      }
      const badge = safeUrl(s.badge);
      if (badge) {
        const img = el("img", "badge");
        img.setAttribute("src", badge);
        img.setAttribute("alt", "");
        img.setAttribute("width", "64");
        img.setAttribute("height", "64");
        a.append(img);
      }
      a.append(
        el("h2", null, str(s.name)),
        el("p", null, str(s.description)),
        el("span", "go", joinLabel)
      );
      return a;
    }));
  }

  fetch(new URL("data/site.json", ROOT), { cache: "no-cache" })
    .then((res) => {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    })
    .then((data) => {
      if (!data || typeof data !== "object") return;
      applyText(data);
      applySeo(data);
      renderHomeCards(data);
      renderParagraphs(data);
      renderSimpleList(data, "about.skills.items", "skills");
      renderSimpleList(data, "about.languages.items", "languages");
      renderSimpleList(data, "about.journey.items", "journey");
      renderServers(data);
      document.dispatchEvent(new CustomEvent("site:ready", { detail: data }));
    })
    .catch((err) => {
      /* Keep the hand-written HTML that is already on the page. */
      console.warn("site.json not loaded, keeping static content:", err);
    });
})();
