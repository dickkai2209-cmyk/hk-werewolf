"use strict";
/* ninefix101-C server deep-sweep regression: public
   GET /api/guilds rescanned every guild on every request —
   SQLite ran a correlated member-count subquery per guild plus
   a full sort to return <=100 rows, JSON called getGuildById
   per guild, each filtering all guildMembers
   (O(guilds x members)). 87C bounded it to 120/min/IP; the
   per-request cost still grew without bound with total guilds
   and IP rotation multiplies it. Probe (4000 guilds, 8000
   members): 50 public reads = 899ms CPU before, 361ms after
   (HTTP+client in one process; db.listGuilds x60: 492ms ->
   3ms), egress identical. Fix: memoise the sorted guild rows
   in db.js for 10s (the ranking-inputs TTL); rotating q only
   filters the memo, and every mutation that can change a row
   (guild create/update/delete/transfer, member join/leave,
   owner rename, account delete) drops it, so freshness is the
   pre-fix semantics. Rows handed out are copies without the
   internal _nameKey, so callers cannot poison the memo. */
const test = require("node:test");
const assert = require("node:assert");
const { createServer } = require("../src/index");
const { getDb, resetDb } = require("../src/db");

const MARKER = "Sweep101Guild";

/* A memo hit never re-lowercases guild names (the filter runs
   on the stored _nameKey); counting marker toLowerCase calls
   proves repeats did not rebuild/rescan, without timing. */
function countMarkerLowers(fn) {
  const orig = String.prototype.toLowerCase;
  let n = 0;
  String.prototype.toLowerCase = function () {
    if (String(this).includes(MARKER)) n++;
    return orig.call(this);
  };
  try { return { out: fn(), lowers: n }; }
  finally { String.prototype.toLowerCase = orig; }
}

/* 130 guilds (past the 100-row list cap); guild 0 gets 5 extra
   members, guild 1 gets 2, so memberCount order is checkable. */
function seed(db) {
  const guilds = [];
  for (let i = 0; i < 130; i++) {
    const o = db.createUser({ email: "sweep101o" + i + "@example.com",
      name: "會長" + i, provider: "email" });
    const g = db.createGuild(o.id, MARKER + i,
      { description: "簡介" + i, announcement: "公告" + i });
    guilds.push({ guild: g, owner: o });
  }
  const extras = [];
  for (let i = 0; i < 7; i++) {
    extras.push(db.createUser({
      email: "sweep101x" + i + "@example.com",
      name: "額外會員" + i, provider: "email" }));
  }
  for (let i = 0; i < 5; i++) {
    db.addGuildMember(guilds[0].guild.id, extras[i].id, "member");
  }
  for (let i = 5; i < 7; i++) {
    db.addGuildMember(guilds[1].guild.id, extras[i].id, "member");
  }
  return { guilds, extras };
}

function checkMemo(db, label) {
  const { guilds, extras } = seed(db);

  /* Warm, then repeats (same q, rotating q, exact id) must not
     rebuild: zero guild-name lowercases, identical rows. */
  const warm = db.listGuilds("", 100);
  assert.strictEqual(warm.length, 100, label + ": limit clamped to 100");
  assert.strictEqual(warm[0].id, guilds[0].guild.id,
    label + ": most members first");
  assert.strictEqual(warm[0].memberCount, 6);
  assert.strictEqual(warm[1].id, guilds[1].guild.id);
  assert.strictEqual(warm[1].memberCount, 3);
  const again = countMarkerLowers(() => {
    for (let i = 0; i < 5; i++) {
      assert.deepStrictEqual(db.listGuilds("", 100), warm);
      db.listGuilds("sweep101guild" + (i * 17), 50);
      db.listGuilds(guilds[3].guild.id, 50);
    }
  });
  assert.strictEqual(again.lowers, 0,
    label + ": repeat list reads must not rebuild the memo");

  /* Shape/limit/search semantics unchanged. */
  assert.strictEqual(db.listGuilds("").length, 50,
    label + ": default limit 50");
  assert.strictEqual(db.listGuilds("", 100000).length, 100,
    label + ": oversized limit clamped");
  assert.strictEqual(db.listGuilds("", 1).length, 1);
  for (const r of warm) {
    assert.ok(!("_nameKey" in r), label + ": no internal key in rows");
    assert.strictEqual(typeof r.ownerName, "string");
    assert.strictEqual(typeof r.announcement, "string",
      label + ": db row shape kept (API layer strips announcement)");
  }
  for (let i = 1; i < warm.length; i++) {
    assert.ok(warm[i - 1].memberCount >= warm[i].memberCount,
      label + ": sorted by memberCount desc");
  }
  const byName = db.listGuilds("sweep101guild12", 100);
  assert.ok(byName.some((g) => g.id === guilds[12].guild.id),
    label + ": case-folded substring search");
  assert.ok(byName.every((g) =>
    g.name.toLowerCase().includes("sweep101guild12")),
    label + ": search only returns matches");
  const byId = db.listGuilds(guilds[42].guild.id, 50);
  assert.strictEqual(byId.length, 1, label + ": exact id search");
  assert.strictEqual(byId[0].name, MARKER + "42");
  assert.deepStrictEqual(db.listGuilds("不存在的公會xyz", 50), [],
    label + ": no match = empty");

  /* Caller mutation cannot poison the memo. */
  warm[0].memberCount = 999999;
  warm[0].name = "污染";
  const top2 = db.listGuilds("", 100);
  assert.strictEqual(top2[0].memberCount, 6,
    label + ": memo immune to caller mutation");
  assert.strictEqual(top2[0].name, MARKER + "0");

  /* Freshness: every mutation visible in the very next read. */
  const nu = db.createUser({ email: "sweep101new@example.com",
    name: "新會長101", provider: "email" });
  const ng = db.createGuild(nu.id, "新鮮公會101", {});
  let found = db.listGuilds("新鮮公會101", 50);
  assert.strictEqual(found.length, 1, label + ": create visible at once");
  assert.strictEqual(found[0].memberCount, 1);
  const nm = db.createUser({ email: "sweep101newm@example.com",
    name: "新會員101", provider: "email" });
  db.addGuildMember(ng.id, nm.id, "member");
  assert.strictEqual(db.listGuilds("新鮮公會101", 50)[0].memberCount, 2,
    label + ": join visible at once");
  db.updateUser(nu.id, { name: "改名會長101" });
  assert.strictEqual(db.listGuilds("新鮮公會101", 50)[0].ownerName,
    "改名會長101", label + ": owner rename visible at once");
  db.updateGuild(ng.id, { description: "新描述101" });
  assert.strictEqual(db.listGuilds("新鮮公會101", 50)[0].description,
    "新描述101", label + ": updateGuild visible at once");
  db.transferGuild(ng.id, nu.id, nm.id);
  found = db.listGuilds("新鮮公會101", 50);
  assert.strictEqual(found[0].ownerId, nm.id,
    label + ": transfer visible at once");
  assert.strictEqual(found[0].ownerName, "新會員101");
  db.removeGuildMember(ng.id, nu.id);
  assert.strictEqual(db.listGuilds("新鮮公會101", 50)[0].memberCount, 1,
    label + ": leave visible at once");
  db.deleteGuild(ng.id);
  assert.deepStrictEqual(db.listGuilds("新鮮公會101", 50), [],
    label + ": delete visible at once");

  /* Account delete: owner of guild 1 deleted -> ownership passes
     to the earliest remaining member, count drops, list agrees
     with getGuildById. */
  db.deleteUser(guilds[1].owner.id);
  const after = db.listGuilds(MARKER + "1", 100)
    .find((g) => g.id === guilds[1].guild.id);
  const direct = db.getGuildById(guilds[1].guild.id);
  assert.ok(after, label + ": guild survives owner delete");
  assert.strictEqual(after.memberCount, 2);
  assert.strictEqual(after.ownerId, direct.ownerId);
  assert.strictEqual(after.ownerName, direct.ownerName);
  assert.strictEqual(extras.length, 7);
}

test("101C sqlite: guild list memoised, freshness kept", () => {
  resetDb();
  checkMemo(getDb({ backend: "memory" }), "sqlite");
});

test("101C json: guild list memoised, freshness kept", () => {
  resetDb();
  checkMemo(getDb({ backend: "json", dataDir: ":memory:" }), "json");
});

test("101C HTTP: public guild list/search shape unchanged", async () => {
  resetDb();
  const db = getDb({ backend: "memory" });
  const { guilds } = seed(db);
  const app = createServer({ db, config: { staticDir: null, port: 0,
    host: "127.0.0.1", jwtSecret: "sweep101-secret" } });
  const addr = await app.listen(0, "127.0.0.1");
  const base = "http://127.0.0.1:" + addr.port;
  const get = async (p) => {
    const r = await fetch(base + p, { headers: { connection: "close" } });
    return { status: r.status, body: await r.json() };
  };
  try {
    const pub = await get("/api/guilds?limit=50");
    assert.strictEqual(pub.status, 200);
    assert.strictEqual(pub.body.guilds.length, 50);
    assert.strictEqual(pub.body.mine, null);
    assert.strictEqual(pub.body.me, null);
    assert.deepStrictEqual(pub.body.myApplications, []);
    assert.strictEqual(pub.body.guilds[0].id, guilds[0].guild.id);
    assert.strictEqual(pub.body.guilds[0].memberCount, 6);
    assert.ok(!("announcement" in pub.body.guilds[0]),
      "announcement stays member-only on the public list");
    assert.ok(!("_nameKey" in pub.body.guilds[0]));
    const again = await get("/api/guilds?limit=50");
    assert.deepStrictEqual(again.body.guilds, pub.body.guilds,
      "repeat public list identical");
    const search = await get("/api/guilds?q=" +
      encodeURIComponent("sweep101guild7") + "&limit=100");
    assert.strictEqual(search.status, 200);
    assert.ok(search.body.guilds.some(
      (g) => g.id === guilds[7].guild.id), "search finds guild 7");
    const none = await get("/api/guilds?q=" +
      encodeURIComponent("不存在xyz"));
    assert.deepStrictEqual(none.body.guilds, []);
  } finally {
    await app.close();
  }
});
