"use strict";
/* ninefix64-D server+frontend deep-sweep regressions (base live
   ninefix63 commit 42a6023f): cloud-save device-local/credential
   keys, auth token/password type bounds, OAuth exp/nonce/email
   linking/returnTo, presence-token binding (DM impersonation),
   invite_directory guild claim, chat/voice flood limits, WS UTF-8
   + backpressure + chunk trickle, IAP monthly-pass verification,
   engine validate-before-mutate, frontend ?server= host gates. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { EventEmitter } = require("events");
const { RoomManager } = require("../src/rooms");
const save = require("../src/save");
const auth = require("../src/auth");
const oauth = require("../src/oauth")._internals;
const iap = require("../src/iap")._internals;
const { WsConnection } = require("../src/ws");

test("64D device-local/credential save keys never sync", () => {
  for (const k of ["hk-server-url", "hk-server-room", "hk-guest-queue-token",
      "hk-presence-token", "hk-player-id", "hk-admin-key", "hk-room-join-pw",
      "hk-server-role", "hk-tester-optout", "hk-owned-extra-backup",
      "hk-titles-backup", "HK-SERVER-ROOM", "Hk-Player-Id"]) {
    assert.strictEqual(save.isSyncableKey(k), false, k);
  }
  assert.strictEqual(save.isSyncableKey("hk-coins"), true);
  const merged = save.mergeSaveData(
    { "hk-server-room": "{\"token\":\"x\"}", "hk-coins": "5" },
    { "hk-server-url": "https://evil.example" });
  assert.deepStrictEqual(merged, { "hk-coins": "5" });
});

test("64D auth token shape + password param bounds", () => {
  for (const payload of [null, [1, 2], "str", 42]) {
    const tok = auth.signToken(payload, "s3cret");
    assert.throws(() => auth.verifyToken(tok, "s3cret"),
      (e) => e.code === "TOKEN_INVALID", String(payload));
  }
  const good = auth.signToken({ sub: "u1" }, "s3cret");
  assert.strictEqual(auth.verifyToken(good, "s3cret").sub, "u1");
  const salt = Buffer.alloc(16).toString("base64");
  const hash = Buffer.alloc(64).toString("base64");
  const t0 = Date.now();
  assert.strictEqual(auth.verifyPassword("password123",
    "scrypt$1073741824$8$1$" + salt + "$" + hash), false);
  assert.ok(Date.now() - t0 < 2000, "hostile N fails fast");
  assert.strictEqual(auth.verifyPassword("password123",
    "scrypt$16384$8$1$" + Buffer.alloc(4096).toString("base64") +
    "$" + hash), false, "giant salt rejected");
  const real = auth.hashPassword("password123");
  assert.strictEqual(auth.verifyPassword("password123", real), true);
  assert.strictEqual(auth.verifyPassword("wrong", real), false);
});

test("64D oauth exp required, email link only when verified", async () => {
  assert.throws(() => oauth.verifyHs256(
    oauth.signHs256({ sub: "x" }, "k"), "k", {}), /invalid|expired/i);
  const ok = oauth.verifyHs256(oauth.signHs256(
    { sub: "x", exp: Math.floor(Date.now() / 1000) + 600 }, "k"), "k", {});
  assert.strictEqual(ok.sub, "x");
  const mkCtx = () => ({ db: {
    getUserByProvider: async () => null,
    getUserByEmail: async (e) => e === "victim@example.com"
      ? { id: "u_victim", email: e, provider: "email", name: "V" } : null,
    createUser: async (u) => ({ id: "u_new", ...u }),
    updateUser: async (id, p) => ({ id, ...p }),
  } });
  /* Missing email_verified must NOT link into the victim account. */
  const up = await oauth.upsertOAuthUser(mkCtx(), { provider: "google",
    providerId: "g1", email: "victim@example.com",
    emailVerified: undefined, name: "A" });
  assert.notStrictEqual(up.user.id, "u_victim");
  assert.ok(!up.user.email, "unverified email dropped");
  /* Verified email still links (existing behaviour preserved). */
  const up2 = await oauth.upsertOAuthUser(mkCtx(), { provider: "google",
    providerId: "g2", email: "victim@example.com",
    emailVerified: true, name: "V" });
  assert.strictEqual(up2.user.id, "u_victim");
  /* Explicitly unverified still hard-fails. */
  await assert.rejects(oauth.upsertOAuthUser(mkCtx(), { provider: "google",
    providerId: "g3", email: "victim@example.com",
    emailVerified: false, name: "A" }),
    (e) => e.code === "email_not_verified");
  /* No sub = no account. */
  await assert.rejects(oauth.upsertOAuthUser(mkCtx(), { provider: "google",
    providerId: "", email: null, emailVerified: true, name: "A" }));
  /* Display name capped + control chars stripped. */
  const up3 = await oauth.upsertOAuthUser(mkCtx(), { provider: "google",
    providerId: "g4", email: null, emailVerified: true,
    name: "x".repeat(500) + "\u0007" });
  assert.ok(String(up3.user.name || "").length <= 24);
});

test("64D oauth returnTo cannot open-redirect", () => {
  assert.strictEqual(oauth.sanitizeReturnTo({}, "/\\evil.example"), null);
  assert.strictEqual(oauth.sanitizeReturnTo({}, "//evil.example"), null);
  assert.strictEqual(oauth.sanitizeReturnTo({}, "/index.html"), "/index.html");
  assert.strictEqual(oauth.sanitizeReturnTo({}, "/a b"), null);
});

function mkRm(config) {
  const rm = new RoomManager(config || {});
  const mkConn = () => { const c = { sent: [], send(o) { c.sent.push(o); } };
    return c; };
  const ctxFor = (conn) => ({ conn,
    err: (code) => conn.send({ type: "error", code }),
    room: null, me: null, bind() {}, bindSpectator() {}, setRoom() {} });
  return { rm, mkConn, ctxFor };
}

test("64D presence token binds playerId, DM history not impersonable", () => {
  const { rm, mkConn, ctxFor } = mkRm();
  const victim = mkConn(), sender = mkConn(), attacker = mkConn();
  rm.dispatch({ type: "presence_hello", playerId: "victim01", name: "V",
    presenceToken: null }, ctxFor(victim));
  const okMsg = victim.sent.find((m) => m.type === "presence_ok");
  assert.match(okMsg.presenceToken, /^pt_[A-Za-z0-9_-]{43}$/);
  rm.dispatch({ type: "presence_hello", playerId: "sender01", name: "S" },
    ctxFor(sender));
  rm.dispatch({ type: "player_chat", toPlayerId: "victim01",
    text: "secret-dm" }, ctxFor(sender));
  /* Attacker claims the (public) playerId without the token. */
  rm.dispatch({ type: "presence_hello", playerId: "victim01", name: "V" },
    ctxFor(attacker));
  assert.ok(attacker.sent.some((m) => m.type === "error" &&
    m.code === "presence_id_taken"));
  attacker.sent.length = 0;
  rm.dispatch({ type: "chat_history", toPlayerId: "sender01" },
    ctxFor(attacker));
  const hist = attacker.sent.find((m) => m.type === "chat_history");
  assert.ok(!hist || !hist.messages.some((m) => m.text === "secret-dm"));
  /* Owner reconnects with the token: accepted, history readable. */
  const victim2 = mkConn();
  rm.dispatch({ type: "presence_hello", playerId: "victim01", name: "V",
    presenceToken: okMsg.presenceToken }, ctxFor(victim2));
  assert.ok(victim2.sent.some((m) => m.type === "presence_ok"));
  rm.dispatch({ type: "chat_history", toPlayerId: "sender01" },
    ctxFor(victim2));
  const hist2 = victim2.sent.find((m) => m.type === "chat_history");
  assert.ok(hist2.messages.some((m) => m.text === "secret-dm"));
  /* Legacy client (no field) with a fresh id still works unbound. */
  const legacy = mkConn();
  rm.dispatch({ type: "presence_hello", playerId: "legacy01", name: "L" },
    ctxFor(legacy));
  assert.ok(legacy.sent.some((m) => m.type === "presence_ok" &&
    !m.presenceToken));
  rm.dispose();
});

test("64D invite_directory guild comes from presence, not claim", () => {
  const { rm, mkConn, ctxFor } = mkRm({
    resolveGuild: (t) => t === "good" ? { id: "g_real", name: "Real" } : null,
  });
  const member = mkConn(), outsider = mkConn();
  rm.dispatch({ type: "presence_hello", playerId: "member01", name: "M",
    authToken: "good" }, ctxFor(member));
  rm.dispatch({ type: "presence_hello", playerId: "outsider1", name: "O" },
    ctxFor(outsider));
  outsider.sent.length = 0;
  rm.dispatch({ type: "invite_directory", friendIds: [], guildId: "g_real" },
    ctxFor(outsider));
  const dir = outsider.sent.find((m) => m.type === "invite_directory");
  assert.deepStrictEqual(dir.guild, []);
  const member2 = mkConn();
  rm.dispatch({ type: "presence_hello", playerId: "member02", name: "M2",
    authToken: "good" }, ctxFor(member2));
  member.sent.length = 0;
  rm.dispatch({ type: "invite_directory", friendIds: [] }, ctxFor(member));
  const dir2 = member.sent.find((m) => m.type === "invite_directory");
  assert.strictEqual(dir2.guild.length, 1, "member sees own guild");
  rm.dispose();
});

test("64D player_chat rate limit survives presence_hello", () => {
  const { rm, mkConn, ctxFor } = mkRm();
  const victim = mkConn(), spammer = mkConn();
  rm.dispatch({ type: "presence_hello", playerId: "victim01", name: "V" },
    ctxFor(victim));
  rm.dispatch({ type: "presence_hello", playerId: "spammer1", name: "SP" },
    ctxFor(spammer));
  let delivered = 0;
  for (let i = 0; i < 10; i++) {
    rm.dispatch({ type: "presence_hello", playerId: "spammer1", name: "SP" },
      ctxFor(spammer));
    const before = victim.sent.filter((m) => m.type === "player_chat").length;
    rm.dispatch({ type: "player_chat", toPlayerId: "victim01",
      text: "spam" + i }, ctxFor(spammer));
    delivered += victim.sent.filter((m) => m.type === "player_chat").length -
      before;
  }
  assert.strictEqual(delivered, 1);
  rm.dispose();
});

test("64D room chat rate limit + control-char strip", () => {
  const { rm, mkConn, ctxFor } = mkRm();
  const created = rm.createRoom("6-rookie", "甲", null, false, null,
    null, null);
  const room = created.room;
  const conn = mkConn();
  const me = room.players[0];
  me.conn = conn;
  const ctx = Object.assign(ctxFor(conn), { room, me });
  let broadcasts = 0;
  const orig = rm.broadcast.bind(rm);
  rm.broadcast = (r, m) => { if (m.type === "chat") broadcasts++;
    return orig(r, m); };
  for (let i = 0; i < 20; i++) {
    rm.dispatch({ type: "chat", text: "hi" + i }, ctx);
  }
  assert.strictEqual(broadcasts, 1);
  me._lastChatAt = 0;
  rm.dispatch({ type: "chat", text: "a\nb\u0007c" }, ctx);
  const chatMsg = conn.sent.filter((m) => m.type === "chat").pop();
  assert.ok(chatMsg && !/[\u0000-\u001f\u007f]/.test(chatMsg.text));
  rm.dispose();
});

function fakeSocket() {
  const s = new EventEmitter();
  s.writes = [];
  s.writableLength = 0;
  s.destroyed = false;
  s.write = (buf) => { s.writes.push(buf); return true; };
  s.end = () => {};
  s.destroy = () => { s.destroyed = true; };
  s.setNoDelay = () => {};
  return s;
}
function maskedFrame(payload, opcode) {
  const mask = Buffer.from([1, 2, 3, 4]);
  const body = Buffer.from(payload);
  const masked = Buffer.from(body.map((b, i) => b ^ mask[i % 4]));
  let head;
  if (body.length < 126) head = Buffer.from([0x80 | (opcode || 1),
    0x80 | body.length]);
  else { head = Buffer.alloc(4); head[0] = 0x80 | (opcode || 1);
    head[1] = 0x80 | 126; head.writeUInt16BE(body.length, 2); }
  return Buffer.concat([head, mask, masked]);
}

test("64D ws invalid UTF-8 fails 1007, trickle chunks assemble", () => {
  const s1 = fakeSocket();
  const c1 = new WsConnection(s1);
  const got1 = [];
  c1.on("message", (m) => got1.push(m));
  c1._onData(maskedFrame(Buffer.from([0xff, 0xfe, 0x41])));
  assert.deepStrictEqual(got1, []);
  assert.strictEqual(c1.closed, true);
  /* 1-byte trickle of a 500-byte text frame still delivers once. */
  const s2 = fakeSocket();
  const c2 = new WsConnection(s2);
  const got2 = [];
  c2.on("message", (m) => got2.push(m));
  const frame = maskedFrame(Buffer.from("x".repeat(500)));
  for (let i = 0; i < frame.length; i++) c2._onData(frame.slice(i, i + 1));
  assert.deepStrictEqual(got2, ["x".repeat(500)]);
});

test("64D ws send terminates slow consumer instead of buffering", () => {
  const s = fakeSocket();
  const c = new WsConnection(s);
  s.writableLength = 64 * 1024 * 1024;
  assert.strictEqual(c.send({ type: "x" }), false);
  assert.strictEqual(s.destroyed, true);
  const s2 = fakeSocket();
  const c2 = new WsConnection(s2);
  assert.strictEqual(c2.send({ type: "x" }), true);
});

test("64D iap monthly claim requires a verified purchase", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const pass = { expiresAt: Date.now() + 86400000, lastClaimDate: "2000-01-01" };
  const data = { "hk-monthly-pass": JSON.stringify(pass),
    "hk-crystals": "0" };
  const db = { getSave: async () => ({ data, version: 1 }),
    upsertSave: async () => ({ version: 2 }),
    findPurchaseByTxn: async () => null };
  await assert.rejects(iap.claimMonthly({ db }, "u1"),
    (e) => e.code === "monthly_pass_not_verified",
    "no transactionId = no claim");
  pass.transactionId = "txn_missing";
  data["hk-monthly-pass"] = JSON.stringify(pass);
  await assert.rejects(iap.claimMonthly({ db }, "u1"),
    (e) => e.code === "monthly_pass_not_verified",
    "unknown transaction = no claim");
  assert.ok(today); // (date sanity for the fixture above)
});

test("64D frontend ?server= gates + reserved keys (static)", () => {
  const roots = [
    path.join(__dirname, "..", "..", "homepage-hotspots"),
    path.join(__dirname, "..", "..", "progress", "hotspots"),
  ];
  const root = roots.find((r) => fs.existsSync(
    path.join(r, "assets", "cloud-save.js")));
  if (!root) return; // server-only tree: frontend checked in probe
  const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
  assert.ok(read("assets/cloud-save.js").includes("hk-presence-token"));
  assert.ok(read("assets/cloud-save.js").includes("key = key.toLowerCase()"));
  assert.ok(read("login.html").includes("ninefix64-D: ?server= link host"));
  assert.ok(read("topup.html").includes("ninefix64-D: ?server= link host"));
  assert.ok(read("assets/commercial.js").includes("ninefix64-D: ?server="));
  assert.ok(read("assets/server-client.js").includes("delete obj.password"));
  assert.ok(read("assets/server-client.js").includes("hk-presence-token"));
});
