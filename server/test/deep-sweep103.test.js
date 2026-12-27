"use strict";
/* ninefix103-C server deep-sweep regression: guild_chat fanout
   re-verified every recipient with a separate
   db.getGuildMembership() (66C recipient re-verify) — memberLimit
   0 is unlimited, so one post cost O(online guildmates) queries
   (sqlite prepared query each; JSON a linear guildMembers.find
   each, O(online x total members)). Probe (500 online, 5000
   total members): 502 membership calls and ~9.8ms CPU sqlite /
   ~3.2ms JSON per message; the 700ms sender rate does not bound
   a guild with many senders. Fix: db.guildMemberIdsAmong batch
   check (both backends), rooms prefers it and keeps the exact
   per-recipient verify as fallback. Semantics verbatim: members
   (incl. duplicate conns) and no-userId presence receive;
   revoked / other-guild presence does not and loses
   guildId/guildName. */
const test = require("node:test");
const assert = require("node:assert");
const { getDb, resetDb } = require("../src/db");
const { RoomManager } = require("../src/rooms");

function seed(db, label, n) {
  const owner = db.createUser({ email: "s103o" + label + "@example.com",
    provider: "email", name: "Owner" });
  const g = db.createGuild(owner.id, "Sweep103" + label, {});
  const members = [owner];
  for (let i = 0; i < n - 1; i++) {
    const u = db.createUser({
      email: "s103" + label + i + "@example.com",
      provider: "email", name: "M" + i });
    db.addGuildMember(g.id, u.id, "member");
    members.push(u);
  }
  const ownerB = db.createUser({
    email: "s103ob" + label + "@example.com",
    provider: "email", name: "OwnerB" });
  const gB = db.createGuild(ownerB.id, "Sweep103B" + label, {});
  const revoked = db.createUser({
    email: "s103r" + label + "@example.com",
    provider: "email", name: "Revoked" });
  db.addGuildMember(g.id, revoked.id, "member");
  db.removeGuildMember(g.id, revoked.id);
  return { g, gB, members, ownerB, revoked };
}

function presence(rm, g, members, extra) {
  const mk = (pr) => {
    const conn = { sent: [], send(m) { this.sent.push(m); } };
    rm.presence.set(conn, pr);
    return conn;
  };
  const conns = members.map((u) => mk({ playerId: "p_" + u.id,
    userId: u.id, name: u.name, guildId: g.id, guildName: g.name }));
  const revokedConn = mk({ playerId: "p_revoked",
    userId: extra.revoked.id, name: "Revoked",
    guildId: g.id, guildName: g.name });
  const otherConn = mk({ playerId: "p_other",
    userId: extra.ownerB.id, name: "OwnerB",
    guildId: g.id, guildName: g.name });
  const anonConn = mk({ playerId: "p_anon", userId: null,
    name: "Anon", guildId: g.id, guildName: g.name });
  const dupConn = mk({ playerId: "p_dup", userId: members[1].id,
    name: "Dup", guildId: g.id, guildName: g.name });
  return { conns, revokedConn, otherConn, anonConn, dupConn };
}

function assertSemantics(rm, g, p) {
  const got = (c) => c.sent.filter((m) => m.type === "guild_chat").length;
  assert.strictEqual(got(p.conns[0]), 1, "sender receives");
  assert.strictEqual(got(p.conns[1]), 1, "member receives");
  assert.strictEqual(got(p.dupConn), 1, "duplicate conn receives");
  assert.strictEqual(got(p.anonConn), 1,
    "no-userId presence unchanged (old verify behaviour)");
  assert.strictEqual(got(p.revokedConn), 0, "revoked excluded");
  assert.strictEqual(got(p.otherConn), 0, "other-guild excluded");
  assert.strictEqual(rm.presence.get(p.revokedConn).guildId, null);
  assert.strictEqual(rm.presence.get(p.otherConn).guildId, null);
  assert.strictEqual(rm.presence.get(p.anonConn).guildId, g.id);
}

function fanoutCheck(db, label) {
  const s = seed(db, label, 300);
  const rm = new RoomManager({ db });
  const p = presence(rm, s.g, s.members, s);
  let membershipCalls = 0, batchCalls = 0;
  const orig = db.getGuildMembership.bind(db);
  db.getGuildMembership = (uid) => { membershipCalls++; return orig(uid); };
  const origBatch = db.guildMemberIdsAmong.bind(db);
  db.guildMemberIdsAmong = (...a) => { batchCalls++; return origBatch(...a); };
  const r = rm.postGuildChat(p.conns[0], "hello guild");
  assert.strictEqual(r.ok, true);
  assert.strictEqual(batchCalls, 1, "one batch check per message");
  assert.strictEqual(membershipCalls, 1,
    "only the sender verify remains, not one per recipient");
  assertSemantics(rm, s.g, p);
  rm.dispose();
  return s;
}

test("103C sqlite guild fanout batches recipient re-verify", () => {
  resetDb();
  fanoutCheck(getDb({ backend: "memory" }), "sq");
  resetDb();
});

test("103C JSON guild fanout batches recipient re-verify", () => {
  resetDb();
  fanoutCheck(getDb({ backend: "json", dataDir: ":memory:" }), "js");
  resetDb();
});

test("103C guildMemberIdsAmong semantics incl. chunking", () => {
  for (const [label, opts] of [
    ["csq", { backend: "memory" }],
    ["cjs", { backend: "json", dataDir: ":memory:" }],
  ]) {
    resetDb();
    const db = getDb(opts);
    /* 450 members crosses the sqlite 400-id IN chunk. */
    const s = seed(db, label, 450);
    const ids = s.members.map((u) => u.id);
    const all = db.guildMemberIdsAmong(s.g.id,
      [...ids, ids[0], s.ownerB.id, s.revoked.id, "u_unknown",
        null, undefined]);
    assert.deepStrictEqual(new Set(all), new Set(ids), label);
    assert.deepStrictEqual(db.guildMemberIdsAmong(s.g.id, []), []);
    assert.deepStrictEqual(db.guildMemberIdsAmong(s.g.id, null), []);
    assert.deepStrictEqual(
      db.guildMemberIdsAmong(s.gB.id, ids), [],
      label + " wrong guild matches nobody");
    assert.deepStrictEqual(
      db.guildMemberIdsAmong(s.gB.id, [s.ownerB.id]),
      [s.ownerB.id], label);
    resetDb();
  }
});

test("103C db double without batch keeps per-recipient verify", () => {
  resetDb();
  const db = getDb({ backend: "memory" });
  const s = seed(db, "fb", 20);
  let membershipCalls = 0;
  const orig = db.getGuildMembership.bind(db);
  const double = Object.assign({}, db, {
    guildMemberIdsAmong: undefined,
    getGuildMembership(uid) { membershipCalls++; return orig(uid); },
  });
  const rm = new RoomManager({ db: double });
  const p = presence(rm, s.g, s.members, s);
  const r = rm.postGuildChat(p.conns[0], "fallback hello");
  assert.strictEqual(r.ok, true);
  assert.ok(membershipCalls > 20,
    "fallback re-verifies recipients individually");
  assertSemantics(rm, s.g, p);
  rm.dispose();
  resetDb();
});
