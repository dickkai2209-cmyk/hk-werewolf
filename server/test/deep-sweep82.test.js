"use strict";
/* ninefix82-C server deep-sweep regression: WS invite-respond had
   no sub-limit. room_invite_accept/decline only paid the
   3000/10s raw-frame budget (18,000/min/conn), and each bogus
   attempt resolved the auth token then called respondRoomInvite
   once per candidate identity — every call pruneRoomInvites()
   scans the whole invites map. Legacy invite_decline counted
   its 10/min identity bound only after the prune + hasPending
   full-map scans and only when a pending invite existed, so
   no-pending floods never counted. Probe at a 5,000-entry
   invites map: 6000 bogus declines = 3000 replies / 6000 prune
   scans / 30M entries / ~2.4s CPU in one 10s window from one
   conn (invite_decline ~2.6s). The HTTP accept/decline twins
   already pay the 30/min/user social write pool and the
   frontend sends these only on a tap, so the fix is a shared
   30/min/conn budget counted at handler entry, excess answered
   invite_rate_limited (the existing room_invite error code). */
const test = require("node:test");
const assert = require("node:assert");
const { RoomManager } = require("../src/rooms");

function fakeConn() {
  return {
    sent: [],
    clientIp: "203.0.113.9",
    send(o) { this.sent.push(o); return true; },
  };
}
function ctxFor(conn) {
  return { conn, err: (code) => conn.send({ type: "error", code }) };
}
const count = (conn, pred) => conn.sent.filter(pred).length;

function seedInvites(rm, n) {
  const now = Date.now();
  for (let i = 0; i < n; i++) {
    rm.roomInvites.set("inv_" + i, { id: "inv_" + i,
      fromId: "u_from" + i, fromName: "F", toId: "u_to" + i,
      toName: "T", code: "ABC234", board: "12-standard", size: 12,
      humans: 3, status: "pending", createdAt: now,
      expiresAt: now + 5 * 60000, respondedAt: null,
      hasPassword: false });
  }
}
function presence(rm, conn, playerId, userId) {
  rm.presence.set(conn, { playerId, userId, name: "Me",
    avatar: null, effect: null, guildId: null, guildName: null });
}

test("82C bogus room_invite_decline flood bounded 30/min/conn", () => {
  const rm = new RoomManager({
    resolveUserId: (t) => (t === "tok" ? "u_me" : null) });
  try {
    seedInvites(rm, 5000);
    let pruneCalls = 0;
    const orig = rm.pruneRoomInvites.bind(rm);
    rm.pruneRoomInvites = (t) => { pruneCalls++; return orig(t); };
    const conn = fakeConn();
    presence(rm, conn, "p_me_123", "u_me");
    const ctx = ctxFor(conn);
    for (let i = 0; i < 6000; i++) {
      rm.dispatch({ type: "room_invite_decline",
        inviteId: "inv_bogus", authToken: "tok" }, ctx);
    }
    assert.strictEqual(count(conn, (m) => m.code === "invite_not_found"),
      30, "only 30 bogus declines served per minute (was 3000/10s)");
    assert.strictEqual(
      count(conn, (m) => m.code === "invite_rate_limited"), 2970,
      "excess within the raw-frame budget answered invite_rate_limited");
    /* 30 served x 2 candidate identities (u_me + p_me_123). */
    assert.strictEqual(pruneCalls, 60,
      "invites map not rescanned for excess requests");
    assert.strictEqual(conn._inviteRespondHits.length, 30);
  } finally { rm.dispose(); }
});

test("82C accept/decline/legacy share budget; other conns unaffected",
  () => {
    const rm = new RoomManager({});
    try {
      seedInvites(rm, 100);
      const conn = fakeConn();
      presence(rm, conn, "p_me_456", "u_me2");
      const ctx = ctxFor(conn);
      /* Rotating the three respond types cannot triple the budget. */
      for (let i = 0; i < 40; i++) {
        rm.dispatch({ type: "room_invite_accept",
          inviteId: "inv_bogus" }, ctx);
        rm.dispatch({ type: "room_invite_decline",
          inviteId: "inv_bogus" }, ctx);
        rm.dispatch({ type: "invite_decline",
          toPlayerId: "p_nobody" }, ctx);
      }
      assert.strictEqual(count(conn, (m) => m.code === "invite_not_found"),
        30, "three respond types share one 30/min budget");
      assert.strictEqual(
        count(conn, (m) => m.code === "invite_rate_limited"), 90);
      /* Per-conn: a fresh conn still gets served. */
      const conn2 = fakeConn();
      presence(rm, conn2, "p_me_457", "u_me3");
      rm.dispatch({ type: "invite_decline", toPlayerId: "p_nobody" },
        ctxFor(conn2));
      assert.strictEqual(
        count(conn2, (m) => m.code === "invite_not_found"), 1);
    } finally { rm.dispose(); }
  });

test("82C small legit invite traffic unchanged", () => {
  const rm = new RoomManager({});
  try {
    seedInvites(rm, 10);
    const conn = fakeConn();
    presence(rm, conn, "p_me_789", "u_to7");
    const ctx = ctxFor(conn);
    /* Real pending decline by inviteId still works + notifies. */
    rm.dispatch({ type: "room_invite_decline", inviteId: "inv_7" }, ctx);
    assert.strictEqual(conn.sent[0].type, "invite_declined");
    assert.strictEqual(conn.sent[0].inviteId, "inv_7");
    assert.strictEqual(rm.roomInvites.get("inv_7").status, "declined");
    /* Real pending accept still works. */
    const conn2 = fakeConn();
    presence(rm, conn2, "p_me_790", "u_to8");
    rm.dispatch({ type: "room_invite_accept", inviteId: "inv_8" },
      ctxFor(conn2));
    assert.strictEqual(conn2.sent[0].type, "invite_accepted");
    assert.strictEqual(rm.roomInvites.get("inv_8").status, "accepted");
    /* Legacy decline with a real pending invite still works. */
    const conn3 = fakeConn();
    presence(rm, conn3, "p_me_791", "u_to9");
    rm.dispatch({ type: "invite_decline", toPlayerId: "u_from9" },
      ctxFor(conn3));
    assert.strictEqual(
      count(conn3, (m) => m.code === "invite_not_found"), 0);
    assert.strictEqual(rm.roomInvites.get("inv_9").status, "declined");
    /* No-presence legacy decline keeps its error. */
    const conn4 = fakeConn();
    rm.dispatch({ type: "invite_decline", toPlayerId: "u_from1" },
      ctxFor(conn4));
    assert.strictEqual(conn4.sent[0].code, "no_presence");
  } finally { rm.dispose(); }
});

test("82C expired window frees the budget", () => {
  const rm = new RoomManager({});
  try {
    const conn = fakeConn();
    presence(rm, conn, "p_me_999", "u_me9");
    const ctx = ctxFor(conn);
    for (let i = 0; i < 31; i++) {
      rm.dispatch({ type: "room_invite_decline",
        inviteId: "inv_bogus" }, ctx);
    }
    assert.strictEqual(count(conn, (m) => m.code === "invite_not_found"),
      30);
    assert.strictEqual(
      count(conn, (m) => m.code === "invite_rate_limited"), 1);
    conn._inviteRespondHits =
      conn._inviteRespondHits.map((t) => t - 60001);
    conn.sent.length = 0;
    rm.dispatch({ type: "room_invite_decline",
      inviteId: "inv_bogus" }, ctx);
    assert.strictEqual(count(conn, (m) => m.code === "invite_not_found"),
      1, "expired hits no longer count");
    assert.strictEqual(conn._inviteRespondHits.length, 1);
  } finally { rm.dispose(); }
});
