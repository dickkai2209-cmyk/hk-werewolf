"use strict";
/* ninefix91-C server deep-sweep regression: host kick + alt
   rejoin churn fanned player_kicked + a full broadcastState
   (fresh stateFor per recipient) on the kick and presence +
   broadcastState again on the rejoin, bounded only by the
   per-conn raw-frame budget — and the alt conn is fresh every
   cycle, so even that reset. Probe (12P lobby + 20 resident
   spectators, real wrapConnForRooms facade + RoomManager):
   300 cycles, all 300 kicks + rejoins accepted, 0 errors =
   600 room_state + 300 player_kicked to every resident,
   18,600 resident room_state sends, ~64.3 MiB egress. Fix:
   30 successful kicks/min/host seat (88C toggle bound; a
   lobby has at most 11 seats to clean), counted on the seat
   after validation. After: 30 kicks + 30 rejoins, 270
   kick_rate_limited, 60 room_state per resident, 1,860
   resident sends, ~6.4 MiB for the same 300 attempts. */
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
const states = (c) => ofType(c, "room_state");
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
const seatOf = (room, c) =>
  room.players.find((p) => p.conn === c.facade).seat;

test("91C kick+rejoin churn bounded at 30 kicks/min/host seat", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  try {
    const { host, players, spec, code, room } = lobby(rm);
    let alt = players[11], kicks = 0, rejoins = 0;
    for (let i = 0; i < 300; i++) {
      host.say({ type: "kick_player", seat: seatOf(room, alt) });
      if (!ofType(alt, "kicked").length) continue; /* limited */
      kicks++;
      alt = drive(rm, "192.0.2.99");
      alt.say({ type: "join_room", code, name: "Alt" });
      if (alt.joined()) rejoins++;
    }
    assert.strictEqual(kicks, 30, "only the 30/min budget kicks land");
    assert.strictEqual(rejoins, 30, "every kicked alt could rejoin");
    assert.strictEqual(errors(host, "kick_rate_limited").length, 270);
    assert.strictEqual(states(players[1]).length, 60,
      "resident player: 60 room_state (was 600)");
    assert.strictEqual(ofType(players[1], "player_kicked").length, 30);
    assert.strictEqual(states(spec).length, 60,
      "resident spectator no longer flooded either");
    assert.strictEqual(room.players.length, 12,
      "limited kicks leave the target seated, room truthful");
    assert.strictEqual(seatOf(room, alt), 12);
  } finally { rm.dispose(); }
});

test("91C legit lobby cleaning kicks stay immediate", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  try {
    const { host, players, room } = lobby(rm, 6);
    for (const victim of [players[5], players[4], players[3]]) {
      host.say({ type: "kick_player", seat: seatOf(room, victim) });
      assert.strictEqual(ofType(victim, "kicked").length, 1);
    }
    assert.strictEqual(errors(host, "kick_rate_limited").length, 0);
    assert.deepStrictEqual(room.players.map((p) => p.seat), [1, 2, 3],
      "seats reseated contiguously after kicks");
    assert.strictEqual(states(players[1]).pop().players.length, 3,
      "residents see the cleaned lobby at once");
  } finally { rm.dispose(); }
});

test("91C invalid kick taps do not burn the budget", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  try {
    const { host, players, spec, room } = lobby(rm, 4);
    for (let i = 0; i < 50; i++) {
      host.say({ type: "kick_player", seat: 99 }); /* bad_target */
      host.say({ type: "kick_player", seat: 1 }); /* cannot_kick_self */
      players[1].say({ type: "kick_player", seat: 3 }); /* host_only */
      spec.say({ type: "kick_player", seat: 3 }); /* spectator_only */
    }
    host.say({ type: "kick_player", seat: seatOf(room, players[3]) });
    assert.strictEqual(ofType(players[3], "kicked").length, 1,
      "legit kick still lands after 200 invalid taps");
    assert.strictEqual(errors(host, "kick_rate_limited").length, 0);
    assert.strictEqual(room.players[0]._kickHits.length, 1,
      "only the successful kick counted");
  } finally { rm.dispose(); }
});

test("91C budget is per host seat and expires with the window", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  try {
    const a = lobby(rm);
    let alt = a.players[11];
    for (let i = 0; i < 31; i++) {
      a.host.say({ type: "kick_player", seat: seatOf(a.room, alt) });
      if (!ofType(alt, "kicked").length) break;
      alt = drive(rm, "192.0.2.99");
      alt.say({ type: "join_room", code: a.code, name: "Alt" });
    }
    assert.strictEqual(errors(a.host, "kick_rate_limited").length, 1,
      "host A exhausted");
    /* A different room's host has its own budget. */
    const b = lobby(rm, 3);
    b.host.say({ type: "kick_player", seat: seatOf(b.room, b.players[2]) });
    assert.strictEqual(ofType(b.players[2], "kicked").length, 1,
      "host B unaffected by host A churn");
    /* Window expiry: backdate host A's hits, kick lands again. */
    a.room.players[0]._kickHits =
      a.room.players[0]._kickHits.map((t) => t - 61000);
    a.host.say({ type: "kick_player", seat: seatOf(a.room, alt) });
    assert.strictEqual(ofType(alt, "kicked").length, 1,
      "kick works again after the minute window");
  } finally { rm.dispose(); }
});
