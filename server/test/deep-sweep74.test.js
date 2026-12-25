"use strict";
/* ninefix74-C deep sweep: presence rate limits (DM 500ms, guild
   700ms, room_invite + invite_decline 10/min) lived on the per-conn
   presence object, so N conns hello'd as the same playerId (binding
   token in hand) multiplied every limit by N — probe: 20 conns =
   20 instant DMs + 20 guild posts, zero rate-limited. Limits are
   now shared per identity (verified userId, else playerId) across
   conns; other identities keep their own budget. */
const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("node:events");
const { RoomManager } = require("../src/rooms");

function fakeConn() {
  const c = new EventEmitter();
  c.sent = []; c.isAlive = true; c.closed = false;
  c.send = (o) => { c.sent.push(o); return true; };
  c.ping = () => {};
  c.close = () => { c.closed = true; c.emit("close"); };
  c.terminate = c.close;
  c.say = (o) => c.emit("message", JSON.stringify(o));
  c.last = (t) => [...c.sent].reverse().find((m) => m.type === t);
  c.errors = (code) => c.sent.filter((m) => m.type === "error" &&
    m.code === code).length;
  return c;
}
/* Hello the same identity on n conns (first mints the binding). */
function helloMany(rm, n, pid, extra) {
  const conns = [];
  let token = null;
  for (let i = 0; i < n; i++) {
    const c = fakeConn(); conns.push(c);
    rm.handleConnection(c, []);
    c.say(Object.assign({ type: "presence_hello", playerId: pid,
      name: "P", presenceToken: token }, extra || {}));
    const ok = c.last("presence_ok");
    assert.ok(ok, "hello " + i + " accepted");
    token = ok.presenceToken || token;
  }
  return conns;
}

test("74C DM + guild chat limits are per identity, not per conn", () => {
  const rm = new RoomManager({});
  const victim = fakeConn(); rm.handleConnection(victim, []);
  victim.say({ type: "presence_hello", playerId: "victim1",
    name: "V", presenceToken: null });
  const conns = helloMany(rm, 20, "attacker1", { guildId: "guild1" });
  for (const c of conns) {
    c.say({ type: "player_chat", toPlayerId: "victim1", text: "spam" });
  }
  assert.strictEqual(
    victim.sent.filter((m) => m.type === "player_chat").length, 1,
    "only the first DM of the burst is delivered");
  assert.strictEqual(conns.reduce((s, c) =>
    s + c.errors("chat_rate_limited"), 0), 19);
  for (const c of conns) c.say({ type: "guild_chat", text: "gspam" });
  assert.strictEqual((rm.guildChat.get("guild1") || []).length, 1,
    "only the first guild post of the burst lands");
  /* A different identity is unaffected, and the same identity can
     post again once the window passes (backdate the shared state
     instead of sleeping). */
  victim.say({ type: "player_chat", toPlayerId: "attacker1",
    text: "hi" });
  assert.ok(victim.last("player_chat_sent"), "victim budget separate");
  const st = rm.presenceRates.get("p:attacker1");
  st.lastPlayerChatAt -= 1000; st.lastGuildChatAt -= 1000;
  conns[5].say({ type: "player_chat", toPlayerId: "victim1",
    text: "again" });
  assert.ok(conns[5].last("player_chat_sent"),
    "legit DM after the window still works on any conn");
  conns[6].say({ type: "guild_chat", text: "again" });
  assert.strictEqual((rm.guildChat.get("guild1") || []).length, 2);
  rm.dispose();
});

test("74C room_invite + invite_decline limits are per identity", () => {
  const rm = new RoomManager({});
  const victim = fakeConn(); rm.handleConnection(victim, []);
  victim.say({ type: "presence_hello", playerId: "victim1",
    name: "V", presenceToken: null });
  /* Same identity seated in 12 rooms on 12 conns inviting the
     victim: 10/min total, not 10 per conn. */
  const conns = helloMany(rm, 12, "attacker1");
  for (const c of conns) {
    c.say({ type: "create_room", board: "6-rookie", name: "A" });
    c.say({ type: "room_invite", toPlayerId: "victim1" });
  }
  assert.strictEqual(conns.filter((c) =>
    c.last("invite_sent")).length, 10, "10 invites total");
  assert.strictEqual(conns.reduce((s, c) =>
    s + c.errors("invite_rate_limited"), 0), 2);
  /* Declines share the identity budget the same way: 12 pending
     invites to the attacker, declined from 12 conns. */
  for (let i = 0; i < 12; i++) {
    rm.createRoomInvite({ fromId: "host" + i, fromName: "H",
      toId: "attacker1", code: "ABC123", board: "6-rookie" });
  }
  conns.forEach((c, i) =>
    c.say({ type: "invite_decline", toPlayerId: "host" + i }));
  assert.strictEqual(conns.reduce((s, c) =>
    s + c.errors("invite_rate_limited"), 0), 4,
    "10 declines pass, last 2 limited (2 invite errors + 2 decline)");
  rm.dispose();
});

test("74C presenceRates map is bounded under identity minting", () => {
  const rm = new RoomManager({});
  const stale = Date.now() - 120000;
  for (let i = 0; i < 10050; i++) {
    rm.presenceRates.set("p:fill" + i, { lastGuildChatAt: stale,
      lastPlayerChatAt: stale, invites: [], declines: [] });
  }
  const c = fakeConn(); rm.handleConnection(c, []);
  c.say({ type: "presence_hello", playerId: "newcomer1", name: "N",
    presenceToken: null });
  c.say({ type: "player_chat", toPlayerId: "victim1", text: "hi" });
  assert.ok(c.last("player_chat_sent"), "new identity still served");
  assert.ok(rm.presenceRates.size <= 10000,
    "map bounded, got " + rm.presenceRates.size);
  rm.dispose();
});
