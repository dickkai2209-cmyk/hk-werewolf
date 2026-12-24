"use strict";
/* ninefix70: old-schema SQLite upgrade.
   Production boot failed with "no such column: guest_token_hash":
   initSqlite's big CREATE TABLE/INDEX block created the unique index
   match_queue_guest_token ON match_queue(guest_token_hash) BEFORE the
   batch-9C ALTER TABLE migration that adds the column, so any DB file
   whose match_queue predates guest tokens threw during init and the
   migration below it never ran (auth degraded, rooms-only).
   This test builds a pre-9C / pre-5C / pre-has_password database file
   with live rows, opens it through getDb(), and proves the rows
   survive, the columns/index appear, guest queue + room invites work,
   and a second boot is idempotent. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { getDb, resetDb } = require("../src/db");

function buildOldSchemaDb(dir) {
  const { DatabaseSync } = require("node:sqlite");
  const raw = new DatabaseSync(path.join(dir, "hk-werewolf.sqlite"));
  raw.exec(
    /* users as shipped from the start (indexes in init reference
       lower(email) / provider / providerId). */
    "CREATE TABLE users(id TEXT PRIMARY KEY, email TEXT, passHash TEXT," +
    " provider TEXT NOT NULL, providerId TEXT, name TEXT," +
    " createdAt TEXT NOT NULL);" +
    "INSERT INTO users VALUES('u_old','old@example.com','x','email'," +
    "NULL,'舊玩家','2026-12-01T00:00:00.000Z');" +
    /* pre-5C guilds: no description/announcement/join_approval/
       announcement_pinned/member_limit. */
    "CREATE TABLE guilds(id TEXT PRIMARY KEY, name TEXT NOT NULL," +
    " name_key TEXT NOT NULL UNIQUE, owner_id TEXT NOT NULL," +
    " created_at TEXT NOT NULL);" +
    "INSERT INTO guilds VALUES('g_old','舊公會','舊公會','u_old'," +
    "'2026-12-01T00:00:00.000Z');" +
    /* pre-9C match_queue: NO guest_token_hash (the production file). */
    "CREATE TABLE match_queue(user_id TEXT PRIMARY KEY," +
    " board TEXT NOT NULL, queue_key TEXT NOT NULL, name TEXT," +
    " avatar TEXT, sheriff_opt TEXT, enqueued_at INTEGER NOT NULL," +
    " expires_at INTEGER NOT NULL);" +
    "INSERT INTO match_queue VALUES('u_old','12-standard','k-old'," +
    "'舊玩家','a01','null',1765000000000,4102444800000);" +
    /* room_invites without has_password. */
    "CREATE TABLE room_invites(id TEXT PRIMARY KEY," +
    " from_id TEXT NOT NULL, from_name TEXT, to_id TEXT NOT NULL," +
    " to_name TEXT, code TEXT NOT NULL, board TEXT, size INTEGER," +
    " humans INTEGER, status TEXT NOT NULL DEFAULT 'pending'," +
    " created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL," +
    " responded_at INTEGER);" +
    "INSERT INTO room_invites VALUES('inv_old','u_old','舊玩家'," +
    "'u_peer','朋友','1234','12-standard',12,3,'pending'," +
    "1765000000000,4102444800000,NULL);"
  );
  raw.close();
}

test("db migration70: pre-guest-token sqlite opens, rows survive, guest queue works", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hk-mig70-"));
  try {
    buildOldSchemaDb(dir);
    resetDb();
    /* Before ninefix70 this threw ERR_SQLITE_ERROR
       "no such column: guest_token_hash" from the index DDL. */
    const store = getDb({ dataDir: dir });
    assert.strictEqual(store.health().ok, true);
    assert.strictEqual(store.backend, "sqlite");

    /* Pre-existing rows intact. */
    assert.strictEqual(store.getUserById("u_old").name, "舊玩家");
    const guild = store.getGuildById("g_old");
    assert.strictEqual(guild.description, "");
    assert.strictEqual(guild.joinApproval, false);
    const queue0 = store.listQueueEntries();
    assert.strictEqual(queue0.length, 1);
    assert.strictEqual(queue0[0].userId, "u_old");
    assert.strictEqual(queue0[0].guestTokenHash, null);
    const invites0 = store.listRoomInvites();
    assert.strictEqual(invites0.length, 1);
    assert.strictEqual(invites0[0].hasPassword, false);

    /* Guest queue entry (needs guest_token_hash + unique index). */
    const hash = crypto.createHash("sha256")
      .update("gq_" + "B".repeat(43)).digest("hex");
    const now = Date.now();
    const saved = store.saveQueueEntry({ board: "6-rookie", key: "k1",
      name: "遊客乙", avatar: "a02", sheriffOpt: null,
      guestTokenHash: hash, enqueuedAt: now, expiresAt: now + 60000 });
    assert.ok(saved);
    assert.strictEqual(saved.guestTokenHash, hash);
    assert.strictEqual(store.listQueueEntries().length, 2);

    /* Room invite write path needs has_password. */
    const inv = store.saveRoomInvite({ id: "inv_new", fromId: "u_old",
      fromName: "舊玩家", toId: "u_peer", toName: "朋友", code: "5678",
      board: "12-standard", size: 12, humans: 4, status: "pending",
      createdAt: now, expiresAt: now + 60000, respondedAt: null,
      hasPassword: true });
    assert.strictEqual(inv.hasPassword, true);
    assert.strictEqual(store.listRoomInvites().length, 2);

    /* Schema really upgraded on disk: column + partial unique index. */
    resetDb();
    const { DatabaseSync } = require("node:sqlite");
    const raw = new DatabaseSync(path.join(dir, "hk-werewolf.sqlite"),
      { readOnly: true });
    const cols = raw.prepare("PRAGMA table_info(match_queue)").all()
      .map((c) => c.name);
    assert.ok(cols.includes("guest_token_hash"), cols.join(","));
    const inviteCols = raw.prepare("PRAGMA table_info(room_invites)")
      .all().map((c) => c.name);
    assert.ok(inviteCols.includes("has_password"), inviteCols.join(","));
    const idx = raw.prepare("SELECT name FROM sqlite_master" +
      " WHERE type='index' AND name='match_queue_guest_token'").get();
    assert.ok(idx, "match_queue_guest_token index exists");
    raw.close();

    /* Second boot on the upgraded file is idempotent. */
    const store2 = getDb({ dataDir: dir });
    assert.strictEqual(store2.health().ok, true);
    assert.strictEqual(store2.listQueueEntries().length, 2);
    assert.strictEqual(store2.getUserById("u_old").name, "舊玩家");
  } finally {
    resetDb();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
