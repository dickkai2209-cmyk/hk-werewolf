"use strict";
/* ninefix68-C server deep-sweep regressions (base: 67C candidate):
   index static-NUL crash / readBody abort hang / spectate-delay
   snapshot leak + drop-oldest / heartbeat terminate, ws pipelined
   head frame + reserved close-code echo, TURN mint-failure backoff,
   rooms stale-socket host loss / prev-token double-lost / room-code
   enumeration bound / chat bidi / directory scan bound / queue place
   kept on already_in_room, auth name-fallback cleaning / taken-email
   quota / PUT save overlay race, social 413 + guild-text cleaning,
   oauth JWKS stale+inflight / malformed-email linking, iap google
   token inflight + __proto__ txn mirror, db provider cross-form
   uniqueness / float limits / empty email / multi-write atomicity,
   engine checkWin idempotence. No balance values touched. */
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("node:crypto");
const http = require("node:http");
const net = require("node:net");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { RoomManager } = require("../src/rooms");
const { createServer, readBody, wrapConnForRooms } = require("../src/index");
const { attachWebSocket } = require("../src/ws");
const { createAuthRouter } = require("../src/auth");
const { getDb, resetDb } = require("../src/db");
const oauth = require("../src/oauth")._internals;
const iap = require("../src/iap")._internals;
const { Game, DECKS } = require("../src/game-engine");

function freshDb() { resetDb(); return getDb({ backend: "memory" }); }
function driveConn(rm, ip) {
  const c = { sent: [], closed: false, clientIp: ip || null, handlers: {},
    send(o) { c.sent.push(o); return true; },
    on(e, cb) { c.handlers[e] = cb; return c; },
    close() { c.closed = true; if (c.handlers.close) c.handlers.close(); },
    ping() {}, terminate() { c.closed = true; } };
  rm.handleConnection(c, []);
  c.say = (msg) => c.handlers.message(JSON.stringify(msg));
  return c;
}

/* ---------------- index ---------------- */
test("68C index: static %00 is 404 not a process crash; readBody abort settles", async () => {
  const db = freshDb();
  const app = createServer({ db, config: { staticDir: os.tmpdir(),
    host: "127.0.0.1", port: 0 } });
  const addr = await app.listen(0, "127.0.0.1");
  const get = (p) => new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port: addr.port, path: p }, (r) => {
      let d = ""; r.on("data", (c) => { d += c; });
      r.on("end", () => resolve([r.statusCode, d]));
    }).on("error", reject);
  });
  try {
    const [nulStatus] = await get("/%00");
    assert.strictEqual(nulStatus, 404);
    const [healthStatus, healthBody] = await get("/health");
    assert.strictEqual(healthStatus, 200, "server survived the NUL request");
    assert.ok(JSON.parse(healthBody).ok);
  } finally { await app.close(); }

  const req = new EventEmitter();
  const pending = readBody(req, 1024);
  req.emit("data", Buffer.from('{"a":'));
  req.emit("aborted");
  await assert.rejects(pending, /body_aborted/);
  resetDb();
});

test("68C index: spectate delay snapshots payload and evicts oldest, not newest", async () => {
  const sent = [];
  const conn = { sent, isAlive: true, closed: false,
    send(o) { sent.push(o); return true; },
    on() {}, ping() {}, close() {}, terminate() {} };
  const facade = wrapConnForRooms(conn, [{ urls: "stun:x" }],
    { connRoom: new Map() }, 40, "203.0.113.1");
  facade.send({ type: "room_joined", spectator: true, code: "ABCDEF" });
  const log = [{ text: "day1" }];
  facade.send({ type: "room_state", log, marker: 0 });
  log.push({ text: "SECRET inside delay window" });
  await new Promise((r) => setTimeout(r, 90));
  const held = sent.find((m) => m.type === "room_state");
  assert.deepStrictEqual(held.log, [{ text: "day1" }],
    "held snapshot must not leak later log entries");

  // Queue cap: 501 held states, oldest evicted, newest delivered.
  sent.length = 0;
  const facade2 = wrapConnForRooms(conn, [{ urls: "stun:x" }],
    { connRoom: new Map() }, 40, "203.0.113.1");
  facade2.send({ type: "room_joined", spectator: true, code: "ABCDEF" });
  for (let i = 0; i < 501; i++) {
    facade2.send({ type: "room_state", log: [], marker: i });
  }
  await new Promise((r) => setTimeout(r, 90));
  const states = sent.filter((m) => m.type === "room_state");
  assert.strictEqual(states.length, 500);
  assert.strictEqual(states[states.length - 1].marker, 500,
    "newest state delivered");
  assert.ok(!states.some((m) => m.marker === 0), "oldest evicted");
});

/* ---------------- ws + TURN ---------------- */
test("68C ws: pipelined head frame delivered; reserved close code not echoed", async () => {
  const server = http.createServer((req, res) => res.end("ok"));
  const got = [];
  attachWebSocket(server, "/ws", (conn) => {
    conn.on("message", (t) => got.push(t));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const key = crypto.randomBytes(16).toString("base64");
  const masked = (opcode, payload) => {
    const mask = crypto.randomBytes(4);
    const body = Buffer.from(payload);
    for (let i = 0; i < body.length; i++) body[i] ^= mask[i % 4];
    return Buffer.concat(
      [Buffer.from([0x80 | opcode, 0x80 | payload.length]), mask, body]);
  };
  try {
    await new Promise((resolve) => {
      const sock = net.connect(port, "127.0.0.1", () => {
        sock.write("GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\n" +
          "Connection: Upgrade\r\nSec-WebSocket-Key: " + key +
          "\r\nSec-WebSocket-Version: 13\r\n\r\n");
        sock.write(masked(0x1, Buffer.from("hello")));
        // Reserved close code 1006 must be answered as 1000.
        const code = Buffer.alloc(2); code.writeUInt16BE(1006, 0);
        setTimeout(() => sock.write(masked(0x8, code)), 50);
      });
      let buf = Buffer.alloc(0);
      sock.on("data", (c) => { buf = Buffer.concat([buf, c]); });
      setTimeout(() => {
        assert.deepStrictEqual(got, ["hello"],
          "first pipelined frame not lost");
        assert.ok(buf.includes(Buffer.from([0x88, 0x02, 0x03, 0xe8])),
          "close echoed as 1000, not reserved 1006");
        sock.destroy(); resolve();
      }, 250);
    });
  } finally { server.close(); }
});

test("68C turn: mint failure backs off; legacy throw cannot escape", async () => {
  process.env.CF_TURN_KEY_ID = "k68";
  process.env.CF_TURN_API_TOKEN = "t68";
  const cf = require("../src/cloudflare-turn");
  cf._resetCache();
  let calls = 0;
  const failFetch = async () => {
    calls++;
    return { ok: false, status: 500, json: async () => ({}) };
  };
  try {
    for (let i = 0; i < 5; i++) {
      const r = await cf.getIceServers(
        () => ({ iceServers: [{ urls: "stun:x" }], turn: false }), failFetch);
      assert.strictEqual(r.provider, "stun-only");
    }
    assert.strictEqual(calls, 1, "one mint attempt, then backoff");
    const r2 = await cf.getIceServers(() => { throw new Error("boom"); },
      failFetch);
    assert.deepStrictEqual(r2.iceServers, []);
  } finally {
    cf._resetCache();
    delete process.env.CF_TURN_KEY_ID;
    delete process.env.CF_TURN_API_TOKEN;
  }
});

/* ---------------- rooms ---------------- */
test("68C rooms: stale-socket reconnect keeps host; prev token survives two lost joins", () => {
  const rm = new RoomManager({});
  try {
    const host = driveConn(rm, "203.0.113.2");
    const guest = driveConn(rm, "203.0.113.3");
    host.say({ type: "create_room", board: "6-rookie", name: "Host" });
    const joined = host.sent.find((m) => m.type === "room_joined");
    guest.say({ type: "join_room", code: joined.code, name: "Guest" });
    // Host reconnects while the old socket is still open.
    const host2 = driveConn(rm, "203.0.113.2");
    host2.say({ type: "reconnect", code: joined.code, token: joined.token });
    const rejoined = host2.sent.find((m) => m.type === "room_joined");
    assert.strictEqual(rejoined.host, true, "host not demoted by stale close");
    const room = rm.rooms.get(joined.code);
    assert.strictEqual(room.players[0].host, true);
    assert.strictEqual(room.players[1].host, false);

    // Two lost room_joined in a row: original token still retries
    // within its grace window.
    const rm2 = new RoomManager({});
    try {
      const a = driveConn(rm2);
      a.say({ type: "create_room", board: "6-rookie", name: "A" });
      const j = a.sent.find((m) => m.type === "room_joined");
      a.close();
      assert.ok(!rm2.reconnect(j.code, j.token).error, "retry 1");
      assert.ok(!rm2.reconnect(j.code, j.token).error, "retry 2");
      assert.ok(!rm2.reconnect(j.code, j.token).error, "retry 3");
      // Connected seat: grace tokens cannot hijack.
      const p = rm2.rooms.get(j.code).players[0];
      p.connected = true;
      assert.strictEqual(rm2.reconnect(j.code, j.token).error, "bad_token");
    } finally { rm2.dispose(); }
  } finally { rm.dispose(); }
});

test("68C rooms: code enumeration bound, chat bidi strip, directory bound, queue place kept", () => {
  const rm = new RoomManager({
    resolveUserId: (t) => (t === "seated-token" ? "u_seated" : null) });
  try {
    const attacker = driveConn(rm, "203.0.113.9");
    for (let i = 0; i < 120; i++) {
      attacker.say({ type: "join_room", code: "ZZZZZZ", name: "X" });
    }
    attacker.sent.length = 0;
    attacker.say({ type: "join_room", code: "ZZZZZZ", name: "X" });
    assert.ok(attacker.sent.some(
      (m) => m.code === "room_lookup_rate_limited"));
    // A different IP is unaffected.
    const other = driveConn(rm, "203.0.113.10");
    other.say({ type: "join_room", code: "ZZZZZZ", name: "Y" });
    assert.ok(other.sent.some((m) => m.code === "room_not_found"));

    // Chat text bidi/zero-width stripped.
    const alice = { sent: [], send(o) { alice.sent.push(o); return true; },
      close() {}, on() { return alice; } };
    rm.presence.set(alice, { playerId: "alice1", name: "Alice",
      avatar: null, guildId: null, guildName: null });
    const dm = rm.postPlayerChat(alice,
      { toPlayerId: "bob123", text: "hi\u202eevil\u200b!" });
    assert.ok(dm.ok);
    assert.ok(!/[\u202e\u200b]/.test(dm.message.text));

    // Directory scan bound per conn.
    const dir = driveConn(rm, "203.0.113.11");
    dir.say({ type: "presence_hello", playerId: "diruser1",
      name: "Dir", presenceToken: null });
    for (let i = 0; i < 121; i++) dir.say({ type: "chat_directory" });
    assert.ok(dir.sent.some((m) => m.code === "directory_rate_limited"));

    // Queue place kept when queue_join hits already_in_room.
    const seated = driveConn(rm, "203.0.113.12");
    seated.say({ type: "create_room", board: "6-rookie", name: "S",
      authToken: "seated-token" });
    const queued = driveConn(rm, "203.0.113.13");
    queued.say({ type: "queue_join", board: "6-rookie", name: "Q" });
    assert.strictEqual(rm.matchQueue.length, 1);
    queued.say({ type: "queue_join", board: "8-standard", name: "Q",
      authToken: "seated-token" });
    assert.ok(queued.sent.some((m) => m.code === "already_in_room"));
    assert.strictEqual(rm.matchQueue.length, 1,
      "existing queue entry not dropped by the error");
    assert.strictEqual(rm.matchQueue[0].board, "6-rookie");
  } finally { rm.dispose(); }
});

/* ---------------- auth ---------------- */
test("68C auth: name fallback cleaned; taken-email flood keeps quota; PUT overlay race", async () => {
  const db = freshDb();
  let nextBody = null;
  const router = createAuthRouter({
    config: { jwtSecret: "s68" }, db,
    sendJson(res, status, obj) { res.status = status; res.body = obj; },
    readBody: async () => nextBody,
  });
  const call = async (method, pathname, body, headers) => {
    nextBody = body;
    const res = {};
    await router({ method, url: pathname, headers: headers || {},
      socket: { remoteAddress: "203.0.113.20" } }, res,
      new URL("http://x" + pathname));
    return res;
  };
  const first = await call("POST", "/api/auth/register",
    { email: "taken@example.com", password: "password-68" });
  assert.strictEqual(first.status, 201);
  for (let i = 0; i < 70; i++) {
    const r = await call("POST", "/api/auth/register",
      { email: "taken@example.com", password: "password-68" });
    assert.strictEqual(r.status, 409);
  }
  const fresh = await call("POST", "/api/auth/register",
    { email: "\u202e" + "a".repeat(60) + "@example.com",
      password: "password-68" });
  assert.strictEqual(fresh.status, 201,
    "taken-email attempts did not burn the creation quota");
  assert.ok(!fresh.body.user.name.includes("\u202e"),
    "email-local-part fallback name cleaned");
  assert.ok([...fresh.body.user.name].length <= 24);

  // PUT save: a grant landing between overlay read and write is
  // preserved by the version-retry (no client baseVersion).
  const user = db.createUser({ email: "put@example.com",
    provider: "email", name: "Put" });
  db.upsertSave(user.id, { "hk-crystals": "10",
    "hk-monthly-pass": "old-pass" }, 0);
  const realUpsert = db.upsertSave.bind(db);
  let raced = false;
  db.upsertSave = (uid, data, baseVersion) => {
    if (!raced) {
      raced = true;
      const cur = db.getSave(uid);
      realUpsert(uid, Object.assign({}, cur.data,
        { "hk-monthly-pass": "granted-pass" }), cur.version);
      const e = new Error("save version conflict");
      e.code = "VERSION_CONFLICT";
      throw e;
    }
    return realUpsert(uid, data, baseVersion);
  };
  const { signToken } = require("../src/auth");
  const token = signToken({ sub: user.id, provider: "email" }, "s68");
  const put = await call("PUT", "/api/save",
    { data: { "hk-crystals": "10", "hk-monthly-pass": "forged" } },
    { authorization: "Bearer " + token });
  assert.strictEqual(put.status, 200);
  assert.strictEqual(db.getSave(user.id).data["hk-monthly-pass"],
    "granted-pass", "concurrent grant not rolled back by stale overlay");
  resetDb();
});

/* ---------------- db ---------------- */
test("68C db: provider cross-form uniqueness, float limits, empty email, atomicity", () => {
  for (const backend of ["memory", "json"]) {
    resetDb();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "b68db-"));
    const db = backend === "memory" ? getDb({ backend })
      : getDb({ backend, dataDir: dir });
    const g = db.createUser({ email: "g@example.com", provider: "google",
      providerId: "sub68", name: "G" });
    const e = db.createUser({ email: "e@example.com", provider: "email",
      name: "E" });
    assert.throws(
      () => db.updateUser(e.id, { providerId: "google:sub68" }),
      (err) => err.code === "PROVIDER_TAKEN",
      backend + ": cross-form link blocked");
    assert.strictEqual(db.listReports(1.5).length, 0);
    assert.strictEqual(db.listGuilds("", 1.5).length, 0);
    assert.strictEqual(db.listMatchHistory(g.id, 1.5).length, 0);
    // Empty email is null, not a unique-index collision.
    db.createUser({ email: "", provider: "guest", name: "G1" });
    db.createUser({ email: "  ", provider: "guest", name: "G2" });
    // createGuild for an already-member owner leaves no orphan guild.
    const guild = db.createGuild(g.id, "Guild68", {});
    assert.throws(() => db.createGuild(g.id, "Guild68B", {}),
      (err) => err.code === "ALREADY_IN_GUILD");
    assert.strictEqual(db.getGuildByNameKey("guild68b"), null,
      backend + ": no orphan guild squatting the name");
    // Owner delete transfers + roles stay consistent.
    const member = db.createUser({ email: "m@example.com",
      provider: "email", name: "M" });
    db.addGuildMember(guild.id, member.id, "member");
    db.deleteUser(g.id);
    const after = db.getGuildById(guild.id);
    assert.strictEqual(after.ownerId, member.id);
    assert.strictEqual(db.getGuildMembership(member.id).role, "owner");
    resetDb();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* ---------------- oauth / iap ---------------- */
test("68C oauth: JWKS inflight dedupe + stale cache on refresh failure", async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa",
    { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" });
  jwk.kid = "k68"; jwk.alg = "RS256"; jwk.use = "sig";
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const t0 = Date.now();
  const payload = { iss: "https://accounts.google.com",
    aud: "client68", sub: "sub68", email: "o@example.com",
    email_verified: true, exp: Math.floor(t0 / 1000) + 3 * 3600 };
  const input = b64({ alg: "RS256", kid: "k68" }) + "." + b64(payload);
  const sig = crypto.sign("sha256", Buffer.from(input), privateKey)
    .toString("base64url");
  const token = input + "." + sig;
  oauth._clearJwksCache();
  let fetches = 0;
  const okFetch = async () => {
    fetches++;
    await new Promise((r) => setTimeout(r, 20));
    return { ok: true, status: 200,
      json: async () => ({ keys: [jwk] }) };
  };
  const ctx = { fetch: okFetch, now: t0 };
  const [a, b] = await Promise.all([
    oauth.verifyGoogleIdToken(ctx, token, "client68", null),
    oauth.verifyGoogleIdToken(ctx, token, "client68", null),
  ]);
  assert.strictEqual(a.sub, "sub68");
  assert.strictEqual(b.sub, "sub68");
  assert.strictEqual(fetches, 1, "concurrent JWKS fetches deduped");
  // Two hours later the cache is stale and the fetch fails: the
  // held keys still verify instead of failing every login.
  const staleCtx = { now: t0 + 2 * 3600 * 1000,
    fetch: async () => { throw new Error("network down"); } };
  const c = await oauth.verifyGoogleIdToken(staleCtx, token,
    "client68", null);
  assert.strictEqual(c.sub, "sub68", "stale JWKS served on refresh failure");
  oauth._clearJwksCache();
});

test("68C iap: google token mint deduped; __proto__ txn mirror survives", async () => {
  const { privateKey } = crypto.generateKeyPairSync("rsa",
    { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  let tokenCalls = 0;
  const fetchStub = async (url) => {
    if (String(url).includes("oauth2.googleapis.com/token")) {
      tokenCalls++;
      await new Promise((r) => setTimeout(r, 20));
      return { ok: true, status: 200,
        json: async () => ({ access_token: "at68", expires_in: 3600 }) };
    }
    return { ok: true, status: 200, json: async () => ({
      purchaseState: 0, acknowledgementState: 1,
      orderId: "GPA.68", purchaseTimeMillis: "1700000000000" }) };
  };
  const ctx = { fetch: fetchStub, config: {
    GOOGLE_PLAY_PACKAGE_NAME: "hk.example",
    GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: "svc68@example.com", private_key: pem }) } };
  const google = iap.googlePlayConfig(ctx);
  const product = { type: "crystal_pack", productId: "hk.crystals.80" };
  const body = { purchaseToken: "tok68" };
  const [v1, v2] = await Promise.all([
    iap.verifyGooglePurchase(ctx, google, product, body),
    iap.verifyGooglePurchase(ctx, google, product, body),
  ]);
  assert.strictEqual(v1.transactionId, "GPA.68");
  assert.strictEqual(v2.transactionId, "GPA.68");
  assert.strictEqual(tokenCalls, 1, "access-token mint deduped");

  const db = freshDb();
  const user = db.createUser({ email: "proto@example.com",
    provider: "email", name: "Proto" });
  const grantCtx = { db };
  const prod = { type: "crystal_pack", productId: "hk.crystals.80",
    baseCrystals: 80, bonusCrystals: 0, firstPurchaseDouble: false,
    immediateCrystals: 80, totalCrystals: 80, dailyCrystals: 0,
    durationDays: 0 };
  // computeGrant reads catalogue fields off the product object.
  const first = await iap.applyGrant(grantCtx, { userId: user.id,
    product: prod, transactionId: "__proto__", platform: "apple",
    verified: null });
  assert.strictEqual(first.alreadyGranted, false);
  const second = await iap.applyGrant(grantCtx, { userId: user.id,
    product: prod, transactionId: "__proto__", platform: "apple",
    verified: null });
  assert.strictEqual(second.alreadyGranted, true,
    "__proto__ mirror entry persisted as own property");
  resetDb();
});

/* ---------------- engine ---------------- */
test("68C engine: checkWin is idempotent", () => {
  const board = "6-rookie";
  const size = DECKS[board].length;
  const players = Array.from({ length: size }, (_, i) => ({
    seat: i + 1, name: "P" + (i + 1), isBot: true, connected: true,
    ready: true, alive: true }));
  let overs = 0;
  const game = new Game(board, players,
    (ev) => { if (ev.type === "game_over") overs++; },
    { phaseTimeoutMs: 0 });
  game.lockedWinner = "good";
  assert.strictEqual(game.checkWin(), true);
  const statsAfterFirst = JSON.stringify(game.stats);
  assert.strictEqual(game.checkWin(), true);
  assert.strictEqual(overs, 1, "game_over emitted once");
  assert.strictEqual(JSON.stringify(game.stats), statsAfterFirst,
    "scores not double-added");
  game.dispose();
});
