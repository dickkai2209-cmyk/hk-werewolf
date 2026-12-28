'use strict';
/**
 * HK Werewolf — Apple / Google OAuth (Group C, server phase).
 *
 * Zero dependencies: Node built-ins + global fetch only.
 *
 * Router contract (Group A mounts this):
 *   const { createOAuthRouter } = require('./oauth');
 *   const oauth = createOAuthRouter(ctx);        // ctx = {config, sendJson, readBody, db}
 *   if (await oauth(req, res, url)) return;      // true = handled, false = not our path
 * `url` is a WHATWG URL. sendJson is called as sendJson(res, status, body).
 * readBody(req) may return a parsed object or a raw string (JSON or
 * application/x-www-form-urlencoded — Apple form_post needs the latter);
 * if readBody is absent the request stream is read directly.
 *
 * Config is read from ctx.config / ctx.config.env / ctx.env / process.env
 * (canonical env names below; camelCase aliases also accepted):
 *   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI
 *   APPLE_CLIENT_ID   (Services ID, web flow)
 *   APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY (p8 contents, \n-escaped ok)
 *   APPLE_REDIRECT_URI, APPLE_BUNDLE_ID (native iOS audience)
 *   CLIENT_URL        (web success redirect target; token goes in #fragment)
 *   JWT_SECRET        (only for the fallback signer, see below)
 *
 * Endpoints:
 *   GET  /api/auth/providers     honest enabled flags (+ missing env names)
 *        Aliases GET /api/oauth/providers and GET /auth/providers serve the
 *        same payload: Group B's auth router currently claims the whole
 *        /api/auth/* prefix and 404s unknown paths before this router runs
 *        (index.js order auth -> oauth), so until Group A/B reorder or add
 *        a pass-through, clients should use an alias.
 *   POST /api/auth/oauth-link-code  auth -> one-time code binding the
 *        CURRENT account (guest or registered) to the next OAuth login,
 *        so Apple/Google sign-in upgrades that same user id instead of
 *        opening a new account (apple-link 2026-12-28). Web flow passes
 *        ?link=<code> to /auth/google|apple; native Apple sends the
 *        current account's Bearer token on POST /auth/apple.
 *   GET  /auth/google            302 to Google consent
 *   GET  /auth/google/callback   code exchange + id_token verification
 *   GET  /auth/apple             302 to Apple consent (web, form_post)
 *   POST /auth/apple             native Sign in with Apple {identityToken}
 *   GET|POST /auth/apple/callback  form_post (POST) or query (GET) code exchange
 *
 * Disabled provider => 503 {error:'provider_not_configured', provider, missing:[...]}.
 * There is deliberately NO fake / demo login path.
 *
 * Token issuing: require('./auth').signToken(payload, secret) (Group B) with
 * the secret from auth.resolveSecret(ctx.config), so OAuth tokens verify in
 * Group B's own routes (and theirs verify here / in iap.js via
 * auth.authenticate). ctx.signToken / ctx.auth.signToken injection overrides
 * for tests. Without auth.js, a built-in HS256 signer keyed by JWT_SECRET
 * (AUTH_SECRET / SESSION_SECRET also accepted) is used; with neither, login
 * fails 503 auth_not_configured rather than minting an unverifiable token.
 * Note Group B resolveSecret has a DEV fallback when JWT_SECRET is unset —
 * JWT_SECRET must be set in production (auth.js warns).
 *
 * id_token verification depth (honest):
 *   Google — RS256 signature verified against Google's JWKS
 *     (https://www.googleapis.com/oauth2/v3/certs, kid-selected, cached 1h,
 *     refetched once on unknown kid), plus iss / aud / exp / nonce checks.
 *     Only if the JWKS fetch itself fails (network) do we fall back to
 *     Google's tokeninfo endpoint, which validates server-side; a bad
 *     signature never falls back.
 *   Apple — same JWKS approach against https://appleid.apple.com/auth/keys,
 *     iss https://appleid.apple.com, aud = APPLE_BUNDLE_ID (native) and/or
 *     APPLE_CLIENT_ID (web). Apple publishes no tokeninfo equivalent.
 *   Not done: certificate-chain / x5c validation (not applicable to these
 *   JWKS id_tokens) and revocation checks. Google refresh tokens are not
 *   requested (access_type=online).
 *
 * Apple refresh token + account-deletion revoke (apple-revoke
 * 2026-12-28, App Store requirement): the web code exchange returns a
 * refresh token; the native flow exchanges the client's
 * authorizationCode for one when the client sends it. It is stored
 * AES-256-GCM-encrypted on the user row (users.appleRefreshTokenEnc,
 * AAD = user id; key = HKDF of APPLE_REFRESH_TOKEN_KEY when set,
 * else of the resolved JWT secret — rotating that secret makes old
 * ciphertext undecryptable, revoke then logs and deletion proceeds).
 * DELETE /api/auth/account calls revokeAppleRefreshToken() before
 * deleting: POST https://appleid.apple.com/auth/revoke, best-effort
 * with timeout — failure is logged (never the token) and never
 * blocks deletion. Accounts with no stored token (signed in before
 * this shipped, or native client sent no authorizationCode) revoke
 * as a logged no-op until the next Apple sign-in stores one.
 *
 * Account linking: users are matched by verified email via
 * ctx.db.getUserByEmail, created via ctx.db.createUser({...}) when absent.
 * An unverified email claim is rejected, never linked. Apple native tokens
 * without an email claim create a provider-only user (email:null; if the db
 * insists on an email, a clearly-invalid apple+<sub>@users.invalid address
 * is used so it can never collide with a real mailbox).
 */

const crypto = require('node:crypto');
const net = require('node:net'); /* ninefix66-C: XFF validation parity */

/* ------------------------------------------------------------------ utils */

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v) && !Buffer.isBuffer(v);
}

function camelOf(envName) {
  return envName.toLowerCase().replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
}

/** Read a config value from ctx.config / ctx.config.env / ctx.env / process.env. */
function cfg(ctx, envName, ...aliases) {
  const keys = [envName, camelOf(envName), ...aliases];
  const sources = [];
  if (ctx) {
    if (isPlainObject(ctx.config)) { sources.push(ctx.config); if (isPlainObject(ctx.config.env)) sources.push(ctx.config.env); }
    if (isPlainObject(ctx.env)) sources.push(ctx.env);
    sources.push(ctx);
  }
  sources.push(process.env);
  for (const src of sources) {
    for (const k of keys) {
      const v = src[k];
      if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
    }
  }
  return null;
}

function nowMs(ctx) {
  if (ctx && typeof ctx.now === 'function') return ctx.now();
  if (ctx && typeof ctx.now === 'number') return ctx.now;
  return Date.now();
}

/* ninefix64-D: provider fetches must time out — a hung JWKS/token
   endpoint otherwise hangs the login request (and every retry)
   forever. Tests injecting ctx.fetch may ignore the signal. */
function fetchTimeoutSignal(ms) {
  try {
    return typeof AbortSignal !== 'undefined' && AbortSignal.timeout
      ? AbortSignal.timeout(ms || 8000) : undefined;
  } catch { return undefined; }
}

function fetchImpl(ctx) {
  if (ctx && typeof ctx.fetch === 'function') return ctx.fetch;
  return globalThis.fetch;
}

function httpError(status, code, extra = {}) {
  const err = new Error(code);
  err.status = status;
  err.code = code;
  err.extra = extra;
  return err;
}

function sendJson(ctx, res, status, body) {
  if (ctx && typeof ctx.sendJson === 'function') {
    ctx.sendJson(res, status, body);
    return;
  }
  const text = JSON.stringify(body);
  if (typeof res.writeHead === 'function') {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  } else {
    res.statusCode = status;
    if (typeof res.setHeader === 'function') res.setHeader('Content-Type', 'application/json; charset=utf-8');
  }
  res.end(text);
}

function redirect(res, location) {
  if (typeof res.writeHead === 'function') {
    res.writeHead(302, { Location: location });
    res.end();
  } else if (typeof res.redirect === 'function') {
    res.redirect(302, location);
  } else {
    res.statusCode = 302;
    if (typeof res.setHeader === 'function') res.setHeader('Location', location);
    res.end();
  }
}

function normalizeBody(raw) {
  if (raw === undefined || raw === null) return {};
  if (Buffer.isBuffer(raw)) raw = raw.toString('utf8');
  if (isPlainObject(raw)) {
    // Group A's readBody returns {_raw: text} for non-JSON bodies (Apple
    // form_post); some helpers wrap as {body: ...}. Our endpoints never take
    // a lone `_raw`/`body` field, so unwrapping those shapes is safe.
    if (Object.keys(raw).length === 1 && '_raw' in raw) return normalizeBody(raw._raw);
    if (Object.keys(raw).length === 1 && 'body' in raw) return normalizeBody(raw.body);
    return raw;
  }
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return {};
    try {
      const parsed = JSON.parse(text);
      return isPlainObject(parsed) ? parsed : { value: parsed };
    } catch { /* fall through to form encoding */ }
    const out = {};
    for (const [k, v] of new URLSearchParams(text)) out[k] = v;
    return out;
  }
  return {};
}

async function readBody(ctx, req) {
  if (req && req.body !== undefined) return normalizeBody(req.body);
  if (req && req.rawBody !== undefined) return normalizeBody(req.rawBody);
  if (ctx && typeof ctx.readBody === 'function') return normalizeBody(await ctx.readBody(req));
  if (req && typeof req[Symbol.asyncIterator] === 'function') {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 1024 * 1024) throw httpError(413, 'body_too_large');
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return normalizeBody(Buffer.concat(chunks).toString('utf8'));
  }
  return {};
}

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

function decodeJwtPart(part) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

function decodeJwt(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw httpError(401, 'invalid_token', { reason: 'malformed' });
  try {
    const header = decodeJwtPart(parts[0]);
    const payload = decodeJwtPart(parts[1]);
    /* ninefix66-C: JSON null/array header or payload crashed
       callers on header.alg / payload.iss (500, not 401). */
    if (!isPlainObject(header) || !isPlainObject(payload)) {
      throw httpError(401, 'invalid_token', { reason: 'malformed' });
    }
    return {
      header,
      payload,
      signingInput: `${parts[0]}.${parts[1]}`,
      signature: Buffer.from(parts[2], 'base64url'),
    };
  } catch (err) {
    if (err && err.code === 'invalid_token') throw err;
    throw httpError(401, 'invalid_token', { reason: 'malformed' });
  }
}

/* ------------------------------------------------------- fallback HS256 JWT */

function jwtSecret(ctx) {
  return cfg(ctx, 'JWT_SECRET', 'AUTH_SECRET', 'SESSION_SECRET', 'tokenSecret');
}

function signHs256(payload, secret) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest();
  return `${header}.${body}.${b64url(sig)}`;
}

function verifyHs256(token, secret, ctx) {
  const { header, payload, signingInput, signature } = decodeJwt(token);
  if (header.alg !== 'HS256') throw httpError(401, 'invalid_token', { reason: 'alg' });
  const expected = crypto.createHmac('sha256', secret).update(signingInput).digest();
  if (signature.length !== expected.length || !crypto.timingSafeEqual(signature, expected)) {
    throw httpError(401, 'invalid_token', { reason: 'signature' });
  }
  checkExp(payload, ctx);
  return payload;
}

function checkExp(payload, ctx) {
  const nowSec = Math.floor(nowMs(ctx) / 1000);
  const skew = 60;
  /* ninefix64-D: a token with no numeric exp used to be accepted
     forever (replay). Provider id_tokens and our own HS256 tokens
     always carry exp. */
  if (!payload || typeof payload !== 'object' ||
      typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
    throw httpError(401, 'invalid_token', { reason: 'no_exp' });
  }
  if (nowSec > payload.exp + skew) {
    throw httpError(401, 'invalid_token', { reason: 'expired' });
  }
  if (typeof payload.nbf === 'number' && nowSec + skew < payload.nbf) {
    throw httpError(401, 'invalid_token', { reason: 'not_yet_valid' });
  }
}

/* ---------------------------------------------- Group B auth.js integration */

function loadGroupBAuth() {
  try {
    // Lazy: auth.js is Group B's file and may not exist yet at require time
    // of this module in a fresh checkout.
    return require('./auth');
  } catch {
    return null;
  }
}

function userIdOf(user) {
  if (!user || typeof user !== 'object') return null;
  const id = user.id ?? user.userId ?? user._id ?? user.uid ?? (user.user && (user.user.id ?? user.user.userId));
  return id === undefined || id === null ? null : id;
}

function publicUser(user, provider) {
  return {
    id: userIdOf(user),
    email: user.email || null,
    name: user.name || user.displayName || null,
    provider: provider || user.provider || user.authProvider || null,
    avatarUrl: user.avatarUrl || user.picture || null,
  };
}

function groupBSecret(ctx, groupB) {
  if (groupB && typeof groupB.resolveSecret === 'function') {
    return groupB.resolveSecret((ctx && ctx.config) || {});
  }
  return jwtSecret(ctx);
}

async function issueToken(ctx, user, provider) {
  const id = userIdOf(user);
  if (id === null) throw httpError(503, 'db_not_configured', { reason: 'createUser_returned_no_id' });
  const nowSec = Math.floor(nowMs(ctx) / 1000);
  const claims = {
    sub: String(id),
    userId: id,
    id,
    email: user.email || null,
    name: user.name || user.displayName || null,
    provider,
    iat: nowSec,
    exp: nowSec + 30 * 24 * 60 * 60,
  };
  const injected = (ctx && typeof ctx.signToken === 'function' && ctx.signToken)
    || (ctx && ctx.auth && typeof ctx.auth.signToken === 'function' && ctx.auth.signToken)
    || null;
  if (injected) {
    const out = await injected(claims, groupBSecret(ctx, loadGroupBAuth()));
    if (typeof out === 'string' && out) return out;
    if (out && typeof out.token === 'string' && out.token) return out.token;
    throw httpError(503, 'auth_not_configured', { reason: 'signToken_returned_no_token' });
  }
  const groupB = loadGroupBAuth();
  if (groupB && typeof groupB.signToken === 'function') {
    // Group B signature: signToken(payload, secret, options). Passing the
    // resolved secret is essential — without it tokens would not verify in
    // Group B's routes.
    return groupB.signToken(
      { sub: String(id), provider, email: user.email || null, name: user.name || user.displayName || null },
      groupBSecret(ctx, groupB),
    );
  }
  const secret = jwtSecret(ctx);
  if (!secret) throw httpError(503, 'auth_not_configured', { missing: ['JWT_SECRET'], reason: 'no_signToken_and_no_jwt_secret' });
  return signHs256(claims, secret);
}

/**
 * Verify a bearer token issued by issueToken / Group B.
 * Returns {userId, payload} or null. Used by iap.js.
 */
async function verifyAuthToken(ctx, token) {
  if (!token || typeof token !== 'string') return null;
  const injected = (ctx && typeof ctx.verifyToken === 'function' && ctx.verifyToken)
    || (ctx && ctx.auth && typeof ctx.auth.verifyToken === 'function' && ctx.auth.verifyToken)
    || null;
  let payload = null;
  if (injected) {
    try { payload = await injected(token, groupBSecret(ctx, loadGroupBAuth())); } catch { return null; }
    if (!payload) return null;
    if (payload === true) {
      try { payload = decodeJwt(token).payload; } catch { return null; }
    }
    if (typeof payload === 'string' || typeof payload === 'number') payload = { sub: payload };
    if (payload.user && typeof payload.user === 'object' && userIdOf(payload) === null) {
      payload = { ...payload, ...payload.user };
    }
    try {
      const decoded = decodeJwt(token).payload;
      if (typeof decoded.exp === 'number') checkExp(decoded, ctx);
    } catch (err) {
      if (err && err.code === 'invalid_token' && err.extra && err.extra.reason === 'expired') return null;
    }
  } else {
    const groupB = loadGroupBAuth();
    if (groupB && typeof groupB.verifyToken === 'function') {
      try { payload = groupB.verifyToken(token, groupBSecret(ctx, groupB)); } catch { return null; }
    } else {
      const secret = jwtSecret(ctx);
      if (!secret) return null;
      try { payload = verifyHs256(token, secret, ctx); } catch { return null; }
    }
  }
  const userId = payload.sub ?? payload.userId ?? payload.id ?? payload.uid ?? null;
  if (userId === null || userId === undefined || userId === '') return null;
  return { userId, payload };
}

function bearerToken(req) {
  const headers = (req && req.headers) || {};
  const raw = headers.authorization || headers.Authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(String(raw).trim());
  return m ? m[1].trim() : null;
}

async function requireAuth(ctx, req) {
  const token = bearerToken(req);
  if (!token) return null;
  const injected = ctx && (typeof ctx.verifyToken === 'function'
    || (ctx.auth && typeof ctx.auth.verifyToken === 'function'));
  if (!injected) {
    const groupB = loadGroupBAuth();
    // Group B authenticate also confirms the account still exists.
    if (groupB && typeof groupB.authenticate === 'function'
      && ctx && ctx.db && typeof ctx.db.getUserById === 'function') {
      const user = await groupB.authenticate(req, { db: ctx.db, config: ctx.config || {} });
      if (!user) return null;
      return { userId: userIdOf(user), payload: { sub: String(userIdOf(user)) }, user };
    }
  }
  return verifyAuthToken(ctx, token);
}

/* ---------------------------------------------------------- provider config */

function googleConfig(ctx) {
  const nested = (ctx && isPlainObject(ctx.config) && isPlainObject(ctx.config.google)) ? ctx.config.google : {};
  const clientId = cfg(ctx, 'GOOGLE_CLIENT_ID') || nested.clientId || null;
  const clientSecret = cfg(ctx, 'GOOGLE_CLIENT_SECRET') || nested.clientSecret || null;
  const redirectUri = cfg(ctx, 'GOOGLE_REDIRECT_URI') || nested.redirectUri || null;
  const missing = [];
  if (!clientId) missing.push('GOOGLE_CLIENT_ID');
  if (!clientSecret) missing.push('GOOGLE_CLIENT_SECRET');
  if (!redirectUri) missing.push('GOOGLE_REDIRECT_URI');
  return { clientId, clientSecret, redirectUri, missing, enabled: missing.length === 0 };
}

function appleConfig(ctx) {
  const nested = (ctx && isPlainObject(ctx.config) && isPlainObject(ctx.config.apple)) ? ctx.config.apple : {};
  const clientId = cfg(ctx, 'APPLE_CLIENT_ID') || nested.clientId || nested.servicesId || null;
  const teamId = cfg(ctx, 'APPLE_TEAM_ID') || nested.teamId || null;
  const keyId = cfg(ctx, 'APPLE_KEY_ID') || nested.keyId || null;
  const privateKey = cfg(ctx, 'APPLE_PRIVATE_KEY') || nested.privateKey || null;
  const redirectUri = cfg(ctx, 'APPLE_REDIRECT_URI') || nested.redirectUri || null;
  const bundleId = cfg(ctx, 'APPLE_BUNDLE_ID') || nested.bundleId || null;
  const webMissing = [];
  if (!clientId) webMissing.push('APPLE_CLIENT_ID');
  if (!teamId) webMissing.push('APPLE_TEAM_ID');
  if (!keyId) webMissing.push('APPLE_KEY_ID');
  if (!privateKey) webMissing.push('APPLE_PRIVATE_KEY');
  if (!redirectUri) webMissing.push('APPLE_REDIRECT_URI');
  // Native identity-token verification only needs an audience to check
  // against Apple JWKS — no secret involved.
  const nativeMissing = (bundleId || clientId) ? [] : ['APPLE_BUNDLE_ID|APPLE_CLIENT_ID'];
  return {
    clientId, teamId, keyId, privateKey, redirectUri, bundleId,
    webMissing, nativeMissing,
    webEnabled: webMissing.length === 0,
    nativeEnabled: nativeMissing.length === 0,
    enabled: webMissing.length === 0 || nativeMissing.length === 0,
    missing: webMissing,
  };
}

function clientUrl(ctx) {
  const nested = (ctx && isPlainObject(ctx.config)) ? ctx.config.clientUrl || ctx.config.CLIENT_URL : null;
  return cfg(ctx, 'CLIENT_URL') || nested || null;
}

function providersStatus(ctx) {
  const g = googleConfig(ctx);
  const a = appleConfig(ctx);
  return {
    google: { enabled: g.enabled, missing: g.missing },
    apple: {
      enabled: a.enabled,
      webEnabled: a.webEnabled,
      nativeEnabled: a.nativeEnabled,
      missing: a.webMissing,
      nativeMissing: a.nativeMissing,
    },
    clientUrlConfigured: Boolean(clientUrl(ctx)),
  };
}

function notConfigured(provider, missing) {
  return httpError(503, 'provider_not_configured', { provider, missing });
}

/* ------------------------------------------------------------------- state */

function signState(ctx, secret, data) {
  const payload = { ...data, n: crypto.randomBytes(16).toString('hex'), exp: Math.floor(nowMs(ctx) / 1000) + 600 };
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', secret).update(body).digest();
  return { state: `${body}.${b64url(sig)}`, nonce: payload.n };
}

function verifyState(ctx, secret, state) {
  if (!state || typeof state !== 'string') throw httpError(400, 'invalid_state');
  const stateParts = state.split('.'); /* ninefix64-D: exactly body.sig */
  if (stateParts.length !== 2) throw httpError(400, 'invalid_state');
  const [body, sigPart] = stateParts;
  if (!body || !sigPart) throw httpError(400, 'invalid_state');
  const expected = crypto.createHmac('sha256', secret).update(body).digest();
  const given = Buffer.from(sigPart, 'base64url');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    throw httpError(400, 'invalid_state');
  }
  let payload;
  try { payload = decodeJwtPart(body); } catch { throw httpError(400, 'invalid_state'); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      typeof payload.exp !== 'number') { /* ninefix64-D */
    throw httpError(400, 'invalid_state');
  }
  if (Math.floor(nowMs(ctx) / 1000) > payload.exp) {
    throw httpError(400, 'invalid_state', { reason: 'expired' });
  }
  return payload;
}

function sanitizeReturnTo(ctx, raw) {
  if (!raw || typeof raw !== 'string') return null;
  /* ninefix64-D: "/\evil.example" and control-char variants are
     treated as protocol-relative by browsers — the success redirect
     carries the session token in the fragment, so they must never
     become an open redirect. */
  if (/[\\\s\u0000-\u001f\u007f]/.test(raw)) return null;
  if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
  const base = clientUrl(ctx);
  if (base) {
    try {
      const target = new URL(raw);
      if (target.origin === new URL(base).origin) return target.toString();
    } catch { /* ignore */ }
  }
  return null;
}

function successRedirect(ctx, res, { token, provider, returnTo, linked }) {
  const base = returnTo || clientUrl(ctx);
  if (!base) return false;
  let target;
  try {
    target = new URL(base, clientUrl(ctx) || 'http://localhost');
  } catch { return false; }
  const isRelative = base.startsWith('/');
  target.hash = `token=${encodeURIComponent(token)}&provider=${encodeURIComponent(provider)}`
    + (linked ? '&linked=1' : '');
  redirect(res, isRelative ? `${target.pathname}${target.search}${target.hash}` : target.toString());
  return true;
}

/* apple-link: web-flow failures the player can act on (identity already
   bound to another account, link code expired, consent cancelled) go
   back to the login page with #auth_error=<code> instead of a raw JSON
   page. No token is issued and the current (guest) session on the
   device is untouched — the player is NOT silently switched into the
   other account or logged out. Only sanitized returnTo / CLIENT_URL
   are ever used, same open-redirect guard as successRedirect. */
function errorRedirect(ctx, res, { code, provider, returnTo }) {
  const base = returnTo || clientUrl(ctx);
  if (!base) return false;
  let target;
  try {
    target = new URL(base, clientUrl(ctx) || 'http://localhost');
  } catch { return false; }
  const isRelative = base.startsWith('/');
  target.hash = `auth_error=${encodeURIComponent(code)}`
    + (provider ? `&provider=${encodeURIComponent(provider)}` : '');
  redirect(res, isRelative ? `${target.pathname}${target.search}${target.hash}` : target.toString());
  return true;
}

/* ------------------------------------------------------------ JWKS verify */

const jwksCache = new Map(); // url -> {fetchedAt, keys}
const jwksForceAt = new Map(); // ninefix64-D: url -> last forced refetch ms
const jwksInflight = new Map(); /* ninefix68-C: url -> promise */

async function fetchJwks(ctx, url, force = false) {
  const cached = jwksCache.get(url);
  if (!force && cached && nowMs(ctx) - cached.fetchedAt < 60 * 60 * 1000) return cached.keys;
  /* ninefix68-C: dedupe concurrent fetches (cache expiry under a
     login burst fetched once per login), and serve the stale cache
     when a refresh fails — Apple has no tokeninfo fallback, so a
     JWKS blip used to fail every Apple login despite keys we
     already held. Forced (unknown-kid) refetches still fail loud
     so Google's tokeninfo fallback can run. */
  if (!force && jwksInflight.has(url)) return jwksInflight.get(url);
  const run = (async () => {
    let resp;
    try {
      resp = await fetchImpl(ctx)(url, { headers: { Accept: 'application/json' }, signal: fetchTimeoutSignal(8000) }); /* ninefix64-D */
    } catch (err) {
      if (!force && cached) return cached.keys;
      throw httpError(502, 'jwks_unavailable', { reason: String(err && err.message || err) });
    }
    if (!resp || !resp.ok) {
      if (!force && cached) return cached.keys;
      throw httpError(502, 'jwks_unavailable', { status: resp && resp.status });
    }
    let data = null;
    try { data = await resp.json(); } catch { data = null; }
    /* ninefix66-C: non-JSON JWKS body used to throw a bare SyntaxError
       (500, and Google's tokeninfo fallback never ran); an empty key
       set was cached for an hour, failing every login unknown_kid. */
    const keys = Array.isArray(data && data.keys) ? data.keys : [];
    if (!keys.length) {
      if (!force && cached) return cached.keys;
      throw httpError(502, 'jwks_unavailable', { reason: 'empty_jwks' });
    }
    jwksCache.set(url, { fetchedAt: nowMs(ctx), keys });
    return keys;
  })();
  if (!force) {
    jwksInflight.set(url, run);
    run.then(() => { if (jwksInflight.get(url) === run) jwksInflight.delete(url); },
             () => { if (jwksInflight.get(url) === run) jwksInflight.delete(url); });
  }
  return run;
}

async function verifyRs256Jwks(ctx, token, { jwksUrl, issuers, audiences, nonce }) {
  const { header, payload, signingInput, signature } = decodeJwt(token);
  if (header.alg !== 'RS256') throw httpError(401, 'invalid_token', { reason: 'alg' });
  if (!issuers.includes(payload.iss)) throw httpError(401, 'invalid_token', { reason: 'iss' });
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.some((a) => audiences.includes(a))) throw httpError(401, 'invalid_token', { reason: 'aud' });
  checkExp(payload, ctx);
  if (nonce && payload.nonce !== nonce) { /* ninefix64-D: missing nonce != match */
    throw httpError(401, 'invalid_token', { reason: 'nonce' });
  }
  let keys = await fetchJwks(ctx, jwksUrl);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    /* ninefix64-D: unknown-kid forced refetch at most once a minute
       per JWKS url — otherwise every forged token with a random kid
       makes us fetch Google/Apple (amplification + login DoS). */
    const lastForce = jwksForceAt.get(jwksUrl) || 0;
    if (nowMs(ctx) - lastForce >= 60000) {
      jwksForceAt.set(jwksUrl, nowMs(ctx));
      keys = await fetchJwks(ctx, jwksUrl, true); // key rotation
      jwk = keys.find((k) => k.kid === header.kid);
    }
  }
  if (!jwk) throw httpError(401, 'invalid_token', { reason: 'unknown_kid' });
  let ok = false;
  try {
    const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    ok = crypto.verify('sha256', Buffer.from(signingInput), key, signature);
  } catch {
    ok = false;
  }
  if (!ok) throw httpError(401, 'invalid_token', { reason: 'signature' });
  return payload;
}

async function verifyGoogleIdToken(ctx, idToken, clientId, nonce) {
  try {
    return await verifyRs256Jwks(ctx, idToken, {
      jwksUrl: 'https://www.googleapis.com/oauth2/v3/certs',
      issuers: ['https://accounts.google.com', 'accounts.google.com'],
      audiences: [clientId],
      nonce,
    });
  } catch (err) {
    if (!err || err.code !== 'jwks_unavailable') throw err;
    // JWKS unreachable: Google's tokeninfo validates the token server-side.
    // (A signature failure above never reaches this fallback.)
    let resp;
    try {
      resp = await fetchImpl(ctx)(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
        { signal: fetchTimeoutSignal(8000) }); /* ninefix66-C: was unbounded */
    } catch {
      throw err;
    }
    if (!resp || !resp.ok) throw httpError(401, 'invalid_token', { reason: 'tokeninfo_rejected' });
    let payload = null;
    try { payload = await resp.json(); } catch { payload = null; }
    /* ninefix66-C: non-JSON tokeninfo body was a bare SyntaxError. */
    if (!payload || typeof payload !== 'object') {
      throw httpError(401, 'invalid_token', { reason: 'tokeninfo_rejected' });
    }
    if (payload.aud !== clientId) throw httpError(401, 'invalid_token', { reason: 'aud' });
    if (!['https://accounts.google.com', 'accounts.google.com'].includes(payload.iss)) {
      throw httpError(401, 'invalid_token', { reason: 'iss' });
    }
    if (!payload.exp || Math.floor(nowMs(ctx) / 1000) > Number(payload.exp) + 60) { /* ninefix64-D */
      throw httpError(401, 'invalid_token', { reason: 'expired' });
    }
    if (nonce && payload.nonce !== nonce) { /* ninefix64-D: missing nonce != match */
      throw httpError(401, 'invalid_token', { reason: 'nonce' });
    }
    return payload;
  }
}

async function verifyAppleIdToken(ctx, idToken, audiences, nonce) {
  return verifyRs256Jwks(ctx, idToken, {
    jwksUrl: 'https://appleid.apple.com/auth/keys',
    issuers: ['https://appleid.apple.com'],
    audiences: audiences.filter(Boolean),
    nonce,
  });
}

/* -------------------------------------------------------------- user upsert */

function emailVerifiedFlag(v) {
  if (v === undefined || v === null) return null;
  if (v === true || v === 'true') return true;
  if (v === false || v === 'false') return false;
  return null;
}

/* Link the provider identity for future logins (e.g. Apple without
   an email claim) without clobbering an existing provider link or
   the account's original provider (email/guest password login must
   keep working). Best-effort: linking failure must not block login. */
async function linkExisting(db, existing, profile) {
  const patch = {};
  /* ninefix65-C: link as 'provider:sub' on an email account so
     getUserByProvider can find it later (raw sub + provider='email'
     was unfindable, splitting the account on email-less logins)
     and a sub from another provider can never collide.
     ninefix66-C: legacy raw-sub rows (pre-65C link) are migrated
     opportunistically — this login just proved, via the verified
     email match, that the raw sub belongs to THIS provider, so
     rewriting it to 'provider:sub' needs no guessing which
     provider an old row came from. */
  if (profile.providerId &&
      (!existing.providerId ||
       (existing.provider === 'email' &&
        existing.providerId === profile.providerId))) {
    patch.providerId = existing.provider === 'email'
      ? profile.provider + ':' + profile.providerId
      : profile.providerId;
  }
  if (!existing.name && profile.name) patch.name = profile.name;
  if (Object.keys(patch).length && typeof db.updateUser === 'function') {
    try {
      return await db.updateUser(userIdOf(existing), patch) || existing;
    } catch { /* keep existing */ }
  }
  return existing;
}

/* apple-link: shared profile normalisation for plain login and for
   binding to the current account. Only a positively verified, sane
   email may drive linking; anything else is dropped and the stable
   provider subject (sub) carries the identity — that is what makes
   Apple 'hide my email' (private relay) bind correctly. */
function normalizeOAuthProfile(profile) {
  const rawEmail = profile.email &&
      emailVerifiedFlag(profile.emailVerified) === true
    ? String(profile.email).trim().toLowerCase() : null;
  const email = rawEmail && rawEmail.length <= 254 &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : null;
  let name = profile.name || null;
  if (name) {
    name = [...String(name)
      .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ')
      .replace(/\s+/g, ' ').trim()].slice(0, 24).join('') || null;
  }
  return { email, name };
}

/* apple-link (Leung 2026-12-28): bind an Apple/Google identity onto
   the account the player is ALREADY on (guest or registered), same
   user id, save/history/guild untouched — never a silent new
   account, never a silent switch. Conflict rules, deliberately
   explicit:
   - identity already bound to a DIFFERENT account -> 409
     provider_already_linked; nothing is changed and no token for
     the other account is issued. The player keeps their current
     session; switching means logging out first, on purpose.
   - current account already holds a different provider identity
     (single providerId slot in the schema) -> 409
     already_linked_other_provider; the existing link is kept.
   - verified email belongs to another account -> the identity still
     binds by sub, the email is simply not copied over.
   - link target vanished (deleted mid-flow) -> 409
     link_account_not_found instead of silently creating an account. */
async function linkOAuthToUser(ctx, profile, linkUserId) {
  const db = ctx && ctx.db;
  if (!db || typeof db.getUserById !== 'function' ||
      typeof db.updateUser !== 'function' ||
      typeof db.getUserByProvider !== 'function') {
    throw httpError(503, 'db_not_configured',
      { missing: ['db.getUserById', 'db.updateUser', 'db.getUserByProvider'] });
  }
  if (!profile.providerId || typeof profile.providerId !== 'string') {
    throw httpError(401, 'invalid_token', { reason: 'no_sub' });
  }
  const { email, name } = normalizeOAuthProfile(profile);
  let holder = null;
  try { holder = await db.getUserByProvider(profile.provider, profile.providerId); }
  catch { holder = null; }
  if (holder && String(userIdOf(holder)) !== String(linkUserId)) {
    throw httpError(409, 'provider_already_linked', { provider: profile.provider });
  }
  const target = await db.getUserById(linkUserId);
  if (!target) {
    throw httpError(409, 'link_account_not_found', { provider: profile.provider });
  }
  if (holder) { /* already bound to this very account: plain login */
    return { user: await linkExisting(db, target, profile),
      created: false, linked: true, alreadyLinked: true };
  }
  const isGuest = target.provider === 'guest';
  const slotFree = isGuest || !target.providerId;
  if (!slotFree) {
    throw httpError(409, 'already_linked_other_provider',
      { provider: profile.provider });
  }
  const patch = {};
  if (isGuest) {
    /* Guest upgrade in place: same id, provider becomes apple/google.
       Keep the player's chosen guest name over the provider name. */
    patch.provider = profile.provider;
    patch.providerId = profile.providerId;
    if (email && typeof db.getUserByEmail === 'function') {
      const emailHolder = await db.getUserByEmail(email);
      if (!emailHolder || String(userIdOf(emailHolder)) === String(linkUserId)) {
        patch.email = email;
      }
    }
    if (!target.name && name) patch.name = name;
  } else {
    /* Registered (email) account: keep provider='email' + password
       login, store the identity in the 'provider:sub' form
       getUserByProvider already matches (ninefix65-C). */
    patch.providerId = profile.provider + ':' + profile.providerId;
    if (!target.name && name) patch.name = name;
  }
  let updated;
  try {
    updated = await db.updateUser(userIdOf(target), patch);
  } catch (err) {
    if (err && err.code === 'PROVIDER_TAKEN') {
      /* Lost a parallel-bind race: the winner holds the identity. */
      throw httpError(409, 'provider_already_linked', { provider: profile.provider });
    }
    if (err && err.code === 'EMAIL_TAKEN' && patch.email) {
      /* Email was claimed in between: bind by sub without it. */
      delete patch.email;
      updated = await db.updateUser(userIdOf(target), patch);
    } else throw err;
  }
  return { user: updated || target, created: false, linked: true };
}

async function upsertOAuthUser(ctx, profile, opts = {}) {
  const db = ctx && ctx.db;
  if (!db || typeof db.createUser !== 'function' || typeof db.getUserByEmail !== 'function') {
    throw httpError(503, 'db_not_configured', { missing: ['db.getUserByEmail', 'db.createUser'] });
  }
  if (!profile.providerId || typeof profile.providerId !== 'string') {
    throw httpError(401, 'invalid_token', { reason: 'no_sub' }); /* ninefix64-D */
  }
  /* apple-link: an explicit link target (current guest/registered
     account, proven by link code or Bearer token) binds in place.
     The unverified-email hard fail below does not apply: the email
     is dropped by normalisation and the sub carries the identity. */
  if (opts && opts.linkUserId !== undefined && opts.linkUserId !== null &&
      String(opts.linkUserId) !== '') {
    return linkOAuthToUser(ctx, profile, opts.linkUserId);
  }
  /* ninefix64-D/68-C email+name rules live in normalizeOAuthProfile. */
  const { email, name: cleanName } = normalizeOAuthProfile(profile);
  if (profile.name) profile = { ...profile, name: cleanName };
  let existing = null;
  if (typeof db.getUserByProvider === 'function') {
    try { existing = await db.getUserByProvider(profile.provider, profile.providerId); } catch { existing = null; }
  }
  /* ninefix66-C: an already-linked provider identity logs in even
     when this token's email claim is unverified (the email is
     simply not used for linking). The hard fail below still
     applies to unlinked identities, per ninefix64-D. */
  if (!existing && profile.email &&
      emailVerifiedFlag(profile.emailVerified) === false) {
    throw httpError(403, 'email_not_verified', { provider: profile.provider });
  }
  if (!existing && email) existing = await db.getUserByEmail(email);
  if (existing) {
    return { user: await linkExisting(db, existing, profile),
      created: false };
  }

  const record = {
    email,
    name: profile.name || null,
    displayName: profile.name || null,
    provider: profile.provider,
    authProvider: profile.provider,
    providerId: profile.providerId,
    providerSub: profile.providerId,
    avatarUrl: profile.picture || null,
    picture: profile.picture || null,
    emailVerified: emailVerifiedFlag(profile.emailVerified),
  };
  let user = null;
  try {
    user = await db.createUser(record);
  } catch (err) {
    if (err && err.code === 'PROVIDER_TAKEN' &&
        typeof db.getUserByProvider === 'function') {
      /* ninefix65-C: parallel first-login race — the winner's
         account is the account. */
      const winner = await db.getUserByProvider(
        profile.provider, profile.providerId);
      if (winner) return { user: winner, created: false };
      throw err;
    }
    if (!email) {
      // db insists on an email: use a reserved-invalid address keyed by the
      // stable provider subject; it can never receive mail or collide.
      user = await db.createUser({ ...record, email: `${profile.provider}+${profile.providerId}@users.invalid` });
    } else {
      // Possible create race: someone created the account in between.
      user = await db.getUserByEmail(email);
      if (!user) throw err;
      /* ninefix66-C: link this provider identity onto the race
         winner too, or the next email-less login splits again. */
      return { user: await linkExisting(db, user, profile),
        created: false };
    }
  }
  if (!user || userIdOf(user) === null) {
    if (email) user = await db.getUserByEmail(email);
  }
  if (!user || userIdOf(user) === null) {
    throw httpError(503, 'db_not_configured', { reason: 'createUser_returned_no_id' });
  }
  return { user, created: true };
}

const LINK_CONFLICT_CODES = new Set([
  'provider_already_linked', 'already_linked_other_provider',
  'link_account_not_found',
]);

async function finishLogin(ctx, res, { profile, returnTo, native, linkUserId }) {
  let result;
  try {
    result = await upsertOAuthUser(ctx, profile, { linkUserId });
  } catch (err) {
    /* apple-link: a binding conflict on the web flow returns to the
       login page with a readable reason; the device keeps its
       current session and progress. Native gets the 409 JSON. */
    if (!native && err && LINK_CONFLICT_CODES.has(err.code) &&
        errorRedirect(ctx, res, { code: err.code, provider: profile.provider, returnTo })) {
      return;
    }
    throw err;
  }
  const { user, created, linked } = result;
  /* apple-revoke: persist the refresh token (encrypted) so account
     deletion can revoke it. Best-effort, never blocks login. */
  if (profile.provider === 'apple' && profile.refreshToken) {
    await storeAppleRefreshToken(ctx, userIdOf(user),
      profile.refreshToken, profile.refreshClientId);
  }
  const token = await issueToken(ctx, user, profile.provider);
  const pub = publicUser(user, profile.provider);
  if (!native && successRedirect(ctx, res,
      { token, provider: profile.provider, returnTo, linked })) return;
  sendJson(ctx, res, 200, { ok: true, token, user: pub,
    provider: profile.provider, created, linked: !!linked });
}

/* ------------------------------------------------------------- Apple secret */

function normalizePrivateKey(raw) {
  let key = String(raw || '').trim().replace(/\\n/g, '\n');
  if (key && !key.includes('BEGIN')) {
    const b64 = key.replace(/\s+/g, '');
    const lines = b64.match(/.{1,64}/g) || [];
    key = `-----BEGIN PRIVATE KEY-----\n${lines.join('\n')}\n-----END PRIVATE KEY-----`;
  }
  return key;
}

function signEs256(header, payload, privateKeyPem) {
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const sig = crypto.sign('sha256', Buffer.from(signingInput), {
    key: normalizePrivateKey(privateKeyPem),
    dsaEncoding: 'ieee-p1363', // JOSE raw r||s, not DER
  });
  return `${signingInput}.${b64url(sig)}`;
}

/** Apple client_secret JWT for the web code exchange (ES256, .p8 key).
 *  clientIdOverride: the native flow / a refresh token issued to the
 *  bundle id needs sub = that client id, not the Services ID. */
function makeAppleClientSecret(apple, ctx, clientIdOverride) {
  const nowSec = Math.floor(nowMs(ctx) / 1000);
  return signEs256(
    { alg: 'ES256', kid: apple.keyId, typ: 'JWT' },
    {
      iss: apple.teamId,
      iat: nowSec,
      exp: nowSec + 30 * 60, // Apple allows up to 6 months; short-lived is safer
      aud: 'https://appleid.apple.com',
      sub: clientIdOverride || apple.clientId,
    },
    apple.privateKey,
  );
}

/* ------------------------------------- Apple refresh token store/revoke */

function appleTokenKey(ctx) {
  const material = cfg(ctx, 'APPLE_REFRESH_TOKEN_KEY')
    || groupBSecret(ctx, loadGroupBAuth());
  if (!material) return null;
  return Buffer.from(crypto.hkdfSync('sha256', String(material),
    'hk-werewolf-apple-refresh', 'apple-refresh-token-v1', 32));
}

/* Ciphertext format v1.<iv>.<tag>.<ct> (base64url parts), plaintext
   JSON {t: refreshToken, c: issuingClientId} — revoke must present
   the same client_id the token was issued to (Services ID for web,
   bundle id for native). AAD binds the row to its user id so a
   ciphertext cannot be transplanted onto another account. */
function encryptAppleRefreshToken(ctx, userId, refreshToken, clientId) {
  const key = appleTokenKey(ctx);
  if (!key) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(String(userId)));
  const ct = Buffer.concat([
    cipher.update(JSON.stringify({ t: refreshToken, c: clientId }), 'utf8'),
    cipher.final(),
  ]);
  return ['v1', b64url(iv), b64url(cipher.getAuthTag()), b64url(ct)].join('.');
}

function decryptAppleRefreshToken(ctx, userId, enc) {
  const key = appleTokenKey(ctx);
  if (!key || typeof enc !== 'string') return null;
  const parts = enc.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key,
      Buffer.from(parts[1], 'base64url'));
    decipher.setAAD(Buffer.from(String(userId)));
    decipher.setAuthTag(Buffer.from(parts[2], 'base64url'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(parts[3], 'base64url')),
      decipher.final(),
    ]).toString('utf8');
    const parsed = JSON.parse(plain);
    if (!parsed || typeof parsed.t !== 'string' || !parsed.t ||
        typeof parsed.c !== 'string' || !parsed.c) return null;
    return { refreshToken: parsed.t, clientId: parsed.c };
  } catch { return null; }
}

function logAppleRevoke(ctx, level, msg) {
  const logger = ctx && ctx.logger;
  if (logger && typeof logger[level] === 'function') logger[level](msg);
  else if (level === 'error') console.error(msg);
  else console.warn(msg);
}

/* Best-effort: storing must never block a login that already
   verified. A miss only means deletion-time revoke is a no-op
   until the next Apple sign-in. */
async function storeAppleRefreshToken(ctx, userId, refreshToken, clientId) {
  try {
    if (!refreshToken || typeof refreshToken !== 'string' ||
        refreshToken.length > 4096 || !clientId) return false;
    const db = ctx && ctx.db;
    if (!db || typeof db.updateUser !== 'function') return false;
    const enc = encryptAppleRefreshToken(ctx, userId, refreshToken, clientId);
    if (!enc) return false;
    await db.updateUser(userId, { appleRefreshTokenEnc: enc });
    return true;
  } catch (err) {
    logAppleRevoke(ctx, 'error',
      `[apple-revoke] store failed user=${userId} reason=${err && err.message}`);
    return false;
  }
}

/**
 * Revoke the stored Apple refresh token for a user being deleted.
 * Never throws and never blocks deletion: returns
 * {status:'revoked'|'already_invalid'|'none'|'failed', reason?}.
 * 'already_invalid' (Apple invalid_grant) means the token is
 * already dead — the desired end state. Failures are logged with
 * user id + reason only, never the token.
 */
async function revokeAppleRefreshToken(ctx, user) {
  const userId = userIdOf(user);
  try {
    if (!user || !user.appleRefreshTokenEnc) return { status: 'none' };
    const stored = decryptAppleRefreshToken(ctx, userId,
      user.appleRefreshTokenEnc);
    if (!stored) {
      logAppleRevoke(ctx, 'error',
        `[apple-revoke] decrypt failed user=${userId}`);
      return { status: 'failed', reason: 'decrypt_failed' };
    }
    const a = appleConfig(ctx);
    if (!a.teamId || !a.keyId || !a.privateKey) {
      logAppleRevoke(ctx, 'error',
        `[apple-revoke] not configured user=${userId}`);
      return { status: 'failed', reason: 'not_configured' };
    }
    let clientSecret;
    try {
      clientSecret = makeAppleClientSecret(a, ctx, stored.clientId);
    } catch (err) {
      logAppleRevoke(ctx, 'error',
        `[apple-revoke] client_secret failed user=${userId} reason=${err && err.message}`);
      return { status: 'failed', reason: 'client_secret_failed' };
    }
    let resp;
    try {
      resp = await fetchImpl(ctx)('https://appleid.apple.com/auth/revoke', {
        method: 'POST',
        signal: fetchTimeoutSignal(8000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json' },
        body: new URLSearchParams({
          client_id: stored.clientId,
          client_secret: clientSecret,
          token: stored.refreshToken,
          token_type_hint: 'refresh_token',
        }).toString(),
      });
    } catch (err) {
      logAppleRevoke(ctx, 'error',
        `[apple-revoke] network failed user=${userId} reason=${err && err.message}`);
      return { status: 'failed', reason: 'network' };
    }
    if (resp && resp.ok) return { status: 'revoked' };
    let data = null;
    try { data = resp && await resp.json(); } catch { data = null; }
    const providerError = (data && data.error) || null;
    if (providerError === 'invalid_grant') {
      return { status: 'already_invalid' };
    }
    logAppleRevoke(ctx, 'error',
      `[apple-revoke] apple rejected user=${userId} status=${resp && resp.status} error=${providerError}`);
    return { status: 'failed', reason: providerError || `http_${resp && resp.status}` };
  } catch (err) {
    logAppleRevoke(ctx, 'error',
      `[apple-revoke] unexpected user=${userId} reason=${err && err.message}`);
    return { status: 'failed', reason: 'unexpected' };
  }
}

/* ------------------------------------------------------------------- flows */

async function exchangeForm(ctx, url, params, provider) {
  let resp;
  try {
    resp = await fetchImpl(ctx)(url, {
      signal: fetchTimeoutSignal(10000), /* ninefix64-D */
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams(params).toString(),
    });
  } catch (err) {
    throw httpError(502, 'provider_unavailable', { provider, reason: String(err && err.message || err) });
  }
  let data = null;
  try { data = await resp.json(); } catch { data = null; }
  if (!resp.ok || !data || data.error) {
    throw httpError(502, 'provider_token_exchange_failed', {
      provider,
      status: resp.status,
      providerError: (data && (data.error_description || data.error)) || null,
    });
  }
  return data;
}

function createOAuthRouter(ctx = {}, opts = {}) {
  const context = { ...ctx, ...opts };
  /* ninefix65-C: per-IP bound on code-exchange / native-token
     endpoints (each call costs an outbound exchange and/or RSA
     verify; was unlimited). 60/min/IP, generous for venue NAT. */
  const oauthHits = new Map();
  const oauthRateLimited = (req) => {
    const trustProxy = context.config &&
      context.config.trustProxy !== undefined
      ? !!context.config.trustProxy : process.env.TRUST_PROXY === '1';
    const xff = trustProxy && req && req.headers &&
      req.headers['x-forwarded-for'];
    let ip = req && req.socket && req.socket.remoteAddress;
    if (xff) {
      const parts = String(xff).split(',').map((s) => s.trim())
        .filter(Boolean);
      /* ninefix66-C: validate like auth.js/index.js — an unvalidated
         last entry became an arbitrary-length rate-limit map key. */
      const last = parts[parts.length - 1] || '';
      if (net.isIP(last)) ip = last;
    }
    ip = String(ip || 'unknown');
    const now = Date.now(), cutoff = now - 60000;
    const list = (oauthHits.get(ip) || []).filter((t) => t > cutoff);
    if (list.length >= 60) { oauthHits.set(ip, list); return true; }
    list.push(now);
    oauthHits.set(ip, list);
    if (oauthHits.size > 10000) {
      for (const [k, v] of oauthHits) {
        const kept = v.filter((t) => t > cutoff);
        if (kept.length) oauthHits.set(k, kept); else oauthHits.delete(k);
      }
    }
    return false;
  };
  /* ninefix67-C: server-issued Apple native nonce challenges.
     body.nonce echo alone proves nothing against replay — the nonce
     claim is readable inside the (stolen) identity token, so an
     attacker just echoes it back. A challenge the SERVER issued,
     single-use and short-lived, is what binds the token to this
     login attempt: GET /auth/apple/nonce -> client passes the value
     as the ASAuthorization nonce -> POST /auth/apple with
     {identityToken, serverNonce}. Opt-in until the native client
     ships it: requests without serverNonce keep the legacy
     behaviour (nonce echo checked if sent), so no existing login
     breaks; once the client sends it, a replayed token+nonce pair
     is rejected because the challenge is already consumed. Store
     hashes only, cap + prune like the other in-memory maps. */
  const appleNonces = new Map(); // sha256(nonce) hex -> expiresAt ms
  const appleNonceHash = (n) =>
    crypto.createHash('sha256').update(String(n)).digest('hex');
  const issueAppleNonce = () => {
    const now = Date.now();
    for (const [k, exp] of appleNonces) {
      if (exp <= now) appleNonces.delete(k);
    }
    while (appleNonces.size >= 10000) {
      appleNonces.delete(appleNonces.keys().next().value);
    }
    const nonce = crypto.randomBytes(32).toString('base64url');
    appleNonces.set(appleNonceHash(nonce), now + 5 * 60 * 1000);
    return nonce;
  };
  /* Consume a presented challenge: true only if it was issued by us,
     is unexpired, and has not been used before. */
  const consumeAppleNonce = (nonce) => {
    if (typeof nonce !== 'string' || !nonce || nonce.length > 256) {
      return false;
    }
    const key = appleNonceHash(nonce);
    const exp = appleNonces.get(key);
    if (!exp) return false;
    appleNonces.delete(key); /* single-use, even on expiry */
    return exp > Date.now();
  };

  /* apple-link: one-time codes binding the CURRENT account to the
     next web OAuth login. The login page (which holds the guest /
     registered Bearer token) POSTs /api/auth/oauth-link-code, then
     navigates to /auth/apple|google?link=<code> — a top-level
     navigation cannot carry an Authorization header, so the code is
     the proof. Codes are random, hashed at rest, single-use (burned
     when the consent redirect is issued; cancelling at Apple/Google
     just means tapping the button again for a fresh code), 10-minute
     TTL, capped + pruned like the nonce store. The proven user id
     then rides inside the signed OAuth state to the callback. */
  const linkCodes = new Map(); // sha256(code) hex -> {userId, expiresAt}
  const issueLinkCode = (userId) => {
    const now = Date.now();
    for (const [k, v] of linkCodes) {
      if (v.expiresAt <= now) linkCodes.delete(k);
    }
    while (linkCodes.size >= 10000) {
      linkCodes.delete(linkCodes.keys().next().value);
    }
    const code = crypto.randomBytes(32).toString('base64url');
    linkCodes.set(appleNonceHash(code),
      { userId: String(userId), expiresAt: now + 10 * 60 * 1000 });
    return code;
  };
  const consumeLinkCode = (code) => {
    if (typeof code !== 'string' || !code || code.length > 256) return null;
    const key = appleNonceHash(code);
    const rec = linkCodes.get(key);
    if (!rec) return null;
    linkCodes.delete(key); /* single-use, even on expiry */
    return rec.expiresAt > Date.now() ? rec.userId : null;
  };
  /* Resolve ?link= on a consent-start request. Returns the user id to
     bind, null for a plain login, or throws after redirecting back
     with auth_error=link_expired when a code was presented but is
     dead — proceeding unbound would silently open/switch accounts,
     which is exactly the bug this fixes. */
  const resolveLinkParam = (req, res, url, provider, returnTo) => {
    const raw = url.searchParams.get('link');
    if (raw === null || raw === '') return null;
    const userId = consumeLinkCode(raw);
    if (userId) return userId;
    if (errorRedirect(context, res,
        { code: 'link_expired', provider, returnTo })) {
      const err = new Error('link_expired');
      err.handledRedirect = true;
      throw err;
    }
    throw httpError(400, 'link_expired', { provider });
  };

  return async function oauthRouter(req, res, url) {
    const pathname = (url && url.pathname ? url.pathname : '/').replace(/\/+$/, '') || '/';
    const method = String((req && req.method) || 'GET').toUpperCase();
    const routes = {
      '/api/auth/providers': ['GET'],
      '/api/oauth/providers': ['GET'],
      '/auth/providers': ['GET'],
      '/auth/google': ['GET'],
      '/auth/google/callback': ['GET'],
      '/auth/apple': ['GET', 'POST'],
      '/auth/apple/nonce': ['GET'], /* ninefix67-C */
      '/auth/apple/callback': ['GET', 'POST'],
      '/api/auth/oauth-link-code': ['POST'], /* apple-link */
    };
    if (!(pathname in routes)) return false;

    try {
      if ((pathname.endsWith('/callback') ||
          pathname === '/auth/apple/nonce' || /* ninefix67-C */
          pathname === '/api/auth/oauth-link-code' || /* apple-link */
          (pathname === '/auth/apple' && method === 'POST')) &&
          oauthRateLimited(req)) {
        sendJson(context, res, 429, { error: 'rate_limited' });
        return true;
      }
      if (!routes[pathname].includes(method)) {
        sendJson(context, res, 405, { error: 'method_not_allowed', allow: routes[pathname] });
        return true;
      }

      if (pathname === '/api/auth/providers' || pathname === '/api/oauth/providers'
        || pathname === '/auth/providers') {
        const status = providersStatus(context);
        sendJson(context, res, 200, {
          ok: true,
          providers: status,
          google: status.google.enabled,
          apple: status.apple.enabled,
        });
        return true;
      }

      /* apple-link: mint a one-time bind code for the account the
         Bearer token belongs to (guest or registered). */
      if (pathname === '/api/auth/oauth-link-code' && method === 'POST') {
        const auth = await requireAuth(context, req);
        if (!auth || auth.userId === null || auth.userId === undefined) {
          sendJson(context, res, 401, { error: 'unauthorized' });
          return true;
        }
        sendJson(context, res, 200, {
          ok: true,
          code: issueLinkCode(auth.userId),
          expiresInSec: 600,
        });
        return true;
      }

      /* ---------------------------------------------------------- Google */
      if (pathname === '/auth/google') {
        const g = googleConfig(context);
        if (!g.enabled) throw notConfigured('google', g.missing);
        const returnTo = sanitizeReturnTo(context, url.searchParams.get('returnTo') || url.searchParams.get('redirect'));
        const linkUserId = resolveLinkParam(req, res, url, 'google', returnTo);
        const { state, nonce } = signState(context, g.clientSecret, { provider: 'google', returnTo, linkUserId });
        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.searchParams.set('client_id', g.clientId);
        authUrl.searchParams.set('redirect_uri', g.redirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', 'openid email profile');
        authUrl.searchParams.set('state', state);
        authUrl.searchParams.set('nonce', nonce);
        authUrl.searchParams.set('access_type', 'online');
        authUrl.searchParams.set('prompt', 'select_account');
        redirect(res, authUrl.toString());
        return true;
      }

      if (pathname === '/auth/google/callback') {
        const g = googleConfig(context);
        if (!g.enabled) throw notConfigured('google', g.missing);
        const oauthError = url.searchParams.get('error');
        if (oauthError) {
          /* apple-link: consent cancelled/denied returns to the login
             page readable, current session untouched. */
          if (errorRedirect(context, res, {
            code: oauthError === 'access_denied' ? 'cancelled' : 'oauth_error',
            provider: 'google', returnTo: null,
          })) return true;
          throw httpError(400, 'oauth_error', { provider: 'google', providerError: oauthError });
        }
        const code = url.searchParams.get('code');
        if (!code) throw httpError(400, 'missing_code', { provider: 'google' });
        const state = verifyState(context, g.clientSecret, url.searchParams.get('state'));
        const tokens = await exchangeForm(context, 'https://oauth2.googleapis.com/token', {
          code,
          client_id: g.clientId,
          client_secret: g.clientSecret,
          redirect_uri: g.redirectUri,
          grant_type: 'authorization_code',
        }, 'google');
        if (!tokens.id_token) throw httpError(502, 'provider_token_exchange_failed', { provider: 'google', reason: 'no_id_token' });
        const claims = await verifyGoogleIdToken(context, tokens.id_token, g.clientId, state.n);
        await finishLogin(context, res, {
          native: false,
          returnTo: state.returnTo || null,
          linkUserId: state.linkUserId || null,
          profile: {
            provider: 'google',
            providerId: claims.sub,
            email: claims.email || null,
            emailVerified: claims.email_verified,
            name: claims.name || null,
            picture: claims.picture || null,
          },
        });
        return true;
      }

      /* ----------------------------------------------------------- Apple */
      if (pathname === '/auth/apple/nonce' && method === 'GET') {
        /* ninefix67-C: single-use challenge for native login. */
        const a = appleConfig(context);
        if (!a.nativeEnabled) throw notConfigured('apple', a.nativeMissing);
        sendJson(context, res, 200, {
          ok: true, nonce: issueAppleNonce(), expiresInSec: 300,
        });
        return true;
      }

      if (pathname === '/auth/apple' && method === 'GET') {
        const a = appleConfig(context);
        if (!a.webEnabled) throw notConfigured('apple', a.webMissing);
        const returnTo = sanitizeReturnTo(context, url.searchParams.get('returnTo') || url.searchParams.get('redirect'));
        const linkUserId = resolveLinkParam(req, res, url, 'apple', returnTo);
        const secret = crypto.createHash('sha256').update(String(a.privateKey)).digest('hex');
        const { state, nonce } = signState(context, secret, { provider: 'apple', returnTo, linkUserId });
        const authUrl = new URL('https://appleid.apple.com/auth/authorize');
        authUrl.searchParams.set('client_id', a.clientId);
        authUrl.searchParams.set('redirect_uri', a.redirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('response_mode', 'form_post'); // required for name/email scope
        authUrl.searchParams.set('scope', 'name email');
        authUrl.searchParams.set('state', state);
        authUrl.searchParams.set('nonce', nonce);
        redirect(res, authUrl.toString());
        return true;
      }

      if (pathname === '/auth/apple' && method === 'POST') {
        const a = appleConfig(context);
        if (!a.nativeEnabled) throw notConfigured('apple', a.nativeMissing);
        const body = await readBody(context, req);
        const identityToken = body.identityToken || body.idToken || body.id_token || body.token;
        if (!identityToken) throw httpError(400, 'missing_identity_token', { provider: 'apple' });
        /* ninefix67-C: verify signature/aud/exp first, then nonce
           policy. Apple native clients commonly pass SHA256(rawNonce)
           to ASAuthorization, so the token claim is the hash while
           the client echoes the raw value — exact-match-only used to
           401 that legitimate flow. Accept claim == presented OR
           claim == sha256(presented). If serverNonce is presented it
           must be a live single-use challenge we issued (consumed
           here, after the token verified, so a forged token cannot
           burn someone else's challenge) and the claim must match
           it the same way. No nonce at all = legacy client, still
           accepted until the native client ships the challenge. */
        const claims = await verifyAppleIdToken(context, identityToken,
          [a.bundleId, a.clientId], null);
        const nonceMatches = (presented) =>
          typeof presented === 'string' && presented.length > 0 &&
          presented.length <= 256 &&
          (claims.nonce === presented ||
            claims.nonce === appleNonceHash(presented));
        if (body.serverNonce !== undefined && body.serverNonce !== null) {
          if (!nonceMatches(body.serverNonce) ||
              !consumeAppleNonce(body.serverNonce)) {
            throw httpError(401, 'invalid_token',
              { provider: 'apple', reason: 'nonce' });
          }
        } else if (body.nonce && !nonceMatches(body.nonce)) {
          throw httpError(401, 'invalid_token',
            { provider: 'apple', reason: 'nonce' });
        }
        // Name arrives only on first native authorisation, outside the token;
        // it is display-only. Email is taken ONLY from the verified token —
        // a body-supplied email must never drive account linking.
        let name = null;
        if (typeof body.name === 'string') name = body.name;
        else if (body.fullName && typeof body.fullName === 'object') {
          name = [body.fullName.givenName, body.fullName.familyName].filter(Boolean).join(' ') || null;
        } else if (body.user && typeof body.user === 'object' && body.user.name) {
          const n = body.user.name;
          name = typeof n === 'string' ? n : [n.firstName, n.lastName].filter(Boolean).join(' ') || null;
        }
        /* apple-link: a Bearer token on the native call means "bind
           to the account I am already on" (guest upgrade in the
           app). An invalid/expired Bearer is an explicit 401, never
           a silent fall-through to a fresh account. */
        let linkUserId = null;
        if (bearerToken(req)) {
          const auth = await requireAuth(context, req);
          if (!auth || auth.userId === null || auth.userId === undefined) {
            throw httpError(401, 'unauthorized', { provider: 'apple' });
          }
          linkUserId = auth.userId;
        }
        /* apple-revoke: the identity token alone carries no refresh
           token. When the native client also sends the single-use
           authorizationCode, exchange it (client_id = bundle id)
           and keep the refresh token for deletion-time revocation.
           The returned id_token must be for the same sub. Exchange
           failure never blocks a login whose identity token already
           verified — it only means revoke is a no-op until a later
           sign-in stores a token. Clients that send no code keep
           the legacy behaviour. */
        let refreshToken = null;
        let refreshClientId = null;
        const authorizationCode = body.authorizationCode ||
          body.authorization_code || null;
        if (authorizationCode && typeof authorizationCode === 'string' &&
            authorizationCode.length <= 4096) {
          const nativeClientId = a.bundleId || a.clientId;
          if (nativeClientId && a.teamId && a.keyId && a.privateKey) {
            try {
              const tokens = await exchangeForm(context,
                'https://appleid.apple.com/auth/token', {
                  client_id: nativeClientId,
                  client_secret: makeAppleClientSecret(a, context,
                    nativeClientId),
                  code: authorizationCode,
                  grant_type: 'authorization_code',
                }, 'apple');
              const exchanged = tokens.id_token
                ? await verifyAppleIdToken(context, tokens.id_token,
                    [a.bundleId, a.clientId], null)
                : null;
              if (exchanged && exchanged.sub === claims.sub &&
                  tokens.refresh_token) {
                refreshToken = tokens.refresh_token;
                refreshClientId = nativeClientId;
              } else {
                logAppleRevoke(context, 'error',
                  '[apple-revoke] native exchange sub mismatch or no refresh token');
              }
            } catch (err) {
              logAppleRevoke(context, 'error',
                `[apple-revoke] native exchange failed reason=${err && (err.code || err.message)}`);
            }
          } else {
            logAppleRevoke(context, 'error',
              '[apple-revoke] native exchange skipped: apple secret config missing');
          }
        }
        await finishLogin(context, res, {
          native: true,
          linkUserId,
          profile: {
            provider: 'apple',
            providerId: claims.sub,
            email: claims.email || null,
            emailVerified: claims.email_verified,
            name,
            picture: null,
            refreshToken,
            refreshClientId,
          },
        });
        return true;
      }

      if (pathname === '/auth/apple/callback') {
        const a = appleConfig(context);
        if (!a.webEnabled) throw notConfigured('apple', a.webMissing);
        // form_post arrives as POST urlencoded; a query-mode redirect as GET.
        const body = method === 'POST' ? await readBody(context, req) : {};
        const params = {
          code: body.code || url.searchParams.get('code'),
          state: body.state || url.searchParams.get('state'),
          error: body.error || url.searchParams.get('error'),
          user: body.user || url.searchParams.get('user'),
        };
        if (params.error) {
          if (errorRedirect(context, res, {
            code: params.error === 'user_cancelled_authorize' ? 'cancelled' : 'oauth_error',
            provider: 'apple', returnTo: null,
          })) return true;
          throw httpError(400, 'oauth_error', { provider: 'apple', providerError: params.error });
        }
        if (!params.code) throw httpError(400, 'missing_code', { provider: 'apple' });
        const secret = crypto.createHash('sha256').update(String(a.privateKey)).digest('hex');
        const state = verifyState(context, secret, params.state);
        let clientSecret;
        try {
          clientSecret = makeAppleClientSecret(a, context);
        } catch (err) {
          throw httpError(503, 'provider_not_configured', {
            provider: 'apple', missing: [], reason: 'APPLE_PRIVATE_KEY_unusable', detail: String(err && err.message || err),
          });
        }
        const tokens = await exchangeForm(context, 'https://appleid.apple.com/auth/token', {
          client_id: a.clientId,
          client_secret: clientSecret,
          code: params.code,
          grant_type: 'authorization_code',
          redirect_uri: a.redirectUri,
        }, 'apple');
        if (!tokens.id_token) throw httpError(502, 'provider_token_exchange_failed', { provider: 'apple', reason: 'no_id_token' });
        const claims = await verifyAppleIdToken(context, tokens.id_token, [a.clientId], state.n);
        // Apple sends the user's name only on the very first authorisation,
        // in the form_post `user` JSON. Display-only, like native.
        let name = null;
        if (params.user) {
          try {
            const u = typeof params.user === 'string' ? JSON.parse(params.user) : params.user;
            if (u && u.name) name = [u.name.firstName, u.name.lastName].filter(Boolean).join(' ') || null;
          } catch { /* name is optional */ }
        }
        await finishLogin(context, res, {
          native: false,
          returnTo: state.returnTo || null,
          linkUserId: state.linkUserId || null,
          profile: {
            provider: 'apple',
            providerId: claims.sub,
            email: claims.email || null,
            emailVerified: claims.email_verified,
            name,
            picture: null,
            /* apple-revoke: keep the refresh token for deletion-time
               revocation instead of discarding it. */
            refreshToken: tokens.refresh_token || null,
            refreshClientId: a.clientId,
          },
        });
        return true;
      }

      return false;
    } catch (err) {
      if (err && err.handledRedirect) return true; /* apple-link */
      if (err && err.status && err.code) {
        sendJson(context, res, err.status, { error: err.code, ...(err.extra || {}) });
      } else {
        if (context.logger && typeof context.logger.error === 'function') context.logger.error(err);
        else console.error('[oauth]', err && err.message);
        sendJson(context, res, 500, { error: 'internal_error' });
      }
      return true;
    }
  };
}

module.exports = createOAuthRouter;
module.exports.revokeAppleRefreshToken = revokeAppleRefreshToken;
module.exports.createOAuthRouter = createOAuthRouter;
module.exports.createOauthRouter = createOAuthRouter;
module.exports.default = createOAuthRouter;
module.exports._internals = {
  cfg,
  sendJson,
  readBody,
  normalizeBody,
  googleConfig,
  appleConfig,
  providersStatus,
  clientUrl,
  issueToken,
  verifyAuthToken,
  requireAuth,
  bearerToken,
  userIdOf,
  publicUser,
  upsertOAuthUser,
  linkOAuthToUser, /* apple-link */
  encryptAppleRefreshToken, /* apple-revoke */
  decryptAppleRefreshToken,
  storeAppleRefreshToken,
  revokeAppleRefreshToken,
  normalizeOAuthProfile,
  errorRedirect,
  makeAppleClientSecret,
  normalizePrivateKey,
  signEs256,
  signHs256,
  verifyHs256,
  decodeJwt,
  verifyRs256Jwks,
  verifyGoogleIdToken,
  verifyAppleIdToken,
  signState,
  verifyState,
  sanitizeReturnTo, /* ninefix64-D */
  httpError,
  nowMs,
  fetchImpl,
  _clearJwksCache: () => jwksCache.clear(),
};
