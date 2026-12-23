"use strict";
/* ninefix67-C server deep-sweep regressions (base: live ninefix66):
   the five items 65C/66C left as product decisions, re-evaluated —
   reconnect seat-token rotation (grace, no client change), DEV JWT
   fallback replaced by a per-process random secret, Apple native
   server-issued single-use nonce challenge (+ hashed-nonce compat),
   cloud-save server-owned IAP keys + balance clamp, DM/guildChat/
   profile eviction that floods cannot aim at real conversations. */
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("node:crypto");
const { RoomManager } = require("../src/rooms");
const auth = require("../src/auth");
const save = require("../src/save");
const { getDb, resetDb } = require("../src/db");
const { createOAuthRouter, _internals: oauth } = require("../src/oauth");

function freshDb() { resetDb(); return getDb({ backend: "memory" }); }
function mkConn() {
  const c = { sent: [], send(o) { c.sent.push(o); return true; },
    close() {}, on() { return c; } };
  return c;
}

/* ---------------- reconnect token rotation ---------------- */
test("67C rooms: reconnect rotates seat token; prev grace only while disconnected", () => {
  const rm = new RoomManager({});
  try {
    const { room, player } = rm.createRoom("6-rookie", "host", null, false, null);
    const t0 = player.token;
    // First reconnect: rotates, room_joined would carry the new token.
    const r1 = rm.reconnect(room.code, t0);
    assert.ok(!r1.error);
    const t1 = player.token;
    assert.notStrictEqual(t1, t0);
    // Seat connected: prev token cannot kick/hijack.
    player.connected = true;
    assert.strictEqual(rm.reconnect(room.code, t0).error, "bad_token");
    assert.strictEqual(player.token, t1, "failed attempt must not rotate");
    // Seat disconnected (lost room_joined retry): prev within grace works
    // and rotates again; the token the legit client may hold (t1)
    // becomes the new prev.
    player.connected = false;
    const r2 = rm.reconnect(room.code, t0);
    assert.ok(!r2.error);
    assert.notStrictEqual(player.token, t1);
    assert.strictEqual(player.prevToken, t1);
    // Expired prev is worthless.
    player.prevTokenExpiresAt = Date.now() - 1;
    assert.strictEqual(rm.reconnect(room.code, t1).error, "bad_token");
    // Current token still works; garbage / non-string rejected.
    assert.ok(!rm.reconnect(room.code, player.token).error);
    assert.strictEqual(rm.reconnect(room.code, "wrong").error, "bad_token");
    assert.strictEqual(rm.reconnect(room.code, null).error, "bad_token");
    assert.strictEqual(rm.reconnect(room.code, 123).error, "bad_token");
  } finally { rm.dispose(); }
});

/* ---------------- chat eviction ---------------- */
test("67C rooms: DM/guild/profile flood evicts disposable entries, real history survives", () => {
  const rm = new RoomManager({});
  try {
    const conn = mkConn();
    rm.presence.set(conn, { playerId: "alice1", name: "Alice",
      avatar: null, guildId: "guild-real", guildName: "Real" });
    // Real DM conversation: read, multi-message, peer has hello'd.
    rm.chatProfiles.set("bob123", { name: "Bob", avatar: null, lastSeen: Date.now() });
    rm.playerChat.set(rm.chatPairKey("alice1", "bob123"), [
      { from: "bob123", to: "alice1", text: "hi", ts: 1, read: true },
      { from: "alice1", to: "bob123", text: "yo", ts: 2, read: true },
    ]);
    // Flood: 5000 disposable pairs (single unread to never-seen ids).
    for (let i = 0; i < 5000; i++) {
      rm.playerChat.set("flood" + i + "|x", [
        { from: "flood" + i, to: "never" + i, text: "spam", ts: 3 + i, read: false }]);
    }
    const sent = rm.postPlayerChat(conn,
      { toPlayerId: "bob123", text: "still here?" });
    assert.ok(sent.ok);
    assert.ok(rm.playerChat.has(rm.chatPairKey("alice1", "bob123")),
      "real conversation survives the flood");
    assert.ok(rm.playerChat.size <= 5000);
    assert.ok(rm.playerChat.size < 5000, "batch eviction made room");

    // Guild chat: real channel with history vs one-message flood guilds.
    rm.guildChat.set("guild-real", Array.from({ length: 20 },
      (_, i) => ({ text: "m" + i, ts: i })));
    for (let i = 0; i < 2000; i++) {
      rm.guildChat.set("floodg" + i, [{ text: "spam", ts: i }]);
    }
    const g = rm.postGuildChat(conn, "hello guild");
    assert.ok(g.ok);
    assert.ok(rm.guildChat.has("guild-real"));
    assert.strictEqual(rm.guildChat.get("guild-real").length, 21);
    assert.ok(rm.guildChat.size <= 2000);

    // Profiles: claimed-only (lastSeen 0) evict before real players.
    for (let i = 0; i < 10000; i++) {
      rm.chatProfiles.set("claim" + i, { name: "X", avatar: null, lastSeen: 0 });
    }
    rm.capChatMap(rm.chatProfiles, 10000, (k, p) => !p || !p.lastSeen);
    assert.ok(rm.chatProfiles.has("bob123"), "real profile survives");
    assert.ok(rm.chatProfiles.size <= 10000);
  } finally { rm.dispose(); }
});

/* ---------------- DEV JWT fallback ---------------- */
test("67C auth: no JWT_SECRET -> per-process random secret, old DEV constant cannot forge", () => {
  const saved = process.env.JWT_SECRET;
  delete process.env.JWT_SECRET;
  try {
    const cfg1 = {}, cfg2 = {};
    const s1 = auth.resolveSecret(cfg1);
    const s2 = auth.resolveSecret(cfg2);
    assert.strictEqual(s1, s2, "all in-process callers agree");
    assert.strictEqual(cfg1.jwtSecretIsDevFallback, true);
    assert.ok(s1.length >= 32);
    assert.notStrictEqual(s1, "hk-werewolf-dev-secret-change-me");
    const forged = auth.signToken({ sub: "victim" },
      "hk-werewolf-dev-secret-change-me");
    assert.throws(() => auth.verifyToken(forged, s1));
    const legit = auth.signToken({ sub: "u1" }, s1);
    assert.strictEqual(auth.verifyToken(legit, s1).sub, "u1");
    // Configured secret still wins and clears the flag.
    const cfg3 = { jwtSecret: "real-secret" };
    assert.strictEqual(auth.resolveSecret(cfg3), "real-secret");
    assert.strictEqual(cfg3.jwtSecretIsDevFallback, false);
  } finally {
    if (saved === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = saved;
  }
});

/* ---------------- cloud save ---------------- */
test("67C save: server-owned keys stripped for client, balances clamped", () => {
  const clean = save.sanitizeSaveData({
    "hk-crystals": "1e308",
    "hk-coins": "-50",
    "hk-dodge-cards": "not-a-number",
    "hk-monthly-pass": JSON.stringify({ expiresAt: "2999-01-01" }),
    "HK-IAP-PROCESSED": "{}",
    "hk-iap-first-purchase": "{}",
    "hk-level": "7",
  });
  assert.strictEqual(clean.data["hk-crystals"], "1000000000");
  assert.strictEqual(clean.data["hk-coins"], "0");
  assert.strictEqual(clean.data["hk-dodge-cards"], "0");
  assert.ok(!("hk-monthly-pass" in clean.data));
  assert.ok(!("hk-iap-processed" in clean.data));
  assert.ok(!("hk-iap-first-purchase" in clean.data));
  assert.strictEqual(clean.data["hk-level"], "7");
  assert.ok(clean.removed.includes("hk-monthly-pass"));

  // Merge: client cannot forge/wipe server-owned keys, legacy poisoned
  // server balance heals, empty balance still keeps the server value.
  const merged = save.mergeSaveData(
    { "hk-crystals": "1e999", "hk-monthly-pass": "real-pass",
      "hk-coins": "120" },
    { "hk-crystals": "5", "hk-monthly-pass": "forged", "hk-coins": "" });
  assert.strictEqual(merged["hk-monthly-pass"], "real-pass");
  /* "1e999" is unparseable poison: it heals to the client's value
     instead of winning merge-max forever. A finite-but-huge legacy
     value clamps to the cap. */
  assert.strictEqual(merged["hk-crystals"], "5");
  assert.strictEqual(save.mergeSaveData(
    { "hk-crystals": "1e308" }, { "hk-crystals": "5" })["hk-crystals"],
    "1000000000");
  assert.strictEqual(merged["hk-coins"], "120");
});

test("67C auth save routes: PUT/merge cannot forge or wipe server-owned IAP keys", async () => {
  const db = freshDb();
  let nextBody = null;
  const router = auth.createAuthRouter({
    config: { jwtSecret: "s67" }, db,
    sendJson(res, status, obj) { res.status = status; res.body = obj; },
    readBody: async () => nextBody,
  });
  const call = async (method, path, body, token) => {
    nextBody = body;
    const res = {};
    await router({ method, url: path,
      headers: token ? { authorization: "Bearer " + token } : {},
      socket: { remoteAddress: "203.0.113.9" } }, res,
      new URL("http://x" + path));
    return res;
  };
  const guest = await call("POST", "/api/auth/guest", { name: "G" });
  assert.strictEqual(guest.status, 201);
  const token = guest.body.token;
  const uid = guest.body.user.id;
  // Server (iap.js) wrote the real pass + processed mirror.
  db.upsertSave(uid, { "hk-crystals": "300",
    "hk-monthly-pass": "real-pass", "hk-iap-processed": "{\"t1\":{}}" });
  // Client PUT full-replace with a forged pass and no processed key.
  const put = await call("PUT", "/api/save", { data: {
    "hk-crystals": "999999999999", "hk-monthly-pass": "forged-pass",
    "hk-level": "3" } }, token);
  assert.strictEqual(put.status, 200);
  let got = await call("GET", "/api/save", null, token);
  assert.strictEqual(got.body.data["hk-monthly-pass"], "real-pass");
  assert.strictEqual(got.body.data["hk-iap-processed"], "{\"t1\":{}}");
  assert.strictEqual(got.body.data["hk-crystals"], "1000000000");
  assert.strictEqual(got.body.data["hk-level"], "3");
  // Merge with forged keys likewise keeps the server values.
  const merge = await call("POST", "/api/save/merge", { data: {
    "hk-monthly-pass": "forged-2", "hk-iap-processed": "{}" } }, token);
  assert.strictEqual(merge.status, 200);
  got = await call("GET", "/api/save", null, token);
  assert.strictEqual(got.body.data["hk-monthly-pass"], "real-pass");
  assert.strictEqual(got.body.data["hk-iap-processed"], "{\"t1\":{}}");
});

/* ---------------- Apple native nonce ---------------- */
test("67C oauth: Apple server nonce challenge is single-use; hashed + legacy nonce still work", async () => {
  oauth._clearJwksCache();
  const db = freshDb();
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa",
    { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" });
  const ctx = {
    config: { JWT_SECRET: "test-secret", APPLE_BUNDLE_ID: "hk.example.werewolf" },
    db,
    sendJson(res, status, body) { res.status = status; res.body = body; },
    readBody: async (req) => (req.body === undefined ? {} : req.body),
    fetch: async () => ({ ok: true, status: 200,
      json: async () => ({ keys: [{ ...jwk, kid: "a1", alg: "RS256", use: "sig" }] }) }),
  };
  const router = createOAuthRouter(ctx);
  const call = async (method, path, body) => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; },
      writeHead(s, h) { this.status = s; Object.assign(this.headers, h || {}); },
      end() {} };
    await router({ method, headers: {}, body,
      socket: { remoteAddress: "203.0.113.10" } }, res,
      new URL("http://x" + path));
    return res;
  };
  const nowSec = Math.floor(Date.now() / 1000);
  const sign = (nonce) => {
    const header = Buffer.from(JSON.stringify(
      { alg: "RS256", kid: "a1", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({
      iss: "https://appleid.apple.com", aud: "hk.example.werewolf",
      sub: "apple-sub-67", email: "a@example.com", email_verified: "true",
      nonce, iat: nowSec, exp: nowSec + 600 })).toString("base64url");
    const sig = crypto.sign("sha256",
      Buffer.from(header + "." + payload), privateKey);
    return header + "." + payload + "." + sig.toString("base64url");
  };
  const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

  // Challenge flow: client passes sha256(challenge) to Apple.
  const issued = await call("GET", "/auth/apple/nonce");
  assert.strictEqual(issued.status, 200);
  assert.ok(issued.body.nonce);
  const token = sign(sha(issued.body.nonce));
  const login = await call("POST", "/auth/apple",
    { identityToken: token, serverNonce: issued.body.nonce });
  assert.strictEqual(login.status, 200);
  assert.ok(login.body.token);
  // Replay of the same token+challenge: challenge already consumed.
  const replay = await call("POST", "/auth/apple",
    { identityToken: token, serverNonce: issued.body.nonce });
  assert.strictEqual(replay.status, 401);
  // A challenge we never issued is rejected even if the claim matches.
  const fake = "never-issued-nonce";
  const fakeLogin = await call("POST", "/auth/apple",
    { identityToken: sign(sha(fake)), serverNonce: fake });
  assert.strictEqual(fakeLogin.status, 401);
  // Legacy raw-nonce echo with hashed claim (previously 401).
  const legacy = await call("POST", "/auth/apple",
    { identityToken: sign(sha("raw-nonce")), nonce: "raw-nonce" });
  assert.strictEqual(legacy.status, 200);
  // Legacy no-nonce client still logs in (opt-in until client ships).
  const noNonce = await call("POST", "/auth/apple",
    { identityToken: sign(undefined) });
  assert.strictEqual(noNonce.status, 200);
  // Wrong echoed nonce still rejected.
  const wrong = await call("POST", "/auth/apple",
    { identityToken: sign(sha("right")), nonce: "wrong" });
  assert.strictEqual(wrong.status, 401);
});
