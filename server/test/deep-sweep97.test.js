"use strict";
/* ninefix97-C server deep-sweep regression: the applicant-side
   pending-applications read (GET /api/guilds myApplications, and
   GET /api/guilds/:id myApplication) had no row cap at all.
   listGuildApplications (owner side) got LIMIT 500 in 66C and a
   120/min/user bound in 96C, but listGuildApplicationsForUser
   returned every pending row: one account applying to N approval
   guilds (30/min social write pool, so N grows over time) made
   every guild-list read rebuild + return N joined rows with
   100-char messages, and every guild-detail read rebuild all N
   rows just to .find() the one for that guild. The guild-search
   frontend already slices myApplications to 100 rows, so rows
   past the owner-side 500 cap were pure CPU/egress. Fix: the db
   method caps at 500 by default (both backends, slice before
   the per-row view build on JSON) and accepts {guildId, limit}
   so the detail read fetches exactly its one row — an applicant
   with >500 pending still sees their application on the guild
   page itself. */
const test = require("node:test");
const assert = require("node:assert");
const { createServer } = require("../src/index");
const { getDb, resetDb } = require("../src/db");
const { signToken } = require("../src/auth");

const SECRET = "sweep97-secret";
const MSG = "想加入公會一齊玩狼人殺呀唔該晒".repeat(7).slice(0, 100);

/* Seed one applicant with `n` pending applications to n approval
   guilds on a fresh store; returns ids in application order. */
function seed(db, n) {
  const applicant = db.createUser({
    email: "sweep97applicant@example.com", name: "申請狂人",
    provider: "email" });
  const guildIds = [];
  for (let i = 0; i < n; i++) {
    const owner = db.createUser({
      email: "sweep97owner" + i + "@example.com",
      name: "會長" + i + "號", provider: "email" });
    const g = db.createGuild(owner.id, "Sweep97Guild" + i,
      { joinApproval: true });
    guildIds.push(g.id);
    db.createGuildApplication(g.id, applicant.id, MSG);
  }
  return { applicant, guildIds };
}

test("97C sqlite: myApplications capped at 500, detail finds row past cap",
  async () => {
    resetDb();
    const db = getDb({ backend: "memory" });
    try {
      const { applicant, guildIds } = seed(db, 520);
      const rows = db.listGuildApplicationsForUser(
        applicant.id, "pending");
      assert.strictEqual(rows.length, 500,
        "default cap matches owner-side LIMIT 500");
      assert.strictEqual(rows[0].guildId, guildIds[0],
        "oldest first, order unchanged");
      assert.strictEqual(rows[499].guildId, guildIds[499]);
      /* explicit limit is clamped to the same ceiling */
      assert.strictEqual(db.listGuildApplicationsForUser(
        applicant.id, "pending", { limit: 100000 }).length, 500);
      assert.strictEqual(db.listGuildApplicationsForUser(
        applicant.id, "pending", { limit: 3 }).length, 3);
      /* guild-scoped fetch returns the one row even past the cap */
      const scoped = db.listGuildApplicationsForUser(
        applicant.id, "pending",
        { guildId: guildIds[519], limit: 1 });
      assert.strictEqual(scoped.length, 1);
      assert.strictEqual(scoped[0].guildId, guildIds[519]);
      assert.strictEqual(scoped[0].message, MSG);
      /* someone else's applications never leak into the scope */
      const other = db.createUser({
        email: "sweep97other@example.com", name: "其他人",
        provider: "email" });
      assert.deepStrictEqual(db.listGuildApplicationsForUser(
        other.id, "pending", { guildId: guildIds[519] }), []);
    } finally { resetDb(); }
  });

test("97C json backend: same cap + guild scope", async () => {
  resetDb();
  /* in-RAM jsonStore (same code path; persist is a no-op without
     a file, so seeding 520 guilds does not fsync 1500 times) */
  const db = getDb({ dataDir: ":memory:", backend: "json" });
  try {
    const { applicant, guildIds } = seed(db, 520);
    assert.strictEqual(db.listGuildApplicationsForUser(
      applicant.id, "pending").length, 500);
    const scoped = db.listGuildApplicationsForUser(
      applicant.id, "pending", { guildId: guildIds[519], limit: 1 });
    assert.strictEqual(scoped.length, 1);
    assert.strictEqual(scoped[0].guildId, guildIds[519]);
  } finally { resetDb(); }
});

test("97C HTTP: guild list caps myApplications, detail still shows own",
  async () => {
    resetDb();
    const db = getDb({ backend: "memory" });
    const { applicant, guildIds } = seed(db, 520);
    const small = db.createUser({
      email: "sweep97small@example.com", name: "普通玩家",
      provider: "email" });
    db.createGuildApplication(guildIds[0], small.id, "想加入");
    let forUserRows = 0;
    const orig = db.listGuildApplicationsForUser.bind(db);
    db.listGuildApplicationsForUser = (...a) => {
      const rows = orig(...a);
      forUserRows += rows.length;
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
      const token = tokenFor(applicant);
      const list = await req("/api/guilds", token);
      assert.strictEqual(list.status, 200);
      assert.strictEqual(list.body.myApplications.length, 500,
        "list payload capped");
      assert.strictEqual(list.body.myApplications[0].guildId,
        guildIds[0]);
      assert.strictEqual(list.body.myApplications[0].message, MSG);
      assert.strictEqual(list.body.myApplications[0].user.id,
        applicant.id, "shape unchanged");
      /* detail for the guild past the cap: exactly one row
         rebuilt, and myApplication still found */
      forUserRows = 0;
      const detail = await req("/api/guilds/" + guildIds[519], token);
      assert.strictEqual(detail.status, 200);
      assert.ok(detail.body.myApplication,
        "own application past cap still visible on guild page");
      assert.strictEqual(detail.body.myApplication.guildId,
        guildIds[519]);
      assert.strictEqual(forUserRows, 1,
        "detail rebuilds one row, not all pending");
      /* legit small user unaffected */
      const smallList = await req("/api/guilds", tokenFor(small));
      assert.strictEqual(smallList.body.myApplications.length, 1);
      const smallDetail = await req(
        "/api/guilds/" + guildIds[0], tokenFor(small));
      assert.ok(smallDetail.body.myApplication);
      /* no-auth / guest shape unchanged */
      const noAuth = await req("/api/guilds");
      assert.strictEqual(noAuth.status, 200);
      assert.deepStrictEqual(noAuth.body.myApplications, []);
      const guest = db.createUser({ email: null, name: "訪客",
        provider: "guest" });
      const guestList = await req("/api/guilds", tokenFor(guest));
      assert.deepStrictEqual(guestList.body.myApplications, []);
      const guestDetail = await req(
        "/api/guilds/" + guildIds[0], tokenFor(guest));
      assert.strictEqual(guestDetail.body.myApplication, null);
    } finally {
      await app.close();
      resetDb();
    }
  });
