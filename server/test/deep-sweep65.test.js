"use strict";
/* ninefix65-C server deep-sweep regressions (base live ninefix64
   commit 112b7f6): XFF spoofing, admin brute-force, spectator TURN,
   login parallel rate bypass, presence-binding eviction, seated
   queue reclaim, invite_decline spam, mid-game public chat, voice
   speaking/data, lobby host transfer, guild presence re-verify,
   OAuth provider-link split + parallel first login, atomic guest
   upgrade, IAP cross-account double grant, WS fragment/ping flood,
   room creation bounds, guild memberLimit race. */
const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const { EventEmitter } = require("events");
const { RoomManager } = require("../src/rooms");
const { WsConnection } = require("../src/ws");
const { createServer, clientIp, wrapConnForRooms } = require("../src/index");
const { getDb, resetDb } = require("../src/db");
const oauth = require("../src/oauth")._internals;

function mkRm(config) {
  const rm = new RoomManager(config || {});
  const mkConn = () => {
    const c = { sent: [], send(o) { c.sent.push(o); return true; },
      close() {}, terminate() {}, ping() {}, on() { return c; } };
    return c;
  };
  const ctxFor = (conn, extra) => Object.assign({ conn,
    err: (code) => conn.send({ type: "error", code }),
    room: null, me: null, bind() {}, bindSpectator() {}, setRoom() {} },
    extra || {});
  return { rm, mkConn, ctxFor };
}
function freshDb() { resetDb(); return getDb({ backend: "memory" }); }

test("65C XFF: last entry wins, forged left entries ignored", () => {
  const cfg = { trustProxy: true };
  const req = (xff) => ({ headers: { "x-forwarded-for": xff },
    socket: { remoteAddress: "10.0.0.1" } });
  assert.strictEqual(clientIp(cfg, req("1.2.3.4, 203.0.113.9")),
    "203.0.113.9");
  assert.strictEqual(clientIp(cfg, req("203.0.113.9")), "203.0.113.9");
  assert.strictEqual(clientIp(cfg, req("1.2.3.4, junk")), "10.0.0.1");
  assert.strictEqual(clientIp({ trustProxy: false }, req("1.2.3.4")),
    "10.0.0.1");
});

test("65C spectator room_joined carries no TURN credential", () => {
  const sent = [];
  const conn = { sent, send(o) { sent.push(o); return true; },
    on() { return conn; }, ping() {}, close() {}, terminate() {} };
  const ice = [{ urls: "stun:stun.example:19302" },
    { urls: ["turn:turn.example:3478"], username: "u", credential: "c" }];
  const facade = wrapConnForRooms(conn, ice, { connRoom: new Map() },
    0, "127.0.0.1");
  facade.send({ type: "room_joined", code: "ABC123", spectator: true });
  assert.deepStrictEqual(sent[0].iceServers,
    [{ urls: "stun:stun.example:19302" }]);
  facade.send({ type: "room_joined", code: "ABC123", seat: 1 });
  assert.strictEqual(sent[1].iceServers.length, 2, "player keeps TURN");
});

test("65C presence binding is never evicted by minting new ids", () => {
  const { rm, mkConn, ctxFor } = mkRm();
  const victim = mkConn();
  rm.dispatch({ type: "presence_hello", playerId: "victim01",
    name: "V", presenceToken: null }, ctxFor(victim));
  const token = victim.sent.find((m) => m.type === "presence_ok")
    .presenceToken;
  assert.ok(token);
  /* Fill the binding table to capacity with fresh ids. */
  for (let i = rm.presenceBindings.size; i < 20000; i++) {
    rm.presenceBindings.set("filler" + i,
      { hash: "x".repeat(64), userId: null, updatedAt: Date.now() });
  }
  const attacker = mkConn();
  rm.dispatch({ type: "presence_hello", playerId: "brandnew1",
    name: "A", presenceToken: null }, ctxFor(attacker));
  assert.ok(attacker.sent.some((m) => m.code === "presence_capacity"),
    "new binding fails closed at capacity");
  assert.ok(rm.presenceBindings.has("victim01"),
    "victim binding not evicted");
  const claim = mkConn();
  rm.dispatch({ type: "presence_hello", playerId: "victim01",
    name: "V", presenceToken: null }, ctxFor(claim));
  assert.ok(claim.sent.some((m) => m.code === "presence_id_taken"),
    "victim id still protected");
  rm.dispose();
});

test("65C seated conn cannot reclaim queue entry into a second room", () => {
  const { rm, mkConn, ctxFor } = mkRm();
  const created = rm.createRoom("6-rookie", "甲", null, true, null,
    null, "u_seated");
  const conn = mkConn();
  const me = created.room.players[0];
  me.conn = conn; me.connected = true;
  /* Dormant restored entry for the same account. */
  rm.matchQueue.push({ conn: null, bind: null, board: "6-rookie",
    key: rm.queueKey("6-rookie", null), name: "甲", avatar: null,
    userId: "u_seated", guestTokenHash: null, guestQueueToken: null,
    sheriffOpt: null, enqueuedAt: Date.now(),
    expiresAt: Date.now() + 60000, timer: null, restored: true });
  rm.config.resolveUserId = () => "u_seated";
  let bound = false;
  const ctx = ctxFor(conn, { room: created.room, me,
    bind() { bound = true; } });
  rm.dispatch({ type: "queue_status", authToken: "x" }, ctx);
  assert.strictEqual(bound, false, "no second bind while seated");
  assert.ok(conn.sent.some((m) => m.type === "queue_counts"));
  rm.dispose();
});

test("65C invite_decline needs presence + a real pending invite", () => {
  const { rm, mkConn, ctxFor } = mkRm();
  const anon = mkConn(), victim = mkConn();
  rm.dispatch({ type: "presence_hello", playerId: "victim01",
    name: "V" }, ctxFor(victim));
  rm.dispatch({ type: "invite_decline", toPlayerId: "victim01" },
    ctxFor(anon));
  assert.ok(anon.sent.some((m) => m.code === "no_presence"));
  const spammer = mkConn();
  rm.dispatch({ type: "presence_hello", playerId: "spammer1",
    name: "S" }, ctxFor(spammer));
  victim.sent.length = 0;
  for (let i = 0; i < 20; i++) {
    rm.dispatch({ type: "invite_decline", toPlayerId: "victim01" },
      ctxFor(spammer));
  }
  assert.strictEqual(
    victim.sent.filter((m) => m.type === "invite_declined").length, 0,
    "no pending invite = no decline spam delivered");
  rm.dispose();
});

test("65C public chat blocked mid-game, allowed in lobby", () => {
  const { rm, mkConn, ctxFor } = mkRm();
  const created = rm.createRoom("6-rookie", "甲", null, false, null,
    null, null);
  const room = created.room, conn = mkConn(), me = room.players[0];
  me.conn = conn;
  const ctx = ctxFor(conn, { room, me });
  rm.dispatch({ type: "chat", text: "lobby hi" }, ctx);
  assert.ok(conn.sent.some((m) => m.type === "chat"));
  room.started = true;
  room.game = { phase: "night", dispose() {} };
  me._lastChatAt = 0;
  conn.sent.length = 0;
  rm.dispatch({ type: "chat", text: "I am the seer" }, ctx);
  assert.ok(conn.sent.some((m) => m.code === "chat_not_available"));
  assert.ok(!conn.sent.some((m) => m.type === "chat"));
  rm.dispose();
});

test("65C voice speaking spoof + broadcast data strip", () => {
  const { rm, mkConn, ctxFor } = mkRm();
  const created = rm.createRoom("6-rookie", "甲", null, false, null,
    null, null);
  const room = created.room, conn = mkConn(), me = room.players[0];
  me.conn = conn;
  const ctx = ctxFor(conn, { room, me });
  room.started = true;
  room.game = { phase: "night", currentSpeaker: () => null, dispose() {} };
  rm.dispatch({ type: "voice", kind: "speaking", speaking: true,
    data: "x".repeat(1000) }, ctx);
  assert.strictEqual(me.speaking, false, "no speaking at night");
  room.started = false; room.game = null;
  const other = mkConn();
  const p2 = rm.addHuman(room, "乙", false, null, null);
  p2.conn = other; p2.connected = true;
  rm.dispatch({ type: "voice", kind: "mute", muted: true,
    data: "x".repeat(1000) }, ctx);
  const relay = other.sent.find((m) => m.type === "voice");
  assert.ok(relay && relay.data === null,
    "broadcast voice carries no payload");
  rm.dispose();
});

test("65C lobby host transfer when host disconnected alone", () => {
  const { rm, mkConn } = mkRm();
  const created = rm.createRoom("6-rookie", "房主", null, true, null,
    null, null);
  const room = created.room;
  const host = room.players[0];
  host.connected = false; host.conn = null;
  /* Simulate a joining player binding through handleConnection's
     bind path indirectly: joinRoom + manual bind logic is inside
     handleConnection, so drive it with a fake conn. */
  const conn = mkConn();
  conn.on = () => conn;
  rm.handleConnection(conn, []);
  const joined = rm.joinRoom(room.code, "新玩家", null, null, null);
  assert.ok(!joined.error);
  /* bind is not exported; emulate the transfer precondition check
     via dispatch reconnect of the new player's token. */
  const conn2 = mkConn();
  let msgHandler = null;
  conn2.on = (ev, cb) => { if (ev === "message") msgHandler = cb; return conn2; };
  rm.handleConnection(conn2, []);
  msgHandler(JSON.stringify({ type: "reconnect", code: room.code,
    token: joined.player.token }));
  assert.strictEqual(joined.player.host, true,
    "joining player becomes host");
  assert.strictEqual(host.host, false);
  rm.dispose();
});

test("65C guild presence re-verified after leaving guild", () => {
  const db = freshDb();
  const owner = db.createUser({ email: "o@example.com",
    provider: "email", name: "會長" });
  const member = db.createUser({ email: "m@example.com",
    provider: "email", name: "會員" });
  const g = db.createGuild(owner.id, "測試公會", {});
  db.addGuildMember(g.id, member.id, "member");
  const { rm, mkConn, ctxFor } = mkRm({
    db, resolveUserId: () => member.id,
    resolveGuild: () => ({ id: g.id, name: g.name }),
  });
  const conn = mkConn();
  rm.dispatch({ type: "presence_hello", playerId: "member01",
    name: "M", authToken: "x" }, ctxFor(conn));
  rm.dispatch({ type: "guild_chat", text: "hello" }, ctxFor(conn));
  assert.ok(conn.sent.some((m) => m.type === "guild_chat"));
  db.removeGuildMember(g.id, member.id);
  conn.sent.length = 0;
  const pr = rm.presence.get(conn);
  pr.lastGuildChatAt = 0;
  rm.dispatch({ type: "guild_chat", text: "still here?" }, ctxFor(conn));
  assert.ok(conn.sent.some((m) => m.code === "no_guild"),
    "ex-member cannot post");
  assert.ok(!conn.sent.some((m) => m.type === "guild_chat"));
  rm.dispose();
});

test("65C oauth email-link findable later + parallel first login", async () => {
  const db = freshDb();
  const emailUser = db.createUser({ email: "link@example.com",
    provider: "email", name: "L" });
  const ctx = { db, config: {} };
  const first = await oauth.upsertOAuthUser(ctx, {
    provider: "google", providerId: "g-sub-65",
    email: "link@example.com", emailVerified: true, name: "L" });
  assert.strictEqual(first.user.id, emailUser.id);
  /* Later login with no email claim must find the same account. */
  const second = await oauth.upsertOAuthUser(ctx, {
    provider: "google", providerId: "g-sub-65",
    email: null, emailVerified: null, name: "L" });
  assert.strictEqual(second.user.id, emailUser.id,
    "no duplicate account split");
  /* Parallel first logins, no email: exactly one account. */
  const [a, b] = await Promise.all([
    oauth.upsertOAuthUser(ctx, { provider: "apple",
      providerId: "a-sub-65", email: null, emailVerified: null }),
    oauth.upsertOAuthUser(ctx, { provider: "apple",
      providerId: "a-sub-65", email: null, emailVerified: null }),
  ]);
  assert.strictEqual(a.user.id, b.user.id);
});

test("65C atomic guest upgrade: exactly one parallel winner", () => {
  const db = freshDb();
  const guest = db.createUser({ email: null, provider: "guest",
    providerId: "guest65", name: "G" });
  const w1 = db.upgradeGuestUser(guest.id, { email: "w1@example.com",
    passHash: "h1", provider: "email", providerId: null, name: "G" });
  const w2 = db.upgradeGuestUser(guest.id, { email: "w2@example.com",
    passHash: "h2", provider: "email", providerId: null, name: "G" });
  assert.ok(w1 && w1.email === "w1@example.com");
  assert.strictEqual(w2, null);
  assert.strictEqual(db.getUserById(guest.id).email, "w1@example.com");
});

test("65C ws fragment-count cap, ping flood, send guard", () => {
  const fakeSocket = () => {
    const s = new EventEmitter();
    s.writes = []; s.writableLength = 0; s.destroyed = false;
    s.write = (buf) => { s.writes.push(buf); return true; };
    s.end = () => {}; s.destroy = () => { s.destroyed = true; };
    s.setNoDelay = () => {};
    return s;
  };
  const frame = (fin, opcode, payload) => {
    const mask = Buffer.from([1, 2, 3, 4]);
    const body = Buffer.from(payload);
    const masked = Buffer.from(body.map((b, i) => b ^ mask[i % 4]));
    const head = Buffer.from([(fin ? 0x80 : 0) | opcode,
      0x80 | body.length]);
    return Buffer.concat([head, mask, masked]);
  };
  const s1 = fakeSocket(), c1 = new WsConnection(s1);
  c1._onData(frame(false, 0x1, ""));
  for (let i = 0; i < 1100 && !c1.closed; i++) {
    c1._onData(frame(false, 0x0, ""));
  }
  assert.strictEqual(c1.closed, true, "empty-fragment flood fails");
  const s2 = fakeSocket(), c2 = new WsConnection(s2);
  for (let i = 0; i < 40 && !c2.closed; i++) {
    c2._onData(frame(true, 0x9, "p"));
  }
  assert.strictEqual(c2.closed, true, "ping flood fails");
  const s3 = fakeSocket(), c3 = new WsConnection(s3);
  const circular = {}; circular.self = circular;
  assert.strictEqual(c3.send(circular), false,
    "circular payload returns false instead of throwing");
});

test("65C room cap + create rate", () => {
  const { rm, mkConn, ctxFor } = mkRm({ maxRooms: 2 });
  assert.ok(!rm.createRoom("6-rookie", "甲", null, true, null, null,
    null).error);
  assert.ok(!rm.createRoom("6-rookie", "乙", null, true, null, null,
    null).error);
  assert.strictEqual(rm.createRoom("6-rookie", "丙", null, true, null,
    null, null).error, "server_busy");
  rm.dispose();
  const r2 = mkRm();
  const conn = r2.mkConn();
  conn.clientIp = "203.0.113.7";
  let limited = 0;
  for (let i = 0; i < 40; i++) {
    if (r2.rm.roomCreateLimited(conn)) limited++;
  }
  assert.ok(limited >= 10, "30/min/IP creation bound");
  r2.rm.dispose();
});

test("65C admin key brute-force bound + login parallel reserve", async () => {
  const db = freshDb();
  const app = createServer({ config: { staticDir: null,
    adminKey: "correct-horse", jwtSecret: "test-secret-65",
    trustProxy: false }, db });
  const addr = await app.listen(0, "127.0.0.1");
  const req = (method, path, body, headers) => new Promise((resolve) => {
    const data = body === undefined ? null
      : (typeof body === "string" ? body : JSON.stringify(body));
    const r = http.request({ host: "127.0.0.1", port: addr.port,
      path, method, headers: Object.assign(
        data ? { "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(data) } : {},
        headers || {}) }, (resp) => {
      let text = "";
      resp.on("data", (c) => { text += c; });
      resp.on("end", () => resolve({ status: resp.statusCode, text }));
    });
    r.on("error", () => resolve({ status: 0, text: "" }));
    if (data) r.write(data);
    r.end();
  });
  try {
    let last = null;
    for (let i = 0; i < 12; i++) {
      last = await req("GET", "/api/admin/reports", undefined,
        { "x-admin-key": "wrong-" + i });
    }
    assert.strictEqual(last.status, 429, "admin guessing bounded");
    /* JSON null body: 400, not 500. */
    const nullBody = await req("POST", "/api/auth/register", "null");
    assert.strictEqual(nullBody.status, 400);
    /* Parallel wrong-password logins: reserve-before-scrypt means
       the 10/15min pair cap binds even when fired concurrently. */
    await req("POST", "/api/auth/register",
      { email: "victim65@example.com", password: "password123" });
    const results = await Promise.all(Array.from({ length: 16 },
      () => req("POST", "/api/auth/login",
        { email: "victim65@example.com", password: "wrong-password" })));
    const limited = results.filter((r) => r.status === 429).length;
    assert.ok(limited >= 6,
      "parallel login attempts hit the cap, got " + limited);
  } finally {
    await app.close();
  }
});

test("65C match history limit + detail participant check", () => {
  const db = freshDb();
  const u = db.createUser({ email: "h@example.com", provider: "email",
    name: "H" });
  const v = db.createUser({ email: "v@example.com", provider: "email",
    name: "V" });
  for (let i = 0; i < 30; i++) {
    db.recordMatch({ matchId: "m65_" + i, roomCode: "ABC123",
      board: "6-rookie", winner: "wolf",
      players: [{ userId: u.id, seat: 1, role: "狼人", won: true,
        isMvp: false }] });
  }
  assert.strictEqual(db.listMatchHistory(u.id, 5).length, 5);
  assert.ok(db.getMatchDetail(u.id, "m65_3"));
  assert.strictEqual(db.getMatchDetail(v.id, "m65_3"), null,
    "non-participant gets null");
  assert.strictEqual(db.getMatchDetail(u.id, "m65_nope"), null);
});

test("65C IAP same purchase cannot grant two accounts in parallel", async () => {
  const db = freshDb();
  const auth = require("../src/auth");
  const { createIAPRouter } = require("../src/iap");
  const u1 = db.createUser({ email: "iap1@example.com",
    provider: "email", name: "I1" });
  const u2 = db.createUser({ email: "iap2@example.com",
    provider: "email", name: "I2" });
  const ctx = {
    config: { jwtSecret: "s65-secret" }, db,
    sendJson(res, status, body) { res.status = status; res.body = body; },
    readBody: async (req) => req.body || {},
    logger: { error() {} },
    iapVerifiers: {
      apple: async () => {
        await new Promise((r) => setTimeout(r, 25));
        return { transactionId: "txn-shared-65",
          productId: "hk.crystals.80", environment: "Production" };
      },
    },
  };
  const router = createIAPRouter(ctx);
  const call = async (user, body) => {
    const req = { method: "POST", body,
      headers: { authorization: "Bearer " +
        auth.signToken({ sub: user.id }, "s65-secret") } };
    const res = { status: null, body: null, setHeader() {},
      writeHead() {}, end() {} };
    await router(req, res, new URL("/api/iap/verify",
      "http://localhost"));
    return res;
  };
  const [r1, r2] = await Promise.all([
    call(u1, { platform: "apple", productId: "hk.crystals.80",
      transactionId: "txn-shared-65" }),
    call(u2, { platform: "apple", productId: "hk.crystals.80",
      signedTransactionInfo: "fake-jws-different-preliminary" }),
  ]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepStrictEqual(statuses, [200, 409],
    "exactly one grant, other account rejected");
  const balances = [u1, u2].map((u) => {
    const s = db.getSave(u.id);
    return s ? Number(s.data["hk-crystals"] || 0) : 0;
  });
  assert.strictEqual(balances.filter((b) => b > 0).length, 1,
    "crystals granted once only: " + balances.join(","));
});
