"use strict";
/* ninefix99-C server deep-sweep regression: GET /api/guilds/:id
   had a 120/min/IP read bound (87C) but no row cap at all.
   listGuildMembers returned every member row, so a guild with N
   members (memberLimit 0 = no limit is the default; joins are
   one registered account each) made every public detail read
   rebuild + return N joined rows. Probe (1500 members + owner):
   1501 rows, 168,801B per unauthenticated response. guild.html
   already slices members to 200 (ninefix61-B), so rows past 200
   were pure CPU/egress and never visible. Same class:
   invite_directory's guild list was likewise uncapped (probe:
   600 online guildmates = 600 rows, 113,747B; the friend list
   was already capped by the 200-id want slice and
   chat_directory at 100). Fix: db caps members at 200 by
   default on both backends, owner first then oldest, order
   unchanged; opts.userId scopes to one member so transfer to a
   member past the cap still works, opts.limit only shrinks
   (leave/deleteUser read 2 rows); directoryFor caps guild at
   200. */
const test = require("node:test");
const assert = require("node:assert");
const { createServer } = require("../src/index");
const { getDb, resetDb } = require("../src/db");
const { signToken } = require("../src/auth");
const { RoomManager } = require("../src/rooms");

const SECRET = "sweep99-secret";

/* Seed one guild: owner + 260 members; member ids in join order. */
function seed(db) {
  const owner = db.createUser({
    email: "sweep99owner@example.com", name: "會長",
    provider: "email" });
  const g = db.createGuild(owner.id, "巨型公會", {});
  const ids = [];
  for (let i = 0; i < 260; i++) {
    const u = db.createUser({
      email: "sweep99m" + i + "@example.com",
      name: "成員" + i + "號", provider: "email" });
    db.addGuildMember(g.id, u.id, "member");
    ids.push(u.id);
  }
  return { owner, g, ids };
}

function checkCap(db, label) {
  const { owner, g, ids } = seed(db);
  const rows = db.listGuildMembers(g.id);
  assert.strictEqual(rows.length, 200,
    label + ": default cap matches the guild.html 200 slice");
  /* owner first, then oldest joiners, order unchanged */
  assert.strictEqual(rows[0].userId, owner.id);
  assert.strictEqual(rows[0].role, "owner");
  assert.strictEqual(rows[1].userId, ids[0]);
  assert.strictEqual(rows[199].userId, ids[198]);
  /* explicit limit is clamped to the same ceiling */
  assert.strictEqual(db.listGuildMembers(g.id,
    { limit: 100000 }).length, 200);
  assert.strictEqual(db.listGuildMembers(g.id,
    { limit: 2 }).length, 2);
  /* scoped lookup finds a member past the cap, only that member */
  const past = db.listGuildMembers(g.id, { userId: ids[259] });
  assert.strictEqual(past.length, 1);
  assert.strictEqual(past[0].userId, ids[259]);
  assert.strictEqual(past[0].name, "成員259號");
  /* non-member / other guild never leak in */
  const outsider = db.createUser({
    email: "sweep99out@example.com", name: "局外人",
    provider: "email" });
  assert.deepStrictEqual(
    db.listGuildMembers(g.id, { userId: outsider.id }), []);
  assert.deepStrictEqual(db.listGuildMembers("g_nope"), []);
  return { owner, g, ids };
}

test("99C sqlite: guild members capped at 200, scoped lookup",
  async () => {
    resetDb();
    const db = getDb({ backend: "memory" });
    try { checkCap(db, "sqlite"); } finally { resetDb(); }
  });

test("99C json backend: same cap + scoped lookup", async () => {
  resetDb();
  const db = getDb({ dataDir: ":memory:", backend: "json" });
  try { checkCap(db, "json"); } finally { resetDb(); }
});

test("99C HTTP: detail capped, transfer past cap, small unchanged",
  async () => {
    resetDb();
    const db = getDb({ backend: "memory" });
    const { owner, g, ids } = seed(db);
    /* a normal small guild is unaffected */
    const smallOwner = db.createUser({
      email: "sweep99small@example.com", name: "小會長",
      provider: "email" });
    const small = db.createGuild(smallOwner.id, "小公會", {});
    const pal = db.createUser({
      email: "sweep99pal@example.com", name: "老友",
      provider: "email" });
    db.addGuildMember(small.id, pal.id, "member");
    let memberRows = 0;
    const orig = db.listGuildMembers.bind(db);
    db.listGuildMembers = (...a) => {
      const rows = orig(...a);
      memberRows += rows.length;
      return rows;
    };
    const app = createServer({ db, config: { staticDir: null,
      port: 0, host: "127.0.0.1", jwtSecret: SECRET } });
    const addr = await app.listen(0, "127.0.0.1");
    const base = "http://127.0.0.1:" + addr.port;
    const req = async (method, p, token, body) => {
      const r = await fetch(base + p, { method, headers:
        Object.assign({ "content-type": "application/json" },
          token ? { authorization: "Bearer " + token } : {}),
        body: body ? JSON.stringify(body) : undefined });
      return { status: r.status,
        body: await r.json().catch(() => null) };
    };
    const tokenFor = (u) => signToken(
      { sub: u.id, provider: u.provider }, SECRET);
    try {
      memberRows = 0;
      const detail = await req("GET", "/api/guilds/" + g.id);
      assert.strictEqual(detail.status, 200);
      assert.strictEqual(detail.body.members.length, 200,
        "public detail payload capped at the frontend slice");
      assert.strictEqual(detail.body.members[0].id, owner.id,
        "owner first, shape unchanged");
      assert.strictEqual(detail.body.members[1].id, ids[0]);
      assert.strictEqual(detail.body.guild.memberCount, 261,
        "memberCount still reports the true total");
      assert.strictEqual(memberRows, 200,
        "db rebuilds 200 rows, not all 261");
      /* owner leave with members still refused (2-row read) */
      const leave = await req("POST",
        "/api/guilds/" + g.id + "/leave", tokenFor(owner), {});
      assert.strictEqual(leave.status, 409);
      assert.strictEqual(leave.body.error,
        "owner_must_transfer_or_dissolve");
      /* transfer to a member past the 200 cap still works */
      const transfer = await req("POST",
        "/api/guilds/" + g.id + "/transfer", tokenFor(owner),
        { targetId: ids[259] });
      assert.strictEqual(transfer.status, 200,
        "member #260 stays transferable: " +
        JSON.stringify(transfer.body));
      assert.strictEqual(db.getGuildById(g.id).ownerId, ids[259]);
      /* transfer to a non-member still 404s */
      const newOwner = db.getUserById(ids[259]);
      const bad = await req("POST",
        "/api/guilds/" + g.id + "/transfer", tokenFor(newOwner),
        { targetId: pal.id });
      assert.strictEqual(bad.status, 404);
      assert.strictEqual(bad.body.error, "member_not_found");
      /* small guild detail unchanged */
      const smallDetail = await req("GET",
        "/api/guilds/" + small.id);
      assert.strictEqual(smallDetail.status, 200);
      assert.strictEqual(smallDetail.body.members.length, 2);
      assert.strictEqual(smallDetail.body.members[1].name, "老友");
      /* unknown guild shape unchanged */
      const missing = await req("GET", "/api/guilds/g_nope");
      assert.strictEqual(missing.status, 404);
      assert.strictEqual(missing.body.error, "guild_not_found");
    } finally {
      await app.close();
      resetDb();
    }
  });

test("99C directory: guild list capped at 200, friends intact",
  async () => {
    const rooms = new RoomManager({ db: null });
    const mkConn = () => ({ sent: [], send(m) { this.sent.push(m); } });
    const me = mkConn();
    rooms.presence.set(me, { playerId: "p_me0001", userId: "u_me",
      name: "我", avatar: null, effect: null, guildId: "g_big",
      guildName: "巨型公會" });
    for (let i = 0; i < 260; i++) {
      rooms.presence.set(mkConn(), { playerId: "p_m" + i,
        userId: "u_m" + i, name: "成員" + i + "號", avatar: null,
        effect: null, guildId: "g_big", guildName: "巨型公會" });
    }
    /* a friend outside the guild still lists normally */
    rooms.presence.set(mkConn(), { playerId: "p_pal001",
      userId: "u_pal", name: "老友", avatar: null, effect: null,
      guildId: null, guildName: null });
    const dir = rooms.directoryFor(me, ["u_pal", "u_m259"], "g_big");
    assert.strictEqual(dir.guild.length, 200,
      "online guildmates capped at 200");
    assert.strictEqual(dir.guild[0].userId, "u_m0");
    assert.ok(dir.friends.some((f) => f.userId === "u_pal"),
      "non-guild friend unaffected");
    assert.ok(dir.friends.some((f) => f.userId === "u_m259"),
      "friend past the guild cap still in the friend list");
  });
