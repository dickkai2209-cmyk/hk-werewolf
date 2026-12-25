"use strict";
/* ninefix78-C server deep-sweep regression: GET /api/ranking's 10s
   rows cache was keyed limit|season, so rotating limit (1..100) or
   season (any YYYY-MM) missed every time and forced a full
   mergeRanking scan/sort of every registered user + match record
   per request, unauthenticated and unbounded (probe: 200 rotated
   requests = 200 listRanking calls, zero limited). An authenticated
   call also recomputes rankingForUser ('me') live per request.
   Fix: cache the top-100 per season and slice the limit from it,
   plus a per-IP 120/min bound (the directory/history standard; the
   frontend fetches once per ranking-page open / season toggle). */
const test = require("node:test");
const assert = require("node:assert");
const { createServer } = require("../src/index");
const { signToken } = require("../src/auth");

const SECRET = "sweep78-secret";
function row(name, score) {
  return { name, games: 3, wins: 2, winRate: 67, score,
    source: "server", tier: "青銅", tierMin: 0,
    nextTier: "白銀", nextAt: 100 };
}
async function makeApp() {
  const calls = { list: 0, me: 0 };
  const rows = [row("甲", 40), row("乙", 30), row("丙", 20)];
  const db = {
    backend: "stub",
    listRanking(limit) { calls.list++; return rows.slice(0, limit); },
    rankingForUser() { calls.me++; return Object.assign({ rank: 1 }, rows[0]); },
    getUserById(id) { return { id, provider: "email", name: "甲" }; },
    listQueueEntries() { return []; },
    listRoomInvites() { return []; },
    pruneQueueEntries() {}, pruneRoomInvites() {},
  };
  const app = createServer({ db, config: { staticDir: null, port: 0,
    host: "127.0.0.1", jwtSecret: SECRET } });
  const addr = await app.listen(0, "127.0.0.1");
  const base = "http://127.0.0.1:" + addr.port;
  const get = async (p, token) => {
    const r = await fetch(base + p, { headers: token
      ? { authorization: "Bearer " + token } : {} });
    return { status: r.status, retryAfter: r.headers.get("retry-after"),
      body: await r.json().catch(() => null) };
  };
  return { app, calls, get };
}

test("78C ranking: rotating limit slices the cached top-100, no rescan", async () => {
  const { app, calls, get } = await makeApp();
  try {
    const one = await get("/api/ranking?limit=1&season=all");
    assert.strictEqual(one.status, 200);
    assert.strictEqual(one.body.ranking.length, 1);
    assert.strictEqual(one.body.ranking[0].rank, 1);
    for (const limit of [2, 3, 50, 100, 1]) {
      const r = await get("/api/ranking?limit=" + limit + "&season=all");
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.body.ranking.length, Math.min(limit, 3));
    }
    assert.strictEqual(calls.list, 1,
      "limit rotation must not force a listRanking rescan");
    /* A different season is a different cache entry, still sliced. */
    const cur = await get("/api/ranking?limit=2&season=current");
    assert.strictEqual(cur.status, 200);
    assert.strictEqual(cur.body.ranking.length, 2);
    assert.strictEqual(calls.list, 2);
    const cur2 = await get("/api/ranking?limit=1&season=current");
    assert.strictEqual(cur2.body.ranking.length, 1);
    assert.strictEqual(calls.list, 2);
  } finally { await app.close(); }
});

test("78C ranking: season-rotation flood is bounded per IP at 120/min", async () => {
  const { app, calls, get } = await makeApp();
  try {
    let ok = 0, limited = 0, lastLimited = null;
    for (let i = 0; i < 200; i++) {
      const season = (1900 + Math.floor(i / 12)) + "-" +
        String((i % 12) + 1).padStart(2, "0");
      const r = await get("/api/ranking?limit=" + ((i % 100) + 1) +
        "&season=" + season);
      if (r.status === 200) ok++;
      else if (r.status === 429) { limited++; lastLimited = r; }
      else assert.fail("unexpected status " + r.status);
    }
    assert.strictEqual(ok, 120);
    assert.strictEqual(limited, 80);
    assert.ok(calls.list <= 120,
      "full merges bounded by the limiter, got " + calls.list);
    assert.strictEqual(lastLimited.body.error, "rate_limited");
    assert.ok(lastLimited.body.retryAfterSec >= 1);
    assert.ok(lastLimited.retryAfter, "Retry-After header present");
  } finally { await app.close(); }
});

test("78C ranking: authenticated me + bad season unchanged", async () => {
  const { app, calls, get } = await makeApp();
  try {
    const bad = await get("/api/ranking?season=2026-13");
    assert.strictEqual(bad.status, 400);
    assert.strictEqual(bad.body.error, "bad_season");
    const token = signToken({ sub: "u_alice", provider: "email" }, SECRET);
    const r = await get("/api/ranking?limit=2&season=all", token);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.ranking.length, 2);
    assert.strictEqual(r.body.me.name, "甲");
    assert.strictEqual(r.body.me.rank, 1);
    assert.strictEqual(calls.me, 1);
    /* Public rows still carry no id field. */
    assert.ok(!("id" in r.body.ranking[0]));
  } finally { await app.close(); }
});
