"use strict";
/* ninefix90-C server deep-sweep regression: seated-player
   reconnect/close churn fanned presence + voice-leave + a full
   broadcastState (fresh stateFor per recipient) to the whole
   room on every cycle. Successful reconnects were not bounded
   (68C limits failed lookups only), so one seat holder could
   cycle close -> reconnect on fresh conns unboundedly. Probe
   (12 players + 20 resident spectators): 600 cycles, all 600
   reconnects accepted, 0 errors = 1,200 room_state + 1,200
   presence + 600 voice-leave to every resident player, 37,231
   resident room_state sends, ~133.5 MiB egress. Fix: coalesce
   presence fan-out per seat (1s leading + trailing, final
   connected truth preserved); nobody is refused a reconnect,
   other seats keep their own leading edge, create/join binds
   and player-driven broadcasts stay immediate, and the
   reconnecting player still gets room_joined + own state
   directly. */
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
  return c;
}
const ofType = (c, t) => c.sent.filter((m) => m.type === t);
const states = (c) => ofType(c, "room_state");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function lobby(rm) {
  const host = driveConn(rm, "203.0.113.1");
  host.say({ type: "create_room", board: "6-rookie", name: "Host",
    public: true });
  const code = host.joined().code;
  const guest = driveConn(rm, "203.0.113.2");
  guest.say({ type: "join_room", code, name: "Guest" });
  const spec = driveConn(rm, "203.0.113.3");
  spec.say({ type: "spectate_room", code, name: "Spec" });
  const token = guest.joined().token;
  for (const c of [host, guest, spec]) c.sent.length = 0;
  return { host, guest, spec, code, token, room: rm.rooms.get(code) };
}
function reconnect(rm, code, token, ip) {
  const c = driveConn(rm, ip || "203.0.113.2");
  c.say({ type: "reconnect", code, token });
  return c;
}

test("90C reconnect/close churn coalesced per seat, nobody refused", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0,
    presenceBroadcastMs: 60000, presenceBurst: 1 });
  try {
    const { host, guest, spec, code, room } = lobby(rm);
    let conn = guest, token = room.players[1].token, joined = 0;
    for (let i = 0; i < 300; i++) {
      conn.close();
      conn = reconnect(rm, code, token, "192.0.2.99");
      if (conn.joined()) { joined++; token = conn.joined().token; }
    }
    assert.strictEqual(joined, 300,
      "every reconnect still accepted, seat never locked out");
    assert.strictEqual(states(host).length, 1,
      "300 close+reconnect cycles = 1 leading room_state (was 600)");
    assert.strictEqual(ofType(host, "presence").length, 1);
    assert.strictEqual(ofType(host, "voice").length, 1,
      "only the leading voice-leave fans out");
    assert.strictEqual(states(spec).length, 1,
      "resident spectators no longer flooded either");
    assert.strictEqual(room.players[1].connected, true,
      "seat ends connected; pending trailing carries that truth");
    assert.strictEqual(room.players[1]._pendingPresence.connected, true);
  } finally { rm.dispose(); }
});

test("90C trailing broadcast carries the final connected truth", async () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0,
    presenceBroadcastMs: 40, presenceBurst: 1 });
  try {
    const { host, guest, code, room } = lobby(rm);
    let token = room.players[1].token;
    guest.close(); /* leading edge */
    assert.strictEqual(states(host).length, 1,
      "lone disconnect still broadcasts immediately");
    assert.strictEqual(
      states(host)[0].players[1].connected, false);
    host.sent.length = 0;
    const back = reconnect(rm, code, token);
    token = back.joined().token;
    /* The reconnecting player gets its own state at once. */
    assert.strictEqual(states(back).pop().players[1].connected, true);
    assert.strictEqual(states(host).length, 0,
      "reconnect inside the window coalesces, no fan-out yet");
    await sleep(70);
    assert.strictEqual(states(host).length, 1,
      "exactly one trailing broadcast");
    assert.strictEqual(states(host)[0].players[1].connected, true,
      "trailing state is the final truth");
    assert.deepStrictEqual(
      ofType(host, "presence").map((m) => m.connected), [true]);
    /* Flip back inside the next window: trailing must say
       disconnected and carry the voice-leave. */
    host.sent.length = 0;
    back.close();
    const back2 = reconnect(rm, code, token);
    token = back2.joined().token;
    back2.close();
    await sleep(70);
    assert.strictEqual(states(host).pop().players[1].connected, false);
    assert.strictEqual(ofType(host, "voice")
      .filter((m) => m.kind === "leave").length, 1);
    assert.strictEqual(room.players[1].connected, false);
  } finally { rm.dispose(); }
});

test("90C other seats, joins and player broadcasts stay immediate", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0,
    presenceBroadcastMs: 60000, presenceBurst: 1 });
  try {
    const { host, guest, code, room } = lobby(rm);
    const guest2 = driveConn(rm, "203.0.113.4");
    guest2.say({ type: "join_room", code, name: "Guest2" });
    assert.strictEqual(states(host).pop().players.length, 3,
      "join bind still fans out immediately");
    /* Put seat 2 inside its coalesce window. */
    guest.close();
    const back = reconnect(rm, code, room.players[1].token);
    assert.ok(back.joined());
    host.sent.length = 0;
    /* Seat 3's first disconnect has its own leading edge. */
    guest2.close();
    assert.strictEqual(states(host).length, 1,
      "another seat's disconnect is not delayed by seat 2 churn");
    assert.strictEqual(states(host)[0].players[2].connected, false);
    /* Player-driven broadcasts are not coalesced. */
    host.sent.length = 0;
    back.say({ type: "ready", ready: true });
    assert.strictEqual(states(host).length, 1,
      "ready flip inside a presence window lands at once");
    assert.strictEqual(room.players[1].ready, true);
  } finally { rm.dispose(); }
});

test("90C lone host disconnect transfers host immediately", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0,
    presenceBroadcastMs: 60000, presenceBurst: 1 });
  try {
    const { host, guest, room } = lobby(rm);
    guest.sent.length = 0;
    host.close();
    assert.strictEqual(room.players[1].host, true,
      "host handed to next connected human at once");
    assert.strictEqual(states(guest).length, 1);
    assert.strictEqual(states(guest)[0].you.host, true,
      "new host sees host flag in the immediate state");
    assert.deepStrictEqual(
      ofType(guest, "presence").map((m) => [m.seat, m.connected]),
      [[1, false]]);
  } finally { rm.dispose(); }
});

test("90C default burst: page-nav close+reconnect rename immediate", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  try {
    const { host, guest, code, room } = lobby(rm);
    guest.close();
    const back = driveConn(rm, "203.0.113.2");
    back.say({ type: "reconnect", code,
      token: room.players[1].token, name: "新名乙" });
    assert.ok(back.joined());
    assert.strictEqual(states(host).pop().players[1].name, "新名乙",
      "rename carried by reconnect shows to the room at once (70C)");
    assert.strictEqual(states(host).pop().players[1].connected, true);
  } finally { rm.dispose(); }
});

test("90C pending trailing broadcast dies with dispose", async () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0,
    presenceBroadcastMs: 40, presenceBurst: 1 });
  const { host, guest, code, room } = lobby(rm);
  guest.close(); /* leading */
  const back = reconnect(rm, code, room.players[1].token);
  assert.ok(back.joined()); /* trailing pending */
  host.sent.length = 0;
  rm.dispose();
  await sleep(70);
  assert.strictEqual(states(host).length, 0,
    "no broadcast after dispose");
});
