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
   Optional sibling routers (other groups), mounted when present:
     require('./auth').createAuthRouter(ctx)
     require('./oauth').createOAuthRouter(ctx)
     require('./iap').createIapRouter(ctx)
   each async (req,res,url)=>bool handled; ctx={config,sendJson,readBody,db}
   db = require('./db').getDb() when available, else null. */
const http = require("http");
const fs = require("fs");
const path = require("path");
const { attachWebSocket } = require("./ws");
const { RoomManager } = require("./rooms");
const { DECKS } = require("./game-engine");
const cfTurn = require("./cloudflare-turn");

function loadConfig(env) {
  env = env || process.env;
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
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  });
  res.end(body);
}

function readBody(req, limit) {
  limit = limit || 1024 * 1024;
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) { reject(new Error("body_too_large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text) return resolve({});
      try { resolve(JSON.parse(text)); } catch (e) { resolve({ _raw: text }); }
    });
    req.on("error", reject);
  });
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
  let rel = decodeURIComponent(url.pathname);
  if (rel === "/") rel = "/index.html";
  const file = path.normalize(path.join(config.staticDir, rel));
  if (!file.startsWith(path.normalize(config.staticDir))) return false; // traversal guard
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) { sendJson(res, 404, { error: "not_found" }); return; }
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
  let db = null;
  try { db = require("./db").getDb(); } catch (e) { db = null; }
  const ctx = { config, sendJson, readBody, db };
  const routers = {
    auth: optionalRouter("auth", "createAuthRouter", ctx),
    oauth: optionalRouter("oauth", "createOAuthRouter", ctx),
    iap: optionalRouter("iap", "createIapRouter", ctx),
  };
  const rooms = new RoomManager({ phaseTimeoutMs: config.phaseTimeoutMs, rnd: options.rnd });
  const ice = iceServers(config);

  const server = http.createServer(async (req, res) => {
    let url;
    try { url = new URL(req.url, "http://localhost"); }
    catch (e) { sendJson(res, 400, { error: "bad_url" }); return; }
    if (req.method === "OPTIONS") { sendJson(res, 204, {}); return; }
    if (url.pathname === "/health") {
      sendJson(res, 200, { ok: true, service: "hk-werewolf-server",
        rooms: rooms.rooms.size, uptimeSec: Math.round(process.uptime()) });
      return;
    }
    if (url.pathname === "/api/config") {
      sendJson(res, 200, {
        multiplayer: true,
        voice: true,
        voiceMode: "webrtc-mesh",
        turnConfigured: turnConfigured(config),
        /* iceServers (with TURN credential) only via WS welcome to joined
           clients — never in this public config, or anyone could scrape
           and abuse the relay quota. */
        boards: Object.keys(DECKS),
        auth: !!routers.auth,
        oauth: !!routers.oauth,
        iap: !!routers.iap,
        sheriffEnabled: false,
      });
      return;
    }
    // oauth first: it owns /api/auth/providers
    for (const name of ["oauth", "auth", "iap"]) {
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

  const allConns = new Set();
  attachWebSocket(server, "/ws", (conn) => {
    allConns.add(conn);
    conn.on("close", () => allConns.delete(conn));
    /* Prefer Cloudflare-minted ICE (cached 12h); legacy Metered ice is
       the fallback and also wins if minting takes >3s, so join never
       hangs on the relay provider. */
    const legacy = () => ({ iceServers: ice, turn: turnConfigured(config) });
    Promise.race([
      cfTurn.getIceServers(legacy),
      new Promise((r) => setTimeout(() => r(legacy()), 3000)),
    ]).then((r) => rooms.handleConnection(conn, r.iceServers))
      .catch(() => rooms.handleConnection(conn, ice));
  });

  // Heartbeat: drop dead sockets so bot takeover can kick in.
  const heartbeat = setInterval(() => {
    for (const room of rooms.rooms.values()) {
      for (const p of room.players) {
        if (!p.conn) continue;
        if (p.conn.isAlive === false) { try { p.conn.close(1001); } catch (e) {} continue; }
        p.conn.isAlive = false;
        p.conn.ping();
      }
    }
  }, 30000);
  if (heartbeat.unref) heartbeat.unref();

  return {
    server, config, rooms, ctx,
    listen(port, host) {
      return new Promise((resolve) => {
        server.listen(port === undefined ? config.port : port,
          host || config.host, () => resolve(server.address()));
      });
    },
    close() {
      clearInterval(heartbeat);
      for (const conn of allConns) conn.terminate();
      rooms.dispose();
      return new Promise((resolve) => server.close(() => resolve()));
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

module.exports = { createServer, loadConfig, iceServers, turnConfigured, sendJson, readBody };
