"use strict";
/* Accounts + cloud save HTTP router (Group B).
 *
 * Mounted by Group A's index.js:
 *   const { createAuthRouter } = require("./auth");
 *   const authRouter = createAuthRouter(ctx);   // ctx = { config, sendJson, readBody, db }
 *   if (await authRouter(req, res, url)) return; // true = handled
 *
 * ctx contract (all optional except as noted; sensible fallbacks built in):
 *   config   { jwtSecret | JWT_SECRET, trustProxy } — secret falls back to
 *            process.env.JWT_SECRET, then a per-process random secret
 *            (ninefix67-C; config.jwtSecretIsDevFallback is set true and
 *            a warning is logged — tokens then die on restart, so set
 *            JWT_SECRET in production). Set trustProxy (or TRUST_PROXY=1) behind
 *            Render/a proxy so rate limiting sees the real client IP.
 *   sendJson(res, status, obj)
 *   readBody(req) -> parsed JSON object | string | Buffer (may throw)
 *   db       store from db.js getDb() (defaults to getDb())
 *
 * Endpoints (JSON in/out; errors { error: "<code>", message }):
 *   POST   /api/auth/register {email,password,name?}      -> 201 {token,user}
 *   POST   /api/auth/login    {email,password}            -> 200 {token,user}
 *   POST   /api/auth/guest    {name?}                     -> 201 {token,user}
 *   POST   /api/auth/upgrade  {email,password,name?} auth -> 200 {token,user}
 *          (guest accounts only; same user id, save preserved)
 *   GET    /api/auth/me                             auth  -> 200 {user}
 *   POST   /api/auth/logout                               -> 200 {ok:true}
 *          (stateless: client deletes its token; nothing to revoke server-side)
 *   DELETE /api/auth/account                        auth  -> 200 {ok,deleted,appleRevoke}
 *          (revokes stored Apple refresh token best-effort, then
 *          deletes user + save; purchase rows anonymised)
 *   GET    /api/save                                auth  -> 200 {data,version,updatedAt}
 *          (no save yet: {data:null,version:0,updatedAt:null})
 *   PUT    /api/save {data,baseVersion?}            auth  -> 200 {version,updatedAt}
 *          baseVersion given and stale -> 409 {error:"version_conflict",
 *          serverVersion, serverUpdatedAt, data:<server data>} so the client
 *          can merge; baseVersion omitted = unconditional last-write-wins.
 *   POST   /api/save/merge {data}                   auth  -> 200 {data,version,updatedAt}
 *          merge strategy documented in save.js.
 * user = {id,email,name,provider,createdAt} — passHash is never returned.
 * Auth: Authorization: Bearer <JWT HS256, 30-day expiry>.
 * Login rate limit: 10 failed attempts / 15 min per (IP+email), plus 60
 * failed / 15 min per IP; success clears the (IP+email) counter; 429 with
 * retryAfterSec. In-memory only (single-process assumption, documented).
 */
const crypto = require("crypto");
const net = require("net");
const { getDb } = require("./db");
const { sanitizeSaveData, mergeSaveData, saveWithinCap,
  SERVER_OWNED_KEYS } = require("./save"); /* ninefix67-C/69-C */

const TOKEN_TTL_SEC = 30 * 24 * 3600;
/* ninefix67-C: no known DEV secret any more. The old constant was in
   the source, so any deploy that lost JWT_SECRET (env reset, new
   host, blueprint not applied) silently accepted forged tokens for
   ANY user id. The fallback is now a per-process random secret:
   local dev and tests keep working, every caller in the process
   (auth router, oauth groupBSecret, index resolveUserId,
   authenticate) resolves the same cached value, but nobody outside
   can forge. Cost, deliberately fail-safe: tokens die on restart
   and differ across instances until JWT_SECRET is set — users
   re-login instead of being impersonated. render.yaml already
   generates JWT_SECRET, so production should never hit this. */
let ephemeralSecret = null;
let devSecretWarned = false;

/* ---------------- passwords (scrypt + salt) ---------------- */
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const N = 16384, r = 8, p = 1, keylen = 64;
  const hash = crypto.scryptSync(String(password), salt, keylen, { N, r, p });
  return ["scrypt", N, r, p, salt.toString("base64"), hash.toString("base64")].join("$");
}
function verifyPassword(password, stored) {
  try {
    if (typeof stored !== "string") return false;
    const parts = stored.split("$");
    if (parts.length !== 6 || parts[0] !== "scrypt") return false;
    const N = parseInt(parts[1], 10), r = parseInt(parts[2], 10),
      p = parseInt(parts[3], 10);
    const salt = Buffer.from(parts[4], "base64");
    const expected = Buffer.from(parts[5], "base64");
    if (!N || !r || !p || !salt.length || !expected.length) return false;
    /* ninefix64-D: stored params are not trusted input — a polluted
       passHash with N=2^30 / giant salt+hash must fail fast, not make
       scryptSync allocate gigabytes on every login attempt. Bounds
       cover our own hashes (N=16384,r=8,p=1,salt16,hash64) with room
       to raise cost later. */
    if ((N & (N - 1)) !== 0 || N < 1024 || N > 262144 ||
        r < 1 || r > 32 || p < 1 || p > 16 ||
        salt.length < 8 || salt.length > 64 ||
        expected.length < 16 || expected.length > 128) return false;
    const actual = crypto.scryptSync(String(password), salt, expected.length, { N, r, p });
    return crypto.timingSafeEqual(actual, expected);
  } catch (_) { return false; }
}

/* ---------------- JWT HS256 (crypto only) ---------------- */
function b64url(buf) {
  return Buffer.from(buf).toString("base64")
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(str) {
  let s = String(str).replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Buffer.from(s, "base64");
}
function signToken(payload, secret, options) {
  const opts = options || {};
  const now = Math.floor(Date.now() / 1000);
  const body = Object.assign({}, payload, {
    iat: now,
    exp: now + (opts.expiresInSec || TOKEN_TTL_SEC),
  });
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const data = head + "." + b64url(JSON.stringify(body));
  const sig = crypto.createHmac("sha256", String(secret)).update(data).digest();
  return data + "." + b64url(sig);
}
function verifyToken(token, secret) {
  const fail = (code, msg) => { const e = new Error(msg); e.code = code; throw e; };
  if (typeof token !== "string") fail("TOKEN_INVALID", "invalid token");
  const parts = token.split(".");
  if (parts.length !== 3) fail("TOKEN_INVALID", "invalid token");
  let header, payload;
  try {
    header = JSON.parse(b64urlDecode(parts[0]).toString("utf8"));
    payload = JSON.parse(b64urlDecode(parts[1]).toString("utf8"));
  } catch (_) { fail("TOKEN_INVALID", "invalid token"); }
  /* ninefix64-D: header/payload must be plain objects (a signed
     null/array payload used to slip through and crash callers on
     payload.exp / payload.sub). */
  if (!header || typeof header !== "object" || Array.isArray(header) ||
      header.alg !== "HS256" ||
      !payload || typeof payload !== "object" || Array.isArray(payload)) {
    fail("TOKEN_INVALID", "invalid token");
  }
  const expected = crypto.createHmac("sha256", String(secret))
    .update(parts[0] + "." + parts[1]).digest();
  const actual = b64urlDecode(parts[2]);
  if (actual.length !== expected.length ||
      !crypto.timingSafeEqual(actual, expected)) {
    fail("TOKEN_INVALID", "invalid token");
  }
  if (typeof payload.sub !== "string" && typeof payload.sub !== "number") {
    fail("TOKEN_INVALID", "invalid token"); /* ninefix64-D */
  }
  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= now) {
    fail("TOKEN_EXPIRED", "token expired");
  }
  return payload;
}

/* ---------------- helpers ---------------- */
function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id, email: u.email || null, name: u.name || null,
    provider: u.provider, createdAt: u.createdAt,
  };
}
function validEmail(email) {
  return typeof email === "string" && email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}
function validPassword(pw) {
  return typeof pw === "string" && pw.length >= 8 && pw.length <= 128;
}
function cleanName(name, fallback) {
  /* ninefix66-C: strip control + bidi-override chars (display-name
     spoofing in chat/lobby) and cap by code point so an emoji at
     the boundary is not split into a lone surrogate.
     ninefix68-C: the fallback goes through the same cleaning —
     register's fallback is the email local part, which could be
     200 chars of bidi/zero-width spoofing, returned verbatim. */
  const clean = (v) => typeof v === "string"
    ? [...v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, " ")
        .replace(/\s+/g, " ").trim()].slice(0, 24).join("")
    : "";
  return clean(name) || clean(fallback) || "玩家";
}
function resolveSecret(config) {
  const cfg = config || {};
  const secret = cfg.jwtSecret || cfg.JWT_SECRET || process.env.JWT_SECRET;
  if (secret) {
    cfg.jwtSecretIsDevFallback = false;
    return String(secret);
  }
  cfg.jwtSecretIsDevFallback = true;
  if (!ephemeralSecret) {
    ephemeralSecret = crypto.randomBytes(32).toString("hex");
  }
  if (!devSecretWarned) {
    devSecretWarned = true;
    console.warn("[auth] JWT_SECRET not set — using a per-process random " +
      "secret. Tokens will not survive a restart or work across " +
      "instances; set JWT_SECRET in production.");
  }
  return ephemeralSecret;
}

/* ---------------- router ---------------- */
function createAuthRouter(ctx) {
  const context = ctx || {};
  const config = context.config || {};
  const secret = resolveSecret(config);
  /* ninefix69-C: an explicit db:null (index.js degraded boot) must
     not retry getDb() — that re-attempted mkdir/open on every boot
     path and masked the real boot error behind a second throw. */
  const db = "db" in context ? context.db : getDb();
  if (!db) {
    const e = new Error("database unavailable (degraded boot)");
    e.code = "DB_UNAVAILABLE";
    throw e;
  }
  const trustProxy = config.trustProxy !== undefined
    ? !!config.trustProxy : process.env.TRUST_PROXY === "1";

  const sendJson = typeof context.sendJson === "function"
    ? context.sendJson
    : function (res, status, obj) {
        const body = JSON.stringify(obj);
        res.writeHead(status, {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Length": Buffer.byteLength(body),
        });
        res.end(body);
      };

  async function readJsonBody(req) {
    if (typeof context.readBody === "function") {
      const raw = await context.readBody(req);
      if (raw === null || raw === undefined || raw === "") return {};
      /* ninefix65-C: JSON null/array/string/number bodies used to
         crash routes on body.email (500). Non-object = empty object,
         routes then answer their normal 400s. */
      if (typeof raw === "object" && !Buffer.isBuffer(raw)) {
        return Array.isArray(raw) ? {} : raw;
      }
      /* ninefix66-C: a context readBody that already parsed the JSON
         hands back primitives too — a JSON string/number/boolean
         body must normalise to {} like the object branch above,
         not be re-parsed (SyntaxError) or returned raw. */
      if (typeof raw !== "string" && !Buffer.isBuffer(raw)) return {};
      const text = Buffer.isBuffer(raw) ? raw.toString("utf8") : raw;
      if (!text.trim()) return {};
      const parsed = JSON.parse(text); /* throws -> 400 */
      return parsed && typeof parsed === "object" &&
        !Array.isArray(parsed) ? parsed : {};
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 1024 * 1024) {
        const e = new Error("request body too large"); e.code = "BODY_TOO_LARGE";
        throw e;
      }
      chunks.push(chunk);
    }
    const text = Buffer.concat(chunks).toString("utf8");
    if (!text.trim()) return {};
    const parsed = JSON.parse(text); /* ninefix65-C */
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed : {};
  }

  function clientIp(req) {
    /* ninefix65-C: last XFF entry only (client-forged entries sit on
       the left; our proxy appends/overwrites on the right), and never
       trust XFF at all when trustProxy is off. */
    if (trustProxy && req.headers && req.headers["x-forwarded-for"]) {
      const parts = String(req.headers["x-forwarded-for"])
        .split(",").map((s) => s.trim()).filter(Boolean);
      const last = parts[parts.length - 1] || "";
      if (net.isIP(last)) return last;
    }
    if (req.socket && req.socket.remoteAddress) return req.socket.remoteAddress;
    return "unknown";
  }

  /* login rate limit: failed attempts, in-memory */
  const failures = new Map(); /* key -> {count, firstAt} */
  const WINDOW_MS = 15 * 60 * 1000;
  function rateCheck(key, limit) {
    const rec = failures.get(key);
    if (!rec) return 0;
    if (Date.now() - rec.firstAt > WINDOW_MS) { failures.delete(key); return 0; }
    if (rec.count >= limit) {
      return Math.ceil((rec.firstAt + WINDOW_MS - Date.now()) / 1000);
    }
    return 0;
  }
  function rateFail(key) {
    const rec = failures.get(key);
    if (!rec || Date.now() - rec.firstAt > WINDOW_MS) {
      failures.set(key, { count: 1, firstAt: Date.now() });
    } else rec.count += 1;
    if (failures.size > 10000) { /* bound memory under attack */
      const cutoff = Date.now() - WINDOW_MS;
      for (const [k, v] of failures) if (v.firstAt < cutoff) failures.delete(k);
    }
  }

  /* ninefix65-C: dummy hash so login for a nonexistent / passwordless
     account costs the same scrypt as a real one (timing enumeration).
     Computed once, lazily. */
  let dummyHash = null;
  /* ninefix65-C: cloud-save write bound per user (PUT/merge of a
     512KB save was unlimited DB-write flood). 120/min is far above
     any client sync cadence. */
  const saveWrites = new Map();
  /* ninefix93-C: cloud-save READ bound per user. Writes were capped
     in 65C but GET /api/save was not: it returns the whole save
     (up to the 512KB cap, DB read + JSON parse + mergeSaveData +
     stringify per call) and a free guest account suffices — probe:
     300 reads of a ~500KB save = 300 ok, 143.1 MiB egress, 0
     limited, from one account. The frontend reads once per page
     boot (cloud-save.js syncNow) plus manual pull, so the same
     120/min as writes is generous. Separate pool: a read flood
     must not block the player's own sync writes, and vice versa. */
  const saveReads = new Map();
  function saveLimited(hits, userId) {
    const now = Date.now(), cutoff = now - 60000;
    const list = (hits.get(userId) || []).filter((t) => t > cutoff);
    if (list.length >= 120) {
      hits.set(userId, list);
      return Math.max(1, Math.ceil((list[0] + 60000 - now) / 1000));
    }
    list.push(now);
    hits.set(userId, list);
    if (hits.size > 10000) {
      for (const [k, v] of hits) {
        const kept = v.filter((t) => t > cutoff);
        if (kept.length) hits.set(k, kept); else hits.delete(k);
      }
    }
    return 0;
  }
  function saveWriteLimited(userId) {
    return saveLimited(saveWrites, userId);
  }
  function saveReadLimited(userId) {
    return saveLimited(saveReads, userId);
  }

  /* ninefix63-D: account-creation flood limit per IP (guest accounts
     are free and register runs scrypt; unlimited creation floods the
     DB/CPU). Generous: 60 creations / 15 min / IP. */
  const creations = new Map(); /* ip -> {count, firstAt} */
  function creationCheck(ip) {
    const rec = creations.get(ip);
    if (!rec || Date.now() - rec.firstAt > WINDOW_MS) {
      creations.set(ip, { count: 1, firstAt: Date.now() });
      if (creations.size > 10000) {
        const cutoff = Date.now() - WINDOW_MS;
        for (const [k, v] of creations) {
          if (v.firstAt < cutoff) creations.delete(k);
        }
      }
      return 0;
    }
    rec.count += 1;
    if (rec.count > 60) {
      return Math.ceil((rec.firstAt + WINDOW_MS - Date.now()) / 1000);
    }
    return 0;
  }

  async function requireUser(req, res) {
    const header = (req.headers && (req.headers.authorization ||
      req.headers.Authorization)) || "";
    const m = /^Bearer\s+(.+)$/i.exec(String(header).trim());
    if (!m) {
      sendJson(res, 401, { error: "unauthorized", message: "login required" });
      return null;
    }
    let payload;
    try { payload = verifyToken(m[1].trim(), secret); }
    catch (err) {
      sendJson(res, 401, {
        error: err.code === "TOKEN_EXPIRED" ? "token_expired" : "unauthorized",
        message: err.message,
      });
      return null;
    }
    const user = await db.getUserById(payload.sub);
    if (!user) {
      sendJson(res, 401, { error: "unauthorized", message: "account not found" });
      return null;
    }
    return user;
  }

  function issueToken(user) {
    return signToken({ sub: user.id, provider: user.provider }, secret);
  }
  function fail(res, status, code, message, extra) {
    sendJson(res, status, Object.assign({ error: code, message }, extra || {}));
  }

  const routes = {
    "POST /api/auth/register": async (req, res) => {
      const body = await readJsonBody(req);
      if (!validEmail(body.email)) return fail(res, 400, "invalid_email", "valid email required");
      if (!validPassword(body.password)) {
        return fail(res, 400, "invalid_password", "password must be 8-128 characters");
      }
      const email = body.email.trim().toLowerCase();
      if (await db.getUserByEmail(email)) {
        return fail(res, 409, "email_taken", "email already registered");
      }
      /* ninefix66-C: creation quota after cheap validation — invalid
         attempts used to burn the shared venue-NAT quota and lock
         legitimate registrations out for 15 minutes. The quota
         still guards the scrypt + DB insert below.
         ninefix68-C: also after the email-taken check, for the same
         reason (60 taken-email attempts locked the NAT out). */
      const retryCreate = creationCheck(clientIp(req)); /* ninefix63-D */
      if (retryCreate) {
        return fail(res, 429, "rate_limited",
          "too many accounts created, try again later",
          { retryAfterSec: retryCreate });
      }
      let user;
      try {
        user = await db.createUser({
          email, passHash: hashPassword(body.password), provider: "email",
          name: cleanName(body.name, email.split("@")[0]),
        });
      } catch (err) {
        if (err.code === "EMAIL_TAKEN") {
          return fail(res, 409, "email_taken", "email already registered");
        }
        throw err;
      }
      sendJson(res, 201, { token: issueToken(user), user: publicUser(user) });
    },

    "POST /api/auth/login": async (req, res) => {
      const body = await readJsonBody(req);
      /* ninefix66-C: cap before it becomes a rate-limit map key —
         a 1 MiB "email" was stored verbatim as a failures key. */
      const email = typeof body.email === "string"
        ? body.email.trim().toLowerCase().slice(0, 254) : "";
      const ip = clientIp(req);
      const keyPair = ip + "|" + email;
      const retry = rateCheck(keyPair, 10) || rateCheck("ip|" + ip, 60);
      if (retry) {
        return fail(res, 429, "rate_limited",
          "too many failed login attempts, try again later",
          { retryAfterSec: retry });
      }
      /* ninefix65-C: reserve the failure slots BEFORE the async
         lookup + scrypt. Counting only after failure let N parallel
         attempts all pass rateCheck before any failure was recorded,
         each burning a synchronous scrypt on the event loop. */
      rateFail(keyPair); rateFail("ip|" + ip);
      const user = email ? await db.getUserByEmail(email) : null;
      const pw = typeof body.password === "string" &&
        body.password.length <= 128 ? body.password : null;
      let ok = false;
      if (pw !== null) {
        if (user && user.passHash) {
          ok = verifyPassword(pw, user.passHash);
        } else {
          if (!dummyHash) dummyHash = hashPassword("dummy-" +
            crypto.randomBytes(8).toString("hex"));
          verifyPassword(pw, dummyHash); /* timing equaliser */
        }
      }
      if (!ok) {
        return fail(res, 401, "invalid_credentials", "email or password incorrect");
      }
      failures.delete(keyPair);
      /* ninefix65-C: success refunds the per-IP slot too, so a venue
         NAT full of legitimate logins does not trip the IP cap. */
      const ipRec = failures.get("ip|" + ip);
      if (ipRec) {
        ipRec.count -= 1;
        if (ipRec.count <= 0) failures.delete("ip|" + ip);
      }
      sendJson(res, 200, { token: issueToken(user), user: publicUser(user) });
    },

    "POST /api/auth/guest": async (req, res) => {
      const body = await readJsonBody(req); /* ninefix66-C: see register */
      const retryCreate = creationCheck(clientIp(req)); /* ninefix63-D */
      if (retryCreate) {
        return fail(res, 429, "rate_limited",
          "too many accounts created, try again later",
          { retryAfterSec: retryCreate });
      }
      const user = await db.createUser({
        email: null, passHash: null, provider: "guest",
        providerId: crypto.randomBytes(12).toString("hex"),
        name: cleanName(body.name, "阿傑"),
      });
      sendJson(res, 201, { token: issueToken(user), user: publicUser(user) });
    },

    "POST /api/auth/upgrade": async (req, res) => {
      const user = await requireUser(req, res);
      if (!user) return;
      if (user.provider !== "guest") {
        return fail(res, 409, "already_registered", "account is not a guest account");
      }
      const body = await readJsonBody(req);
      if (!validEmail(body.email)) return fail(res, 400, "invalid_email", "valid email required");
      if (!validPassword(body.password)) {
        return fail(res, 400, "invalid_password", "password must be 8-128 characters");
      }
      const email = body.email.trim().toLowerCase();
      const taken = await db.getUserByEmail(email);
      if (taken && taken.id !== user.id) {
        return fail(res, 409, "email_taken", "email already registered");
      }
      /* ninefix68-C: upgrade runs scrypt + creates a registered
         identity but had no creation quota — guest accounts are
         free, so this was an unbounded scrypt flood. Same pool as
         register/guest, after validation + taken check. */
      const retryUpgrade = creationCheck(clientIp(req));
      if (retryUpgrade) {
        return fail(res, 429, "rate_limited",
          "too many accounts created, try again later",
          { retryAfterSec: retryUpgrade });
      }
      let updated;
      try {
        const patch = {
          email, passHash: hashPassword(body.password), provider: "email",
          providerId: null,
          name: cleanName(body.name, user.name),
        };
        /* ninefix65-C: atomic guest-only upgrade when the db offers
           it — two parallel upgrades (different email/password) both
           passed the guest check above and last-writer won silently. */
        updated = typeof db.upgradeGuestUser === "function"
          ? await db.upgradeGuestUser(user.id, patch)
          : await db.updateUser(user.id, patch);
        if (!updated) {
          return fail(res, 409, "already_registered",
            "account is not a guest account");
        }
      } catch (err) {
        if (err.code === "EMAIL_TAKEN") {
          return fail(res, 409, "email_taken", "email already registered");
        }
        throw err;
      }
      sendJson(res, 200, { token: issueToken(updated), user: publicUser(updated) });
    },

    /* ninefix70-C: display-name rename. There was NO endpoint:
       homepage rename only wrote localStorage/cloud-save keys
       (hk-player-name / hk-profile), while friends / guild owner+
       members / ranking all read users.name at query time — so a
       rename never synced to anyone else. This updates the account
       row; every read-time join then shows the new name (ranking
       cache drops in db.updateUser). Guest tokens may rename too
       (nameplate works pre-login). Validation mirrors cleanName
       (control/bidi strip, 24 code points) but REJECTS empty /
       over-long instead of silently truncating, so the client can
       tell the player. No sensitive-word list exists anywhere in
       the server today; none is invented here. */
    "PATCH /api/auth/name": async (req, res) => {
      const user = await requireUser(req, res);
      if (!user) return;
      const retry = saveWriteLimited(user.id);
      if (retry) {
        return fail(res, 429, "rate_limited", "too many name changes",
          { retryAfterSec: retry });
      }
      const body = await readJsonBody(req);
      if (typeof body.name !== "string") {
        return fail(res, 400, "invalid_name", "name required");
      }
      const cleaned = [...body.name
        .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, " ")
        .replace(/\s+/g, " ").trim()];
      if (!cleaned.length || cleaned.length > 24) {
        return fail(res, 400, "invalid_name",
          "name must be 1-24 characters");
      }
      const updated = await db.updateUser(user.id,
        { name: cleaned.join("") });
      sendJson(res, 200, { ok: true, user: publicUser(updated) });
    },

    "GET /api/auth/me": async (req, res) => {
      const user = await requireUser(req, res);
      if (!user) return;
      sendJson(res, 200, { user: publicUser(user) });
    },

    "POST /api/auth/logout": async (req, res) => {
      /* Stateless JWT: nothing to revoke. Client deletes hk-auth-token. */
      sendJson(res, 200, { ok: true });
    },

    "DELETE /api/auth/account": async (req, res) => {
      const user = await requireUser(req, res);
      if (!user) return;
      /* apple-revoke 2026-12-28: App Store requires revoking the
         Sign in with Apple token when the account is deleted.
         Best-effort with timeout — a revoke failure is logged by
         oauth.js and must never block deletion. Lazy require:
         oauth.js lazily requires auth.js back, no load cycle. */
      let appleRevoke = "none";
      try {
        const oauth = require("./oauth");
        const result = await oauth.revokeAppleRefreshToken(
          Object.assign({}, context, { config, db }), user);
        appleRevoke = (result && result.status) || "failed";
      } catch (err) {
        appleRevoke = "failed";
        console.error("[apple-revoke] delete-path failed user=" +
          user.id + " reason=" + (err && err.message));
      }
      await db.deleteUser(user.id); /* user + save + purchases */
      sendJson(res, 200, { ok: true, deleted: true, appleRevoke });
    },

    "GET /api/save": async (req, res) => {
      const user = await requireUser(req, res);
      if (!user) return;
      /* ninefix93-C: counted after auth (401s never burn a real
         user's budget) and before the DB read it bounds. */
      const readRetry = saveReadLimited(user.id);
      if (readRetry) {
        return fail(res, 429, "rate_limited", "too many save reads",
          { retryAfterSec: readRetry });
      }
      const save = await db.getSave(user.id);
      if (!save) {
        return sendJson(res, 200, { data: null, version: 0, updatedAt: null });
      }
      /* ninefix64-D: never hand back legacy device-local/credential
         keys stored before they were reserved (mergeSaveData with an
         empty client side = syncable-only, case-normalised view). */
      sendJson(res, 200, {
        data: mergeSaveData(save.data, {}),
        version: save.version, updatedAt: save.updatedAt,
      });
    },

    "PUT /api/save": async (req, res) => {
      const user = await requireUser(req, res);
      if (!user) return;
      const saveRetry = saveWriteLimited(user.id); /* ninefix65-C */
      if (saveRetry) {
        return fail(res, 429, "rate_limited", "too many save writes",
          { retryAfterSec: saveRetry });
      }
      const body = await readJsonBody(req);
      let clean;
      try { clean = sanitizeSaveData(body.data); }
      catch (err) {
        return fail(res, err.code === "SAVE_TOO_LARGE" ? 413 : 400,
          (err.code || "invalid_save").toLowerCase(), err.message);
      }
      const baseVersion = body.baseVersion === undefined ||
        body.baseVersion === null ? undefined : Number(body.baseVersion);
      if (baseVersion !== undefined &&
          (!Number.isInteger(baseVersion) || baseVersion < 0)) {
        return fail(res, 400, "invalid_version", "baseVersion must be a non-negative integer");
      }
      /* ninefix67-C: PUT is a full replace and sanitize stripped the
         server-owned IAP keys from the client payload — overlay the
         server's current values so a normal sync cannot wipe (or
         forge) hk-iap-processed / hk-monthly-pass /
         hk-iap-first-purchase.
         ninefix68-C: the overlay read and the write were not atomic
         when the client omitted baseVersion — an IAP grant landing
         between them was overwritten by the stale overlay (pass /
         processed mirror rolled back). Without a client
         baseVersion, write against the version we just read and
         retry with a fresh overlay on conflict; with one, the
         client's conflict semantics are unchanged. */
      let saved = null;
      for (let attempt = 0; attempt < 3 && !saved; attempt++) {
        const curSave = await db.getSave(user.id);
        const data = Object.assign({}, clean.data);
        if (curSave && curSave.data) {
          for (const k of SERVER_OWNED_KEYS) {
            if (curSave.data[k] !== undefined) data[k] = curSave.data[k];
          }
        }
        try {
          saved = await db.upsertSave(user.id, data,
            baseVersion !== undefined ? baseVersion
              : (curSave ? curSave.version : 0));
        } catch (err) {
          if (err.code === "VERSION_CONFLICT" &&
              baseVersion === undefined && attempt < 2) continue;
          if (err.code === "VERSION_CONFLICT") {
            return fail(res, 409, "version_conflict",
              "save was updated elsewhere; merge or reload", {
                serverVersion: err.serverVersion,
                serverUpdatedAt: err.serverUpdatedAt,
                data: err.serverData ? mergeSaveData(err.serverData, {}) : null, /* ninefix64-D */
              });
          }
          throw err;
        }
      }
      sendJson(res, 200, {
        version: saved.version, updatedAt: saved.updatedAt,
        removedKeys: clean.removed,
      });
    },

    "POST /api/save/merge": async (req, res) => {
      const user = await requireUser(req, res);
      if (!user) return;
      const saveRetry = saveWriteLimited(user.id); /* ninefix65-C */
      if (saveRetry) {
        return fail(res, 429, "rate_limited", "too many save writes",
          { retryAfterSec: saveRetry });
      }
      const body = await readJsonBody(req);
      let clean;
      try { clean = sanitizeSaveData(body.data); }
      catch (err) {
        return fail(res, err.code === "SAVE_TOO_LARGE" ? 413 : 400,
          (err.code || "invalid_save").toLowerCase(), err.message);
      }
      /* ninefix64-D: merge is read-modify-write — without a version
         check two devices merging concurrently silently lose one
         side. Retry against the fresh version on conflict. */
      let saved = null;
      for (let attempt = 0; attempt < 3 && !saved; attempt++) {
        const cur = await db.getSave(user.id);
        const merged = mergeSaveData(cur ? cur.data : {}, clean.data);
        /* ninefix69-C: union growth cap (see save.js saveWithinCap). */
        if (!saveWithinCap(merged)) {
          return fail(res, 413, "save_too_large",
            "merged save exceeds the size cap; PUT a full replace");
        }
        try {
          saved = await db.upsertSave(user.id, merged,
            cur ? cur.version : 0);
        } catch (err) {
          if (err.code !== "VERSION_CONFLICT" || attempt === 2) throw err;
        }
      }
      sendJson(res, 200, {
        data: saved.data, version: saved.version, updatedAt: saved.updatedAt,
        removedKeys: clean.removed,
      });
    },
  };

  return async function authRouter(req, res, url) {
    let pathname;
    try {
      pathname = typeof url === "string"
        ? new URL(url, "http://localhost").pathname
        : (url && url.pathname) || new URL(req.url, "http://localhost").pathname;
    } catch (_) { pathname = String(req.url || "").split("?")[0]; }
    if (!pathname.startsWith("/api/auth/") && pathname !== "/api/save" &&
        !pathname.startsWith("/api/save/")) {
      return false;
    }
    const method = String(req.method || "GET").toUpperCase();
    const handler = routes[method + " " + pathname];
    if (!handler) {
      const known = Object.keys(routes).some(
        (k) => k.endsWith(" " + pathname));
      fail(res, known ? 405 : 404,
        known ? "method_not_allowed" : "not_found",
        known ? "method not allowed" : "not found");
      return true;
    }
    try {
      await handler(req, res);
    } catch (err) {
      if (err && err.code === "BODY_TOO_LARGE") {
        fail(res, 413, "body_too_large", "request body too large");
      } else if (err instanceof SyntaxError) {
        fail(res, 400, "invalid_json", "request body is not valid JSON");
      } else {
        console.error("[auth] unhandled error:", err);
        if (!res.headersSent) fail(res, 500, "server_error", "internal server error");
      }
    }
    return true;
  };
}

/** For other groups (e.g. Group C purchases): resolve the Bearer user or null.
 *  authenticate(req, { db, secret|config }) -> user | null (never throws). */
async function authenticate(req, options) {
  const opts = options || {};
  try {
    const header = (req.headers && req.headers.authorization) || "";
    const m = /^Bearer\s+(.+)$/i.exec(String(header).trim());
    if (!m) return null;
    const secret = opts.secret || resolveSecret(opts.config || {});
    const payload = verifyToken(m[1].trim(), secret);
    /* ninefix69-C: explicit db:null = degraded boot; do not retry
       getDb() per request (mkdir/open attempt on every call). */
    const db = "db" in opts ? opts.db : getDb();
    if (!db) return null;
    return (await db.getUserById(payload.sub)) || null;
  } catch (_) { return null; }
}

module.exports = {
  createAuthRouter, verifyToken, signToken,
  hashPassword, verifyPassword, publicUser, authenticate,
  resolveSecret, TOKEN_TTL_SEC,
};
