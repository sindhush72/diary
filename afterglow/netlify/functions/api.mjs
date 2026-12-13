import { getStore } from "@netlify/blobs";
import { scrypt, randomBytes, timingSafeEqual, createHmac, randomUUID } from "node:crypto";
import { promisify } from "node:util";

const sc = promisify(scrypt);
const db = () => getStore({ name: "afterglow", consistency: "strong" });
const get = (k) => db().get(k, { type: "json" });
const put = (k, v) => db().setJSON(k, v);
const J = (o, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const fail = (m, s = 400) => { const e = new Error(m); e.status = s; throw e; };
const norm = (u) => String(u || "").trim().toLowerCase();
const rm = (a, x) => a.filter((y) => y !== x);
const hash = async (pw, salt) => (await sc(pw, salt, 64)).toString("hex");

async function secret() {
  let s = await get("secret");
  if (!s) { s = { v: randomBytes(32).toString("hex") }; await put("secret", s); }
  return s.v;
}
async function sign(u) {
  const p = `${u}.${Date.now() + 30 * 864e5}`;
  return `${p}.${createHmac("sha256", await secret()).update(p).digest("hex")}`;
}
async function auth(req) {
  const t = (req.headers.get("authorization") || "").replace("Bearer ", "");
  const [u, exp, sig] = t.split(".");
  if (!u || !exp || !sig) fail("Please sign in again.", 401);
  const want = createHmac("sha256", await secret()).update(`${u}.${exp}`).digest("hex");
  const a = Buffer.from(sig), b = Buffer.from(want);
  if (a.length !== b.length || !timingSafeEqual(a, b) || Date.now() > +exp) fail("Please sign in again.", 401);
  const user = await get("user/" + u);
  if (!user) fail("Please sign in again.", 401);
  return user;
}
async function view(user) {
  const names = (l) => Promise.all(l.map(async (u) => ({ username: u, name: (await get("user/" + u))?.name || u })));
  return { name: user.name, username: user.username, links: await names(user.links), incoming: await names(user.incoming), outgoing: await names(user.outgoing) };
}
async function join(me, o) {
  for (const [a, b] of [[me, o.username], [o, me.username]]) {
    a.links = [...new Set([...a.links, b])];
    a.incoming = rm(a.incoming, b);
    a.outgoing = rm(a.outgoing, b);
  }
  await put("user/" + me.username, me);
  await put("user/" + o.username, o);
}

// Likes & comments live in their own blob per entry, so existing accounts and pages are never touched.
async function reactAccess(b, me) {
  const owner = norm(b.owner) || me.username;
  if (owner !== me.username && !me.links.includes(owner)) fail("You are not linked with this person.", 403);
  const list = (await get("entries/" + owner)) || [];
  if (!list.some((x) => x.id === b.id)) fail("Page not found.", 404);
  const key = "react/" + b.id;
  return { owner, key, r: (await get(key)) || { likes: [], comments: [] } };
}
async function reactView(a) {
  const names = {};
  for (const u of new Set(a.r.comments.map((c) => c.username))) names[u] = (await get("user/" + u))?.name || u;
  return { likes: a.r.likes, comments: a.r.comments.map((c) => ({ id: c.id, username: c.username, name: names[c.username], body: c.body, created: c.at })) };
}

const open = {
  // Password reset: replaces ONLY the salt + hash. Name, username, pages, links, likes and comments are untouched.
  async reset(b) {
    const username = norm(b.username), pw = String(b.password || ""), key = String(b.key || "");
    const want = process.env.RESET_KEY;
    if (!want) fail("Password reset isn't set up yet. The site owner needs to add a RESET_KEY in Netlify.");
    if (pw.length < 6 || pw.length > 100) fail("New password must be at least 6 characters.");
    const lim = (await get("resetlimit")) || { n: 0, t: 0 };
    if (Date.now() - lim.t > 15 * 60e3) lim.n = 0;
    if (lim.n >= 5) fail("Too many attempts. Try again in 15 minutes.", 429);
    const mac = (x) => createHmac("sha256", "reset").update(x).digest();
    const user = await get("user/" + username);
    if (!user || !timingSafeEqual(mac(key), mac(want))) {
      lim.n++; lim.t = Date.now(); await put("resetlimit", lim);
      fail("Wrong username or reset key.");
    }
    user.salt = randomBytes(16).toString("hex");
    user.hash = await hash(pw, user.salt);
    await put("user/" + username, user);
    await put("resetlimit", { n: 0, t: 0 });
    return { ok: true };
  },
  async register(b) {
    const name = String(b.name || "").trim(), username = norm(b.username), pw = String(b.password || "");
    if (name.length < 2 || name.length > 60) fail("Enter your full name.");
    if (!/^[a-z0-9_]{3,20}$/.test(username)) fail("Username must be 3–20 letters, numbers or underscores.");
    if (pw.length < 6 || pw.length > 100) fail("Password must be at least 6 characters.");
    if (await get("user/" + username)) fail("That username is taken. Try another.", 409);
    const salt = randomBytes(16).toString("hex");
    const user = { name, username, salt, hash: await hash(pw, salt), links: [], incoming: [], outgoing: [], created: Date.now() };
    await put("user/" + username, user);
    await put("entries/" + username, []);
    return { token: await sign(username), me: await view(user) };
  },
  async login(b) {
    const username = norm(b.username), user = await get("user/" + username);
    const bad = () => fail("Wrong username or password.", 401);
    if (!user) bad();
    const a = Buffer.from(await hash(String(b.password || ""), user.salt)), c = Buffer.from(user.hash);
    if (a.length !== c.length || !timingSafeEqual(a, c)) bad();
    return { token: await sign(username), me: await view(user) };
  },
};

const secured = {
  async me(_, me) { return { me: await view(me) }; },

  async "entries.list"(b, me) {
    const owner = norm(b.owner) || me.username;
    if (owner !== me.username && !me.links.includes(owner)) fail("You are not linked with this person.", 403);
    return { entries: (await get("entries/" + owner)) || [] };
  },
  async "entry.save"(b, me) {
    const date = String(b.date || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date))) fail("Pick a valid date.");
    const body = String(b.body || ""), title = String(b.title || "").slice(0, 120);
    if (!body.trim()) fail("Write something before saving.");
    if (body.length > 60000) fail("This page is too long.");
    const list = (await get("entries/" + me.username)) || [];
    let e = b.id && list.find((x) => x.id === b.id);
    if (e) Object.assign(e, { date, title, body, updated: Date.now() });
    else { e = { id: randomUUID(), date, title, body, updated: Date.now() }; list.push(e); }
    await put("entries/" + me.username, list);
    return { entry: e };
  },
  async "entry.delete"(b, me) {
    const list = (await get("entries/" + me.username)) || [];
    await put("entries/" + me.username, list.filter((x) => x.id !== b.id));
    try { await db().delete("react/" + b.id); } catch {}
    return { ok: true };
  },

  async "react.get"(b, me) { return reactView(await reactAccess(b, me)); },
  async "react.like"(b, me) {
    const a = await reactAccess(b, me);
    a.r.likes = a.r.likes.includes(me.username) ? rm(a.r.likes, me.username) : [...a.r.likes, me.username];
    await put(a.key, a.r);
    return reactView(a);
  },
  async "react.comment"(b, me) {
    const a = await reactAccess(b, me), body = String(b.body || "").trim();
    if (!body) fail("Write a comment first.");
    if (body.length > 1000) fail("That comment is too long.");
    a.r.comments.push({ id: randomUUID(), username: me.username, body, at: Date.now() });
    await put(a.key, a.r);
    return reactView(a);
  },
  async "react.uncomment"(b, me) {
    const a = await reactAccess(b, me), c = a.r.comments.find((x) => x.id === b.cid);
    if (!c) fail("Comment not found.", 404);
    if (c.username !== me.username && a.owner !== me.username) fail("You can't delete that comment.", 403);
    a.r.comments = a.r.comments.filter((x) => x.id !== b.cid);
    await put(a.key, a.r);
    return reactView(a);
  },

  async "link.request"(b, me) {
    const t = norm(b.username);
    if (!t) fail("Enter a username.");
    if (t === me.username) fail("That is your own username.");
    const o = await get("user/" + t);
    if (!o) fail("No one has that username.", 404);
    if (me.links.includes(t)) fail("You are already linked.");
    if (me.outgoing.includes(t)) fail("Request already sent.");
    if (me.incoming.includes(t)) { await join(me, o); return { me: await view(me) }; }
    me.outgoing.push(t); o.incoming.push(me.username);
    await put("user/" + me.username, me); await put("user/" + t, o);
    return { me: await view(me) };
  },
  async "link.accept"(b, me) {
    const t = norm(b.username), o = await get("user/" + t);
    if (!o || !me.incoming.includes(t)) fail("That request no longer exists.", 404);
    await join(me, o);
    return { me: await view(me) };
  },
  async "link.remove"(b, me) {
    const t = norm(b.username), o = await get("user/" + t);
    me.links = rm(me.links, t); me.incoming = rm(me.incoming, t); me.outgoing = rm(me.outgoing, t);
    await put("user/" + me.username, me);
    if (o) {
      o.links = rm(o.links, me.username); o.incoming = rm(o.incoming, me.username); o.outgoing = rm(o.outgoing, me.username);
      await put("user/" + t, o);
    }
    return { me: await view(me) };
  },
};

export default async (req) => {
  if (req.method !== "POST") return J({ error: "Method not allowed" }, 405);
  const action = new URL(req.url).pathname.replace(/^\/api\//, "");
  let b = {};
  try { b = await req.json(); } catch {}
  try {
    if (open[action]) return J(await open[action](b));
    if (secured[action]) return J(await secured[action](b, await auth(req)));
    return J({ error: "Not found" }, 404);
  } catch (e) {
    return J({ error: e.status ? e.message : "Something went wrong. Try again." }, e.status || 500);
  }
};

export const config = { path: "/api/*" };
