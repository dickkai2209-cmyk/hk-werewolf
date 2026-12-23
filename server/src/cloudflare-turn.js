'use strict';
/* Cloudflare Realtime TURN: mint short-lived ICE servers server-side.
   Env: CF_TURN_KEY_ID, CF_TURN_API_TOKEN (secret, server-only, never sent
   to clients). When Cloudflare env is absent or minting fails, falls back
   to the caller's legacy fixed TURN config (Metered), so voice never
   regresses. getIceServers(legacyFn) -> {iceServers, turn, provider},
   where legacyFn() returns {iceServers, turn}. Never throws.
   Credentials are only disclosed to clients after a successful room
   join (room_joined, see index.js) — never in the WS welcome. */
const TTL_SEC = 2 * 3600; // 7200s credential lifetime; max allowed 48h
/* Renew the cached mint once under 30 min of life remains, so a client
   joining a room always gets a credential with >30 min left. Margin
   must stay well under TTL_SEC (the old 1h margin was half the new TTL). */
const RENEW_MARGIN_MS = 30 * 60 * 1000;
let cache = null; // { iceServers, expiresAt }
let inflight = null;
let failedUntil = 0; /* ninefix68-C: mint-failure backoff */

/* ninefix69-C: RTCIceServer shape check + caps. Returns a cleaned
   copy (only urls/username/credential) or null. */
function validIceServers(servers) {
  if (!Array.isArray(servers) || !servers.length || servers.length > 16) {
    return null;
  }
  const out = [];
  for (const s of servers) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
    const urls = typeof s.urls === 'string' ? [s.urls] : s.urls;
    if (!Array.isArray(urls) || !urls.length || urls.length > 16 ||
        urls.some((u) => typeof u !== 'string' || !u ||
          u.length > 512 || /[\s\u0000-\u001f\u007f]/.test(u))) return null;
    const entry = { urls: typeof s.urls === 'string' ? s.urls : urls.slice() };
    for (const k of ['username', 'credential']) {
      if (s[k] !== undefined) {
        if (typeof s[k] !== 'string' || s[k].length > 512) return null;
        entry[k] = s[k];
      }
    }
    out.push(entry);
  }
  return out;
}

async function mint(fetchImpl) {
  const keyId = process.env.CF_TURN_KEY_ID;
  const token = process.env.CF_TURN_API_TOKEN;
  if (!keyId || !token) return null;
  if (cache && cache.expiresAt > Date.now() + RENEW_MARGIN_MS) return cache.iceServers;
  /* ninefix68-C: while Cloudflare minting is failing, every room
     join used to retry the mint (up to the caller's 3s race) and
     hammer the provider. Back off for 30s and fall back to legacy
     immediately; a still-valid cached credential above is used
     first, so this only bites when there is nothing cached. */
  if (Date.now() < failedUntil) return null;
  if (inflight) return inflight;
  inflight = (async () => {
    const res = await fetchImpl(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
      { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        /* ninefix64-D: a hung mint must not pin `inflight` forever
           (every later join then waits out the caller's 3s race). */
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
          ? AbortSignal.timeout(2500) : undefined,
        body: JSON.stringify({ ttl: TTL_SEC }) });
    if (!res.ok) throw new Error(`cloudflare turn mint ${res.status}`);
    const data = await res.json();
    /* ninefix69-C: validate the shape before caching for 2h. A
       malformed entry (urls not string/string[], giant credential)
       was cached verbatim and handed to every joining client, whose
       RTCPeerConnection then threw — voice broken for all rooms
       until cache expiry instead of falling back to legacy TURN. */
    const servers = validIceServers(data && data.iceServers);
    if (!servers) throw new Error('cloudflare turn: malformed iceServers');
    cache = { iceServers: servers, expiresAt: Date.now() + TTL_SEC * 1000 };
    failedUntil = 0;
    return servers;
  })();
  try { return await inflight; }
  catch (e) { failedUntil = Date.now() + 30000; throw e; }
  finally { inflight = null; }
}

async function getIceServers(legacyFn, fetchImpl = globalThis.fetch) {
  try {
    const cf = await mint(fetchImpl);
    if (cf) return { iceServers: cf, turn: true, provider: 'cloudflare' };
  } catch (e) { /* fall through to legacy Metered */ }
  /* ninefix68-C: "never throws" — a throwing legacyFn used to
     escape despite the contract in the header. */
  let legacy;
  try { legacy = legacyFn() || {}; } catch (e) { legacy = {}; }
  return { iceServers: legacy.iceServers || [], turn: !!legacy.turn, provider: legacy.turn ? 'metered' : 'stun-only' };
}

function cloudflareConfigured() {
  return !!(process.env.CF_TURN_KEY_ID && process.env.CF_TURN_API_TOKEN);
}

module.exports = { getIceServers, cloudflareConfigured, TTL_SEC, RENEW_MARGIN_MS, _resetCache: () => { cache = null; inflight = null; failedUntil = 0; } };
