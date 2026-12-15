'use strict';
/* Cloudflare Realtime TURN: mint short-lived ICE servers server-side.
   Env: CF_TURN_KEY_ID, CF_TURN_API_TOKEN (secret, server-only, never sent
   to clients). When Cloudflare env is absent or minting fails, falls back
   to the caller's legacy fixed TURN config (Metered), so voice never
   regresses. getIceServers(legacyFn) -> {iceServers, turn, provider},
   where legacyFn() returns {iceServers, turn}. Never throws. */
const TTL_SEC = 12 * 3600; // credential lifetime; max allowed 48h
let cache = null; // { iceServers, expiresAt }
let inflight = null;

async function mint(fetchImpl) {
  const keyId = process.env.CF_TURN_KEY_ID;
  const token = process.env.CF_TURN_API_TOKEN;
  if (!keyId || !token) return null;
  if (cache && cache.expiresAt > Date.now() + 3600e3) return cache.iceServers;
  if (inflight) return inflight;
  inflight = (async () => {
    const res = await fetchImpl(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
      { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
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

module.exports = { getIceServers, cloudflareConfigured, _resetCache: () => { cache = null; inflight = null; } };
