"use strict";
/* HK Werewolf server storage (Group B: accounts + cloud save).
 *
 * Zero dependencies, Node built-ins only.
 *
 * Backends, in order:
 *   1. DATABASE_URL set  -> Postgres adapter STUB (see below).
 *   2. node:sqlite available (Node >= 22.5) -> SQLite file
 *      $DATA_DIR/hk-werewolf.sqlite  (default DATA_DIR: ./data relative to cwd,
 *      or the dataDir option). This is the normal production path on a host
 *      with a persistent disk.
 *   3. Otherwise -> JSON file $DATA_DIR/db.json (atomic tmp+rename writes).
 *      Also forced with HK_DB_BACKEND=json or getDb({ backend: "json" }).
 *      getDb({ backend: "memory" }) / dataDir ":memory:" keeps everything in
 *      RAM (tests).
 *
 * Postgres stub: if DATABASE_URL is set we deliberately do NOT silently fall
 * back to SQLite/JSON (that would split account data across stores). We try
 * require("pg"); if the driver is absent, getDb() throws a clear config
 * error at startup. If "pg" IS installed the adapter is still not implemented
 * in this phase, so getDb() throws a clear not-implemented error instead of
 * pretending. To go live on Postgres later: implement the same helper
 * surface against pg (helpers are synchronous today because SQLite/JSON are;
 * an async Postgres adapter means making callers await — auth.js already
 * awaits every db call, so only the helpers here need to become async).
 * For a health endpoint that must report rather than crash, call the
 * exported dbHealth() — it never throws and returns
 * { ok:false, backend:"postgres", error:"..." } in the stub state.
 * Never log DATABASE_URL itself (it contains credentials).
 *
 * Collections:
 *   users(id, email, passHash, provider, providerId, name, createdAt)
 *     provider: "email" | "guest" | future "apple" | "google".
 *     email is null for guests; unique (case-insensitive) when present.
 *   saves(userId, data, version, updatedAt)   data = { "hk-*": value, ... }
 *   purchases(id, userId, txnId, productId, amount, currency, status,
 *             raw, createdAt)  -- reserved for Group C (IAP). txnId unique;
 *             recordPurchase is idempotent by txnId.
 *   reports(id, ts, target_id, target_name, reason, detail, room_code,
 *           reporter_id, reporter_name, status)  -- player reports
 *           (POST /api/reports); status starts 'received'. Helpers expose
 *           camelCase fields (targetId, roomCode, ...).
 * Ranking (GET /api/ranking) is derived, not a table: listRanking()
 * reads each registered (non-guest) user's cloud save
 * hk-game-result-history (settlement-written, client-reported, capped
 * at 20 games — same cap/formula as homepage hk-state.js stats()).
 * There is no server-verified wins/games column and no friends/guilds
 * relation table yet; do not fabricate either. Ranking rows expose
 * display name + games/wins/winRate/score only (never email/id).
 * Timestamps are ISO strings. All helpers are synchronous (await-safe).
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

let singleton = null;

function nowIso() { return new Date().toISOString(); }
function newId(prefix) { return prefix + crypto.randomBytes(12).toString("hex"); }
function normEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : null;
}
function dbError(code, message, extra) {
  const e = new Error(message); e.code = code;
  if (extra) Object.assign(e, extra);
  return e;
}


/* ---- ranking derivation (shared by both backends) ---- */
function parseHistory(raw) {
  let v = raw;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (_) { return []; } }
  if (!Array.isArray(v)) return [];
  /* Same validity rule + 20-game cap as the client history writer. */
  return v.filter((r) => r && Array.isArray(r.players) && r.players.length)
    .slice(0, 20);
}
function rankingRow(name, saveData) {
  const hist = parseHistory(saveData && saveData["hk-game-result-history"]);
  if (!hist.length) return null;
  let wins = 0, score = 0;
  /* Chronological ladder, identical to hk-state.js: win +25, loss -10,
     MVP +10, floored at 0 after every game. */
  hist.slice().reverse().forEach((r) => {
    if (r.myWin) wins++;
    score = Math.max(0, score + (r.myWin ? 25 : -10) +
      (r.mvpSeat !== undefined && r.mvpSeat === r.mySeat ? 10 : 0));
  });
  const display = typeof name === "string" && name.trim()
    ? name.trim().slice(0, 24) : "玩家";
  return { name: display, games: hist.length, wins,
    winRate: Math.round(wins / hist.length * 100), score };
}
function sortRanking(rows, limit) {
  const n = Math.max(1, Math.min(100, Number(limit) || 50));
  return rows.filter(Boolean)
    .sort((a, b) => b.score - a.score || b.wins - a.wins ||
      b.games - a.games || a.name.localeCompare(b.name))
    .slice(0, n);
}

/* ---------------- Postgres stub ---------------- */
function postgresStubError() {
  let pg = null;
  try { pg = require("pg"); } catch (_) { /* driver absent */ }
  if (!pg) {
    return dbError("DB_CONFIG",
      "DATABASE_URL is set but the 'pg' driver is not installed. " +
      "This server is zero-dependency: either unset DATABASE_URL to use " +
      "SQLite/JSON on DATA_DIR, or install pg and implement the Postgres " +
      "adapter in server/src/db.js (see header comment).");
  }
  return dbError("DB_CONFIG",
    "DATABASE_URL is set and 'pg' is installed, but the Postgres adapter " +
    "in server/src/db.js is still a stub in this phase. Unset DATABASE_URL " +
    "to use SQLite/JSON on DATA_DIR, or implement the adapter (see header).");
}

/* ---------------- SQLite backend ---------------- */
function openSqlite(file) {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(file);
  if (file !== ":memory:") {
    try { db.exec("PRAGMA journal_mode=WAL;"); } catch (_) {}
  }
  db.exec(
    "CREATE TABLE IF NOT EXISTS users(" +
    " id TEXT PRIMARY KEY, email TEXT, passHash TEXT, provider TEXT NOT NULL," +
    " providerId TEXT, name TEXT, createdAt TEXT NOT NULL);" +
    "CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(lower(email)) WHERE email IS NOT NULL;" +
    "CREATE INDEX IF NOT EXISTS users_provider ON users(provider, providerId);" +
    "CREATE TABLE IF NOT EXISTS saves(" +
    " userId TEXT PRIMARY KEY, data TEXT NOT NULL, version INTEGER NOT NULL," +
    " updatedAt TEXT NOT NULL);" +
    "CREATE TABLE IF NOT EXISTS purchases(" +
    " id TEXT PRIMARY KEY, userId TEXT, txnId TEXT NOT NULL UNIQUE," +
    " productId TEXT, amount REAL, currency TEXT, status TEXT," +
    " raw TEXT, createdAt TEXT NOT NULL);" +
    "CREATE INDEX IF NOT EXISTS purchases_user ON purchases(userId);" +
    "CREATE TABLE IF NOT EXISTS reports(" +
    " id TEXT PRIMARY KEY, ts TEXT NOT NULL, target_id TEXT, target_name TEXT," +
    " reason TEXT NOT NULL, detail TEXT, room_code TEXT, reporter_id TEXT," +
    " reporter_name TEXT, status TEXT NOT NULL DEFAULT 'received');" +
    "CREATE INDEX IF NOT EXISTS reports_ts ON reports(ts DESC);"
  );
  return db;
}

function sqliteStore(db, file) {
  const row = (r) => (r ? Object.assign({}, r) : null);
  return {
    backend: file === ":memory:" ? "sqlite-memory" : "sqlite",
    path: file,
    getUserByEmail(email) {
      const e = normEmail(email); if (!e) return null;
      return row(db.prepare("SELECT * FROM users WHERE lower(email)=?").get(e));
    },
    getUserById(id) {
      return row(db.prepare("SELECT * FROM users WHERE id=?").get(String(id)));
    },
    getUserByProvider(provider, providerId) {
      return row(db.prepare(
        "SELECT * FROM users WHERE provider=? AND providerId=?")
        .get(String(provider), String(providerId)));
    },
    createUser(u) {
      const user = {
        id: u.id || newId("u_"),
        email: normEmail(u.email),
        passHash: u.passHash || null,
        provider: u.provider || "email",
        providerId: u.providerId || null,
        name: u.name || null,
        createdAt: u.createdAt || nowIso(),
      };
      try {
        db.prepare("INSERT INTO users(id,email,passHash,provider,providerId,name,createdAt)" +
          " VALUES(?,?,?,?,?,?,?)")
          .run(user.id, user.email, user.passHash, user.provider,
               user.providerId, user.name, user.createdAt);
      } catch (err) {
        if (/UNIQUE/i.test(err.message)) {
          throw dbError("EMAIL_TAKEN", "email already registered");
        }
        throw err;
      }
      return Object.assign({}, user);
    },
    updateUser(id, patch) {
      const cur = this.getUserById(id);
      if (!cur) throw dbError("USER_NOT_FOUND", "user not found");
      const next = Object.assign({}, cur, patch, { id: cur.id, createdAt: cur.createdAt });
      next.email = normEmail(next.email);
      try {
        db.prepare("UPDATE users SET email=?,passHash=?,provider=?,providerId=?,name=? WHERE id=?")
          .run(next.email, next.passHash, next.provider, next.providerId, next.name, cur.id);
      } catch (err) {
        if (/UNIQUE/i.test(err.message)) {
          throw dbError("EMAIL_TAKEN", "email already registered");
        }
        throw err;
      }
      return next;
    },
    deleteUser(id) {
      const uid = String(id);
      const existed = !!this.getUserById(uid);
      db.prepare("DELETE FROM saves WHERE userId=?").run(uid);
      db.prepare("DELETE FROM purchases WHERE userId=?").run(uid);
      db.prepare("DELETE FROM users WHERE id=?").run(uid);
      return existed;
    },
    getSave(userId) {
      const r = db.prepare("SELECT * FROM saves WHERE userId=?").get(String(userId));
      if (!r) return null;
      let data = {};
      try { data = JSON.parse(r.data); } catch (_) { data = {}; }
      return { userId: r.userId, data, version: r.version, updatedAt: r.updatedAt };
    },
    upsertSave(userId, data, baseVersion) {
      const uid = String(userId);
      const cur = this.getSave(uid);
      const curVersion = cur ? cur.version : 0;
      if (baseVersion !== undefined && baseVersion !== null &&
          Number(baseVersion) !== curVersion) {
        throw dbError("VERSION_CONFLICT", "save version conflict", {
          serverVersion: curVersion,
          serverUpdatedAt: cur ? cur.updatedAt : null,
          serverData: cur ? cur.data : null,
        });
      }
      const version = curVersion + 1;
      const updatedAt = nowIso();
      db.prepare("INSERT INTO saves(userId,data,version,updatedAt) VALUES(?,?,?,?)" +
        " ON CONFLICT(userId) DO UPDATE SET data=excluded.data," +
        " version=excluded.version, updatedAt=excluded.updatedAt")
        .run(uid, JSON.stringify(data || {}), version, updatedAt);
      return { userId: uid, data: data || {}, version, updatedAt };
    },
    recordPurchase(p) {
      const existing = this.findPurchaseByTxn(p.txnId);
      if (existing) return Object.assign({}, existing, { duplicate: true });
      const rec = {
        id: p.id || newId("p_"),
        userId: p.userId || null,
        txnId: String(p.txnId),
        productId: p.productId || null,
        amount: p.amount === undefined ? null : p.amount,
        currency: p.currency || null,
        status: p.status || "recorded",
        raw: p.raw === undefined ? null : p.raw,
        createdAt: p.createdAt || nowIso(),
      };
      try {
        db.prepare("INSERT INTO purchases(id,userId,txnId,productId,amount,currency,status,raw,createdAt)" +
          " VALUES(?,?,?,?,?,?,?,?,?)")
          .run(rec.id, rec.userId, rec.txnId, rec.productId, rec.amount,
               rec.currency, rec.status,
               rec.raw === null ? null : JSON.stringify(rec.raw), rec.createdAt);
      } catch (err) {
        if (/UNIQUE/i.test(err.message)) {
          const again = this.findPurchaseByTxn(rec.txnId);
          if (again) return Object.assign({}, again, { duplicate: true });
        }
        throw err;
      }
      return Object.assign({}, rec, { duplicate: false });
    },
    findPurchaseByTxn(txnId) {
      if (txnId === undefined || txnId === null) return null;
      const r = db.prepare("SELECT * FROM purchases WHERE txnId=?").get(String(txnId));
      if (!r) return null;
      const out = Object.assign({}, r);
      if (typeof out.raw === "string") {
        try { out.raw = JSON.parse(out.raw); } catch (_) {}
      }
      return out;
    },
    listPurchases(userId) {
      return db.prepare("SELECT * FROM purchases WHERE userId=? ORDER BY createdAt")
        .all(String(userId)).map((r) => {
          const out = Object.assign({}, r);
          if (typeof out.raw === "string") {
            try { out.raw = JSON.parse(out.raw); } catch (_) {}
          }
          return out;
        });
    },
    createReport(r) {
      const rec = {
        id: r.id || newId("r_"),
        ts: r.ts || nowIso(),
        targetId: r.targetId || null,
        targetName: r.targetName || null,
        reason: String(r.reason),
        detail: r.detail || null,
        roomCode: r.roomCode || null,
        reporterId: r.reporterId || null,
        reporterName: r.reporterName || null,
        status: r.status || "received",
      };
      db.prepare("INSERT INTO reports(id,ts,target_id,target_name,reason,detail," +
        "room_code,reporter_id,reporter_name,status) VALUES(?,?,?,?,?,?,?,?,?,?)")
        .run(rec.id, rec.ts, rec.targetId, rec.targetName, rec.reason,
             rec.detail, rec.roomCode, rec.reporterId, rec.reporterName,
             rec.status);
      return Object.assign({}, rec);
    },
    listReports(limit) {
      const n = Math.max(1, Math.min(200, Number(limit) || 50));
      return db.prepare(
        "SELECT id, ts, target_id AS targetId, target_name AS targetName," +
        " reason, detail, room_code AS roomCode, reporter_id AS reporterId," +
        " reporter_name AS reporterName, status FROM reports" +
        " ORDER BY ts DESC, rowid DESC LIMIT ?").all(n)
        .map((r) => Object.assign({}, r));
    },
    updateReportStatus(id, status) {
      const info = db.prepare("UPDATE reports SET status=? WHERE id=?")
        .run(String(status), String(id));
      if (!info.changes) return null;
      const r = db.prepare(
        "SELECT id, ts, target_id AS targetId, target_name AS targetName," +
        " reason, detail, room_code AS roomCode, reporter_id AS reporterId," +
        " reporter_name AS reporterName, status FROM reports WHERE id=?")
        .get(String(id));
      return r ? Object.assign({}, r) : null;
    },
    listRanking(limit) {
      /* Small-scale scan (no ranking table); registered accounts only —
         guests share default names and are not leaderboard identities. */
      const rows = db.prepare(
        "SELECT u.name AS name, s.data AS data FROM users u" +
        " JOIN saves s ON s.userId = u.id WHERE u.provider <> 'guest'").all();
      return sortRanking(rows.map((r) => {
        let data = {};
        try { data = JSON.parse(r.data); } catch (_) {}
        return rankingRow(r.name, data);
      }), limit);
    },
    health() { return { ok: true, backend: this.backend }; },
    close() { try { db.close(); } catch (_) {} },
  };
}

/* ---------------- JSON / memory backend ---------------- */
function jsonStore(file) {
  let state = { users: [], saves: {}, purchases: [], reports: [] };
  if (file && fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      if (parsed && typeof parsed === "object") {
        state = {
          users: Array.isArray(parsed.users) ? parsed.users : [],
          saves: parsed.saves && typeof parsed.saves === "object" ? parsed.saves : {},
          purchases: Array.isArray(parsed.purchases) ? parsed.purchases : [],
          reports: Array.isArray(parsed.reports) ? parsed.reports : [],
        };
      }
    } catch (err) {
      /* Corrupt file: do not silently wipe accounts. Fail loudly. */
      throw dbError("DB_CORRUPT",
        "JSON database at " + file + " is unreadable: " + err.message);
    }
  }
  function persist() {
    if (!file) return;
    const tmp = file + ".tmp-" + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, file);
  }
  const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  return {
    backend: file ? "json" : "memory",
    path: file || ":memory:",
    getUserByEmail(email) {
      const e = normEmail(email); if (!e) return null;
      const u = state.users.find((x) => x.email === e);
      return u ? clone(u) : null;
    },
    getUserById(id) {
      const u = state.users.find((x) => x.id === String(id));
      return u ? clone(u) : null;
    },
    getUserByProvider(provider, providerId) {
      const u = state.users.find(
        (x) => x.provider === String(provider) && x.providerId === String(providerId));
      return u ? clone(u) : null;
    },
    createUser(u) {
      const email = normEmail(u.email);
      if (email && state.users.some((x) => x.email === email)) {
        throw dbError("EMAIL_TAKEN", "email already registered");
      }
      const user = {
        id: u.id || newId("u_"), email,
        passHash: u.passHash || null,
        provider: u.provider || "email",
        providerId: u.providerId || null,
        name: u.name || null,
        createdAt: u.createdAt || nowIso(),
      };
      state.users.push(user); persist();
      return clone(user);
    },
    updateUser(id, patch) {
      const idx = state.users.findIndex((x) => x.id === String(id));
      if (idx === -1) throw dbError("USER_NOT_FOUND", "user not found");
      const next = Object.assign({}, state.users[idx], patch,
        { id: state.users[idx].id, createdAt: state.users[idx].createdAt });
      next.email = normEmail(next.email);
      if (next.email && state.users.some(
        (x, i) => i !== idx && x.email === next.email)) {
        throw dbError("EMAIL_TAKEN", "email already registered");
      }
      state.users[idx] = next; persist();
      return clone(next);
    },
    deleteUser(id) {
      const uid = String(id);
      const before = state.users.length;
      state.users = state.users.filter((x) => x.id !== uid);
      delete state.saves[uid];
      state.purchases = state.purchases.filter((x) => x.userId !== uid);
      persist();
      return state.users.length !== before;
    },
    getSave(userId) {
      const s = state.saves[String(userId)];
      return s ? clone(s) : null;
    },
    upsertSave(userId, data, baseVersion) {
      const uid = String(userId);
      const cur = state.saves[uid] || null;
      const curVersion = cur ? cur.version : 0;
      if (baseVersion !== undefined && baseVersion !== null &&
          Number(baseVersion) !== curVersion) {
        throw dbError("VERSION_CONFLICT", "save version conflict", {
          serverVersion: curVersion,
          serverUpdatedAt: cur ? cur.updatedAt : null,
          serverData: cur ? clone(cur.data) : null,
        });
      }
      const rec = {
        userId: uid, data: clone(data || {}),
        version: curVersion + 1, updatedAt: nowIso(),
      };
      state.saves[uid] = rec; persist();
      return clone(rec);
    },
    recordPurchase(p) {
      const existing = this.findPurchaseByTxn(p.txnId);
      if (existing) return Object.assign({}, existing, { duplicate: true });
      const rec = {
        id: p.id || newId("p_"),
        userId: p.userId || null,
        txnId: String(p.txnId),
        productId: p.productId || null,
        amount: p.amount === undefined ? null : p.amount,
        currency: p.currency || null,
        status: p.status || "recorded",
        raw: p.raw === undefined ? null : clone(p.raw),
        createdAt: p.createdAt || nowIso(),
      };
      state.purchases.push(rec); persist();
      return Object.assign({}, clone(rec), { duplicate: false });
    },
    findPurchaseByTxn(txnId) {
      if (txnId === undefined || txnId === null) return null;
      const r = state.purchases.find((x) => x.txnId === String(txnId));
      return r ? clone(r) : null;
    },
    listPurchases(userId) {
      return clone(state.purchases.filter((x) => x.userId === String(userId)));
    },
    createReport(r) {
      const rec = {
        id: r.id || newId("r_"),
        ts: r.ts || nowIso(),
        targetId: r.targetId || null,
        targetName: r.targetName || null,
        reason: String(r.reason),
        detail: r.detail || null,
        roomCode: r.roomCode || null,
        reporterId: r.reporterId || null,
        reporterName: r.reporterName || null,
        status: r.status || "received",
      };
      state.reports.push(rec); persist();
      return clone(rec);
    },
    listReports(limit) {
      const n = Math.max(1, Math.min(200, Number(limit) || 50));
      return clone(state.reports.slice(-n).reverse());
    },
    updateReportStatus(id, status) {
      const rec = state.reports.find((x) => x.id === String(id));
      if (!rec) return null;
      rec.status = String(status); persist();
      return clone(rec);
    },
    listRanking(limit) {
      return sortRanking(state.users
        .filter((u) => u.provider !== "guest")
        .map((u) => rankingRow(u.name,
          state.saves[u.id] ? state.saves[u.id].data : null)), limit);
    },
    health() { return { ok: true, backend: this.backend }; },
    close() {},
  };
}

/* ---------------- getDb singleton ---------------- */
/**
 * getDb(options?) -> store (singleton; later calls return the same store
 * regardless of options — call resetDb() first to reconfigure, e.g. tests).
 * options: { dataDir, backend: "sqlite"|"json"|"memory", databaseUrl }
 * Env: DATA_DIR, HK_DB_BACKEND, DATABASE_URL.
 */
function getDb(options) {
  if (singleton) return singleton;
  const opts = options || {};
  const databaseUrl = opts.databaseUrl !== undefined
    ? opts.databaseUrl : process.env.DATABASE_URL;
  if (databaseUrl) throw postgresStubError();

  const backend = opts.backend || process.env.HK_DB_BACKEND || null;
  const dataDir = opts.dataDir || process.env.DATA_DIR ||
    path.join(process.cwd(), "data");

  if (backend === "memory" || dataDir === ":memory:") {
    /* Prefer real SQLite in-memory when available (same code path as prod);
       fall back to the JSON store held in RAM. */
    if (backend !== "json") {
      try { singleton = sqliteStore(openSqlite(":memory:"), ":memory:"); return singleton; }
      catch (_) { /* fall through */ }
    }
    singleton = jsonStore(null);
    return singleton;
  }

  fs.mkdirSync(dataDir, { recursive: true });
  if (backend !== "json") {
    try {
      const file = path.join(dataDir, "hk-werewolf.sqlite");
      singleton = sqliteStore(openSqlite(file), file);
      return singleton;
    } catch (err) {
      if (backend === "sqlite") throw err; /* explicitly requested: be loud */
      /* node:sqlite unavailable (Node < 22.5) or file unusable -> JSON. */
    }
  }
  singleton = jsonStore(path.join(dataDir, "db.json"));
  return singleton;
}

/** Health check that never throws (for Group A's /health). */
function dbHealth(options) {
  try {
    const db = getDb(options);
    return db.health();
  } catch (err) {
    const isPg = !!(options && options.databaseUrl) || !!process.env.DATABASE_URL;
    return {
      ok: false,
      backend: isPg ? "postgres" : "unknown",
      error: err.message,
      code: err.code || "DB_ERROR",
    };
  }
}

/** Close and forget the singleton (tests / reconfiguration). */
function resetDb() {
  if (singleton) { try { singleton.close(); } catch (_) {} }
  singleton = null;
}

module.exports = { getDb, dbHealth, resetDb };
