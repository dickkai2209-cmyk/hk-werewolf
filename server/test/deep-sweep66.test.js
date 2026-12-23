"use strict";
/* ninefix66-C server deep-sweep regressions (base: 65C candidate):
   auth quota/name/body, WS pong/control/chunks, rooms voice-mute
   state/host_mute/start-disconnected/chat caps/queue+invite,
   social stale-guild/invite rechecks, OAuth raw-sub migration +
   JWKS/decode guards, IAP record heal/product mismatch/status,
   db purchase anonymise/provider-link/guild integrity/ranking. */
const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("events");
const { RoomManager } = require("../src/rooms");
const { WsConnection } = require("../src/ws");
const { createAuthRouter, signToken } = require("../src/auth");
const { createSocialRouter } = require("../src/social");
const { createIAPRouter } = require("../src/iap");
const { getDb, resetDb } = require("../src/db");
const oauth = require("../src/oauth")._internals;

function freshDb() { resetDb(); return getDb({ backend: "memory" }); }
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

/* ---------------- auth ---------------- */
test("66C auth: invalid registers don't burn creation quota; primitive body; name cleaned", async () => {
  const db = freshDb();
  let nextBody = null;
  const router = createAuthRouter({
    config: { jwtSecret: "s66" }, db,
    sendJson(res, status, obj) { res.status = status; res.body = obj; },
    readBody: async () => nextBody,
  });
  const call = async (body) => {
    nextBody = body;
    const res = {};
    await router({ method: "POST", url: "/api/auth/register",
      headers: {}, socket: { remoteAddress: "203.0.113.7" } }, res,
      new URL("http://x/api/auth/register"));
    return res;
  };
  for (let i = 0; i < 70; i++) {
    const r = await call({ email: "not-an-email", password: "x" });
    assert.strictEqual(r.status, 400);
  }
  const prim = await call("hello");
  assert.strictEqual(prim.status, 400, "JSON string body is not a 500");
  const prim2 = await call(123);
  assert.strictEqual(prim2.status, 400);
  const ok = await call({ email: "a@example.com",
    password: "password123",
    name: "A\u202eB" + "🐺".repeat(30) });
  assert.strictEqual(ok.status, 201, "quota intact after invalid flood");
  assert.ok(!ok.body.user.name.includes("\u202e"), "bidi stripped");
  assert.ok([...ok.body.user.name].length <= 24);
  assert.ok(ok.body.user.name.isWellFormed(), "no lone surrogate");
  resetDb();
});

/* ---------------- ws ---------------- */
function maskedFrame(opcode, payload) {
  const mask = Buffer.from([1, 2, 3, 4]);
  const len = payload.length;
  let head;
  if (len < 126) { head = Buffer.from([0x80 | opcode, 0x80 | len]); }
  else {
    head = Buffer.alloc(4);
    head[0] = 0x80 | opcode; head[1] = 0x80 | 126;
    head.writeUInt16BE(len, 2);
  }
  const body = Buffer.from(payload);
  for (let i = 0; i < body.length; i++) body[i] ^= mask[i % 4];
  return Buffer.concat([head, mask, body]);
}
function fakeSocket() {
  const s = new EventEmitter();
  s.written = []; s.destroyed = false; s.writableLength = 0;
  s.write = (b) => { s.written.push(Buffer.from(b)); return true; };
  s.end = () => {}; s.destroy = () => { s.destroyed = true; };
  return s;
}
test("66C ws: pong flood capped, oversize control fails on header, chunks consolidate", () => {
  const s1 = fakeSocket(); const c1 = new WsConnection(s1);
  for (let i = 0; i < 31; i++) c1._onData(maskedFrame(0xA, Buffer.alloc(0)));
  assert.strictEqual(c1.closed, true, "pong flood closed");
  const s2 = fakeSocket(); const c2 = new WsConnection(s2);
  /* ping declaring 200-byte payload, payload never sent */
  const head = Buffer.alloc(4);
  head[0] = 0x89; head[1] = 0x80 | 126; head.writeUInt16BE(200, 2);
  c2._onData(head);
  assert.strictEqual(c2.closed, true, "control >125 fails early");
  const s3 = fakeSocket(); const c3 = new WsConnection(s3);
  c3._onData(Buffer.from([0x81, 0x80 | 126, 0x03, 0xe8])); /* 1000-byte text */
  for (let i = 0; i < 2000; i++) c3._onData(Buffer.from([0]));
  assert.ok(c3.chunks.length <= 1025,
    "chunk list consolidated, got " + c3.chunks.length);
});

/* ---------------- rooms ---------------- */
test("66C rooms: voice mute broadcasts state; host_mute repeat is silent", () => {
  const { rm, mkConn, ctxFor } = mkRm();
  const created = rm.createRoom("6-rookie", "甲", null, false, null,
    null, null);
  const room = created.room, conn = mkConn(), me = room.players[0];
  me.conn = conn; me.connected = true; me.muted = false;
  const other = mkConn();
  const p2 = rm.addHuman(room, "乙", false, null, null);
  p2.conn = other; p2.connected = true;
  rm.dispatch({ type: "voice", kind: "mute", muted: true },
    ctxFor(conn, { room, me }));
  assert.ok(other.sent.some((m) => m.type === "room_state"),
    "mute change reaches room_state");
  other.sent.length = 0; conn.sent.length = 0;
  rm.dispatch({ type: "host_mute", seat: p2.seat, muted: true },
    ctxFor(conn, { room, me }));
  const firstCount = other.sent.length;
  assert.ok(firstCount > 0);
  rm.dispatch({ type: "host_mute", seat: p2.seat, muted: true },
    ctxFor(conn, { room, me }));
  assert.strictEqual(other.sent.length, firstCount,
    "repeat host_mute does not fan out again");
  rm.dispose();
});

test("66C rooms: disconnected unready seat doesn't block start, gets takeover", () => {
  const { rm } = mkRm({ takeoverGraceMs: 0 });
  const created = rm.createRoom("6-rookie", "房主", null, true, null,
    null, null);
  const room = created.room, host = room.players[0];
  host.connected = true; host.ready = true;
  const ghost = rm.addHuman(room, "斷線", false, null, null);
  ghost.connected = false; ghost.ready = false;
  const r = rm.startGame(room, host.seat);
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(ghost.botTakeover, true,
    "pre-start disconnected seat taken over");
  rm.dispose();
});

test("66C rooms: chat directory capped, DM profiles capped, queue_join rate", () => {
  const { rm, mkConn, ctxFor } = mkRm();
  const conn = mkConn();
  rm.dispatch({ type: "presence_hello", playerId: "me000001",
    name: "Me", presenceToken: null }, ctxFor(conn));
  for (let i = 0; i < 150; i++) {
    const peer = "peer" + String(i).padStart(4, "0");
    rm.playerChat.set(rm.chatPairKey("me000001", peer),
      [{ from: peer, to: "me000001", text: "hi", ts: i, read: false }]);
  }
  const dir = rm.chatDirectoryFor(conn);
  assert.strictEqual(dir.conversations.length, 100);
  assert.strictEqual(dir.conversations[0].lastTs, 149, "most recent first");
  for (let i = 0; i < 10050; i++) {
    rm.chatProfiles.set("fill" + i, { name: "x", avatar: null, lastSeen: 0 });
  }
  const pr = rm.presence.get(conn); pr.lastPlayerChatAt = 0;
  rm.postPlayerChat(conn, { toPlayerId: "newpeer1", toName: "New",
    text: "hello" });
  assert.ok(rm.chatProfiles.size <= 10000,
    "profiles capped, got " + rm.chatProfiles.size);
  const qconn = mkConn();
  for (let i = 0; i < 31; i++) {
    rm.dispatch({ type: "queue_join", board: "6-rookie", name: "Q" },
      ctxFor(qconn));
  }
  assert.ok(qconn.sent.some((m) => m.code === "queue_rate_limited"));
  rm.dispose();
});

test("66C rooms: queue group kept at room cap; invite accept via authToken id", () => {
  const { rm, mkConn, ctxFor } = mkRm({ maxRooms: 1,
    resolveUserId: (t) => (t === "tok" ? "u_target" : null) });
  rm.createRoom("6-rookie", "佔房", null, true, null, null, null);
  const conns = [];
  for (let i = 0; i < 6; i++) {
    const c = mkConn(); conns.push(c);
    rm.dispatch({ type: "queue_join", board: "6-rookie",
      name: "Q" + i }, ctxFor(c));
  }
  assert.strictEqual(rm.matchQueue.length, 6,
    "matched group stays queued at room cap");
  assert.ok(conns[5].sent.some((m) => m.code === "server_busy"));
  /* invite addressed to userId, presence only has legacy playerId */
  const inv = rm.createRoomInvite({ fromId: "u_host", fromName: "H",
    toId: "u_target", code: "ABC123", board: "6-rookie" });
  const conn = mkConn();
  rm.dispatch({ type: "presence_hello", playerId: "legacy01",
    name: "L", presenceToken: null }, ctxFor(conn));
  rm.dispatch({ type: "room_invite_accept", inviteId: inv.id,
    authToken: "tok" }, ctxFor(conn));
  assert.ok(conn.sent.some((m) => m.type === "invite_accepted"),
    JSON.stringify(conn.sent));
  rm.dispose();
});

/* ---------------- social ---------------- */
test("66C social: PATCH rechecks owner/memberCount after body; transfer null is 409", async () => {
  const db = freshDb();
  const owner = db.createUser({ email: "o@example.com",
    provider: "email", name: "會長" });
  const member = db.createUser({ email: "m@example.com",
    provider: "email", name: "會員" });
  const g = db.createGuild(owner.id, "測試公會", {});
  db.addGuildMember(g.id, member.id, "member");
  const config = { jwtSecret: "s66" };
  const token = signToken({ sub: owner.id }, "s66");
  let bodyFn = async () => ({ memberLimit: 2 });
  const router = createSocialRouter({ config, db, rooms: null,
    sendJson(res, status, obj) { res.status = status; res.body = obj; },
    readBody: (req) => bodyFn(req) });
  const call = async (method, p) => {
    const res = { setHeader() {} };
    await router({ method, headers: { authorization: "Bearer " + token } },
      res, new URL("http://x" + p));
    return res;
  };
  /* member joins during body flight -> limit 2 below count 3 */
  const third = db.createUser({ email: "t@example.com",
    provider: "email", name: "三" });
  bodyFn = async () => {
    db.addGuildMember(g.id, third.id, "member");
    return { memberLimit: 2 };
  };
  let r = await call("PATCH", "/api/guilds/" + g.id);
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.body.error, "member_limit_below_count");
  /* ownership transfers during body flight -> old owner cannot patch */
  bodyFn = async () => {
    db.transferGuild(g.id, owner.id, member.id);
    return { description: "hacked" };
  };
  r = await call("PATCH", "/api/guilds/" + g.id);
  assert.strictEqual(r.status, 403);
  assert.notStrictEqual(db.getGuildById(g.id).description, "hacked");
  resetDb();
});

/* ---------------- oauth ---------------- */
test("66C oauth: legacy raw-sub link migrated; linked identity survives unverified email; decode/JWKS guards", async () => {
  const db = freshDb();
  const legacy = db.createUser({ email: "old@example.com",
    provider: "email", providerId: "google-sub-1", name: "Old" });
  const up = await oauth.upsertOAuthUser({ db }, { provider: "google",
    providerId: "google-sub-1", email: "old@example.com",
    emailVerified: true, name: "Old" });
  assert.strictEqual(up.user.id, legacy.id);
  assert.strictEqual(db.getUserById(legacy.id).providerId,
    "google:google-sub-1", "raw sub migrated to provider:sub");
  const again = await oauth.upsertOAuthUser({ db }, { provider: "google",
    providerId: "google-sub-1", email: null, emailVerified: null,
    name: "Old" });
  assert.strictEqual(again.user.id, legacy.id,
    "email-less login finds migrated link");
  const unverified = await oauth.upsertOAuthUser({ db },
    { provider: "google", providerId: "google-sub-1",
      email: "old@example.com", emailVerified: false, name: "Old" });
  assert.strictEqual(unverified.user.id, legacy.id,
    "linked identity not locked out by unverified email claim");
  assert.throws(() => oauth.decodeJwt("bnVsbA.bnVsbA.sig"),
    (e) => e.code === "invalid_token");
  oauth._clearJwksCache();
  await assert.rejects(
    oauth.verifyGoogleIdToken({ fetch: async () => ({
      ok: true, json: async () => { throw new Error("not json"); } }) },
      "eyJhbGciOiJSUzI1NiIsImtpZCI6ImsxIn0." +
      Buffer.from(JSON.stringify({ iss: "https://accounts.google.com",
        aud: "cid", exp: 9999999999 })).toString("base64url") + ".sig",
      "cid", null),
    (e) => e.code === "jwks_unavailable" ||
      e.code === "invalid_token");
  resetDb();
});

/* ---------------- iap + db ---------------- */
test("66C iap/db: record heal blocks cross-account replay; product mismatch; delete anonymises purchases", async () => {
  const db = freshDb();
  const u1 = db.createUser({ email: "u1@example.com",
    provider: "email", name: "一" });
  const u2 = db.createUser({ email: "u2@example.com",
    provider: "email", name: "二" });
  const config = { jwtSecret: "s66" };
  let failRecord = true;
  const realRecord = db.recordPurchase.bind(db);
  db.recordPurchase = (p) => {
    if (failRecord) throw new Error("db down");
    return realRecord(p);
  };
  const router = createIAPRouter({ config, db,
    sendJson(res, status, obj) { res.status = status; res.body = obj; },
    readBody: async (req) => req._body,
    iapVerifiers: { apple: async ({ body }) => ({
      transactionId: body.transactionId,
      productId: body.productId }) } });
  const call = async (user, body) => {
    const res = {};
    await router({ method: "POST",
      headers: { authorization: "Bearer " +
        signToken({ sub: user.id }, "s66") }, _body: body },
      res, new URL("http://x/api/iap/verify"));
    return res;
  };
  const products = require("../src/products").listProducts();
  const pack = products.find((p) => p.type === "crystal_pack");
  const pack2 = products.filter((p) => p.type === "crystal_pack")[1];
  let r = await call(u1, { platform: "apple", productId: pack.productId,
    transactionId: "txn66" });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.alreadyGranted, false);
  assert.ok(!db.findPurchaseByTxn("txn66"), "record failed as simulated");
  failRecord = false;
  r = await call(u1, { platform: "apple", productId: pack.productId,
    transactionId: "txn66" });
  assert.strictEqual(r.body.alreadyGranted, true);
  assert.ok(db.findPurchaseByTxn("txn66"), "retry healed the record");
  r = await call(u2, { platform: "apple", productId: pack.productId,
    transactionId: "txn66" });
  assert.strictEqual(r.status, 409, "other account cannot replay");
  r = await call(u1, { platform: "apple", productId: pack2.productId,
    transactionId: "txn66" });
  assert.strictEqual(r.status, 409, "same txn, different product");
  db.deleteUser(u1.id);
  const kept = db.findPurchaseByTxn("txn66");
  assert.ok(kept && kept.userId === null,
    "purchase anonymised, not deleted");
  r = await call(u2, { platform: "apple", productId: pack.productId,
    transactionId: "txn66" });
  assert.strictEqual(r.status, 409,
    "recreated-account replay still blocked");
  resetDb();
});

test("66C db: provider-link uniqueness, guild integrity, bad txn/save, ranking cache invalidation", () => {
  const db = freshDb();
  const a = db.createUser({ email: "a@example.com", provider: "email",
    providerId: "google:sub1", name: "A" });
  const b = db.createUser({ email: "b@example.com", provider: "email",
    name: "B" });
  assert.throws(() => db.updateUser(b.id,
    { providerId: "google:sub1" }),
    (e) => e.code === "PROVIDER_TAKEN");
  assert.throws(() => db.addGuildMember("g_nope", a.id, "member"),
    (e) => e.code === "GUILD_NOT_FOUND");
  const g = db.createGuild(a.id, "公會甲", {});
  assert.strictEqual(db.transferGuild(g.id, a.id, b.id), null,
    "transfer to non-member refused");
  assert.throws(() => db.recordPurchase({ userId: a.id }),
    (e) => e.code === "BAD_TXN");
  assert.throws(() => db.upsertSave(a.id, [1, 2]),
    (e) => e.code === "BAD_SAVE");
  /* ranking cache: recordMatch invalidates immediately */
  assert.deepStrictEqual(db.listRanking(10), []);
  db.recordMatch({ matchId: "m66", board: "6-rookie", winner: "good",
    players: [{ userId: a.id, seat: 1, role: "預言家", won: true,
      isMvp: true }] });
  const rows = db.listRanking(10);
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].games, 1);
  const me = db.rankingForUser(a.id);
  assert.strictEqual(me.rank, 1);
  /* approveGuildApplication atomic */
  const app = db.createGuildApplication(g.id, b.id, "hi");
  db.approveGuildApplication(app.id, g.id, b.id, a.id);
  assert.strictEqual(db.getGuildApplication(app.id).status, "approved");
  assert.strictEqual(db.getGuildMembership(b.id).guildId, g.id);
  resetDb();
});
