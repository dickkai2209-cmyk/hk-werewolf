"use strict";
/* Group B accounts + cloud save tests. Run: node --test server/test/auth.test.js
 * Spins a real http server mounting ONLY the auth router (Group A mounts it
 * the same way), against a temp DATA_DIR. */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { getDb, resetDb, dbHealth } = require("../src/db");
const {
  createAuthRouter, hashPassword, verifyPassword, signToken, verifyToken,
} = require("../src/auth");
const { mergeSaveData, isSyncableKey } = require("../src/save");

const SECRET = "test-secret";
let server, base, dataDir, db;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "hk-auth-test-"));
  db = getDb({ dataDir });
  const config = { jwtSecret: SECRET };
  const router = createAuthRouter({
    config, db,
    sendJson(res, status, obj) {
      const body = JSON.stringify(obj);
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(body);
    },
    readBody(req) {
      return new Promise((resolve, reject) => {
        const chunks = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          if (!text.trim()) return resolve({});
          try { resolve(JSON.parse(text)); } catch (e) { reject(e); }
        });
        req.on("error", reject);
      });
    },
  });
  server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (await router(req, res, url)) return;
    res.writeHead(404); res.end("not ours");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});

after(async () => {
  await new Promise((r) => server.close(r));
  resetDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function call(method, p, body, token) {
  const res = await fetch(base + p, {
    method,
    headers: Object.assign(
      { "Content-Type": "application/json" },
      token ? { Authorization: "Bearer " + token } : {}),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

test("password hashing + JWT primitives", () => {
  const h = hashPassword("correct horse");
  assert.ok(h.startsWith("scrypt$"));
  assert.ok(verifyPassword("correct horse", h));
  assert.ok(!verifyPassword("wrong", h));
  assert.ok(!verifyPassword("correct horse", "garbage"));
  const tok = signToken({ sub: "u_1" }, SECRET);
  assert.equal(verifyToken(tok, SECRET).sub, "u_1");
  assert.throws(() => verifyToken(tok, "other-secret"), /invalid/);
  const expired = signToken({ sub: "u_1" }, SECRET, { expiresInSec: -10 });
  assert.throws(() => verifyToken(expired, SECRET),
    (e) => e.code === "TOKEN_EXPIRED");
});

test("register / duplicate / login / wrong password / me", async () => {
  const reg = await call("POST", "/api/auth/register",
    { email: "Player@Example.com", password: "password123", name: "阿明" });
  assert.equal(reg.status, 201);
  assert.ok(reg.json.token);
  assert.equal(reg.json.user.email, "player@example.com");
  assert.equal(reg.json.user.name, "阿明");
  assert.equal(reg.json.user.provider, "email");
  assert.ok(!("passHash" in reg.json.user));

  const dup = await call("POST", "/api/auth/register",
    { email: "player@example.com", password: "password123" });
  assert.equal(dup.status, 409);
  assert.equal(dup.json.error, "email_taken");

  const bad = await call("POST", "/api/auth/register",
    { email: "not-an-email", password: "password123" });
  assert.equal(bad.status, 400);
  const short = await call("POST", "/api/auth/register",
    { email: "a@b.co", password: "short" });
  assert.equal(short.status, 400);

  const wrong = await call("POST", "/api/auth/login",
    { email: "player@example.com", password: "wrong-password" });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.json.error, "invalid_credentials");

  const login = await call("POST", "/api/auth/login",
    { email: "player@example.com", password: "password123" });
  assert.equal(login.status, 200);
  assert.equal(login.json.user.id, reg.json.user.id);

  const me = await call("GET", "/api/auth/me", undefined, login.json.token);
  assert.equal(me.status, 200);
  assert.equal(me.json.user.email, "player@example.com");

  const anon = await call("GET", "/api/auth/me");
  assert.equal(anon.status, 401);
});

test("save put/get, tester keys stripped, version conflict 409, merge", async () => {
  const reg = await call("POST", "/api/auth/register",
    { email: "saver@example.com", password: "password123" });
  const token = reg.json.token;

  const empty = await call("GET", "/api/save", undefined, token);
  assert.deepEqual(
    { data: empty.json.data, version: empty.json.version },
    { data: null, version: 0 });

  const put = await call("PUT", "/api/save", {
    data: {
      "hk-crystals": "120", "hk-profile": "{\"name\":\"阿明\"}",
      "hk-tester": "1", "hk-crystals-tester": "99999",
      "hk-auth-token": "should-not-store", "other": "x",
    },
    baseVersion: 0,
  }, token);
  assert.equal(put.status, 200);
  assert.equal(put.json.version, 1);
  assert.ok(put.json.removedKeys.includes("hk-crystals-tester"));

  const got = await call("GET", "/api/save", undefined, token);
  assert.equal(got.json.version, 1);
  assert.equal(got.json.data["hk-crystals"], "120");
  assert.ok(!("hk-tester" in got.json.data));
  assert.ok(!("hk-auth-token" in got.json.data));
  assert.ok(!("other" in got.json.data));

  /* stale baseVersion -> 409 carrying the server copy */
  const conflict = await call("PUT", "/api/save",
    { data: { "hk-crystals": "999" }, baseVersion: 0 }, token);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.json.error, "version_conflict");
  assert.equal(conflict.json.serverVersion, 1);
  assert.equal(conflict.json.data["hk-crystals"], "120");

  /* correct baseVersion writes; omitted baseVersion is last-write-wins */
  const put2 = await call("PUT", "/api/save",
    { data: { "hk-crystals": "50" }, baseVersion: 1 }, token);
  assert.equal(put2.json.version, 2);

  /* merge: union, balance max, fresh defaults don't clobber */
  const merged = await call("POST", "/api/save/merge", {
    data: { "hk-crystals": "80", "hk-coins": "0", "hk-avatar": "a03" },
  }, token);
  assert.equal(merged.status, 200);
  assert.equal(merged.json.data["hk-crystals"], "80"); /* max(50,80) */
  assert.equal(merged.json.data["hk-avatar"], "a03");
  assert.equal(merged.json.version, 3);

  const anon = await call("GET", "/api/save");
  assert.equal(anon.status, 401);
});

test("merge strategy unit checks", () => {
  assert.ok(isSyncableKey("hk-crystals"));
  assert.ok(!isSyncableKey("hk-tester"));
  assert.ok(!isSyncableKey("hk-coins-tester"));
  assert.ok(!isSyncableKey("hk-auth-token"));
  assert.ok(!isSyncableKey("hk-cloud-meta"));
  const out = mergeSaveData(
    { "hk-crystals": "500", "hk-profile": "{\"name\":\"阿明\"}", "hk-avatar": "a01" },
    { "hk-crystals": "0", "hk-profile": "{}", "hk-avatar": "a05", "hk-coins": "30" });
  assert.equal(out["hk-crystals"], "500"); /* max, fresh zero ignored */
  assert.equal(out["hk-profile"], "{\"name\":\"阿明\"}"); /* {} doesn't clobber */
  assert.equal(out["hk-avatar"], "a05"); /* client wins */
  assert.equal(out["hk-coins"], "30");
});

test("guest -> save -> upgrade keeps id and save -> login", async () => {
  const guest = await call("POST", "/api/auth/guest", { name: "遊客阿傑" });
  assert.equal(guest.status, 201);
  assert.equal(guest.json.user.provider, "guest");
  assert.equal(guest.json.user.email, null);
  const gToken = guest.json.token, gId = guest.json.user.id;

  const put = await call("PUT", "/api/save",
    { data: { "hk-coins": "777" }, baseVersion: 0 }, gToken);
  assert.equal(put.status, 200);

  const up = await call("POST", "/api/auth/upgrade",
    { email: "upgraded@example.com", password: "password123" }, gToken);
  assert.equal(up.status, 200);
  assert.equal(up.json.user.id, gId);
  assert.equal(up.json.user.provider, "email");

  const save = await call("GET", "/api/save", undefined, up.json.token);
  assert.equal(save.json.data["hk-coins"], "777");

  const login = await call("POST", "/api/auth/login",
    { email: "upgraded@example.com", password: "password123" });
  assert.equal(login.status, 200);
  assert.equal(login.json.user.id, gId);

  const again = await call("POST", "/api/auth/upgrade",
    { email: "other@example.com", password: "password123" }, up.json.token);
  assert.equal(again.status, 409);
});

test("logout ack + delete account removes user and save", async () => {
  const reg = await call("POST", "/api/auth/register",
    { email: "gone@example.com", password: "password123" });
  const token = reg.json.token;
  await call("PUT", "/api/save", { data: { "hk-coins": "1" } }, token);

  const out = await call("POST", "/api/auth/logout", {}, token);
  assert.equal(out.status, 200);
  assert.equal(out.json.ok, true);

  const del = await call("DELETE", "/api/auth/account", undefined, token);
  assert.equal(del.status, 200);
  assert.equal(del.json.deleted, true);

  const me = await call("GET", "/api/auth/me", undefined, token);
  assert.equal(me.status, 401); /* token valid but account gone */
  assert.equal(db.getUserByEmail("gone@example.com"), null);
  assert.equal(db.getSave(reg.json.user.id), null);

  const login = await call("POST", "/api/auth/login",
    { email: "gone@example.com", password: "password123" });
  assert.equal(login.status, 401);
});

test("login rate limit after repeated failures", async () => {
  await call("POST", "/api/auth/register",
    { email: "limited@example.com", password: "password123" });
  let last;
  for (let i = 0; i < 11; i++) {
    last = await call("POST", "/api/auth/login",
      { email: "limited@example.com", password: "nope-nope" });
  }
  assert.equal(last.status, 429);
  assert.equal(last.json.error, "rate_limited");
  assert.ok(last.json.retryAfterSec > 0);
});

test("db helpers: purchases idempotent by txnId (Group C), health", () => {
  const p1 = db.recordPurchase({
    userId: "u_x", txnId: "txn-1", productId: "crystals_880",
    amount: 78, currency: "HKD", raw: { receipt: "abc" },
  });
  assert.equal(p1.duplicate, false);
  const p2 = db.recordPurchase({ userId: "u_x", txnId: "txn-1", productId: "crystals_880" });
  assert.equal(p2.duplicate, true);
  assert.equal(p2.id, p1.id);
  assert.equal(db.findPurchaseByTxn("txn-1").raw.receipt, "abc");
  assert.equal(db.findPurchaseByTxn("missing"), null);
  const health = dbHealth();
  assert.equal(health.ok, true);
  assert.ok(["sqlite", "json"].includes(health.backend));
});

test("unknown auth path 404, wrong method 405, other paths untouched", async () => {
  const nf = await call("GET", "/api/auth/nope");
  assert.equal(nf.status, 404);
  const mna = await call("GET", "/api/auth/login");
  assert.equal(mna.status, 405);
  const res = await fetch(base + "/api/rooms");
  assert.equal(res.status, 404);
  assert.equal(await res.text(), "not ours");
});
