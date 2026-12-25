"use strict";
/* ninefix80-C server deep-sweep regression: the 3000/10s per-conn
   WS message bound lived in RoomManager.dispatch(), so raw frames
   that never reached dispatch bypassed it entirely — bad_json
   (parsed in the index facade AND again in rooms, up to the 1 MiB
   frame cap), bad_message, and kick_player (handled in the facade
   layer) each earned a reply + parse CPU unboundedly. Probe:
   6000 bad_json = 6000 replies / 0 dispatch hits, 6000 kick_player
   = 6000 error replies, while 6000 pings capped at 3000.
   Fix: count the raw frame before JSON.parse at both entry points
   (index facade + rooms handleConnection) against the one shared
   budget; legit frames are counted exactly once (_frameCounted),
   dispatch() still counts direct callers, and the limiter prunes
   its expired prefix by binary search instead of a full filter()
   copy per frame (~0.5ms/frame at the cap). */
const test = require("node:test");
const assert = require("node:assert");
const { RoomManager } = require("../src/rooms");
const { wrapConnForRooms } = require("../src/index");

function fakeConn() {
  const handlers = {};
  return {
    sent: [],
    clientIp: "203.0.113.9",
    send(o) { this.sent.push(o); return true; },
    ping() {}, close() {}, terminate() {},
    on(ev, cb) { (handlers[ev] = handlers[ev] || []).push(cb); },
    emit(ev, arg) { for (const cb of handlers[ev] || []) cb(arg); },
  };
}
const count = (conn, pred) => conn.sent.filter(pred).length;

test("80C bad_json/bad_message share the 3000/10s raw-frame budget", () => {
  const rm = new RoomManager({});
  try {
    const conn = fakeConn();
    rm.handleConnection(conn, []);
    conn.sent.length = 0;
    for (let i = 0; i < 6000; i++) conn.emit("message", "x".repeat(1024));
    assert.strictEqual(count(conn, (m) => m.code === "bad_json"), 3000,
      "bad_json replies capped at the dispatch budget");
    assert.strictEqual(conn._dispatchHits.length, 3000);
    /* Budget is shared: further frames of any kind drop silently. */
    conn.sent.length = 0;
    for (let i = 0; i < 100; i++) {
      conn.emit("message", JSON.stringify({ type: 123 }));
      conn.emit("message", JSON.stringify({ type: "ping" }));
    }
    assert.strictEqual(conn.sent.length, 0,
      "bad_message/ping also dropped once the budget is spent");
  } finally { rm.dispose(); }
});

test("80C facade: kick_player capped, legit frames counted once", () => {
  const rm = new RoomManager({});
  try {
    const raw = fakeConn();
    const facade = wrapConnForRooms(raw, [], rm, 0, "203.0.113.9");
    rm.handleConnection(facade, []);
    raw.sent.length = 0;
    const kick = JSON.stringify({ type: "kick_player", seat: 2 });
    for (let i = 0; i < 6000; i++) raw.emit("message", kick);
    assert.strictEqual(count(raw, (m) => m.type === "error"), 3000,
      "kick_player error replies capped (was unlimited)");
    assert.strictEqual(facade._dispatchHits.length, 3000);

    /* Fresh conn: legit ping through facade+rooms pays ONE hit per
       frame, so the full 3000 budget is usable (not halved). */
    const raw2 = fakeConn();
    const facade2 = wrapConnForRooms(raw2, [], rm, 0, "203.0.113.10");
    rm.handleConnection(facade2, []);
    raw2.sent.length = 0;
    for (let i = 0; i < 6000; i++) {
      raw2.emit("message", JSON.stringify({ type: "ping" }));
    }
    assert.strictEqual(count(raw2, (m) => m.type === "pong"), 3000);
    assert.strictEqual(facade2._dispatchHits.length, 3000);
    assert.strictEqual(facade2._frameCounted, false,
      "counted flag cleared after each frame");
  } finally { rm.dispose(); }
});

test("80C direct dispatch still capped; expired hits prune", () => {
  const rm = new RoomManager({});
  try {
    const conn = fakeConn();
    const ctx = { conn, err: (code) => conn.send({ type: "error", code }) };
    for (let i = 0; i < 6000; i++) rm.dispatch({ type: "ping" }, ctx);
    assert.strictEqual(count(conn, (m) => m.type === "pong"), 3000,
      "direct dispatch callers keep the 65C bound");
    /* Window expiry: hits older than 10s no longer count. */
    conn._dispatchHits = conn._dispatchHits
      .map((t) => t - 10001);
    conn.sent.length = 0;
    rm.dispatch({ type: "ping" }, ctx);
    assert.strictEqual(count(conn, (m) => m.type === "pong"), 1,
      "expired window frees the budget");
    assert.strictEqual(conn._dispatchHits.length, 1);
  } finally { rm.dispose(); }
});

test("80C small legit traffic unchanged", () => {
  const rm = new RoomManager({});
  try {
    const raw = fakeConn();
    const facade = wrapConnForRooms(raw, [], rm, 0, "203.0.113.11");
    rm.handleConnection(facade, []);
    raw.sent.length = 0;
    raw.emit("message", JSON.stringify({ type: "ping" }));
    raw.emit("message", "not json");
    raw.emit("message", JSON.stringify({ type: 1 }));
    raw.emit("message", JSON.stringify({ type: "kick_player", seat: 2 }));
    raw.emit("message", JSON.stringify({ type: "nope" }));
    assert.deepStrictEqual(
      raw.sent.map((m) => m.type === "pong" ? "pong" : m.code),
      ["pong", "bad_json", "bad_message", "not_in_room", "not_in_room"]);
    assert.strictEqual(facade._dispatchHits.length, 5,
      "one hit per raw frame, kick included");
  } finally { rm.dispose(); }
});
