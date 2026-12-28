"use strict";
/* HK狼人殺 — server entry (Group A: multiplayer + voice signalling).
   Node built-ins only, zero paid deps.
   Env: PORT (8787) HOST (0.0.0.0) JWT_SECRET DATABASE_URL
        TURN_URLS (comma/space separated, e.g. turn:host:3478,turns:host:5349)
        TURN_URL (legacy single URL) TURN_USERNAME TURN_CREDENTIAL
        CF_TURN_KEY_ID CF_TURN_API_TOKEN (Cloudflare Realtime TURN,
          preferred when set; server mints short-lived credentials,
          falls back to the fixed TURN_* relay above on any failure)
          (voice relay; unset = public STUN only, voice may fail across
          strict NATs until Leung provisions a TURN account and sets these
          in the host env — never commit credential values)
        STUN_URL (stun:stun.l.google.com:19302)
        PHASE_TIMEOUT_MS (90000; 0 = wait forever, bot takeover on disconnect)
        STATIC_DIR (default ../../homepage-hotspots; "off" disables)
        ADMIN_KEY (enables GET /api/admin/reports and
          PATCH /api/admin/reports/:id via x-admin-key header;
          unset = endpoints return 503 admin_disabled; never hardcode.
          Admin UI: /admin-reports.html, direct URL only, not linked
          from game navigation; key kept in sessionStorage only)
        GET /api/ranking is public: display name + games/wins/winRate/
          score/source; server match_records first, cloud-save history
          only as legacy fallback per user (see db.js); no
          email/id/provider fields.
        Friends/guilds: /api/friends + /api/guilds (social.js, auth
          Bearer, registered accounts for writes; batch 5C adds
          verified friend presence, expiring room invites, guild
          description/announcement/join-approval applications).
        Quick-match queue (batch 5C): WS queue_join/queue_leave/
          queue_status — real players queue per board and a room is
          created only when the board size is reached (no Bot fill
          pretending to be a match); GET /api/matchmaking/queues
          returns real per-board queued counts.
        QUEUE_TIMEOUT_MS (default 300000), ROOM_INVITE_TTL_MS
          (default 300000). Batch 7A: registered-account queue
          entries + room invites persist in the DB (db.js) and are
          restored on startup — queue entries dormant until their
          owner reconnects (never counted as online, never fill a
          match); batch 9C guest queue entries persist too, keyed
          by a server-issued guestQueueToken (DB stores its SHA-256
          hash only, raw token returned to the owner's conn in
          queue_state; token reclaims the dormant entry after a
          restart, dormant never counted/fills a match); room
          passwords are never persisted (hasPassword hint only).
        SPECTATE_DELAY_MS (default 30000, 0 disables): batch 6C
          anti-peek delay — after a spectator joins, every further
          outbound game event/state is held this long (in order) in
          the connection layer below, so a spectator cannot relay
          live night/vote information to a player. room_joined and
          errors are immediate; the client is told the delay.
        GET /api/ranking?season=current|YYYY-MM|all (batch 6C):
          season = HKT calendar month of server settlements; rows
          carry tier （段位） derived from the ladder score.
        GET /api/matches/history + /api/matches/:matchId (auth,
          registered): own finished matches from server settlement
          records for the replay page; detail is participant-only.
        SOCIAL_RATE_LIMIT_PER_MIN (default 30, per user writes)
        REPORT_RATE_LIMIT_PER_MIN (default 10, per client IP)
        TRUST_PROXY=1 (behind Render/a proxy: rate limiting uses the first
          x-forwarded-for entry instead of the proxy socket address)
   Player reports: POST /api/reports (see REPORT_REASONS below).
   Host kick + TURN narrowing live in the connection layer below
   (wrapConnForRooms): rooms.js is not modified — welcome carries no
   iceServers, room_joined does; {type:"kick_player",seat} is handled
   here and never reaches RoomManager.dispatch.
   Optional sibling routers (other groups), mounted when present:
     require('./auth').createAuthRouter(ctx)
     require('./oauth').createOAuthRouter(ctx)
     require('./iap').createIapRouter(ctx)
   each async (req,res,url)=>bool handled; ctx={config,sendJson,readBody,db}
   db = require('./db').getDb() when available, else null. */
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const net = require("net");
const { attachWebSocket } = require("./ws");
const { RoomManager } = require("./rooms");
const { DECKS } = require("./game-engine");
const cfTurn = require("./cloudflare-turn");

/* Verbatim copy of the frontend list (homepage-hotspots/assets/
   commercial.js REPORT_REASONS, also player-profile.js). Keep in sync. */
const REPORT_REASONS = ["辱罵騷擾", "作弊／外掛", "場外作弊", "冒充他人", "不當內容", "其他"];
const REPORT_FIELD_LIMITS = { targetId: 64, targetName: 64, detail: 1000,
  roomCode: 16, reporterId: 64, reporterName: 64 };
const REPORT_STATUSES = ["received", "reviewing", "resolved", "dismissed"];

/* reports-retention (2026-12-29): Leung approved keeping player
   reports for 12 months. Cleanup runs once at boot and then daily;
   it deletes reports strictly older than 12 calendar months and
   logs ONLY the deleted count — never report content, names or
   ids. A cleanup failure must never block boot or gameplay. */
const REPORT_RETENTION_MONTHS = 12;
const REPORT_RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000;
function reportRetentionCutoff(now) {
  const d = new Date(now === undefined ? Date.now() : now);
  d.setUTCMonth(d.getUTCMonth() - REPORT_RETENTION_MONTHS);
  return d.toISOString();
}
function runReportRetention(db, now, log) {
  if (!db || typeof db.deleteReportsOlderThan !== "function") return 0;
  const deleted = db.deleteReportsOlderThan(reportRetentionCutoff(now));
  (log || console.log)("[server] report retention (12 months): deleted " +
    deleted + " report(s)");
  return deleted;
}

function loadConfig(env) {
  env = env || process.env;
  const reportLimit = Number(env.REPORT_RATE_LIMIT_PER_MIN);
  return {
    port: Number(env.PORT || 8787),
    host: env.HOST || "0.0.0.0",
    jwtSecret: env.JWT_SECRET || "",
    databaseUrl: env.DATABASE_URL || "",
    turnUrls: String(env.TURN_URLS || env.TURN_URL || "")
      .split(/[\s,]+/).map((u) => u.trim()).filter(Boolean),
    turnUsername: env.TURN_USERNAME || "",
    turnCredential: env.TURN_CREDENTIAL || "",
    stunUrl: env.STUN_URL || "stun:stun.l.google.com:19302",
    phaseTimeoutMs: env.PHASE_TIMEOUT_MS === undefined ? undefined : Number(env.PHASE_TIMEOUT_MS), /* 預設網殺標準逐階段時間 */
    staticDir: env.STATIC_DIR === "off" ? null
      : (env.STATIC_DIR || path.join(__dirname, "..", "..", "homepage-hotspots")),
    adminKey: env.ADMIN_KEY || "",
    reportRateLimitPerMin: Number.isFinite(reportLimit) && reportLimit > 0
      ? Math.floor(reportLimit) : 10,
    socialRateLimitPerMin: Number(env.SOCIAL_RATE_LIMIT_PER_MIN) > 0
      ? Math.floor(Number(env.SOCIAL_RATE_LIMIT_PER_MIN)) : 30,
    queueTimeoutMs: Number(env.QUEUE_TIMEOUT_MS) > 0
      ? Math.floor(Number(env.QUEUE_TIMEOUT_MS)) : 5 * 60 * 1000,
    roomInviteTtlMs: Number(env.ROOM_INVITE_TTL_MS) > 0
      ? Math.floor(Number(env.ROOM_INVITE_TTL_MS)) : 5 * 60 * 1000,
    spectateDelayMs: env.SPECTATE_DELAY_MS === undefined
      ? 30000
      : Math.max(0, Math.floor(Number(env.SPECTATE_DELAY_MS) || 0)),
    trustProxy: env.TRUST_PROXY === "1",
    wsMaxConns: Number(env.WS_MAX_CONNS) > 0
      ? Math.floor(Number(env.WS_MAX_CONNS)) : 5000, /* ninefix64-D */
    wsMaxPerIp: Number(env.WS_MAX_PER_IP) > 0
      ? Math.floor(Number(env.WS_MAX_PER_IP)) : 200,
  };
}

function iceServers(config) {
  const list = [{ urls: config.stunUrl }];
  const urls = config.turnUrls && config.turnUrls.length ? config.turnUrls
    : (config.turnUrl ? [config.turnUrl] : []);
  if (urls.length) {
    const turn = { urls: urls.length === 1 ? urls[0] : urls };
    if (config.turnUsername) turn.username = config.turnUsername;
    if (config.turnCredential) turn.credential = config.turnCredential;
    list.push(turn);
  }
  return list;
}
function turnConfigured(config) {
  return cfTurn.cloudflareConfigured() ||
    !!((config.turnUrls && config.turnUrls.length) || config.turnUrl);
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Admin-Key",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  });
  res.end(body);
}

function readBody(req, limit) {
  limit = limit || 1024 * 1024;
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (e) => { if (!settled) { settled = true; reject(e); } };
    req.on("data", (c) => {
      if (settled) return; /* ninefix68-C: stop buffering after reject */
      size += c.length;
      if (size > limit) {
        fail(new Error("body_too_large"));
        if (req.destroy) req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text) return resolve({});
      try { resolve(JSON.parse(text)); } catch (e) { resolve({ _raw: text }); }
    });
    req.on("error", fail);
    /* ninefix68-C: a client that disconnects mid-body emits
       aborted/close, not always error — the promise used to hang
       forever, pinning the route handler (and its rate-limit slot)
       for the life of the process. */
    req.on("aborted", () => fail(new Error("body_aborted")));
    req.on("close", () => fail(new Error("body_aborted")));
  });
}

/* ---- player reports (POST /api/reports, GET /api/admin/reports) ---- */
function clientIp(config, req) {
  if (config.trustProxy && req.headers && req.headers["x-forwarded-for"]) {
    /* ninefix65-C: take the LAST XFF entry, never the first. A client
       can prepend forged entries; the entry our proxy appended (or the
       single entry it overwrote with) is the rightmost one. Reading
       [0] let anyone rotate a fake IP per request and walk through
       every per-IP limit (login/report/password-lock/WS caps). */
    const parts = String(req.headers["x-forwarded-for"])
      .split(",").map((s) => s.trim()).filter(Boolean);
    const last = parts[parts.length - 1] || "";
    if (net.isIP(last)) return last;
  }
  if (req.socket && req.socket.remoteAddress) return req.socket.remoteAddress;
  return "unknown";
}

/* Sliding-window per-IP limiter (in-memory, single instance). Counts
   every POST attempt, valid or not. Returns retry-after seconds, 0 = ok. */
function makeReportLimiter(limitPerMin) {
  const hits = new Map(); // ip -> [timestamps]
  return function check(ip) {
    const now = Date.now();
    const cutoff = now - 60000;
    let list = (hits.get(ip) || []).filter((t) => t > cutoff);
    if (list.length >= limitPerMin) {
      hits.set(ip, list);
      return Math.max(1, Math.ceil((list[0] + 60000 - now) / 1000));
    }
    list.push(now);
    hits.set(ip, list);
    if (hits.size > 10000) { // bound memory under attack
      for (const [k, v] of hits) {
        const kept = v.filter((t) => t > cutoff);
        if (kept.length) hits.set(k, kept); else hits.delete(k);
      }
    }
    return 0;
  };
}

/* Returns {report} or {error, field?}. Strings/numbers accepted for id
   and name fields (trimmed); anything else is rejected. */
function validateReport(body) {
  if (!body || typeof body !== "object" || body._raw !== undefined) {
    return { error: "bad_json" };
  }
  const out = {};
  for (const field of Object.keys(REPORT_FIELD_LIMITS)) {
    const v = body[field];
    if (v === undefined || v === null || v === "") { out[field] = null; continue; }
    if (typeof v !== "string" && typeof v !== "number") {
      return { error: "bad_field", field };
    }
    /* ninefix69-C: strip control + bidi-override/zero-width like
       display names and guild text (68C) — report fields are rendered
       in the admin page, where a bidi-spoofed target/reporter name
       could visually reorder against the real one. */
    const s = String(v)
      .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, " ")
      .replace(/\s+/g, " ").trim();
    if (s.length > REPORT_FIELD_LIMITS[field]) return { error: "field_too_long", field };
    out[field] = s || null;
  }
  if (!out.targetId && !out.targetName) return { error: "target_required" };
  if (!REPORT_REASONS.includes(body.reason)) return { error: "invalid_reason", field: "reason" };
  out.reason = body.reason;
  out.status = "received";
  return { report: out };
}

function adminKeyMatches(config, req) {
  const given = req.headers && req.headers["x-admin-key"];
  if (typeof given !== "string" || !given || !config.adminKey) return false;
  // Hash both sides so timingSafeEqual never leaks length.
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(String(config.adminKey)).digest();
  return crypto.timingSafeEqual(a, b);
}

/* ---- host kick + TURN narrowing (connection layer; rooms.js untouched) ----
   RoomManager.handleConnection(conn, iceServers) sends welcome (with
   iceServers) immediately and room_joined on bind, and stores conn on
   the player (p.conn) for broadcasts/heartbeat. Passing it a facade
   instead of the raw socket lets this layer, without editing rooms.js:
     - strip iceServers from welcome (anyone can connect; TURN
       credentials must not be handed out before joining a room),
     - inject iceServers into room_joined (create/join/quick_match/
       reconnect/spectate all funnel through it),
     - intercept inbound {type:"kick_player",seat} before dispatch.
   The facade must delegate send/ping/close/terminate/isAlive/on and
   keep a stable identity (RoomManager keys Maps by conn). */
function handleKick(rooms, facade, msg) {
  const err = (code, message) => facade.send(
    message ? { type: "error", code, message } : { type: "error", code });
  const room = rooms.connRoom.get(facade);
  if (!room) return err("not_in_room");
  if ((room.spectators || []).some((s) => s.conn === facade)) {
    return err("spectator_only");
  }
  const me = room.players.find((p) => p.conn === facade);
  if (!me) return err("not_in_room");
  if (!me.host) return err("host_only");
  const seat = Number(msg.seat);
  if (!Number.isInteger(seat) || seat < 1 || seat > room.size) {
    return err("bad_target");
  }
  if (seat === me.seat) return err("cannot_kick_self");
  if (room.started) {
    // Mid-game removal would corrupt the running game (roles, votes,
    // night actions are seat-keyed); lobby only, by design.
    return err("game_started", "開局後唔可以踢人，避免整爛對局");
  }
  const target = room.players.find((p) => p.seat === seat && !p.isBot);
  if (!target) return err("bad_target");
  /* ninefix91-C: kick + rejoin churn fan-out. A kick broadcasts
     player_kicked + a full broadcastState (fresh stateFor per
     player + per spectator), and the kicked alt rejoining on a
     fresh conn broadcasts presence + broadcastState again — a
     host cycling kick -> alt-rejoin was bounded only by the
     3000/10s raw-frame budget on each conn (the alt conn is
     fresh every cycle, so even that resets). Probe (12P lobby
     + 20 resident spectators, real facade + RoomManager): 300
     cycles, all 300 kicks + rejoins accepted, 0 errors = 600
     room_state + 300 player_kicked to every resident, 18,600
     resident room_state sends, ~64.3 MiB egress. Same toggle
     bound as ready/host_mute (88C): 30 successful kicks/min/
     host seat is far above cleaning a lobby (at most 11 seats
     to remove); counted on the seat object so reconnecting
     does not reset it, and only after validation so bad-target
     taps never burn the budget. A limited kick leaves the
     target seated and the room view truthful. */
  const kickNow = Date.now();
  me._kickHits = (me._kickHits || [])
    .filter((t) => kickNow - t < 60000);
  if (me._kickHits.length >= 30) return err("kick_rate_limited");
  me._kickHits.push(kickNow);

  const oldSeat = target.seat;
  const targetName = target.name;
  const targetConn = target.conn;
  if (target._takeoverTimer) { clearTimeout(target._takeoverTimer); target._takeoverTimer = null; }
  if (targetConn) {
    targetConn.send({ type: "kicked", message: "你已被房主移出房間",
      code: room.code, seat: oldSeat });
  }
  /* Detach before closing: the RoomManager close handler then sees
     me.conn !== conn and returns early (after presence/connRoom
     cleanup), instead of broadcasting a stale-seat presence event.
     Removing the player also kills their reconnect token. */
  target.conn = null;
  target.connected = false;
  room.players = room.players.filter((p) => p !== target);
  /* Reseat contiguously: addHuman/startGame assume seat = length + 1,
     so a gap would duplicate a seat on the next join/bot-fill. */
  const seatChanges = [];
  room.players.forEach((p, i) => {
    if (p.seat !== i + 1) {
      seatChanges.push({ player: p, oldSeat: p.seat, seat: i + 1 });
      p.seat = i + 1;
    }
  });
  room.touchedAt = Date.now();
  rooms.broadcast(room, { type: "player_kicked", seat: oldSeat,
    name: targetName, bySeat: me.seat });
  for (const c of seatChanges) {
    if (c.player.conn) c.player.conn.send({ type: "seat_changed",
      code: room.code, seat: c.seat, oldSeat: c.oldSeat });
  }
  rooms.broadcastState(room);
  if (targetConn) { try { targetConn.close(4003); } catch (e) {} }
}

function wrapConnForRooms(conn, iceServersList, rooms, spectateDelayMs, clientIpAddr) {
  const delayMs = Math.max(0, Math.floor(Number(spectateDelayMs) || 0));
  let spectating = false;
  const delayTimers = new Set();
  const facade = {
    clientIp: clientIpAddr || null, /* ninefix63-D: password-lock key */
    send(obj) {
      if (obj && typeof obj === "object") {
        if (obj.type === "welcome" && "iceServers" in obj) {
          const copy = Object.assign({}, obj);
          delete copy.iceServers;
          return conn.send(copy);
        }
        if (obj.type === "room_joined") {
          /* ninefix64-D: held spectator messages from a previous
             binding must not land after rejoining as a player. */
          for (const t of delayTimers) clearTimeout(t);
          delayTimers.clear();
          spectating = !!obj.spectator;
          /* ninefix65-C: spectators never get TURN credentials (they
             cannot use voice; a scraped credential is pure relay
             abuse). STUN only for spectator room_joined. */
          const iceFor = obj.spectator
            ? (iceServersList || []).filter((e) => {
                const urls = Array.isArray(e.urls) ? e.urls : [e.urls];
                return urls.every((u) =>
                  String(u || "").startsWith("stun:"));
              })
            : iceServersList;
          const out = Object.assign({}, obj, { iceServers: iceFor });
          if (spectating) out.spectateDelayMs = delayMs;
          const r = conn.send(out);
          if (spectating && delayMs > 0) {
            conn.send({ type: "spectate_delay", delayMs,
              message: "觀戰延遲 " + Math.round(delayMs / 1000) +
                " 秒（防窺）：畫面會慢過真實對局" });
          }
          return r;
        }
        /* Batch 6C spectate delay: hold game events/state for
           spectators (errors stay immediate so password/join
           failures are not masked). Order is preserved because
           every held message uses the same delay. */
        if (spectating && delayMs > 0 && obj.type !== "error") {
          /* ninefix64-D: bound the held queue (a chat/voice flood in
             a spectated room otherwise pins one timer + payload per
             message for the whole delay).
             ninefix68-C: evict the OLDEST held message, not the
             incoming one — dropping the newest room_state left the
             spectator stuck on a stale snapshot indefinitely when
             the flood then stopped. And snapshot the payload now:
             room_state.log (and other event arrays) are live
             references into the game, so a held object stringified
             at delivery time leaked events from inside the delay
             window, defeating the anti-peek delay. */
          if (delayTimers.size >= 500) {
            const oldest = delayTimers.values().next().value;
            clearTimeout(oldest);
            delayTimers.delete(oldest);
          }
          let held = obj.type === "room_state"
            ? Object.assign({}, obj, { spectateDelayMs: delayMs })
            : obj;
          try { held = JSON.parse(JSON.stringify(held)); }
          catch (e) { return undefined; }
          const timer = setTimeout(() => {
            delayTimers.delete(timer);
            try { conn.send(held); } catch (e) {}
          }, delayMs);
          if (timer.unref) timer.unref();
          delayTimers.add(timer);
          return undefined;
        }
      }
      return conn.send(obj);
    },
    ping() { conn.ping(); },
    close(code) {
      for (const t of delayTimers) clearTimeout(t);
      delayTimers.clear();
      conn.close(code);
    },
    terminate() {
      for (const t of delayTimers) clearTimeout(t);
      delayTimers.clear();
      conn.terminate();
    },
    on(event, cb) {
      if (event === "message") {
        conn.on("message", (text) => {
          /* ninefix80-C: count the raw frame against the shared
             3000/10s per-conn budget BEFORE parsing it here.
             kick_player is handled in this layer and never reaches
             RoomManager.dispatch, and bad_json was parsed here and
             again in rooms — both bypassed the dispatch cap
             entirely (probe: 6000 kick_player = 6000 error replies,
             0 dispatch hits). _frameCounted tells the rooms handler
             this frame already paid, so legit traffic is still
             counted exactly once. */
          const counted = rooms &&
            typeof rooms.rawMessageLimited === "function";
          if (counted && rooms.rawMessageLimited(facade)) return;
          let msg = null;
          try { msg = JSON.parse(text); } catch (e) { /* rooms replies bad_json */ }
          if (msg && msg.type === "kick_player") {
            try { handleKick(rooms, facade, msg); }
            catch (e) { facade.send({ type: "error", code: "server_error" }); }
            return;
          }
          if (counted) facade._frameCounted = true;
          try { cb(text); }
          finally { if (counted) facade._frameCounted = false; }
        });
      } else if (event === "close") {
        conn.on(event, (...args) => {
          for (const t of delayTimers) clearTimeout(t);
          delayTimers.clear();
          spectating = false;
          cb(...args);
        });
      } else {
        conn.on(event, cb);
      }
      return facade;
    },
  };
  Object.defineProperty(facade, "isAlive", {
    get() { return conn.isAlive; },
    set(v) { conn.isAlive = v; },
  });
  Object.defineProperty(facade, "closed", { get() { return conn.closed; } });
  return facade;
}

function optionalRouter(name, factory, ctx) {
  try {
    const mod = require("./" + name);
    if (mod && typeof mod[factory] === "function") return mod[factory](ctx);
  } catch (e) {
    if (e.code !== "MODULE_NOT_FOUND") console.error("[server] " + name + " router failed:", e.message);
  }
  return null;
}

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ico": "image/x-icon", ".woff2": "font/woff2" };

function serveStatic(config, req, res, url) {
  if (!config.staticDir || req.method !== "GET") return false;
  let rel;
  try { rel = decodeURIComponent(url.pathname); }
  catch (e) { return false; } /* ninefix63-D: malformed %XX must not throw/hang */
  /* ninefix68-C: a decoded NUL byte (%00) made fs.stat throw
     synchronously inside the async handler — an unhandled rejection
     that crashed the whole process (one-request DoS). */
  if (rel.includes("\0")) return false;
  if (rel === "/") rel = "/index.html";
  const root = path.normalize(config.staticDir);
  const file = path.normalize(path.join(root, rel));
  /* ninefix63-D: separator-aware prefix — a sibling dir sharing the
     name prefix (hotspots-secret) is outside the static root. */
  if (file !== root && !file.startsWith(root + path.sep)) return false;
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) { sendJson(res, 404, { error: "not_found" }); return; }
    /* ninefix64-D: a symlink inside the static root must not escape
       it (the prefix check above is lexical only). */
    let realFile, realRoot;
    try {
      realFile = fs.realpathSync(file);
      realRoot = fs.realpathSync(root);
    } catch (err) { sendJson(res, 404, { error: "not_found" }); return; }
    if (realFile !== realRoot &&
        !realFile.startsWith(realRoot + path.sep)) {
      sendJson(res, 404, { error: "not_found" }); return;
    }
    const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
    if (type.startsWith("text/html")) {
      // Same-origin deployment: tell client pages where the API lives.
      fs.readFile(file, "utf8", (err, html) => {
        if (err) { res.end(); return; }
        const inject = "<script>try{localStorage.setItem('hk-server-url',location.origin)}catch(e){}</script>";
        res.end(html.includes("</head>") ? html.replace("</head>", inject + "</head>") : inject + html);
      });
      return;
    }
    fs.createReadStream(file).pipe(res);
  });
  return true;
}

function createServer(options) {
  options = options || {};
  const config = Object.assign(loadConfig(options.env), options.config || {});
  let db = options.db || null; // injectable for tests
  let dbError = null; // {code} when the store could not be opened
  if (!("db" in options)) {
    /* ninefix69-C: loud-degraded boot, replacing 68C fail-loud.
       Production DB was already degraded (auth:false/persisted:false,
       ranking 503) while health said ok — and 68C's rethrow would
       have failed the deploy outright, keeping the old degraded
       instance and blocking every other fix. The safe self-rescue
       lives in db.js: a set-but-unimplemented DATABASE_URL is now
       ignored (no data ever lived in Postgres) and the DATA_DIR
       store opens normally. What still throws here — DATA_DIR disk
       not mounted/unwritable, corrupt store file — must NOT fall
       back to an ephemeral store (accounts would vanish on redeploy
       and diverge from the real store) and must NOT auto-discard a
       corrupt file (the only copy of every account). So: boot
       rooms-only exactly like the current live build (no regression,
       no data split), but say so loudly — deploy log, /health
       degraded+db.error code, /api/config db block, auth/oauth/iap/
       social flags honest-false. Fixing the disk/file in Render then
       restores full service on the next restart with data intact. */
    try { db = require("./db").getDb(); }
    catch (e) {
      db = null;
      dbError = { code: String(e.code || "DB_ERROR").slice(0, 64) };
      console.error("[server] DATABASE UNAVAILABLE — booting degraded " +
        "(rooms only; accounts/saves/ranking/guilds/friends OFF):",
        e.message);
    }
  }
  const dbStatus = () => db
    ? { ok: true, backend: db.backend || "unknown",
        ignoredDatabaseUrl: !!db.ignoredDatabaseUrl }
    : { ok: false, backend: null,
        error: dbError ? dbError.code : "DB_UNAVAILABLE" };
  const reportLimiter = makeReportLimiter(config.reportRateLimitPerMin);
  /* ninefix65-C: admin-key brute-force bound (was unlimited online
     guessing against ADMIN_KEY). 10 failed attempts / 15 min / IP. */
  const adminFails = new Map();
  const adminRetryAfter = (ip) => {
    const rec = adminFails.get(ip);
    if (!rec || Date.now() - rec.firstAt > 15 * 60 * 1000) return 0;
    return rec.count >= 10
      ? Math.ceil((rec.firstAt + 15 * 60 * 1000 - Date.now()) / 1000) : 0;
  };
  const adminFail = (ip) => {
    const rec = adminFails.get(ip);
    if (!rec || Date.now() - rec.firstAt > 15 * 60 * 1000) {
      adminFails.set(ip, { count: 1, firstAt: Date.now() });
    } else rec.count += 1;
    if (adminFails.size > 10000) {
      const cutoff = Date.now() - 15 * 60 * 1000;
      for (const [k, v] of adminFails) {
        if (v.firstAt < cutoff) adminFails.delete(k);
      }
    }
  };
  /* ninefix65-C: public ranking rows cache (10s). listRanking scans
     every registered user + match record; unauthenticated callers
     could force that scan per request. `me` stays live per user. */
  const rankingCache = new Map();
  /* ninefix78-C: per-IP bound on /api/ranking. The 10s rows cache
     was keyed limit|season, so rotating limit (1..100) or season
     (any YYYY-MM) missed every time and forced a full mergeRanking
     scan/sort of every registered user + match record per request
     (probe: 200 rotated requests = 200 listRanking calls, zero
     limited); an authenticated call also recomputes rankingForUser
     ('me') live on every request. The frontend fetches once per
     ranking-page open / season toggle (limit=50, all|current), so
     120/min/IP — the directory/history bound — is generous. */
  const rankingLimiter = makeReportLimiter(120);
  /* ninefix79-C: per-IP bound on the public matchmaking queue
     counts. It was the last unauthenticated read with no limit:
     every call recomputes per-board counts over the whole queue
     (rooms.queueCounts, now one pass) and returns all 40 boards.
     The frontend fetches it once on the friends page + on a manual
     refresh tap, so 120/min/IP — the ranking/directory bound — is
     generous. */
  const queuesLimiter = makeReportLimiter(120);
  /* ninefix95-C: per-user bound on the authenticated match-history
     reads (GET /api/matches/history + /api/matches/:matchId, one
     shared pool). They were the last registered reads with no
     limit (94C closed friends, 93C save, 87C guild, 78C ranking):
     history at limit=100 rebuilds the newest 100 matches x 12
     participants from match_records on every call — probe with a
     500-match veteran account: 300 reads = 300 ok, 120,647B per
     reply, 36.2MB egress, ~59s sequential loopback; 300 detail
     reads = 300 ok, ~7.6s. The frontend fetches history once per
     replay-page open and detail per tap, so 120/min/user — the
     friends/save read bound — is generous. Keyed by user id, not
     IP, so a venue NAT is unaffected; counted after auth + guest
     check, before any DB work. */
  const historyLimiter = makeReportLimiter(120);
  const ctx = { config, sendJson, readBody, db };
  const routers = {
    auth: optionalRouter("auth", "createAuthRouter", ctx),
    oauth: optionalRouter("oauth", "createOAuthRouter", ctx),
    iap: optionalRouter("iap", "createIapRouter", ctx),
    social: optionalRouter("social", "createSocialRouter", ctx),
  };
  /* Ranking anti-cheat: bind a room seat to a registered account only
     via a valid auth JWT (guest/absent = unrecorded), and write one
     server settlement record per registered player at game_over.
     rooms.js guarantees the hook fires once per game; db.recordMatch
     is idempotent by matchId as a second guard. */
  const authMod = require("./auth");
  const resolveUserId = (authToken) => {
    if (!db) return null;
    try {
      const payload = authMod.verifyToken(authToken,
        authMod.resolveSecret(config));
      const user = db.getUserById(payload.sub);
      return user && user.provider !== "guest" ? user.id : null;
    } catch (e) { return null; }
  };
  const onGameOver = (room, ev) => {
    if (!db || typeof db.recordMatch !== "function") return;
    const mvpSeat = ev && ev.mvp ? ev.mvp.seat : null;
    /* ninefix75-C: won must come from the engine's winnerSeats,
       not a wolf/not-wolf boolean. The old formula
       (winner==="wolf")===isEffectiveWolf recorded EVERY non-wolf
       as won on third/zombie/qin/xiang/revenge wins, and dead
       third-party seats as won on a good win — probe: zombie solo
       win recorded 8 winners, good win over a dead cupid trio
       recorded the trio as won. Ranking/history inflated for
       every registered seat in those games. */
    const winSeats = new Set(ev && Array.isArray(ev.winnerSeats)
      ? ev.winnerSeats
      : (room.players || [])
        .filter((pl) => room.game &&
          typeof room.game.effectiveFaction === "function" &&
          room.game.effectiveFaction(pl) === (ev && ev.winner))
        .map((pl) => pl.seat));
    const players = (room.players || [])
      .filter((pl) => !pl.isBot && pl.userId)
      .map((pl) => ({
        userId: pl.userId, seat: pl.seat, role: pl.role || null,
        won: winSeats.has(pl.seat),
        isMvp: mvpSeat !== null && pl.seat === mvpSeat,
      }));
    if (players.length) {
      db.recordMatch({ matchId: room.matchId, roomCode: room.code,
        board: room.board, winner: ev.winner, players });
    }
  };
  const resolveGuild = (authToken) => {
    const uid = resolveUserId(authToken);
    if (!uid || !db || typeof db.getGuildMembership !== "function") {
      return null;
    }
    const m = db.getGuildMembership(uid);
    if (!m) return null;
    const g = db.getGuildById(m.guildId);
    return g ? { id: g.id, name: g.name } : null;
  };
  const rooms = new RoomManager({ phaseTimeoutMs: config.phaseTimeoutMs,
    rnd: options.rnd, resolveUserId, resolveGuild, onGameOver, db,
    queueTimeoutMs: config.queueTimeoutMs,
    roomInviteTtlMs: config.roomInviteTtlMs });
  /* Social router reads ctx.rooms lazily per request (friend
     presence + room invites live in RoomManager). */
  ctx.rooms = rooms;
  const ice = iceServers(config);

  const server = http.createServer(async (req, res) => {
    let url;
    try { url = new URL(req.url, "http://localhost"); }
    catch (e) { sendJson(res, 400, { error: "bad_url" }); return; }
    if (req.method === "OPTIONS") { sendJson(res, 204, {}); return; }
    if (url.pathname === "/health") {
      /* ninefix69-C: ok stays true (rooms service is up; Render's
         health check must pass or the deploy rolls back to the old
         degraded instance), but a dead DB is no longer invisible:
         degraded:true + db:{ok:false,error:<code>} (code only —
         never a path or env value). */
      sendJson(res, 200, { ok: true, service: "hk-werewolf-server",
        degraded: !db, db: dbStatus(),
        rooms: rooms.rooms.size, uptimeSec: Math.round(process.uptime()) });
      return;
    }
    if (url.pathname === "/api/config") {
      sendJson(res, 200, {
        multiplayer: true,
        voice: true,
        voiceMode: "webrtc-mesh",
        turnConfigured: turnConfigured(config),
        /* iceServers (with TURN credential) only via WS room_joined to
           clients who actually joined a room — never in this public
           config or the WS welcome, or anyone could scrape and abuse
           the relay quota. */
        boards: Object.keys(DECKS),
        /* ninefix69-C: honest flags — oauth/iap/social routers mount
           even with db=null and then 503 every call, so config used
           to advertise oauth:true/iap:true/social:true while auth
           was down. All four now require a live store. */
        auth: !!routers.auth && !!db,
        oauth: !!routers.oauth && !!db,
        iap: !!routers.iap && !!db,
        social: !!routers.social && !!db,
        db: dbStatus(),
        matchmaking: { queue: true, guestQueueToken: true,
          queueTimeoutMs: config.queueTimeoutMs,
          roomInviteTtlMs: config.roomInviteTtlMs,
          persisted: !!(db &&
            typeof db.listQueueEntries === "function") },
        spectate: { delayMs: config.spectateDelayMs },
        ranking: { season: true, tiers: true },
        replay: { history: true },
        sheriffEnabled: true,
      });
      return;
    }
    if (url.pathname === "/api/matchmaking/queues") {
      if (req.method !== "GET") { sendJson(res, 405, { error: "method_not_allowed" }); return; }
      const queuesRetry = queuesLimiter(clientIp(config, req));
      if (queuesRetry) {
        res.setHeader("Retry-After", String(queuesRetry));
        sendJson(res, 429, { error: "rate_limited",
          retryAfterSec: queuesRetry });
        return;
      }
      sendJson(res, 200, { ok: true, queues: rooms.queueCounts(),
        timeoutMs: config.queueTimeoutMs,
        note: "真人排隊人數（queued 只計在線連接；waitingReconnect " +
          "係重啟後等重連認領，唔計入湊局）；湊齊板子人數先自動開房，" +
          "唔用 Bot 湊數" });
      return;
    }
    if (url.pathname === "/api/reports") {
      if (req.method !== "POST") { sendJson(res, 405, { error: "method_not_allowed" }); return; }
      const retryAfterSec = reportLimiter(clientIp(config, req));
      if (retryAfterSec) {
        res.setHeader("Retry-After", String(retryAfterSec));
        sendJson(res, 429, { error: "rate_limited", retryAfterSec });
        return;
      }
      if (!db || typeof db.createReport !== "function") {
        sendJson(res, 503, { error: "reports_unavailable" });
        return;
      }
      let body;
      try { body = await readBody(req, 16 * 1024); }
      catch (e) { sendJson(res, 413, { error: "body_too_large" }); return; }
      const v = validateReport(body);
      if (v.error) {
        sendJson(res, 400, v.field ? { error: v.error, field: v.field } : { error: v.error });
        return;
      }
      try {
        const rec = db.createReport(v.report);
        sendJson(res, 201, { ok: true, id: rec.id, status: rec.status });
      } catch (e) {
        console.error("[server] createReport failed:", e.message);
        sendJson(res, 500, { error: "server_error" });
      }
      return;
    }
    if (url.pathname === "/api/ranking") {
      if (req.method !== "GET") { sendJson(res, 405, { error: "method_not_allowed" }); return; }
      if (!db || typeof db.listRanking !== "function") {
        sendJson(res, 503, { error: "ranking_unavailable" });
        return;
      }
      const limit = Math.max(1, Math.min(100,
        Math.floor(Number(url.searchParams.get("limit"))) || 50));
      /* Batch 6C season: all (default) | current | YYYY-MM (HKT
         calendar month of server settlement). Season rows are
         server records only — cloud history never enters a season. */
      const seasonParam = String(
        url.searchParams.get("season") || "all").trim().toLowerCase();
      let season = null;
      if (seasonParam === "current") {
        season = require("./db").currentSeason();
      } else if (seasonParam !== "all") {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(seasonParam)) {
          sendJson(res, 400, { error: "bad_season",
            message: "season must be all, current or YYYY-MM" });
          return;
        }
        season = seasonParam;
      }
      const rankingRetry = rankingLimiter(clientIp(config, req));
      if (rankingRetry) {
        res.setHeader("Retry-After", String(rankingRetry));
        sendJson(res, 429, { error: "rate_limited",
          retryAfterSec: rankingRetry });
        return;
      }
      try {
        /* Optional auth: a logged-in registered player also gets
           their own rank (me), so the client never has to guess
           which same-name row is theirs. Public rows stay id-free. */
        let me = null;
        try {
          const authUser = await require("./auth")
            .authenticate(req, { db, config });
          if (authUser && authUser.provider !== "guest" &&
              typeof db.rankingForUser === "function") {
            me = db.rankingForUser(authUser.id, { season });
          }
        } catch (e) { me = null; }
        /* ninefix78-C: cache the top-100 per season and slice the
           requested limit from it — limit is no longer part of the
           cache key, so rotating limit cannot force a rescan. */
        const cacheKey = season || "all";
        const cached = rankingCache.get(cacheKey);
        let topRows;
        if (cached && Date.now() - cached.at < 10000) {
          topRows = cached.rows;
        } else {
          topRows = db.listRanking(100, { season });
          rankingCache.set(cacheKey, { at: Date.now(), rows: topRows });
          if (rankingCache.size > 64) rankingCache.clear();
        }
        const rawRows = topRows.slice(0, limit);
        const rows = rawRows.map((r, i) => ({
          rank: i + 1, name: r.name, games: r.games, wins: r.wins,
          winRate: r.winRate, score: r.score, source: r.source,
          tier: r.tier || null, tierMin: r.tierMin,
          nextTier: r.nextTier || null, nextAt: r.nextAt,
        }));
        const sources = new Set(rows.map((r) => r.source));
        sendJson(res, 200, { ok: true, ranking: rows, me,
          season: season || "all",
          currentSeason: require("./db").currentSeason(),
          source: sources.size > 1 ? "mixed"
            : (rows.length ? rows[0].source : "server"),
          note: season
            ? "賽季 " + season + "（香港時間月份）：只計伺服器逐局" +
              "結算記錄，段位由天梯分推導（3 場先定級）"
            : "優先用伺服器逐局結算記錄（source=server）；" +
              "未有伺服器記錄嘅玩家先用舊雲存檔歷史" +
              "（source=cloud-save-history，最近20局，client上報）；" +
              "段位由天梯分推導（3 場先定級）" });
      } catch (e) {
        console.error("[server] listRanking failed:", e.message);
        sendJson(res, 500, { error: "server_error" });
      }
      return;
    }
    /* Batch 6C replay: own finished matches from server settlement
       records. Registered account required; detail participant-only
       (a match you did not play returns 404, same as missing). */
    const matchDetail = /^\/api\/matches\/([^/]+)$/.exec(url.pathname);
    if (url.pathname === "/api/matches/history" || matchDetail) {
      if (req.method !== "GET") { sendJson(res, 405, { error: "method_not_allowed" }); return; }
      if (!db || typeof db.listMatchHistory !== "function") {
        sendJson(res, 503, { error: "history_unavailable" });
        return;
      }
      let authUser = null;
      try {
        authUser = await require("./auth").authenticate(req, { db, config });
      } catch (e) { authUser = null; }
      if (!authUser) {
        sendJson(res, 401, { error: "unauthorized",
          message: "login required" });
        return;
      }
      if (authUser.provider === "guest") {
        sendJson(res, 403, { error: "guest_not_allowed",
          message: "registered account required for match history" });
        return;
      }
      const historyRetry = historyLimiter(authUser.id); /* ninefix95-C */
      if (historyRetry) {
        res.setHeader("Retry-After", String(historyRetry));
        sendJson(res, 429, { error: "rate_limited",
          retryAfterSec: historyRetry });
        return;
      }
      try {
        if (url.pathname === "/api/matches/history") {
          const limit = Math.max(1, Math.min(100,
            Math.floor(Number(url.searchParams.get("limit"))) || 20));
          sendJson(res, 200, { ok: true,
            matches: db.listMatchHistory(authUser.id, limit),
            note: "伺服器逐局結算記錄（真人房）；未有記錄即係未打過" +
              "已結算真人局，唔會顯示假回放" });
        } else {
          let id;
          try { id = decodeURIComponent(matchDetail[1]); }
          catch (e) { sendJson(res, 400, { error: "bad_id" }); return; }
          const match = typeof db.getMatchDetail === "function"
            ? db.getMatchDetail(authUser.id, id) : null;
          if (!match) {
            sendJson(res, 404, { error: "match_not_found",
              message: "no such match in your history" });
            return;
          }
          sendJson(res, 200, { ok: true, match });
        }
      } catch (e) {
        console.error("[server] match history failed:", e.message);
        sendJson(res, 500, { error: "server_error" });
      }
      return;
    }
    const adminReportMatch = /^\/api\/admin\/reports\/([^/]+)$/.exec(url.pathname);
    if (adminReportMatch) {
      if (req.method !== "PATCH") { sendJson(res, 405, { error: "method_not_allowed" }); return; }
      if (!config.adminKey) { sendJson(res, 503, { error: "admin_disabled" }); return; }
      const adminIp = clientIp(config, req);
      const adminRetry = adminRetryAfter(adminIp);
      if (adminRetry) {
        res.setHeader("Retry-After", String(adminRetry));
        sendJson(res, 429, { error: "rate_limited", retryAfterSec: adminRetry });
        return;
      }
      if (!adminKeyMatches(config, req)) {
        adminFail(adminIp);
        sendJson(res, 401, { error: "unauthorized" }); return;
      }
      if (!db || typeof db.updateReportStatus !== "function") {
        sendJson(res, 503, { error: "reports_unavailable" });
        return;
      }
      let body;
      try { body = await readBody(req, 4 * 1024); }
      catch (e) { sendJson(res, 413, { error: "body_too_large" }); return; }
      if (!body || !REPORT_STATUSES.includes(body.status)) {
        sendJson(res, 400, { error: "invalid_status", field: "status" });
        return;
      }
      let id;
      try { id = decodeURIComponent(adminReportMatch[1]); }
      catch (e) { sendJson(res, 400, { error: "bad_id" }); return; }
      try {
        const rec = db.updateReportStatus(id, body.status);
        if (!rec) { sendJson(res, 404, { error: "not_found" }); return; }
        sendJson(res, 200, { ok: true, report: rec });
      } catch (e) {
        console.error("[server] updateReportStatus failed:", e.message);
        sendJson(res, 500, { error: "server_error" });
      }
      return;
    }
    if (url.pathname === "/api/admin/reports") {
      /* Minimal admin endpoint. Disabled unless ADMIN_KEY is set in
         the host env (Leung sets it in Render; never via chat/code). */
      if (req.method !== "GET") { sendJson(res, 405, { error: "method_not_allowed" }); return; }
      if (!config.adminKey) { sendJson(res, 503, { error: "admin_disabled" }); return; }
      const adminIp = clientIp(config, req);
      const adminRetry = adminRetryAfter(adminIp);
      if (adminRetry) {
        res.setHeader("Retry-After", String(adminRetry));
        sendJson(res, 429, { error: "rate_limited", retryAfterSec: adminRetry });
        return;
      }
      if (!adminKeyMatches(config, req)) {
        adminFail(adminIp);
        sendJson(res, 401, { error: "unauthorized" }); return;
      }
      if (!db || typeof db.listReports !== "function") {
        sendJson(res, 503, { error: "reports_unavailable" });
        return;
      }
      const limit = Math.max(1, Math.min(200,
        Math.floor(Number(url.searchParams.get("limit"))) || 50));
      try {
        sendJson(res, 200, { ok: true, reports: db.listReports(limit) });
      } catch (e) {
        console.error("[server] listReports failed:", e.message);
        sendJson(res, 500, { error: "server_error" });
      }
      return;
    }
    // oauth first: it owns /api/auth/providers
    for (const name of ["oauth", "auth", "iap", "social"]) {
      const router = routers[name];
      if (!router) continue;
      try {
        if (await router(req, res, url)) return;
      } catch (e) {
        console.error("[server] " + name + " router error:", e.message);
        if (!res.headersSent) sendJson(res, 500, { error: "server_error" });
        return;
      }
    }
    if (serveStatic(config, req, res, url)) return;
    sendJson(res, 404, { error: "not_found" });
  });

  /* ninefix64-D: slow-loris bounds (Node defaults are minutes-long;
     bodies here are small JSON). */
  server.headersTimeout = 30000;
  server.requestTimeout = 120000;
  const allConns = new Set();
  /* ninefix64-D: connection flood bound. Idle sockets that keep
     ponging were unlimited (heartbeat only reaps dead ones); each
     holds buffers + presence/queue slots. Generous caps: a venue
     NAT full of players stays well under the per-IP limit. */
  const wsMaxConns = Number(config.wsMaxConns) > 0
    ? Math.floor(Number(config.wsMaxConns)) : 5000;
  const wsMaxPerIp = Number(config.wsMaxPerIp) > 0
    ? Math.floor(Number(config.wsMaxPerIp)) : 200;
  const connsPerIp = new Map();
  attachWebSocket(server, "/ws", (conn, req) => {
    const ip = clientIp(config, req);
    if (allConns.size >= wsMaxConns ||
        (connsPerIp.get(ip) || 0) >= wsMaxPerIp) {
      try { conn.close(1013); } catch (e) {}
      return;
    }
    connsPerIp.set(ip, (connsPerIp.get(ip) || 0) + 1);
    conn.on("close", () => {
      const n = (connsPerIp.get(ip) || 1) - 1;
      if (n > 0) connsPerIp.set(ip, n); else connsPerIp.delete(ip);
    });
    allConns.add(conn);
    conn.on("close", () => allConns.delete(conn));
    /* Prefer Cloudflare-minted ICE (2h TTL, cached; see
       cloudflare-turn.js); legacy Metered ice is the fallback and also
       wins if minting takes >3s, so join never hangs on the relay
       provider. The facade withholds iceServers from welcome and
       injects them into room_joined only (TURN narrowing), and
       intercepts kick_player — rooms.js itself is unchanged. */
    const legacy = () => ({ iceServers: ice, turn: turnConfigured(config) });
    /* ninefix70-C: buffer frames that arrive while TURN credentials
       are still minting. server-client.js sends auto-rejoin /
       create_room immediately on socket open, but handleConnection
       (the only message listener) ran after the mint race (up to
       3s on a cache miss / restart) — those first frames were
       emitted to nobody and silently lost, so the player sat in a
       connected-but-roomless socket with no error. Buffer (bounded)
       and replay in order once rooms is attached; a conn that
       closes during the mint is never attached at all. */
    const early = [];
    let earlyBytes = 0;
    let earlyClosed = false;
    const onEarly = (text) => {
      /* ninefix72-C: bound buffered BYTES, not just frame count.
         The count-only cap (100) let one conn pin 100 x 1 MiB
         (MAX_PAYLOAD) of strings for the whole mint window, and
         200 conns/IP could multiply that into an OOM. Legit first
         frames (presence_hello / create_room / reconnect /
         queue_*) are a few KB even with an authToken; 256 KiB
         total is generous headroom. */
      earlyBytes += Buffer.byteLength(text, "utf8");
      if (early.length >= 100 || earlyBytes > 256 * 1024) {
        try { conn.terminate(); } catch (e) {} return;
      }
      early.push(text);
    };
    const onEarlyClose = () => { /* ninefix72-C: drop buffered bytes */
      earlyClosed = true; early.length = 0; earlyBytes = 0; };
    conn.on("message", onEarly);
    conn.on("close", onEarlyClose);
    const attach = (iceServersList) => {
      conn.removeListener("message", onEarly);
      conn.removeListener("close", onEarlyClose);
      if (earlyClosed || conn.closed) return;
      rooms.handleConnection(
        wrapConnForRooms(conn, iceServersList, rooms,
          config.spectateDelayMs, clientIp(config, req)), iceServersList);
      for (const text of early) conn.emit("message", text);
      early.length = 0;
    };
    Promise.race([
      cfTurn.getIceServers(legacy),
      new Promise((r) => setTimeout(() => r(legacy()), 3000)),
    ]).then((r) => attach(r.iceServers))
      .catch(() => attach(ice));
  });

  // Heartbeat: drop dead sockets so bot takeover can kick in.
  const heartbeat = setInterval(() => {
    /* ninefix63-D: ping every socket (players, spectators and idle
       pre-join conns), not only seated players — dead spectator/idle
       sockets otherwise leak forever. Facade isAlive delegates to
       the raw conn, so both views stay in sync. */
    for (const conn of allConns) {
      if (conn.isAlive === false) {
        /* ninefix68-C: terminate, not close — close() only ends our
           side and waits for the peer's FIN, so a client that stops
           ponging but holds TCP open kept the FD while allConns /
           connsPerIp already forgot it (cap bypass + FD leak). */
        try { conn.terminate(); } catch (e) {}
        continue;
      }
      conn.isAlive = false;
      conn.ping();
    }
  }, 30000);
  if (heartbeat.unref) heartbeat.unref();

  /* reports-retention: clean once at boot, then daily. Guarded so
     a degraded DB (db null) or a cleanup error never blocks boot. */
  const runRetention = () => {
    try { runReportRetention(db); }
    catch (e) {
      console.error("[server] report retention failed:", e.message);
    }
  };
  runRetention();
  const retentionTimer = setInterval(runRetention,
    REPORT_RETENTION_INTERVAL_MS);
  if (retentionTimer.unref) retentionTimer.unref();

  return {
    server, config, rooms, ctx,
    listen(port, host) {
      return new Promise((resolve, reject) => {
        /* ninefix68-C: an EADDRINUSE used to leave this promise
           pending forever (and crash via unhandled error event). */
        const onError = (e) => reject(e);
        server.once("error", onError);
        server.listen(port === undefined ? config.port : port,
          host || config.host, () => {
            server.removeListener("error", onError);
            resolve(server.address());
          });
      });
    },
    close() {
      clearInterval(heartbeat);
      clearInterval(retentionTimer);
      for (const conn of allConns) conn.terminate();
      rooms.dispose();
      return new Promise((resolve) => {
        server.close(() => resolve());
        /* ninefix68-C: server.close waits for keep-alive HTTP
           sockets; drop idle ones so shutdown cannot hang. */
        if (server.closeIdleConnections) server.closeIdleConnections();
      });
    },
  };
}

if (require.main === module) {
  const app = createServer();
  app.listen().then((addr) => {
    console.log("[hk-werewolf] listening on " + addr.address + ":" + addr.port +
      " (ws /ws, health /health, config /api/config)");
    if (!turnConfigured(app.config)) {
      console.log("[hk-werewolf] TURN not configured: voice uses public STUN only " +
        "(set TURN_URLS/TURN_USERNAME/TURN_CREDENTIAL for strict NATs)");
    }
  });
}

module.exports = { createServer, loadConfig, iceServers, turnConfigured,
  clientIp, wrapConnForRooms, /* ninefix65-C: test surface */
  sendJson, readBody, REPORT_REASONS, REPORT_STATUSES, validateReport,
  /* reports-retention: test surface */
  reportRetentionCutoff, runReportRetention };
