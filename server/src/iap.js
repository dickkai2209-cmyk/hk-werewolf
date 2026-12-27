'use strict';
/**
 * HK Werewolf — in-app purchase verification + grants (Group C, server phase).
 *
 * Zero dependencies: Node built-ins + global fetch only. Catalogue and grant
 * maths live in ./products.js (prices copied from topup.html).
 *
 * Router contract (Group A mounts this, same ctx shape as oauth.js):
 *   const { createIAPRouter } = require('./iap');
 *   const iap = createIAPRouter(ctx);            // ctx = {config, sendJson, readBody, db}
 *   if (await iap(req, res, url)) return;        // true = handled
 *
 * Endpoints:
 *   GET  /api/iap/products        public catalogue + honest configured flags
 *   POST /api/iap/verify          auth required. Body:
 *        {platform:'apple'|'google', productId,
 *         transactionId | receipt | signedTransactionInfo   (apple)
 *         purchaseToken                                     (google)}
 *   POST /api/iap/monthly/claim   auth required; daily 30 crystals
 *   GET  /api/iap/monthly/status  auth required; pass + canClaimToday (extra)
 *
 * Config (ctx.config / ctx.config.env / ctx.env / process.env):
 *   Apple:  APPLE_IAP_KEY_ID, APPLE_IAP_ISSUER_ID, APPLE_IAP_PRIVATE_KEY
 *           (App Store Server API .p8, \n-escaped ok),
 *           APPLE_IAP_BUNDLE_ID (or APPLE_BUNDLE_ID),
 *           APPLE_IAP_SANDBOX=true  (accept Sandbox transactions; default
 *           production only — sandbox purchases are free, so they must never
 *           grant in production),
 *           APPLE_IAP_SHARED_SECRET (optional, legacy receipt fallback only)
 *   Google: GOOGLE_PLAY_PACKAGE_NAME, GOOGLE_PLAY_SERVICE_ACCOUNT_JSON
 *           (raw JSON or base64 of it; needs Android Publisher access)
 *
 * Unconfigured platform => 503 {error:'iap_not_configured', platform,
 * missing:[...]} and NO grant, ever. There is no demo/fake grant path.
 * (ctx.iapVerifiers / ctx.verifyApplePurchase / ctx.verifyGooglePurchase
 * injection bypasses the config gate — that seam exists for tests and must
 * not be wired up in production.)
 *
 * Verification depth (honest):
 *   Apple — transaction is fetched from the App Store Server API over TLS
 *     with our ES256 JWT (never trusted from the client; a client-supplied
 *     signedTransactionInfo is only mined for its transactionId, then
 *     re-fetched). The returned JWS signature is verified against the leaf
 *     x5c certificate, leaf/intermediate issuance and leaf validity are
 *     checked, plus bundleId / productId / transactionId / revocation /
 *     environment / expiry. NOT done: pinning the chain to the Apple Root
 *     CA G3 trust anchor — trust rests on the authenticated TLS fetch from
 *     Apple plus the JWS integrity check. Legacy verifyReceipt is supported
 *     only when APPLE_IAP_SHARED_SECRET is set (deprecated by Apple).
 *   Google — purchase token is checked with the Android Publisher API using
 *     a service-account OAuth token (products.get for packs,
 *     subscriptionsv2.get for the monthly pass with products.get fallback).
 *     purchaseState / subscriptionState / expiry / product are checked and
 *     the purchase is acknowledged server-side after granting. Consumable
 *     packs still need client-side consume, or the store blocks repurchase.
 *   Not done: App Store Server Notifications / Google RTDN webhooks, so
 *     refunds, revocations and subscription renewals that happen while the
 *     app is closed are not processed until the client re-verifies.
 *
 * Idempotency: keyed by transactionId (Apple transactionId; Google orderId,
 * falling back to a hash of the purchase token). Checked via
 * db.findPurchaseByTxn(transactionId) and mirrored into the save under
 * 'hk-iap-processed' in the same write as the grant, so a crash between
 * grant and db.recordPurchase cannot double-grant on retry for that user.
 * An in-process lock serialises concurrent verifies of one transaction and
 * concurrent grants/claims for one user; across multiple server instances
 * Group B's db must also enforce a UNIQUE constraint on transactionId.
 *
 * Grants read-modify the save data in the client's localStorage format
 * (Group B save.js: values are strings): 'hk-crystals' as a numeric string
 * and, for the monthly pass, 'hk-monthly-pass' as a JSON string of
 * {productId, startedAt, expiresAt (ms), lastClaimDate (Date#toDateString,
 * matching topup.html), lastClaimDay (YYYY-MM-DD Asia/Hong_Kong),
 * transactionId, platform}. Save access uses Group B's
 * db.getSave(userId) -> {data, version} / db.upsertSave(userId, data,
 * baseVersion) with version-conflict retry (alias names also accepted),
 * else user.save via db.getUserById + db.updateUser. If no save mechanism
 * exists, verify fails 503 save_not_configured BEFORE granting. Responses
 * include a `save` patch in the same string format for the client to sync.
 *
 * Save data is client-writable (PUT /api/save), so it is never the sole
 * authority: transaction idempotency and first-purchase-double also check
 * db purchases (findPurchaseByTxn / listPurchases), the monthly pass is
 * re-validated against its purchase record on claim, and each daily claim
 * is recorded as a purchase row txnId 'monthly-claim:<userId>:<HK day>'
 * so wiping the claim stamp from the save cannot re-claim. (Crystal
 * balance itself remains save-based, as Group B's save.js documents —
 * a full wallet ledger is out of scope here.)
 */

const crypto = require('node:crypto');
const {
  PRODUCTS, getProduct, listProducts, computeGrant, firstPurchaseFlagKey,
  FIRST_PURCHASE_SAVE_KEY, CRYSTALS_SAVE_KEY, MONTHLY_PASS_SAVE_KEY, PROCESSED_TXN_SAVE_KEY,
} = require('./products');
const { _internals: oauth } = require('./oauth');

const { cfg, sendJson, readBody, httpError, nowMs, fetchImpl, requireAuth, normalizePrivateKey, signEs256, decodeJwt } = oauth;

/* ------------------------------------------------------------------ config */

function truthy(v) {
  return v === true || ['1', 'true', 'yes', 'on', 'sandbox'].includes(String(v || '').trim().toLowerCase());
}

function appleIapConfig(ctx) {
  const keyId = cfg(ctx, 'APPLE_IAP_KEY_ID');
  const issuerId = cfg(ctx, 'APPLE_IAP_ISSUER_ID', 'APPLE_IAP_ISSUER');
  const privateKey = cfg(ctx, 'APPLE_IAP_PRIVATE_KEY');
  const bundleId = cfg(ctx, 'APPLE_IAP_BUNDLE_ID') || cfg(ctx, 'APPLE_BUNDLE_ID');
  const sandbox = truthy(cfg(ctx, 'APPLE_IAP_SANDBOX'))
    || String(cfg(ctx, 'APPLE_IAP_ENVIRONMENT') || '').toLowerCase() === 'sandbox';
  const sharedSecret = cfg(ctx, 'APPLE_IAP_SHARED_SECRET');
  const missing = [];
  if (!keyId) missing.push('APPLE_IAP_KEY_ID');
  if (!issuerId) missing.push('APPLE_IAP_ISSUER_ID');
  if (!privateKey) missing.push('APPLE_IAP_PRIVATE_KEY');
  if (!bundleId) missing.push('APPLE_IAP_BUNDLE_ID|APPLE_BUNDLE_ID');
  return { keyId, issuerId, privateKey, bundleId, sandbox, sharedSecret, missing, configured: missing.length === 0 };
}

function parseServiceAccount(raw) {
  if (!raw) return null;
  const attempts = [raw];
  try { attempts.push(Buffer.from(raw, 'base64').toString('utf8')); } catch { /* ignore */ }
  for (const text of attempts) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && parsed.client_email && parsed.private_key) return parsed;
    } catch { /* try next */ }
  }
  return null;
}

function googlePlayConfig(ctx) {
  const packageName = cfg(ctx, 'GOOGLE_PLAY_PACKAGE_NAME');
  const rawJson = cfg(ctx, 'GOOGLE_PLAY_SERVICE_ACCOUNT_JSON');
  const serviceAccount = parseServiceAccount(rawJson);
  const missing = [];
  if (!packageName) missing.push('GOOGLE_PLAY_PACKAGE_NAME');
  if (!rawJson) missing.push('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON');
  else if (!serviceAccount) missing.push('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON (unparseable or missing client_email/private_key)');
  return { packageName, serviceAccount, missing, configured: missing.length === 0 };
}

function platformStatus(ctx) {
  const apple = appleIapConfig(ctx);
  const google = googlePlayConfig(ctx);
  return {
    apple: { configured: apple.configured, missing: apple.missing, sandbox: apple.sandbox },
    google: { configured: google.configured, missing: google.missing },
  };
}

/* -------------------------------------------------------------------- save */

const SAVE_GETTERS = ['getSave', 'getSaveData', 'loadSave', 'getUserSave', 'readSave', 'getSaveByUserId'];
const SAVE_SETTERS = ['upsertSave', 'putSave', 'saveSave', 'setSave', 'updateSave', 'saveSaveData', 'putSaveData', 'writeSave'];
const PAIRED_SETTER = {
  getSave: 'upsertSave', getSaveData: 'putSaveData', loadSave: 'saveSave',
  getUserSave: 'upsertSave', readSave: 'writeSave', getSaveByUserId: 'upsertSave',
};

function unwrapSave(raw) {
  if (raw === null || raw === undefined) return { data: {}, wrapper: null };
  if (typeof raw === 'string') {
    try { return unwrapSave(JSON.parse(raw)); } catch { return { data: {}, wrapper: null }; }
  }
  if (typeof raw === 'object') {
    const hasSaveKeys = Object.keys(raw).some((k) => k.startsWith('hk-'));
    if (!hasSaveKeys) {
      for (const key of ['data', 'save', 'saveData', 'state']) {
        if (raw[key] && typeof raw[key] === 'object' && !Array.isArray(raw[key])) {
          return { data: { ...raw[key] }, wrapper: key, outer: raw };
        }
      }
    }
    return { data: { ...raw }, wrapper: null };
  }
  return { data: {}, wrapper: null };
}

/**
 * Load a user's save. Returns {data, store(data)} or null when the db offers
 * no save mechanism at all.
 */
async function loadSave(ctx, userId) {
  const db = ctx && ctx.db;
  if (!db) return null;
  for (const getter of SAVE_GETTERS) {
    if (typeof db[getter] === 'function') {
      const raw = await db[getter](userId);
      const { data, wrapper, outer } = unwrapSave(raw);
      return {
        data,
        version: outer && outer.version !== undefined ? outer.version : null,
        async store(next) {
          const setterName = [PAIRED_SETTER[getter], ...SAVE_SETTERS].find((n) => typeof db[n] === 'function');
          if (!setterName) throw httpError(503, 'save_not_configured', { missing: ['db.upsertSave'] });
          if (setterName === 'upsertSave') {
            // Group B: upsertSave(userId, data, baseVersion) — data is the
            // flat hk-* map itself, version-checked when baseVersion given.
            const baseVersion = outer && outer.version !== undefined ? outer.version : (raw ? undefined : 0);
            await db.upsertSave(userId, next, baseVersion);
          } else {
            const payload = wrapper ? { ...(outer || {}), [wrapper]: next } : next;
            await db[setterName](userId, payload);
          }
        },
      };
    }
  }
  if (typeof db.getUserById === 'function') {
    const user = await db.getUserById(userId);
    const rawSave = user && (user.save ?? user.saveData ?? user.data);
    if (user && (rawSave !== undefined || typeof db.updateUser === 'function' || typeof db.updateUserById === 'function')) {
      const { data } = unwrapSave(rawSave);
      return {
        data,
        async store(next) {
          const update = typeof db.updateUser === 'function' ? db.updateUser
            : typeof db.updateUserById === 'function' ? db.updateUserById : null;
          if (!update) throw httpError(503, 'save_not_configured', { missing: ['db.updateUser'] });
          await update.call(db, userId, { save: next });
        },
      };
    }
  }
  const setterName = SAVE_SETTERS.find((n) => typeof db[n] === 'function');
  if (setterName) {
    return { data: {}, async store(next) { await db[setterName](userId, next); } };
  }
  return null;
}

function crystalBalance(data) {
  const n = Number(data && data[CRYSTALS_SAVE_KEY]);
  /* ninefix66-C: cap — a client-written 1e308 balance plus a grant
     overflowed to Infinity and was written back as "Infinity". */
  return Number.isFinite(n)
    ? Math.min(1000000000, Math.max(0, Math.floor(n))) : 0;
}

function parseMonthlyPass(data) {
  let pass = data && data[MONTHLY_PASS_SAVE_KEY];
  if (typeof pass === 'string') {
    try { pass = JSON.parse(pass); } catch { pass = null; }
  }
  return pass && typeof pass === 'object' ? pass : null;
}

function parseSaveObject(value) {
  let v = value;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return {}; }
  }
  return v && typeof v === 'object' && !Array.isArray(v) ? { ...v } : {};
}

/* ------------------------------------------------------------- HK day utils */

function hkDayParts(ms) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (t) => parts.find((p) => p.type === t).value;
  return { year: get('year'), month: get('month'), day: get('day') };
}

function hkDayKey(ms) {
  const { year, month, day } = hkDayParts(ms);
  return `${year}-${month}-${day}`;
}

/** Date#toDateString() format for the HK calendar day (topup.html compares this). */
function hkDateString(ms) {
  const { year, month, day } = hkDayParts(ms);
  const d = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${weekdays[d.getUTCDay()]} ${months[d.getUTCMonth()]} ${day} ${year}`;
}

/* ------------------------------------------------------------------- locks */

const locks = new Map();

function withLock(key, fn) {
  const prior = locks.get(key) || Promise.resolve();
  const run = prior.then(fn, fn);
  const tail = run.then(() => {}, () => {});
  locks.set(key, tail);
  tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
  return run;
}

/* ------------------------------------------------------------ grant / claim */

function isVersionConflict(err) {
  return err && (err.code === 'VERSION_CONFLICT' || /version conflict/i.test(String(err.message || '')));
}

/** Prior recorded purchase of this product (first-purchase-double authority). */
async function hasPriorPurchase(ctx, userId, productId, exceptTxnId) {
  const db = ctx && ctx.db;
  if (!db) return null; // unknown
  try {
    /* ninefix102-C: scoped EXISTS when the db offers it. The old
       path listPurchases()d every row the user ever made
       (monthly-claim rows accrue daily) and JSON-parsed each
       raw, per crystal-pack verify, for one boolean. The list
       fallback stays for db doubles without the scoped query;
       semantics (same product, different txn, monthly-claim
       rows never count) are identical either way. */
    if (typeof db.hasPriorPurchase === 'function') {
      return !!(await db.hasPriorPurchase(userId, productId, exceptTxnId));
    }
    if (typeof db.listPurchases !== 'function') return null; // unknown
    const list = await db.listPurchases(userId);
    if (!Array.isArray(list)) return null;
    return list.some((r) => r && r.productId === productId
      && String(r.txnId || r.transactionId || '') !== String(exceptTxnId)
      && !String(r.txnId || '').startsWith('monthly-claim:'));
  } catch { return null; }
}

async function applyGrant(ctx, { userId, product, transactionId, platform, verified }) {
  return withLock(`user:${userId}`, async () => {
    const priorPurchase = product.type === 'crystal_pack'
      ? await hasPriorPurchase(ctx, userId, product.productId, transactionId)
      : null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await applyGrantOnce(ctx, { userId, product, transactionId, platform, verified, priorPurchase });
      } catch (err) {
        if (!isVersionConflict(err) || attempt === 2) throw err;
        // Concurrent save write (e.g. client sync): reload and re-apply.
      }
    }
    throw httpError(409, 'save_version_conflict');
  });
}

async function applyGrantOnce(ctx, { userId, product, transactionId, platform, verified, priorPurchase }) {
  const save = await loadSave(ctx, userId);
  if (!save) throw httpError(503, 'save_not_configured', { missing: ['db.getSave', 'db.upsertSave'] });
  const data = save.data;

  const processed = parseSaveObject(data[PROCESSED_TXN_SAVE_KEY]);
  if (Object.prototype.hasOwnProperty.call(processed, transactionId)) { /* ninefix64-D: 'constructor' etc. are not grants */
    /* ninefix66-C: the save mirror remembers which product the txn
       bought — replaying it as a different product must not read
       as alreadyGranted when the purchase record is missing. */
    const prior = processed[transactionId];
    if (prior && prior.productId &&
        prior.productId !== product.productId) {
      throw httpError(409, 'transaction_already_used',
        { transactionId, productId: prior.productId });
    }
    return {
      alreadyGranted: true,
      balance: crystalBalance(data),
      monthlyPass: parseMonthlyPass(data),
      grant: null,
      firstPurchaseApplied: false,
    };
  }

  const flags = parseSaveObject(data[FIRST_PURCHASE_SAVE_KEY]);
  const flagKey = firstPurchaseFlagKey(product.productId);
  /* ninefix85-C: BOTH authorities must say the double is unused.
     The purchases table alone raced: recordPurchase runs after
     applyGrant releases the per-user lock, so two parallel
     verifies of the same pack (different txn ids) each saw
     priorPurchase=false and BOTH got the first-purchase double
     (probe: 880 pack granted 1860 + 1860 instead of 1860 + 980).
     The save flag is written in the same save store as the grant
     itself, inside the per-user lock, so the second grant always
     sees it; and since ninefix67-C the flag key is server-owned
     (client save writes strip + overlay it), so it cannot be
     forged or wiped through the save API. The table check stays
     for the legacy wiped-flag case: either one saying "spent"
     blocks a second double. */
  const firstPurchase = product.type === 'crystal_pack'
    && !flags[flagKey] && !priorPurchase;
  const grant = computeGrant(product, { firstPurchase });

  const balance = crystalBalance(data) + grant.immediateCrystals;
  data[CRYSTALS_SAVE_KEY] = String(balance);

  let monthlyPass = parseMonthlyPass(data);
  if (product.type === 'monthly_pass') {
    const now = nowMs(ctx);
    const existing = monthlyPass;
    const existingExpiry = existing && Number(existing.expiresAt) > now ? Number(existing.expiresAt) : 0;
    const durationMs = product.durationDays * 24 * 60 * 60 * 1000;
    let expiresAt;
    if (verified && verified.expiresAt && Number(verified.expiresAt) > now) {
      // Store expiry is authoritative for subscriptions; an early manual
      // re-buy still extends from the current expiry.
      expiresAt = Math.max(Number(verified.expiresAt), existingExpiry ? existingExpiry + durationMs : 0);
    } else {
      expiresAt = Math.max(now, existingExpiry) + durationMs;
    }
    monthlyPass = {
      productId: product.productId,
      startedAt: existingExpiry && existing.startedAt ? existing.startedAt : now,
      expiresAt,
      // Preserve the claim stamp so renewing cannot double-claim today.
      lastClaimDate: (existing && existing.lastClaimDate) || null,
      lastClaimDay: (existing && existing.lastClaimDay) || null,
      transactionId,
      platform,
    };
    data[MONTHLY_PASS_SAVE_KEY] = JSON.stringify(monthlyPass);
  }

  if (grant.firstPurchaseApplied) {
    flags[flagKey] = { transactionId, at: nowMs(ctx) };
    data[FIRST_PURCHASE_SAVE_KEY] = JSON.stringify(flags);
  }
  /* ninefix68-C: defineProperty so a "__proto__" transaction id is
     an own mirror entry, not a prototype assignment JSON.stringify
     silently drops (mirror lost, replay guard with it). */
  Object.defineProperty(processed, transactionId, {
    value: { productId: product.productId, platform,
      totalCrystals: grant.totalCrystals, at: nowMs(ctx) },
    enumerable: true, writable: true, configurable: true,
  });
  // Cap the mirror; db.findPurchaseByTxn remains the primary record.
  const entries = Object.entries(processed);
  if (entries.length > 500) {
    entries.sort((a, b) => (a[1].at || 0) - (b[1].at || 0));
    for (const [k] of entries.slice(0, entries.length - 500)) delete processed[k];
  }
  data[PROCESSED_TXN_SAVE_KEY] = JSON.stringify(processed);

  await save.store(data);
  return { alreadyGranted: false, balance, monthlyPass, grant, firstPurchaseApplied: grant.firstPurchaseApplied };
}

function monthlyClaimTxnId(userId, dayKey) {
  return `monthly-claim:${userId}:${dayKey}`;
}

async function claimMonthly(ctx, userId) {
  return withLock(`user:${userId}`, async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await claimMonthlyOnce(ctx, userId);
      } catch (err) {
        if (!isVersionConflict(err) || attempt === 2) throw err;
      }
    }
    throw httpError(409, 'save_version_conflict');
  });
}

async function claimMonthlyOnce(ctx, userId) {
  const save = await loadSave(ctx, userId);
  if (!save) throw httpError(503, 'save_not_configured', { missing: ['db.getSave', 'db.upsertSave'] });
  const data = save.data;
  const pass = parseMonthlyPass(data);
  const now = nowMs(ctx);
  if (!pass || !(Number(pass.expiresAt) > now)) {
    throw httpError(409, 'monthly_pass_not_active', { monthlyPass: pass || null });
  }
  // The save is client-writable: re-validate the pass against its purchase
  // record when the db can answer, and cap expiry at the purchased period.
  const db = ctx && ctx.db;
  /* ninefix64-D: a client-written pass with NO transactionId used to
     skip purchase re-validation entirely and claim daily crystals
     forever. The pass must name its purchase; when the db can check,
     the record must match (below). */
  if (!pass.transactionId || typeof pass.transactionId !== 'string') {
    throw httpError(409, 'monthly_pass_not_verified', { monthlyPass: pass });
  }
  if (db && typeof db.findPurchaseByTxn === 'function') {
    const purchase = await db.findPurchaseByTxn(String(pass.transactionId));
    if (!purchase || String(purchase.userId) !== String(userId)
      || purchase.productId !== 'hk.monthly.pass') {
      throw httpError(409, 'monthly_pass_not_verified', { monthlyPass: pass });
    }
    const raw = purchase.raw && typeof purchase.raw === 'object' ? purchase.raw : {};
    const purchasedExpiry = Number(raw.grantedExpiresAt || raw.expiresAt || purchase.expiresAt || 0)
      || (purchase.createdAt ? Date.parse(purchase.createdAt) + 30 * 24 * 60 * 60 * 1000 : 0);
    if (purchasedExpiry && purchasedExpiry <= now && Number(pass.expiresAt) > purchasedExpiry) {
      throw httpError(409, 'monthly_pass_not_active', { monthlyPass: pass, reason: 'beyond_purchased_period' });
    }
  }
  const todayKey = hkDayKey(now);
  const todayString = hkDateString(now);
  const claimTxnId = monthlyClaimTxnId(userId, todayKey);
  if (db && typeof db.findPurchaseByTxn === 'function') {
    const priorClaim = await db.findPurchaseByTxn(claimTxnId);
    if (priorClaim) {
      throw httpError(409, 'already_claimed_today', {
        monthlyPass: pass, balance: crystalBalance(data), crystals: crystalBalance(data),
      });
    }
  }
  if (pass.lastClaimDay === todayKey || pass.lastClaimDate === todayString) {
    /* ninefix66-C: heal a missing claim record (recordPurchase
       failed after the original claim) so wiping the save stamp
       afterwards cannot re-claim today. */
    if (db && typeof db.recordPurchase === 'function' &&
        typeof db.findPurchaseByTxn === 'function' &&
        !(await db.findPurchaseByTxn(claimTxnId))) {
      try {
        await db.recordPurchase({
          userId, txnId: claimTxnId, transactionId: claimTxnId,
          productId: 'hk.monthly.pass', amount: 0, currency: 'HKD',
          status: 'daily_claim',
          raw: { kind: 'monthly_daily_claim', day: todayKey,
            crystals: getProduct('hk.monthly.pass').dailyCrystals,
            healed: true },
          createdAt: new Date(now).toISOString(),
        });
      } catch { /* stamp still blocks this attempt */ }
    }
    throw httpError(409, 'already_claimed_today', {
      monthlyPass: pass, balance: crystalBalance(data), crystals: crystalBalance(data),
    });
  }
  const product = getProduct('hk.monthly.pass'); /* ninefix64-D: daily amount is not client-chosen via pass.productId */
  const daily = product.dailyCrystals;
  const balance = crystalBalance(data) + daily;
  data[CRYSTALS_SAVE_KEY] = String(balance);
  const updatedPass = { ...pass, lastClaimDay: todayKey, lastClaimDate: todayString };
  data[MONTHLY_PASS_SAVE_KEY] = JSON.stringify(updatedPass);
  await save.store(data);
  // Record the claim so wiping the save stamp cannot re-claim today.
  if (db && typeof db.recordPurchase === 'function') {
    try {
      await db.recordPurchase({
        userId,
        txnId: claimTxnId,
        transactionId: claimTxnId,
        productId: 'hk.monthly.pass',
        amount: 0,
        currency: 'HKD',
        status: 'daily_claim',
        raw: { kind: 'monthly_daily_claim', day: todayKey, crystals: daily },
        createdAt: new Date(now).toISOString(),
      });
    } catch { /* save stamp still blocks a same-device re-claim */ }
  }
  return { claimed: daily, balance, monthlyPass: updatedPass };
}

/* -------------------------------------------------------- Apple verification */

function makeAppleIapJwt(apple, ctx) {
  const nowSec = Math.floor(nowMs(ctx) / 1000);
  return signEs256(
    { alg: 'ES256', kid: apple.keyId, typ: 'JWT' },
    {
      iss: apple.issuerId,
      iat: nowSec,
      exp: nowSec + 20 * 60, // App Store Server API allows at most 60 minutes
      aud: 'appstoreconnect-v1',
      bid: apple.bundleId,
    },
    apple.privateKey,
  );
}

/** Verify an App Store JWS (signedTransactionInfo) against its x5c leaf. */
function verifyAppleJws(jws) {
  const { header, payload, signingInput, signature } = decodeJwt(jws);
  if (header.alg !== 'ES256' || !Array.isArray(header.x5c) || header.x5c.length === 0) {
    throw httpError(502, 'purchase_verification_failed', { reason: 'jws_header' });
  }
  let certs;
  try {
    certs = header.x5c.map((c) => new crypto.X509Certificate(Buffer.from(c, 'base64')));
  } catch {
    throw httpError(502, 'purchase_verification_failed', { reason: 'jws_x5c_parse' });
  }
  const leaf = certs[0];
  const now = new Date();
  if (now < new Date(leaf.validFrom) || now > new Date(leaf.validTo)) {
    throw httpError(502, 'purchase_verification_failed', { reason: 'jws_leaf_expired' });
  }
  // Chain self-consistency (leaf <- intermediate <- root). The root is NOT
  // pinned to Apple Root CA G3; see the header note on trust.
  for (let i = 0; i + 1 < certs.length; i += 1) {
    let issued = false;
    try { issued = certs[i].checkIssued(certs[i + 1]); } catch { issued = false; }
    if (!issued) throw httpError(502, 'purchase_verification_failed', { reason: 'jws_chain' });
  }
  let ok = false;
  try {
    ok = crypto.verify('sha256', Buffer.from(signingInput), {
      key: leaf.publicKey, dsaEncoding: 'ieee-p1363',
    }, signature);
  } catch { ok = false; }
  if (!ok) throw httpError(502, 'purchase_verification_failed', { reason: 'jws_signature' });
  return payload;
}

function checkAppleTransaction(ctx, apple, product, txn, expectedTxnId) {
  if (txn.bundleId !== apple.bundleId) {
    throw httpError(402, 'purchase_verification_failed', { reason: 'bundle_mismatch' });
  }
  if (txn.productId !== product.productId) {
    throw httpError(402, 'purchase_verification_failed', { reason: 'product_mismatch', productId: txn.productId || null });
  }
  if (expectedTxnId && String(txn.transactionId) !== String(expectedTxnId)) {
    throw httpError(402, 'purchase_verification_failed', { reason: 'transaction_mismatch' });
  }
  if (txn.revocationDate) {
    throw httpError(402, 'purchase_revoked', { reason: txn.revocationReason ?? null });
  }
  const environment = txn.environment || (apple.sandbox ? 'Sandbox' : 'Production');
  if (!apple.sandbox && String(environment).toLowerCase() === 'sandbox') {
    throw httpError(402, 'purchase_verification_failed', { reason: 'sandbox_transaction_in_production' });
  }
  const expiresAt = txn.expiresDate ? Number(txn.expiresDate) : null;
  if (product.type === 'monthly_pass' && expiresAt && expiresAt <= nowMs(ctx)) {
    throw httpError(402, 'subscription_expired', { expiresAt });
  }
  return {
    platform: 'apple',
    transactionId: String(txn.transactionId),
    originalTransactionId: txn.originalTransactionId ? String(txn.originalTransactionId) : null,
    productId: txn.productId,
    environment,
    purchaseDate: txn.purchaseDate ? Number(txn.purchaseDate) : null,
    expiresAt,
  };
}

async function fetchAppleTransaction(ctx, apple, transactionId) {
  const hosts = apple.sandbox
    ? ['https://api.storekit-sandbox.itunes.apple.com', 'https://api.storekit.itunes.apple.com']
    : ['https://api.storekit.itunes.apple.com', 'https://api.storekit-sandbox.itunes.apple.com'];
  let jwt;
  try {
    jwt = makeAppleIapJwt(apple, ctx);
  } catch (err) {
    throw httpError(503, 'iap_not_configured', {
      platform: 'apple', missing: [], reason: 'APPLE_IAP_PRIVATE_KEY_unusable',
      detail: String(err && err.message || err),
    });
  }
  let lastStatus = null;
  for (const host of hosts) {
    let resp;
    try {
      resp = await fetchImpl(ctx)(`${host}/inApps/v1/transactions/${encodeURIComponent(transactionId)}`, {
        headers: { Authorization: `Bearer ${jwt}`, Accept: 'application/json' },
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined, /* ninefix64-D */
      });
    } catch (err) {
      throw httpError(502, 'store_unavailable', { platform: 'apple', reason: String(err && err.message || err) });
    }
    if (resp.status === 404) { lastStatus = 404; continue; } // try the other environment
    let data = null;
    try { data = await resp.json(); } catch { data = null; }
    if (!resp.ok || !data || !data.signedTransactionInfo) {
      throw httpError(502, 'purchase_verification_failed', {
        platform: 'apple', status: resp.status, reason: (data && data.errorMessage) || 'no_signed_transaction',
      });
    }
    return verifyAppleJws(data.signedTransactionInfo);
  }
  throw httpError(402, 'purchase_verification_failed', {
    platform: 'apple', status: lastStatus, reason: 'transaction_not_found',
  });
}

async function verifyAppleLegacyReceipt(ctx, apple, product, receipt) {
  const call = async (host) => {
    const resp = await fetchImpl(ctx)(host, {
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined, /* ninefix64-D */
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 'receipt-data': receipt, password: apple.sharedSecret, 'exclude-old-transactions': true }),
    });
    return resp.json();
  };
  let data = await call('https://buy.itunes.apple.com/verifyReceipt');
  if (data && data.status === 21007) data = await call('https://sandbox.itunes.apple.com/verifyReceipt');
  else if (data && data.status === 21008) data = await call('https://buy.itunes.apple.com/verifyReceipt');
  if (!data || data.status !== 0 || !data.receipt) {
    throw httpError(402, 'purchase_verification_failed', { platform: 'apple', reason: `verifyReceipt_status_${data && data.status}` });
  }
  if (data.receipt.bundle_id !== apple.bundleId) {
    throw httpError(402, 'purchase_verification_failed', { reason: 'bundle_mismatch' });
  }
  const environment = data.environment || 'Production';
  if (!apple.sandbox && String(environment).toLowerCase() === 'sandbox') {
    throw httpError(402, 'purchase_verification_failed', { reason: 'sandbox_transaction_in_production' });
  }
  const items = [...(data.latest_receipt_info || []), ...(data.receipt.in_app || [])]
    .filter((i) => i.product_id === product.productId && !i.cancellation_date_ms);
  if (items.length === 0) {
    throw httpError(402, 'purchase_verification_failed', { reason: 'product_not_in_receipt' });
  }
  items.sort((a, b) => Number(b.purchase_date_ms || 0) - Number(a.purchase_date_ms || 0));
  const item = items[0];
  const expiresAt = item.expires_date_ms ? Number(item.expires_date_ms) : null;
  if (product.type === 'monthly_pass' && expiresAt && expiresAt <= nowMs(ctx)) {
    throw httpError(402, 'subscription_expired', { expiresAt });
  }
  return {
    platform: 'apple',
    transactionId: String(item.transaction_id),
    originalTransactionId: item.original_transaction_id ? String(item.original_transaction_id) : null,
    productId: item.product_id,
    environment,
    purchaseDate: item.purchase_date_ms ? Number(item.purchase_date_ms) : null,
    expiresAt,
  };
}

async function verifyApplePurchase(ctx, apple, product, body) {
  let transactionId = body.transactionId || body.transaction_id || null;
  const signed = body.signedTransactionInfo || body.jwsRepresentation || body.signedTransaction || null;
  if (!transactionId && signed) {
    // Unverified decode ONLY to learn which transaction to re-fetch from
    // Apple; nothing in the client JWS is trusted for the grant.
    try { transactionId = decodeJwt(signed).payload.transactionId || null; } catch { transactionId = null; }
  }
  if (transactionId) {
    const txn = await fetchAppleTransaction(ctx, apple, String(transactionId));
    return checkAppleTransaction(ctx, apple, product, txn, String(transactionId));
  }
  if (body.receipt) {
    if (!apple.sharedSecret) {
      throw httpError(400, 'transaction_id_required', {
        platform: 'apple',
        reason: 'legacy receipt verification needs APPLE_IAP_SHARED_SECRET; send transactionId instead',
      });
    }
    return verifyAppleLegacyReceipt(ctx, apple, product, body.receipt);
  }
  throw httpError(400, 'missing_transaction', { platform: 'apple', reason: 'send transactionId (preferred) or receipt' });
}

/* ------------------------------------------------------- Google verification */

const googleTokenCache = new Map(); // client_email -> {token, expiresAt}
const googleTokenInflight = new Map(); /* ninefix68-C */

async function googleAccessToken(ctx, google) {
  const sa = google.serviceAccount;
  const cached = googleTokenCache.get(sa.client_email);
  if (cached && cached.expiresAt > nowMs(ctx) + 60 * 1000) return cached.token;
  /* ninefix68-C: dedupe concurrent mints on cache expiry — a verify
     burst otherwise hammered Google's token endpoint per request. */
  if (googleTokenInflight.has(sa.client_email)) {
    return googleTokenInflight.get(sa.client_email);
  }
  const run = mintGoogleAccessToken(ctx, google);
  googleTokenInflight.set(sa.client_email, run);
  run.then(() => { if (googleTokenInflight.get(sa.client_email) === run) googleTokenInflight.delete(sa.client_email); },
           () => { if (googleTokenInflight.get(sa.client_email) === run) googleTokenInflight.delete(sa.client_email); });
  return run;
}

async function mintGoogleAccessToken(ctx, google) {
  const sa = google.serviceAccount;
  const nowSec = Math.floor(nowMs(ctx) / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claims = Buffer.from(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSec,
    exp: nowSec + 3600,
  })).toString('base64url');
  let signature;
  try {
    signature = crypto.sign('sha256', Buffer.from(`${header}.${claims}`), normalizePrivateKey(sa.private_key));
  } catch (err) {
    throw httpError(503, 'iap_not_configured', {
      platform: 'google', missing: [], reason: 'GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_private_key_unusable',
      detail: String(err && err.message || err),
    });
  }
  const assertion = `${header}.${claims}.${signature.toString('base64url')}`;
  let resp;
  try {
    resp = await fetchImpl(ctx)('https://oauth2.googleapis.com/token', {
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined, /* ninefix64-D */
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion,
      }).toString(),
    });
  } catch (err) {
    throw httpError(502, 'store_unavailable', { platform: 'google', reason: String(err && err.message || err) });
  }
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data || !data.access_token) {
    throw httpError(502, 'store_unavailable', {
      platform: 'google', status: resp.status,
      reason: (data && (data.error_description || data.error)) || 'service_account_token_failed',
    });
  }
  googleTokenCache.set(sa.client_email, {
    token: data.access_token,
    expiresAt: nowMs(ctx) + (Number(data.expires_in) || 3600) * 1000,
  });
  return data.access_token;
}

async function googleApi(ctx, google, accessToken, method, path) {
  let resp;
  try {
    resp = await fetchImpl(ctx)(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(google.packageName)}${path}`, {
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined, /* ninefix64-D */
      method,
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: method === 'POST' ? '{}' : undefined,
    });
  } catch (err) {
    throw httpError(502, 'store_unavailable', { platform: 'google', reason: String(err && err.message || err) });
  }
  const data = await resp.json().catch(() => null);
  return { status: resp.status, ok: resp.ok, data };
}

async function verifyGooglePurchase(ctx, google, product, body) {
  const purchaseToken = body.purchaseToken || body.purchase_token || body.token || null;
  if (!purchaseToken) throw httpError(400, 'missing_purchase_token', { platform: 'google' });
  const accessToken = await googleAccessToken(ctx, google);
  const tokenPath = encodeURIComponent(purchaseToken);
  const tokenTxnId = `google:${crypto.createHash('sha256').update(String(purchaseToken)).digest('hex').slice(0, 32)}`;

  if (product.type === 'monthly_pass') {
    const sub = await googleApi(ctx, google, accessToken, 'GET', `/purchases/subscriptionsv2/tokens/${tokenPath}`);
    if (sub.ok && sub.data) {
      const state = sub.data.subscriptionState;
      if (!['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD'].includes(state)) {
        throw httpError(402, 'subscription_not_active', { platform: 'google', subscriptionState: state || null });
      }
      const line = (sub.data.lineItems || []).find((l) => l.productId === product.productId);
      if (!line) throw httpError(402, 'purchase_verification_failed', { reason: 'product_mismatch' });
      const expiresAt = line.expiryTime ? Date.parse(line.expiryTime) : null;
      if (expiresAt && expiresAt <= nowMs(ctx)) throw httpError(402, 'subscription_expired', { expiresAt });
      const needsAck = sub.data.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_PENDING';
      return {
        platform: 'google',
        transactionId: sub.data.latestOrderId || tokenTxnId,
        originalTransactionId: null,
        productId: product.productId,
        environment: 'Production',
        purchaseDate: sub.data.startTime ? Date.parse(sub.data.startTime) : null,
        expiresAt,
        acknowledge: needsAck
          ? () => googleApi(ctx, google, accessToken, 'POST',
            `/purchases/subscriptions/${encodeURIComponent(product.productId)}/tokens/${tokenPath}:acknowledge`)
          : null,
      };
    }
    if (sub.status !== 404) {
      throw httpError(502, 'purchase_verification_failed', { platform: 'google', status: sub.status, reason: 'subscriptionsv2_failed' });
    }
    // 404: monthly pass may have been created as an in-app product instead.
  }

  const res = await googleApi(ctx, google, accessToken, 'GET',
    `/purchases/products/${encodeURIComponent(product.productId)}/tokens/${tokenPath}`);
  if (!res.ok || !res.data) {
    throw httpError(res.status === 404 ? 402 : 502, 'purchase_verification_failed', {
      platform: 'google', status: res.status, reason: 'product_purchase_not_found',
    });
  }
  // purchaseState: 0 purchased, 1 canceled, 2 pending.
  if (res.data.purchaseState === 2) throw httpError(402, 'purchase_pending', { platform: 'google' });
  if (res.data.purchaseState !== 0) {
    throw httpError(402, 'purchase_verification_failed', { platform: 'google', reason: `purchaseState_${res.data.purchaseState}` });
  }
  const needsAck = res.data.acknowledgementState === 0;
  return {
    platform: 'google',
    transactionId: res.data.orderId || tokenTxnId,
    originalTransactionId: null,
    productId: product.productId,
    environment: 'Production',
    purchaseDate: res.data.purchaseTimeMillis ? Number(res.data.purchaseTimeMillis) : null,
    expiresAt: null,
    acknowledge: needsAck
      ? () => googleApi(ctx, google, accessToken, 'POST',
        `/purchases/products/${encodeURIComponent(product.productId)}/tokens/${tokenPath}:acknowledge`)
      : null,
  };
}

/* -------------------------------------------------------------------- flow */

function injectedVerifier(ctx, platform) {
  if (ctx.iapVerifiers && typeof ctx.iapVerifiers[platform] === 'function') return ctx.iapVerifiers[platform];
  if (platform === 'apple' && typeof ctx.verifyApplePurchase === 'function') return ctx.verifyApplePurchase;
  if (platform === 'google' && typeof ctx.verifyGooglePurchase === 'function') return ctx.verifyGooglePurchase;
  return null;
}

async function findExistingPurchase(ctx, transactionId, platform) {
  const db = ctx.db;
  if (!db || typeof db.findPurchaseByTxn !== 'function') return null;
  let found = null;
  try {
    found = await db.findPurchaseByTxn(transactionId);
  } catch {
    found = await db.findPurchaseByTxn(platform, transactionId);
  }
  if (!found && db.findPurchaseByTxn.length >= 2) {
    found = await db.findPurchaseByTxn(platform, transactionId);
  }
  return found || null;
}

function savePatch(balance, monthlyPass) {
  // Client localStorage format: strings (see Group B save.js).
  const patch = { [CRYSTALS_SAVE_KEY]: String(balance) };
  if (monthlyPass) patch[MONTHLY_PASS_SAVE_KEY] = JSON.stringify(monthlyPass);
  return patch;
}

function createIAPRouter(ctx = {}, opts = {}) {
  const context = { ...ctx, ...opts };
  /* ninefix65-C: per-user verify bound. Every verify can cost an
     outbound Apple/Google call; unlimited fake transactionIds were
     a quota/CPU flood from any (even guest) account. 30/min/user. */
  const verifyHits = new Map();
  const monthlyHits = new Map(); /* ninefix66-C: claim/status bound */
  const verifyRateLimited = (userId) => {
    const now = Date.now(), cutoff = now - 60000;
    const list = (verifyHits.get(userId) || []).filter((t) => t > cutoff);
    if (list.length >= 30) { verifyHits.set(userId, list); return true; }
    list.push(now);
    verifyHits.set(userId, list);
    if (verifyHits.size > 10000) {
      for (const [k, v] of verifyHits) {
        const kept = v.filter((t) => t > cutoff);
        if (kept.length) verifyHits.set(k, kept); else verifyHits.delete(k);
      }
    }
    return false;
  };

  return async function iapRouter(req, res, url) {
    const pathname = (url && url.pathname ? url.pathname : '/').replace(/\/+$/, '') || '/';
    const method = String((req && req.method) || 'GET').toUpperCase();
    const routes = {
      '/api/iap/products': ['GET'],
      '/api/iap/verify': ['POST'],
      '/api/iap/monthly/claim': ['POST'],
      '/api/iap/monthly/status': ['GET'],
    };
    if (!(pathname in routes)) return false;

    try {
      if (!routes[pathname].includes(method)) {
        sendJson(context, res, 405, { error: 'method_not_allowed', allow: routes[pathname] });
        return true;
      }

      if (pathname === '/api/iap/products') {
        sendJson(context, res, 200, {
          ok: true,
          products: listProducts(),
          platforms: platformStatus(context),
          note: 'priceHkd is the intended HK price; the store localised price is authoritative at checkout.',
        });
        return true;
      }

      const auth = await requireAuth(context, req);
      if (!auth) {
        sendJson(context, res, 401, { error: 'unauthorized' });
        return true;
      }
      const userId = auth.userId;

      /* ninefix66-C: monthly claim/status were unbounded (each
         costs save + purchase lookups under the user lock). */
      if (pathname.startsWith('/api/iap/monthly/')) {
        const mNow = Date.now(), mCutoff = mNow - 60000;
        const mList = (monthlyHits.get(userId) || [])
          .filter((t) => t > mCutoff);
        if (mList.length >= 60) {
          throw httpError(429, 'rate_limited', { retryAfterSec: 60 });
        }
        mList.push(mNow);
        monthlyHits.set(userId, mList);
        if (monthlyHits.size > 10000) {
          for (const [k, v] of monthlyHits) {
            const kept = v.filter((t) => t > mCutoff);
            if (kept.length) monthlyHits.set(k, kept);
            else monthlyHits.delete(k);
          }
        }
      }

      if (pathname === '/api/iap/monthly/status') {
        const save = await loadSave(context, userId);
        if (!save) throw httpError(503, 'save_not_configured', { missing: ['db.getSave', 'db.upsertSave'] });
        const pass = parseMonthlyPass(save.data);
        const now = nowMs(context);
        let active = Boolean(pass && Number(pass.expiresAt) > now);
        /* ninefix66-C: status trusted the client-writable pass
           alone (canClaimToday true for a forged pass; claim then
           rejected). Validate against the purchase record like
           claimMonthly does when the db can answer. */
        if (active && context.db &&
            typeof context.db.findPurchaseByTxn === 'function') {
          const purchase = pass.transactionId
            ? await context.db.findPurchaseByTxn(String(pass.transactionId))
            : null;
          if (!purchase || String(purchase.userId) !== String(userId) ||
              purchase.productId !== 'hk.monthly.pass') {
            active = false;
          }
        }
        let claimedToday = Boolean(pass
          && (pass.lastClaimDay === hkDayKey(now) || pass.lastClaimDate === hkDateString(now)));
        if (!claimedToday && context.db && typeof context.db.findPurchaseByTxn === 'function') {
          claimedToday = Boolean(await context.db.findPurchaseByTxn(monthlyClaimTxnId(userId, hkDayKey(now))));
        }
        sendJson(context, res, 200, {
          ok: true,
          active,
          monthlyPass: pass,
          canClaimToday: active && !claimedToday,
          claimedToday,
          dailyCrystals: getProduct('hk.monthly.pass').dailyCrystals,
          balance: crystalBalance(save.data),
          crystals: crystalBalance(save.data),
        });
        return true;
      }

      if (pathname === '/api/iap/monthly/claim') {
        const result = await claimMonthly(context, userId);
        sendJson(context, res, 200, {
          ok: true,
          claimed: result.claimed,
          grantedCrystals: result.claimed,
          balance: result.balance,
          crystals: result.balance,
          monthlyPass: result.monthlyPass,
          save: savePatch(result.balance, result.monthlyPass),
        });
        return true;
      }

      /* ------------------------------------------------------ verify ---- */
      if (verifyRateLimited(userId)) {
        throw httpError(429, 'rate_limited', { retryAfterSec: 60 });
      }
      const body = await readBody(context, req);
      const platform = String(body.platform || '').trim().toLowerCase();
      const productId = body.productId || body.product_id || null;
      if (!['apple', 'google'].includes(platform)) {
        throw httpError(400, 'invalid_platform', { platform: platform || null });
      }
      const product = getProduct(productId);
      if (!product) throw httpError(400, 'unknown_product', { productId: productId || null });

      const verifier = injectedVerifier(context, platform);
      const apple = appleIapConfig(context);
      const google = googlePlayConfig(context);
      if (!verifier) {
        const status = platform === 'apple' ? apple : google;
        if (!status.configured) {
          throw httpError(503, 'iap_not_configured', { platform, missing: status.missing });
        }
      }
      const db = context.db;
      if (!db || typeof db.recordPurchase !== 'function' || typeof db.findPurchaseByTxn !== 'function') {
        throw httpError(503, 'db_not_configured', { missing: ['db.recordPurchase', 'db.findPurchaseByTxn'] });
      }
      // Fail fast if grants have nowhere to land — before touching the store.
      const probe = await loadSave(context, userId);
      if (!probe) throw httpError(503, 'save_not_configured', { missing: ['db.getSave', 'db.upsertSave'] });

      /* ninefix66-C: include every alias the verifiers accept
         (body.token, jwsRepresentation, signedTransaction) — those
         fell into the shared 'unknown' preliminary lock. */
      const preliminaryToken = body.purchaseToken ||
        body.purchase_token || body.token || null;
      const preliminaryJws = body.signedTransactionInfo ||
        body.jwsRepresentation || body.signedTransaction || null;
      const preliminaryId = body.transactionId || body.transaction_id
        || (preliminaryToken
          ? `token:${crypto.createHash('sha256').update(String(preliminaryToken)).digest('hex')}`
          : null)
        || (body.receipt ? `receipt:${crypto.createHash('sha256').update(String(body.receipt)).digest('hex')}` : null)
        || (preliminaryJws ? `jws:${crypto.createHash('sha256').update(String(preliminaryJws)).digest('hex')}` : null)
        || 'unknown';

      const outcome = await withLock(`txn:${platform}:${preliminaryId}`, async () => {
        // Fast idempotency path when the client already knows the txn id.
        if (body.transactionId || body.transaction_id) {
          const existing = await findExistingPurchase(context, String(body.transactionId || body.transaction_id), platform);
          if (existing) return { existing };
        }

        let verified;
        if (verifier) {
          const out = await verifier({ platform, product, productId: product.productId, body, userId, ctx: context });
          if (!out || out === false || out.ok === false || out.valid === false) {
            throw httpError(402, 'purchase_verification_failed', { platform });
          }
          verified = out === true ? {} : out;
          verified = {
            platform,
            transactionId: String(verified.transactionId || body.transactionId || body.transaction_id || preliminaryId),
            originalTransactionId: verified.originalTransactionId || null,
            productId: verified.productId || product.productId,
            environment: verified.environment || 'Production',
            purchaseDate: verified.purchaseDate || null,
            expiresAt: verified.expiresAt || null,
            acknowledge: typeof verified.acknowledge === 'function' ? verified.acknowledge : null,
          };
        } else if (platform === 'apple') {
          verified = await verifyApplePurchase(context, apple, product, body);
        } else {
          verified = await verifyGooglePurchase(context, google, product, body);
        }
        if (verified.productId !== product.productId) {
          throw httpError(402, 'purchase_verification_failed', { reason: 'product_mismatch', productId: verified.productId });
        }

        /* ninefix65-C: serialize on the VERIFIED transaction id too.
           Two accounts presenting the same purchase via different
           preliminary ids (signedTransactionInfo vs transactionId)
           both passed the existing-check and both got granted; the
           purchase record then deduped only the second record, not
           the grant. Recheck + grant + record now run under one
           per-transaction lock (skipped when it is the preliminary
           lock we already hold — same key would self-deadlock). */
        const verifiedKey = `txn:${platform}:${verified.transactionId}`;
        const grantOnce = async () => {
        const existing = await findExistingPurchase(context, verified.transactionId, platform);
        if (existing) return { existing, verified };

        const granted = await applyGrant(context, {
          userId, product, transactionId: verified.transactionId, platform, verified,
        });
        if (granted.alreadyGranted) {
          /* ninefix66-C: heal the purchase record — if the original
             recordPurchase failed after granting, no record existed
             and ANOTHER account could verify the same txn and get
             granted too (the save mirror only guards this user).
             recordPurchase is idempotent by txnId. Also retry a
             failed store acknowledgement. */
          try {
            await db.recordPurchase({
              userId, txnId: verified.transactionId,
              transactionId: verified.transactionId, platform,
              productId: product.productId, amount: product.priceHkd,
              priceHkd: product.priceHkd, currency: product.currency,
              status: 'granted',
              originalTransactionId: verified.originalTransactionId || null,
              environment: verified.environment || null,
              raw: { platform, healed: true,
                originalTransactionId: verified.originalTransactionId || null,
                environment: verified.environment || null,
                purchasedAt: verified.purchaseDate || null,
                expiresAt: verified.expiresAt || null,
                grantedExpiresAt: (granted.monthlyPass &&
                  granted.monthlyPass.expiresAt) || null },
              purchasedAt: verified.purchaseDate || null,
              expiresAt: verified.expiresAt ||
                (granted.monthlyPass && granted.monthlyPass.expiresAt) || null,
              createdAt: new Date(nowMs(context)).toISOString(),
            });
          } catch { /* next retry heals again */ }
          if (verified.acknowledge) {
            try { await verified.acknowledge(); } catch { /* best effort */ }
          }
          return { existing: { transactionId: verified.transactionId }, verified, granted };
        }

        let recorded = true;
        let recordWarning = null;
        try {
          const record = await db.recordPurchase({
            // Group B db shape: {userId, txnId, productId, amount, currency,
            // status, raw, createdAt}; extra fields kept for other backends.
            userId,
            txnId: verified.transactionId,
            transactionId: verified.transactionId,
            platform,
            productId: product.productId,
            amount: product.priceHkd,
            priceHkd: product.priceHkd,
            currency: product.currency,
            status: 'granted',
            originalTransactionId: verified.originalTransactionId || null,
            environment: verified.environment || null,
            raw: {
              platform,
              originalTransactionId: verified.originalTransactionId || null,
              environment: verified.environment || null,
              baseCrystals: granted.grant.baseCrystals,
              bonusCrystals: granted.grant.bonusCrystals,
              firstPurchaseDoubleCrystals: granted.grant.firstPurchaseDoubleCrystals,
              totalCrystals: granted.grant.totalCrystals,
              firstPurchaseApplied: granted.firstPurchaseApplied,
              purchasedAt: verified.purchaseDate || null,
              expiresAt: verified.expiresAt || null,
              grantedExpiresAt: (granted.monthlyPass && granted.monthlyPass.expiresAt) || null,
            },
            purchasedAt: verified.purchaseDate || null,
            expiresAt: verified.expiresAt || (granted.monthlyPass && granted.monthlyPass.expiresAt) || null,
            createdAt: new Date(nowMs(context)).toISOString(),
          });
          if (record && record.duplicate) {
            recorded = false;
            recordWarning = 'purchase_record_already_existed';
          }
        } catch (err) {
          // Grant is already mirrored in the save (hk-iap-processed), so a
          // retry will not double-grant this user; surface the warning.
          recorded = false;
          recordWarning = String(err && err.message || err);
        }

        let acknowledged = null;
        if (verified.acknowledge) {
          try {
            const ack = await verified.acknowledge();
            acknowledged = !(ack && ack.ok === false);
          } catch { acknowledged = false; }
        }
        return { verified, granted, recorded, recordWarning, acknowledged };
        };
        return verifiedKey === `txn:${platform}:${preliminaryId}`
          ? grantOnce() : withLock(verifiedKey, grantOnce);
      });

      if (outcome.existing) {
        const existing = outcome.existing;
        const owner = existing.userId ?? existing.user_id ?? null;
        /* ninefix66-C: a real purchase record with owner null is an
           anonymised deleted-account purchase — replaying it must
           409, not read as this user's alreadyGranted. (The
           synthetic save-mirror existing has no userId key.) */
        const anonymised = owner === null &&
          ('userId' in existing || 'user_id' in existing);
        if (anonymised ||
            (owner !== null && String(owner) !== String(userId))) {
          throw httpError(409, 'transaction_already_used', { transactionId: existing.txnId || existing.transactionId || preliminaryId });
        }
        if (existing.productId && existing.productId !== product.productId) {
          throw httpError(409, 'transaction_already_used', {
            transactionId: existing.txnId || existing.transactionId || preliminaryId, productId: existing.productId,
          });
        }
        const save = await loadSave(context, userId);
        const balance = save ? crystalBalance(save.data) : null;
        const pass = save ? parseMonthlyPass(save.data) : null;
        sendJson(context, res, 200, {
          ok: true,
          alreadyGranted: true,
          grantedCrystals: 0,
          platform,
          productId: product.productId,
          transactionId: existing.txnId || existing.transactionId || (outcome.verified && outcome.verified.transactionId) || preliminaryId,
          balance,
          crystals: balance,
          monthlyPass: pass,
          save: balance === null ? null : savePatch(balance, pass),
        });
        return true;
      }

      const { verified, granted } = outcome;
      sendJson(context, res, 200, {
        ok: true,
        alreadyGranted: false,
        platform,
        productId: product.productId,
        transactionId: verified.transactionId,
        environment: verified.environment || null,
        grant: granted.grant,
        grantedCrystals: granted.grant.totalCrystals,
        firstPurchaseApplied: granted.firstPurchaseApplied,
        balance: granted.balance,
        crystals: granted.balance,
        monthlyPass: granted.monthlyPass,
        recorded: outcome.recorded,
        ...(outcome.recordWarning ? { recordWarning: outcome.recordWarning } : {}),
        ...(outcome.acknowledged !== null && outcome.acknowledged !== undefined
          ? { acknowledged: outcome.acknowledged } : {}),
        save: savePatch(granted.balance, granted.monthlyPass),
      });
      return true;
    } catch (err) {
      if (err && err.status && err.code) {
        sendJson(context, res, err.status, { error: err.code, ...(err.extra || {}) });
      } else {
        if (context.logger && typeof context.logger.error === 'function') context.logger.error(err);
        else console.error('[iap]', err && err.message);
        sendJson(context, res, 500, { error: 'internal_error' });
      }
      return true;
    }
  };
}

module.exports = createIAPRouter;
module.exports.createIAPRouter = createIAPRouter;
module.exports.createIapRouter = createIAPRouter;
module.exports.default = createIAPRouter;
module.exports.PRODUCTS = PRODUCTS;
module.exports._internals = {
  appleIapConfig,
  googlePlayConfig,
  platformStatus,
  loadSave,
  crystalBalance,
  parseMonthlyPass,
  hkDayKey,
  hkDateString,
  applyGrant,
  claimMonthly,
  makeAppleIapJwt,
  verifyAppleJws,
  verifyApplePurchase,
  verifyGooglePurchase,
  parseServiceAccount,
};
