/* admin.js: the private panel. It edits data/site.json through the GitHub
   Contents API, so one save updates every page after the host redeploys.
   The token stays in this browser; it is never sent anywhere except GitHub. */
(() => {
  "use strict";

  // ---------- tiny helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const get = (obj, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
  const set = (obj, path, value) => {
    const keys = path.split(".");
    const last = keys.pop();
    let target = obj;
    for (const key of keys) {
      if (target[key] == null || typeof target[key] !== "object") target[key] = {};
      target = target[key];
    }
    target[last] = value;
  };

  const LS = {
    get(key, fallback = null) {
      try {
        const raw = localStorage.getItem(key);
        return raw == null ? fallback : JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
    },
    del(key) {
      try { localStorage.removeItem(key); } catch { /* private mode */ }
    },
  };

  const SITE_ROOT = new URL("../../", location.href);
  function assetUrl(value) {
    if (typeof value !== "string" || !value.trim()) return "";
    try {
      const u = new URL(value, SITE_ROOT);
      return /^https?:$/.test(u.protocol) ? u.href : "";
    } catch {
      return "";
    }
  }

  // ---------- state ----------
  const DEFAULT_REPO = { owner: "AishuT3nkai", name: "aishu-portof", branch: "main" };
  const storedRepo = LS.get("aishu:repo", null);
  const state = {
    token: null,
    user: null,
    repo: { ...DEFAULT_REPO, ...(storedRepo && typeof storedRepo === "object" ? storedRepo : {}) },
    sha: null,
    data: null,
    saved: "",
    dirty: false,
    saving: false,
    queued: false,
    autosave: LS.get("aishu:autosave", true) !== false,
    timer: null,
    pick: null,
    pickOpts: null,
  };
  let toastTimer = null;

  const draftKey = () => "aishu:draft:" + state.repo.owner + "/" + state.repo.name + ":" + state.repo.branch;

  // ---------- GitHub ----------
  const encodePath = (path) => String(path).split("/").filter(Boolean).map(encodeURIComponent).join("/");

  async function gh(path, opts = {}) {
    const headers = {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + state.token,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(opts.body ? { "Content-Type": "application/json" } : {}),
      ...(opts.headers || {}),
    };
    const res = await fetch("https://api.github.com" + path, { ...opts, headers, cache: "no-store" });
    const raw = await res.text();
    let data = null;
    if (raw) {
      try { data = JSON.parse(raw); } catch { data = null; }
    }
    if (!res.ok) {
      const err = new Error((data && data.message) || "GitHub error " + res.status);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  async function getFile(path) {
    const data = await gh("/repos/" + state.repo.owner + "/" + state.repo.name + "/contents/" + encodePath(path) + "?ref=" + encodeURIComponent(state.repo.branch));
    if (Array.isArray(data)) throw new Error("Itu folder, bukan file.");
    return { text: data.content ? fromBase64(data.content) : "", sha: data.sha, size: data.size };
  }

  async function putFile(path, content, message, isBase64 = false) {
    const bodyContent = isBase64 ? content : toBase64(content);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let sha = null;
      try { sha = (await getFile(path)).sha; } catch (e) { if (e.status !== 404) throw e; }
      const payload = { message, content: bodyContent, branch: state.repo.branch };
      if (sha) payload.sha = sha;
      try {
        const result = await gh("/repos/" + state.repo.owner + "/" + state.repo.name + "/contents/" + encodePath(path), {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        if (result && result.content) state.sha = result.content.sha;
        return result;
      } catch (e) {
        if (e.status === 409 && attempt === 0) continue;
        throw e;
      }
    }
    throw new Error("Gagal menyimpan setelah 2 percobaan.");
  }

  // ---------- base64 (UTF-8 safe) ----------
  function bytesToBase64(bytes) {
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }
  function toBase64(text) { return bytesToBase64(new TextEncoder().encode(text)); }
  function fromBase64(b64) {
    const bin = atob(String(b64).replace(/\s+/g, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  // ---------- token ----------
  function storeToken(token, remember) {
    try {
      if (remember) {
        localStorage.setItem("aishu:token", token);
        sessionStorage.removeItem("aishu:token");
      } else {
        sessionStorage.setItem("aishu:token", token);
        localStorage.removeItem("aishu:token");
      }
    } catch { /* private mode */ }
  }
  function clearToken() {
    try {
      localStorage.removeItem("aishu:token");
      sessionStorage.removeItem("aishu:token");
    } catch { /* private mode */ }
  }
  function readToken() {
    try { return localStorage.getItem("aishu:token") || sessionStorage.getItem("aishu:token"); } catch { return null; }
  }

  // ---------- UI ----------
  function toast(text, kind) {
    const node = $("#toast");
    if (!node) return;
    node.textContent = text;
    node.className = "toast" + (kind ? " " + kind : "");
    node.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { node.hidden = true; }, 5200);
  }

  function setLoginStatus(text, kind) {
    const node = $("#login-status");
    if (!node) return;
    node.textContent = text || "";
    node.className = "status" + (kind ? " " + kind : "");
  }

  function updateSaveState() {
    const node = $("#save-state");
    if (!node) return;
    if (state.saving) {
      node.textContent = "Menyimpan…";
      node.className = "status warn";
    } else if (state.dirty) {
      node.textContent = "Ada perubahan belum disimpan";
      node.className = "status warn";
    } else {
      node.textContent = "Tersimpan";
      node.className = "status ok";
    }
  }

  function showLogin(msg, kind) {
    $("#boot").hidden = true;
    $("#app").hidden = true;
    $("#savebar").hidden = true;
    $("#login").hidden = false;
    $("#who").textContent = "Belum tersambung";
    $("#logout").hidden = true;
    if (msg) setLoginStatus(msg, kind);
  }

  function showApp() {
    $("#boot").hidden = true;
    $("#login").hidden = true;
    $("#app").hidden = false;
    $("#savebar").hidden = false;
    $("#who").textContent = "@" + (state.user ? state.user.login : "?") + " · " + state.repo.owner + "/" + state.repo.name;
    $("#who2").textContent = state.user ? "@" + state.user.login : "-";
    $("#logout").hidden = false;
    updateSaveState();
  }

  function friendlyError(err) {
    if (!err) return "Ada yang salah.";
    if (err.status === 401) return "Token nggak valid atau sudah expired. Bikin token baru ya.";
    if (err.status === 403) return "Token nggak punya izin tulis ke repo ini. Cek Contents: Read and write.";
    if (err.status === 404) return "Repo/file nggak ketemu. Cek nama repo, branch, dan akses token.";
    if (err.status === 409) return "Ada perubahan lain di GitHub. Coba Simpan lagi.";
    if (err.status === 422) return "Data ditolak GitHub. Cek isian yang kosong atau aneh.";
    if (err.status === 429) return "Kebanyakan permintaan ke GitHub. Tunggu sebentar, lalu coba lagi.";
    if (err.message && /fetch|network|load failed/i.test(err.message)) return "Nggak ada koneksi ke GitHub. Cek internet, lalu coba lagi.";
    return err.message || "Ada yang salah.";
  }

  // ---------- data ----------
  function normalize(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Isi site.json nggak valid.");
    if (!data.version) data.version = 1;
    const ensure = (path, fallback) => {
      const value = get(data, path);
      if (value === undefined || (Array.isArray(fallback) && !Array.isArray(value))) set(data, path, fallback);
    };
    ensure("home.cards", []);
    ensure("about.paragraphs", []);
    ensure("about.skills.items", []);
    ensure("about.languages.items", []);
    ensure("about.journey.items", []);
    ensure("servers.items", []);
    ensure("servers.contact", {});
    ensure("message", {});
    ensure("seo", {});
    return data;
  }

  async function loadSite() {
    let text = "";
    let sha = null;
    try {
      const file = await getFile("data/site.json");
      text = file.text;
      sha = file.sha;
    } catch (e) {
      if (e.status !== 404) throw e;
      const res = await fetch(new URL("../../data/site.json", location.href), { cache: "no-cache" });
      if (!res.ok) throw new Error("data/site.json nggak ketemu di repo.");
      text = await res.text();
    }
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error("data/site.json rusak (bukan JSON valid).");
    }
    normalize(data);
    state.data = data;
    state.sha = sha;
    state.saved = JSON.stringify(data, null, 2);
    state.dirty = false;
    hydrate();
    updateSaveState();
    checkDraft();
  }

  // ---------- hydrate / collect ----------
  function hydrate() {
    $$("[data-path]").forEach((node) => {
      const path = node.dataset.path;
      const value = get(state.data, path);
      if (node.dataset.lines) {
        node.value = Array.isArray(value) ? value.join("\n\n") : (typeof value === "string" ? value : "");
      } else if (node.type === "checkbox") {
        node.checked = Boolean(value);
      } else {
        node.value = value == null ? "" : String(value);
      }
    });
    $$("[data-preview]").forEach((img) => updatePreview(img.dataset.preview, get(state.data, img.dataset.preview)));
    Object.keys(LISTS).forEach(renderList);
    if (state.user) $("#who2").textContent = "@" + state.user.login;
    $("#repo-owner").value = state.repo.owner;
    $("#repo-name").value = state.repo.name;
    $("#repo-branch").value = state.repo.branch;
  }

  function updatePreview(path, value) {
    const img = document.querySelector('[data-preview="' + path + '"]');
    if (!img) return;
    const src = assetUrl(value);
    if (src) {
      img.src = src;
      img.classList.add("on");
    } else {
      img.removeAttribute("src");
      img.classList.remove("on");
    }
  }

  function markDirty() {
    if (!state.data) return;
    state.dirty = JSON.stringify(state.data, null, 2) !== state.saved;
    updateSaveState();
    saveDraft();
    if (state.autosave && state.dirty) scheduleSave();
  }

  function saveDraft() {
    if (!state.data) return;
    LS.set(draftKey(), { at: Date.now(), data: state.data });
  }

  function scheduleSave() {
    clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      if (state.autosave && state.dirty) save();
    }, 4000);
  }

  function checkDraft() {
    const bar = $("#draft-bar");
    if (!bar || !state.data) return;
    const draft = LS.get(draftKey(), null);
    if (!draft || !draft.data || draft.data.version !== state.data.version) {
      bar.hidden = true;
      return;
    }
    if (JSON.stringify(draft.data, null, 2) === state.saved) {
      LS.del(draftKey());
      bar.hidden = true;
      return;
    }
    $("#draft-time").textContent = new Date(draft.at).toLocaleString("id-ID");
    bar.hidden = false;
  }

  // ---------- save ----------
  async function save() {
    if (!state.data) return;
    if (state.saving) {
      state.queued = true;
      return;
    }
    if (!state.dirty) {
      toast("Belum ada perubahan.", "ok");
      return;
    }
    clearTimeout(state.timer);
    state.saving = true;
    updateSaveState();
    try {
      const sent = JSON.stringify(state.data, null, 2);
      const result = await putFile("data/site.json", sent + "\n", "content: update from admin panel");
      state.saved = sent;
      state.dirty = JSON.stringify(state.data, null, 2) !== state.saved;
      if (!state.dirty) {
        clearTimeout(state.timer);
        LS.del(draftKey());
      } else if (state.autosave) {
        scheduleSave();
      }
      const sha = result && result.commit && result.commit.sha ? " · commit " + result.commit.sha.slice(0, 7) : "";
      if (state.dirty) {
        toast("Tersimpan" + sha + ". Ada perubahan baru" + (state.autosave ? ", auto-save menyusul." : " yang belum disimpan."), "ok");
      } else {
        toast("Tersimpan" + sha + ". Situs update ~30–60 detik.", "ok");
      }
    } catch (e) {
      state.queued = false;
      toast(friendlyError(e), "err");
    } finally {
      state.saving = false;
      updateSaveState();
      if (state.queued) {
        state.queued = false;
        if (state.dirty) save();
      }
    }
  }

  // ---------- lists ----------
  const LISTS = {
    "home.cards": {
      editor: "#home-cards-editor",
      titleKey: "title",
      blank: () => ({ title: "", text: "", linkLabel: "", href: "" }),
      fields: [
        { key: "title", label: "Judul" },
        { key: "text", label: "Teks", type: "textarea", rows: 2 },
        { key: "linkLabel", label: "Teks link" },
        { key: "href", label: "Link", hint: "Contoh: about/index.html" },
      ],
    },
    "about.skills.items": {
      editor: "#skills-editor",
      titleKey: "name",
      blank: () => ({ name: "", note: "" }),
      fields: [
        { key: "name", label: "Nama" },
        { key: "note", label: "Keterangan" },
      ],
    },
    "about.languages.items": {
      editor: "#languages-editor",
      titleKey: "name",
      blank: () => ({ name: "", note: "" }),
      fields: [
        { key: "name", label: "Bahasa" },
        { key: "note", label: "Level" },
      ],
    },
    "about.journey.items": {
      editor: "#journey-editor",
      titleKey: "role",
      blank: () => ({ role: "", detail: "", duration: "" }),
      fields: [
        { key: "role", label: "Peran" },
        { key: "detail", label: "Detail", type: "textarea", rows: 2 },
        { key: "duration", label: "Durasi" },
      ],
    },
    "servers.items": {
      editor: "#servers-editor",
      titleKey: "name",
      blank: () => ({ name: "", description: "", invite: "", badge: "", visible: true }),
      fields: [
        { key: "name", label: "Nama server" },
        { key: "description", label: "Deskripsi", type: "textarea", rows: 2 },
        { key: "invite", label: "Link invite", hint: "https://discord.gg/..." },
        { key: "badge", label: "Badge", type: "image" },
        { key: "visible", label: "Tampilkan di situs", type: "checkbox" },
      ],
    },
  };

  function renderList(key) {
    const cfg = LISTS[key];
    const wrap = $(cfg.editor);
    if (!wrap) return;
    let items = get(state.data, key);
    if (!Array.isArray(items)) {
      set(state.data, key, []);
      items = get(state.data, key);
    }
    wrap.replaceChildren(...items.map((item, i) => makeRow(key, cfg, item, i, items.length)));
  }

  function makeRow(key, cfg, item, i, total) {
    const row = el("div", "row");
    const head = el("div", "row-head");
    const label = "#" + (i + 1) + (item && item[cfg.titleKey] ? " · " + item[cfg.titleKey] : "");
    head.append(el("b", null, label));

    const actions = el("div", "row-actions");
    const up = el("button", "btn small ghost", "↑");
    up.type = "button";
    up.dataset.rowUp = key;
    up.dataset.index = String(i);
    up.disabled = i === 0;
    const down = el("button", "btn small ghost", "↓");
    down.type = "button";
    down.dataset.rowDown = key;
    down.dataset.index = String(i);
    down.disabled = i === total - 1;
    const remove = el("button", "btn small danger", "Hapus");
    remove.type = "button";
    remove.dataset.rowDel = key;
    remove.dataset.index = String(i);
    actions.append(up, down, remove);
    head.append(actions);
    row.append(head);

    const fields = el("div", "fields");
    cfg.fields.forEach((field) => {
      const wrap = el("div", "field");
      const id = "f-" + key.replace(/[^a-z0-9]+/gi, "-") + "-" + i + "-" + field.key;

      if (field.type === "checkbox") {
        const check = el("label", "check");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.id = id;
        input.dataset.list = key;
        input.dataset.index = String(i);
        input.dataset.key = field.key;
        input.checked = !item || item[field.key] !== false;
        check.append(input, document.createTextNode(" " + field.label));
        wrap.append(check);
      } else if (field.type === "image") {
        const text = el("label", null, field.label);
        text.htmlFor = id;
        wrap.append(text);
        const imgRow = el("div", "img-row");
        const input = document.createElement("input");
        input.type = "text";
        input.id = id;
        input.spellcheck = false;
        input.dataset.list = key;
        input.dataset.index = String(i);
        input.dataset.key = field.key;
        input.value = item && item[field.key] ? String(item[field.key]) : "";
        const upload = el("button", "btn small ghost", "Upload");
        upload.type = "button";
        upload.dataset.rowUpload = field.key;
        upload.dataset.list = key;
        upload.dataset.index = String(i);
        const preview = el("img", "preview");
        preview.alt = "";
        preview.dataset.rowPreview = key + ":" + i + ":" + field.key;
        const src = assetUrl(input.value);
        if (src) {
          preview.src = src;
          preview.classList.add("on");
        }
        imgRow.append(input, upload, preview);
        wrap.append(imgRow);
        if (field.hint) wrap.append(el("p", "hint", field.hint));
      } else {
        const text = el("label", null, field.label);
        text.htmlFor = id;
        wrap.append(text);
        let input;
        if (field.type === "textarea") {
          input = document.createElement("textarea");
          input.rows = field.rows || 2;
        } else {
          input = document.createElement("input");
          input.type = "text";
          if (field.key === "href" || field.key === "invite") input.spellcheck = false;
        }
        input.id = id;
        input.dataset.list = key;
        input.dataset.index = String(i);
        input.dataset.key = field.key;
        input.value = item && item[field.key] != null ? String(item[field.key]) : "";
        wrap.append(input);
        if (field.hint) wrap.append(el("p", "hint", field.hint));
      }

      fields.append(wrap);
    });
    row.append(fields);
    return row;
  }

  function addItem(key) {
    const cfg = LISTS[key];
    const items = get(state.data, key);
    if (!Array.isArray(items)) return;
    items.push(cfg.blank());
    renderList(key);
    markDirty();
    const wrap = $(cfg.editor);
    const last = wrap && wrap.lastElementChild;
    if (last) {
      last.scrollIntoView({ block: "center", behavior: "smooth" });
      const first = last.querySelector("input,textarea");
      if (first) first.focus({ preventScroll: true });
    }
  }

  function moveItem(key, index, direction) {
    const items = get(state.data, key);
    const next = index + direction;
    if (!Array.isArray(items) || next < 0 || next >= items.length) return;
    const tmp = items[index];
    items[index] = items[next];
    items[next] = tmp;
    renderList(key);
    markDirty();
  }

  function removeItem(key, index) {
    const items = get(state.data, key);
    if (!Array.isArray(items)) return;
    if (!confirm("Hapus item ini? Perubahan baru tersimpan setelah kamu tekan Simpan.")) return;
    items.splice(index, 1);
    renderList(key);
    markDirty();
  }

  // ---------- images ----------
  function slug(name) {
    return String(name || "image")
      .toLowerCase()
      .replace(/\.[a-z0-9]+$/, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "image";
  }

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Gambar nggak bisa dibaca.")); };
      img.src = url;
    });
  }

  function loadBitmap(file) {
    if ("createImageBitmap" in window) {
      return createImageBitmap(file).catch(() => loadImage(file));
    }
    return loadImage(file);
  }

  async function shrinkImage(file, opts = {}) {
    const square = Boolean(opts.square);
    const ratio = Number(opts.ratio) || 0;
    const max = Number(opts.max) || 512;
    const quality = Number(opts.quality) || 0.86;
    const bmp = await loadBitmap(file);
    const w = bmp.width;
    const h = bmp.height;
    let sx = 0;
    let sy = 0;
    let sw = w;
    let sh = h;
    if (square) {
      const side = Math.min(w, h);
      sx = (w - side) / 2;
      sy = (h - side) / 2;
      sw = side;
      sh = side;
    } else if (ratio > 0) {
      if (w / h > ratio) {
        sw = h * ratio;
        sx = (w - sw) / 2;
      } else {
        sh = w / ratio;
        sy = (h - sh) / 2;
      }
    }
    const scale = Math.min(1, max / Math.max(sw, sh));
    const cw = Math.max(1, Math.round(sw * scale));
    const ch = Math.max(1, Math.round(sh * scale));
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas nggak didukung browser ini.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, cw, ch);
    let blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality));
    if (!blob) blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) throw new Error("Gambar nggak bisa diproses.");
    return blob;
  }

  function pickImage(opts, callback) {
    state.pick = callback;
    state.pickOpts = opts || {};
    const input = $("#file-input");
    if (input) input.click();
  }

  async function handleFile(file) {
    if (!file || !state.pick) return;
    const callback = state.pick;
    const opts = state.pickOpts || {};
    state.pick = null;
    state.pickOpts = null;

    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      toast("Pakai PNG, JPG, atau WebP ya.", "err");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast("Gambar terlalu besar (maks 8 MB).", "err");
      return;
    }

    toast("Memproses gambar…");
    try {
      const blob = await shrinkImage(file, opts);
      const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
      const path = "assets/uploads/" + slug(file.name) + "-" + Date.now().toString(36) + "." + ext;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await putFile(path, bytesToBase64(bytes), "assets: upload " + path, true);
      callback(path);
      toast("Gambar terupload. Jangan lupa Simpan.", "ok");
    } catch (e) {
      toast("Upload gagal: " + (e.message || "coba lagi"), "err");
    }
  }

  // ---------- messages ----------
  async function checkHook() {
    const node = $("#hook-status");
    if (!node) return;
    node.textContent = "Mengecek…";
    node.className = "status";
    try {
      const res = await fetch("/api/message", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "HTTP " + res.status);
      if (data.configured) {
        node.textContent = "✓ Webhook aktif. Pesan bakal masuk ke Discord.";
        node.className = "status ok";
      } else {
        node.textContent = "⚠ Fungsi jalan, tapi DISCORD_WEBHOOK_URL belum di-set di hosting.";
        node.className = "status err";
      }
    } catch {
      node.textContent = "⚠ /api/message belum aktif. Deploy ke Netlify/Vercel dulu, lalu cek env var.";
      node.className = "status err";
    }
  }

  async function testHook() {
    const button = $("#test-hook");
    if (!button) return;
    button.disabled = true;
    try {
      const res = await fetch("/api/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Panel test",
          message: "Tes dari panel admin. Kalau kamu baca ini, form pesan jalan. 🎉",
          page: "/serverupload/udiot/",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "HTTP " + res.status);
      toast("Pesan tes terkirim ke Discord.", "ok");
    } catch (e) {
      toast("Tes gagal: " + (e.message || "coba lagi"), "err");
    } finally {
      button.disabled = false;
    }
  }

  // ---------- connect ----------
  async function connect(token, remember) {
    state.token = token;
    try {
      const user = await gh("/user");
      await gh("/repos/" + state.repo.owner + "/" + state.repo.name);
      state.user = user;
      await loadSite();
      storeToken(token, remember);
      showApp();
    } catch (e) {
      state.token = null;
      throw e;
    }
  }

  function logout() {
    if (!confirm("Keluar dari panel dan hapus token dari perangkat ini?")) return;
    clearToken();
    location.reload();
  }

  // ---------- bindings ----------
  function bindGlobal() {
    document.addEventListener("input", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;

      if (target.matches("[data-list]")) {
        const items = get(state.data, target.dataset.list);
        const item = Array.isArray(items) ? items[Number(target.dataset.index)] : null;
        if (!item) return;
        item[target.dataset.key] = target.type === "checkbox" ? target.checked : target.value;
        const cfg = LISTS[target.dataset.list];
        const row = target.closest(".row");
        if (cfg && row) {
          const head = row.querySelector(".row-head b");
          if (head) {
            const index = Number(target.dataset.index);
            head.textContent = "#" + (index + 1) + (item[cfg.titleKey] ? " · " + item[cfg.titleKey] : "");
          }
          const field = cfg.fields.find((f) => f.key === target.dataset.key);
          if (field && field.type === "image") {
            const img = row.querySelector('[data-row-preview="' + target.dataset.list + ":" + target.dataset.index + ":" + target.dataset.key + '"]');
            if (img) {
              const src = assetUrl(target.value);
              if (src) {
                img.src = src;
                img.classList.add("on");
              } else {
                img.removeAttribute("src");
                img.classList.remove("on");
              }
            }
          }
        }
        markDirty();
        return;
      }

      if (target.matches("[data-path]")) {
        const path = target.dataset.path;
        let value;
        if (target.dataset.lines) {
          value = target.value.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
        } else if (target.type === "checkbox") {
          value = target.checked;
        } else {
          value = target.value;
        }
        set(state.data, path, value);
        updatePreview(path, value);
        markDirty();
      }
    });

    document.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;

      const add = target.closest("[data-add]");
      if (add) { addItem(add.dataset.add); return; }

      const up = target.closest("[data-row-up]");
      if (up) { moveItem(up.dataset.rowUp, Number(up.dataset.index), -1); return; }

      const down = target.closest("[data-row-down]");
      if (down) { moveItem(down.dataset.rowDown, Number(down.dataset.index), 1); return; }

      const remove = target.closest("[data-row-del]");
      if (remove) { removeItem(remove.dataset.rowDel, Number(remove.dataset.index)); return; }

      const rowUpload = target.closest("[data-row-upload]");
      if (rowUpload) {
        const key = rowUpload.dataset.list;
        const index = Number(rowUpload.dataset.index);
        const field = rowUpload.dataset.rowUpload;
        pickImage({ square: true, max: 256 }, (path) => {
          const item = get(state.data, key);
          const row = Array.isArray(item) ? item[index] : null;
          if (!row) return;
          row[field] = path;
          const input = document.querySelector('[data-list="' + key + '"][data-index="' + index + '"][data-key="' + field + '"]');
          if (input) input.value = path;
          const img = document.querySelector('[data-row-preview="' + key + ":" + index + ":" + field + '"]');
          if (img) {
            const src = assetUrl(path);
            if (src) {
              img.src = src;
              img.classList.add("on");
            }
          }
          markDirty();
        });
        return;
      }

      const upload = target.closest("[data-upload]");
      if (upload) {
        const path = upload.dataset.upload;
        pickImage({
          square: upload.dataset.square === "true",
          ratio: Number(upload.dataset.ratio) || 0,
          max: Number(upload.dataset.max) || 512,
        }, (name) => {
          set(state.data, path, name);
          const input = document.querySelector('[data-path="' + path + '"]');
          if (input) input.value = name;
          updatePreview(path, name);
          markDirty();
        });
      }
    });

    $$(".tab").forEach((tab) => {
      tab.addEventListener("click", () => showTab(tab.dataset.tab));
    });

    $("#save").addEventListener("click", () => save());
    $("#autosave").addEventListener("change", (event) => {
      state.autosave = event.target.checked;
      LS.set("aishu:autosave", state.autosave);
      if (state.autosave && state.dirty) scheduleSave();
    });
    $("#logout").addEventListener("click", logout);
    $("#logout2").addEventListener("click", logout);
    $("#reset-repo").addEventListener("click", () => {
      if (!confirm("Reset setelan repo ke default (AishuT3nkai/aishu-portof/main)?")) return;
      LS.del("aishu:repo");
      location.reload();
    });
    $("#check-hook").addEventListener("click", checkHook);
    $("#test-hook").addEventListener("click", testHook);
    $("#save-repo").addEventListener("click", saveRepo);
    $("#reload").addEventListener("click", reloadSite);
    $("#download").addEventListener("click", downloadBackup);
    $("#import-file").addEventListener("change", (event) => {
      const file = event.target.files && event.target.files[0];
      event.target.value = "";
      importBackup(file);
    });
    $("#file-input").addEventListener("change", (event) => {
      const file = event.target.files && event.target.files[0];
      event.target.value = "";
      handleFile(file);
    });
    $("#draft-restore").addEventListener("click", restoreDraft);
    $("#draft-discard").addEventListener("click", discardDraft);

    document.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        save();
      }
    });

    $("#login-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const token = $("#token").value.trim();
      const remember = $("#remember").checked;
      if (!token) return;
      const button = event.target.querySelector('button[type="submit"]');
      button.disabled = true;
      button.textContent = "Menyambungkan…";
      setLoginStatus("");
      try {
        await connect(token, remember);
        $("#token").value = "";
        setLoginStatus("");
      } catch (e) {
        setLoginStatus(friendlyError(e), "err");
      } finally {
        button.disabled = false;
        button.textContent = "Sambungkan";
      }
    });
  }

  function showTab(name) {
    $$(".tab").forEach((tab) => tab.setAttribute("aria-selected", String(tab.dataset.tab === name)));
    $$(".panel").forEach((panel) => { panel.hidden = panel.id !== "tab-" + name; });
    if (name === "messages") checkHook();
  }

  function saveRepo() {
    const owner = $("#repo-owner").value.trim();
    const name = $("#repo-name").value.trim();
    const branch = $("#repo-branch").value.trim() || "main";
    if (!owner || !name) {
      toast("Owner dan repo wajib diisi.", "err");
      return;
    }
    state.repo = { owner, name, branch };
    LS.set("aishu:repo", state.repo);
    toast("Setelan disimpan. Memuat ulang…", "ok");
    setTimeout(() => location.reload(), 500);
  }

  async function reloadSite() {
    if (state.dirty && !confirm("Muat ulang dari GitHub? Perubahan yang belum disimpan akan hilang.")) return;
    try {
      await loadSite();
      toast("Dimuat ulang dari GitHub.", "ok");
    } catch (e) {
      toast(friendlyError(e), "err");
    }
  }

  function downloadBackup() {
    if (!state.data) return;
    const blob = new Blob([JSON.stringify(state.data, null, 2) + "\n"], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "site.json";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  async function importBackup(file) {
    if (!file) return;
    if (!confirm("Ganti isi panel dengan file ini? Perubahan yang belum disimpan akan hilang.")) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      normalize(data);
      state.data = data;
      hydrate();
      markDirty();
      toast("File diimpor. Tekan Simpan buat publish.", "ok");
    } catch (e) {
      toast("File nggak valid: " + (e.message || "coba lagi"), "err");
    }
  }

  function restoreDraft() {
    const draft = LS.get(draftKey(), null);
    if (!draft || !draft.data) return;
    state.data = draft.data;
    hydrate();
    markDirty();
    $("#draft-bar").hidden = true;
    toast("Draft dipulihkan.", "ok");
  }

  function discardDraft() {
    LS.del(draftKey());
    $("#draft-bar").hidden = true;
    toast("Draft dibuang.", "ok");
  }

  // ---------- boot ----------
  function init() {
    bindGlobal();
    $("#autosave").checked = state.autosave;
    const token = readToken();
    if (!token) {
      showLogin();
      return;
    }
    const remembered = (() => {
      try { return Boolean(localStorage.getItem("aishu:token")); } catch { return false; }
    })();
    connect(token, remembered).catch((err) => {
      if (err && err.status === 401) clearToken();
      showLogin(friendlyError(err));
    });
  }

  init();
})();
