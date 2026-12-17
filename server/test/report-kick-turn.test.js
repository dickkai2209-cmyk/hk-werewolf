"use strict";
/* Report API + admin endpoint + host kick + TURN narrowing.
   Style follows rooms.test.js: real server + raw RFC6455 client, no deps.
   DB is a temp DATA_DIR injected via createServer({db}) so reports never
   touch the dev/prod sqlite file. Admin key below is a throwaway test
   value, not a real credential. */
const test = require("node:test");
const assert = require("node:assert");
const net = require("net");
const crypto = require("crypto");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createServer, loadConfig, REPORT_REASONS } = require("../src/index");
const { getDb, resetDb } = require("../src/db");
const cfTurn = require("../src/cloudflare-turn");

const TEST_ADMIN_KEY = "test-admin-key-not-a-real-credential";
let dataDir, db;

test.before(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "hk-report-test-"));
  db = getDb({ dataDir });
});
test.after(() => {
  resetDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function startApp(t, config) {
  const app = createServer({
    db,
    config: Object.assign(
      { port: 0, host: "127.0.0.1", staticDir: null, phaseTimeoutMs: 0 },
      config || {}),
  });
  const addr = await app.listen(0, "127.0.0.1");
  t.after(() => app.close());
  return { app, port: addr.port };
}

function reqJson(port, method, p, body, headers) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request({
      host: "127.0.0.1", port, path: p, method,
      headers: Object.assign(
        payload ? { "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload) } : {},
        headers || {}),
    }, (res) => {
      let text = "";
      res.on("data", (c) => { text += c; });
      res.on("end", () => resolve({
        status: res.statusCode, headers: res.headers,
        json: text ? JSON.parse(text) : null,
      }));
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

/* Raw RFC6455 client (same approach as rooms.test.js). */
class RawWs {
  constructor(port) {
    this.port = port;
    this.messages = [];
    this.waiters = [];
    this.buffer = Buffer.alloc(0);
    this.closed = new Promise((r) => { this._resolveClosed = r; });
  }
  connect() {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString("base64");
      this.socket = net.connect(this.port, "127.0.0.1", () => {
        this.socket.write(
          "GET /ws HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\n" +
          "Connection: Upgrade\r\nSec-WebSocket-Key: " + key +
          "\r\nSec-WebSocket-Version: 13\r\n\r\n");
      });
      let handshaken = false;
      this.socket.on("data", (chunk) => {
        if (!handshaken) {
          const idx = chunk.indexOf("\r\n\r\n");
          assert.ok(chunk.slice(0, idx).toString().includes("101"), "upgrade 101");
          handshaken = true;
          chunk = chunk.slice(idx + 4);
          resolve();
          if (!chunk.length) return;
        }
        this.buffer = Buffer.concat([this.buffer, chunk]);
        this.drain();
      });
      this.socket.on("error", () => {});
      this.socket.on("close", () => this._resolveClosed());
    });
  }
  drain() {
    for (;;) {
      const buf = this.buffer;
      if (buf.length < 2) return;
      let len = buf[1] & 0x7f;
      let off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (buf.length < off + len) return;
      const opcode = buf[0] & 0x0f;
      const payload = buf.slice(off, off + len);
      this.buffer = buf.slice(off + len);
      if (opcode === 0x9) { this.sendFrame(0xA, payload); continue; }
      if (opcode !== 0x1) continue;
      const msg = JSON.parse(payload.toString("utf8"));
      this.messages.push(msg);
      this.waiters = this.waiters.filter((w) => !w(msg));
    }
  }
  sendFrame(opcode, payload) {
    const mask = crypto.randomBytes(4);
    const len = payload.length;
    let header;
    if (len < 126) { header = Buffer.alloc(2); header[1] = 0x80 | len; }
    else if (len < 65536) { header = Buffer.alloc(4); header[1] = 0x80 | 126; header.writeUInt16BE(len, 2); }
    else { header = Buffer.alloc(10); header[1] = 0x80 | 127; header.writeBigUInt64BE(BigInt(len), 2); }
    header[0] = 0x80 | opcode;
    const masked = Buffer.from(payload);
    for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
    this.socket.write(Buffer.concat([header, mask, masked]));
  }
  send(obj) { this.sendFrame(0x1, Buffer.from(JSON.stringify(obj), "utf8")); }
  waitFor(pred, what, timeoutMs) {
    const found = this.messages.find(pred);
    if (found) return Promise.resolve(found);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout waiting " + what +
        "; got " + this.messages.map((m) => m.type).join(","))), timeoutMs || 5000);
      this.waiters.push((msg) => {
        if (pred(msg)) { clearTimeout(timer); resolve(msg); return true; }
        return false;
      });
    });
  }
  close() { try { this.socket.destroy(); } catch (e) {} }
}

test("REPORT_REASONS matches frontend six verbatim; ADMIN_KEY from env", () => {
  assert.deepStrictEqual(REPORT_REASONS,
    ["辱罵騷擾", "作弊／外掛", "場外作弊", "冒充他人", "不當內容", "其他"]);
  assert.strictEqual(loadConfig({}).adminKey, "");
  assert.strictEqual(loadConfig({ ADMIN_KEY: TEST_ADMIN_KEY }).adminKey, TEST_ADMIN_KEY);
  assert.strictEqual(loadConfig({}).reportRateLimitPerMin, 10);
});

test("report create + validation failures + admin list", async (t) => {
  const { port } = await startApp(t, { adminKey: TEST_ADMIN_KEY });

  const ok = await reqJson(port, "POST", "/api/reports", {
    targetId: "player123", targetName: "壞人甲", reason: "作弊／外掛",
    detail: "疑似場外睇牌", roomCode: "ABC234",
    reporterId: "me456", reporterName: "舉報者",
  });
  assert.strictEqual(ok.status, 201);
  assert.strictEqual(ok.json.ok, true);
  assert.strictEqual(ok.json.status, "received");
  assert.ok(typeof ok.json.id === "string" && ok.json.id.length > 2);
  assert.strictEqual(ok.headers["access-control-allow-origin"], "*");

  const badReason = await reqJson(port, "POST", "/api/reports",
    { targetId: "x1", reason: "唔鍾意佢" });
  assert.strictEqual(badReason.status, 400);
  assert.strictEqual(badReason.json.error, "invalid_reason");

  const noTarget = await reqJson(port, "POST", "/api/reports",
    { reason: "其他" });
  assert.strictEqual(noTarget.status, 400);
  assert.strictEqual(noTarget.json.error, "target_required");

  const tooLong = await reqJson(port, "POST", "/api/reports",
    { targetName: "某人", reason: "其他", detail: "x".repeat(1001) });
  assert.strictEqual(tooLong.status, 400);
  assert.strictEqual(tooLong.json.error, "field_too_long");
  assert.strictEqual(tooLong.json.field, "detail");

  const wrongMethod = await reqJson(port, "GET", "/api/reports");
  assert.strictEqual(wrongMethod.status, 405);

  // Admin: correct key lists the stored report with all fields.
  const list = await reqJson(port, "GET", "/api/admin/reports?limit=50",
    undefined, { "x-admin-key": TEST_ADMIN_KEY });
  assert.strictEqual(list.status, 200);
  assert.strictEqual(list.json.ok, true);
  const rec = list.json.reports.find((r) => r.id === ok.json.id);
  assert.ok(rec, "created report is listed");
  assert.strictEqual(rec.targetId, "player123");
  assert.strictEqual(rec.targetName, "壞人甲");
  assert.strictEqual(rec.reason, "作弊／外掛");
  assert.strictEqual(rec.detail, "疑似場外睇牌");
  assert.strictEqual(rec.roomCode, "ABC234");
  assert.strictEqual(rec.reporterId, "me456");
  assert.strictEqual(rec.reporterName, "舉報者");
  assert.strictEqual(rec.status, "received");
  assert.ok(rec.ts);

  const limited = await reqJson(port, "GET", "/api/admin/reports?limit=1",
    undefined, { "x-admin-key": TEST_ADMIN_KEY });
  assert.strictEqual(limited.json.reports.length, 1);
});

test("admin disabled 503 without ADMIN_KEY; wrong/missing key 401", async (t) => {
  const off = await startApp(t, { adminKey: "" });
  const disabled = await reqJson(off.port, "GET", "/api/admin/reports",
    undefined, { "x-admin-key": TEST_ADMIN_KEY });
  assert.strictEqual(disabled.status, 503);
  assert.strictEqual(disabled.json.error, "admin_disabled");

  const on = await startApp(t, { adminKey: TEST_ADMIN_KEY });
  const wrong = await reqJson(on.port, "GET", "/api/admin/reports",
    undefined, { "x-admin-key": "wrong-key" });
  assert.strictEqual(wrong.status, 401);
  assert.strictEqual(wrong.json.error, "unauthorized");
  const missing = await reqJson(on.port, "GET", "/api/admin/reports");
  assert.strictEqual(missing.status, 401);
});

test("report rate limit per IP per minute", async (t) => {
  const { port } = await startApp(t, { reportRateLimitPerMin: 3 });
  for (let i = 0; i < 3; i++) {
    const r = await reqJson(port, "POST", "/api/reports",
      { targetId: "spam" + i, reason: "辱罵騷擾" });
    assert.strictEqual(r.status, 201, "attempt " + (i + 1));
  }
  const over = await reqJson(port, "POST", "/api/reports",
    { targetId: "spam3", reason: "辱罵騷擾" });
  assert.strictEqual(over.status, 429);
  assert.strictEqual(over.json.error, "rate_limited");
  assert.ok(over.json.retryAfterSec >= 1);
});

test("welcome has no iceServers; room_joined does; /api/config clean", async (t) => {
  const { port } = await startApp(t, {});
  const cfg = await reqJson(port, "GET", "/api/config");
  assert.strictEqual(cfg.json.iceServers, undefined);
  assert.strictEqual(cfg.json.turnConfigured, false);

  const a = new RawWs(port);
  await a.connect();
  t.after(() => a.close());
  const welcome = await a.waitFor((m) => m.type === "welcome", "welcome");
  assert.strictEqual(welcome.iceServers, undefined);
  assert.ok(Array.isArray(welcome.boards));

  a.send({ type: "create_room", board: "6-rookie", name: "房主" });
  const joined = await a.waitFor((m) => m.type === "room_joined", "joined");
  assert.ok(Array.isArray(joined.iceServers) && joined.iceServers.length >= 1);
  assert.ok(String(joined.iceServers[0].urls).startsWith("stun:"));
});

test("cloudflare TURN TTL is 7200s with renewal margin under half", () => {
  assert.strictEqual(cfTurn.TTL_SEC, 7200);
  assert.ok(cfTurn.RENEW_MARGIN_MS > 0);
  assert.ok(cfTurn.RENEW_MARGIN_MS < (cfTurn.TTL_SEC * 1000) / 2);
});

test("host kick: non-host/self rejected, kick reseats, token dead, seat reused", async (t) => {
  const { port } = await startApp(t, {});
  const host = new RawWs(port), guest = new RawWs(port),
    third = new RawWs(port), late = new RawWs(port), zombie = new RawWs(port);
  await Promise.all([host, guest, third].map((c) => c.connect()));
  t.after(() => [host, guest, third, late, zombie].forEach((c) => c.close()));

  host.send({ type: "create_room", board: "6-rookie", name: "房主" });
  const hostJoined = await host.waitFor((m) => m.type === "room_joined", "host joined");
  guest.send({ type: "join_room", code: hostJoined.code, name: "被踢者" });
  const guestJoined = await guest.waitFor((m) => m.type === "room_joined", "guest joined");
  third.send({ type: "join_room", code: hostJoined.code, name: "第三者" });
  const thirdJoined = await third.waitFor((m) => m.type === "room_joined", "third joined");
  assert.strictEqual(guestJoined.seat, 2);
  assert.strictEqual(thirdJoined.seat, 3);

  // Non-host cannot kick.
  guest.send({ type: "kick_player", seat: 3 });
  const notHost = await guest.waitFor(
    (m) => m.type === "error" && m.code === "host_only", "host_only");
  assert.ok(notHost);

  // Host cannot kick self; bad seat rejected.
  host.send({ type: "kick_player", seat: hostJoined.seat });
  await host.waitFor(
    (m) => m.type === "error" && m.code === "cannot_kick_self", "cannot_kick_self");
  host.send({ type: "kick_player", seat: 6 });
  await host.waitFor(
    (m) => m.type === "error" && m.code === "bad_target", "bad_target");

  // Host kicks seat 2.
  host.send({ type: "kick_player", seat: 2 });
  const kicked = await guest.waitFor((m) => m.type === "kicked", "kicked msg");
  assert.strictEqual(kicked.message, "你已被房主移出房間");
  assert.strictEqual(kicked.code, hostJoined.code);
  await Promise.race([
    guest.closed,
    new Promise((_, rej) => setTimeout(() => rej(new Error("kicked socket not closed")), 3000)),
  ]);

  const notice = await host.waitFor((m) => m.type === "player_kicked", "player_kicked");
  assert.strictEqual(notice.seat, 2);
  assert.strictEqual(notice.name, "被踢者");
  assert.strictEqual(notice.bySeat, 1);

  // Third player reseated 3 -> 2, and room_state agrees.
  const reseat = await third.waitFor((m) => m.type === "seat_changed", "seat_changed");
  assert.strictEqual(reseat.oldSeat, 3);
  assert.strictEqual(reseat.seat, 2);
  const state = await host.waitFor((m) => m.type === "room_state" &&
    m.players.length === 2 &&
    m.players.some((p) => p.name === "第三者" && p.seat === 2),
    "state after kick");
  assert.deepStrictEqual(state.players.map((p) => p.seat), [1, 2]);
  assert.deepStrictEqual(state.players.map((p) => p.name), ["房主", "第三者"]);

  // Kicked token no longer reconnects.
  await zombie.connect();
  zombie.send({ type: "reconnect", code: hostJoined.code, token: guestJoined.token });
  const dead = await zombie.waitFor((m) => m.type === "error", "dead token");
  assert.strictEqual(dead.code, "bad_token");

  // Next joiner takes seat 3 (no duplicate seat from the gap).
  await late.connect();
  late.send({ type: "join_room", code: hostJoined.code, name: "後來者" });
  const lateJoined = await late.waitFor((m) => m.type === "room_joined", "late joined");
  assert.strictEqual(lateJoined.seat, 3);
});

test("kick after game start is rejected with game_started", async (t) => {
  const { port } = await startApp(t, {});
  const host = new RawWs(port), guest = new RawWs(port);
  await Promise.all([host.connect(), guest.connect()]);
  t.after(() => { host.close(); guest.close(); });

  host.send({ type: "create_room", board: "6-rookie", name: "房主" });
  const hostJoined = await host.waitFor((m) => m.type === "room_joined", "host joined");
  guest.send({ type: "join_room", code: hostJoined.code, name: "玩家" });
  await guest.waitFor((m) => m.type === "room_joined", "guest joined");
  guest.send({ type: "ready", ready: true });
  await host.waitFor((m) => m.type === "room_state" &&
    m.players.every((p) => p.ready), "all ready");
  host.send({ type: "start" });
  await host.waitFor((m) => m.type === "room_state" && m.started, "started");

  host.send({ type: "kick_player", seat: 2 });
  const err = await host.waitFor(
    (m) => m.type === "error" && m.code === "game_started", "game_started kick");
  assert.ok(err.message.includes("開局後唔可以踢人"));
  // Guest is untouched: still in the started room.
  assert.strictEqual(
    guest.messages.some((m) => m.type === "kicked"), false);
});
