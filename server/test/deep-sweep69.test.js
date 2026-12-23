"use strict";
/* ninefix69-C: DB degraded-production self-rescue + deep sweep.
   Rescue contract (see db.js header):
   - DATABASE_URL set -> ignored loudly, DATA_DIR store opens, auth
     works. Safe because the Postgres adapter was never implemented:
     no data has ever lived there, so nothing can split.
   - DATA_DIR uncreatable/unwritable or corrupt store file -> boot
     degraded rooms-only (health degraded + db error code, config
     flags honest-false), NEVER an ephemeral fallback store and
     NEVER auto-discarding the corrupt file. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { createServer } = require("../src/index");
const { getDb, resetDb, dbHealth } = require("../src/db");

const SECRET_URL = "postgres://user:SECRET69PW@db.example.invalid:5432/app";

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "hk69-"));
}
/* Boot createServer with env overrides; capture console.error. */
async function boot(env) {
  const saved = {};
  for (const k of ["DATABASE_URL", "DATA_DIR", "HK_DB_BACKEND"]) {
    saved[k] = process.env[k];
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
  resetDb();
  const logs = [];
  const origError = console.error;
  console.error = (...a) => logs.push(a.join(" "));
  let app;
  try {
    app = createServer({ config: { staticDir: null, port: 0,
      host: "127.0.0.1" } });
  } finally {
    console.error = origError;
  }
  const addr = await app.listen(0, "127.0.0.1");
  const base = "http://127.0.0.1:" + addr.port;
  const get = async (p) => {
    const r = await fetch(base + p);
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const close = async () => {
    await app.close();
    resetDb();
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  };
  return { app, base, get, close, logs };
}

test("69C rescue: DATABASE_URL set -> ignored, auth+persisted back, value never logged", async () => {
  const dir = tmpDir();
  try {
    const s = await boot({ DATABASE_URL: SECRET_URL, DATA_DIR: dir });
    try {
      const health = await s.get("/health");
      assert.strictEqual(health.status, 200);
      assert.strictEqual(health.body.degraded, false);
      assert.deepStrictEqual(health.body.db,
        { ok: true, backend: "sqlite", ignoredDatabaseUrl: true });
      const cfg = await s.get("/api/config");
      assert.strictEqual(cfg.body.auth, true);
      assert.strictEqual(cfg.body.oauth, true);
      assert.strictEqual(cfg.body.social, true);
      assert.strictEqual(cfg.body.matchmaking.persisted, true);
      assert.strictEqual(cfg.body.db.ignoredDatabaseUrl, true);
      assert.strictEqual(cfg.body.boards.length, 40);
      const ranking = await s.get("/api/ranking");
      assert.strictEqual(ranking.status, 200);
      /* Register through the real auth router, then prove the row is
         in the DATA_DIR sqlite file (the pre-existing store). */
      const reg = await fetch(s.base + "/api/auth/register", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "rescue69@example.com",
          password: "password-69-long", name: "Rescue69" }),
      });
      assert.strictEqual(reg.status, 201, await reg.text());
      assert.ok(fs.existsSync(path.join(dir, "hk-werewolf.sqlite")));
      assert.ok(s.logs.some((l) => /DATABASE_URL is set/.test(l)),
        "loud warning logged");
      assert.ok(!s.logs.join("\n").includes("SECRET69PW"),
        "DATABASE_URL value never logged");
      assert.ok(!JSON.stringify(cfg.body).includes("SECRET69PW"));
      assert.ok(!JSON.stringify(health.body).includes("SECRET69PW"));
    } finally { await s.close(); }
    /* Restart on the same DATA_DIR with DATABASE_URL still set: the
       account survives — same store, no split. */
    const s2 = await boot({ DATABASE_URL: SECRET_URL, DATA_DIR: dir });
    try {
      const login = await fetch(s2.base + "/api/auth/login", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "rescue69@example.com",
          password: "password-69-long" }),
      });
      assert.strictEqual(login.status, 200, await login.text());
    } finally { await s2.close(); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("69C rescue: DATA_DIR uncreatable -> degraded boot, no ephemeral fallback", async () => {
  const dir = tmpDir();
  const blocker = path.join(dir, "blocker-file");
  fs.writeFileSync(blocker, "not a directory");
  try {
    /* DATA_DIR under a regular file: mkdir fails (disk-not-mounted /
       unwritable class) even when tests run as root. */
    const s = await boot({ DATABASE_URL: SECRET_URL,
      DATA_DIR: path.join(blocker, "data") });
    try {
      const health = await s.get("/health");
      assert.strictEqual(health.status, 200, "deploy health check passes");
      assert.strictEqual(health.body.ok, true);
      assert.strictEqual(health.body.degraded, true);
      assert.strictEqual(health.body.db.ok, false);
      assert.ok(typeof health.body.db.error === "string" &&
        health.body.db.error.length > 0);
      assert.ok(!JSON.stringify(health.body).includes(blocker),
        "no filesystem path leaked in health");
      const cfg = await s.get("/api/config");
      assert.strictEqual(cfg.body.auth, false);
      assert.strictEqual(cfg.body.oauth, false);
      assert.strictEqual(cfg.body.iap, false);
      assert.strictEqual(cfg.body.social, false);
      assert.strictEqual(cfg.body.matchmaking.persisted, false);
      assert.strictEqual(cfg.body.db.ok, false);
      assert.strictEqual((await s.get("/api/ranking")).status, 503);
      assert.strictEqual((await s.get("/api/guilds")).status, 503);
      assert.ok(s.logs.some((l) => /DATABASE UNAVAILABLE/.test(l)),
        "loud degraded log");
      assert.ok(!s.logs.join("\n").includes("SECRET69PW"));
      /* No fallback store was created anywhere in the temp tree. */
      assert.deepStrictEqual(fs.readdirSync(dir), ["blocker-file"]);
    } finally { await s.close(); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("69C rescue: corrupt sqlite -> degraded boot, file preserved byte-for-byte", async () => {
  const dir = tmpDir();
  const file = path.join(dir, "hk-werewolf.sqlite");
  const garbage = Buffer.from("NOT-A-SQLITE-DATABASE-69".repeat(64));
  fs.writeFileSync(file, garbage);
  try {
    const s = await boot({ DATA_DIR: dir });
    try {
      const health = await s.get("/health");
      assert.strictEqual(health.status, 200);
      assert.strictEqual(health.body.degraded, true);
      assert.strictEqual(health.body.db.ok, false);
      const cfg = await s.get("/api/config");
      assert.strictEqual(cfg.body.auth, false);
      assert.strictEqual(cfg.body.matchmaking.persisted, false);
      assert.strictEqual((await s.get("/api/ranking")).status, 503);
    } finally { await s.close(); }
    /* The only copy of the accounts is untouched: not renamed aside,
       not truncated, no fresh empty store beside it. */
    assert.ok(fs.readFileSync(file).equals(garbage));
    assert.deepStrictEqual(fs.readdirSync(dir).sort(),
      ["hk-werewolf.sqlite"]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("69C rescue: corrupt db.json -> degraded boot, file preserved", async () => {
  const dir = tmpDir();
  const file = path.join(dir, "db.json");
  fs.writeFileSync(file, "{corrupt-json-69");
  try {
    const s = await boot({ DATA_DIR: dir, HK_DB_BACKEND: "json" });
    try {
      const health = await s.get("/health");
      assert.strictEqual(health.body.degraded, true);
      assert.strictEqual(health.body.db.error, "DB_CORRUPT");
      assert.strictEqual((await s.get("/api/config")).body.auth, false);
    } finally { await s.close(); }
    assert.strictEqual(fs.readFileSync(file, "utf8"), "{corrupt-json-69");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("69C rescue: normal boot unchanged; blank DATABASE_URL is not 'set'", async () => {
  const dir = tmpDir();
  try {
    const s = await boot({ DATABASE_URL: "   ", DATA_DIR: dir });
    try {
      const health = await s.get("/health");
      assert.strictEqual(health.body.degraded, false);
      assert.deepStrictEqual(health.body.db,
        { ok: true, backend: "sqlite", ignoredDatabaseUrl: false });
      assert.strictEqual((await s.get("/api/config")).body.auth, true);
      assert.ok(!s.logs.some((l) => /DATABASE_URL is set/.test(l)));
    } finally { await s.close(); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("69C rescue: getDb/dbHealth unit contract", () => {
  const dir = tmpDir();
  const savedUrl = process.env.DATABASE_URL;
  try {
    resetDb();
    const db = getDb({ dataDir: dir, databaseUrl: SECRET_URL });
    assert.strictEqual(db.backend, "sqlite");
    assert.strictEqual(db.ignoredDatabaseUrl, true);
    const h = dbHealth();
    assert.strictEqual(h.ok, true);
    assert.strictEqual(h.ignoredDatabaseUrl, true);
    resetDb();
    assert.throws(
      () => getDb({ dataDir: path.join(dir, "x", "y") + "\0bad" }),
      (e) => !!e.code);
  } finally {
    resetDb();
    if (savedUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = savedUrl;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* Real process boot (the Render start path): DATABASE_URL set must
   not exit the process; DATA_DIR broken must not either. */
function bootProcess(env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath,
      [path.join(__dirname, "..", "src", "index.js")],
      { env: Object.assign({}, process.env, env,
          { PORT: "0", HOST: "127.0.0.1", STATIC_DIR: "off" }),
        stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("boot timeout; output: " + out));
    }, 15000);
    child.stdout.on("data", (d) => {
      out += d;
      const m = /listening on 127\.0\.0\.1:(\d+)/.exec(out);
      if (m) {
        clearTimeout(timer);
        resolve({ child, port: Number(m[1]), out: () => out });
      }
    });
    child.stderr.on("data", (d) => { out += d; });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error("process exited " + code + "; output: " + out));
    });
  });
}

test("69C rescue: real process boots with DATABASE_URL set and with broken DATA_DIR", async () => {
  const dir = tmpDir();
  const blocker = path.join(dir, "blocker");
  fs.writeFileSync(blocker, "x");
  try {
    let p = await bootProcess({ DATABASE_URL: SECRET_URL, DATA_DIR: dir });
    try {
      const h = await (await fetch(
        "http://127.0.0.1:" + p.port + "/health")).json();
      assert.strictEqual(h.degraded, false);
      assert.strictEqual(h.db.ignoredDatabaseUrl, true);
      assert.ok(!p.out().includes("SECRET69PW"));
    } finally { p.child.kill("SIGKILL"); }
    p = await bootProcess({ DATABASE_URL: SECRET_URL,
      DATA_DIR: path.join(blocker, "data") });
    try {
      const h = await (await fetch(
        "http://127.0.0.1:" + p.port + "/health")).json();
      assert.strictEqual(h.ok, true);
      assert.strictEqual(h.degraded, true);
      assert.strictEqual(h.db.ok, false);
      assert.ok(!p.out().includes("SECRET69PW"));
    } finally { p.child.kill("SIGKILL"); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("69C sweep: save merge union cannot grow past the cap", async () => {
  const { mergeSaveData, saveWithinCap, MAX_SAVE_BYTES } =
    require("../src/save");
  const big = "x".repeat(300 * 1024);
  const merged = mergeSaveData({ "hk-a": big }, { "hk-b": big });
  assert.ok(Buffer.byteLength(JSON.stringify(merged)) > MAX_SAVE_BYTES);
  assert.strictEqual(saveWithinCap(merged), false);
  assert.strictEqual(saveWithinCap({ "hk-a": big }), true);
  /* Key-count growth is capped too (200 client keys + server-owned). */
  const many = {};
  for (let i = 0; i < 250; i++) many["hk-k" + i] = "1";
  assert.strictEqual(saveWithinCap(many), false);
  /* End-to-end: second merge that would exceed the cap gets 413 and
     the stored save is unchanged. */
  const dir = tmpDir();
  try {
    const s = await boot({ DATA_DIR: dir });
    try {
      const reg = await (await fetch(s.base + "/api/auth/register", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "merge69@example.com",
          password: "password-69-long", name: "Merge69" }),
      })).json();
      const auth = { "content-type": "application/json",
        authorization: "Bearer " + reg.token };
      const m1 = await fetch(s.base + "/api/save/merge", {
        method: "POST", headers: auth,
        body: JSON.stringify({ data: { "hk-a": big } }) });
      assert.strictEqual(m1.status, 200, await m1.text());
      const m2 = await fetch(s.base + "/api/save/merge", {
        method: "POST", headers: auth,
        body: JSON.stringify({ data: { "hk-b": big } }) });
      assert.strictEqual(m2.status, 413);
      const got = await (await fetch(s.base + "/api/save",
        { headers: auth })).json();
      assert.ok(got.data["hk-a"]);
      assert.strictEqual(got.data["hk-b"], undefined);
    } finally { await s.close(); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("69C sweep: report fields strip bidi/control spoofing", () => {
  const { validateReport } = require("../src/index");
  const r = validateReport({
    targetName: "Real\u202eName\u200b", reporterName: "A\u0007B",
    detail: "line1\nline2\u2066x", reason: "辱罵騷擾" });
  assert.ok(r.report, JSON.stringify(r));
  assert.ok(!/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/
    .test(r.report.targetName + r.report.reporterName + r.report.detail));
});

test("69C sweep: malformed Cloudflare TURN mint falls back, never cached", async () => {
  const cf = require("../src/cloudflare-turn");
  const savedId = process.env.CF_TURN_KEY_ID;
  const savedTok = process.env.CF_TURN_API_TOKEN;
  process.env.CF_TURN_KEY_ID = "key69";
  process.env.CF_TURN_API_TOKEN = "tok69";
  cf._resetCache();
  try {
    const legacy = () => ({ iceServers: [{ urls: "stun:legacy" }],
      turn: true });
    const badFetch = async () => ({ ok: true, json: async () => ({
      iceServers: [{ urls: 12345, credential: "x".repeat(5000) }] }) });
    const r1 = await cf.getIceServers(legacy, badFetch);
    assert.strictEqual(r1.provider, "metered");
    assert.deepStrictEqual(r1.iceServers, [{ urls: "stun:legacy" }]);
    /* Backoff was armed by the failure; reset and prove a well-formed
       mint still works and is cleaned to known fields. */
    cf._resetCache();
    const goodFetch = async () => ({ ok: true, json: async () => ({
      iceServers: [{ urls: ["turn:cf.example:3478"], username: "u",
        credential: "c", extra: "dropped" }] }) });
    const r2 = await cf.getIceServers(legacy, goodFetch);
    assert.strictEqual(r2.provider, "cloudflare");
    assert.deepStrictEqual(r2.iceServers,
      [{ urls: ["turn:cf.example:3478"], username: "u", credential: "c" }]);
  } finally {
    cf._resetCache();
    if (savedId === undefined) delete process.env.CF_TURN_KEY_ID;
    else process.env.CF_TURN_KEY_ID = savedId;
    if (savedTok === undefined) delete process.env.CF_TURN_API_TOKEN;
    else process.env.CF_TURN_API_TOKEN = savedTok;
  }
});
