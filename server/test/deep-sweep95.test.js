"use strict";
/* ninefix95-C server deep-sweep regression: the authenticated
   match-history reads (GET /api/matches/history,
   GET /api/matches/:matchId) had no bound — 94C closed the friends
   reads, 93C save, 87C guild, 78C ranking, but history/detail were
   left. History at limit=100 rebuilds the newest 100 matches x 12
   participants from match_records on every call. Probe (real
   server + real db, veteran account with 500 settled 12-player
   matches): 300 history reads = 300 ok, 120,647B per reply,
   36.2MB egress, ~59s sequential loopback; 300 detail reads =
   300 ok, ~7.6s, zero limited. The frontend fetches history once
   per replay-page open and detail per tap, so 120/min/user shared
   by both reads — keyed by user, counted after auth + guest check
   before any DB work — is generous. */
const test = require("node:test");
const assert = require("node:assert");
const { createServer } = require("../src/index");
const { signToken } = require("../src/auth");

const SECRET = "sweep95-secret";

async function makeApp() {
  const counts = { listMatchHistory: 0, getMatchDetail: 0 };
  const users = {
    u1: { id: "u1", email: "u1@example.com", name: "玩家一",
      provider: "email", createdAt: "2026-01-01" },
    u2: { id: "u2", email: "u2@example.com", name: "玩家二",
      provider: "email", createdAt: "2026-01-01" },
    g1: { id: "g1", email: null, name: "訪客", provider: "guest",
      createdAt: "2026-01-01" },
  };
  const match = { matchId: "match_sweep95", roomCode: "SWP095",
    board: "12-standard", winner: "good",
    createdAt: "2026-01-01T00:00:00.000Z", season: "2026-01",
    participants: [{ name: "玩家一", seat: 1, role: "預言家",
      won: true, isMvp: true, isMe: true }],
    me: { seat: 1, role: "預言家", won: true, isMvp: true } };
  const db = {
    backend: "stub",
    listQueueEntries() { return []; },
    listRoomInvites() { return []; },
    pruneQueueEntries() {}, pruneRoomInvites() {},
    getUserById(id) { return users[id] || null; },
    listMatchHistory(userId) {
      counts.listMatchHistory++;
      return userId === "u1" ? [match] : [];
    },
    getMatchDetail(userId, matchId) {
      counts.getMatchDetail++;
      return userId === "u1" && matchId === "match_sweep95"
        ? match : null;
    },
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

test("95C history read flood bounded at 120/min/user, DB gated",
  async () => {
    const { app, req, counts, tokenFor } = await makeApp();
    try {
      const token = tokenFor("u1");
      let ok = 0, limited = 0, lastLimited = null, first = null;
      for (let i = 0; i < 300; i++) {
        const r = await req("GET",
          "/api/matches/history?limit=100", token);
        if (i === 0) first = r;
        if (r.status === 200) ok++;
        else if (r.status === 429) { limited++; lastLimited = r; }
        else assert.fail("unexpected status " + r.status);
      }
      assert.strictEqual(ok, 120, "first 120 reads pass");
      assert.strictEqual(limited, 180, "rest rate limited");
      assert.strictEqual(counts.listMatchHistory, 120,
        "limited reads never reach the DB");
      assert.strictEqual(lastLimited.body.error, "rate_limited");
      assert.ok(lastLimited.body.retryAfterSec >= 1,
        "retryAfterSec present");
      assert.ok(lastLimited.retryAfter, "Retry-After header present");
      /* response shape unchanged */
      assert.strictEqual(first.body.ok, true);
      assert.strictEqual(first.body.matches.length, 1);
      assert.strictEqual(first.body.matches[0].matchId,
        "match_sweep95");
      assert.ok(first.body.note, "note unchanged");
    } finally { await app.close(); }
  });

test("95C detail shares the pool; budget is per user", async () => {
  const { app, req, counts, tokenFor } = await makeApp();
  try {
    const t1 = tokenFor("u1"), t2 = tokenFor("u2");
    for (let i = 0; i < 120; i++) {
      const r = await req("GET", "/api/matches/history", t1);
      assert.strictEqual(r.status, 200, "u1 read " + i);
    }
    const detail = await req("GET", "/api/matches/match_sweep95", t1);
    assert.strictEqual(detail.status, 429,
      "detail shares the exhausted history-read pool");
    assert.strictEqual(counts.getMatchDetail, 0,
      "limited detail read adds no DB lookup");
    const other = await req("GET", "/api/matches/history", t2);
    assert.strictEqual(other.status, 200,
      "other user unaffected (keyed by user, not IP)");
    assert.deepStrictEqual(other.body.matches, []);
    /* non-participant detail still 404, shape unchanged */
    const np = await req("GET", "/api/matches/match_sweep95", t2);
    assert.strictEqual(np.status, 404);
    assert.strictEqual(np.body.error, "match_not_found");
  } finally { await app.close(); }
});

test("95C legit replay cadence + detail shape pass", async () => {
  const { app, req, tokenFor } = await makeApp();
  try {
    const token = tokenFor("u1");
    /* replay page open + detail taps: 10 back-to-back is generous */
    for (let i = 0; i < 10; i++) {
      const r = await req("GET", "/api/matches/history?limit=20",
        token);
      assert.strictEqual(r.status, 200, "legit read " + i);
    }
    const detail = await req("GET", "/api/matches/match_sweep95",
      token);
    assert.strictEqual(detail.status, 200);
    assert.strictEqual(detail.body.match.winner, "good");
    assert.strictEqual(detail.body.match.me.role, "預言家");
  } finally { await app.close(); }
});

test("95C unauthenticated/guest reads do not burn the budget",
  async () => {
    const { app, req, counts, tokenFor } = await makeApp();
    try {
      for (let i = 0; i < 100; i++) {
        const noauth = await req("GET", "/api/matches/history");
        assert.strictEqual(noauth.status, 401);
        assert.strictEqual(noauth.body.error, "unauthorized");
        const guest = await req("GET", "/api/matches/history",
          tokenFor("g1"));
        assert.strictEqual(guest.status, 403);
        assert.strictEqual(guest.body.error, "guest_not_allowed");
      }
      assert.strictEqual(counts.listMatchHistory, 0,
        "401/403s never reach the DB");
      const legit = await req("GET", "/api/matches/history",
        tokenFor("u1"));
      assert.strictEqual(legit.status, 200,
        "real user's budget untouched by 401/403 flood");
      assert.strictEqual(counts.listMatchHistory, 1);
    } finally { await app.close(); }
  });

test("95C budget expires with the window", async (t) => {
  const { app, req, tokenFor } = await makeApp();
  try {
    const token = tokenFor("u1");
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    for (let i = 0; i < 120; i++) {
      const r = await req("GET", "/api/matches/history", token);
      assert.strictEqual(r.status, 200, "read " + i);
    }
    assert.strictEqual(
      (await req("GET", "/api/matches/history", token)).status, 429);
    t.mock.timers.tick(61000);
    assert.strictEqual(
      (await req("GET", "/api/matches/history", token)).status, 200,
      "window expiry frees the budget");
  } finally {
    t.mock.timers.reset();
    await app.close();
  }
});
