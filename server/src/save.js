"use strict";
/* Cloud-save payload rules (Group B), shared by auth.js endpoints.
 *
 * A save is a flat map of localStorage entries: { "hk-crystals": "120", ... }
 * exactly as the client collects them (values are strings; numbers/booleans/
 * objects are accepted and stored as-is for forward compatibility).
 *
 * Syncable keys: hk-* EXCEPT
 *   hk-tester, *-tester   tester-mode state must never reach the cloud
 *                         (it would overwrite a real account with 99,999s)
 *   hk-auth-token         the credential itself
 *   hk-cloud-*            client sync metadata (version/last-sync)
 * Non-syncable keys sent by a client are stripped server-side too (defence
 * in depth), never stored.
 *
 * Merge strategy (POST /api/save/merge, used on login / 409 conflict):
 *   - union of keys: a key present on only one side is kept;
 *   - deletions do NOT propagate through merge (use PUT for a full replace);
 *   - both sides present: client wins, EXCEPT
 *       * numeric balance keys (hk-crystals, hk-coins, hk-dodge-cards,
 *         hk-exp-cards) take the MAX, so merging a fresh device cannot
 *         wipe earned currency and merging after earning cannot lose it.
 *         (Trade-off, documented: spending on one device then merging a
 *         stale device resurrects the difference. Real economy authority
 *         belongs to server-side purchases/balances, Group C — this is a
 *         progress save, not a wallet ledger.)
 *       * an "empty" client value ("", "0", "[]", "{}", null) never
 *         overwrites a non-empty server value — a fresh install's defaults
 *         must not clobber real progress on first login.
 */

const MAX_SAVE_BYTES = 512 * 1024;
const MAX_SAVE_KEYS = 200;
const BALANCE_KEYS = ["hk-crystals", "hk-coins", "hk-dodge-cards", "hk-exp-cards"];
/* ninefix67-C: keys only the server (iap.js) may write. They live in
   the save so grants are atomic with the balance, but a client PUT/
   merge could previously forge or wipe them: a fake hk-monthly-pass
   (client-side daily-claim UI trusts it), a wiped hk-iap-processed
   mirror, a reset hk-iap-first-purchase flag. Purchase records
   already backstop double-grants (66C), but the save copies are
   what the client displays/acts on. Client payloads now have these
   stripped (sanitizeSaveData) and auth.js overlays the server's
   current values on PUT/merge, so a normal sync round-trip is
   unchanged — GET still returns them. Balances/history stay
   client-writable by design (offline earning/spending, local
   stats): making them server-authoritative is an economy redesign,
   not a save-format tweak. */
const SERVER_OWNED_KEYS = ["hk-iap-processed", "hk-monthly-pass",
  "hk-iap-first-purchase"];
const MAX_BALANCE = 1000000000; /* same cap iap.js crystalBalance uses */
/* ninefix64-D: see isSyncableKey. */
const DEVICE_LOCAL_KEYS = new Set([
  "hk-server-url", "hk-server-room", "hk-guest-queue-token",
  "hk-presence-token", "hk-player-id", "hk-admin-key",
  "hk-room-join-pw", "hk-server-role", "hk-tester-optout",
  "hk-owned-extra-backup", "hk-titles-backup",
  "hk-account", "hk-account-name", "hk-guest", "hk-guest-id",
]);

function isSyncableKey(key) {
  if (typeof key !== "string") return false;
  if (!/^hk-[a-z0-9][a-z0-9-]*$/i.test(key)) return false;
  /* ninefix63-D: reserved keys are case-insensitive — "HK-AUTH-TOKEN"
     must not slip the credential into the cloud save. */
  const lower = key.toLowerCase();
  if (lower === "hk-tester" || lower === "hk-auth-token") return false;
  /* ninefix64-D: device-local / credential keys never sync (the client
     cloud-save.js already reserved most of these in ninefix48-B, but
     the server accepted them via direct API / legacy saves: a synced
     hk-server-url redirects the next device's auth token, hk-server-
     room carries the seat reconnect token, hk-guest-queue-token /
     hk-presence-token are bearer tokens, hk-player-id is the device
     presence identity they bind to). */
  if (DEVICE_LOCAL_KEYS.has(lower)) return false;
  if (/-tester$/i.test(key)) return false;
  if (/^hk-cloud-/i.test(key)) return false;
  return true;
}

/**
 * Validate + strip a client save payload.
 * Returns { data, removed: [keys] } or throws { code:"INVALID_SAVE", message }.
 */
function sanitizeSaveData(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    const e = new Error("save data must be an object of hk-* keys");
    e.code = "INVALID_SAVE"; throw e;
  }
  const keys = Object.keys(input);
  if (keys.length > MAX_SAVE_KEYS) {
    const e = new Error("save has too many keys (max " + MAX_SAVE_KEYS + ")");
    e.code = "INVALID_SAVE"; throw e;
  }
  const data = {};
  const removed = [];
  for (const k of keys) {
    if (!isSyncableKey(k)) { removed.push(k); continue; }
    const v = input[k];
    if (v === undefined) { removed.push(k); continue; }
    /* ninefix63-D: normalise to lowercase (client keys are lowercase)
       so case variants cannot duplicate/bypass balance-key merging.
       Duplicate balance keys keep the max, others last wins. */
    const nk = k.toLowerCase();
    /* ninefix67-C: server-owned keys are stripped from client
       payloads (auth.js overlays the server's values on write). */
    if (SERVER_OWNED_KEYS.indexOf(nk) !== -1) { removed.push(k); continue; }
    if (BALANCE_KEYS.indexOf(nk) !== -1) {
      /* ninefix67-C: clamp balances — a client-written 1e308 (or
         "1e999") poisoned merge-max forever and overflowed grants
         to "Infinity" (66C capped only the grant read). Non-numeric
         non-empty balances normalise to "0" instead of winning
         merges as an unparseable string. */
      const nv = clampBalance(v);
      if (nk in data) {
        const a = numericValue(data[nk]), b = numericValue(nv);
        if (a !== null && b !== null) {
          data[nk] = String(Math.max(a, b)); continue;
        }
      }
      data[nk] = nv;
      continue;
    }
    data[nk] = v;
  }
  let bytes = 0;
  try { bytes = Buffer.byteLength(JSON.stringify(data), "utf8"); }
  catch (_) {
    const e = new Error("save data is not JSON-serializable");
    e.code = "INVALID_SAVE"; throw e;
  }
  if (bytes > MAX_SAVE_BYTES) {
    const e = new Error("save too large (max " + MAX_SAVE_BYTES + " bytes)");
    e.code = "SAVE_TOO_LARGE"; throw e;
  }
  return { data, removed };
}

function isEmptyValue(v) {
  return v === null || v === undefined || v === "" || v === "0" ||
    v === "[]" || v === "{}" || v === 0 || v === false;
}
function numericValue(v) {
  const n = typeof v === "number" ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
}
/* ninefix67-C: balance values as stored strings, clamped to
   [0, MAX_BALANCE]; empty stays empty (merge keeps server value). */
function clampBalance(v) {
  if (isEmptyValue(v)) return v;
  const n = numericValue(v);
  if (n === null) return "0";
  return String(Math.min(MAX_BALANCE, Math.max(0, n)));
}
function isServerOwnedKey(key) {
  return typeof key === "string" &&
    SERVER_OWNED_KEYS.indexOf(key.toLowerCase()) !== -1;
}

/** Pure merge per the strategy documented above. Inputs are not mutated. */
function mergeSaveData(serverData, clientData) {
  const server = serverData || {};
  const client = clientData || {};
  const out = {};
  for (const k of Object.keys(server)) {
    /* ninefix63-D: normalise legacy case-variant keys on merge too. */
    if (!isSyncableKey(k)) continue;
    const nk = k.toLowerCase();
    out[nk] = BALANCE_KEYS.indexOf(nk) !== -1
      ? clampBalance(server[k]) : server[k]; /* ninefix67-C */
  }
  for (const k of Object.keys(client)) {
    if (!isSyncableKey(k)) continue;
    const nk = k.toLowerCase();
    /* ninefix67-C: client side never writes server-owned keys. */
    if (SERVER_OWNED_KEYS.indexOf(nk) !== -1) continue;
    const cv = client[k];
    if (!(nk in out)) {
      out[nk] = BALANCE_KEYS.indexOf(nk) !== -1 ? clampBalance(cv) : cv;
      continue;
    }
    const sv = out[nk];
    if (BALANCE_KEYS.indexOf(nk) !== -1) {
      const sn = numericValue(sv), cn = numericValue(cv);
      if (sn !== null && cn !== null) {
        /* ninefix67-C: clamp the merged max too, so a legacy
           poisoned server value heals instead of propagating. */
        out[nk] = clampBalance(String(Math.max(sn, cn)));
        continue;
      }
      if (cn !== null) { out[nk] = clampBalance(cv); continue; }
      if (sn !== null) { out[nk] = clampBalance(sv); continue; }
    }
    if (isEmptyValue(cv) && !isEmptyValue(sv)) continue; /* keep server */
    out[nk] = cv;
  }
  return out;
}

/* ninefix69-C: merge is a union and deletions do not propagate, so
   repeated merges with fresh keys grew the stored save without any
   cap (each client payload alone was <=512KB/200 keys, the union was
   unbounded — DB bloat and an ever-larger GET /api/save). The merged
   result must fit the same cap; a client that hits it can PUT a full
   replace, which is the documented deletion path. */
function saveWithinCap(data) {
  if (!data || typeof data !== "object") return false;
  if (Object.keys(data).length > MAX_SAVE_KEYS + SERVER_OWNED_KEYS.length) {
    return false;
  }
  try {
    return Buffer.byteLength(JSON.stringify(data), "utf8") <= MAX_SAVE_BYTES;
  } catch (_) { return false; }
}

module.exports = {
  MAX_SAVE_BYTES, MAX_SAVE_KEYS, BALANCE_KEYS, SERVER_OWNED_KEYS,
  MAX_BALANCE, isSyncableKey, isServerOwnedKey, clampBalance,
  sanitizeSaveData, mergeSaveData, saveWithinCap,
};
