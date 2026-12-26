"use strict";
/* ninefix87-C server deep-sweep regression: the two public guild
   reads (GET /api/guilds, GET /api/guilds/:id) were unauthenticated
   and unbounded — the social write limiter never applied to them.
   Every list call rescans/sorts all guilds (correlated member-count
   subquery per guild in SQL, getGuildById per guild in JSON) and
   rotating q defeats any cache; detail loads guild + full member
   list. Probe: 200 rotating-q requests from one IP with no auth =
   200 ok / 200 listGuilds scans / zero limited, and 200 detail
   requests likewise. Fix: shared per-IP 120/min bound (the
   ranking/queues/directory standard; frontend fetches once per
   guild/ranking page open and once per search submit), counted
   before any DB work. */
const test = require("node:test");
const assert = require("node:assert");
const { createServer } = require("../src/index");

async function makeApp(extraConfig) {
  const counts = { list: 0, detail: 0, members: 0 };
  const guild = { id: "g1", name: "測試公會", ownerId: "u1",
    ownerName: "會長", memberCount: 3, createdAt: "2026-01-01",
    description: "簡介", announcement: "成員先睇到",
    joinApproval: false, memberLimit: 0 };
  const db = {
    backend: "stub",
    listQueueEntries() { return []; },
    listRoomInvites() { return []; },
    pruneQueueEntries() {}, pruneRoomInvites() {},
    getUserById() { return null; },
    listFriendships() { return []; },
    listGuilds() { counts.list++; return [guild]; },
    getGuildById(id) {
      counts.detail++;
      return id === "g1" ? guild : null;
    },
    listGuildMembers() {
      counts.members++;
      return [{ userId: "u1", name: "會長", role: "owner",
        joinedAt: "2026-01-01" }];
    },
    getGuildMembership() { return null; },
  };
  const app = createServer({ db, config: Object.assign(
    { staticDir: null, port: 0, host: "127.0.0.1",
      jwtSecret: "sweep87-secret" }, extraConfig || {}) });
  const addr = await app.listen(0, "127.0.0.1");
  const base = "http://127.0.0.1:" + addr.port;
  const req = async (method, p, headers) => {
    const r = await fetch(base + p, { method, headers });
    return { status: r.status,
      retryAfter: r.headers.get("retry-after"),
      body: await r.json().catch(() => null) };
  };
  return { app, req, counts };
}

test("87C guild reads: shape unchanged, announcement stays member-only",
  async () => {
    const { app, req } = await makeApp();
    try {
      const list = await req("GET", "/api/guilds?limit=50");
      assert.strictEqual(list.status, 200);
      assert.strictEqual(list.body.ok, true);
      assert.strictEqual(list.body.guilds.length, 1);
      assert.strictEqual(list.body.guilds[0].name, "測試公會");
      assert.strictEqual(list.body.guilds[0].announcement, undefined,
        "announcement never in public list");
      assert.strictEqual(list.body.mine, null);
      const detail = await req("GET", "/api/guilds/g1");
      assert.strictEqual(detail.status, 200);
      assert.strictEqual(detail.body.guild.id, "g1");
      assert.strictEqual(detail.body.guild.announcement, undefined,
        "announcement member-only on detail too");
      assert.strictEqual(detail.body.members.length, 1);
      const missing = await req("GET", "/api/guilds/nope");
      assert.strictEqual(missing.status, 404);
      assert.strictEqual(missing.body.error, "guild_not_found");
    } finally { await app.close(); }
  });

test("87C guild reads: unauthenticated flood bounded 120/min/IP, shared",
  async () => {
    const { app, req, counts } = await makeApp();
    try {
      let ok = 0, limited = 0, lastLimited = null;
      for (let i = 0; i < 200; i++) {
        const r = await req("GET", "/api/guilds?q=g" + i + "&limit=50");
        if (r.status === 200) ok++;
        else if (r.status === 429) { limited++; lastLimited = r; }
        else assert.fail("unexpected status " + r.status);
      }
      assert.strictEqual(ok, 120);
      assert.strictEqual(limited, 80);
      assert.strictEqual(counts.list, 120,
        "limited requests never reach the DB scan");
      assert.strictEqual(lastLimited.body.error, "rate_limited");
      assert.ok(lastLimited.body.retryAfterSec >= 1);
      assert.ok(lastLimited.retryAfter, "Retry-After header present");
      /* Detail shares the same per-IP budget: already exhausted. */
      const detail = await req("GET", "/api/guilds/g1");
      assert.strictEqual(detail.status, 429);
      assert.strictEqual(counts.detail, 0,
        "detail DB work also gated before lookup");
      /* Writes are not gated by the read budget (still auth-checked). */
      const write = await req("POST", "/api/guilds");
      assert.strictEqual(write.status, 401);
    } finally { await app.close(); }
  });

test("87C guild reads: other IPs unaffected, forged XFF left ignored",
  async () => {
    const { app, req } = await makeApp({ trustProxy: true });
    try {
      const a = { "x-forwarded-for": "203.0.113.9" };
      for (let i = 0; i < 120; i++) {
        const r = await req("GET", "/api/guilds", a);
        assert.strictEqual(r.status, 200);
      }
      const over = await req("GET", "/api/guilds", a);
      assert.strictEqual(over.status, 429);
      /* Rotating a forged left entry cannot mint a fresh budget:
         only the last (proxy-appended) entry keys the limiter. */
      const forged = await req("GET", "/api/guilds",
        { "x-forwarded-for": "198.51.100.1, 203.0.113.9" });
      assert.strictEqual(forged.status, 429);
      /* A genuinely different client IP still reads fine. */
      const b = await req("GET", "/api/guilds",
        { "x-forwarded-for": "203.0.113.10" });
      assert.strictEqual(b.status, 200);
      const bDetail = await req("GET", "/api/guilds/g1",
        { "x-forwarded-for": "203.0.113.10" });
      assert.strictEqual(bDetail.status, 200);
    } finally { await app.close(); }
  });
