"use strict";
/* ninefix93-C server deep-sweep regression: GET /api/save had no
   read bound. Save writes were capped at 120/min/user in 65C, but
   the read returns the whole save (up to the 512KB cap: DB read +
   JSON parse + mergeSaveData + stringify per call) and a free guest
   account suffices. Probe (real server + real db): 300 reads of a
   ~500KB save from one guest account = 300 ok, 143.1 MiB egress,
   0 limited. The frontend reads once per page boot (cloud-save.js
   syncNow) plus manual pull, so 120/min/user — the write bound —
   is generous. Fix: separate per-user read pool in auth.js,
   counted after auth and before the DB read, so 401s never burn a
   real user's budget and a read flood cannot block sync writes. */
const test = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const { createAuthRouter, signToken } = require("../src/auth");

const SECRET = "sweep93-secret";

async function makeApp() {
  const counts = { getSave: 0, upsertSave: 0 };
  const users = {
    u1: { id: "u1", email: null, name: "玩家一", provider: "guest",
      createdAt: "2026-01-01" },
    u2: { id: "u2", email: null, name: "玩家二", provider: "guest",
      createdAt: "2026-01-01" },
  };
  const db = {
    getUserById(id) { return users[id] || null; },
    getSave(userId) {
      counts.getSave++;
      return { userId, version: 3, updatedAt: "2026-01-01",
        data: { "hk-coins": "5", "hk-probe93": "x".repeat(1000) } };
    },
    upsertSave(userId, data, baseVersion) {
      counts.upsertSave++;
      return { userId, data, version: (baseVersion || 0) + 1,
        updatedAt: "2026-01-02" };
    },
  };
  const router = createAuthRouter({ config: { jwtSecret: SECRET }, db });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (await router(req, res, url)) return;
    res.writeHead(404); res.end("not ours");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + server.address().port;
  const tokenFor = (id) => signToken({ sub: id, provider: "guest" }, SECRET);
  const req = async (method, p, token, body) => {
    const r = await fetch(base + p, { method,
      headers: Object.assign({ "content-type": "application/json" },
        token ? { authorization: "Bearer " + token } : {}),
      body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const close = () => new Promise((r) => server.close(r));
  return { req, counts, tokenFor, close };
}

test("93C save read flood bounded at 120/min/user", async () => {
  const { req, counts, tokenFor, close } = await makeApp();
  try {
    const token = tokenFor("u1");
    let ok = 0, limited = 0, lastLimited = null, first = null;
    for (let i = 0; i < 300; i++) {
      const r = await req("GET", "/api/save", token);
      if (i === 0) first = r;
      if (r.status === 200) ok++;
      else if (r.status === 429) { limited++; lastLimited = r; }
      else assert.fail("unexpected status " + r.status);
    }
    assert.strictEqual(ok, 120, "first 120 reads pass");
    assert.strictEqual(limited, 180, "rest rate limited");
    assert.strictEqual(counts.getSave, 120,
      "limited reads never reach the DB");
    assert.strictEqual(lastLimited.body.error, "rate_limited");
    assert.ok(lastLimited.body.retryAfterSec >= 1,
      "retryAfterSec present");
    /* response shape unchanged */
    assert.strictEqual(first.body.version, 3);
    assert.strictEqual(first.body.data["hk-coins"], "5");
    assert.strictEqual(first.body.data["hk-probe93"].length, 1000);
  } finally { await close(); }
});

test("93C legit reads pass; read/write pools are separate", async () => {
  const { req, tokenFor, close } = await makeApp();
  try {
    const token = tokenFor("u1");
    for (let i = 0; i < 10; i++) {
      const r = await req("GET", "/api/save", token);
      assert.strictEqual(r.status, 200, "boot-sync cadence read " + i);
    }
    /* exhaust the read pool, sync write must still land */
    for (let i = 0; i < 110; i++) await req("GET", "/api/save", token);
    const blocked = await req("GET", "/api/save", token);
    assert.strictEqual(blocked.status, 429);
    const put = await req("PUT", "/api/save", token,
      { data: { "hk-coins": "9" } });
    assert.strictEqual(put.status, 200,
      "read flood does not block the player's own sync write");
  } finally { await close(); }

  const app2 = await makeApp();
  try {
    const token = app2.tokenFor("u1");
    /* exhaust the write pool, read must still land */
    for (let i = 0; i < 120; i++) {
      const r = await app2.req("PUT", "/api/save", token,
        { data: { "hk-coins": "9" } });
      assert.strictEqual(r.status, 200, "write " + i);
    }
    const blockedPut = await app2.req("PUT", "/api/save", token,
      { data: { "hk-coins": "9" } });
    assert.strictEqual(blockedPut.status, 429, "write bound unchanged");
    const get = await app2.req("GET", "/api/save", token);
    assert.strictEqual(get.status, 200,
      "write flood does not block reads");
  } finally { await app2.close(); }
});

test("93C unauthenticated reads do not burn the budget", async () => {
  const { req, counts, tokenFor, close } = await makeApp();
  try {
    const expired = signToken({ sub: "u1", provider: "guest" },
      SECRET, { expiresInSec: -60 });
    for (let i = 0; i < 100; i++) {
      const noauth = await req("GET", "/api/save");
      assert.strictEqual(noauth.status, 401);
      const exp = await req("GET", "/api/save", expired);
      assert.strictEqual(exp.status, 401);
      assert.strictEqual(exp.body.error, "token_expired");
    }
    assert.strictEqual(counts.getSave, 0, "401s never reach the DB");
    const legit = await req("GET", "/api/save", tokenFor("u1"));
    assert.strictEqual(legit.status, 200,
      "real user's budget untouched by 401 flood");
    assert.strictEqual(counts.getSave, 1);
  } finally { await close(); }
});

test("93C budget is per user and expires with the window", async (t) => {
  const { req, tokenFor, close } = await makeApp();
  try {
    const t1 = tokenFor("u1"), t2 = tokenFor("u2");
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    for (let i = 0; i < 120; i++) {
      const r = await req("GET", "/api/save", t1);
      assert.strictEqual(r.status, 200, "u1 read " + i);
    }
    assert.strictEqual((await req("GET", "/api/save", t1)).status, 429);
    assert.strictEqual((await req("GET", "/api/save", t2)).status, 200,
      "other user unaffected (venue NAT safe: keyed by user, not IP)");
    t.mock.timers.tick(61000);
    assert.strictEqual((await req("GET", "/api/save", t1)).status, 200,
      "window expiry frees the budget");
  } finally {
    t.mock.timers.reset();
    await close();
  }
});
