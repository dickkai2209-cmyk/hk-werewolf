"use strict";
/* ninefix72-C deep sweep:
   The 70C early-frame buffer (frames arriving while TURN credentials
   mint) capped frame COUNT at 100 but not bytes — one conn could pin
   100 x 1 MiB (ws MAX_PAYLOAD) of strings for the mint window, and
   the per-IP conn cap (200) multiplied that into an OOM. Buffer is
   now byte-capped at 256 KiB total; legit first frames (a few KB)
   must still replay in order. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const crypto = require("node:crypto");
const { createServer } = require("../src/index");
const { resetDb } = require("../src/db");
const cfTurn = require("../src/cloudflare-turn");

function frame(payload) {
  const mask = crypto.randomBytes(4);
  let header;
  if (payload.length < 126) {
    header = Buffer.alloc(2); header[1] = 0x80 | payload.length;
  } else if (payload.length < 65536) {
    header = Buffer.alloc(4); header[1] = 0x80 | 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10); header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  header[0] = 0x81;
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
  return Buffer.concat([header, mask, masked]);
}

/* Connect, and the instant the handshake completes (TURN mint still
   pending) blast `msgs` as early frames. Resolves {joined, closed}. */
function blastEarly(port, msgs) {
  return new Promise((resolve) => {
    const sock = net.connect(port, "127.0.0.1");
    const key = crypto.randomBytes(16).toString("base64");
    let buf = Buffer.alloc(0), handshaken = false;
    let joined = false, closed = false, done = false;
    const finish = () => {
      if (done) return; done = true;
      clearTimeout(timer); sock.destroy(); resolve({ joined, closed });
    };
    const timer = setTimeout(finish, 5000);
    sock.on("connect", () => {
      sock.write("GET /ws HTTP/1.1\r\nHost: 127.0.0.1\r\n" +
        "Upgrade: websocket\r\nConnection: Upgrade\r\n" +
        "Sec-WebSocket-Key: " + key +
        "\r\nSec-WebSocket-Version: 13\r\n\r\n");
    });
    sock.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!handshaken) {
        const idx = buf.indexOf("\r\n\r\n");
        if (idx < 0) return;
        handshaken = true; buf = buf.slice(idx + 4);
        for (const m of msgs) {
          sock.write(frame(Buffer.from(JSON.stringify(m), "utf8")));
        }
      }
      if (buf.includes(Buffer.from("room_joined"))) { joined = true; finish(); }
    });
    sock.on("close", () => { closed = true; finish(); });
    sock.on("error", () => {});
  });
}

async function withSlowMint(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hk72ws-"));
  const saved = {};
  for (const k of ["DATA_DIR", "CF_TURN_KEY_ID", "CF_TURN_API_TOKEN",
    "DATABASE_URL"]) saved[k] = process.env[k];
  process.env.DATA_DIR = dir;
  process.env.CF_TURN_KEY_ID = "test-key-72";
  process.env.CF_TURN_API_TOKEN = "test-token-72";
  delete process.env.DATABASE_URL;
  cfTurn._resetCache();
  const realFetch = global.fetch;
  global.fetch = async (url, opts) => {
    if (String(url).includes("rtc.live.cloudflare.com")) {
      await new Promise((r) => setTimeout(r, 1500));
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
    await fn(addr.port);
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
}

test("72C ws: early-frame flood over byte cap is terminated, not buffered", async () => {
  await withSlowMint(async (port) => {
    const junk = { type: "ping", pad: "x".repeat(32 * 1024) };
    const msgs = [];
    for (let i = 0; i < 12; i++) msgs.push(junk); /* ~384 KiB total */
    msgs.push({ type: "create_room", board: "8-wolfking-guard",
      name: "flood" });
    const r = await blastEarly(port, msgs);
    assert.strictEqual(r.joined, false,
      "oversize early frames must not replay into a room");
    assert.strictEqual(r.closed, true, "flooding conn is terminated");
  });
});

test("72C ws: legit small early frames still replay after mint", async () => {
  await withSlowMint(async (port) => {
    const r = await blastEarly(port, [
      { type: "presence_hello", playerId: "early72a", name: "早到",
        presenceToken: null },
      { type: "create_room", board: "8-wolfking-guard", name: "早到" },
    ]);
    assert.strictEqual(r.joined, true,
      "small early frames replay and join as before (70C)");
  });
});
