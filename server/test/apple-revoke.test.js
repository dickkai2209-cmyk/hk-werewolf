'use strict';
/**
 * apple-revoke (2026-12-28): Apple refresh token stored encrypted
 * at sign-in (web code exchange + native authorizationCode
 * exchange) and revoked on account deletion (App Store
 * requirement). Revoke failure never blocks deletion.
 * Run: node --test server/test/apple-revoke.test.js
 * No network: Apple endpoints mocked via ctx.fetch.
 * Real db both backends (sqlite :memory: + JSON memory).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { createOAuthRouter, _internals: oauth } = require('../src/oauth');
const { createAuthRouter, signToken } = require('../src/auth');
const { getDb, resetDb } = require('../src/db');

const ENV_KEYS = [
  'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI',
  'APPLE_CLIENT_ID', 'APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY',
  'APPLE_REDIRECT_URI', 'APPLE_BUNDLE_ID', 'APPLE_REFRESH_TOKEN_KEY',
  'CLIENT_URL', 'JWT_SECRET',
];
const savedEnv = {};
for (const k of ENV_KEYS) { savedEnv[k] = process.env[k]; delete process.env[k]; }
test.after(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  resetDb();
});

function freshDb(backend) {
  resetDb();
  return backend === 'json'
    ? getDb({ backend: 'json', dataDir: ':memory:' })
    : getDb({ backend: 'memory' });
}

const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const ec = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const ecPem = ec.privateKey.export({ format: 'pem', type: 'pkcs8' });
const JWT_SECRET = 'apple-revoke-test-secret';

function signRs256(payload) {
  const header = Buffer.from(JSON.stringify(
    { alg: 'RS256', kid: 'test-kid', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.sign('sha256', Buffer.from(`${header}.${body}`),
    rsa.privateKey);
  return `${header}.${body}.${sig.toString('base64url')}`;
}
function jwks() {
  const jwk = rsa.publicKey.export({ format: 'jwk' });
  return { ok: true, status: 200,
    json: async () => ({ keys: [{ ...jwk, kid: 'test-kid', alg: 'RS256', use: 'sig' }] }) };
}
const nowSec = () => Math.floor(Date.now() / 1000);

/* state.nextClaims.apple read at exchange time (nonce injection);
   state.revoke = {status, error} | 'throw'; calls recorded. */
function makeCtx(db, state) {
  return {
    config: {
      JWT_SECRET,
      CLIENT_URL: 'https://game.example/progress/hotspots/login.html',
      APPLE_CLIENT_ID: 'com.example.hkwerewolf.signin',
      APPLE_TEAM_ID: 'TEAMID1234',
      APPLE_KEY_ID: 'KEYID12345',
      APPLE_PRIVATE_KEY: ecPem,
      APPLE_REDIRECT_URI: 'https://srv.example/auth/apple/callback',
      APPLE_BUNDLE_ID: 'com.example.hkwerewolf',
    },
    db,
    sendJson(res, status, body) { res.status = status; res.body = body; },
    readBody: async (req) => (req.body === undefined ? {} : req.body),
    logger: { error() {}, warn() {} },
    fetch: async (url, opts) => {
      const u = String(url);
      if (u.includes('appleid.apple.com/auth/keys')) return jwks();
      if (u.includes('appleid.apple.com/auth/token')) {
        state.tokenCalls.push(new URLSearchParams(opts.body));
        return { ok: true, status: 200, json: async () => ({
          id_token: signRs256({
            iss: 'https://appleid.apple.com',
            aud: state.tokenAud || 'com.example.hkwerewolf.signin',
            exp: nowSec() + 600, ...state.nextClaims.apple,
          }),
          refresh_token: state.refreshToken,
        }) };
      }
      if (u.includes('appleid.apple.com/auth/revoke')) {
        state.revokeCalls.push(new URLSearchParams(opts.body));
        if (state.revoke === 'throw') throw new Error('network down');
        const r = state.revoke || { status: 200 };
        return { ok: r.status < 300, status: r.status,
          json: async () => (r.error ? { error: r.error } : {}) };
      }
      throw new Error('unexpected fetch ' + u);
    },
  };
}
function makeState() {
  return { nextClaims: { apple: {} }, refreshToken: 'refresh-token-1',
    tokenCalls: [], revokeCalls: [], revoke: null, tokenAud: null };
}

async function call(router, method, urlPath, { body, headers } = {}) {
  const req = { method, headers: headers || {}, body,
    socket: { remoteAddress: '127.0.0.1' } };
  const res = {
    status: null, body: null, headers: {},
    writeHead(status, hdrs) { this.status = status; Object.assign(this.headers, hdrs || {}); },
    setHeader(k, v) { this.headers[k] = v; },
    end() {},
  };
  const handled = await router(req, res, new URL(urlPath, 'http://localhost'));
  return { handled, res };
}

for (const backend of ['sqlite', 'json']) {
  test(`[${backend}] web sign-in stores refresh token encrypted`, async () => {
    const db = freshDb(backend);
    const state = makeState();
    const ctx = makeCtx(db, state);
    const router = createOAuthRouter(ctx);
    const start = await call(router, 'GET', '/auth/apple');
    const loc = new URL(start.res.headers.Location);
    state.nextClaims.apple = {
      sub: 'apple-sub-web', nonce: loc.searchParams.get('nonce'),
      email: 'relay@privaterelay.appleid.com', email_verified: 'true',
    };
    const cb = await call(router, 'POST', '/auth/apple/callback', {
      body: { code: 'code-1', state: loc.searchParams.get('state') },
    });
    assert.match(cb.res.headers.Location, /#token=/);
    const user = db.getUserByProvider('apple', 'apple-sub-web');
    assert.ok(user);
    assert.ok(user.appleRefreshTokenEnc, 'ciphertext stored');
    assert.ok(!user.appleRefreshTokenEnc.includes('refresh-token-1'),
      'plaintext never stored');
    const dec = oauth.decryptAppleRefreshToken(ctx, user.id,
      user.appleRefreshTokenEnc);
    assert.deepEqual(dec, { refreshToken: 'refresh-token-1',
      clientId: 'com.example.hkwerewolf.signin' });
    /* AAD: transplanted onto another user id it does not decrypt. */
    assert.equal(oauth.decryptAppleRefreshToken(ctx, 'u_other',
      user.appleRefreshTokenEnc), null);
  });

  test(`[${backend}] delete account revokes then deletes`, async () => {
    const db = freshDb(backend);
    const state = makeState();
    const ctx = makeCtx(db, state);
    const user = db.createUser({ email: null, passHash: null,
      provider: 'apple', providerId: 'apple-sub-del', name: 'Del' });
    await oauth.storeAppleRefreshToken(ctx, user.id,
      'refresh-token-1', 'com.example.hkwerewolf.signin');
    const router = createAuthRouter(ctx);
    const token = signToken({ sub: user.id, provider: 'apple' }, JWT_SECRET);
    const r = await call(router, 'DELETE', '/api/auth/account',
      { headers: { authorization: `Bearer ${token}` } });
    assert.equal(r.res.status, 200);
    assert.equal(r.res.body.deleted, true);
    assert.equal(r.res.body.appleRevoke, 'revoked');
    assert.equal(db.getUserById(user.id), null);
    assert.equal(state.revokeCalls.length, 1);
    const params = state.revokeCalls[0];
    assert.equal(params.get('token'), 'refresh-token-1');
    assert.equal(params.get('client_id'), 'com.example.hkwerewolf.signin');
    assert.equal(params.get('token_type_hint'), 'refresh_token');
    assert.ok(params.get('client_secret'), 'client_secret JWT sent');
  });

  test(`[${backend}] revoke failure never blocks deletion`, async () => {
    for (const revoke of [{ status: 500, error: 'server_error' }, 'throw']) {
      const db = freshDb(backend);
      const state = makeState();
      state.revoke = revoke;
      const ctx = makeCtx(db, state);
      const user = db.createUser({ email: null, passHash: null,
        provider: 'apple', providerId: 'apple-sub-fail', name: 'F' });
      await oauth.storeAppleRefreshToken(ctx, user.id,
        'refresh-token-1', 'com.example.hkwerewolf.signin');
      const router = createAuthRouter(ctx);
      const token = signToken({ sub: user.id, provider: 'apple' }, JWT_SECRET);
      const r = await call(router, 'DELETE', '/api/auth/account',
        { headers: { authorization: `Bearer ${token}` } });
      assert.equal(r.res.status, 200);
      assert.equal(r.res.body.deleted, true);
      assert.equal(r.res.body.appleRevoke, 'failed');
      assert.equal(db.getUserById(user.id), null);
    }
  });

  test(`[${backend}] invalid_grant = already_invalid, no token = none`, async () => {
    const db = freshDb(backend);
    const state = makeState();
    state.revoke = { status: 400, error: 'invalid_grant' };
    const ctx = makeCtx(db, state);
    const router = createAuthRouter(ctx);
    const dead = db.createUser({ email: null, passHash: null,
      provider: 'apple', providerId: 'apple-sub-dead', name: 'D' });
    await oauth.storeAppleRefreshToken(ctx, dead.id,
      'refresh-token-1', 'com.example.hkwerewolf.signin');
    let token = signToken({ sub: dead.id, provider: 'apple' }, JWT_SECRET);
    let r = await call(router, 'DELETE', '/api/auth/account',
      { headers: { authorization: `Bearer ${token}` } });
    assert.equal(r.res.body.appleRevoke, 'already_invalid');
    assert.equal(db.getUserById(dead.id), null);

    const plain = db.createUser({ email: 'p@example.com', passHash: 'x',
      provider: 'email', providerId: null, name: 'P' });
    token = signToken({ sub: plain.id, provider: 'email' }, JWT_SECRET);
    r = await call(router, 'DELETE', '/api/auth/account',
      { headers: { authorization: `Bearer ${token}` } });
    assert.equal(r.res.body.appleRevoke, 'none');
    assert.equal(db.getUserById(plain.id), null);
    assert.equal(state.revokeCalls.length, 1, 'no revoke call without token');
  });

  test(`[${backend}] native authorizationCode exchange stores token`, async () => {
    const db = freshDb(backend);
    const state = makeState();
    state.tokenAud = 'com.example.hkwerewolf';
    state.nextClaims.apple = { sub: 'apple-sub-native' };
    const ctx = makeCtx(db, state);
    const router = createOAuthRouter(ctx);
    const identityToken = signRs256({
      iss: 'https://appleid.apple.com', aud: 'com.example.hkwerewolf',
      exp: nowSec() + 600, sub: 'apple-sub-native',
      email: 'relay@privaterelay.appleid.com', email_verified: 'true',
    });
    const r = await call(router, 'POST', '/auth/apple',
      { body: { identityToken, authorizationCode: 'native-code-1' } });
    assert.equal(r.res.status, 200);
    assert.ok(r.res.body.token);
    assert.equal(state.tokenCalls.length, 1);
    assert.equal(state.tokenCalls[0].get('client_id'),
      'com.example.hkwerewolf');
    assert.equal(state.tokenCalls[0].get('grant_type'),
      'authorization_code');
    const user = db.getUserByProvider('apple', 'apple-sub-native');
    const dec = oauth.decryptAppleRefreshToken(ctx, user.id,
      user.appleRefreshTokenEnc);
    assert.deepEqual(dec, { refreshToken: 'refresh-token-1',
      clientId: 'com.example.hkwerewolf' });
  });

  test(`[${backend}] native sub mismatch stores nothing, login ok`, async () => {
    const db = freshDb(backend);
    const state = makeState();
    state.tokenAud = 'com.example.hkwerewolf';
    state.nextClaims.apple = { sub: 'someone-else' };
    const ctx = makeCtx(db, state);
    const router = createOAuthRouter(ctx);
    const identityToken = signRs256({
      iss: 'https://appleid.apple.com', aud: 'com.example.hkwerewolf',
      exp: nowSec() + 600, sub: 'apple-sub-native2',
      email: 'relay@privaterelay.appleid.com', email_verified: 'true',
    });
    const r = await call(router, 'POST', '/auth/apple',
      { body: { identityToken, authorizationCode: 'native-code-2' } });
    assert.equal(r.res.status, 200);
    const user = db.getUserByProvider('apple', 'apple-sub-native2');
    assert.ok(user);
    assert.ok(!user.appleRefreshTokenEnc);
  });
}

test('[sqlite] old db file without column migrates in place', () => {
  const dir = fs.mkdtempSync(path.join(__dirname, '.hk-apple-revoke-'));
  try {
    const { DatabaseSync } = require('node:sqlite');
    const raw = new DatabaseSync(path.join(dir, 'hk-werewolf.sqlite'));
    raw.exec('CREATE TABLE users(id TEXT PRIMARY KEY, email TEXT,' +
      ' passHash TEXT, provider TEXT NOT NULL, providerId TEXT,' +
      ' name TEXT, createdAt TEXT NOT NULL)');
    raw.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,?)')
      .run('u_old', null, null, 'apple', 'apple-sub-old', 'Old',
        new Date().toISOString());
    raw.close();
    resetDb();
    const db = getDb({ backend: 'sqlite', dataDir: dir });
    const old = db.getUserById('u_old');
    assert.ok(old, 'existing row survives migration');
    assert.equal(old.appleRefreshTokenEnc, null);
    const updated = db.updateUser('u_old',
      { appleRefreshTokenEnc: 'v1.test' });
    assert.equal(updated.appleRefreshTokenEnc, 'v1.test');
    assert.equal(db.getUserById('u_old').appleRefreshTokenEnc, 'v1.test');
  } finally {
    resetDb();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
