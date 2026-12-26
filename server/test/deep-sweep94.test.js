"use strict";
/* ninefix94-C server deep-sweep regression: the authenticated
   friends reads (GET /api/friends, GET /api/friends/room-invites)
   had no bound — the 30/min social write limiter never applied to
   them and 87C only covered the public guild reads. Every friends
   read rebuilds verified presence by scanning all rooms/players,
   the queue and all presence conns, then scans the whole stored
   invite map twice (incoming + outgoing, each with a prune pass),
   so the per-request CPU grows with server load. Probe (real
   server + real db, busy seed 200 rooms x 12 connected players +
   2000 presence + 5000 stored invites): 300 friends reads from
   one registered account = 300 ok, 300 presence scans, 600 invite
   prunes, ~19.6s sequential loopback for 154B replies; 300
   room-invites reads = 300 ok, ~10.1s, zero limited. Frontend
   polls friends every 30s (2/min) plus post-action refreshes, so
   120/min/user shared by both reads — separate from the write
   pool, counted after auth before any scan — is generous. */
const test = require("node:test");
const assert = require("node:assert");
const { createServer } = require("../src/index");
const { signToken } = require("../src/auth");

const SECRET = "sweep94-secret";

async function makeApp() {
  const counts = { listFriendships: 0, presence: 0,
    invitesFor: 0, invitesFrom: 0 };
  const users = {
    u1: { id: "u1", email: "u1@example.com", name: "玩家一",
      provider: "email", createdAt: "2026-01-01" },
    u2: { id: "u2", email: "u2@example.com", name: "玩家二",
      provider: "email", createdAt: "2026-01-01" },
    g1: { id: "g1", email: null, name: "訪客", provider: "guest",
      createdAt: "2026-01-01" },
  };
  const db = {
    backend: "stub",
    listQueueEntries() { return []; },
    listRoomInvites() { return []; },
    pruneQueueEntries() {}, pruneRoomInvites() {},
    getUserById(id) { return users[id] || null; },
    listFriendships() { counts.listFriendships++; return []; },
    getFriendshipBetween() { return null; },
    findRegisteredUsersByName() { return []; },
  };
  const app = createServer({ db, config: { staticDir: null, port: 0,
    host: "127.0.0.1", jwtSecret: SECRET } });
  const rooms = app.rooms;
  const origPresence = rooms.presenceByUserId.bind(rooms);
  rooms.presenceByUserId = (...a) => {
    counts.presence++; return origPresence(...a);
  };
  const origFor = rooms.listRoomInvitesFor.bind(rooms);
  rooms.listRoomInvitesFor = (...a) => {
    counts.invitesFor++; return origFor(...a);
  };
  const origFrom = rooms.roomInvitesFrom.bind(rooms);
  rooms.roomInvitesFrom = (...a) => {
    counts.invitesFrom++; return origFrom(...a);
  };
  const addr = await app.listen(0, "127.0.0.1");
  const base = "http://127.0.0.1:" + addr.port;
  const tokenFor = (id) => signToken(
    { sub: id, provider: users[id].provider }, SECRET);
  const req = async (method, p, token, body) => {
    const r = await fetch(base + p, { method,
      headers: Object.assign({ "content-type": "application/json" },
        token ? { authorization: "Bearer " + token } : {}),
      body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status,
      retryAfter: r.headers.get("retry-after"),
      body: await r.json().catch(() => null) };
  };
  return { app, req, counts, tokenFor };
}

test("94C friends read flood bounded at 120/min/user, scans gated",
  async () => {
    const { app, req, counts, tokenFor } = await makeApp();
    try {
      const token = tokenFor("u1");
      let ok = 0, limited = 0, lastLimited = null, first = null;
      for (let i = 0; i < 300; i++) {
        const r = await req("GET", "/api/friends", token);
        if (i === 0) first = r;
        if (r.status === 200) ok++;
        else if (r.status === 429) { limited++; lastLimited = r; }
        else assert.fail("unexpected status " + r.status);
      }
      assert.strictEqual(ok, 120, "first 120 reads pass");
      assert.strictEqual(limited, 180, "rest rate limited");
      assert.strictEqual(counts.listFriendships, 120,
        "limited reads never reach the DB");
      assert.strictEqual(counts.presence, 120,
        "limited reads never rebuild presence");
      assert.strictEqual(counts.invitesFor, 120);
      assert.strictEqual(counts.invitesFrom, 120);
      assert.strictEqual(lastLimited.body.error, "rate_limited");
      assert.ok(lastLimited.body.retryAfterSec >= 1,
        "retryAfterSec present");
      assert.ok(lastLimited.retryAfter, "Retry-After header present");
      /* response shape unchanged */
      assert.strictEqual(first.body.ok, true);
      assert.strictEqual(first.body.me.id, "u1");
      assert.deepStrictEqual(first.body.friends, []);
      assert.deepStrictEqual(first.body.roomInvites,
        { incoming: [], outgoing: [] });
    } finally { await app.close(); }
  });

test("94C room-invites shares the pool; budget is per user",
  async () => {
    const { app, req, counts, tokenFor } = await makeApp();
    try {
      const t1 = tokenFor("u1"), t2 = tokenFor("u2");
      for (let i = 0; i < 120; i++) {
        const r = await req("GET", "/api/friends", t1);
        assert.strictEqual(r.status, 200, "u1 read " + i);
      }
      const invites = await req("GET", "/api/friends/room-invites", t1);
      assert.strictEqual(invites.status, 429,
        "room-invites shares the exhausted friends-read pool");
      assert.strictEqual(counts.invitesFor, 120,
        "limited room-invites read adds no invite scan");
      const other = await req("GET", "/api/friends", t2);
      assert.strictEqual(other.status, 200,
        "other user unaffected (keyed by user, not IP)");
      const otherInvites = await req(
        "GET", "/api/friends/room-invites", t2);
      assert.strictEqual(otherInvites.status, 200);
      assert.deepStrictEqual(otherInvites.body.incoming, []);
      assert.deepStrictEqual(otherInvites.body.outgoing, []);
    } finally { await app.close(); }
  });

test("94C legit poll cadence passes; read/write pools separate",
  async () => {
    const { app, req, tokenFor } = await makeApp();
    try {
      const token = tokenFor("u1");
      /* 30s polling = 2/min; 10 back-to-back is already 5x that */
      for (let i = 0; i < 10; i++) {
        const r = await req("GET", "/api/friends", token);
        assert.strictEqual(r.status, 200, "poll cadence read " + i);
      }
      /* exhaust the read pool: a friend write must still land
         (404 user_not_found proves it reached the handler) */
      for (let i = 0; i < 110; i++) {
        await req("GET", "/api/friends", token);
      }
      assert.strictEqual(
        (await req("GET", "/api/friends", token)).status, 429);
      const write = await req("POST", "/api/friends/requests", token,
        { target: "no-such-player-94" });
      assert.strictEqual(write.status, 404,
        "read flood does not block the player's own friend write");
      assert.strictEqual(write.body.error, "user_not_found");
    } finally { await app.close(); }

    const app2 = await makeApp();
    try {
      const token = app2.tokenFor("u1");
      /* exhaust the 30/min write pool: reads must still land */
      for (let i = 0; i < 30; i++) {
        const r = await app2.req("POST", "/api/friends/requests",
          token, { target: "no-such-player-94" });
        assert.strictEqual(r.status, 404, "write " + i);
      }
      const blockedWrite = await app2.req(
        "POST", "/api/friends/requests", token,
        { target: "no-such-player-94" });
      assert.strictEqual(blockedWrite.status, 429,
        "write bound unchanged");
      const read = await app2.req("GET", "/api/friends", token);
      assert.strictEqual(read.status, 200,
        "write flood does not block friends reads");
    } finally { await app2.app.close(); }
  });

test("94C unauthenticated/guest reads do not burn the budget",
  async () => {
    const { app, req, counts, tokenFor } = await makeApp();
    try {
      for (let i = 0; i < 100; i++) {
        const noauth = await req("GET", "/api/friends");
        assert.strictEqual(noauth.status, 401);
        const guest = await req("GET", "/api/friends", tokenFor("g1"));
        assert.strictEqual(guest.status, 403);
        assert.strictEqual(guest.body.error, "guest_not_allowed");
      }
      assert.strictEqual(counts.listFriendships, 0,
        "401/403s never reach the DB");
      assert.strictEqual(counts.presence, 0,
        "401/403s never rebuild presence");
      const legit = await req("GET", "/api/friends", tokenFor("u1"));
      assert.strictEqual(legit.status, 200,
        "real user's budget untouched by 401/403 flood");
      assert.strictEqual(counts.listFriendships, 1);
    } finally { await app.close(); }
  });

test("94C budget expires with the window", async (t) => {
  const { app, req, tokenFor } = await makeApp();
  try {
    const token = tokenFor("u1");
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    for (let i = 0; i < 120; i++) {
      const r = await req("GET", "/api/friends", token);
      assert.strictEqual(r.status, 200, "read " + i);
    }
    assert.strictEqual(
      (await req("GET", "/api/friends", token)).status, 429);
    t.mock.timers.tick(61000);
    assert.strictEqual(
      (await req("GET", "/api/friends", token)).status, 200,
      "window expiry frees the budget");
  } finally {
    t.mock.timers.reset();
    await app.close();
  }
});
