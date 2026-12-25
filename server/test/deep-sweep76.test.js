"use strict";
/* ninefix76-C server deep-sweep regression: one registered account
   could take multiple connected seats (same room via join_room /
   quick_match, or a second room via create_room) because only the
   conn was checked, while queue_join already refused a seated
   account. Two seats = two identities visible to one player.
   Fix: createRoom/joinRoom/quickMatch refuse already_in_room when
   the resolved userId holds a connected seat anywhere; reconnect
   of a disconnected seat is refused while the same account is
   connected in another seat; late account binding on a guest seat
   never binds an account seated connected elsewhere. Guests and
   disconnected-seat recovery are unchanged. */
const test = require("node:test");
const assert = require("node:assert");
const { RoomManager } = require("../src/rooms");

function driveConn(rm, ip) {
  const c = { sent: [], closed: false, clientIp: ip || null, handlers: {},
    send(o) { c.sent.push(o); return true; },
    on(e, cb) { c.handlers[e] = cb; return c; },
    close() { c.closed = true; if (c.handlers.close) c.handlers.close(); },
    ping() {}, terminate() { c.closed = true; } };
  rm.handleConnection(c, []);
  c.say = (msg) => c.handlers.message(JSON.stringify(msg));
  c.joined = () => c.sent.find((m) => m.type === "room_joined");
  c.error = (code) => c.sent.some((m) => m.type === "error" && m.code === code);
  return c;
}
function makeRm() {
  return new RoomManager({
    resolveUserId: (t) => (t === "tokA" ? "u_alice"
      : t === "tokB" ? "u_bob" : null),
    phaseTimeoutMs: 0,
  });
}

test("76C rooms: same account cannot take a second connected seat", () => {
  const rm = makeRm();
  try {
    const a1 = driveConn(rm, "203.0.113.1");
    a1.say({ type: "create_room", board: "6-rookie", name: "Alice",
      authToken: "tokA", public: true });
    const code = a1.joined().code;
    assert.ok(code);

    const a2 = driveConn(rm, "203.0.113.2");
    a2.say({ type: "join_room", code, name: "Alice2", authToken: "tokA" });
    assert.ok(a2.error("already_in_room"), "join same room refused");
    assert.ok(!a2.joined());

    const a3 = driveConn(rm, "203.0.113.3");
    a3.say({ type: "quick_match", board: "6-rookie", name: "Alice3",
      authToken: "tokA" });
    assert.ok(a3.error("already_in_room"), "quick_match refused");
    assert.ok(!a3.joined());

    const a4 = driveConn(rm, "203.0.113.4");
    a4.say({ type: "create_room", board: "6-rookie", name: "Alice4",
      authToken: "tokA" });
    assert.ok(a4.error("already_in_room"), "second room refused");
    assert.ok(!a4.joined());
    assert.strictEqual(rm.rooms.size, 1, "no orphan room created");

    // A different account and a guest still join normally.
    const b1 = driveConn(rm, "203.0.113.5");
    b1.say({ type: "join_room", code, name: "Bob", authToken: "tokB" });
    assert.ok(b1.joined(), "different account joins");
    const g1 = driveConn(rm, "203.0.113.6");
    g1.say({ type: "join_room", code, name: "Guest" });
    assert.ok(g1.joined(), "guest joins");
    const g2 = driveConn(rm, "203.0.113.7");
    g2.say({ type: "join_room", code, name: "Guest2" });
    assert.ok(g2.joined(), "second guest conn unaffected");

    const room = rm.rooms.get(code);
    assert.strictEqual(
      room.players.filter((p) => p.userId === "u_alice" && p.connected).length,
      1, "exactly one connected Alice seat");
  } finally { rm.dispose(); }
});

test("76C rooms: disconnected recovery kept, reconnect dual-seat refused", () => {
  const rm = makeRm();
  try {
    const a1 = driveConn(rm, "203.0.113.11");
    a1.say({ type: "create_room", board: "6-rookie", name: "Alice",
      authToken: "tokA", public: true });
    const code = a1.joined().code;
    const b1 = driveConn(rm, "203.0.113.12");
    b1.say({ type: "join_room", code, name: "Bob", authToken: "tokB" });
    const bobSeat = b1.joined().seat;
    const bobToken = b1.joined().token;

    // Bob disconnects, rejoins on a fresh seat (lost-token recovery).
    b1.close();
    const b2 = driveConn(rm, "203.0.113.13");
    b2.say({ type: "join_room", code, name: "Bob2", authToken: "tokB" });
    assert.ok(b2.joined(), "disconnected seat does not block rejoin");
    assert.notStrictEqual(b2.joined().seat, bobSeat);

    // Now reclaiming the old disconnected seat would dual-seat Bob.
    const b3 = driveConn(rm, "203.0.113.14");
    b3.say({ type: "reconnect", code, token: bobToken });
    assert.ok(b3.error("already_in_room"), "old-seat reclaim refused");
    assert.ok(!b3.joined());

    // Once the fresh seat disconnects, the old seat is reclaimable
    // again via the prev-token grace.
    b2.close();
    const b4 = driveConn(rm, "203.0.113.15");
    b4.say({ type: "reconnect", code, token: bobToken });
    assert.ok(b4.joined(), "reclaim works after other seat leaves");
    assert.strictEqual(b4.joined().seat, bobSeat);
  } finally { rm.dispose(); }
});

test("76C rooms: late-bind never binds an account seated elsewhere", () => {
  const rm = makeRm();
  try {
    const a1 = driveConn(rm, "203.0.113.21");
    a1.say({ type: "create_room", board: "6-rookie", name: "Alice",
      authToken: "tokA", public: true });
    const code = a1.joined().code;

    // Guest seat in the same room, disconnect, reconnect presenting
    // Alice's authToken: seat works, account is not bound.
    const g1 = driveConn(rm, "203.0.113.22");
    g1.say({ type: "join_room", code, name: "Guest" });
    const guestSeat = g1.joined().seat;
    const guestToken = g1.joined().token;
    g1.close();
    const g2 = driveConn(rm, "203.0.113.23");
    g2.say({ type: "reconnect", code, token: guestToken, authToken: "tokA" });
    assert.ok(g2.joined(), "guest seat reconnect still works");
    const room = rm.rooms.get(code);
    const guest = room.players.find((p) => p.seat === guestSeat);
    assert.strictEqual(guest.userId, null, "seated account not late-bound");

    // Late-bind still works when the account is not seated anywhere.
    const g3 = driveConn(rm, "203.0.113.24");
    g3.say({ type: "join_room", code, name: "Guest3" });
    const seat3 = g3.joined().seat;
    const token3 = g3.joined().token;
    g3.close();
    const g4 = driveConn(rm, "203.0.113.25");
    g4.say({ type: "reconnect", code, token: token3, authToken: "tokB" });
    assert.ok(g4.joined());
    assert.strictEqual(
      room.players.find((p) => p.seat === seat3).userId, "u_bob",
      "un-seated account late-binds as before");
  } finally { rm.dispose(); }
});

test("76C rooms: leaving frees the account to create again", () => {
  const rm = makeRm();
  try {
    const a1 = driveConn(rm, "203.0.113.31");
    a1.say({ type: "create_room", board: "6-rookie", name: "Alice",
      authToken: "tokA" });
    assert.ok(a1.joined());
    a1.say({ type: "leave" });
    const a2 = driveConn(rm, "203.0.113.32");
    a2.say({ type: "create_room", board: "6-rookie", name: "Alice",
      authToken: "tokA" });
    assert.ok(a2.joined(), "create after leave works");
  } finally { rm.dispose(); }
});
