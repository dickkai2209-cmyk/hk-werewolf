'use strict';
/**
 * Group C tests: OAuth (Apple/Google) + IAP catalogue/verify/monthly claim.
 * Run: node --test server/test/oauth-iap.test.js
 *
 * No network: provider JWKS / token / store endpoints are mocked via
 * ctx.fetch, and store verification is also exercised through the
 * ctx.iapVerifiers injection seam. The mock db mirrors Group B's shapes
 * (getSave -> {data, version}, upsertSave(userId, data, baseVersion),
 * recordPurchase({txnId, amount, raw}), findPurchaseByTxn(txnId)).
 * Tokens are real Group B tokens (auth.signToken + resolveSecret), so the
 * IAP auth path runs through auth.authenticate exactly as in production.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { createOAuthRouter, _internals: oauth } = require('../src/oauth');
const { createIAPRouter, _internals: iap } = require('../src/iap');
const products = require('../src/products');

const ENV_KEYS = [
  'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI',
  'APPLE_CLIENT_ID', 'APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY',
  'APPLE_REDIRECT_URI', 'APPLE_BUNDLE_ID', 'CLIENT_URL',
  'APPLE_IAP_KEY_ID', 'APPLE_IAP_ISSUER_ID', 'APPLE_IAP_PRIVATE_KEY',
  'APPLE_IAP_BUNDLE_ID', 'APPLE_IAP_SANDBOX', 'APPLE_IAP_SHARED_SECRET',
  'GOOGLE_PLAY_PACKAGE_NAME', 'GOOGLE_PLAY_SERVICE_ACCOUNT_JSON',
];
const savedEnv = {};
for (const k of ENV_KEYS) { savedEnv[k] = process.env[k]; delete process.env[k]; }
test.after(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

/* ------------------------------------------------------------------ mocks */

function mockDb() {
  const users = new Map();
  const saves = new Map();
  const purchases = new Map();
  let seq = 0;
  const clone = (v) => JSON.parse(JSON.stringify(v));
  return {
    users, saves, purchases,
    getUserByEmail(email) {
      const e = String(email || '').toLowerCase();
      for (const u of users.values()) if (u.email === e) return clone(u);
      return null;
    },
    getUserById(id) {
      const u = users.get(String(id));
      return u ? clone(u) : null;
    },
    getUserByProvider(provider, providerId) {
      for (const u of users.values()) {
        if (u.provider === provider && u.providerId === String(providerId)) return clone(u);
      }
      return null;
    },
    createUser(u) {
      seq += 1;
      const user = {
        id: `u_${seq}`,
        email: u.email ? String(u.email).toLowerCase() : null,
        passHash: u.passHash || null,
        provider: u.provider || 'email',
        providerId: u.providerId || null,
        name: u.name || null,
        createdAt: new Date().toISOString(),
      };
      users.set(user.id, user);
      return clone(user);
    },
    updateUser(id, patch) {
      const cur = users.get(String(id));
      if (!cur) throw new Error('USER_NOT_FOUND');
      const next = { ...cur, ...patch, id: cur.id };
      users.set(cur.id, next);
      return clone(next);
    },
    getSave(userId) {
      const s = saves.get(String(userId));
      return s ? clone(s) : null;
    },
    upsertSave(userId, data, baseVersion) {
      const uid = String(userId);
      const cur = saves.get(uid);
      const curVersion = cur ? cur.version : 0;
      if (baseVersion !== undefined && baseVersion !== null && Number(baseVersion) !== curVersion) {
        const err = new Error('save version conflict');
        err.code = 'VERSION_CONFLICT';
        throw err;
      }
      const rec = { userId: uid, data: clone(data || {}), version: curVersion + 1, updatedAt: new Date().toISOString() };
      saves.set(uid, rec);
      return clone(rec);
    },
    recordPurchase(p) {
      const existing = purchases.get(String(p.txnId));
      if (existing) return { ...clone(existing), duplicate: true };
      seq += 1;
      const rec = {
        id: `p_${seq}`, userId: p.userId || null, txnId: String(p.txnId),
        productId: p.productId || null, amount: p.amount ?? null,
        currency: p.currency || null, status: p.status || 'recorded',
        raw: p.raw ?? null, createdAt: p.createdAt || new Date().toISOString(),
      };
      purchases.set(rec.txnId, rec);
      return { ...clone(rec), duplicate: false };
    },
    findPurchaseByTxn(txnId) {
      const r = purchases.get(String(txnId));
      return r ? clone(r) : null;
    },
    listPurchases(userId) {
      return [...purchases.values()].filter((r) => r.userId === String(userId)).map(clone);
    },
  };
}

function makeCtx(overrides = {}) {
  const db = overrides.db || mockDb();
  const ctx = {
    config: { JWT_SECRET: 'test-secret', CLIENT_URL: 'https://game.example/play' },
    db,
    sendJson(res, status, body) { res.status = status; res.body = body; },
    // Group A readBody shape: parsed JSON, or {_raw} for non-JSON.
    readBody: async (req) => (req.body === undefined ? {} : req.body),
    logger: { error() {} },
    ...overrides,
  };
  ctx.db = db;
  return ctx;
}

async function call(router, method, urlPath, { body, headers } = {}) {
  const req = { method, headers: headers || {}, body };
  const res = {
    status: null, body: null, headers: {},
    writeHead(status, hdrs) { this.status = status; Object.assign(this.headers, hdrs || {}); },
    setHeader(k, v) { this.headers[k] = v; },
    end() {},
  };
  const handled = await router(req, res, new URL(urlPath, 'http://localhost'));
  return { handled, res };
}

async function seedUserWithToken(ctx, email = 'player@example.com') {
  const user = ctx.db.createUser({ email, provider: 'email', name: 'Player' });
  const token = await oauth.issueToken(ctx, user, 'email');
  return { user, token, headers: { authorization: `Bearer ${token}` } };
}

function rsaKeypair() {
  return crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
}

function signRs256(privateKey, kid, payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.sign('sha256', Buffer.from(`${header}.${body}`), privateKey);
  return `${header}.${body}.${sig.toString('base64url')}`;
}

function jwksResponse(publicKey, kid) {
  const jwk = publicKey.export({ format: 'jwk' });
  return { ok: true, status: 200, json: async () => ({ keys: [{ ...jwk, kid, alg: 'RS256', use: 'sig' }] }) };
}

const nowSec = () => Math.floor(Date.now() / 1000);

/* ------------------------------------------------------------------ tests */

test('providers disabled: honest flags, 503 with missing env, no fake login', async () => {
  const ctx = makeCtx({ config: { JWT_SECRET: 'test-secret' } });
  const router = createOAuthRouter(ctx);

  const { handled, res } = await call(router, 'GET', '/api/auth/providers');
  assert.equal(handled, true);
  assert.equal(res.status, 200);
  assert.equal(res.body.google, false);
  assert.equal(res.body.apple, false);
  assert.deepEqual(res.body.providers.google.missing,
    ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI']);
  assert.equal(res.body.providers.apple.webEnabled, false);
  assert.equal(res.body.providers.apple.nativeEnabled, false);
  assert.ok(res.body.providers.apple.missing.includes('APPLE_PRIVATE_KEY'));

  const google = await call(router, 'GET', '/auth/google');
  assert.equal(google.res.status, 503);
  assert.equal(google.res.body.error, 'provider_not_configured');
  assert.ok(google.res.body.missing.includes('GOOGLE_CLIENT_SECRET'));

  const appleNative = await call(router, 'POST', '/auth/apple', { body: { identityToken: 'x.y.z' } });
  assert.equal(appleNative.res.status, 503);
  assert.equal(appleNative.res.body.error, 'provider_not_configured');

  const unknown = await call(router, 'GET', '/api/rooms');
  assert.equal(unknown.handled, false);
  assert.equal(ctx.db.users.size, 0, 'no user may be created while disabled');
});

test('catalogue prices/grants match topup.html (ninefix64 IAP-A: topup shows no prices)', async () => {
  const topup = fs.readFileSync(
    path.join(__dirname, '..', '..', 'homepage-hotspots', 'topup.html'), 'utf8');
  // ninefix64 merge: IAP-A 首版未開放儲值 — topup.html deliberately has no
  // prices / packs / purchase buttons (ninefix29), so the old assertions
  // against price text in the page can never pass. Assert the IAP-A page
  // state instead, and pin the catalogue values directly in products.js
  // (unchanged prices/grants) so a catalogue drift still fails here.
  assert.match(topup, /首版未開放儲值/);
  assert.doesNotMatch(topup, /data-pack=/);
  assert.doesNotMatch(topup, /HK\$\d/);
  // Monthly pass: HK$38, 即得 300, 每日 30.
  const monthly = products.getProduct('hk.monthly.pass');
  assert.equal(monthly.priceHkd, 38);
  assert.equal(monthly.immediateCrystals, 300);
  assert.equal(monthly.dailyCrystals, 30);
  // Packs: base / price / bonus pinned to the catalogue table.
  const expected = [
    [80, 8, 0], [400, 38, 20], [880, 78, 100],
    [1880, 158, 300], [4880, 388, 1000], [10480, 788, 2600],
  ];
  for (const [pack, price, bonus] of expected) {
    const product = products.getProduct(`hk.crystals.${pack}`);
    assert.ok(product, `product hk.crystals.${pack} exists`);
    assert.equal(product.baseCrystals, pack);
    assert.equal(product.priceHkd, price);
    assert.equal(product.bonusCrystals, bonus);
    // 首充雙倍 maths: pack + bonus + pack.
    assert.equal(products.computeGrant(product, { firstPurchase: true }).totalCrystals,
      pack + bonus + pack);
    assert.equal(products.computeGrant(product, { firstPurchase: false }).totalCrystals,
      pack + bonus);
  }
  assert.equal(products.PRODUCTS.length, 7);
});
test('iap products flags + verify unconfigured 503 with no grant; auth required', async () => {
  const ctx = makeCtx();
  const router = createIAPRouter(ctx);
  const { user, headers } = await seedUserWithToken(ctx);
  ctx.db.upsertSave(user.id, { 'hk-crystals': '50' });

  const list = await call(router, 'GET', '/api/iap/products');
  assert.equal(list.res.status, 200);
  assert.equal(list.res.body.products.length, 7);
  assert.equal(list.res.body.platforms.apple.configured, false);
  assert.ok(list.res.body.platforms.apple.missing.includes('APPLE_IAP_PRIVATE_KEY'));
  assert.equal(list.res.body.platforms.google.configured, false);
  assert.ok(list.res.body.platforms.google.missing.includes('GOOGLE_PLAY_PACKAGE_NAME'));

  const unauth = await call(router, 'POST', '/api/iap/verify', {
    body: { platform: 'apple', productId: 'hk.crystals.80', transactionId: 't1' },
  });
  assert.equal(unauth.res.status, 401);

  for (const body of [
    { platform: 'apple', productId: 'hk.crystals.80', transactionId: 't1' },
    { platform: 'google', productId: 'hk.crystals.80', purchaseToken: 'tok' },
  ]) {
    const r = await call(router, 'POST', '/api/iap/verify', { body, headers });
    assert.equal(r.res.status, 503);
    assert.equal(r.res.body.error, 'iap_not_configured');
    assert.ok(Array.isArray(r.res.body.missing) && r.res.body.missing.length > 0);
  }

  const unknown = await call(router, 'POST', '/api/iap/verify', {
    body: { platform: 'apple', productId: 'hk.crystals.999', transactionId: 't2' }, headers,
  });
  assert.equal(unknown.res.status, 400);
  assert.equal(unknown.res.body.error, 'unknown_product');

  assert.equal(ctx.db.getSave(user.id).data['hk-crystals'], '50', 'no grant while unconfigured');
  assert.equal(ctx.db.purchases.size, 0);
});

test('verify grant + idempotency + first-purchase double (mock verifier)', async () => {
  const ctx = makeCtx({
    iapVerifiers: {
      apple: async ({ body, product }) => ({
        transactionId: body.transactionId, productId: product.productId, environment: 'Sandbox',
      }),
    },
  });
  const router = createIAPRouter(ctx);
  const { user, headers } = await seedUserWithToken(ctx);

  // 880 pack first purchase: 880 + 100 bonus + 880 double = 1860.
  const first = await call(router, 'POST', '/api/iap/verify', {
    body: { platform: 'apple', productId: 'hk.crystals.880', transactionId: 'txn-1' }, headers,
  });
  assert.equal(first.res.status, 200);
  assert.equal(first.res.body.alreadyGranted, false);
  assert.equal(first.res.body.grantedCrystals, 1860);
  assert.equal(first.res.body.firstPurchaseApplied, true);
  assert.equal(first.res.body.balance, 1860);
  assert.equal(first.res.body.save['hk-crystals'], '1860', 'save patch in client string format');
  assert.equal(ctx.db.getSave(user.id).data['hk-crystals'], '1860');
  const record = ctx.db.findPurchaseByTxn('txn-1');
  assert.equal(record.amount, 78);
  assert.equal(record.raw.totalCrystals, 1860);

  // Same transaction again: idempotent, no second grant.
  const repeat = await call(router, 'POST', '/api/iap/verify', {
    body: { platform: 'apple', productId: 'hk.crystals.880', transactionId: 'txn-1' }, headers,
  });
  assert.equal(repeat.res.status, 200);
  assert.equal(repeat.res.body.alreadyGranted, true);
  assert.equal(repeat.res.body.grantedCrystals, 0);
  assert.equal(repeat.res.body.balance, 1860);
  assert.equal(ctx.db.purchases.size, 1);

  // Wipe the save first-purchase flag (client-writable): purchases table
  // must still prevent a second double.
  const save = ctx.db.getSave(user.id);
  const tampered = { ...save.data };
  delete tampered['hk-iap-first-purchase'];
  ctx.db.upsertSave(user.id, tampered, save.version);

  const second = await call(router, 'POST', '/api/iap/verify', {
    body: { platform: 'apple', productId: 'hk.crystals.880', transactionId: 'txn-2' }, headers,
  });
  assert.equal(second.res.body.grantedCrystals, 980, '880 + 100, no second double');
  assert.equal(second.res.body.firstPurchaseApplied, false);
  assert.equal(second.res.body.balance, 2840);

  // Another account presenting the same transaction: conflict, no grant.
  const other = await seedUserWithToken(ctx, 'other@example.com');
  const stolen = await call(router, 'POST', '/api/iap/verify', {
    body: { platform: 'apple', productId: 'hk.crystals.880', transactionId: 'txn-1' },
    headers: other.headers,
  });
  assert.equal(stolen.res.status, 409);
  assert.equal(stolen.res.body.error, 'transaction_already_used');
  assert.equal(ctx.db.getSave(other.user.id), null);
});

test('monthly pass grant, daily claim once, forged pass rejected', async () => {
  const ctx = makeCtx({
    iapVerifiers: {
      google: async ({ body, product }) => ({
        transactionId: body.transactionId, productId: product.productId,
      }),
    },
  });
  const router = createIAPRouter(ctx);
  const { user, headers } = await seedUserWithToken(ctx);

  const buy = await call(router, 'POST', '/api/iap/verify', {
    body: { platform: 'google', productId: 'hk.monthly.pass', transactionId: 'order-1', purchaseToken: 'tok' },
    headers,
  });
  assert.equal(buy.res.status, 200);
  assert.equal(buy.res.body.grantedCrystals, 300);
  assert.equal(buy.res.body.balance, 300);
  const pass = buy.res.body.monthlyPass;
  assert.ok(pass.expiresAt > Date.now() + 29 * 864e5 && pass.expiresAt < Date.now() + 31 * 864e5);
  assert.equal(JSON.parse(ctx.db.getSave(user.id).data['hk-monthly-pass']).transactionId, 'order-1');

  const status1 = await call(router, 'GET', '/api/iap/monthly/status', { headers });
  assert.equal(status1.res.body.active, true);
  assert.equal(status1.res.body.canClaimToday, true);

  const claim = await call(router, 'POST', '/api/iap/monthly/claim', { body: {}, headers });
  assert.equal(claim.res.status, 200);
  assert.equal(claim.res.body.claimed, 30);
  assert.equal(claim.res.body.balance, 330);

  const again = await call(router, 'POST', '/api/iap/monthly/claim', { body: {}, headers });
  assert.equal(again.res.status, 409);
  assert.equal(again.res.body.error, 'already_claimed_today');

  // Wipe the claim stamp from the client-writable save: claim record blocks.
  const save = ctx.db.getSave(user.id);
  const wipedPass = JSON.parse(save.data['hk-monthly-pass']);
  wipedPass.lastClaimDay = null;
  wipedPass.lastClaimDate = null;
  ctx.db.upsertSave(user.id,
    { ...save.data, 'hk-monthly-pass': JSON.stringify(wipedPass) }, save.version);
  const afterWipe = await call(router, 'POST', '/api/iap/monthly/claim', { body: {}, headers });
  assert.equal(afterWipe.res.status, 409);
  assert.equal(ctx.db.getSave(user.id).data['hk-crystals'], '330');

  // Forged pass in save with no purchase record: no claim.
  const forger = await seedUserWithToken(ctx, 'forger@example.com');
  ctx.db.upsertSave(forger.user.id, {
    'hk-crystals': '0',
    'hk-monthly-pass': JSON.stringify({
      productId: 'hk.monthly.pass', expiresAt: Date.now() + 864e5, transactionId: 'fake-txn',
    }),
  });
  const forged = await call(router, 'POST', '/api/iap/monthly/claim',
    { body: {}, headers: forger.headers });
  assert.equal(forged.res.status, 409);
  assert.equal(forged.res.body.error, 'monthly_pass_not_verified');
  assert.equal(ctx.db.getSave(forger.user.id).data['hk-crystals'], '0');
});

test('google web OAuth: consent redirect, JWKS-verified callback, token fragment', async () => {
  oauth._clearJwksCache();
  const { publicKey, privateKey } = rsaKeypair();
  let nonce = null;
  const fetchMock = async (url, opts) => {
    if (String(url).includes('oauth2.googleapis.com/token')) {
      assert.match(String(opts.body), /grant_type=authorization_code/);
      const idToken = signRs256(privateKey, 'g1', {
        iss: 'https://accounts.google.com', aud: 'google-client-id', sub: 'g-sub-1',
        email: 'wolf@example.com', email_verified: true, name: 'Wolf', nonce,
        iat: nowSec(), exp: nowSec() + 3600,
      });
      return { ok: true, status: 200, json: async () => ({ id_token: idToken, access_token: 'at' }) };
    }
    if (String(url).includes('googleapis.com/oauth2/v3/certs')) return jwksResponse(publicKey, 'g1');
    throw new Error(`unexpected fetch ${url}`);
  };
  const ctx = makeCtx({
    config: {
      JWT_SECRET: 'test-secret', CLIENT_URL: 'https://game.example/play',
      GOOGLE_CLIENT_ID: 'google-client-id', GOOGLE_CLIENT_SECRET: 'g-secret',
      GOOGLE_REDIRECT_URI: 'https://api.example/auth/google/callback',
    },
    fetch: fetchMock,
  });
  const router = createOAuthRouter(ctx);

  const providers = await call(router, 'GET', '/api/auth/providers');
  assert.equal(providers.res.body.google, true);

  const start = await call(router, 'GET', '/auth/google');
  assert.equal(start.res.status, 302);
  const consent = new URL(start.res.headers.Location);
  assert.equal(consent.origin + consent.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(consent.searchParams.get('client_id'), 'google-client-id');
  nonce = consent.searchParams.get('nonce');
  const state = consent.searchParams.get('state');
  assert.ok(state && nonce);

  const callback = await call(router, 'GET',
    `/auth/google/callback?code=auth-code&state=${encodeURIComponent(state)}`);
  assert.equal(callback.res.status, 302);
  const target = new URL(callback.res.headers.Location);
  assert.equal(target.origin + target.pathname, 'https://game.example/play');
  const fragment = new URLSearchParams(target.hash.slice(1));
  const token = fragment.get('token');
  assert.ok(token);
  assert.equal(fragment.get('provider'), 'google');

  // Token must verify with Group B's own verifier + secret.
  const auth = require('../src/auth');
  const payload = auth.verifyToken(token, 'test-secret');
  const user = ctx.db.getUserByEmail('wolf@example.com');
  assert.ok(user);
  assert.equal(payload.sub, user.id);
  assert.equal(user.provider, 'google');
  assert.equal(user.providerId, 'g-sub-1');

  // Bad state is rejected before any exchange.
  const badState = await call(router, 'GET', '/auth/google/callback?code=x&state=forged.state');
  assert.equal(badState.res.status, 400);
  assert.equal(ctx.db.users.size, 1);
});

test('apple native identity token: JWKS verify, audience enforced', async () => {
  oauth._clearJwksCache();
  const { publicKey, privateKey } = rsaKeypair();
  const ctx = makeCtx({
    config: { JWT_SECRET: 'test-secret', APPLE_BUNDLE_ID: 'hk.example.werewolf' },
    fetch: async (url) => {
      assert.ok(String(url).includes('appleid.apple.com/auth/keys'));
      return jwksResponse(publicKey, 'a1');
    },
  });
  const router = createOAuthRouter(ctx);

  const providers = await call(router, 'GET', '/api/auth/providers');
  assert.equal(providers.res.body.providers.apple.nativeEnabled, true);
  assert.equal(providers.res.body.providers.apple.webEnabled, false);

  const identityToken = signRs256(privateKey, 'a1', {
    iss: 'https://appleid.apple.com', aud: 'hk.example.werewolf', sub: 'apple-sub-1',
    email: 'relay@privaterelay.appleid.com', email_verified: 'true',
    iat: nowSec(), exp: nowSec() + 600,
  });
  const login = await call(router, 'POST', '/auth/apple', {
    body: { identityToken, fullName: { givenName: 'Ah', familyName: 'Kit' } },
  });
  assert.equal(login.res.status, 200);
  assert.ok(login.res.body.token);
  assert.equal(login.res.body.user.name, 'Ah Kit');
  assert.equal(login.res.body.provider, 'apple');

  const wrongAud = signRs256(privateKey, 'a1', {
    iss: 'https://appleid.apple.com', aud: 'com.someone.else', sub: 'apple-sub-2',
    iat: nowSec(), exp: nowSec() + 600,
  });
  const rejected = await call(router, 'POST', '/auth/apple', { body: { identityToken: wrongAud } });
  assert.equal(rejected.res.status, 401);
  assert.equal(ctx.db.users.size, 1);
});

test('apple web flow: ES256 client_secret, form_post callback via {_raw}', async () => {
  oauth._clearJwksCache();
  const rsa = rsaKeypair();
  const ec = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const ecPem = ec.privateKey.export({ type: 'pkcs8', format: 'pem' });
  let nonce = null;
  let sawClientSecret = null;
  const ctx = makeCtx({
    config: {
      JWT_SECRET: 'test-secret', CLIENT_URL: 'https://game.example/play',
      APPLE_CLIENT_ID: 'hk.example.werewolf.web', APPLE_TEAM_ID: 'TEAM123456',
      APPLE_KEY_ID: 'KEY1234567',
      APPLE_PRIVATE_KEY: ecPem.replace(/\n/g, '\\n'), // env-escaped form
      APPLE_REDIRECT_URI: 'https://api.example/auth/apple/callback',
      APPLE_BUNDLE_ID: 'hk.example.werewolf',
    },
    fetch: async (url, opts) => {
      if (String(url).includes('appleid.apple.com/auth/token')) {
        const params = new URLSearchParams(String(opts.body));
        sawClientSecret = params.get('client_secret');
        assert.equal(params.get('client_id'), 'hk.example.werewolf.web');
        const idToken = signRs256(rsa.privateKey, 'a1', {
          iss: 'https://appleid.apple.com', aud: 'hk.example.werewolf.web',
          sub: 'apple-web-sub', email: 'web@example.com', email_verified: true,
          nonce, iat: nowSec(), exp: nowSec() + 600,
        });
        return { ok: true, status: 200, json: async () => ({ id_token: idToken }) };
      }
      if (String(url).includes('appleid.apple.com/auth/keys')) return jwksResponse(rsa.publicKey, 'a1');
      throw new Error(`unexpected fetch ${url}`);
    },
  });
  const router = createOAuthRouter(ctx);

  const start = await call(router, 'GET', '/auth/apple');
  assert.equal(start.res.status, 302);
  const consent = new URL(start.res.headers.Location);
  assert.equal(consent.searchParams.get('response_mode'), 'form_post');
  nonce = consent.searchParams.get('nonce');
  const state = consent.searchParams.get('state');

  // Group A readBody delivers form_post as {_raw: 'code=...&state=...'}.
  const form = new URLSearchParams({
    code: 'apple-code', state,
    user: JSON.stringify({ name: { firstName: 'Mei', lastName: 'Ling' }, email: 'web@example.com' }),
  }).toString();
  const callback = await call(router, 'POST', '/auth/apple/callback', { body: { _raw: form } });
  assert.equal(callback.res.status, 302);
  assert.ok(new URL(callback.res.headers.Location).hash.includes('token='));
  const user = ctx.db.getUserByEmail('web@example.com');
  assert.equal(user.name, 'Mei Ling');
  assert.equal(user.provider, 'apple');

  // client_secret is a real ES256 JWT signed with the .p8 key.
  const [h, p, sig] = sawClientSecret.split('.');
  const header = JSON.parse(Buffer.from(h, 'base64url').toString());
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
  assert.equal(header.alg, 'ES256');
  assert.equal(header.kid, 'KEY1234567');
  assert.equal(payload.iss, 'TEAM123456');
  assert.equal(payload.sub, 'hk.example.werewolf.web');
  assert.equal(payload.aud, 'https://appleid.apple.com');
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${p}`),
    { key: ec.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
});

test('google play verify: service-account token, products.get, acknowledge, grant', async () => {
  const rsa = rsaKeypair();
  const serviceAccount = {
    client_email: 'play@project.iam.gserviceaccount.com',
    private_key: rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
  const calls = [];
  const ctx = makeCtx({
    config: {
      JWT_SECRET: 'test-secret',
      GOOGLE_PLAY_PACKAGE_NAME: 'hk.example.werewolf',
      GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: JSON.stringify(serviceAccount),
    },
    fetch: async (url, opts) => {
      calls.push(String(url));
      if (String(url).includes('oauth2.googleapis.com/token')) {
        return { ok: true, status: 200, json: async () => ({ access_token: 'ya29.test', expires_in: 3600 }) };
      }
      if (String(url).includes(':acknowledge')) {
        return { ok: true, status: 200, json: async () => ({}) };
      }
      if (String(url).includes('/purchases/products/hk.crystals.80/tokens/')) {
        assert.equal(opts.headers.Authorization, 'Bearer ya29.test');
        return {
          ok: true, status: 200,
          json: async () => ({
            purchaseState: 0, acknowledgementState: 0,
            orderId: 'GPA.1234-5678', purchaseTimeMillis: String(Date.now()),
          }),
        };
      }
      throw new Error(`unexpected fetch ${url}`);
    },
  });
  const router = createIAPRouter(ctx);
  const { user, headers } = await seedUserWithToken(ctx);

  const r = await call(router, 'POST', '/api/iap/verify', {
    body: { platform: 'google', productId: 'hk.crystals.80', purchaseToken: 'purchase-token-1' },
    headers,
  });
  assert.equal(r.res.status, 200);
  assert.equal(r.res.body.transactionId, 'GPA.1234-5678');
  assert.equal(r.res.body.grantedCrystals, 160, '80 + first-purchase double 80');
  assert.equal(r.res.body.acknowledged, true);
  assert.equal(ctx.db.getSave(user.id).data['hk-crystals'], '160');
  assert.ok(calls.some((u) => u.includes(':acknowledge')));
});

test('apple iap: ES256 API JWT shape; store failure grants nothing', async () => {
  const ec = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const appleCfg = {
    keyId: 'IAPKEY1234', issuerId: 'issuer-uuid', bundleId: 'hk.example.werewolf',
    privateKey: ec.privateKey.export({ type: 'pkcs8', format: 'pem' }), sandbox: true,
  };
  const jwt = iap.makeAppleIapJwt(appleCfg, {});
  const [h, p, sig] = jwt.split('.');
  const header = JSON.parse(Buffer.from(h, 'base64url').toString());
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
  assert.equal(header.alg, 'ES256');
  assert.equal(header.kid, 'IAPKEY1234');
  assert.equal(payload.aud, 'appstoreconnect-v1');
  assert.equal(payload.bid, 'hk.example.werewolf');
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${p}`),
    { key: ec.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));

  const ctx = makeCtx({
    config: {
      JWT_SECRET: 'test-secret',
      APPLE_IAP_KEY_ID: appleCfg.keyId, APPLE_IAP_ISSUER_ID: appleCfg.issuerId,
      APPLE_IAP_PRIVATE_KEY: appleCfg.privateKey, APPLE_IAP_BUNDLE_ID: appleCfg.bundleId,
      APPLE_IAP_SANDBOX: 'true',
    },
    fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }),
  });
  const router = createIAPRouter(ctx);
  const { user, headers } = await seedUserWithToken(ctx);
  const r = await call(router, 'POST', '/api/iap/verify', {
    body: { platform: 'apple', productId: 'hk.crystals.80', transactionId: 'missing-txn' },
    headers,
  });
  assert.equal(r.res.status, 402);
  assert.equal(ctx.db.getSave(user.id), null, 'no grant on store verification failure');
  assert.equal(ctx.db.purchases.size, 0);
});
