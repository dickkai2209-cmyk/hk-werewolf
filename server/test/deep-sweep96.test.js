"use strict";
/* ninefix96-C server deep-sweep regression: the owner-only
   applications read (GET /api/guilds/:id/applications) had no
   bound — the 30/min social write limiter never applied to it,
   87C covered only the public guild reads and 94C only the
   friends reads. It looks small with a handful of pending
   applications, but the db cap is LIMIT 500 and each application
   carries a 100-char message, so at the cap one read rebuilds
   and returns 500 joined rows. Probe (real server + real db,
   guild seeded with 500 pending applications): 300 owner reads
   = 300 ok, 276,918B per reply, 83.1MB egress, ~50s sequential
   loopback, zero limited. The guild page refreshes applications
   every 30s (2/min) plus after owner actions, so 120/min/user
   in its own pool — separate from the friends-read/write pools,
   keyed by user, counted after auth before any DB work — is
   generous. */
const test = require("node:test");
const assert = require("node:assert");
const { createServer } = require("../src/index");
const { signToken } = require("../src/auth");

const SECRET = "sweep96-secret";

async function makeApp() {
  const counts = { listGuildApplications: 0, getGuildById: 0,
    listFriendships: 0 };
  const users = {
    u1: { id: "u1", email: "u1@example.com", name: "會長一",
      provider: "email", createdAt: "2026-01-01" },
    u2: { id: "u2", email: "u2@example.com", name: "會長二",
      provider: "email", createdAt: "2026-01-01" },
    g1: { id: "g1", email: null, name: "訪客", provider: "guest",
      createdAt: "2026-01-01" },
  };
  const guilds = {
    guild1: { id: "guild1", name: "公會一", ownerId: "u1",
      ownerName: "會長一", memberCount: 1,
      createdAt: "2026-01-01", description: "",
      announcement: "", joinApproval: true,
      announcementPinned: false, memberLimit: 0 },
    guild2: { id: "guild2", name: "公會二", ownerId: "u2",
      ownerName: "會長二", memberCount: 1,
      createdAt: "2026-01-01", description: "",
      announcement: "", joinApproval: true,
      announcementPinned: false, memberLimit: 0 },
  };
  const application = { id: "ga_sweep96", guildId: "guild1",
    guildName: "公會一", userId: "u2", userName: "會長二",
    status: "pending", message: "想加入",
    createdAt: "2026-01-01T00:00:00.000Z" };
  const db = {
    backend: "stub",
    listQueueEntries() { return []; },
    listRoomInvites() { return []; },
    pruneQueueEntries() {}, pruneRoomInvites() {},
    getUserById(id) { return users[id] || null; },
    getGuildById(id) { counts.getGuildById++;
      return guilds[id] || null; },
    listGuildApplications(guildId) {
      counts.listGuildApplications++;
      return guildId === "guild1" ? [application] : [];
    },
    listFriendships() { counts.listFriendships++; return []; },
  };
  const app = createServer({ db, config: { staticDir: null, port: 0,
    host: "127.0.0.1", jwtSecret: SECRET } });
  const addr = await app.listen(0, "127.0.0.1");
  const base = "http://127.0.0.1:" + addr.port;
  const tokenFor = (id) => signToken(
    { sub: id, provider: users[id].provider }, SECRET);
  const req = async (method, p, token) => {
    const r = await fetch(base + p, { method,
      headers: token ? { authorization: "Bearer " + token } : {} });
    return { status: r.status,
      retryAfter: r.headers.get("retry-after"),
      body: await r.json().catch(() => null) };
  };
  return { app, req, counts, tokenFor };
}

test("96C applications read flood bounded at 120/min/user, DB gated",
  async () => {
    const { app, req, counts, tokenFor } = await makeApp();
    try {
      const token = tokenFor("u1");
      let ok = 0, limited = 0, lastLimited = null, first = null;
      for (let i = 0; i < 300; i++) {
        const r = await req("GET",
          "/api/guilds/guild1/applications", token);
        if (i === 0) first = r;
        if (r.status === 200) ok++;
        else if (r.status === 429) { limited++; lastLimited = r; }
        else assert.fail("unexpected status " + r.status);
      }
      assert.strictEqual(ok, 120, "first 120 reads pass");
      assert.strictEqual(limited, 180, "rest rate limited");
      assert.strictEqual(counts.listGuildApplications, 120,
        "limited reads never reach the DB list");
      assert.strictEqual(counts.getGuildById, 120,
        "limited reads never reach the DB guild lookup either");
      assert.strictEqual(lastLimited.body.error, "rate_limited");
      assert.ok(lastLimited.body.retryAfterSec >= 1,
        "retryAfterSec present");
      assert.ok(lastLimited.retryAfter, "Retry-After header present");
      /* response shape unchanged */
      assert.strictEqual(first.body.ok, true);
      assert.strictEqual(first.body.applications.length, 1);
      assert.strictEqual(first.body.applications[0].id, "ga_sweep96");
      assert.strictEqual(first.body.applications[0].message, "想加入");
      assert.strictEqual(first.body.applications[0].user.id, "u2");
    } finally { await app.close(); }
  });

test("96C budget is per user; non-owner still 403 owner_only",
  async () => {
    const { app, req, counts, tokenFor } = await makeApp();
    try {
      const t1 = tokenFor("u1"), t2 = tokenFor("u2");
      for (let i = 0; i < 120; i++) {
        const r = await req("GET",
          "/api/guilds/guild1/applications", t1);
        assert.strictEqual(r.status, 200, "u1 read " + i);
      }
      assert.strictEqual((await req("GET",
        "/api/guilds/guild1/applications", t1)).status, 429);
      /* other owner unaffected (keyed by user, not IP) */
      const other = await req("GET",
        "/api/guilds/guild2/applications", t2);
      assert.strictEqual(other.status, 200);
      assert.deepStrictEqual(other.body.applications, []);
      /* non-owner rule unchanged */
      const np = await req("GET",
        "/api/guilds/guild1/applications", t2);
      assert.strictEqual(np.status, 403);
      assert.strictEqual(np.body.error, "owner_only");
      assert.strictEqual(counts.listGuildApplications, 121,
        "non-owner read never lists applications");
    } finally { await app.close(); }
  });

test("96C legit guild-page cadence passes; friends pool separate",
  async () => {
    const { app, req, tokenFor } = await makeApp();
    try {
      const token = tokenFor("u1");
      /* guild page quiet refresh is 2/min; 10 back-to-back is
         generous headroom for owner-action refreshes */
      for (let i = 0; i < 10; i++) {
        const r = await req("GET",
          "/api/guilds/guild1/applications", token);
        assert.strictEqual(r.status, 200, "legit read " + i);
      }
      /* exhaust the applications pool, friends reads still pass */
      for (let i = 0; i < 110; i++) {
        await req("GET", "/api/guilds/guild1/applications", token);
      }
      assert.strictEqual((await req("GET",
        "/api/guilds/guild1/applications", token)).status, 429);
      const friends = await req("GET", "/api/friends", token);
      assert.strictEqual(friends.status, 200,
        "applications flood cannot block friends reads");
    } finally { await app.close(); }
  });

test("96C unauthenticated/guest reads do not burn the budget",
  async () => {
    const { app, req, counts, tokenFor } = await makeApp();
    try {
      for (let i = 0; i < 100; i++) {
        const noauth = await req("GET",
          "/api/guilds/guild1/applications");
        assert.strictEqual(noauth.status, 401);
        assert.strictEqual(noauth.body.error, "unauthorized");
        const guest = await req("GET",
          "/api/guilds/guild1/applications", tokenFor("g1"));
        assert.strictEqual(guest.status, 403);
        assert.strictEqual(guest.body.error, "guest_not_allowed");
      }
      assert.strictEqual(counts.listGuildApplications, 0,
        "401/403s never reach the DB");
      assert.strictEqual(counts.getGuildById, 0,
        "401/403s never reach the guild lookup");
      const legit = await req("GET",
        "/api/guilds/guild1/applications", tokenFor("u1"));
      assert.strictEqual(legit.status, 200,
        "real owner's budget untouched by 401/403 flood");
      assert.strictEqual(counts.listGuildApplications, 1);
    } finally { await app.close(); }
  });

test("96C budget expires with the window", async (t) => {
  const { app, req, tokenFor } = await makeApp();
  try {
    const token = tokenFor("u1");
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    for (let i = 0; i < 120; i++) {
      const r = await req("GET",
        "/api/guilds/guild1/applications", token);
      assert.strictEqual(r.status, 200, "read " + i);
    }
    assert.strictEqual((await req("GET",
      "/api/guilds/guild1/applications", token)).status, 429);
    t.mock.timers.tick(61000);
    assert.strictEqual((await req("GET",
      "/api/guilds/guild1/applications", token)).status, 200,
      "window expiry frees the budget");
  } finally {
    t.mock.timers.reset();
    await app.close();
  }
});
