"use strict";
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const tok = () => { try { return localStorage.getItem("ag_token"); } catch { return null; } };
const setTok = (t) => { try { t ? localStorage.setItem("ag_token", t) : localStorage.removeItem("ag_token"); } catch {} };

const pad = (n) => String(n).padStart(2, "0");
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const D = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const long = (s) => D(s).toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleString("en", { month: "long" }));

const S = { me: null, layer: null, entries: [], owner: null, ownerName: "", count: 0, y: "", m: "", edit: null, from: "close" };

async function api(action, body = {}) {
  const r = await fetch("/api/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(tok() ? { Authorization: "Bearer " + tok() } : {}) },
    body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && tok()) { logout(); }
    throw new Error(d.error || "Something went wrong. Try again.");
  }
  return d;
}
function toast(m) {
  const t = $("#toast"); t.textContent = m; t.classList.add("on");
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 2600);
}

/* ---------- auth ---------- */
function authScreen() {
  const reg = location.hash === "#register";
  $("#hub").hidden = true; $("#auth").hidden = false;
  if (location.hash === "#reset") {
    $("#auth").innerHTML = `<section class="card"><p class="brand">Afterglow</p><h1>Reset password</h1><p class="lead">Enter your username, the reset key from the site owner and a new password. Your diary stays exactly as it is.</p>
      <form data-form="reset">
        <label>Username<input name="username" autocomplete="username" required autocapitalize="none" spellcheck="false"></label>
        <label>Reset key<input name="key" type="password" autocomplete="off" required></label>
        <label>New password<input name="password" type="password" autocomplete="new-password" required minlength="6"></label>
        <p class="err" id="err" role="alert"></p>
        <button class="btn" type="submit">Reset password</button>
      </form><p class="alt"><a href="#login">Back to sign in</a></p></section>`;
    return;
  }
  $("#auth").innerHTML = reg
    ? `<section class="card"><p class="brand">Afterglow</p><h1>Create your diary</h1><p class="lead">One account, unlimited pages.</p>
      <form data-form="register" autocomplete="on">
        <label>Full name<input name="name" autocomplete="name" required maxlength="60"></label>
        <label>Username<input name="username" autocomplete="username" required minlength="3" maxlength="20" pattern="[A-Za-z0-9_]+" autocapitalize="none" spellcheck="false"></label>
        <label>Password<input name="password" type="password" autocomplete="new-password" required minlength="6"></label>
        <p class="err" id="err" role="alert"></p>
        <button class="btn" type="submit">Create account</button>
      </form><p class="alt">Already have an account? <a href="#login">Sign in</a></p></section>`
    : `<section class="card"><p class="brand">Afterglow</p><h1>Welcome back</h1><p class="lead">Pick up where you left off.</p>
      <form data-form="login">
        <label>Username<input name="username" autocomplete="username" required autocapitalize="none" spellcheck="false"></label>
        <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
        <p class="err" id="err" role="alert"></p>
        <button class="btn" type="submit">Sign in</button>
      </form><p class="alt"><a href="#reset">Forgot password?</a></p><p class="alt">New here? <a href="#register">Create an account</a></p></section>`;
}
function logout() {
  setTok(null); S.me = null; S.layer = null; paint();
  document.body.classList.remove("deep"); location.hash = "#login"; authScreen();
}

/* ---------- hub ---------- */
const ico = {
  pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/>',
  book: '<path d="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3z"/><path d="M5 17a3 3 0 013-3h11"/>',
  link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
  me: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
};
function paintHub() {
  const me = S.me; if (!me) return;
  const d = new Date(), h = d.getHours();
  const g = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  const tile = (act, cls, ic, title, meta, badge = 0) =>
    `<button class="tile ${cls}" data-act="${act}"><svg viewBox="0 0 24 24" aria-hidden="true">${ico[ic]}</svg>${badge ? `<em class="dot" style="font-style:normal" aria-label="${badge} waiting">${badge}</em>` : ""}<b>${title}</b><span>${meta}</span></button>`;
  $("#auth").hidden = true; $("#hub").hidden = false;
  $("#hub").innerHTML = `<div class="wrap"><header class="hello"><p class="today">${d.toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
    <h1>${g}, ${esc(me.name.split(" ")[0])}.</h1></header>
    <div class="tiles">
      ${tile("write", "t-lem", "pen", "Write today", "Start a fresh page")}
      ${tile("pages", "t-lav", "book", "My pages", `${S.count} ${S.count === 1 ? "page" : "pages"} saved`)}
      ${tile("linked", "t-lem", "link", "Linked", `${me.links.length} linked`, me.incoming.length)}
      ${tile("account", "t-lav", "me", "Account", "@" + esc(me.username))}
    </div></div>`;
}

/* ---------- layers ---------- */
const wrap = (title, sub, body, to = "close") =>
  `<section class="layer" role="dialog" aria-label="${esc(title)}"><div class="bar"><button class="back" data-act="to" data-to="${to}" aria-label="Back">←</button><div><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ""}</div></div><div class="body">${body}</div></section>`;

const views = {
  write() {
    const e = S.edit, own = S.owner === S.me.username;
    if (!own)
      return wrap(`${esc(S.ownerName)}’s page`, "Read only", `<article class="paper"><p class="dl">${long(e.date)}</p>${e.title ? `<h3>${esc(e.title)}</h3>` : ""}<div class="txt">${esc(e.body)}</div></article><div id="react" class="rwrap">${reactHTML()}</div>`, "pages");
    return wrap(e.id ? "Edit page" : "New page", "", `<form class="paper" data-form="save">
      <p class="dl" id="dl">${long(e.date)}</p>
      <label>Date<input type="date" name="date" value="${e.date}" required></label>
      <input class="title" name="title" placeholder="Title (optional)" maxlength="120" value="${esc(e.title)}" aria-label="Title">
      <textarea name="body" placeholder="Dear diary…" required aria-label="Diary entry">${esc(e.body)}</textarea>
      <div class="actions"><span class="state" id="st">${e.id ? "Saved" : "Not saved yet"}</span>
        ${e.id ? '<button type="button" class="ghost danger" data-act="del">Delete page</button>' : ""}
        <button class="btn" type="submit">Save page</button></div></form><div id="react" class="rwrap">${reactHTML()}</div>`, S.from);
  },
  pages() {
    const own = S.owner === S.me.username;
    const years = [...new Set(S.entries.map((e) => e.date.slice(0, 4)))].sort().reverse();
    const list = S.entries
      .filter((e) => (!S.y || e.date.startsWith(S.y)) && (!S.m || e.date.slice(5, 7) === S.m))
      .sort((a, b) => b.date.localeCompare(a.date) || b.updated - a.updated);
    const cards = list.map((e) => { const d = D(e.date); return `<button class="page" data-act="open" data-id="${esc(e.id)}"><span class="d"><b>${d.getDate()}</b><small>${d.toLocaleString("en", { month: "short" })} ${d.getFullYear()}</small></span><span><h3>${esc(e.title || "Untitled page")}</h3><p>${esc(e.body)}</p></span></button>`; }).join("");
    const empty = S.entries.length
      ? `<div class="empty"><p>No pages in that month.</p></div>`
      : `<div class="empty"><p>${own ? "Your diary is empty." : esc(S.ownerName) + " hasn’t written anything yet."}</p>${own ? '<button class="btn" data-act="write">Write your first page</button>' : ""}</div>`;
    return wrap(own ? "My pages" : `${esc(S.ownerName)}’s diary`, own ? "" : "Read only", `
      <div class="filters">
        <label>Year<select data-filter="y"><option value="">All years</option>${years.map((y) => `<option ${y === S.y ? "selected" : ""}>${y}</option>`).join("")}</select></label>
        <label>Month<select data-filter="m"><option value="">All months</option>${MONTHS.map((m, i) => `<option value="${pad(i + 1)}" ${pad(i + 1) === S.m ? "selected" : ""}>${m}</option>`).join("")}</select></label>
        ${own ? '<button class="btn" data-act="write">New page</button>' : ""}
      </div>${list.length ? `<div class="grid">${cards}</div>` : empty}`, own ? "close" : "linked");
  },
  linked() {
    const me = S.me, person = (p, btns) => `<div class="person"><span class="av">${esc(p.name[0].toUpperCase())}</span><span class="who"><b>${esc(p.name)}</b><small>@${esc(p.username)}</small></span>${btns}</div>`;
    const btn = (a, u, t, c = "") => `<button class="ghost sm ${c}" data-act="${a}" data-u="${esc(u)}">${t}</button>`;
    return wrap("Linked", "Share your diary, read-only", `<div class="stack">
      <p class="hint">Link with a friend or partner. Once they accept, you can each read the other’s pages, but only the author can edit.</p>
      <form data-form="link"><h3>Send a link request</h3><div class="inline"><input name="username" placeholder="Their username" required autocapitalize="none" spellcheck="false" aria-label="Their username"><button class="btn" type="submit">Send request</button></div><p class="err" id="err" role="alert"></p></form>
      ${me.incoming.length ? `<div><h3>Waiting for you</h3>${me.incoming.map((p) => person(p, btn("accept", p.username, "Accept") + btn("remove", p.username, "Decline"))).join("")}</div>` : ""}
      <div><h3>Linked with you</h3>${me.links.length ? me.links.map((p) => person(p, btn("read", p.username, "Read diary") + btn("remove", p.username, "Unlink", "danger"))).join("") : '<p class="hint">No one yet.</p>'}</div>
      ${me.outgoing.length ? `<div><h3>Requests you sent</h3>${me.outgoing.map((p) => person(p, btn("remove", p.username, "Cancel"))).join("")}</div>` : ""}
    </div>`);
  },
  account() {
    return wrap("Account", "", `<div class="stack"><div class="person"><span class="av">${esc(S.me.name[0].toUpperCase())}</span><span class="who"><b>${esc(S.me.name)}</b><small>@${esc(S.me.username)}</small></span></div>
      <p class="hint">Share your username with someone so they can send you a link request.</p>
      <button class="btn" data-act="logout">Sign out</button></div>`);
  },
};
function paint(enter) {
  const L = $("#layer");
  if (!S.layer) { L.innerHTML = ""; return; }
  L.innerHTML = views[S.layer]();
  if (enter) L.firstElementChild.classList.add("enter");
}
function show(name) { S.layer = name; document.body.classList.add("deep"); paint(true); const b = $(".body"); if (b) b.scrollTop = 0; }
function closeLayer() {
  document.body.classList.remove("deep");
  const el = $("#layer").firstElementChild; if (el) el.classList.add("leave");
  setTimeout(() => { S.layer = null; paint(); paintHub(); }, 220);
}
async function loadEntries(owner) {
  const d = await api("entries.list", { owner });
  S.entries = d.entries; S.owner = owner;
  if (owner === S.me.username) S.count = d.entries.length;
}
async function ownPages() { await loadEntries(S.me.username); S.ownerName = S.me.name; S.y = S.m = ""; show("pages"); }

/* ---------- likes & comments ---------- */
function resetReact() { S.react = { entryId: null, likes: [], comments: [], open: false, draft: "" }; }
resetReact();
const heartSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>';
const bubbleSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16a1 1 0 011 1v11a1 1 0 01-1 1H9l-5 4v-4a1 1 0 01-1-1V5a1 1 0 011-1z"/></svg>';
function reactHTML() {
  const e = S.edit, R = S.react;
  if (!e || !e.id || R.entryId !== e.id) return "";
  const me = S.me.username, liked = R.likes.includes(me), own = S.owner === me;
  const list = R.comments.map((c) => `<div class="cm"><div class="cmh"><b>${c.username === me ? "You" : esc(c.name)}</b><small>${new Date(c.created).toLocaleString("en", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</small>${c.username === me || own ? `<button class="cdel" data-act="delc" data-id="${esc(c.id)}" aria-label="Delete comment">✕</button>` : ""}</div><p>${esc(c.body)}</p></div>`).join("");
  return `<div class="reacts">
    <button class="rbtn heart ${liked ? "on" : ""}" data-act="like" aria-pressed="${liked}" aria-label="Like this page">${heartSvg}<span>${R.likes.length}</span></button>
    <button class="rbtn cmt ${R.open ? "on" : ""}" data-act="cmt" aria-expanded="${R.open}" aria-label="Comments">${bubbleSvg}<span>${R.comments.length}</span></button></div>
    ${R.open ? `<div class="cms">${list || '<p class="hint" style="text-align:center">No comments yet.</p>'}
    <form class="cform" data-form="comment"><input name="cbody" placeholder="Write a comment…" maxlength="1000" required autocomplete="off" value="${esc(R.draft)}" aria-label="Comment"><button class="btn sm" type="submit">Send</button></form></div>` : ""}`;
}
function renderReact(pop) {
  const box = $("#react"); if (!box) return;
  box.innerHTML = reactHTML();
  if (pop) { const b = $("#react ." + pop); if (b) { b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop"); } }
}
const setReact = (id, d) => { S.react = { entryId: id, likes: d.likes, comments: d.comments, open: S.react.entryId === id ? S.react.open : false, draft: S.react.draft || "" }; };
async function loadReact() {
  const id = S.edit && S.edit.id; if (!id) return;
  const d = await api("react.get", { owner: S.owner, id });
  if (!S.edit || S.edit.id !== id) return;
  setReact(id, d); renderReact();
}

/* ---------- actions ---------- */
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message); } };
const acts = {
  write() { resetReact(); S.owner = S.me.username; S.from = S.layer === "pages" ? "pages" : "close"; S.edit = { date: today(), title: "", body: "" }; show("write"); },
  pages: guard(ownPages),
  linked() { show("linked"); },
  account() { show("account"); },
  to(b) { b.dataset.to === "close" ? closeLayer() : (S.from = "close", show(b.dataset.to)); },
  open(b) { S.edit = { ...S.entries.find((e) => e.id === b.dataset.id) }; S.from = "pages"; resetReact(); show("write"); loadReact().catch(() => {}); },
  del: guard(async () => {
    if (!confirm("Delete this page? This can’t be undone.")) return;
    await api("entry.delete", { id: S.edit.id }); await loadEntries(S.me.username); toast("Page deleted"); show("pages");
  }),
  read: guard(async (b) => {
    const u = b.dataset.u; await loadEntries(u);
    S.ownerName = S.me.links.find((p) => p.username === u)?.name || u; S.y = S.m = ""; show("pages");
  }),
  accept: guard(async (b) => { S.me = (await api("link.accept", { username: b.dataset.u })).me; toast("Linked"); paint(); paintHub(); }),
  remove: guard(async (b) => {
    if (S.me.links.some((p) => p.username === b.dataset.u) && !confirm("Unlink? You will no longer see each other’s pages.")) return;
    S.me = (await api("link.remove", { username: b.dataset.u })).me; paint(); paintHub();
  }),
  like: guard(async () => {
    const R = S.react, me = S.me.username, was = R.likes.includes(me), id = S.edit.id;
    R.likes = was ? R.likes.filter((x) => x !== me) : [...R.likes, me];
    renderReact("heart");
    try { const d = await api("react.like", { owner: S.owner, id }); R.likes = d.likes; renderReact(); }
    catch (e) { R.likes = was ? [...R.likes, me] : R.likes.filter((x) => x !== me); renderReact(); throw e; }
  }),
  cmt() { S.react.open = !S.react.open; renderReact("cmt"); if (S.react.open) $('#react [name="cbody"]')?.focus(); },
  delc: guard(async (b) => {
    const id = S.edit.id; setReact(id, await api("react.uncomment", { owner: S.owner, id, cid: b.dataset.id })); renderReact();
  }),
  logout,
};
const forms = {
  async reset(f) {
    const btn = $(".btn", f); btn.disabled = true; $("#err").textContent = "";
    try {
      await api("reset", Object.fromEntries(new FormData(f)));
      location.hash = "#login"; authScreen(); toast("Password reset. Sign in with your new password.");
    } catch (e) { $("#err").textContent = e.message; btn.disabled = false; }
  },
  async comment(f) {
    const body = new FormData(f).get("cbody").trim(); if (!body) return;
    const btn = $(".btn", f), id = S.edit.id; btn.disabled = true;
    try {
      S.react.draft = ""; setReact(id, await api("react.comment", { owner: S.owner, id, body })); renderReact("cmt");
      $("#react .cform input")?.focus();
    } catch (e) { toast(e.message); btn.disabled = false; }
  },
  async register(f) { await enter(f, "register"); },
  async login(f) { await enter(f, "login"); },
  async save(f) {
    const fd = new FormData(f), st = $("#st"), btn = $(".btn", f);
    btn.disabled = true;
    try {
      const r = await api("entry.save", { id: S.edit.id, date: fd.get("date"), title: fd.get("title").trim(), body: fd.get("body") });
      S.edit = r.entry; await loadEntries(S.me.username);
      st.className = "state"; st.textContent = "Saved at " + new Date().toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" });
      if (!$(".ghost.danger", f)) { resetReact(); paint(); loadReact().catch(() => {}); }
      toast("Page saved");
    } catch (e) { st.className = "state bad"; st.textContent = e.message; }
    btn.disabled = false;
  },
  async link(f) {
    try {
      const u = new FormData(f).get("username");
      S.me = (await api("link.request", { username: u })).me; paint(); paintHub(); toast("Request sent");
    } catch (e) { $("#err").textContent = e.message; }
  },
};
async function enter(f, kind) {
  const btn = $(".btn", f); btn.disabled = true; $("#err").textContent = "";
  try {
    const d = await api(kind, Object.fromEntries(new FormData(f)));
    setTok(d.token); S.me = d.me; await start();
  } catch (e) { $("#err").textContent = e.message; btn.disabled = false; }
}
async function start() {
  await loadEntries(S.me.username); location.hash = ""; paintHub();
}

document.addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (b && acts[b.dataset.act]) acts[b.dataset.act](b); });
document.addEventListener("submit", (e) => { const f = e.target.closest("form[data-form]"); if (f) { e.preventDefault(); forms[f.dataset.form](f); } });
document.addEventListener("change", (e) => { const k = e.target.dataset.filter; if (k) { S[k] = e.target.value; paint(); } });
document.addEventListener("input", (e) => {
  if (e.target.name === "cbody") { S.react.draft = e.target.value; return; }
  const f = e.target.closest('form[data-form="save"]'); if (!f) return;
  const st = $("#st"); st.className = "state"; st.textContent = "Unsaved changes";
  if (e.target.name === "date" && e.target.value) $("#dl").textContent = long(e.target.value);
});
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && $('form[data-form="save"]')) { e.preventDefault(); $('form[data-form="save"]').requestSubmit(); }
  if (e.key === "Escape" && S.layer && !e.target.closest("textarea,input")) closeLayer();
});
addEventListener("hashchange", () => { if (!S.me) authScreen(); });

(async function init() {
  if (tok()) {
    try { S.me = (await api("me")).me; await start(); return; } catch { setTok(null); }
  }
  authScreen();
})();
