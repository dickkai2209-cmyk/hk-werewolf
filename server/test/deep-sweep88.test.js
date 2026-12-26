"use strict";
/* ninefix88-C server deep-sweep regression: lobby ready / host_mute
   same-value repeats were silent (63D/66C), but ALTERNATING the
   value bypassed both guards — every flip fanned a full
   broadcastState (fresh stateFor per player + per spectator) to
   the whole room, bounded only by the 3000/10s raw-frame budget.
   Probe (12 players + 20 spectators): 3000 alternating ready
   flips from ONE guest conn = 96,000 room_state sends, ~338 MiB
   egress, 0 limited; host_mute alternating was the same plus
   3000 mic_control broadcasts (~345 MiB). Fix: per-seat budget on
   real state changes only — 30 ready flips/min, 60 host_mute
   flips/min (frontend sends both only on a tap; a host may mute +
   unmute a full room). A limited flip leaves state untouched. */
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
const count = (c, pred) => c.sent.filter(pred).length;
const states = (c) => count(c, (m) => m.type === "room_state");
const errors = (c, code) =>
  count(c, (m) => m.type === "error" && m.code === code);

function lobby(rm) {
  const host = driveConn(rm, "203.0.113.1");
  host.say({ type: "create_room", board: "6-rookie", name: "Host",
    public: true });
  const code = host.joined().code;
  const guest = driveConn(rm, "203.0.113.2");
  guest.say({ type: "join_room", code, name: "Guest" });
  const spec = driveConn(rm, "203.0.113.3");
  spec.say({ type: "spectate_room", code, name: "Spec" });
  for (const c of [host, guest, spec]) c.sent.length = 0;
  return { host, guest, spec, code, room: rm.rooms.get(code) };
}

test("88C alternating ready flips bounded 30/min/seat", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  try {
    const { host, guest, spec, room } = lobby(rm);
    for (let i = 0; i < 3000; i++) {
      guest.say({ type: "ready", ready: i % 2 === 0 });
    }
    assert.strictEqual(states(host), 30,
      "room_state fan-out capped at 30 flips (was 3000)");
    assert.strictEqual(states(spec), 30,
      "spectators no longer flooded either");
    /* After the cap, true-flips are limited and false-flips are
       same-value repeats (silent): (3000-30)/2 of each. */
    assert.strictEqual(errors(guest, "ready_rate_limited"), 1485);
    /* 30 flips from false ends false; limited flips never applied,
       so the room view stays truthful. */
    assert.strictEqual(room.players[1].ready, false);
    guest.say({ type: "ready", ready: true });
    assert.strictEqual(room.players[1].ready, false,
      "limited flip does not change state");
    /* Another seat has its own budget. */
    host.say({ type: "ready", ready: false });
    assert.strictEqual(room.players[0].ready, false);
    assert.strictEqual(errors(host, "ready_rate_limited"), 0);
  } finally { rm.dispose(); }
});

test("88C alternating host_mute flips bounded 60/min/seat", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  try {
    const { host, guest, spec, room } = lobby(rm);
    const seat = room.players[1].seat;
    for (let i = 0; i < 3000; i++) {
      host.say({ type: "host_mute", seat, muted: i % 2 === 0 });
    }
    assert.strictEqual(
      count(guest, (m) => m.type === "mic_control"), 60,
      "mic_control broadcasts capped at 60 flips (was 3000)");
    assert.strictEqual(states(guest), 60);
    assert.strictEqual(states(spec), 60);
    assert.strictEqual(errors(host, "host_mute_rate_limited"), 1470);
    assert.strictEqual(room.players[1].hostMuted, false);
    host.say({ type: "host_mute", seat, muted: true });
    assert.strictEqual(room.players[1].hostMuted, false,
      "limited flip does not change state");
  } finally { rm.dispose(); }
});

test("88C legit taps + same-value repeats unchanged, window frees", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  try {
    const { host, guest, room } = lobby(rm);
    /* Normal ready/unready/ready tap sequence. */
    guest.say({ type: "ready", ready: true });
    guest.say({ type: "ready", ready: false });
    guest.say({ type: "ready", ready: true });
    assert.strictEqual(room.players[1].ready, true);
    assert.strictEqual(states(host), 3);
    /* Same-value repeats stay silent AND free (63D): 100 repeats
       neither broadcast nor burn the flip budget. */
    for (let i = 0; i < 100; i++) guest.say({ type: "ready", ready: true });
    assert.strictEqual(states(host), 3);
    assert.strictEqual(errors(guest, "ready_rate_limited"), 0);
    assert.strictEqual(room.players[1]._readyToggleHits.length, 3);
    /* Host mute + unmute a seat, repeats free too. */
    const seat = room.players[1].seat;
    host.say({ type: "host_mute", seat, muted: true });
    for (let i = 0; i < 100; i++) {
      host.say({ type: "host_mute", seat, muted: true });
    }
    host.say({ type: "host_mute", seat, muted: false });
    assert.strictEqual(
      count(guest, (m) => m.type === "mic_control"), 2);
    assert.strictEqual(room.players[0]._hostMuteToggleHits.length, 2);
    /* Exhaust ready budget, then age the window out. */
    for (let i = 0; i < 40; i++) {
      guest.say({ type: "ready", ready: i % 2 === 0 });
    }
    assert.ok(errors(guest, "ready_rate_limited") > 0);
    room.players[1]._readyToggleHits =
      room.players[1]._readyToggleHits.map((t) => t - 60001);
    const before = room.players[1].ready;
    guest.say({ type: "ready", ready: !before });
    assert.strictEqual(room.players[1].ready, !before,
      "flip allowed again after the minute window");
  } finally { rm.dispose(); }
});

test("88C ready budget survives reconnect (keyed by seat)", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  try {
    const { guest, code, room } = lobby(rm);
    /* lobby() cleared sent, so read the seat token from the room. */
    const seatToken = room.players[1].token;
    assert.ok(seatToken);
    for (let i = 0; i < 30; i++) {
      guest.say({ type: "ready", ready: i % 2 === 0 });
    }
    assert.strictEqual(room.players[1].ready, false);
    guest.close();
    const back = driveConn(rm, "203.0.113.9");
    back.say({ type: "reconnect", code, token: seatToken, name: "Guest" });
    assert.ok(back.joined(), "reconnect still works");
    back.sent.length = 0;
    back.say({ type: "ready", ready: true });
    assert.strictEqual(errors(back, "ready_rate_limited"), 1,
      "fresh conn does not reset the seat budget");
    assert.strictEqual(room.players[1].ready, false);
  } finally { rm.dispose(); }
});
