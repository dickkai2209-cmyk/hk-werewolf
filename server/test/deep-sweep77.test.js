"use strict";
/* ninefix77-C server deep-sweep regression: the 76C dual-seat
   reclaim refusal ran in dispatch AFTER reconnect() had rotated
   the disconnected seat's token, demoting the holder's only token
   to the 120s prev-token grace. If the account's other seat stayed
   connected past the grace (e.g. a whole game) and then left, the
   original token was bad_token and the old seat could never be
   reclaimed. Fix: reconnect() refuses already_in_room before any
   token rotation; a refused reclaim leaves token state untouched.
   Successful reconnects still rotate, guests are unaffected. */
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
/* Bob holds a disconnected seat (token returned) plus a fresh
   connected seat in the same room — the 76C dual-seat setup. */
function dualSeatSetup(rm, ipBase) {
  const host = driveConn(rm, ipBase + "1");
  host.say({ type: "create_room", board: "6-rookie", name: "Host",
    public: true });
  const code = host.joined().code;
  const b1 = driveConn(rm, ipBase + "2");
  b1.say({ type: "join_room", code, name: "Bob", authToken: "tokB" });
  const bobSeat = b1.joined().seat;
  const bobToken = b1.joined().token;
  b1.close();
  const b2 = driveConn(rm, ipBase + "3");
  b2.say({ type: "join_room", code, name: "Bob2", authToken: "tokB" });
  assert.ok(b2.joined(), "fresh seat joins (disconnected recovery)");
  const room = rm.rooms.get(code);
  const oldSeat = room.players.find((p) => p.seat === bobSeat);
  return { code, bobSeat, bobToken, b2, room, oldSeat };
}

test("77C rooms: refused reclaim does not burn the seat token", () => {
  const rm = makeRm();
  try {
    const { code, bobSeat, bobToken, b2, oldSeat } =
      dualSeatSetup(rm, "203.0.113.1");
    assert.strictEqual(oldSeat.token, bobToken);

    const b3 = driveConn(rm, "203.0.113.14");
    b3.say({ type: "reconnect", code, token: bobToken });
    assert.ok(b3.error("already_in_room"), "dual-seat reclaim refused");
    assert.ok(!b3.joined());
    assert.strictEqual(oldSeat.token, bobToken,
      "refused reclaim must not rotate the seat token");
    assert.ok(!oldSeat.prevToken, "no prev-token grace demotion");

    // Simulate the other seat staying connected past the old 120s
    // grace, then leaving: the original token must still reclaim.
    oldSeat.prevTokenExpiresAt = Date.now() - 1;
    oldSeat.graceTokenExpiresAt = Date.now() - 1;
    b2.close();
    const b4 = driveConn(rm, "203.0.113.15");
    b4.say({ type: "reconnect", code, token: bobToken });
    assert.ok(b4.joined(), "original token reclaims after other seat leaves");
    assert.strictEqual(b4.joined().seat, bobSeat);
  } finally { rm.dispose(); }
});

test("77C rooms: repeated refused reclaims leave the token intact", () => {
  const rm = makeRm();
  try {
    const { code, bobSeat, bobToken, b2, oldSeat } =
      dualSeatSetup(rm, "203.0.113.2");
    for (let i = 0; i < 3; i++) {
      const bx = driveConn(rm, "203.0.113.3" + i);
      bx.say({ type: "reconnect", code, token: bobToken });
      assert.ok(bx.error("already_in_room"), "refused attempt " + i);
      assert.strictEqual(oldSeat.token, bobToken,
        "token intact after refused attempt " + i);
    }
    b2.close();
    const b4 = driveConn(rm, "203.0.113.35");
    b4.say({ type: "reconnect", code, token: bobToken });
    assert.ok(b4.joined(), "reclaim works after repeated refusals");
    assert.strictEqual(b4.joined().seat, bobSeat);
  } finally { rm.dispose(); }
});

test("77C rooms: successful reconnect still rotates; guest unaffected", () => {
  const rm = makeRm();
  try {
    const a1 = driveConn(rm, "203.0.113.41");
    a1.say({ type: "create_room", board: "6-rookie", name: "Alice",
      authToken: "tokA", public: true });
    const code = a1.joined().code;
    const aliceSeat = a1.joined().seat;
    const aliceToken = a1.joined().token;
    a1.close();
    const a2 = driveConn(rm, "203.0.113.42");
    a2.say({ type: "reconnect", code, token: aliceToken });
    assert.ok(a2.joined(), "normal reclaim works");
    assert.strictEqual(a2.joined().seat, aliceSeat);
    assert.notStrictEqual(a2.joined().token, aliceToken,
      "successful reconnect still rotates the token");

    // Guest seat (no userId) reconnects and rotates as before, even
    // while a registered account is seated connected in the room.
    const g1 = driveConn(rm, "203.0.113.43");
    g1.say({ type: "join_room", code, name: "Guest" });
    const guestSeat = g1.joined().seat;
    const guestToken = g1.joined().token;
    g1.close();
    const g2 = driveConn(rm, "203.0.113.44");
    g2.say({ type: "reconnect", code, token: guestToken,
      authToken: "tokA" });
    assert.ok(g2.joined(), "guest reclaim works");
    assert.strictEqual(g2.joined().seat, guestSeat);
    assert.notStrictEqual(g2.joined().token, guestToken,
      "guest reconnect still rotates");
    const room = rm.rooms.get(code);
    assert.strictEqual(
      room.players.find((p) => p.seat === guestSeat).userId, null,
      "76C late-bind guard retained");
  } finally { rm.dispose(); }
});
