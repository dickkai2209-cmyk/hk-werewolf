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

async function mint(fetchImpl) {
  const keyId = process.env.CF_TURN_KEY_ID;
  const token = process.env.CF_TURN_API_TOKEN;
  if (!keyId || !token) return null;
  if (cache && cache.expiresAt > Date.now() + RENEW_MARGIN_MS) return cache.iceServers;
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
    const servers = data.iceServers;
    if (!Array.isArray(servers) || !servers.length) throw new Error('cloudflare turn: empty iceServers');
    cache = { iceServers: servers, expiresAt: Date.now() + TTL_SEC * 1000 };
    return servers;
  })();
  try { return await inflight; } finally { inflight = null; }
}

async function getIceServers(legacyFn, fetchImpl = globalThis.fetch) {
  try {
    const cf = await mint(fetchImpl);
    if (cf) return { iceServers: cf, turn: true, provider: 'cloudflare' };
  } catch (e) { /* fall through to legacy Metered */ }
  const legacy = legacyFn();
  return { iceServers: legacy.iceServers, turn: !!legacy.turn, provider: legacy.turn ? 'metered' : 'stun-only' };
}

function cloudflareConfigured() {
  return !!(process.env.CF_TURN_KEY_ID && process.env.CF_TURN_API_TOKEN);
}

module.exports = { getIceServers, cloudflareConfigured, TTL_SEC, RENEW_MARGIN_MS, _resetCache: () => { cache = null; inflight = null; } };
