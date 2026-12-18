"use strict";
/* Batch 7A: queue / room-invite DB persistence (SQLite/JSON/memory),
   dormant restore after restart (no conn = not online, never fills
   a match), reclaim via presence_hello / queue_status, expiry
   cleanup, password never persisted. (Guest queue was in-memory
   only in batch 7; batch 9C guest token persistence supersedes
   that part — see guest-queue-batch9.test.js.) */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { RoomManager } = require("../src/rooms");
const { getDb, resetDb } = require("../src/db");
const { createServer } = require("../src/index");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const resolveUserId = (tok) =>
  (typeof tok === "string" && tok.startsWith("tok:"))
    ? tok.slice(4) : null;

function fakeConn(rooms) {
  const conn = { msgs: [], closed: false, handlers: {},
    send(o) { this.msgs.push(o); },
    on(ev, cb) { this.handlers[ev] = cb; },
    close() { this.closed = true; if (this.handlers.close) this.handlers.close(); },
    ping() {},
    say(obj) { this.handlers.message(JSON.stringify(obj)); },
    find(type) { return this.msgs.filter((m) => m.type === type); },
    last(type) { const l = this.find(type); return l[l.length - 1]; },
  };
  rooms.handleConnection(conn, []);
  conn.msgs.length = 0; /* drop welcome */
  return conn;
}
function makeRooms(db, config) {
  return new RoomManager(Object.assign(
    { db, resolveUserId, phaseTimeoutMs: 0 }, config || {}));
}
function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "hk-batch7-"));
}
/* Fresh DB per backend kind; file backends can be reopened on the
   same dir to simulate a real process restart. */
function openDb(kind, dir) {
  resetDb();
  if (kind === "memory") return getDb({ backend: "memory" });
  return getDb({ backend: kind, dataDir: dir });
}

test("db helpers: whitelist strips password/conn, guest queue not persisted, replace + prune (all backends)", () => {
  for (const kind of ["sqlite", "json", "memory"]) {
    const dir = tmpDir();
    const db = openDb(kind, dir);
    const now = Date.now();
    /* Guest / no userId: never written. */
    assert.strictEqual(db.saveQueueEntry({ board: "6-rookie",
      key: "k", enqueuedAt: now, expiresAt: now + 60000 }), null, kind);
    assert.strictEqual(db.listQueueEntries().length, 0, kind);
    /* Extra fields (password, token, conn) are dropped, not stored. */
    db.saveQueueEntry({ userId: "u1", board: "6-rookie", key: "k1",
      name: "甲", avatar: "a01", sheriffOpt: "off",
      enqueuedAt: now, expiresAt: now + 60000,
      password: "PW-SECRET-9876", authToken: "tok:u1", conn: {} });
    let rows = db.listQueueEntries();
    assert.strictEqual(rows.length, 1, kind);
    assert.strictEqual(rows[0].sheriffOpt, "off", kind);
    assert.ok(!JSON.stringify(rows).includes("PW-SECRET-9876"), kind);
    assert.ok(!("password" in rows[0]) && !("authToken" in rows[0]), kind);
    /* Same account re-queue replaces the row. */
    db.saveQueueEntry({ userId: "u1", board: "8-standard", key: "k2",
      name: "甲", enqueuedAt: now + 1, expiresAt: now + 60000 });
    rows = db.listQueueEntries();
    assert.strictEqual(rows.length, 1, kind);
    assert.strictEqual(rows[0].board, "8-standard", kind);
    /* Invite: hasPassword hint only, password dropped. */
    db.saveRoomInvite({ id: "inv_1", fromId: "u1", fromName: "甲",
      toId: "u2", code: "ABC234", board: "6-rookie", size: 6,
      humans: 1, status: "pending", createdAt: now,
      expiresAt: now + 60000, hasPassword: true,
      password: "PW-SECRET-9876" });
    const invs = db.listRoomInvites();
    assert.strictEqual(invs[0].hasPassword, true, kind);
    assert.ok(!JSON.stringify(invs).includes("PW-SECRET-9876"), kind);
    if (kind === "json") {
      const raw = fs.readFileSync(path.join(dir, "db.json"), "utf8");
      assert.ok(!raw.includes("PW-SECRET-9876"), "json file has no password");
    }
    /* Prune: queue expired deleted; invite pending->expired kept. */
    assert.strictEqual(db.pruneQueueEntries(now + 120000), 1, kind);
    assert.strictEqual(db.listQueueEntries().length, 0, kind);
    const pr = db.pruneRoomInvites(now + 120000, now - 1000);
    assert.strictEqual(pr.expired, 1, kind);
    assert.strictEqual(db.listRoomInvites()[0].status, "expired", kind);
    /* deleteUser cleans queue + invites. */
    const user = db.createUser({ email: "b7-" + kind + "@example.com",
      passHash: "x", provider: "email", name: "乙" });
    db.saveQueueEntry({ userId: user.id, board: "6-rookie", key: "k",
      enqueuedAt: now, expiresAt: now + 60000 });
    db.saveRoomInvite({ id: "inv_2", fromId: user.id, toId: "u9",
      code: "ABC234", createdAt: now, expiresAt: now + 60000 });
    db.deleteUser(user.id);
    assert.strictEqual(db.listQueueEntries().length, 0, kind);
    assert.ok(!db.listRoomInvites().some((i) => i.id === "inv_2"), kind);
    resetDb();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("queue restart: dormant entry not counted/matched, reclaim via queue_status fills match", async () => {
  const dir = tmpDir();
  let db = openDb("sqlite", dir);
  let rooms = makeRooms(db);
  const a = fakeConn(rooms);
  a.say({ type: "queue_join", board: "6-rookie", name: "甲",
    avatar: "a01", authToken: "tok:u-a" });
  assert.strictEqual(a.last("queue_state").queued, 1);
  assert.strictEqual(db.listQueueEntries().length, 1);
  const enqueuedAt = db.listQueueEntries()[0].enqueuedAt;
  rooms.dispose(); /* process going away: DB row must survive */
  resetDb();
  db = openDb("sqlite", dir); /* real reopen of the SQLite file */
  rooms = makeRooms(db);
  /* Dormant: present in memory+DB, but not online anywhere. */
  assert.strictEqual(rooms.matchQueue.length, 1);
  assert.strictEqual(rooms.matchQueue[0].conn, null);
  assert.strictEqual(rooms.matchQueue[0].enqueuedAt, enqueuedAt);
  let counts = rooms.queueCounts().find((q) => q.board === "6-rookie");
  assert.strictEqual(counts.queued, 0, "dormant not counted as queued");
  assert.strictEqual(counts.waitingReconnect, 1);
  assert.ok(!rooms.presenceByUserId().has("u-a"),
    "dormant not in presence");
  /* 5 live players join: 5 live + 1 dormant must NOT open a room. */
  const live = [];
  for (let i = 0; i < 5; i++) {
    const c = fakeConn(rooms);
    c.say({ type: "queue_join", board: "6-rookie", name: "玩家" + i,
      authToken: "tok:u-" + i });
    live.push(c);
  }
  assert.strictEqual(rooms.rooms.size, 0, "no room from dormant filler");
  assert.ok(live.every((c) => !c.last("queue_matched")));
  counts = rooms.queueCounts().find((q) => q.board === "6-rookie");
  assert.strictEqual(counts.queued, 5);
  assert.strictEqual(counts.waitingReconnect, 1);
  /* Owner reconnects and reclaims: now 6 live -> match opens. */
  const a2 = fakeConn(rooms);
  a2.say({ type: "queue_status", authToken: "tok:u-a" });
  assert.ok(a2.last("queue_matched"), "reclaim completes the match");
  assert.strictEqual(rooms.rooms.size, 1);
  const room = [...rooms.rooms.values()][0];
  assert.strictEqual(room.players.filter((pl) => !pl.isBot).length, 6);
  assert.ok(room.players.some((pl) => pl.userId === "u-a"));
  assert.strictEqual(db.listQueueEntries().length, 0,
    "matched entries removed from DB");
  rooms.dispose(); resetDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("queue reclaim via presence_hello keeps enqueuedAt and reports restored state", () => {
  const db = openDb("memory");
  let rooms = makeRooms(db);
  const a = fakeConn(rooms);
  a.say({ type: "queue_join", board: "8-standard", name: "甲",
    authToken: "tok:u-a" });
  const enqueuedAt = a.last("queue_state").enqueuedAt;
  rooms.dispose();
  rooms = makeRooms(db); /* same DB object, new Rooms = restart */
  const a2 = fakeConn(rooms);
  a2.say({ type: "presence_hello", playerId: "player-a1", name: "甲",
    authToken: "tok:u-a" });
  assert.ok(a2.last("presence_ok").verified);
  const st = a2.last("queue_state");
  assert.ok(st, "queue_state after presence_hello");
  assert.strictEqual(st.board, "8-standard");
  assert.strictEqual(st.queued, 1);
  assert.strictEqual(st.position, 1);
  assert.strictEqual(st.enqueuedAt, enqueuedAt, "original enqueue time kept");
  assert.strictEqual(st.restored, true);
  assert.strictEqual(rooms.presenceByUserId().get("u-a").status, "queued");
  /* queue_status on the live conn still answers normally. */
  a2.say({ type: "queue_status" });
  assert.strictEqual(a2.last("queue_state").queued, 1);
  rooms.dispose(); resetDb();
});

test("queue expiry: startup prune + restored timer + guest token persisted (batch 9C) + disconnect clears DB", async () => {
  const db = openDb("memory");
  const now = Date.now();
  db.saveQueueEntry({ userId: "u-old", board: "6-rookie", key: "k",
    name: "舊", enqueuedAt: now - 10000, expiresAt: now - 1000 });
  db.saveQueueEntry({ userId: "u-soon", board: "6-rookie", key: "k",
    name: "快", enqueuedAt: now, expiresAt: now + 60 });
  let rooms = makeRooms(db);
  assert.ok(!rooms.matchQueue.some((e) => e.userId === "u-old"),
    "expired pruned at startup");
  assert.ok(!db.listQueueEntries().some((e) => e.userId === "u-old"));
  assert.strictEqual(rooms.matchQueue.length, 1);
  await sleep(140); /* restored entry timer fires */
  assert.strictEqual(rooms.matchQueue.length, 0, "restored entry expires");
  assert.strictEqual(db.listQueueEntries().length, 0);
  /* Guest queue (batch 9C supersedes batch 7 in-memory-only):
     token hash persisted, raw token never in DB, entry restores
     dormant after restart and is reclaimed by token. */
  const g = fakeConn(rooms);
  g.say({ type: "queue_join", board: "6-rookie", name: "訪客" });
  assert.strictEqual(g.last("queue_state").queued, 1);
  const guestToken = g.last("queue_state").guestQueueToken;
  assert.ok(guestToken, "guest token issued");
  assert.strictEqual(db.listQueueEntries().length, 1, "guest hash in DB");
  assert.strictEqual(db.listQueueEntries()[0].userId, null);
  assert.ok(!JSON.stringify(db.listQueueEntries()).includes(guestToken),
    "raw guest token not in DB");
  rooms.dispose();
  rooms = makeRooms(db);
  assert.strictEqual(rooms.matchQueue.length, 1,
    "guest queue restored dormant on restart");
  assert.strictEqual(rooms.matchQueue[0].conn, null);
  const g2 = fakeConn(rooms);
  g2.say({ type: "queue_leave", guestQueueToken: guestToken });
  assert.strictEqual(rooms.matchQueue.length, 0);
  assert.strictEqual(db.listQueueEntries().length, 0);
  /* Registered disconnect leaves queue and clears the DB row. */
  const a = fakeConn(rooms);
  a.say({ type: "queue_join", board: "6-rookie", name: "甲",
    authToken: "tok:u-a" });
  assert.strictEqual(db.listQueueEntries().length, 1);
  a.close();
  assert.strictEqual(rooms.matchQueue.length, 0);
  assert.strictEqual(db.listQueueEntries().length, 0);
  rooms.dispose(); resetDb();
});

test("same account re-queue replaces old entry (DB + counts)", () => {
  const db = openDb("memory");
  const rooms = makeRooms(db);
  const a1 = fakeConn(rooms);
  a1.say({ type: "queue_join", board: "6-rookie", name: "甲",
    authToken: "tok:u-a" });
  const a2 = fakeConn(rooms);
  a2.say({ type: "queue_join", board: "8-standard", name: "甲",
    authToken: "tok:u-a" });
  assert.ok(a1.last("queue_cancelled"), "old conn told it was replaced");
  assert.strictEqual(rooms.matchQueue.length, 1);
  assert.strictEqual(rooms.matchQueue[0].board, "8-standard");
  const rows = db.listQueueEntries();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].board, "8-standard");
  rooms.dispose(); resetDb();
});

test("invite restart: pending survives, hasPassword hint only, password nowhere in DB, accept after restart", () => {
  const dir = tmpDir();
  let db = openDb("json", dir);
  let rooms = makeRooms(db);
  const created = rooms.createRoom("6-rookie", "房主", null, false, "2468");
  assert.ok(!created.error);
  const inv = rooms.createRoomInvite({ fromId: "u-host", fromName: "房主",
    toId: "u-friend", toName: "朋友", code: created.room.code,
    board: "6-rookie", size: 6, humans: 1,
    password: "PW-SECRET-9876" /* must be dropped */ });
  assert.strictEqual(inv.hasPassword, true, "derived from room hash");
  assert.ok(!("password" in inv));
  const raw = fs.readFileSync(path.join(dir, "db.json"), "utf8");
  assert.ok(!raw.includes("PW-SECRET-9876"), "password not in DB file");
  assert.ok(raw.includes('"hasPassword":true'));
  rooms.dispose(); resetDb();
  db = openDb("json", dir);
  rooms = makeRooms(db);
  const inbox = rooms.listRoomInvitesFor("u-friend");
  assert.strictEqual(inbox.length, 1, "invite survives restart");
  assert.strictEqual(inbox[0].inviteId, inv.id);
  assert.strictEqual(inbox[0].hasPassword, true);
  assert.ok(!JSON.stringify(inbox).includes("PW-SECRET-9876"));
  /* Duplicate invite to same room reuses the restored row. */
  const dup = rooms.createRoomInvite({ fromId: "u-host", fromName: "房主",
    toId: "u-friend", code: created.room.code, board: "6-rookie" });
  assert.strictEqual(dup.id, inv.id);
  assert.strictEqual(db.listRoomInvites().length, 1);
  /* Wrong invitee cannot accept; right invitee can (password itself
     is social.js in-memory only, gone after restart -> manual entry). */
  assert.strictEqual(
    rooms.respondRoomInvite(inv.id, "u-other", true).error,
    "invite_not_found");
  const r = rooms.respondRoomInvite(inv.id, "u-friend", true, "朋友");
  assert.ok(!r.error);
  assert.strictEqual(db.listRoomInvites()[0].status, "accepted");
  rooms.dispose(); resetDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("invite expiry: startup marks expired, sweep deletes old rows (DB too)", () => {
  const db = openDb("memory");
  const now = Date.now();
  db.saveRoomInvite({ id: "inv_exp", fromId: "u1", toId: "u2",
    code: "ABC234", board: "6-rookie", status: "pending",
    createdAt: now - 60000, expiresAt: now - 1000 });
  db.saveRoomInvite({ id: "inv_old", fromId: "u1", toId: "u2",
    code: "ABC234", board: "6-rookie", status: "declined",
    createdAt: now - 60 * 60 * 1000, expiresAt: now - 59 * 60 * 1000 });
  const rooms = makeRooms(db);
  assert.strictEqual(rooms.roomInvites.get("inv_exp").status, "expired");
  assert.ok(!rooms.roomInvites.has("inv_old"), "old row pruned at startup");
  assert.strictEqual(
    rooms.respondRoomInvite("inv_exp", "u2", true).error, "invite_expired");
  assert.ok(!db.listRoomInvites().some((i) => i.id === "inv_old"));
  /* Periodic sweep expires a pending invite that lapses while running. */
  const inv = rooms.createRoomInvite({ fromId: "u1", fromName: "甲",
    toId: "u3", code: "ABC234", board: "6-rookie" });
  inv.expiresAt = Date.now() - 1;
  rooms.sweepRooms();
  assert.strictEqual(rooms.roomInvites.get(inv.id).status, "expired");
  assert.strictEqual(
    db.listRoomInvites().find((i) => i.id === inv.id).status, "expired");
  rooms.dispose(); resetDb();
});

test("index wiring: db passed to RoomManager, config reports persisted, restart via createServer", async (t) => {
  const db = openDb("memory");
  const mk = () => createServer({ db, config: { port: 0,
    host: "127.0.0.1", staticDir: null, phaseTimeoutMs: 0,
    jwtSecret: "batch7-test-secret" } });
  let app = mk();
  assert.strictEqual(app.rooms.db, db);
  let addr = await app.listen(0, "127.0.0.1");
  const cfg = await new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port: addr.port, path: "/api/config" },
      (res) => { let s = ""; res.on("data", (c) => { s += c; });
        res.on("end", () => resolve(JSON.parse(s))); })
      .on("error", reject);
  });
  assert.strictEqual(cfg.matchmaking.persisted, true);
  /* Queue a registered player through the real rooms, then restart
     the whole server on the same DB: entry comes back dormant. */
  const c = fakeConn(app.rooms);
  /* resolveUserId here verifies real JWTs; sign one like auth does. */
  const { signToken } = require("../src/auth");
  const user = db.createUser({ email: "b7-http@example.com",
    passHash: "x", provider: "email", name: "甲" });
  const token = signToken({ sub: user.id, provider: "email" },
    "batch7-test-secret");
  c.say({ type: "queue_join", board: "6-rookie", name: "甲",
    authToken: token });
  assert.strictEqual(c.last("queue_state").queued, 1);
  await app.close();
  app = mk();
  t.after(() => app.close());
  addr = await app.listen(0, "127.0.0.1");
  assert.strictEqual(app.rooms.matchQueue.length, 1);
  assert.strictEqual(app.rooms.matchQueue[0].conn, null, "dormant");
  assert.strictEqual(app.rooms.queueCounts()
    .find((q) => q.board === "6-rookie").queued, 0);
  resetDb();
});
