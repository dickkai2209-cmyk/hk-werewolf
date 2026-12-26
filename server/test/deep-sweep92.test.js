"use strict";
/* ninefix92-C server deep-sweep regression: voice broadcast kinds
   (mute/speaking/ready/leave) shared the targeted signalling cap
   of 600/10s/seat, but each broadcast fans out to every player +
   spectator. Probe (12P lobby + 20 resident spectators, real
   wrapConnForRooms facade + RoomManager): one seat alternating
   speaking x600 = 600 voice relays to every resident, 18,600
   resident relays, ~2.0 MiB per 10s window sustained
   indefinitely (ready/leave/mute the same, 1.5-1.8 MiB), and
   the shared budget then starved the seat's own targeted ICE.
   Fix: broadcast kinds get their own 120/10s/seat budget
   (legit speaking analyser tick is 150ms change-only, <=67/10s;
   mute/ready/leave are human actions), counted on the seat
   before mutating mic state, validation before counting.
   Targeted offer/answer/ice keep 600/10s. After: 120 relays
   per resident, 480 voice_rate_limited, 3,720 resident relays,
   ~0.4 MiB, ICE after the flood delivered. */
const test = require("node:test");
const assert = require("node:assert");
const { RoomManager } = require("../src/rooms");
const { wrapConnForRooms } = require("../src/index");

function drive(rm, ip) {
  const c = { sent: [], closed: false, handlers: {},
    send(o) { c.sent.push(o); return true; },
    on(e, cb) { (c.handlers[e] = c.handlers[e] || []).push(cb); return c; },
    removeListener() { return c; },
    close() { if (c.closed) return; c.closed = true;
      for (const cb of (c.handlers.close || [])) cb(); },
    ping() {}, terminate() { c.close(); } };
  c.facade = wrapConnForRooms(c, [], rm, 0, ip);
  rm.handleConnection(c.facade, []);
  c.say = (msg) => { for (const cb of (c.handlers.message || []))
    cb(JSON.stringify(msg)); };
  c.joined = () => c.sent.find((m) => m.type === "room_joined");
  return c;
}
const ofType = (c, t) => c.sent.filter((m) => m.type === t);
const voice = (c, kind) => ofType(c, "voice")
  .filter((m) => !kind || m.kind === kind);
const errors = (c, code) => ofType(c, "error")
  .filter((m) => m.code === code);

function lobby(rm, humans) {
  const host = drive(rm, "203.0.113.1");
  host.say({ type: "create_room", board: "12-standard", name: "Host",
    public: true });
  const code = host.joined().code;
  const players = [host];
  for (let i = 2; i <= (humans || 12); i++) {
    const c = drive(rm, "203.0.113." + i);
    c.say({ type: "join_room", code, name: "P" + i });
    players.push(c);
  }
  const spec = drive(rm, "198.51.100.1");
  spec.say({ type: "spectate_room", code, name: "Spec" });
  for (const c of [...players, spec]) c.sent.length = 0;
  return { host, players, spec, code, room: rm.rooms.get(code) };
}

test("92C voice broadcast flood bounded at 120/10s/seat", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  try {
    const { players, spec, room } = lobby(rm);
    const atk = players[11];
    for (let i = 0; i < 600; i++) {
      atk.say({ type: "voice", kind: "speaking", speaking: i % 2 === 0 });
    }
    assert.strictEqual(voice(players[1], "speaking").length, 120,
      "resident player: 120 relays (was 600)");
    assert.strictEqual(voice(spec, "speaking").length, 120,
      "resident spectator no longer flooded either");
    assert.strictEqual(errors(atk, "voice_rate_limited").length, 480);
    /* Limited toggles changed nothing: seat state still equals the
       last relay the room saw (120th toggle, speaking=false). */
    const last = voice(players[1], "speaking").pop();
    assert.strictEqual(room.players[11].speaking, last.speaking,
      "speaking lamp never stale against stateFor");
    /* ready/leave/mute share the same broadcast budget. */
    atk.say({ type: "voice", kind: "ready" });
    atk.say({ type: "voice", kind: "leave" });
    assert.strictEqual(voice(players[1], "ready").length, 0);
    assert.strictEqual(voice(players[1], "leave").length, 0);
    /* The flood no longer starves the seat's own targeted ICE. */
    atk.say({ type: "voice", kind: "ice", toSeat: 2,
      data: { candidate: "x" } });
    assert.strictEqual(voice(players[1], "ice").length, 1,
      "targeted ICE delivered right after broadcast flood");
  } finally { rm.dispose(); }
});

test("92C legit voice rates stay immediate, budgets separate", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  try {
    const { players, room } = lobby(rm, 4);
    const me = players[3];
    /* Speaking analyser worst case: 150ms tick, change-only,
       sustained for a full 10s window = 67 toggles. */
    for (let i = 0; i < 67; i++) {
      me.say({ type: "voice", kind: "speaking", speaking: i % 2 === 0 });
    }
    assert.strictEqual(voice(players[1], "speaking").length, 67,
      "every legit speaking toggle relayed");
    me.say({ type: "voice", kind: "mute", muted: true });
    me.say({ type: "voice", kind: "ready" });
    me.say({ type: "voice", kind: "leave" });
    assert.strictEqual(voice(players[1], "mute").length, 1);
    assert.strictEqual(voice(players[1], "ready").length, 1);
    assert.strictEqual(voice(players[1], "leave").length, 1);
    assert.strictEqual(errors(me, "voice_rate_limited").length, 0);
    /* A targeted ICE burst (mesh join) must not block the
       speaking lamp: separate budgets. */
    for (let i = 0; i < 300; i++) {
      me.say({ type: "voice", kind: "ice", toSeat: 2,
        data: { candidate: "c" + i } });
    }
    me.say({ type: "voice", kind: "speaking", speaking: true });
    assert.strictEqual(voice(players[1], "ice").length, 300);
    assert.strictEqual(voice(players[1], "speaking").length, 68,
      "speaking still relayed after ICE burst");
    assert.strictEqual(room.players[3].speaking, true);
  } finally { rm.dispose(); }
});

test("92C invalid voice frames do not burn either budget", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  try {
    const { players, room } = lobby(rm, 4);
    const me = players[3];
    const mutedBefore = !!room.players[3].muted;
    for (let i = 0; i < 200; i++) {
      me.say({ type: "voice", kind: "bogus" });
      me.say({ type: "voice", kind: "mute", muted: !mutedBefore,
        data: "x".repeat(40000) }); /* oversized: no flip, no relay */
      me.say({ type: "voice", kind: "ice", toSeat: 99,
        data: { candidate: "x" } }); /* bad target */
    }
    assert.strictEqual(!!room.players[3].muted, mutedBefore,
      "oversized mute frame does not flip mic state");
    assert.strictEqual(voice(players[1]).length, 0,
      "nothing invalid was relayed");
    me.say({ type: "voice", kind: "speaking", speaking: true });
    me.say({ type: "voice", kind: "ice", toSeat: 2,
      data: { candidate: "x" } });
    assert.strictEqual(voice(players[1], "speaking").length, 1,
      "legit speaking still lands after 600 invalid frames");
    assert.strictEqual(voice(players[1], "ice").length, 1,
      "legit ICE still lands after 600 invalid frames");
    assert.strictEqual(errors(me, "voice_rate_limited").length, 0);
    assert.strictEqual(room.players[3]._voiceBroadcastHits.length, 1,
      "only the successful broadcast counted");
    assert.strictEqual(room.players[3]._voiceHits.length, 1,
      "only the successful targeted frame counted");
  } finally { rm.dispose(); }
});

test("92C budget is per seat and expires with the window", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  try {
    const { players, room } = lobby(rm, 4);
    const a = players[3], b = players[2];
    for (let i = 0; i < 121; i++) {
      a.say({ type: "voice", kind: "ready" });
    }
    assert.strictEqual(errors(a, "voice_rate_limited").length, 1,
      "seat A exhausted its broadcast budget");
    b.say({ type: "voice", kind: "speaking", speaking: true });
    assert.strictEqual(
      voice(players[1], "speaking").filter((m) => m.fromSeat === 3)
        .length, 1, "seat B unaffected by seat A flood");
    /* Window expiry: backdate seat A's hits, relay lands again. */
    room.players[3]._voiceBroadcastHits =
      room.players[3]._voiceBroadcastHits.map((t) => t - 11000);
    a.say({ type: "voice", kind: "ready" });
    assert.strictEqual(
      voice(players[1], "ready").filter((m) => m.fromSeat === 4)
        .length, 121, "broadcast works again after the 10s window");
  } finally { rm.dispose(); }
});
