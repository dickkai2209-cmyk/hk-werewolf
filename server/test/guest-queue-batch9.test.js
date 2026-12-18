"use strict";
/* Batch 9C: guest quick-match queue persistence via a server-issued
   opaque token. DB stores only the token SHA-256 hash (raw token,
   room password and auth token are whitelist-dropped); after a
   restart the guest entry restores DORMANT (not counted, never
   fills a match) and is reclaimed by presenting the token on
   queue_status / queue_join / presence_hello; queue_leave by token,
   expiry cleanup, disconnect cleanup, re-queue replace. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { RoomManager } = require("../src/rooms");
const { getDb, resetDb } = require("../src/db");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const resolveUserId = (tok) =>
  (typeof tok === "string" && tok.startsWith("tok:"))
    ? tok.slice(4) : null;
const hashOf = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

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
  return fs.mkdtempSync(path.join(os.tmpdir(), "hk-batch9-"));
}
function openDb(kind, dir) {
  resetDb();
  if (kind === "memory") return getDb({ backend: "memory" });
  return getDb({ backend: kind, dataDir: dir });
}

test("db helpers: guest hash persists, raw token/password dropped, replace/remove/prune (all backends)", () => {
  for (const kind of ["sqlite", "json", "memory"]) {
    const dir = tmpDir();
    const db = openDb(kind, dir);
    const now = Date.now();
    const rawToken = "gq_" + "A".repeat(43);
    const hash = hashOf(rawToken);
    /* No userId and no guest hash: still never written. */
    assert.strictEqual(db.saveQueueEntry({ board: "6-rookie",
      key: "k", enqueuedAt: now, expiresAt: now + 60000 }), null, kind);
    /* Malformed hash: never written. */
    assert.strictEqual(db.saveQueueEntry({ board: "6-rookie", key: "k",
      guestTokenHash: "not-a-hash",
      enqueuedAt: now, expiresAt: now + 60000 }), null, kind);
    assert.strictEqual(db.listQueueEntries().length, 0, kind);
    /* Guest row: hash only; raw token/password/authToken dropped. */
    const saved = db.saveQueueEntry({ board: "6-rookie", key: "k1",
      name: "遊客甲", avatar: "a01", sheriffOpt: null,
      guestTokenHash: hash, guestQueueToken: rawToken,
      password: "PW-SECRET-9876", authToken: "AUTH-SECRET-9876",
      enqueuedAt: now, expiresAt: now + 60000 });
    assert.strictEqual(saved.userId, null, kind);
    assert.strictEqual(saved.guestTokenHash, hash, kind);
    let rows = db.listQueueEntries();
    assert.strictEqual(rows.length, 1, kind);
    assert.strictEqual(rows[0].userId, null, kind);
    assert.strictEqual(rows[0].guestTokenHash, hash, kind);
    const dump = JSON.stringify(rows);
    assert.ok(!dump.includes(rawToken), kind + " raw token not listed");
    assert.ok(!dump.includes("PW-SECRET-9876"), kind);
    assert.ok(!dump.includes("AUTH-SECRET-9876"), kind);
    assert.ok(!("password" in rows[0]) &&
      !("guestQueueToken" in rows[0]), kind);
    if (kind === "json") {
      const raw = fs.readFileSync(path.join(dir, "db.json"), "utf8");
      assert.ok(!raw.includes(rawToken), "json file has no raw token");
      assert.ok(!raw.includes("PW-SECRET-9876"), "json file no password");
      assert.ok(raw.includes(hash), "json file stores the hash");
    }
    /* Same guest token re-queue replaces the row. */
    db.saveQueueEntry({ board: "8-standard", key: "k2", name: "遊客甲",
      guestTokenHash: hash, enqueuedAt: now + 1,
      expiresAt: now + 60000 });
    rows = db.listQueueEntries();
    assert.strictEqual(rows.length, 1, kind);
    assert.strictEqual(rows[0].board, "8-standard", kind);
    /* Registered + guest rows coexist; remove by entry object. */
    db.saveQueueEntry({ userId: "u1", board: "6-rookie", key: "k",
      enqueuedAt: now, expiresAt: now + 60000 });
    assert.strictEqual(db.listQueueEntries().length, 2, kind);
    assert.strictEqual(db.removeQueueEntry({ guestTokenHash: hash }),
      true, kind);
    rows = db.listQueueEntries();
    assert.strictEqual(rows.length, 1, kind);
    assert.strictEqual(rows[0].userId, "u1", kind);
    /* Prune expired guest row. */
    db.saveQueueEntry({ board: "6-rookie", key: "k", name: "舊遊客",
      guestTokenHash: hash, enqueuedAt: now - 10000,
      expiresAt: now - 1000 });
    assert.strictEqual(db.pruneQueueEntries(now), 1, kind);
    assert.ok(!db.listQueueEntries()
      .some((r) => r.guestTokenHash === hash), kind);
    resetDb();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("guest queue restart: token issued, dormant not counted/matched, queue_status reclaim fills match", () => {
  const dir = tmpDir();
  let db = openDb("sqlite", dir);
  let rooms = makeRooms(db);
  const g = fakeConn(rooms);
  g.say({ type: "queue_join", board: "6-rookie", name: "遊客甲",
    avatar: "a01", password: "PW-SECRET-9876" });
  const st = g.last("queue_state");
  assert.strictEqual(st.queued, 1);
  assert.strictEqual(st.guest, true);
  assert.match(st.guestQueueToken, /^gq_[A-Za-z0-9_-]{43}$/);
  const token = st.guestQueueToken;
  let rows = db.listQueueEntries();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].userId, null);
  assert.strictEqual(rows[0].guestTokenHash, hashOf(token));
  assert.ok(!JSON.stringify(rows).includes(token), "raw token not in DB");
  assert.ok(!JSON.stringify(rows).includes("PW-SECRET-9876"));
  const enqueuedAt = rows[0].enqueuedAt;
  rooms.dispose(); /* process going away: DB row must survive */
  resetDb();
  db = openDb("sqlite", dir); /* real reopen of the SQLite file */
  rooms = makeRooms(db);
  assert.strictEqual(rooms.matchQueue.length, 1);
  assert.strictEqual(rooms.matchQueue[0].conn, null);
  assert.strictEqual(rooms.matchQueue[0].userId, null);
  assert.strictEqual(rooms.matchQueue[0].enqueuedAt, enqueuedAt);
  let counts = rooms.queueCounts().find((q) => q.board === "6-rookie");
  assert.strictEqual(counts.queued, 0, "dormant guest not counted");
  assert.strictEqual(counts.waitingReconnect, 1);
  assert.strictEqual(rooms.presenceByUserId().size, 0,
    "guest never in registered presence");
  /* 5 live + 1 dormant guest must NOT open a room. */
  const live = [];
  for (let i = 0; i < 5; i++) {
    const c = fakeConn(rooms);
    c.say({ type: "queue_join", board: "6-rookie", name: "玩家" + i,
      authToken: "tok:u-" + i });
    live.push(c);
  }
  assert.strictEqual(rooms.rooms.size, 0, "no room from dormant filler");
  assert.ok(live.every((c) => !c.last("queue_matched")));
  assert.ok(live.every((c) =>
    !c.last("queue_state").guestQueueToken),
    "registered players get no guest token");
  /* Wrong token: no reclaim, just counts. */
  const wrong = fakeConn(rooms);
  wrong.say({ type: "queue_status",
    guestQueueToken: "gq_" + "B".repeat(43) });
  assert.ok(wrong.last("queue_counts"));
  assert.ok(!wrong.last("queue_state"));
  assert.strictEqual(rooms.rooms.size, 0);
  /* Token holder reclaims: 6 live -> match, guest seat unranked. */
  const g2 = fakeConn(rooms);
  g2.say({ type: "queue_status", guestQueueToken: token });
  assert.ok(g2.last("queue_matched"), "guest reclaim completes match");
  assert.strictEqual(rooms.rooms.size, 1);
  const room = [...rooms.rooms.values()][0];
  const humans = room.players.filter((pl) => !pl.isBot);
  assert.strictEqual(humans.length, 6);
  assert.ok(humans.some((pl) => pl.name === "遊客甲" && !pl.userId),
    "guest seat has no registered userId");
  assert.strictEqual(db.listQueueEntries().length, 0,
    "matched entries removed from DB");
  rooms.dispose(); resetDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("guest reclaim via presence_hello + queue_join keeps enqueuedAt; weak token never accepted", () => {
  const db = openDb("memory");
  let rooms = makeRooms(db);
  const g = fakeConn(rooms);
  /* Weak/guessed token string is ignored; server issues a real one. */
  g.say({ type: "queue_join", board: "8-standard", name: "遊客乙",
    guestQueueToken: "gq_short" });
  const st = g.last("queue_state");
  assert.match(st.guestQueueToken, /^gq_[A-Za-z0-9_-]{43}$/);
  assert.notStrictEqual(st.guestQueueToken, "gq_short");
  const token = st.guestQueueToken;
  const enqueuedAt = st.enqueuedAt;
  rooms.dispose();
  rooms = makeRooms(db); /* restart on same DB */
  const g2 = fakeConn(rooms);
  g2.say({ type: "presence_hello", playerId: "guest-player-1",
    name: "遊客乙", guestQueueToken: token });
  const st2 = g2.last("queue_state");
  assert.ok(st2, "queue_state after presence_hello reclaim");
  assert.strictEqual(st2.board, "8-standard");
  assert.strictEqual(st2.queued, 1);
  assert.strictEqual(st2.enqueuedAt, enqueuedAt, "enqueue time kept");
  assert.strictEqual(st2.restored, true);
  assert.strictEqual(st2.guest, true);
  assert.strictEqual(st2.guestQueueToken, token,
    "raw token echoed only to owner conn");
  /* Duplicate join on same conn resends state with the token. */
  g2.say({ type: "queue_join", board: "8-standard", name: "遊客乙",
    guestQueueToken: token });
  assert.strictEqual(g2.last("queue_state").enqueuedAt, enqueuedAt);
  assert.strictEqual(rooms.matchQueue.length, 1);
  rooms.dispose();
  /* queue_join with token after another restart also reclaims. */
  rooms = makeRooms(db);
  const g3 = fakeConn(rooms);
  g3.say({ type: "queue_join", board: "8-standard", name: "遊客乙",
    guestQueueToken: token });
  assert.strictEqual(g3.last("queue_state").enqueuedAt, enqueuedAt);
  assert.strictEqual(g3.last("queue_state").queued, 1);
  rooms.dispose(); resetDb();
});

test("guest queue_leave by token, expiry cleanup, disconnect cleanup", async () => {
  const db = openDb("memory");
  let rooms = makeRooms(db, { queueTimeoutMs: 60000 });
  const g = fakeConn(rooms);
  g.say({ type: "queue_join", board: "6-rookie", name: "遊客丙" });
  const token = g.last("queue_state").guestQueueToken;
  rooms.dispose();
  rooms = makeRooms(db, { queueTimeoutMs: 60000 });
  assert.strictEqual(rooms.matchQueue.length, 1, "dormant restored");
  /* Leave by token from a fresh conn removes dormant entry + DB. */
  const g2 = fakeConn(rooms);
  g2.say({ type: "queue_leave", guestQueueToken: token });
  assert.ok(g2.last("queue_left"));
  assert.strictEqual(rooms.matchQueue.length, 0);
  assert.strictEqual(db.listQueueEntries().length, 0);
  /* Disconnect still cancels a live guest queue (existing rule). */
  const g3 = fakeConn(rooms);
  g3.say({ type: "queue_join", board: "6-rookie", name: "遊客丁" });
  assert.strictEqual(db.listQueueEntries().length, 1);
  g3.close();
  assert.strictEqual(rooms.matchQueue.length, 0);
  assert.strictEqual(db.listQueueEntries().length, 0);
  rooms.dispose();
  /* Dormant guest entry expires: timer + DB cleanup. */
  const now = Date.now();
  const hash = hashOf("gq_" + "C".repeat(43));
  db.saveQueueEntry({ board: "6-rookie",
    key: "6-rookie|nosheriff", name: "快過期",
    guestTokenHash: hash, enqueuedAt: now, expiresAt: now + 60 });
  db.saveQueueEntry({ board: "6-rookie",
    key: "6-rookie|nosheriff", name: "已過期",
    guestTokenHash: hashOf("gq_" + "D".repeat(43)),
    enqueuedAt: now - 10000, expiresAt: now - 1000 });
  rooms = makeRooms(db);
  assert.strictEqual(rooms.matchQueue.length, 1,
    "expired guest pruned at startup");
  await sleep(140);
  assert.strictEqual(rooms.matchQueue.length, 0,
    "restored guest entry expires");
  assert.strictEqual(db.listQueueEntries().length, 0);
  rooms.dispose(); resetDb();
});

test("guest re-queue replace: other board, live elsewhere, login supersedes guest", () => {
  const db = openDb("memory");
  const rooms = makeRooms(db);
  const g = fakeConn(rooms);
  g.say({ type: "queue_join", board: "6-rookie", name: "遊客戊" });
  const token = g.last("queue_state").guestQueueToken;
  /* Same token, different board from another conn: old slot
     replaced (cancelled), exactly one DB row, new board. */
  const g2 = fakeConn(rooms);
  g2.say({ type: "queue_join", board: "8-standard", name: "遊客戊",
    guestQueueToken: token });
  assert.ok(g.last("queue_cancelled"), "old conn told replaced");
  assert.strictEqual(g2.last("queue_state").board, "8-standard");
  assert.strictEqual(rooms.matchQueue.length, 1);
  let rows = db.listQueueEntries();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].board, "8-standard");
  assert.strictEqual(rows[0].guestTokenHash, hashOf(token));
  /* Logging in (registered) with the guest token supersedes the
     guest entry: one slot, registered identity only. */
  const g3 = fakeConn(rooms);
  g3.say({ type: "queue_join", board: "8-standard", name: "正式玩家",
    authToken: "tok:u-real", guestQueueToken: token });
  assert.strictEqual(rooms.matchQueue.length, 1);
  assert.strictEqual(rooms.matchQueue[0].userId, "u-real");
  assert.strictEqual(rooms.matchQueue[0].guestTokenHash, null);
  rows = db.listQueueEntries();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].userId, "u-real");
  assert.strictEqual(rows[0].guestTokenHash, null);
  rooms.dispose(); resetDb();
});
