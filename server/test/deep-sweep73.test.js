"use strict";
/* ninefix73-C deep sweep: chat_history / guild_chat_history had no
   per-conn rate limit. Each reply carries up to 100 DM messages
   (~43KB) or 50 guild messages + a presence scan, so at the
   3000/10s dispatch cap one conn could pull ~13MB/s egress.
   Bound both to a shared 120/min/conn (same as directory, 68C);
   the frontend only fetches history when a conversation opens. */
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
  return c;
}

test("73C history flood is bounded per conn (DM + guild shared)", () => {
  const rm = new RoomManager({});
  try {
    const a = fakeConn(), b = fakeConn();
    rm.handleConnection(a, []); rm.handleConnection(b, []);
    a.say({ type: "presence_hello", playerId: "alice001",
      name: "甲", presenceToken: null });
    b.say({ type: "presence_hello", playerId: "bob00001",
      name: "乙", presenceToken: null });
    const key = rm.chatPairKey("alice001", "bob00001");
    rm.playerChat.set(key, Array.from({ length: 100 }, (_, i) => ({
      id: "dm" + i, from: "bob00001", to: "alice001", fromName: "乙",
      fromAvatar: null, fromEffect: null,
      text: "x".repeat(300), ts: Date.now() - i, read: false })));
    a.sent.length = 0;
    for (let i = 0; i < 500; i++)
      a.say({ type: "chat_history", toPlayerId: "bob00001" });
    const hist = a.sent.filter((m) => m.type === "chat_history");
    const limited = a.sent.filter(
      (m) => m.type === "error" && m.code === "history_rate_limited");
    assert.strictEqual(hist.length, 120,
      "only 120 history replies per minute: " + hist.length);
    assert.strictEqual(limited.length, 380);
    assert.strictEqual(hist[0].messages.length, 100);
    /* Guild history shares the same budget — already exhausted. */
    a.sent.length = 0;
    a.say({ type: "guild_chat_history" });
    assert.ok(a.sent.some((m) => m.code === "history_rate_limited"),
      "guild history shares the bound: " + JSON.stringify(a.sent));
    /* A different conn is unaffected. */
    b.sent.length = 0;
    b.say({ type: "chat_history", toPlayerId: "alice001" });
    assert.ok(b.last("chat_history"), "other conn still served");
  } finally { rm.dispose(); }
});

test("73C legit history still works (DM marks read, guild history)", () => {
  const rm = new RoomManager({});
  try {
    const a = fakeConn(), b = fakeConn();
    rm.handleConnection(a, []); rm.handleConnection(b, []);
    /* No resolveGuild in unit config: claimed guild kept (legacy). */
    a.say({ type: "presence_hello", playerId: "alice001", name: "甲",
      presenceToken: null, guildId: "g1", guildName: "公會" });
    b.say({ type: "presence_hello", playerId: "bob00001",
      name: "乙", presenceToken: null });
    b.say({ type: "player_chat", toPlayerId: "alice001", text: "你好" });
    a.say({ type: "chat_history", toPlayerId: "bob00001" });
    const hist = a.last("chat_history");
    assert.ok(hist && hist.messages.length === 1 &&
      hist.messages[0].text === "你好" && hist.messages[0].read === true,
      "DM history + read marking: " + JSON.stringify(hist));
    a.say({ type: "guild_chat", text: "公會好" });
    a.say({ type: "guild_chat_history" });
    const gh = a.last("guild_chat_history");
    assert.ok(gh && gh.messages.length === 1 &&
      gh.messages[0].text === "公會好",
      "guild history: " + JSON.stringify(gh));
  } finally { rm.dispose(); }
});
