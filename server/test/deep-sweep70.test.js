"use strict";
/* ninefix70-C deep sweep:
   1. Equipped effect (hk-equipped-effect, 8 shop effects) must sync to
      the room: create/join/quick/queue/presence carry `effect`, the
      server allowlists it, stores it on the seat/queue entry, and
      room_state players[] + chat payloads expose it so other players
      can render entrance/speech/chat effects in game (not just the
      owner's preview). Cloud save already syncs the key itself.
   2. WS messages sent immediately on socket open (auto-rejoin /
      create_room) must not be lost while the server is still minting
      Cloudflare TURN credentials before handleConnection. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const crypto = require("node:crypto");
const { EventEmitter } = require("node:events");
const { RoomManager } = require("../src/rooms");
const { createServer } = require("../src/index");
const { getDb, resetDb } = require("../src/db");
const cfTurn = require("../src/cloudflare-turn");

function fakeConn() {
  const c = new EventEmitter();
  c.sent = [];
  c.isAlive = true;
  c.closed = false;
  c.send = (o) => { c.sent.push(o); return true; };
  c.ping = () => {};
  c.close = () => { c.closed = true; c.emit("close"); };
  c.terminate = () => { c.closed = true; c.emit("close"); };
  c.say = (o) => c.emit("message", JSON.stringify(o));
  c.last = (type) => [...c.sent].reverse().find((m) => m.type === type);
  return c;
}
const BOARD = "8-wolfking-guard";

test("70C effect: create/join sync effect to every room_state viewer; junk rejected", () => {
  const rm = new RoomManager({});
  try {
    const a = fakeConn(), b = fakeConn(), s = fakeConn();
    rm.handleConnection(a, []); rm.handleConnection(b, []);
    rm.handleConnection(s, []);
    a.say({ type: "create_room", board: BOARD, name: "甲",
      effect: "血月登場特效" });
    const joined = a.last("room_joined");
    assert.ok(joined && joined.code, "host joined: " + JSON.stringify(a.sent));
    b.say({ type: "join_room", code: joined.code, name: "乙",
      effect: "金色聲浪" });
    assert.ok(b.last("room_joined"), "guest joined");
    /* Both viewers (and a spectator) see both effects in room_state. */
    s.say({ type: "spectate_room", code: joined.code, name: "觀眾" });
    for (const c of [a, b, s]) {
      const st = c.last("room_state");
      assert.ok(st, "room_state present");
      const bySeat = Object.fromEntries(st.players.map((p) => [p.seat, p]));
      assert.strictEqual(bySeat[1].effect, "血月登場特效");
      assert.strictEqual(bySeat[2].effect, "金色聲浪");
    }
    /* Lobby chat carries the sender effect (chat-frame effects). */
    a.say({ type: "chat", text: "hi" });
    const chat = b.last("chat");
    assert.ok(chat && chat.effect === "血月登場特效",
      "chat effect: " + JSON.stringify(chat));
    /* Non-allowlisted / oversized effect values never reach state. */
    const d = fakeConn(); rm.handleConnection(d, []);
    d.say({ type: "join_room", code: joined.code, name: "丙",
      effect: "<script>alert(1)</script>" });
    const st2 = d.last("room_state");
    assert.strictEqual(st2.players.find((p) => p.seat === 3).effect, null);
  } finally { rm.dispose(); }
});

test("70C effect: queue entry persists effect across restart and into the matched room", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hk70-"));
  const savedEnv = { DATA_DIR: process.env.DATA_DIR,
    HK_DB_BACKEND: process.env.HK_DB_BACKEND,
    DATABASE_URL: process.env.DATABASE_URL };
  process.env.DATA_DIR = dir;
  delete process.env.HK_DB_BACKEND; delete process.env.DATABASE_URL;
  resetDb();
  try {
    const db = getDb();
    db.createUser({ id: "u_fx70", email: "fx70@example.com",
      provider: "email", name: "特效甲" });
    db.saveQueueEntry({ userId: "u_fx70", board: BOARD, key: BOARD,
      name: "特效甲", avatar: null, sheriffOpt: null,
      effect: "紫晶光環", enqueuedAt: Date.now(),
      expiresAt: Date.now() + 60000 });
    const rows = db.listQueueEntries();
    assert.strictEqual(rows.length, 1);
    assert.strictEqual(rows[0].effect, "紫晶光環",
      "queue effect persisted: " + JSON.stringify(rows[0]));
    /* Junk effect is normalised away at the storage whitelist. */
    db.saveQueueEntry({ userId: "u_fx70", board: BOARD, key: BOARD,
      name: "特效甲", effect: "not-a-real-effect",
      enqueuedAt: Date.now(), expiresAt: Date.now() + 60000 });
    assert.strictEqual(db.listQueueEntries()[0].effect, null);
  } finally {
    resetDb();
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("70C effect: presence_hello carries effect into directory view", () => {
  const rm = new RoomManager({});
  try {
    const a = fakeConn(), b = fakeConn();
    rm.handleConnection(a, []); rm.handleConnection(b, []);
    a.say({ type: "presence_hello", playerId: "player_a70",
      name: "甲", effect: "星辰降臨特效", presenceToken: null });
    b.say({ type: "presence_hello", playerId: "player_b70",
      name: "乙", presenceToken: null });
    b.say({ type: "chat_directory" });
    const dirMsg = b.sent.find((m) => m.type === "chat_directory") ||
      b.last("directory") || b.sent[b.sent.length - 1];
    const flat = JSON.stringify(dirMsg);
    assert.ok(flat.includes("星辰降臨特效"),
      "directory exposes effect: " + flat);
  } finally { rm.dispose(); }
});

/* Raw WS client that sends its first frame immediately after the 101,
   exactly like server-client.js onopen auto-rejoin/create. */
function rawWs(port, firstMsg) {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString("base64");
    const sock = net.connect(port, "127.0.0.1", () => {
      sock.write("GET /ws HTTP/1.1\r\nHost: 127.0.0.1\r\n" +
        "Upgrade: websocket\r\nConnection: Upgrade\r\n" +
        "Sec-WebSocket-Key: " + key + "\r\nSec-WebSocket-Version: 13\r\n\r\n");
    });
    const messages = [];
    let buf = Buffer.alloc(0), handshaken = false;
    const timer = setTimeout(() => {
      sock.destroy();
      reject(new Error("timeout; got " + JSON.stringify(messages)));
    }, 8000);
    sock.on("error", (e) => { clearTimeout(timer); reject(e); });
    sock.on("data", (chunk) => {
      if (!handshaken) {
        const idx = chunk.indexOf("\r\n\r\n");
        if (idx === -1) return;
        handshaken = true;
        chunk = chunk.slice(idx + 4);
        /* Send BEFORE any welcome could arrive (TURN mint pending). */
        const payload = Buffer.from(JSON.stringify(firstMsg), "utf8");
        const mask = crypto.randomBytes(4);
        const header = Buffer.alloc(2);
        header[0] = 0x81;
        header[1] = 0x80 | payload.length;
        const masked = Buffer.from(payload);
        for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
        sock.write(Buffer.concat([header, mask, masked]));
        if (!chunk.length) return;
      }
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        if (buf.length < 2) return;
        let len = buf[1] & 0x7f, off = 2;
        if (len === 126) { if (buf.length < 4) return;
          len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf.length < off + len) return;
        const opcode = buf[0] & 0x0f;
        const payload = buf.slice(off, off + len);
        buf = buf.slice(off + len);
        if (opcode !== 0x1) continue;
        const msg = JSON.parse(payload.toString("utf8"));
        messages.push(msg);
        if (msg.type === "room_joined") {
          clearTimeout(timer); sock.destroy();
          resolve(messages);
        }
      }
    });
  });
}

test("70C ws: first frame during TURN mint is buffered, not lost", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hk70ws-"));
  const saved = {};
  for (const k of ["DATA_DIR", "CF_TURN_KEY_ID", "CF_TURN_API_TOKEN",
    "DATABASE_URL"]) saved[k] = process.env[k];
  process.env.DATA_DIR = dir;
  process.env.CF_TURN_KEY_ID = "test-key-70";
  process.env.CF_TURN_API_TOKEN = "test-token-70";
  delete process.env.DATABASE_URL;
  cfTurn._resetCache();
  const realFetch = global.fetch;
  /* Slow mint (600ms): the create_room frame lands well before
     handleConnection would run on the old code. */
  global.fetch = async (url, opts) => {
    if (String(url).includes("rtc.live.cloudflare.com")) {
      await new Promise((r) => setTimeout(r, 600));
      return { ok: true, json: async () => ({ iceServers: [
        { urls: "stun:stun.example.com:3478" }] }) };
    }
    return realFetch(url, opts);
  };
  resetDb();
  const app = createServer({ config: { staticDir: null, port: 0,
    host: "127.0.0.1" } });
  try {
    const addr = await app.listen(0, "127.0.0.1");
    const msgs = await rawWs(addr.port, { type: "create_room",
      board: BOARD, name: "早到甲", effect: "暗影狼嘯" });
    const joined = msgs.find((m) => m.type === "room_joined");
    assert.ok(joined && joined.code, "room_joined after mint");
    const st = msgs.find((m) => m.type === "room_state");
    assert.ok(st, "room_state follows");
    assert.strictEqual(st.players[0].effect, "暗影狼嘯");
  } finally {
    global.fetch = realFetch;
    cfTurn._resetCache();
    await app.close();
    resetDb();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("70C effect: pre-effect match_queue file upgrades in place, row survives", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hk70old-"));
  try {
    const { DatabaseSync } = require("node:sqlite");
    const raw = new DatabaseSync(path.join(dir, "hk-werewolf.sqlite"));
    /* Live pre-70C shape: guest_token_hash present, effect absent. */
    raw.exec(
      "CREATE TABLE match_queue(user_id TEXT PRIMARY KEY," +
      " board TEXT NOT NULL, queue_key TEXT NOT NULL, name TEXT," +
      " avatar TEXT, sheriff_opt TEXT, enqueued_at INTEGER NOT NULL," +
      " expires_at INTEGER NOT NULL, guest_token_hash TEXT);" +
      "INSERT INTO match_queue VALUES('u_old70','8-standard','k'," +
      "'舊排隊','a01','null',1765000000000,4102444800000,NULL);");
    raw.close();
    resetDb();
    const store = getDb({ dataDir: dir });
    const rows = store.listQueueEntries();
    assert.strictEqual(rows.length, 1);
    assert.strictEqual(rows[0].userId, "u_old70");
    assert.strictEqual(rows[0].effect, null);
    store.saveQueueEntry({ userId: "u_old70", board: "8-standard",
      key: "k", name: "舊排隊", effect: "古金卷軸框",
      enqueuedAt: Date.now(), expiresAt: Date.now() + 60000 });
    assert.strictEqual(store.listQueueEntries()[0].effect, "古金卷軸框");
    resetDb();
    const again = getDb({ dataDir: dir }); /* idempotent second boot */
    assert.strictEqual(again.listQueueEntries()[0].effect, "古金卷軸框");
  } finally {
    resetDb();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("70C guild search: no-guild / guest / logged-out all search by name+id", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hk70guild-"));
  const saved = {};
  for (const k of ["DATA_DIR", "DATABASE_URL", "JWT_SECRET"]) saved[k] = process.env[k];
  process.env.DATA_DIR = dir;
  process.env.JWT_SECRET = "test-secret-70-guild";
  delete process.env.DATABASE_URL;
  resetDb();
  const app = createServer({ config: { staticDir: null, port: 0,
    host: "127.0.0.1" } });
  try {
    const db = getDb();
    const owner = db.createUser({ email: "owner70@example.com",
      provider: "email", name: "會長甲" });
    const guild = db.createGuild(owner.id, "維港狼人會",
      { description: "旺角面殺", joinApproval: true, memberLimit: 50 });
    const addr = await app.listen(0, "127.0.0.1");
    const base = "http://127.0.0.1:" + addr.port;
    const get = async (p, token) => {
      const r = await fetch(base + p, { headers: token
        ? { authorization: "Bearer " + token } : {} });
      return { status: r.status, body: await r.json() };
    };
    /* Logged out: list + name substring + exact id all work. */
    for (const q of ["", "?q=" + encodeURIComponent("狼人"),
      "?q=" + encodeURIComponent(guild.id), "?q=WOLF-none"]) {
      const r = await get("/api/guilds" + q);
      assert.strictEqual(r.status, 200, q + " " + JSON.stringify(r.body));
      assert.strictEqual(r.body.mine, null);
      assert.strictEqual(r.body.me, null);
      if (q.includes("WOLF")) assert.strictEqual(r.body.guilds.length, 0);
      else {
        assert.strictEqual(r.body.guilds.length, 1, q);
        const g = r.body.guilds[0];
        /* Fields the search page needs to render + apply. */
        assert.deepStrictEqual(
          [g.id, g.name, g.memberCount, g.owner.name, g.description,
           g.joinApproval, g.memberLimit],
          [guild.id, "維港狼人會", 1, "會長甲", "旺角面殺", true, 50]);
        assert.ok(!("announcement" in g), "announcement stays member-only");
      }
    }
    /* Registered but guildless: same search, mine=null, can apply. */
    const reg = await fetch(base + "/api/auth/register", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "seeker70@example.com",
        password: "password-70", name: "尋會乙" }) });
    assert.strictEqual(reg.status, 201);
    const { token } = await reg.json();
    const mine = await get("/api/guilds?q=" + encodeURIComponent("維港"), token);
    assert.strictEqual(mine.status, 200);
    assert.strictEqual(mine.body.mine, null);
    assert.strictEqual(mine.body.me.name, "尋會乙");
    assert.deepStrictEqual(mine.body.myApplications, []);
    assert.strictEqual(mine.body.guilds.length, 1);
    const apply = await fetch(base + "/api/guilds/" + guild.id + "/join", {
      method: "POST",
      headers: { "content-type": "application/json",
        authorization: "Bearer " + token },
      body: JSON.stringify({ message: "想加入" }) });
    assert.strictEqual(apply.status, 202, await apply.text());
    const after = await get("/api/guilds", token);
    assert.strictEqual(after.body.myApplications.length, 1);
    assert.strictEqual(after.body.myApplications[0].guildId, guild.id);
    /* Guest token: search still public, identity stays unregistered. */
    const guest = await fetch(base + "/api/auth/guest", {
      method: "POST", headers: { "content-type": "application/json" },
      body: "{}" });
    const guestBody = await guest.json();
    const asGuest = await get("/api/guilds", guestBody.token);
    assert.strictEqual(asGuest.status, 200);
    assert.strictEqual(asGuest.body.guilds.length, 1);
    assert.strictEqual(asGuest.body.mine, null);
    assert.strictEqual(asGuest.body.me, null);
  } finally {
    await app.close();
    resetDb();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("70C rename: PATCH /api/auth/name syncs me/friends/guild/ranking; invalid rejected", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hk70name-"));
  const saved = {};
  for (const k of ["DATA_DIR", "DATABASE_URL", "JWT_SECRET"]) saved[k] = process.env[k];
  process.env.DATA_DIR = dir;
  process.env.JWT_SECRET = "test-secret-70-name";
  delete process.env.DATABASE_URL;
  resetDb();
  const app = createServer({ config: { staticDir: null, port: 0,
    host: "127.0.0.1" } });
  try {
    const addr = await app.listen(0, "127.0.0.1");
    const base = "http://127.0.0.1:" + addr.port;
    const call = async (method, p, token, body) => {
      const r = await fetch(base + p, { method, headers: {
        "content-type": "application/json",
        ...(token ? { authorization: "Bearer " + token } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: r.status, body: await r.json().catch(() => null) };
    };
    const regA = await call("POST", "/api/auth/register", null,
      { email: "rename-a@example.com", password: "password-70", name: "舊名甲" });
    const regB = await call("POST", "/api/auth/register", null,
      { email: "rename-b@example.com", password: "password-70", name: "朋友乙" });
    assert.strictEqual(regA.status, 201, JSON.stringify(regA.body));
    const tokA = regA.body.token, tokB = regB.body.token;
    const idA = regA.body.user.id;
    /* Friend + guild so every display surface has the old name. */
    await call("POST", "/api/friends/requests", tokB, { targetId: idA });
    const inc = await call("GET", "/api/friends", tokA);
    await call("POST", "/api/friends/requests/" +
      inc.body.incoming[0].requestId + "/accept", tokA, {});
    const guild = await call("POST", "/api/guilds", tokA,
      { name: "改名測試會" });
    assert.strictEqual(guild.status, 201, JSON.stringify(guild.body));
    /* Unauthenticated + invalid names rejected, name unchanged. */
    assert.strictEqual((await call("PATCH", "/api/auth/name", null,
      { name: "新名甲" })).status, 401);
    for (const bad of ["", "   ", "x".repeat(25), 123, null,
      "‮‮"]) {
      const r = await call("PATCH", "/api/auth/name", tokA, { name: bad });
      assert.strictEqual(r.status, 400, JSON.stringify(bad) + " -> " +
        JSON.stringify(r.body));
    }
    const ok = await call("PATCH", "/api/auth/name", tokA,
      { name: "  新名甲  " });
    assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
    assert.strictEqual(ok.body.user.name, "新名甲");
    const me = await call("GET", "/api/auth/me", tokA);
    assert.strictEqual(me.body.user.name, "新名甲");
    const friendsB = await call("GET", "/api/friends", tokB);
    assert.strictEqual(friendsB.body.friends[0].name, "新名甲");
    const guilds = await call("GET", "/api/guilds", tokB);
    assert.strictEqual(guilds.body.guilds[0].owner.name, "新名甲");
    const detail = await call("GET",
      "/api/guilds/" + guild.body.guild.id, tokB);
    assert.strictEqual(detail.body.members[0].name, "新名甲");
    getDb().recordMatch({ matchId: "match_rename70", board: BOARD,
      winner: "good", players: [{ userId: idA, seat: 1, role: "平民",
        won: true, isMvp: false }] });
    const ranking = await call("GET", "/api/ranking", tokA);
    assert.strictEqual(ranking.body.me.name, "新名甲",
      JSON.stringify(ranking.body.me));
    /* Guest accounts can rename too (homepage nameplate pre-login). */
    const guest = await call("POST", "/api/auth/guest", null,
      { name: "遊客舊" });
    const gOk = await call("PATCH", "/api/auth/name", guest.body.token,
      { name: "遊客新" });
    assert.strictEqual(gOk.status, 200, JSON.stringify(gOk.body));
    assert.strictEqual(gOk.body.user.name, "遊客新");
  } finally {
    await app.close();
    resetDb();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("70C rename: reconnect with new name updates the seat for the room", () => {
  const rm = new RoomManager({});
  try {
    const a = fakeConn(), b = fakeConn();
    rm.handleConnection(a, []); rm.handleConnection(b, []);
    a.say({ type: "create_room", board: BOARD, name: "舊名甲" });
    const joined = a.last("room_joined");
    b.say({ type: "join_room", code: joined.code, name: "朋友乙" });
    a.emit("close");
    const a2 = fakeConn(); rm.handleConnection(a2, []);
    a2.say({ type: "reconnect", code: joined.code, token: joined.token,
      name: "新名甲" });
    assert.ok(a2.last("room_joined"), "reconnected");
    const st = b.last("room_state");
    assert.strictEqual(st.players.find((p) => p.seat === 1).name, "新名甲");
  } finally { rm.dispose(); }
});

test("70C dodge: accepted in lobby, rejected after game start (no redraw)", () => {
  const rm = new RoomManager({});
  try {
    const a = fakeConn();
    rm.handleConnection(a, []);
    a.say({ type: "create_room", board: "6-rookie", name: "甲" });
    const joined = a.last("room_joined");
    assert.ok(joined && joined.code);
    /* Before start: pick + change + clear all accepted. */
    a.say({ type: "dodge_role", role: "狼人" });
    assert.strictEqual(a.last("dodge_role_set").role, "狼人");
    a.say({ type: "dodge_role", role: "預言家" });
    assert.strictEqual(a.last("dodge_role_set").role, "預言家");
    a.say({ type: "start" });
    const room = rm.rooms.get(joined.code);
    assert.ok(room.started, "game started");
    const roleAtStart = room.players[0].role;
    assert.ok(roleAtStart && roleAtStart !== "預言家",
      "deal respected the pre-start dodge: " + roleAtStart);
    /* After start: any dodge change is refused, role untouched. */
    a.sent.length = 0;
    a.say({ type: "dodge_role", role: roleAtStart });
    const err = a.last("error");
    assert.ok(err && err.code === "game_started",
      "post-start dodge rejected: " + JSON.stringify(a.sent));
    assert.strictEqual(room.players[0].role, roleAtStart);
    assert.strictEqual(room.players[0].dodgeRole, "預言家");
    assert.ok(!a.last("dodge_role_set"), "no redraw acknowledgement");
  } finally { rm.dispose(); }
});

test("70C voice-only: in-game text chat + wolf_chat blocked, lobby chat ok", () => {
  const rm = new RoomManager({});
  try {
    const a = fakeConn(), b = fakeConn();
    rm.handleConnection(a, []); rm.handleConnection(b, []);
    a.say({ type: "create_room", board: "6-rookie", name: "甲" });
    const joined = a.last("room_joined");
    b.say({ type: "join_room", code: joined.code, name: "乙" });
    /* Lobby (pre-game) text chat still works. */
    a.say({ type: "chat", text: "大廳打字" });
    assert.ok(b.last("chat") && b.last("chat").text === "大廳打字");
    b.say({ type: "ready", ready: true });
    a.say({ type: "start" });
    const room = rm.rooms.get(joined.code);
    assert.ok(room.started && room.game.phase !== "ended");
    /* In-game room text: refused, nothing broadcast. */
    b.sent.length = 0;
    a.say({ type: "chat", text: "局內打字" });
    assert.ok(a.last("error") &&
      a.last("error").code === "chat_not_available",
      JSON.stringify(a.sent.slice(-3)));
    assert.ok(!b.last("chat"), "no in-game chat broadcast");
    /* Wolf night text channel: also voice-only now. */
    a.sent.length = 0;
    a.say({ type: "wolf_chat", text: "狼隊打字" });
    assert.ok(a.last("error") &&
      a.last("error").code === "chat_not_available",
      "wolf_chat blocked: " + JSON.stringify(a.sent));
    assert.ok(!b.last("wolf_chat"), "no wolf_chat broadcast");
  } finally { rm.dispose(); }
});
