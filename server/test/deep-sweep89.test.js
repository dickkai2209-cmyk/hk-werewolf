"use strict";
/* ninefix89-C server deep-sweep regression: spectator join/leave
   churn fanned a full broadcastState to the whole room on every
   successful spectate bind AND every spectator close, just to
   move the cosmetic spectators count (no frontend reads it; the
   joining spectator already gets its own state directly).
   Successes were not rate-limited (68C bounds failed lookups
   only), so one IP with the room code could cycle
   spectate -> close on fresh conns unboundedly. Probe (12
   players + 20 resident spectators): 600 cycles = 1,200
   room_state to every resident, 38,400 resident sends, ~135 MiB
   egress, 0 limited. Fix: coalesce spectator-count broadcasts
   per room (1s leading + trailing, final count preserved);
   nobody is refused, so venue-NAT spectators are unaffected. */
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
const states = (c) => c.sent.filter((m) => m.type === "room_state");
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
  for (const c of [host, guest, spec]) c.sent.length = 0;
  return { host, guest, spec, code, room: rm.rooms.get(code) };
}

test("89C spectator churn coalesced to one broadcast per window", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0,
    spectatorBroadcastMs: 60000 });
  try {
    const { host, guest, spec, code, room } = lobby(rm);
    /* lobby()'s resident spectator already used the leading edge;
       age it out so the churn burst gets exactly one leading
       broadcast, then everything else must coalesce. */
    room._spectatorBroadcastAt = 0;
    let joined = 0;
    for (let i = 0; i < 300; i++) {
      const a = driveConn(rm, "192.0.2.99");
      a.say({ type: "spectate_room", code, name: "Churn" });
      if (a.joined()) joined++;
      a.close();
    }
    assert.strictEqual(joined, 300, "nobody is refused spectating");
    assert.strictEqual(states(host).length, 1,
      "300 join+close cycles = 1 room_state to residents (was 600)");
    assert.strictEqual(states(guest).length, 1);
    assert.strictEqual(states(spec).length, 1,
      "resident spectators no longer flooded either");
    assert.strictEqual(room.spectators.length, 1,
      "churn spectators all left; resident remains");
  } finally { rm.dispose(); }
});

test("89C trailing broadcast carries the final spectator count", async () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0,
    spectatorBroadcastMs: 40 });
  try {
    const { host, code, room } = lobby(rm);
    await sleep(60); /* let the resident join's window expire */
    host.sent.length = 0;
    const s2 = driveConn(rm, "203.0.113.4");
    s2.say({ type: "spectate_room", code, name: "S2" });
    assert.strictEqual(states(host).length, 1, "leading edge immediate");
    assert.strictEqual(states(host)[0].spectators, 2);
    host.sent.length = 0;
    const s3 = driveConn(rm, "203.0.113.5");
    s3.say({ type: "spectate_room", code, name: "S3" });
    /* The joining spectator still gets its own state at once. */
    assert.strictEqual(states(s3).pop().spectators, 3);
    s2.close();
    assert.strictEqual(states(host).length, 0,
      "join+leave inside the window coalesce, no fan-out yet");
    await sleep(70);
    assert.strictEqual(states(host).length, 1,
      "exactly one trailing broadcast");
    assert.strictEqual(states(host)[0].spectators, 2,
      "trailing count is the final truth (resident + S3)");
    assert.strictEqual(room.spectators.length, 2);
  } finally { rm.dispose(); }
});

test("89C legit spectate/leave + player broadcasts unchanged", async () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0,
    spectatorBroadcastMs: 40 });
  try {
    const { host, guest, spec, room } = lobby(rm);
    await sleep(60);
    host.sent.length = 0;
    spec.close();
    assert.strictEqual(states(host).length, 1,
      "a lone spectator leave still broadcasts immediately");
    assert.strictEqual(states(host)[0].spectators, 0);
    /* Player-driven broadcasts are not coalesced: a ready flip
       inside a spectator window still lands at once. */
    const s2 = driveConn(rm, "203.0.113.6");
    s2.say({ type: "spectate_room", code: room.code, name: "S2" });
    host.sent.length = 0;
    guest.say({ type: "ready", ready: true });
    assert.strictEqual(states(host).length, 1);
    assert.strictEqual(room.players[1].ready, true);
  } finally { rm.dispose(); }
});

test("89C pending trailing broadcast dies with dispose", async () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0,
    spectatorBroadcastMs: 40 });
  const { host, code } = lobby(rm);
  await sleep(60);
  const s2 = driveConn(rm, "203.0.113.7");
  s2.say({ type: "spectate_room", code, name: "S2" }); /* leading */
  const s3 = driveConn(rm, "203.0.113.8");
  s3.say({ type: "spectate_room", code, name: "S3" }); /* trailing pending */
  host.sent.length = 0;
  rm.dispose();
  await sleep(70);
  assert.strictEqual(states(host).length, 0,
    "no broadcast after dispose");
});
