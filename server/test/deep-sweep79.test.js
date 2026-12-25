"use strict";
/* ninefix79-C server deep-sweep regression: GET
   /api/matchmaking/queues was the last unauthenticated read with no
   rate limit, and rooms.queueCounts() recomputed it with two full
   matchQueue filters per board (40 boards = 80 scans per call).
   queueCounts also runs on every WS welcome and queue_status
   fallback. Probe at a near-max legit queue (960 entries): ~3.3ms
   CPU per call, HTTP flood 200/200 ok, zero limited.
   Fix: one-pass queueCounts + per-IP 120/min bound on the HTTP
   endpoint (the ranking/directory standard; the frontend fetches
   once on the friends page + manual refresh). */
const test = require("node:test");
const assert = require("node:assert");
const { createServer } = require("../src/index");
const { RoomManager } = require("../src/rooms");
const { DECKS } = require("../src/game-engine");

function fakeEntry(board, live) {
  return { board, key: board + "|x",
    conn: live ? { closed: false, send() {} } : null,
    expiresAt: Date.now() + 60000 };
}

test("79C queueCounts: counts unchanged, single queue scan", () => {
  const rm = new RoomManager({});
  try {
    rm.matchQueue.push(
      fakeEntry("6-rookie", true), fakeEntry("6-rookie", true),
      fakeEntry("6-rookie", false), /* dormant: waitingReconnect */
      fakeEntry("8-standard", true),
      fakeEntry("no-such-board", true)); /* never counted */
    /* Count full-array filter scans: pruneQueue may scan once;
       the old per-board double filter scanned 80 more times. */
    let filterCalls = 0;
    const origFilter = Array.prototype.filter;
    rm.matchQueue.filter = function (...args) {
      filterCalls++;
      return origFilter.apply(this, args);
    };
    const counts = rm.queueCounts();
    assert.ok(filterCalls <= 1,
      "queueCounts must not rescan per board, filterCalls=" +
        filterCalls);
    assert.strictEqual(counts.length, Object.keys(DECKS).length);
    const rookie = counts.find((q) => q.board === "6-rookie");
    assert.deepStrictEqual(
      { size: rookie.size, queued: rookie.queued,
        waitingReconnect: rookie.waitingReconnect },
      { size: 6, queued: 2, waitingReconnect: 1 });
    const standard = counts.find((q) => q.board === "8-standard");
    assert.strictEqual(standard.queued, 1);
    assert.strictEqual(standard.waitingReconnect, 0);
    const total = counts.reduce(
      (s, q) => s + q.queued + q.waitingReconnect, 0);
    assert.strictEqual(total, 4, "unknown-board entry not counted");
  } finally { rm.dispose(); }
});

async function makeApp() {
  const db = {
    backend: "stub",
    listQueueEntries() { return []; },
    listRoomInvites() { return []; },
    pruneQueueEntries() {}, pruneRoomInvites() {},
    getUserById() { return null; },
  };
  const app = createServer({ db, config: { staticDir: null, port: 0,
    host: "127.0.0.1", jwtSecret: "sweep79-secret" } });
  const addr = await app.listen(0, "127.0.0.1");
  const base = "http://127.0.0.1:" + addr.port;
  const req = async (method, p) => {
    const r = await fetch(base + p, { method });
    return { status: r.status,
      retryAfter: r.headers.get("retry-after"),
      body: await r.json().catch(() => null) };
  };
  return { app, req };
}

test("79C queues endpoint: shape + counts unchanged, 405 free", async () => {
  const { app, req } = await makeApp();
  try {
    app.rooms.matchQueue.push(
      fakeEntry("6-rookie", true), fakeEntry("6-rookie", false));
    const bad = await req("POST", "/api/matchmaking/queues");
    assert.strictEqual(bad.status, 405);
    const r = await req("GET", "/api/matchmaking/queues");
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.ok, true);
    assert.strictEqual(r.body.queues.length,
      Object.keys(DECKS).length);
    const rookie = r.body.queues.find((q) => q.board === "6-rookie");
    assert.strictEqual(rookie.queued, 1);
    assert.strictEqual(rookie.waitingReconnect, 1);
    assert.ok(r.body.note.includes("真人排隊人數"));
  } finally { await app.close(); }
});

test("79C queues endpoint: unauthenticated flood bounded 120/min/IP",
  async () => {
    const { app, req } = await makeApp();
    try {
      let ok = 0, limited = 0, lastLimited = null;
      for (let i = 0; i < 200; i++) {
        const r = await req("GET", "/api/matchmaking/queues");
        if (r.status === 200) ok++;
        else if (r.status === 429) { limited++; lastLimited = r; }
        else assert.fail("unexpected status " + r.status);
      }
      assert.strictEqual(ok, 120);
      assert.strictEqual(limited, 80);
      assert.strictEqual(lastLimited.body.error, "rate_limited");
      assert.ok(lastLimited.body.retryAfterSec >= 1);
      assert.ok(lastLimited.retryAfter, "Retry-After header present");
    } finally { await app.close(); }
  });
