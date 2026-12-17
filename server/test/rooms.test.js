"use strict";
const test = require("node:test");
const assert = require("node:assert");
const net = require("net");
const crypto = require("crypto");
const http = require("http");
const { createServer } = require("../src/index");
const { getDb, resetDb } = require("../src/db");
const { signToken } = require("../src/auth");

/* Raw RFC6455 client: manual handshake + masked frames (no deps). */
class RawWs {
  constructor(port) {
    this.port = port;
    this.messages = [];
    this.waiters = [];
    this.buffer = Buffer.alloc(0);
    this.onMessage = null;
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
      this.socket.on("error", reject);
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
      if (this.onMessage) this.onMessage(msg);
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

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function getJson(port, path) {
  return new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path }, (res) => {
      let body = "";
      res.on("data", (c) => { body += c; });
      res.on("end", () => resolve({ status: res.statusCode, json: JSON.parse(body) }));
    }).on("error", reject);
  });
}

test("health + public config", async (t) => {
  const app = createServer({ config: { port: 0, host: "127.0.0.1", staticDir: null, phaseTimeoutMs: 0 } });
  const addr = await app.listen(0, "127.0.0.1");
  t.after(() => app.close());
  const health = await getJson(addr.port, "/health");
  assert.strictEqual(health.status, 200);
  assert.strictEqual(health.json.ok, true);
  const cfg = await getJson(addr.port, "/api/config");
  assert.strictEqual(cfg.json.multiplayer, true);
  assert.strictEqual(cfg.json.voice, true);
  assert.ok(cfg.json.boards.includes("12-standard"));
  assert.strictEqual(cfg.json.iceServers, undefined); // TURN credential never public; WS room_joined only
  assert.strictEqual(cfg.json.turnConfigured, false); // honest: no TURN env in test
});

test("2 clients create/join/ready/start, secret roles, night, speech, vote, reconnect, voice relay", async (t) => {
  const app = createServer({
    config: { port: 0, host: "127.0.0.1", staticDir: null, phaseTimeoutMs: 0 },
    rnd: mulberry32(42),
  });
  const addr = await app.listen(0, "127.0.0.1");
  t.after(() => app.close());

  const a = new RawWs(addr.port);
  const b = new RawWs(addr.port);
  await a.connect(); await b.connect();
  t.after(() => { a.close(); b.close(); });
  const welcome = await a.waitFor((m) => m.type === "welcome", "welcome");
  assert.strictEqual(welcome.iceServers, undefined);

  a.send({ type: "create_room", board: "6-rookie", name: "阿傑" });
  const joinedA = await a.waitFor((m) => m.type === "room_joined", "a joined");
  assert.match(joinedA.code, /^[A-Z2-9]{6}$/);
  assert.strictEqual(joinedA.host, true);
  assert.ok(joinedA.token.length >= 32);

  b.send({ type: "join_room", code: joinedA.code, name: "小琳" });
  const joinedB = await b.waitFor((m) => m.type === "room_joined", "b joined");
  assert.strictEqual(joinedB.seat, 2);
  assert.notStrictEqual(joinedB.token, joinedA.token);

  // Voice signalling relay: mute broadcast + offer to one seat.
  a.send({ type: "voice", kind: "mute", muted: false });
  const muteEv = await b.waitFor((m) => m.type === "voice" && m.kind === "mute", "voice mute");
  assert.strictEqual(muteEv.fromSeat, joinedA.seat);
  assert.strictEqual(muteEv.muted, false);
  a.send({ type: "voice", kind: "offer", toSeat: joinedB.seat, data: { sdp: "fake-offer" } });
  const offerEv = await b.waitFor((m) => m.type === "voice" && m.kind === "offer", "voice offer");
  assert.strictEqual(offerEv.data.sdp, "fake-offer");
  b.send({ type: "voice", kind: "speaking", speaking: true });
  await a.waitFor((m) => m.type === "voice" && m.kind === "speaking" && m.speaking, "speaking");

  // Generic auto-driver: answer night prompts, speech turns, votes.
  let stopped = false;
  const seats = new Map([[a, joinedA.seat], [b, joinedB.seat]]);
  const roles = new Map();
  function drive(client) {
    client.onMessage = (m) => {
      if (stopped) return;
      const mySeat = seats.get(client);
      if (m.type === "your_role") roles.set(client, m);
      if (m.type === "night_prompt") {
        const others = [1, 2, 3, 4, 5, 6].filter((s) => s !== mySeat);
        if (m.step === "guard") client.send({ type: "night_action", action: { kind: "guard", target: mySeat } });
        else if (m.step === "wolves") {
          const mates = (roles.get(client) || {}).wolfTeammates || [];
          const target = others.find((s) => !mates.includes(s));
          client.send({ type: "night_action", action: { kind: "wolf_kill", target } });
        } else if (m.step === "witch") {
          client.send({ type: "night_action", action: { kind: "witch", save: false, poison: null } });
        } else if (m.step === "seer") {
          client.send({ type: "night_action", action: { kind: "seer_check", target: others[0] } });
        }
      }
      if (m.type === "speech_turn" && m.seat === mySeat) client.send({ type: "speech_done" });
      if (m.type === "vote_begin") {
        const target = m.candidates.find((s) => s !== mySeat);
        client.send({ type: "vote", target });
      }
    };
  }
  drive(a); drive(b);

  b.send({ type: "ready", ready: true });
  await a.waitFor((m) => m.type === "room_state" &&
    m.players.every((p) => p.ready), "all ready");
  a.send({ type: "start" });

  const roleA = await a.waitFor((m) => m.type === "your_role", "role a");
  const roleB = await b.waitFor((m) => m.type === "your_role", "role b");
  assert.ok(roleA.role && roleB.role);
  // Secrets: no room_state leaks another player's role.
  for (const [client, mine] of [[a, roleA], [b, roleB]]) {
    for (const m of client.messages) {
      if (m.type === "room_state") {
        assert.ok(m.players.every((p) => !("role" in p)), "public players carry no role");
        if (m.you && m.you.role) assert.strictEqual(m.you.role, mine.role);
      }
      if (m.type === "your_role") assert.strictEqual(m.seat, mine.seat);
    }
  }

  const announce = await a.waitFor((m) => m.type === "day_announce", "day announce", 8000);
  assert.strictEqual(announce.day, 1);
  assert.ok(Array.isArray(announce.deaths));

  const voteResult = await a.waitFor(
    (m) => m.type === "vote_result" || m.type === "game_over", "vote result", 8000);
  if (voteResult.type === "vote_result") {
    assert.ok("exiled" in voteResult && "tally" in voteResult);
  }
  stopped = true;

  // Reconnect B with its token: same seat, own role re-sent, state resync.
  const roleBBefore = roleB.role;
  b.close();
  await new Promise((r) => setTimeout(r, 150));
  const b2 = new RawWs(addr.port);
  await b2.connect();
  t.after(() => b2.close());
  b2.send({ type: "reconnect", code: joinedA.code, token: joinedB.token });
  const rejoined = await b2.waitFor((m) => m.type === "room_joined", "b rejoined");
  assert.strictEqual(rejoined.seat, joinedB.seat);
  const roleB2 = await b2.waitFor((m) => m.type === "your_role", "role b resent");
  assert.strictEqual(roleB2.role, roleBBefore);
  const stateB2 = await b2.waitFor((m) => m.type === "room_state" && m.started, "state resync");
  assert.strictEqual(stateB2.you.seat, joinedB.seat);
  assert.strictEqual(stateB2.you.role, roleBBefore);
  assert.strictEqual(stateB2.players.length, 6); // bot-filled to board size
  assert.ok(stateB2.players.filter((p) => p.isBot).length >= 4);

  // Bad token is rejected.
  const c = new RawWs(addr.port);
  await c.connect();
  t.after(() => c.close());
  c.send({ type: "reconnect", code: joinedA.code, token: "wrong" });
  const err = await c.waitFor((m) => m.type === "error", "bad token error");
  assert.strictEqual(err.code, "bad_token");
});

test("presence directory + room invite push + decline", async (t) => {
  /* Guild presence is server-verified (batch 4B): host+mate are real
     members of a real guild, bound by auth token; a claimed guildId
     alone no longer puts anyone in the guild directory/channel. */
  resetDb();
  const db = getDb({ backend: "memory" });
  t.after(() => resetDb());
  const secret = "test-rooms-secret";
  const hostUser = db.createUser({ email: "host@example.com",
    provider: "email", name: "房主" });
  const mateUser = db.createUser({ email: "mate@example.com",
    provider: "email", name: "公會乙" });
  const guild = db.createGuild(hostUser.id, "維港狼影會");
  db.addGuildMember(guild.id, mateUser.id, "member");
  const app = createServer({ db, config: { port: 0, host: "127.0.0.1",
    staticDir: null, phaseTimeoutMs: 0, jwtSecret: secret } });
  const addr = await app.listen(0, "127.0.0.1");
  t.after(() => app.close());
  const host = new RawWs(addr.port), guest = new RawWs(addr.port), mate = new RawWs(addr.port);
  await Promise.all([host.connect(), guest.connect(), mate.connect()]);
  t.after(() => { host.close(); guest.close(); mate.close(); });
  host.send({ type: "presence_hello", playerId: "host0001", name: "房主", avatar: "ajie", guildId: guild.id, guildName: "維港狼影會",
    authToken: signToken({ sub: hostUser.id }, secret) });
  guest.send({ type: "presence_hello", playerId: "guest001", name: "好友甲", avatar: "a02", guildId: null, guildName: null });
  mate.send({ type: "presence_hello", playerId: "mate0001", name: "公會乙", avatar: "a03", guildId: guild.id, guildName: "維港狼影會",
    authToken: signToken({ sub: mateUser.id }, secret) });
  await host.waitFor((m) => m.type === "presence_ok", "host presence");
  host.send({ type: "create_room", board: "6-rookie", name: "房主", avatar: "ajie" });
  const joined = await host.waitFor((m) => m.type === "room_joined", "host joined");
  host.send({ type: "invite_directory", friendIds: ["guest001", "offline1"], guildId: guild.id });
  const dir = await host.waitFor((m) => m.type === "invite_directory", "directory");
  assert.deepStrictEqual(dir.friends.map((f) => f.playerId), ["guest001"]);
  assert.deepStrictEqual(dir.guild.map((f) => f.playerId), ["mate0001"]);
  host.send({ type: "room_invite", toPlayerId: "guest001" });
  const inv = await guest.waitFor((m) => m.type === "room_invite", "guest invite");
  assert.strictEqual(inv.code, joined.code);
  assert.strictEqual(inv.fromName, "房主");
  await host.waitFor((m) => m.type === "invite_sent", "invite sent ack");
  guest.send({ type: "invite_decline", toPlayerId: "host0001" });
  const dec = await host.waitFor((m) => m.type === "invite_declined", "declined");
  assert.strictEqual(dec.fromName, "好友甲");
  host.send({ type: "room_invite", toPlayerId: "offline1" });
  const err = await host.waitFor((m) => m.type === "error" && m.code === "invite_offline", "offline error");
  assert.ok(err);
});

test("TURN_URLS env: multiple urls + credentials reach iceServers, unset = STUN only", () => {
  const { loadConfig, iceServers, turnConfigured } = require("../src/index");
  const none = loadConfig({});
  assert.strictEqual(turnConfigured(none), false);
  assert.deepStrictEqual(iceServers(none), [{ urls: "stun:stun.l.google.com:19302" }]);
  const multi = loadConfig({
    TURN_URLS: "turn:turn.example.com:3478, turns:turn.example.com:5349",
    TURN_USERNAME: "u", TURN_CREDENTIAL: "c",
  });
  assert.strictEqual(turnConfigured(multi), true);
  const ice = iceServers(multi);
  assert.strictEqual(ice.length, 2);
  assert.deepStrictEqual(ice[1].urls,
    ["turn:turn.example.com:3478", "turns:turn.example.com:5349"]);
  assert.strictEqual(ice[1].username, "u");
  assert.strictEqual(ice[1].credential, "c");
  const legacy = loadConfig({ TURN_URL: "turn:old.example.com:3478" });
  assert.strictEqual(iceServers(legacy)[1].urls, "turn:old.example.com:3478");
  assert.strictEqual("username" in iceServers(legacy)[1], false);
});

test("password private room: never public, join/spectate need password, quick-match skips it", async (t) => {
  const app = createServer({ config: { port: 0, host: "127.0.0.1", staticDir: null, phaseTimeoutMs: 0 } });
  const addr = await app.listen(0, "127.0.0.1");
  t.after(() => app.close());
  const host = new RawWs(addr.port), guest = new RawWs(addr.port),
    spec = new RawWs(addr.port), quick = new RawWs(addr.port), bad = new RawWs(addr.port);
  await Promise.all([host, guest, spec, quick, bad].map((c) => c.connect()));
  t.after(() => [host, guest, spec, quick, bad].forEach((c) => c.close()));

  // Bad password format rejected; even public:true cannot make a pw room public.
  bad.send({ type: "create_room", board: "6-rookie", name: "壞密碼", public: true, password: "12" });
  const badErr = await bad.waitFor((m) => m.type === "error", "bad password");
  assert.strictEqual(badErr.code, "bad_password");

  host.send({ type: "create_room", board: "6-rookie", name: "房主", public: true, password: "2468" });
  const joined = await host.waitFor((m) => m.type === "room_joined", "host joined private");
  assert.strictEqual(joined.public, false);
  assert.strictEqual(joined.hasPassword, true);
  const hostState = await host.waitFor((m) => m.type === "room_state", "host state");
  assert.strictEqual(hostState.public, false);
  assert.strictEqual(hostState.hasPassword, true);
  assert.ok(!("pwHash" in hostState) && !JSON.stringify(hostState).includes("2468"),
    "password/hash never in state");

  guest.send({ type: "join_room", code: joined.code, name: "無密碼" });
  const noPw = await guest.waitFor((m) => m.type === "error", "password required");
  assert.strictEqual(noPw.code, "password_required");
  guest.send({ type: "join_room", code: joined.code, name: "錯密碼", password: "0000" });
  const wrong = await guest.waitFor(
    (m) => m.type === "error" && m.code === "wrong_password", "wrong password");
  assert.ok(wrong);
  guest.send({ type: "join_room", code: joined.code, name: "啱密碼", password: "2468" });
  const guestJoined = await guest.waitFor((m) => m.type === "room_joined", "guest joined");
  assert.strictEqual(guestJoined.seat, 2);

  spec.send({ type: "spectate_room", code: joined.code, name: "觀眾" });
  const specErr = await spec.waitFor((m) => m.type === "error", "spectate needs password");
  assert.strictEqual(specErr.code, "password_required");
  spec.send({ type: "spectate_room", code: joined.code, name: "觀眾", password: "2468" });
  const specJoined = await spec.waitFor((m) => m.type === "room_joined", "spectator joined");
  assert.strictEqual(specJoined.spectator, true);

  // Quick match must not land in the password room.
  quick.send({ type: "quick_match", board: "6-rookie", name: "湊局" });
  const quickJoined = await quick.waitFor((m) => m.type === "room_joined", "quick joined");
  assert.notStrictEqual(quickJoined.code, joined.code);
  assert.strictEqual(quickJoined.public, true);
  assert.strictEqual(quickJoined.hasPassword, false);
});
