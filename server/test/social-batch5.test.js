"use strict";
/* Batch 5C: friend presence + room invites, guild profile/approval,
   quick-match queue. Real HTTP + raw WS against createServer. */
const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const net = require("net");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createServer } = require("../src/index");
const { getDb, resetDb } = require("../src/db");
const { signToken } = require("../src/auth");

const SECRET = "test-batch5-secret-not-a-real-credential";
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
    email: "batch5-" + seq + "@example.com",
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

test("presence: verified account only; room invite accept/decline/expire + permissions", async (t) => {
  const { app, port } = await startApp(t, { roomInviteTtlMs: 600 });
  const a = makeUser("邀局甲"), b = makeUser("邀局乙"), c = makeUser("路人丙");
  await befriend(port, a, b);
  const clients = [];
  const ws = async () => {
    const w = new RawWs(port); await w.connect(); clients.push(w); return w;
  };
  t.after(() => clients.forEach((w) => w.close()));

  /* Claimed playerId = B's account id but NO auth token: B stays offline. */
  const spoof = await ws();
  spoof.send({ type: "presence_hello", playerId: b.user.id, name: "冒充乙" });
  const spoofOk = await spoof.waitFor((m) => m.type === "presence_ok", "spoof ok");
  assert.strictEqual(spoofOk.verified, false);
  let list = await reqJson(port, "GET", "/api/friends", undefined, a.auth);
  assert.strictEqual(list.json.friends[0].online, false);
  assert.strictEqual(list.json.friends[0].status, "offline");
  spoof.close();
  await sleep(50);

  /* B real presence with auth token -> online. */
  const bWs = await ws();
  bWs.send({ type: "presence_hello", playerId: "local-b-01", name: "邀局乙",
    authToken: b.token });
  const bOk = await bWs.waitFor((m) => m.type === "presence_ok", "b ok");
  assert.strictEqual(bOk.verified, true);
  assert.strictEqual(bOk.userId, b.user.id);
  list = await reqJson(port, "GET", "/api/friends", undefined, a.auth);
  assert.strictEqual(list.json.friends[0].online, true);
  assert.strictEqual(list.json.friends[0].status, "online");
  assert.ok(!list.text.includes("@example.com"), "no email leak");

  /* A creates a real room bound to A's account -> B sees A in_room. */
  const aWs = await ws();
  aWs.send({ type: "presence_hello", playerId: "local-a-01", name: "邀局甲",
    authToken: a.token });
  await aWs.waitFor((m) => m.type === "presence_ok", "a ok");
  aWs.send({ type: "create_room", board: "6-rookie", name: "邀局甲",
    authToken: a.token });
  const joined = await aWs.waitFor((m) => m.type === "room_joined", "a joined");
  list = await reqJson(port, "GET", "/api/friends", undefined, b.auth);
  assert.strictEqual(list.json.friends[0].status, "in_room");
  assert.strictEqual(list.json.friends[0].roomCode, joined.code);
  assert.strictEqual(list.json.friends[0].board, "6-rookie");

  /* Non-friend cannot be invited; friend not in room cannot invite. */
  const nf = await reqJson(port, "POST",
    "/api/friends/" + c.user.id + "/room-invite", { code: joined.code }, a.auth);
  assert.strictEqual(nf.status, 403);
  assert.strictEqual(nf.json.error, "not_friends");
  const notIn = await reqJson(port, "POST",
    "/api/friends/" + a.user.id + "/room-invite", { code: joined.code }, b.auth);
  assert.strictEqual(notIn.status, 403);
  assert.strictEqual(notIn.json.error, "not_in_room");
  const badCode = await reqJson(port, "POST",
    "/api/friends/" + b.user.id + "/room-invite", { code: "1234" }, a.auth);
  assert.strictEqual(badCode.status, 400);

  /* Invite -> WS push + HTTP list -> accept returns join link. */
  const inv = await reqJson(port, "POST",
    "/api/friends/" + b.user.id + "/room-invite", { code: joined.code }, a.auth);
  assert.strictEqual(inv.status, 201, inv.text);
  assert.strictEqual(inv.json.delivered, true);
  assert.strictEqual(inv.json.invite.board, "6-rookie");
  const pushed = await bWs.waitFor((m) => m.type === "room_invite", "invite push");
  assert.strictEqual(pushed.inviteId, inv.json.invite.inviteId);
  assert.ok(pushed.expiresAt > Date.now());
  const inbox = await reqJson(port, "GET", "/api/friends/room-invites",
    undefined, b.auth);
  assert.strictEqual(inbox.json.incoming.length, 1);
  /* Someone else cannot accept B's invite. */
  const stolen = await reqJson(port, "POST",
    "/api/friends/room-invites/" + inv.json.invite.inviteId + "/accept",
    {}, c.auth);
  assert.strictEqual(stolen.status, 404);
  const accepted = await reqJson(port, "POST",
    "/api/friends/room-invites/" + inv.json.invite.inviteId + "/accept",
    {}, b.auth);
  assert.strictEqual(accepted.status, 200, accepted.text);
  assert.ok(accepted.json.joinPath.includes("srv=join"));
  assert.ok(accepted.json.joinPath.includes(joined.code));
  await aWs.waitFor((m) => m.type === "invite_accepted", "a notified accept");

  /* Second invite declined; third expires (TTL 600ms). */
  const inv2 = await reqJson(port, "POST",
    "/api/friends/" + b.user.id + "/room-invite", { code: joined.code }, a.auth);
  const declined = await reqJson(port, "POST",
    "/api/friends/room-invites/" + inv2.json.invite.inviteId + "/decline",
    {}, b.auth);
  assert.strictEqual(declined.json.status, "declined");
  await aWs.waitFor((m) => m.type === "invite_declined", "a notified decline");
  const inv3 = await reqJson(port, "POST",
    "/api/friends/" + b.user.id + "/room-invite", { code: joined.code }, a.auth);
  await sleep(750);
  const expired = await reqJson(port, "POST",
    "/api/friends/room-invites/" + inv3.json.invite.inviteId + "/accept",
    {}, b.auth);
  assert.strictEqual(expired.status, 410);
  assert.strictEqual(expired.json.error, "invite_expired");
  const outgoing = await reqJson(port, "GET", "/api/friends/room-invites",
    undefined, a.auth);
  assert.deepStrictEqual(outgoing.json.outgoing.map((i) => i.status),
    ["accepted", "declined", "expired"]);
  assert.ok(app.rooms.rooms.has(joined.code));
});

test("guild profile + join approval flow and permissions", async (t) => {
  const { port } = await startApp(t);
  const owner = makeUser("審核會長"), member = makeUser("審核會員");
  const applicant = makeUser("申請者甲"), applicant2 = makeUser("申請者乙");
  const outsider = makeUser("公會路人");

  const created = await reqJson(port, "POST", "/api/guilds",
    { name: "審核狼群", description: "認真覆盤，唔好場外",
      announcement: "星期五晚八點開局", joinApproval: true }, owner.auth);
  assert.strictEqual(created.status, 201, created.text);
  const gid = created.json.guild.id;
  assert.strictEqual(created.json.guild.description, "認真覆盤，唔好場外");
  assert.strictEqual(created.json.guild.announcement, "星期五晚八點開局");
  assert.strictEqual(created.json.guild.joinApproval, true);

  /* Public list/detail: description visible, announcement hidden. */
  const list = await reqJson(port, "GET", "/api/guilds");
  const listed = list.json.guilds.find((g) => g.id === gid);
  assert.strictEqual(listed.description, "認真覆盤，唔好場外");
  assert.strictEqual(listed.joinApproval, true);
  assert.ok(!("announcement" in listed));
  assert.ok(!list.text.includes("星期五晚八點開局"), "announcement leak");
  assert.ok(!list.text.includes("@example.com"), "email leak");
  const detailOut = await reqJson(port, "GET", "/api/guilds/" + gid,
    undefined, outsider.auth);
  assert.ok(!("announcement" in detailOut.json.guild));

  /* Only owner edits profile. */
  const forbidden = await reqJson(port, "PATCH", "/api/guilds/" + gid,
    { announcement: "路人改公告" }, outsider.auth);
  assert.strictEqual(forbidden.status, 403);
  assert.strictEqual(forbidden.json.error, "owner_only");
  const tooLong = await reqJson(port, "PATCH", "/api/guilds/" + gid,
    { description: "長".repeat(121) }, owner.auth);
  assert.strictEqual(tooLong.status, 400);
  const patched = await reqJson(port, "PATCH", "/api/guilds/" + gid,
    { announcement: "星期六晚八點開局" }, owner.auth);
  assert.strictEqual(patched.status, 200);
  assert.strictEqual(patched.json.guild.announcement, "星期六晚八點開局");

  /* Approval guild: join -> 202 pending, duplicate 409. */
  const join1 = await reqJson(port, "POST", "/api/guilds/" + gid + "/join",
    { message: "我玩咗三年" }, applicant.auth);
  assert.strictEqual(join1.status, 202, join1.text);
  assert.strictEqual(join1.json.status, "pending");
  const dup = await reqJson(port, "POST", "/api/guilds/" + gid + "/join",
    {}, applicant.auth);
  assert.strictEqual(dup.status, 409);
  assert.strictEqual(dup.json.error, "application_pending");
  const mine = await reqJson(port, "GET", "/api/guilds", undefined,
    applicant.auth);
  assert.strictEqual(mine.json.myApplications.length, 1);
  assert.strictEqual(mine.json.mine, null);

  /* Application list owner-only; reject then re-apply then approve. */
  const listForbidden = await reqJson(port, "GET",
    "/api/guilds/" + gid + "/applications", undefined, applicant.auth);
  assert.strictEqual(listForbidden.status, 403);
  let apps = await reqJson(port, "GET",
    "/api/guilds/" + gid + "/applications", undefined, owner.auth);
  assert.strictEqual(apps.json.applications.length, 1);
  assert.strictEqual(apps.json.applications[0].user.id, applicant.user.id);
  assert.strictEqual(apps.json.applications[0].message, "我玩咗三年");
  assert.ok(!apps.text.includes("@example.com"), "email leak in applications");
  const appId = apps.json.applications[0].id;
  const approveForbidden = await reqJson(port, "POST",
    "/api/guilds/" + gid + "/applications/" + appId + "/approve", {},
    outsider.auth);
  assert.strictEqual(approveForbidden.status, 403);
  const rejected = await reqJson(port, "POST",
    "/api/guilds/" + gid + "/applications/" + appId + "/reject", {},
    owner.auth);
  assert.strictEqual(rejected.json.status, "rejected");
  const join2 = await reqJson(port, "POST", "/api/guilds/" + gid + "/join",
    {}, applicant.auth);
  assert.strictEqual(join2.status, 202);
  const approved = await reqJson(port, "POST",
    "/api/guilds/" + gid + "/applications/" + join2.json.application.id +
    "/approve", {}, owner.auth);
  assert.strictEqual(approved.status, 200, approved.text);
  assert.strictEqual(approved.json.status, "approved");
  /* Now a member: announcement visible. */
  const detailMember = await reqJson(port, "GET", "/api/guilds/" + gid,
    undefined, applicant.auth);
  assert.strictEqual(detailMember.json.guild.announcement, "星期六晚八點開局");
  assert.strictEqual(detailMember.json.guild.myRole, "member");

  /* Applicant cancels own application; others cannot. */
  const join3 = await reqJson(port, "POST", "/api/guilds/" + gid + "/join",
    {}, applicant2.auth);
  assert.strictEqual(join3.status, 202);
  const cancelForbidden = await reqJson(port, "DELETE",
    "/api/guilds/" + gid + "/applications/" + join3.json.application.id,
    undefined, outsider.auth);
  assert.strictEqual(cancelForbidden.status, 403);
  const cancelled = await reqJson(port, "DELETE",
    "/api/guilds/" + gid + "/applications/" + join3.json.application.id,
    undefined, applicant2.auth);
  assert.strictEqual(cancelled.json.status, "cancelled");

  /* Approve conflict: applicant joined a free guild meanwhile. */
  const free = await reqJson(port, "POST", "/api/guilds",
    { name: "自由狼群" }, member.auth);
  assert.strictEqual(free.status, 201);
  assert.strictEqual(free.json.guild.joinApproval, false);
  const join4 = await reqJson(port, "POST", "/api/guilds/" + gid + "/join",
    {}, outsider.auth);
  assert.strictEqual(join4.status, 202);
  const joinedFree = await reqJson(port, "POST",
    "/api/guilds/" + free.json.guild.id + "/join", {}, outsider.auth);
  assert.strictEqual(joinedFree.status, 200);
  assert.strictEqual(joinedFree.json.status, "joined");
  const conflict = await reqJson(port, "POST",
    "/api/guilds/" + gid + "/applications/" + join4.json.application.id +
    "/approve", {}, owner.auth);
  assert.strictEqual(conflict.status, 409);
  assert.strictEqual(conflict.json.error, "already_in_guild");
  apps = await reqJson(port, "GET", "/api/guilds/" + gid + "/applications",
    undefined, owner.auth);
  assert.strictEqual(apps.json.applications.length, 1,
    "conflicted application stays pending for explicit reject");
});

test("queue: real counts, fills board size then auto-creates room", async (t) => {
  const { app, port } = await startApp(t);
  const clients = [];
  t.after(() => clients.forEach((w) => w.close()));
  for (let i = 0; i < 6; i++) {
    const w = new RawWs(port); await w.connect(); clients.push(w);
  }
  clients[0].send({ type: "queue_join", board: "6-rookie", name: "排隊一" });
  const s1 = await clients[0].waitFor((m) => m.type === "queue_state", "q1");
  assert.strictEqual(s1.queued, 1);
  assert.strictEqual(s1.needed, 5);
  assert.strictEqual(s1.position, 1);
  clients[1].send({ type: "queue_join", board: "6-rookie", name: "排隊二" });
  const s2 = await clients[1].waitFor(
    (m) => m.type === "queue_state" && m.queued === 2, "q2");
  assert.strictEqual(s2.position, 2);
  const counts = await reqJson(port, "GET", "/api/matchmaking/queues");
  const rookie = counts.json.queues.find((q) => q.board === "6-rookie");
  assert.strictEqual(rookie.queued, 2);
  assert.strictEqual(rookie.size, 6);

  for (let i = 2; i < 6; i++) {
    clients[i].send({ type: "queue_join", board: "6-rookie",
      name: "排隊" + (i + 1) });
  }
  const matched = await Promise.all(clients.map((w) =>
    w.waitFor((m) => m.type === "queue_matched", "matched")));
  const code = matched[0].code;
  assert.ok(matched.every((m) => m.code === code && m.size === 6));
  const joinedAll = await Promise.all(clients.map((w) =>
    w.waitFor((m) => m.type === "room_joined", "queue room joined")));
  assert.deepStrictEqual(joinedAll.map((m) => m.seat).sort(),
    [1, 2, 3, 4, 5, 6]);
  assert.ok(joinedAll.every((m) => m.code === code && m.queued === true));
  const room = app.rooms.rooms.get(code);
  assert.strictEqual(room.players.filter((p) => !p.isBot).length, 6);
  assert.ok(room.players.every((p) => p.ready));
  const countsAfter = await reqJson(port, "GET", "/api/matchmaking/queues");
  assert.strictEqual(
    countsAfter.json.queues.find((q) => q.board === "6-rookie").queued, 0);
});

test("queue: cancel, timeout and disconnect cleanup", async (t) => {
  const { port } = await startApp(t, { queueTimeoutMs: 300 });
  const clients = [];
  t.after(() => clients.forEach((w) => w.close()));
  const mk = async () => {
    const w = new RawWs(port); await w.connect(); clients.push(w); return w;
  };
  const queuedCount = async () => {
    const counts = await reqJson(port, "GET", "/api/matchmaking/queues");
    return counts.json.queues.find((q) => q.board === "8-standard").queued;
  };

  const c1 = await mk();
  c1.send({ type: "queue_join", board: "8-standard", name: "取消甲" });
  await c1.waitFor((m) => m.type === "queue_state", "c1 queued");
  assert.strictEqual(await queuedCount(), 1);
  c1.send({ type: "queue_leave" });
  const left = await c1.waitFor((m) => m.type === "queue_left", "c1 left");
  assert.strictEqual(left.queued, 0);
  assert.strictEqual(await queuedCount(), 0);

  const c2 = await mk();
  c2.send({ type: "queue_join", board: "8-standard", name: "逾時乙" });
  await c2.waitFor((m) => m.type === "queue_state", "c2 queued");
  await c2.waitFor((m) => m.type === "queue_timeout", "c2 timeout", 3000);
  assert.strictEqual(await queuedCount(), 0);

  const c3 = await mk();
  c3.send({ type: "queue_join", board: "8-standard", name: "斷線丙" });
  await c3.waitFor((m) => m.type === "queue_state", "c3 queued");
  assert.strictEqual(await queuedCount(), 1);
  /* Browser page-leave sends a WS close frame; abrupt TCP drops are
     caught by heartbeat/queue timeout instead. */
  c3.sendFrame(0x8, Buffer.alloc(0));
  await sleep(150);
  c3.close();
  assert.strictEqual(await queuedCount(), 0);

  /* Bad board rejected; duplicate join is idempotent state. */
  const c4 = await mk();
  c4.send({ type: "queue_join", board: "99-nope", name: "錯板" });
  const err = await c4.waitFor((m) => m.type === "error", "bad board");
  assert.strictEqual(err.code, "unsupported_board");
  c4.send({ type: "queue_join", board: "8-standard", name: "重覆丁" });
  await c4.waitFor((m) => m.type === "queue_state" && m.queued === 1, "c4 q");
  c4.send({ type: "queue_join", board: "8-standard", name: "重覆丁" });
  await sleep(100);
  assert.strictEqual(await queuedCount(), 1);
});

test("db: guild profile/applications persist (json) + sqlite migration", async () => {
  /* JSON backend round-trip. */
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hk-batch5-json-"));
  try {
    resetDb();
    let store = getDb({ dataDir: dir, backend: "json" });
    const owner = store.createUser({ email: "o@example.com",
      provider: "email", name: "會長" });
    const applicant = store.createUser({ email: "a@example.com",
      provider: "email", name: "申請者" });
    const guild = store.createGuild(owner.id, "持久狼群",
      { description: "簡介", announcement: "公告", joinApproval: true });
    const app = store.createGuildApplication(guild.id, applicant.id, "hi");
    resetDb();
    store = getDb({ dataDir: dir, backend: "json" });
    const reopened = store.getGuildById(guild.id);
    assert.strictEqual(reopened.description, "簡介");
    assert.strictEqual(reopened.announcement, "公告");
    assert.strictEqual(reopened.joinApproval, true);
    assert.strictEqual(store.getGuildApplication(app.id).status, "pending");
    assert.throws(
      () => store.createGuildApplication(guild.id, applicant.id, "again"),
      (e) => e.code === "APPLICATION_PENDING");
  } finally {
    resetDb();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  /* SQLite migration: pre-5C guilds table gains columns with defaults. */
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "hk-batch5-sqlite-"));
  try {
    const { DatabaseSync } = require("node:sqlite");
    const raw = new DatabaseSync(path.join(dir2, "hk-werewolf.sqlite"));
    raw.exec("CREATE TABLE guilds(id TEXT PRIMARY KEY, name TEXT NOT NULL," +
      " name_key TEXT NOT NULL UNIQUE, owner_id TEXT NOT NULL," +
      " created_at TEXT NOT NULL);" +
      "INSERT INTO guilds VALUES('g_old','舊公會','舊公會','u_old'," +
      "'2026-12-01T00:00:00.000Z');");
    raw.close();
    resetDb();
    const store = getDb({ dataDir: dir2 });
    const old = store.getGuildById("g_old");
    assert.strictEqual(old.description, "");
    assert.strictEqual(old.announcement, "");
    assert.strictEqual(old.joinApproval, false);
    const updated = store.updateGuild("g_old",
      { description: "新簡介", joinApproval: true });
    assert.strictEqual(updated.description, "新簡介");
    assert.strictEqual(updated.joinApproval, true);
  } finally {
    resetDb();
    fs.rmSync(dir2, { recursive: true, force: true });
    /* Restore the shared in-memory store for any later tests. */
    db = getDb({ backend: "memory" });
  }
});
