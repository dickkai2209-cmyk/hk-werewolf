"use strict";
/* Third batch C: admin report status PATCH + public ranking API.
   Temp DATA_DIR db injected; admin key below is a throwaway test value. */
const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createServer, REPORT_STATUSES } = require("../src/index");
const { getDb, resetDb } = require("../src/db");

const TEST_ADMIN_KEY = "test-admin-key-not-a-real-credential";
let dataDir, db;

test.before(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "hk-admin-ranking-test-"));
  db = getDb({ dataDir });
});
test.after(() => {
  resetDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function startApp(t, config) {
  const app = createServer({
    db,
    config: Object.assign(
      { port: 0, host: "127.0.0.1", staticDir: null, phaseTimeoutMs: 0 },
      config || {}),
  });
  const addr = await app.listen(0, "127.0.0.1");
  t.after(() => app.close());
  return addr.port;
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
      res.on("end", () => resolve({
        status: res.statusCode, headers: res.headers, text,
        json: text ? JSON.parse(text) : null,
      }));
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function history(games) {
  /* Newest first, like the client writer. games: [{win, mvp}] chrono order. */
  return games.map((g, i) => ({
    id: "g" + i, ts: 1700000000000 + i, myWin: !!g.win,
    mySeat: 1, mvpSeat: g.mvp ? 1 : 2,
    players: [{ seat: 1, isMe: true }, { seat: 2 }],
  })).reverse();
}

test("REPORT_STATUSES whitelist", () => {
  assert.deepStrictEqual(REPORT_STATUSES,
    ["received", "reviewing", "resolved", "dismissed"]);
});

test("PATCH admin report: 503 unset, 401 wrong, 400 bad status, 404, ok", async (t) => {
  const rec = db.createReport({
    targetName: "壞人乙", reason: "辱罵騷擾", reporterName: "舉報者乙",
  });

  const off = await startApp(t, { adminKey: "" });
  const disabled = await reqJson(off, "PATCH",
    "/api/admin/reports/" + rec.id, { status: "reviewing" },
    { "x-admin-key": TEST_ADMIN_KEY });
  assert.strictEqual(disabled.status, 503);
  assert.strictEqual(disabled.json.error, "admin_disabled");

  const port = await startApp(t, { adminKey: TEST_ADMIN_KEY });
  const wrong = await reqJson(port, "PATCH",
    "/api/admin/reports/" + rec.id, { status: "reviewing" },
    { "x-admin-key": "wrong-key" });
  assert.strictEqual(wrong.status, 401);
  const missing = await reqJson(port, "PATCH",
    "/api/admin/reports/" + rec.id, { status: "reviewing" });
  assert.strictEqual(missing.status, 401);

  const bad = await reqJson(port, "PATCH",
    "/api/admin/reports/" + rec.id, { status: "deleted" },
    { "x-admin-key": TEST_ADMIN_KEY });
  assert.strictEqual(bad.status, 400);
  assert.strictEqual(bad.json.error, "invalid_status");

  const notFound = await reqJson(port, "PATCH",
    "/api/admin/reports/r_nope", { status: "resolved" },
    { "x-admin-key": TEST_ADMIN_KEY });
  assert.strictEqual(notFound.status, 404);

  const wrongMethod = await reqJson(port, "DELETE",
    "/api/admin/reports/" + rec.id, undefined,
    { "x-admin-key": TEST_ADMIN_KEY });
  assert.strictEqual(wrongMethod.status, 405);

  for (const status of ["reviewing", "resolved", "dismissed", "received"]) {
    const ok = await reqJson(port, "PATCH",
      "/api/admin/reports/" + rec.id, { status },
      { "x-admin-key": TEST_ADMIN_KEY });
    assert.strictEqual(ok.status, 200, status);
    assert.strictEqual(ok.json.report.id, rec.id);
    assert.strictEqual(ok.json.report.status, status);
    assert.match(ok.headers["access-control-allow-methods"], /PATCH/);
  }
  const list = await reqJson(port, "GET", "/api/admin/reports",
    undefined, { "x-admin-key": TEST_ADMIN_KEY });
  assert.strictEqual(
    list.json.reports.find((r) => r.id === rec.id).status, "received");
});

test("GET /api/ranking: real save history only, no sensitive fields", async (t) => {
  const alice = db.createUser({ email: "alice@example.com",
    passHash: "secret-hash", provider: "email", name: "愛麗絲" });
  /* chrono: win+mvp (+35), loss (-10), win (+25) => score 50, 2/3 wins.
     Stored as a JSON string, like a localStorage value in the save. */
  db.upsertSave(alice.id, { "hk-game-result-history": JSON.stringify(
    history([{ win: true, mvp: true }, { win: false }, { win: true }])) });

  const bob = db.createUser({ email: "bob@example.com",
    passHash: "secret-hash", provider: "google", name: "阿博" });
  db.upsertSave(bob.id, { "hk-game-result-history":
    history([{ win: true }]) }); /* score 25 */

  const guest = db.createUser({ email: null, provider: "guest",
    providerId: "g1", name: "阿傑" });
  db.upsertSave(guest.id, { "hk-game-result-history":
    history([{ win: true }, { win: true }, { win: true }]) });

  const fresh = db.createUser({ email: "fresh@example.com",
    provider: "email", name: "新號" });
  db.upsertSave(fresh.id, { "hk-coins": "0" }); /* zero state: unranked */

  const port = await startApp(t, {});
  const res = await reqJson(port, "GET", "/api/ranking");
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.json.ok, true);
  assert.deepStrictEqual(res.json.ranking, [
    { rank: 1, name: "愛麗絲", games: 3, wins: 2, winRate: 67, score: 50,
      source: "cloud-save-history", tier: "青銅", tierMin: 0,
      nextTier: "白銀", nextAt: 100 },
    { rank: 2, name: "阿博", games: 1, wins: 1, winRate: 100, score: 25,
      source: "cloud-save-history", tier: "未定級", tierMin: null,
      nextTier: "青銅", nextAt: 0 },
  ]);
  /* No email / id / provider / hash anywhere in the payload. */
  for (const leak of ["alice@example.com", "bob@example.com", alice.id,
    bob.id, "secret-hash", "provider", "email", "passHash"]) {
    assert.ok(!res.text.includes(leak), "ranking must not leak " + leak);
  }

  const limited = await reqJson(port, "GET", "/api/ranking?limit=1");
  assert.strictEqual(limited.json.ranking.length, 1);
  const wrongMethod = await reqJson(port, "POST", "/api/ranking", {});
  assert.strictEqual(wrongMethod.status, 405);
});

test("admin page: sessionStorage only, no key in localStorage/URL", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "..",
    "homepage-hotspots", "admin-reports.html"), "utf8");
  assert.ok(html.includes("sessionStorage.setItem"));
  assert.ok(!html.includes("localStorage.setItem"));
  assert.ok(!html.includes(TEST_ADMIN_KEY));
  assert.ok(html.includes("admin_disabled"));
  assert.ok(html.includes("/api/admin/reports/"));
  const ranking = fs.readFileSync(path.join(__dirname, "..", "..",
    "homepage-hotspots", "ranking.html"), "utf8");
  assert.ok(ranking.includes("/api/ranking"));
});
