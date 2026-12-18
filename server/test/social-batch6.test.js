"use strict";
/* Batch 6C: guild push/pin/member-limit, password-room friend invites,
   season+tier ranking, match replay history, spectate delay.
   Real HTTP + raw WS against createServer. */
const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const net = require("net");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createServer } = require("../src/index");
const { getDb, resetDb, seasonOf, currentSeason, tierFor } = require("../src/db");
const { signToken } = require("../src/auth");

const SECRET = "test-batch6-secret-not-a-real-credential";
let db, seq = 0;

test.before(() => {
  resetDb();
  db = getDb({ backend: "memory" });
});
test.after(() => resetDb());

async function startApp(t, config) {
  const app = createServer({
    db,
    config: Object.assign(
      { port: 0, host: "127.0.0.1", staticDir: null, phaseTimeoutMs: 0,
        jwtSecret: SECRET },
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
      res.on("end", () => resolve({ status: res.statusCode, text,
        json: text ? JSON.parse(text) : null }));
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}
function makeUser(name) {
  seq++;
  const user = db.createUser({
    email: "batch6-" + seq + "@example.com",
    passHash: "secret-hash", provider: "email", name,
  });
  const token = signToken({ sub: user.id, provider: "email" }, SECRET);
  return { user, token, auth: { Authorization: "Bearer " + token } };
}
async function befriend(port, a, b) {
  const r = await reqJson(port, "POST", "/api/friends/requests",
    { target: b.user.id }, a.auth);
  assert.strictEqual(r.status, 201, r.text);
  const ok = await reqJson(port, "POST",
    "/api/friends/requests/" + r.json.requestId + "/accept", {}, b.auth);
  assert.strictEqual(ok.status, 200, ok.text);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* Raw RFC6455 client (same pattern as rooms.test.js). */
class RawWs {
  constructor(port) {
    this.port = port; this.messages = []; this.waiters = [];
    this.buffer = Buffer.alloc(0);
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
      let len = buf[1] & 0x7f, off = 2;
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
      const timer = setTimeout(() => reject(new Error("timeout waiting " +
        what + "; got " + this.messages.map((m) => m.type).join(","))),
        timeoutMs || 5000);
      this.waiters.push((msg) => {
        if (pred(msg)) { clearTimeout(timer); resolve(msg); return true; }
        return false;
      });
    });
  }
  close() { try { this.socket.destroy(); } catch (e) {} }
}

async function presenceWs(port, clients, user, playerId) {
  const w = new RawWs(port); await w.connect(); clients.push(w);
  w.send({ type: "presence_hello", playerId, name: user.user.name,
    authToken: user.token });
  const ok = await w.waitFor((m) => m.type === "presence_ok", "presence ok");
  assert.strictEqual(ok.verified, true);
  return w;
}

test("guild: pin + member limit enforced, application push to verified owner only", async (t) => {
  const { port } = await startApp(t);
  const owner = makeUser("會長甲"), app1 = makeUser("申請乙"),
    app2 = makeUser("申請丙"), spoofUser = makeUser("冒充丁");
  const clients = [];
  t.after(() => clients.forEach((c) => c.close()));

  const created = await reqJson(port, "POST", "/api/guilds",
    { name: "第六批公會", announcement: "置頂公告內容",
      announcementPinned: true, memberLimit: 2, joinApproval: true },
    owner.auth);
  assert.strictEqual(created.status, 201, created.text);
  const gid = created.json.guild.id;
  assert.strictEqual(created.json.guild.announcementPinned, true);
  assert.strictEqual(created.json.guild.memberLimit, 2);

  /* Announcement + pin stay member-only in public views. */
  const pub = await reqJson(port, "GET", "/api/guilds/" + gid);
  assert.strictEqual(pub.json.guild.announcement, undefined);
  assert.strictEqual(pub.json.guild.announcementPinned, undefined);
  assert.strictEqual(pub.json.guild.memberLimit, 2);

  /* Owner + spoof (claims owner id, no token) both connected. */
  const ownerWs = await presenceWs(port, clients, owner, "local-owner-1");
  const spoof = new RawWs(port); await spoof.connect(); clients.push(spoof);
  spoof.send({ type: "presence_hello", playerId: owner.user.id,
    name: "冒充會長" });
  const spoofOk = await spoof.waitFor((m) => m.type === "presence_ok", "spoof ok");
  assert.strictEqual(spoofOk.verified, false);

  const applied = await reqJson(port, "POST", "/api/guilds/" + gid + "/join",
    { message: "想加入" }, app1.auth);
  assert.strictEqual(applied.status, 202, applied.text);
  assert.strictEqual(applied.json.notified, 1);
  const push = await ownerWs.waitFor(
    (m) => m.type === "guild_application", "guild application push");
  assert.strictEqual(push.guildId, gid);
  assert.strictEqual(push.application.user.id, app1.user.id);
  await sleep(120);
  assert.ok(!spoof.messages.some((m) => m.type === "guild_application"),
    "unverified claimed-id connection must not receive guild push");

  /* Approve -> applicant notified; guild now full (2/2). */
  const appWs = await presenceWs(port, clients, app1, "local-app1-1");
  const approved = await reqJson(port, "POST",
    "/api/guilds/" + gid + "/applications/" +
    applied.json.application.id + "/approve", {}, owner.auth);
  assert.strictEqual(approved.status, 200, approved.text);
  assert.strictEqual(approved.json.notified, 1);
  const decided = await appWs.waitFor(
    (m) => m.type === "guild_application_decided", "decided push");
  assert.strictEqual(decided.status, "approved");

  const full = await reqJson(port, "POST", "/api/guilds/" + gid + "/join",
    { message: "我都想入" }, app2.auth);
  assert.strictEqual(full.status, 409, full.text);
  assert.strictEqual(full.json.error, "guild_full");

  /* Limit validation: below count / out of range rejected. */
  const below = await reqJson(port, "PATCH", "/api/guilds/" + gid,
    { memberLimit: 2 }, owner.auth);
  assert.strictEqual(below.status, 200, below.text);
  const bad = await reqJson(port, "PATCH", "/api/guilds/" + gid,
    { memberLimit: 1 }, owner.auth);
  assert.strictEqual(bad.status, 400, bad.text);
  const unpin = await reqJson(port, "PATCH", "/api/guilds/" + gid,
    { announcementPinned: false, memberLimit: 0 }, owner.auth);
  assert.strictEqual(unpin.status, 200, unpin.text);
  assert.strictEqual(unpin.json.guild.announcementPinned, false);
  assert.strictEqual(unpin.json.guild.memberLimit, 0);
  void spoofUser;
});

test("password room invite: password verified, hint only in lists, revealed to invitee on accept", async (t) => {
  const { port } = await startApp(t);
  const a = makeUser("密碼甲"), b = makeUser("密碼乙"), c = makeUser("路人丙");
  await befriend(port, a, b);
  const clients = [];
  t.after(() => clients.forEach((x) => x.close()));
  const aWs = new RawWs(port); await aWs.connect(); clients.push(aWs);
  aWs.send({ type: "create_room", board: "6-rookie", name: "密碼甲",
    password: "2468", authToken: a.token });
  const joined = await aWs.waitFor((m) => m.type === "room_joined", "a joined");
  assert.strictEqual(joined.hasPassword, true);

  const noPw = await reqJson(port, "POST",
    "/api/friends/" + b.user.id + "/room-invite", { code: joined.code }, a.auth);
  assert.strictEqual(noPw.status, 400, noPw.text);
  assert.strictEqual(noPw.json.error, "password_required_for_invite");
  const wrong = await reqJson(port, "POST",
    "/api/friends/" + b.user.id + "/room-invite",
    { code: joined.code, password: "9999" }, a.auth);
  assert.strictEqual(wrong.status, 400, wrong.text);
  assert.strictEqual(wrong.json.error, "wrong_room_password");

  const inv = await reqJson(port, "POST",
    "/api/friends/" + b.user.id + "/room-invite",
    { code: joined.code, password: "2468" }, a.auth);
  assert.strictEqual(inv.status, 201, inv.text);
  assert.strictEqual(inv.json.invite.hasPassword, true);
  assert.ok(!inv.text.includes("2468"), "create response must not echo password");

  const listB = await reqJson(port, "GET", "/api/friends/room-invites",
    undefined, b.auth);
  assert.strictEqual(listB.json.incoming.length, 1);
  assert.strictEqual(listB.json.incoming[0].hasPassword, true);
  assert.ok(!listB.text.includes("2468"), "invite list must not carry password");
  const listC = await reqJson(port, "GET", "/api/friends/room-invites",
    undefined, c.auth);
  assert.strictEqual(listC.json.incoming.length, 0);

  const inviteId = inv.json.invite.inviteId;
  const declinedByC = await reqJson(port, "POST",
    "/api/friends/room-invites/" + inviteId + "/accept", {}, c.auth);
  assert.strictEqual(declinedByC.status, 404, declinedByC.text);

  const accepted = await reqJson(port, "POST",
    "/api/friends/room-invites/" + inviteId + "/accept", {}, b.auth);
  assert.strictEqual(accepted.status, 200, accepted.text);
  assert.strictEqual(accepted.json.password, "2468");
  assert.ok(accepted.json.joinPath.includes(joined.code));
  assert.ok(!accepted.json.joinPath.includes("2468"),
    "password must not ride in the join URL");
});

test("season + tier ranking and replay history derive from server records only", async (t) => {
  const { port } = await startApp(t);
  const a = makeUser("賽季甲"), b = makeUser("賽季乙"), c = makeUser("未打丙");
  const now = new Date().toISOString();
  const lastMonth = new Date(Date.now() - 40 * 24 * 3600 * 1000).toISOString();
  /* A: 4 wins this season (one MVP) = 4*25+10 = 110 -> 白銀.
     B: 1 win last season only. */
  for (let i = 0; i < 4; i++) {
    db.recordMatch({ matchId: "b6-a-" + i + "-" + a.user.id,
      roomCode: "ABC234", board: "12-standard", winner: "good",
      createdAt: now,
      players: [
        { userId: a.user.id, seat: 1, role: "預言家", won: true, isMvp: i === 0 },
        { userId: b.user.id, seat: 2, role: "狼人", won: false, isMvp: false },
      ] });
  }
  db.recordMatch({ matchId: "b6-b-old-" + b.user.id, roomCode: "DEF234",
    board: "6-rookie", winner: "wolf", createdAt: lastMonth,
    players: [{ userId: b.user.id, seat: 3, role: "狼人", won: true,
      isMvp: false }] });

  assert.strictEqual(seasonOf(now), currentSeason());
  assert.strictEqual(tierFor(110, 4).tier, "白銀");
  assert.strictEqual(tierFor(110, 2).tier, "未定級");

  const season = await reqJson(port, "GET",
    "/api/ranking?season=current", undefined, a.auth);
  assert.strictEqual(season.status, 200, season.text);
  assert.strictEqual(season.json.season, currentSeason());
  const rowA = season.json.ranking.find((r) => r.name === "賽季甲");
  assert.ok(rowA, season.text);
  assert.strictEqual(rowA.games, 4);
  assert.strictEqual(rowA.score, 110);
  assert.strictEqual(rowA.tier, "白銀");
  assert.strictEqual(rowA.source, "server");
  assert.strictEqual(season.json.me.tier, "白銀");
  /* B played this season too (4 losses, score floored) but the old
     win must not count into this season. */
  const rowB = season.json.ranking.find((r) => r.name === "賽季乙");
  assert.strictEqual(rowB.games, 4);
  assert.strictEqual(rowB.wins, 0);

  const badSeason = await reqJson(port, "GET", "/api/ranking?season=2026-13");
  assert.strictEqual(badSeason.status, 400);

  const hist = await reqJson(port, "GET", "/api/matches/history",
    undefined, a.auth);
  assert.strictEqual(hist.status, 200, hist.text);
  assert.strictEqual(hist.json.matches.length, 4);
  const m0 = hist.json.matches[0];
  assert.strictEqual(m0.board, "12-standard");
  assert.strictEqual(m0.me.role, "預言家");
  assert.strictEqual(m0.participants.length, 2);
  assert.ok(m0.participants.some((p) => p.name === "賽季乙" && p.role === "狼人"));

  const detail = await reqJson(port, "GET",
    "/api/matches/" + encodeURIComponent(m0.matchId), undefined, a.auth);
  assert.strictEqual(detail.status, 200, detail.text);
  assert.strictEqual(detail.json.match.matchId, m0.matchId);
  /* Non-participant gets 404, same as missing. */
  const forbidden = await reqJson(port, "GET",
    "/api/matches/" + encodeURIComponent(m0.matchId), undefined, c.auth);
  assert.strictEqual(forbidden.status, 404);
  const empty = await reqJson(port, "GET", "/api/matches/history",
    undefined, c.auth);
  assert.deepStrictEqual(empty.json.matches, []);
  const anon = await reqJson(port, "GET", "/api/matches/history");
  assert.strictEqual(anon.status, 401);
});

test("spectate delay: spectator state held, notice sent, players unaffected", async (t) => {
  const { port } = await startApp(t, { spectateDelayMs: 400 });
  const cfg = await reqJson(port, "GET", "/api/config");
  assert.strictEqual(cfg.json.spectate.delayMs, 400);
  const clients = [];
  t.after(() => clients.forEach((x) => x.close()));
  const host = new RawWs(port); await host.connect(); clients.push(host);
  host.send({ type: "create_room", board: "6-rookie", name: "房主" });
  const joined = await host.waitFor((m) => m.type === "room_joined", "host joined");
  const hostState = await host.waitFor((m) => m.type === "room_state", "host state");
  assert.ok(hostState);

  const spec = new RawWs(port); await spec.connect(); clients.push(spec);
  const t0 = Date.now();
  spec.send({ type: "spectate_room", code: joined.code, name: "觀眾" });
  const specJoined = await spec.waitFor(
    (m) => m.type === "room_joined", "spec joined");
  assert.strictEqual(specJoined.spectator, true);
  assert.strictEqual(specJoined.spectateDelayMs, 400);
  const notice = await spec.waitFor(
    (m) => m.type === "spectate_delay", "delay notice");
  assert.strictEqual(notice.delayMs, 400);
  assert.ok(!spec.messages.some((m) => m.type === "room_state"),
    "spectator state must be held by the delay");
  const specState = await spec.waitFor(
    (m) => m.type === "room_state", "delayed spec state", 3000);
  assert.ok(Date.now() - t0 >= 380, "state arrived after the delay");
  assert.strictEqual(specState.spectator, true);
  assert.strictEqual(specState.spectateDelayMs, 400);
  assert.strictEqual(specState.you, null);
});

test("JSON backend: guild pin/limit + season ranking + history parity", () => {
  resetDb();
  const jdb = getDb({ backend: "json", dataDir: ":memory:" });
  try {
    const u = jdb.createUser({ email: "json6@example.com",
      passHash: "x", provider: "email", name: "JSON甲" });
    const g = jdb.createGuild(u.id, "JSON公會",
      { announcement: "公告", announcementPinned: true, memberLimit: 5 });
    assert.strictEqual(g.announcementPinned, true);
    assert.strictEqual(g.memberLimit, 5);
    const upd = jdb.updateGuild(g.id,
      { announcementPinned: false, memberLimit: 0 });
    assert.strictEqual(upd.announcementPinned, false);
    assert.strictEqual(upd.memberLimit, 0);
    for (let i = 0; i < 3; i++) {
      jdb.recordMatch({ matchId: "json6-" + i, board: "6-rookie",
        winner: "good", createdAt: new Date().toISOString(),
        players: [{ userId: u.id, seat: 1, role: "預言家", won: true,
          isMvp: false }] });
    }
    const rows = jdb.listRanking(10, { season: currentSeason() });
    assert.strictEqual(rows.length, 1);
    assert.strictEqual(rows[0].tier, "青銅");
    assert.strictEqual(jdb.listMatchHistory(u.id, 10).length, 3);
    assert.ok(jdb.getMatchDetail(u.id, "json6-1"));
    assert.strictEqual(jdb.getMatchDetail("u_other", "json6-1"), null);
  } finally {
    resetDb();
    db = getDb({ backend: "memory" });
  }
});
