"use strict";
/* ninefix63-D server deep-sweep regressions (base live ninefix62):
   prototype-key boards, cloud-save key case bypass, room-password
   lock surviving reconnect, WS protocol validation, static-file
   traversal/malformed-URI, voice relay cap + mic-state flood,
   account-creation flood limit. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { EventEmitter } = require("events");
const { RoomManager } = require("../src/rooms");
const { Game } = require("../src/game-engine");
const save = require("../src/save");
const { WsConnection } = require("../src/ws");
const { createServer } = require("../src/index");
const { createAuthRouter } = require("../src/auth");

test("63D proto-key boards are unsupported everywhere", () => {
  for (const board of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    const rm = new RoomManager({});
    assert.strictEqual(rm.createRoom(board, "甲", null, true, null, null, null).error,
      "unsupported_board", board);
    assert.strictEqual(rm.quickMatch(board, "甲", null, null, null).error,
      "unsupported_board", board);
    assert.strictEqual(rm.joinQueue({ send() {} }, () => {}, { board }).error,
      "unsupported_board", board);
    rm.dispose();
    assert.throws(() => new Game(board, [], () => {}, { phaseTimeoutMs: 0 }),
      /unsupported_board/, board);
  }
});

test("63D cloud-save reserved keys are case-insensitive, keys normalised", () => {
  assert.strictEqual(save.isSyncableKey("HK-AUTH-TOKEN"), false);
  assert.strictEqual(save.isSyncableKey("Hk-Tester"), false);
  const out = save.sanitizeSaveData(
    { "HK-AUTH-TOKEN": "x", "HK-COINS": "7", "hk-coins": "3" });
  assert.deepStrictEqual(out.data, { "hk-coins": "7" });
  assert.deepStrictEqual(
    save.mergeSaveData({ "hk-coins": "100" }, { "HK-COINS": "1" }),
    { "hk-coins": "100" });
});

test("63D room-password lock survives reconnect from same IP", () => {
  const rm = new RoomManager({});
  const room = rm.createRoom("6-rookie", "甲", null, false, "1234", null, null).room;
  for (let i = 0; i < 5; i++) {
    rm.gatedPassword({ clientIp: "203.0.113.7" }, room, "0000");
  }
  assert.strictEqual(
    rm.gatedPassword({ clientIp: "203.0.113.7" }, room, "1234"),
    "too_many_attempts", "fresh conn, same IP stays locked");
  assert.strictEqual(
    rm.gatedPassword({ clientIp: "198.51.100.9" }, room, "1234"), null,
    "different IP unaffected");
  rm.dispose();
});

function fakeWs() {
  const sock = new EventEmitter();
  sock.destroyed = false;
  sock.write = () => true;
  sock.end = () => {};
  sock.destroy = () => { sock.destroyed = true; };
  const conn = new WsConnection(sock);
  const msgs = [];
  conn.on("message", (m) => msgs.push(m));
  return { sock, conn, msgs };
}
function wsFrame(fin, opcode, payload, rsv) {
  const p = Buffer.from(payload);
  const mask = Buffer.from([1, 2, 3, 4]);
  const masked = Buffer.from(p.map((b, i) => b ^ mask[i % 4]));
  let head;
  if (p.length < 126) { head = Buffer.alloc(2); head[1] = 0x80 | p.length; }
  else {
    head = Buffer.alloc(4); head[1] = 0x80 | 126;
    head.writeUInt16BE(p.length, 2);
  }
  head[0] = (fin ? 0x80 : 0) | (rsv || 0) | opcode;
  return Buffer.concat([head, mask, masked]);
}

test("63D ws rejects interleaved/fragmented-control/oversized-control/RSV", () => {
  let f = fakeWs();
  f.sock.emit("data", wsFrame(false, 0x1, "hel"));
  f.sock.emit("data", wsFrame(true, 0x1, "XYZ"));
  f.sock.emit("data", wsFrame(true, 0x0, "lo"));
  assert.strictEqual(f.conn.closed, true);
  assert.deepStrictEqual(f.msgs, [], "no message delivered after fail");

  f = fakeWs();
  f.sock.emit("data", wsFrame(false, 0x9, "pi"));
  assert.strictEqual(f.conn.closed, true, "fragmented ping");

  f = fakeWs();
  f.sock.emit("data", wsFrame(true, 0x9, "x".repeat(200)));
  assert.strictEqual(f.conn.closed, true, "oversized ping");

  f = fakeWs();
  f.sock.emit("data", wsFrame(true, 0x1, "hi", 0x40));
  assert.strictEqual(f.conn.closed, true, "RSV1");
  assert.deepStrictEqual(f.msgs, []);

  f = fakeWs(); // well-formed fragmented text still works
  f.sock.emit("data", wsFrame(false, 0x1, "hel"));
  f.sock.emit("data", wsFrame(true, 0x9, "p")); // control may interleave
  f.sock.emit("data", wsFrame(true, 0x0, "lo"));
  assert.deepStrictEqual(f.msgs, ["hello"]);
  assert.strictEqual(f.conn.closed, false);
});

test("63D static: encoded sibling traversal 404, malformed URI no hang", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hk63-"));
  fs.mkdirSync(path.join(root, "hotspots"));
  fs.mkdirSync(path.join(root, "hotspots-secret"));
  fs.writeFileSync(path.join(root, "hotspots", "index.html"), "<head></head>ok");
  fs.writeFileSync(path.join(root, "hotspots-secret", "secret.txt"), "SECRET");
  const app = createServer({
    config: { staticDir: path.join(root, "hotspots") }, db: null,
  });
  const addr = await app.listen(0, "127.0.0.1");
  const get = (p) => new Promise((resolve) => {
    const r = http.get({ host: "127.0.0.1", port: addr.port, path: p },
      (resp) => {
        let d = "";
        resp.on("data", (c) => { d += c; });
        resp.on("end", () => resolve({ status: resp.statusCode, body: d }));
      });
    r.on("error", (e) => resolve({ status: 0, body: e.message }));
    r.setTimeout(2000, () => { r.destroy(); resolve({ status: -1, body: "timeout" }); });
  });
  try {
    const trav = await get("/%2e%2e%2fhotspots-secret%2fsecret.txt");
    assert.strictEqual(trav.status, 404);
    assert.ok(!trav.body.includes("SECRET"));
    const bad = await get("/%E0%A4%A");
    assert.strictEqual(bad.status, 404, "malformed URI answered, not hung");
    const ok = await get("/index.html");
    assert.strictEqual(ok.status, 200);
  } finally {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("63D voice relay payload cap + repeated speaking does not flood state", () => {
  const rm = new RoomManager({});
  const sent = [];
  const conn = { send: (o) => sent.push(o), closed: false };
  const me = { seat: 1, name: "甲", isBot: false, conn, muted: false,
    speaking: false, host: true, ready: true, connected: true, alive: true };
  const target = { seat: 2, name: "乙", isBot: false,
    conn: { send: (o) => sent.push(o) }, muted: true, speaking: false,
    ready: true, connected: true, alive: true };
  const room = { code: "TEST63", board: "6-rookie", size: 6,
    players: [me, target], spectators: [], started: false, game: null,
    public: true, pwHash: null, touchedAt: Date.now() };
  let stateBroadcasts = 0;
  rm.broadcastState = () => { stateBroadcasts += 1; };
  const ctx = { conn, err: (code) => sent.push({ type: "error", code }),
    room, me, bind() {}, bindSpectator() {}, setRoom() {} };

  rm.dispatch({ type: "voice", kind: "ice", toSeat: 2,
    data: "x".repeat(40000) }, ctx);
  assert.ok(sent.some((o) => o.code === "voice_data_too_large"));

  sent.length = 0;
  for (let i = 0; i < 20; i++) {
    rm.dispatch({ type: "voice", kind: "speaking", speaking: true }, ctx);
  }
  assert.strictEqual(stateBroadcasts, 1,
    "only the first speaking=true change broadcasts state");
  rm.dispose();
});

test("63D account creation flood limit per IP (guest)", async () => {
  let seq = 0;
  const db = {
    createUser: async (u) => ({ id: "u" + (++seq), ...u, createdAt: 1 }),
    getUserById: async () => null,
    getUserByEmail: async () => null,
  };
  const router = createAuthRouter({
    config: { jwtSecret: "test-secret-63" }, db,
    readBody: async () => ({}),
    sendJson: (res, status, obj) => { res.status = status; res.obj = obj; },
  });
  let last = null;
  for (let i = 0; i < 61; i++) {
    const req = { method: "POST", url: "/api/auth/guest", headers: {},
      socket: { remoteAddress: "203.0.113.7" } };
    const res = {};
    await router(req, res, new URL("http://x/api/auth/guest"));
    last = res;
    if (i < 60) assert.strictEqual(res.status, 201, "creation " + (i + 1));
  }
  assert.strictEqual(last.status, 429, "61st creation in window limited");
});
