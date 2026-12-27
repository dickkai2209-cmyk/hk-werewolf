"use strict";
/* ninefix98-C server deep-sweep regression: GET /api/friends had
   a 120/min/user read bound (94C) but no row cap at all.
   listFriendships returned every friendship row, so one account
   with N accepted friends / pending requests (social writes are
   30/min/user, so N grows over time; incoming rows are minted by
   other accounts) made every friends read rebuild + return N
   joined rows. Probe (1500 accepted + 300 incoming + 300
   outgoing): 2100 rows, 387,326B per response. friends.html
   already slices friends/incoming/outgoing to 200 rows each, so
   rows past 200 per category were pure CPU/egress and never
   visible. Fix: the db method caps each category (accepted /
   pending incoming / pending outgoing — the exact split
   social.js makes) at 200 by default on both backends, oldest
   first, overall order unchanged; the JSON backend selects the
   capped rows before the per-row view build. */
const test = require("node:test");
const assert = require("node:assert");
const { createServer } = require("../src/index");
const { getDb, resetDb } = require("../src/db");
const { signToken } = require("../src/auth");

const SECRET = "sweep98-secret";

/* Seed one main account with 260 accepted + 230 incoming pending
   + 220 outgoing pending; returns the other-party ids per
   category in creation order. */
function seed(db) {
  const main = db.createUser({
    email: "sweep98main@example.com", name: "好友狂人",
    provider: "email" });
  const ids = { accepted: [], incoming: [], outgoing: [] };
  const mk = (tag, i) => db.createUser({
    email: "sweep98" + tag + i + "@example.com",
    name: tag + i + "號", provider: "email" });
  for (let i = 0; i < 260; i++) {
    const u = mk("friend", i);
    const f = db.createFriendship(main.id, u.id);
    db.setFriendshipStatus(f.id, "accepted");
    ids.accepted.push(u.id);
  }
  for (let i = 0; i < 230; i++) {
    const u = mk("incoming", i);
    db.createFriendship(u.id, main.id);
    ids.incoming.push(u.id);
  }
  for (let i = 0; i < 220; i++) {
    const u = mk("outgoing", i);
    db.createFriendship(main.id, u.id);
    ids.outgoing.push(u.id);
  }
  return { main, ids };
}

function counts(rows) {
  const c = { accepted: 0, incoming: 0, outgoing: 0 };
  for (const r of rows) {
    if (r.status === "accepted") c.accepted++;
    else if (r.direction === "incoming") c.incoming++;
    else c.outgoing++;
  }
  return c;
}

test("98C sqlite: friendships capped at 200 per category", async () => {
  resetDb();
  const db = getDb({ backend: "memory" });
  try {
    const { main, ids } = seed(db);
    const rows = db.listFriendships(main.id);
    assert.deepStrictEqual(counts(rows),
      { accepted: 200, incoming: 200, outgoing: 200 },
      "default cap matches the friends.html 200-per-category slice");
    assert.strictEqual(rows.length, 600);
    /* oldest first per category, order unchanged */
    const accepted = rows.filter((r) => r.status === "accepted");
    assert.strictEqual(accepted[0].other.id, ids.accepted[0]);
    assert.strictEqual(accepted[199].other.id, ids.accepted[199]);
    const incoming = rows.filter((r) =>
      r.status !== "accepted" && r.direction === "incoming");
    assert.strictEqual(incoming[0].other.id, ids.incoming[0]);
    assert.strictEqual(incoming[199].other.id, ids.incoming[199]);
    const outgoing = rows.filter((r) =>
      r.status !== "accepted" && r.direction === "outgoing");
    assert.strictEqual(outgoing[0].other.id, ids.outgoing[0]);
    assert.strictEqual(outgoing[199].other.id, ids.outgoing[199]);
    /* explicit limit is clamped to the same ceiling */
    assert.strictEqual(db.listFriendships(main.id,
      { limitPerCategory: 100000 }).length, 600);
    assert.deepStrictEqual(counts(db.listFriendships(main.id,
      { limitPerCategory: 3 })),
      { accepted: 3, incoming: 3, outgoing: 3 });
    /* someone else's rows never leak in */
    const other = db.createUser({
      email: "sweep98other@example.com", name: "其他人",
      provider: "email" });
    assert.deepStrictEqual(db.listFriendships(other.id), []);
  } finally { resetDb(); }
});

test("98C json backend: same per-category cap", async () => {
  resetDb();
  /* in-RAM jsonStore (same code path; persist is a no-op without
     a file, so seeding does not fsync per row) */
  const db = getDb({ dataDir: ":memory:", backend: "json" });
  try {
    const { main, ids } = seed(db);
    const rows = db.listFriendships(main.id);
    assert.deepStrictEqual(counts(rows),
      { accepted: 200, incoming: 200, outgoing: 200 });
    const accepted = rows.filter((r) => r.status === "accepted");
    assert.strictEqual(accepted[0].other.id, ids.accepted[0]);
    assert.strictEqual(accepted[199].other.id, ids.accepted[199]);
    assert.deepStrictEqual(counts(db.listFriendships(main.id,
      { limitPerCategory: 100000 })),
      { accepted: 200, incoming: 200, outgoing: 200 });
  } finally { resetDb(); }
});

test("98C HTTP: friends payload capped, small/no-auth unchanged",
  async () => {
    resetDb();
    const db = getDb({ backend: "memory" });
    const { main, ids } = seed(db);
    const small = db.createUser({
      email: "sweep98small@example.com", name: "普通玩家",
      provider: "email" });
    const pal = db.createUser({
      email: "sweep98pal@example.com", name: "老友",
      provider: "email" });
    const f = db.createFriendship(small.id, pal.id);
    db.setFriendshipStatus(f.id, "accepted");
    let listRows = 0;
    const orig = db.listFriendships.bind(db);
    db.listFriendships = (...a) => {
      const rows = orig(...a);
      listRows += rows.length;
      return rows;
    };
    const app = createServer({ db, config: { staticDir: null,
      port: 0, host: "127.0.0.1", jwtSecret: SECRET } });
    const addr = await app.listen(0, "127.0.0.1");
    const base = "http://127.0.0.1:" + addr.port;
    const req = async (p, token) => {
      const r = await fetch(base + p, { headers: token
        ? { authorization: "Bearer " + token } : {} });
      return { status: r.status,
        body: await r.json().catch(() => null) };
    };
    const tokenFor = (u) => signToken(
      { sub: u.id, provider: u.provider }, SECRET);
    try {
      listRows = 0;
      const list = await req("/api/friends", tokenFor(main));
      assert.strictEqual(list.status, 200);
      assert.strictEqual(list.body.friends.length, 200,
        "accepted payload capped at the frontend slice");
      assert.strictEqual(list.body.incoming.length, 200);
      assert.strictEqual(list.body.outgoing.length, 200);
      assert.strictEqual(list.body.friends[0].id, ids.accepted[0],
        "oldest first, shape unchanged");
      assert.strictEqual(list.body.incoming[0].from.id,
        ids.incoming[0]);
      assert.strictEqual(list.body.outgoing[0].to.id,
        ids.outgoing[0]);
      assert.strictEqual(listRows, 600,
        "db rebuilds 600 rows, not all 710");
      /* legit small user unaffected */
      const smallList = await req("/api/friends", tokenFor(small));
      assert.strictEqual(smallList.status, 200);
      assert.strictEqual(smallList.body.friends.length, 1);
      assert.strictEqual(smallList.body.friends[0].name, "老友");
      assert.strictEqual(smallList.body.incoming.length, 0);
      /* no-auth / guest shape unchanged */
      const noAuth = await req("/api/friends");
      assert.strictEqual(noAuth.status, 401);
      const guest = db.createUser({ email: null, name: "訪客",
        provider: "guest" });
      const guestList = await req("/api/friends", tokenFor(guest));
      assert.strictEqual(guestList.status, 403);
      assert.strictEqual(guestList.body.error, "guest_not_allowed");
    } finally {
      await app.close();
      resetDb();
    }
  });
