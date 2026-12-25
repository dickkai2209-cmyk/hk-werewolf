"use strict";
/* ninefix81-C server deep-sweep regression: WS queue_status had no
   sub-limit, so its queue_counts fallback (the same queueCounts()
   payload 79C bounded to 120/min/IP over HTTP) could be pulled
   3000 times per 10s window per conn — probe at a 960-entry queue:
   6000 sent = 3000 replies / 3000 queueCounts calls / 7.8 MiB
   egress, a 150x bypass of the HTTP bound. queue_leave likewise
   scanned matchQueue + resolved tokens unboundedly (3000
   not_queued replies). Fix: shared 120/min/conn budget for both
   (the directory/history standard; the frontend sends
   queue_status only to reclaim after a reconnect and queue_leave
   on a tap), excess answered queue_rate_limited like queue_join. */
const test = require("node:test");
const assert = require("node:assert");
const { RoomManager } = require("../src/rooms");
const { DECKS } = require("../src/game-engine");

function fakeConn() {
  return {
    sent: [],
    clientIp: "203.0.113.9",
    send(o) { this.sent.push(o); return true; },
  };
}
function ctxFor(conn) {
  return { conn, err: (code) => conn.send({ type: "error", code }) };
}
const count = (conn, pred) => conn.sent.filter(pred).length;

test("81C queue_status flood bounded 120/min/conn", () => {
  const rm = new RoomManager({});
  try {
    const boards = Object.keys(DECKS);
    for (let i = 0; i < 960; i++) {
      const board = boards[i % boards.length];
      rm.matchQueue.push({ board, key: board + "|x",
        conn: i % 2 ? { closed: false, send() {} } : null,
        expiresAt: Date.now() + 60000 });
    }
    let countsCalls = 0;
    const orig = rm.queueCounts.bind(rm);
    rm.queueCounts = () => { countsCalls++; return orig(); };
    const conn = fakeConn();
    const ctx = ctxFor(conn);
    for (let i = 0; i < 6000; i++) {
      rm.dispatch({ type: "queue_status" }, ctx);
    }
    assert.strictEqual(count(conn, (m) => m.type === "queue_counts"),
      120, "queue_counts replies capped at 120/min (was 3000/10s)");
    assert.strictEqual(countsCalls, 120,
      "queueCounts not recomputed for excess requests");
    assert.strictEqual(
      count(conn, (m) => m.code === "queue_rate_limited"), 2880,
      "excess within the raw-frame budget answered queue_rate_limited");
    assert.strictEqual(conn._queueReadHits.length, 120);
  } finally { rm.dispose(); }
});

test("81C queue_leave shares the budget; other conns unaffected", () => {
  const rm = new RoomManager({});
  try {
    const conn = fakeConn();
    const ctx = ctxFor(conn);
    /* Alternating status/leave cannot double the budget. */
    for (let i = 0; i < 200; i++) {
      rm.dispatch({ type: "queue_status" }, ctx);
      rm.dispatch({ type: "queue_leave" }, ctx);
    }
    const served = count(conn, (m) => m.type === "queue_counts") +
      count(conn, (m) => m.code === "not_queued");
    assert.strictEqual(served, 120,
      "status+leave share one 120/min budget");
    assert.strictEqual(
      count(conn, (m) => m.code === "queue_rate_limited"), 280);
    /* Per-conn: a fresh conn still gets served. */
    const conn2 = fakeConn();
    rm.dispatch({ type: "queue_status" }, ctxFor(conn2));
    assert.strictEqual(count(conn2, (m) => m.type === "queue_counts"), 1);
  } finally { rm.dispose(); }
});

test("81C small legit queue traffic unchanged", () => {
  const rm = new RoomManager({});
  try {
    const conn = fakeConn();
    const ctx = ctxFor(conn);
    rm.dispatch({ type: "queue_status" }, ctx);
    assert.strictEqual(conn.sent[0].type, "queue_counts");
    assert.strictEqual(conn.sent[0].counts.length,
      Object.keys(DECKS).length);
    rm.dispatch({ type: "queue_leave" }, ctx);
    assert.strictEqual(conn.sent[1].code, "not_queued");
    /* Queued conn: status answers queue_state, leave removes it. */
    rm.matchQueue.push({ board: "6-rookie", key: "6-rookie|x",
      conn, expiresAt: Date.now() + 60000, enqueuedAt: Date.now() });
    rm.dispatch({ type: "queue_status" }, ctx);
    assert.strictEqual(conn.sent[2].type, "queue_state");
    assert.strictEqual(conn.sent[2].board, "6-rookie");
    rm.dispatch({ type: "queue_leave" }, ctx);
    assert.strictEqual(conn.sent[3].type, "queue_left");
    assert.strictEqual(conn.sent[3].board, "6-rookie");
    assert.strictEqual(rm.matchQueue.length, 0);
  } finally { rm.dispose(); }
});

test("81C expired window frees the budget", () => {
  const rm = new RoomManager({});
  try {
    const conn = fakeConn();
    const ctx = ctxFor(conn);
    for (let i = 0; i < 121; i++) {
      rm.dispatch({ type: "queue_status" }, ctx);
    }
    assert.strictEqual(count(conn, (m) => m.type === "queue_counts"), 120);
    assert.strictEqual(
      count(conn, (m) => m.code === "queue_rate_limited"), 1);
    conn._queueReadHits = conn._queueReadHits.map((t) => t - 60001);
    conn.sent.length = 0;
    rm.dispatch({ type: "queue_status" }, ctx);
    assert.strictEqual(count(conn, (m) => m.type === "queue_counts"), 1,
      "expired hits no longer count");
    assert.strictEqual(conn._queueReadHits.length, 1);
  } finally { rm.dispose(); }
});
