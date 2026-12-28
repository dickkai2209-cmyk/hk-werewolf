'use strict';
/**
 * apple-link (2026-12-28): Apple/Google sign-in binds onto the account
 * the player is already on (guest or registered) — same user id, save
 * preserved, hidden-email (private relay) included — instead of
 * silently opening/switching accounts. Conflicts are explicit 409s /
 * auth_error redirects and change nothing.
 * Run: node --test server/test/oauth-link.test.js
 * No network: provider JWKS/token endpoints mocked via ctx.fetch.
 * Real db both backends (sqlite :memory: + JSON memory).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { createOAuthRouter, _internals: oauth } = require('../src/oauth');
const { getDb, resetDb } = require('../src/db');

const ENV_KEYS = [
  'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI',
  'APPLE_CLIENT_ID', 'APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY',
  'APPLE_REDIRECT_URI', 'APPLE_BUNDLE_ID', 'CLIENT_URL',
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

/* nextClaims.google / .apple are read at token-exchange time so the
   test can inject the state nonce after the consent redirect. */
function makeCtx(db, nextClaims) {
  return {
    config: {
      JWT_SECRET: 'link-test-secret',
      CLIENT_URL: 'https://game.example/progress/hotspots/login.html',
      GOOGLE_CLIENT_ID: 'google-client',
      GOOGLE_CLIENT_SECRET: 'google-secret',
      GOOGLE_REDIRECT_URI: 'https://srv.example/auth/google/callback',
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
    logger: { error() {} },
    fetch: async (url) => {
      const u = String(url);
      if (u.includes('googleapis.com/oauth2/v3/certs') ||
          u.includes('appleid.apple.com/auth/keys')) return jwks();
      if (u.includes('oauth2.googleapis.com/token')) {
        return { ok: true, status: 200, json: async () => ({
          id_token: signRs256({
            iss: 'https://accounts.google.com', aud: 'google-client',
            exp: nowSec() + 600, ...nextClaims.google,
          }) }) };
      }
      if (u.includes('appleid.apple.com/auth/token')) {
        return { ok: true, status: 200, json: async () => ({
          id_token: signRs256({
            iss: 'https://appleid.apple.com',
            aud: 'com.example.hkwerewolf.signin',
            exp: nowSec() + 600, ...nextClaims.apple,
          }) }) };
      }
      throw new Error('unexpected fetch ' + u);
    },
  };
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

function makeGuest(db, name = '遊客阿傑') {
  return db.createUser({ email: null, passHash: null, provider: 'guest',
    providerId: crypto.randomBytes(12).toString('hex'), name });
}
function userCount(db) {
  /* ranking inputs expose every user row on both backends */
  return db.getRankingInputs ? db.getRankingInputs().users.length : null;
}

for (const backend of ['sqlite', 'json']) {
  test(`[${backend}] guest binds Apple (hidden email): same id, save kept`, async () => {
    const db = freshDb(backend);
    const ctx = makeCtx(db, {});
    const guest = makeGuest(db);
    db.upsertSave(guest.id, { 'hk-coins': '777' }, 0);
    const profile = { provider: 'apple', providerId: 'apple-sub-1',
      email: 'relay123@privaterelay.appleid.com', emailVerified: true,
      name: 'Apple Name' };
    const r = await oauth.upsertOAuthUser(ctx, profile,
      { linkUserId: guest.id });
    assert.equal(r.user.id, guest.id);
    assert.equal(r.linked, true);
    assert.equal(r.created, false);
    assert.equal(r.user.provider, 'apple');
    assert.equal(r.user.providerId, 'apple-sub-1');
    assert.equal(r.user.email, 'relay123@privaterelay.appleid.com');
    assert.equal(r.user.name, '遊客阿傑', 'guest name kept');
    assert.deepEqual(db.getSave(guest.id).data, { 'hk-coins': '777' });
    /* later plain Apple login (no email claim) lands on the same id */
    const again = await oauth.upsertOAuthUser(ctx,
      { provider: 'apple', providerId: 'apple-sub-1', email: null });
    assert.equal(again.user.id, guest.id);
    assert.equal(again.created, false);
  });

  test(`[${backend}] guest binds Google with unverified email: binds by sub`, async () => {
    const db = freshDb(backend);
    const ctx = makeCtx(db, {});
    const guest = makeGuest(db);
    const r = await oauth.upsertOAuthUser(ctx,
      { provider: 'google', providerId: 'g-sub-1',
        email: 'someone@example.com', emailVerified: false },
      { linkUserId: guest.id });
    assert.equal(r.user.id, guest.id);
    assert.equal(r.user.provider, 'google');
    assert.equal(r.user.email, null, 'unverified email not copied');
  });

  test(`[${backend}] conflict: identity bound elsewhere changes nothing`, async () => {
    const db = freshDb(backend);
    const ctx = makeCtx(db, {});
    const owner = db.createUser({ email: null, provider: 'apple',
      providerId: 'apple-sub-2', name: 'Owner' });
    const guest = makeGuest(db);
    db.upsertSave(guest.id, { 'hk-coins': '55' }, 0);
    const before = userCount(db);
    await assert.rejects(
      oauth.upsertOAuthUser(ctx,
        { provider: 'apple', providerId: 'apple-sub-2',
          email: 'x@privaterelay.appleid.com', emailVerified: true },
        { linkUserId: guest.id }),
      (err) => err.status === 409 && err.code === 'provider_already_linked');
    const after = db.getUserById(guest.id);
    assert.equal(after.provider, 'guest', 'guest untouched');
    assert.deepEqual(db.getSave(guest.id).data, { 'hk-coins': '55' });
    assert.equal(db.getUserById(owner.id).providerId, 'apple-sub-2');
    if (before !== null) assert.equal(userCount(db), before, 'no new account');
  });

  test(`[${backend}] email account binds Apple, password identity kept`, async () => {
    const db = freshDb(backend);
    const ctx = makeCtx(db, {});
    const acct = db.createUser({ email: 'me@example.com',
      passHash: 'scrypt$placeholder', provider: 'email', name: 'Me' });
    const r = await oauth.upsertOAuthUser(ctx,
      { provider: 'apple', providerId: 'apple-sub-3',
        email: 'relay@privaterelay.appleid.com', emailVerified: true },
      { linkUserId: acct.id });
    assert.equal(r.user.id, acct.id);
    assert.equal(r.user.provider, 'email');
    assert.equal(r.user.providerId, 'apple:apple-sub-3');
    assert.equal(r.user.email, 'me@example.com', 'email not overwritten');
    const again = await oauth.upsertOAuthUser(ctx,
      { provider: 'apple', providerId: 'apple-sub-3', email: null });
    assert.equal(again.user.id, acct.id);
  });

  test(`[${backend}] second provider refused, existing link kept`, async () => {
    const db = freshDb(backend);
    const ctx = makeCtx(db, {});
    const acct = db.createUser({ email: 'me2@example.com',
      provider: 'email', providerId: 'google:g-sub-9', name: 'Me2' });
    await assert.rejects(
      oauth.upsertOAuthUser(ctx,
        { provider: 'apple', providerId: 'apple-sub-4', email: null },
        { linkUserId: acct.id }),
      (err) => err.status === 409 &&
        err.code === 'already_linked_other_provider');
    assert.equal(db.getUserById(acct.id).providerId, 'google:g-sub-9');
  });

  test(`[${backend}] verified email owned by another account: bind by sub only`, async () => {
    const db = freshDb(backend);
    const ctx = makeCtx(db, {});
    const other = db.createUser({ email: 'taken@example.com',
      provider: 'email', name: 'Other' });
    const guest = makeGuest(db);
    const r = await oauth.upsertOAuthUser(ctx,
      { provider: 'apple', providerId: 'apple-sub-5',
        email: 'taken@example.com', emailVerified: true },
      { linkUserId: guest.id });
    assert.equal(r.user.id, guest.id);
    assert.equal(r.user.email, null, 'email not stolen');
    assert.equal(db.getUserById(other.id).email, 'taken@example.com');
  });

  test(`[${backend}] vanished link target is explicit, no silent create`, async () => {
    const db = freshDb(backend);
    const ctx = makeCtx(db, {});
    const before = userCount(db);
    await assert.rejects(
      oauth.upsertOAuthUser(ctx,
        { provider: 'apple', providerId: 'apple-sub-6', email: null },
        { linkUserId: 'u_does_not_exist' }),
      (err) => err.status === 409 && err.code === 'link_account_not_found');
    if (before !== null) assert.equal(userCount(db), before);
  });
}

test('router: link code -> Google consent -> callback binds guest', async () => {
  const db = freshDb('sqlite');
  const nextClaims = { google: {}, apple: {} };
  const ctx = makeCtx(db, nextClaims);
  const router = createOAuthRouter(ctx);
  const guest = makeGuest(db);
  db.upsertSave(guest.id, { 'hk-crystals': '9' }, 0);
  const guestToken = await oauth.issueToken(ctx, guest, 'guest');

  /* unauthenticated mint refused */
  let r = await call(router, 'POST', '/api/auth/oauth-link-code', { body: {} });
  assert.equal(r.res.status, 401);

  r = await call(router, 'POST', '/api/auth/oauth-link-code',
    { body: {}, headers: { authorization: `Bearer ${guestToken}` } });
  assert.equal(r.res.status, 200);
  const code = r.res.body.code;
  assert.ok(typeof code === 'string' && code.length > 20);

  r = await call(router, 'GET', `/auth/google?link=${encodeURIComponent(code)}`);
  assert.equal(r.res.status, 302);
  const consent = new URL(r.res.headers.Location);
  const state = consent.searchParams.get('state');
  const statePayload = JSON.parse(
    Buffer.from(state.split('.')[0], 'base64url').toString('utf8'));
  assert.equal(statePayload.linkUserId, guest.id);
  nextClaims.google = { sub: 'g-sub-router', email: 'g@example.com',
    email_verified: true, name: 'G Name', nonce: statePayload.n };

  /* code is single-use: replaying it redirects link_expired */
  const replay = await call(router, 'GET',
    `/auth/google?link=${encodeURIComponent(code)}`);
  assert.equal(replay.res.status, 302);
  assert.match(replay.res.headers.Location, /auth_error=link_expired/);

  r = await call(router, 'GET',
    `/auth/google/callback?code=abc&state=${encodeURIComponent(state)}`);
  assert.equal(r.res.status, 302);
  const back = new URL(r.res.headers.Location);
  const frag = new URLSearchParams(back.hash.replace(/^#/, ''));
  assert.equal(frag.get('linked'), '1');
  const payload = JSON.parse(Buffer.from(
    frag.get('token').split('.')[1], 'base64url').toString('utf8'));
  assert.equal(String(payload.sub), String(guest.id), 'same user id');
  assert.equal(db.getUserById(guest.id).provider, 'google');
  assert.deepEqual(db.getSave(guest.id).data, { 'hk-crystals': '9' });
});

test('router: Apple callback conflict redirects auth_error, no token', async () => {
  const db = freshDb('sqlite');
  const nextClaims = { google: {}, apple: {} };
  const ctx = makeCtx(db, nextClaims);
  const router = createOAuthRouter(ctx);
  db.createUser({ email: null, provider: 'apple',
    providerId: 'apple-sub-taken', name: 'Owner' });
  const guest = makeGuest(db);
  const guestToken = await oauth.issueToken(ctx, guest, 'guest');
  let r = await call(router, 'POST', '/api/auth/oauth-link-code',
    { body: {}, headers: { authorization: `Bearer ${guestToken}` } });
  const code = r.res.body.code;
  r = await call(router, 'GET', `/auth/apple?link=${encodeURIComponent(code)}`);
  assert.equal(r.res.status, 302);
  const state = new URL(r.res.headers.Location).searchParams.get('state');
  const statePayload = JSON.parse(
    Buffer.from(state.split('.')[0], 'base64url').toString('utf8'));
  nextClaims.apple = { sub: 'apple-sub-taken',
    email: 'relay@privaterelay.appleid.com', email_verified: 'true',
    nonce: statePayload.n };
  r = await call(router, 'POST', '/auth/apple/callback',
    { body: { code: 'abc', state } });
  assert.equal(r.res.status, 302);
  assert.match(r.res.headers.Location, /auth_error=provider_already_linked/);
  assert.doesNotMatch(r.res.headers.Location, /token=/);
  assert.equal(db.getUserById(guest.id).provider, 'guest', 'guest kept');
});

test('router: native Apple with guest Bearer binds; bad Bearer is 401', async () => {
  const db = freshDb('sqlite');
  const ctx = makeCtx(db, {});
  const router = createOAuthRouter(ctx);
  const guest = makeGuest(db);
  const guestToken = await oauth.issueToken(ctx, guest, 'guest');
  const identityToken = signRs256({
    iss: 'https://appleid.apple.com', aud: 'com.example.hkwerewolf',
    exp: nowSec() + 600, sub: 'apple-native-1',
    email: 'relay@privaterelay.appleid.com', email_verified: 'true',
  });
  let r = await call(router, 'POST', '/auth/apple',
    { body: { identityToken },
      headers: { authorization: `Bearer ${guestToken}` } });
  assert.equal(r.res.status, 200);
  assert.equal(r.res.body.linked, true);
  assert.equal(String(r.res.body.user.id), String(guest.id));
  assert.equal(db.getUserById(guest.id).provider, 'apple');

  const before = userCount(db);
  r = await call(router, 'POST', '/auth/apple',
    { body: { identityToken: signRs256({
        iss: 'https://appleid.apple.com', aud: 'com.example.hkwerewolf',
        exp: nowSec() + 600, sub: 'apple-native-2' }) },
      headers: { authorization: 'Bearer not-a-real-token' } });
  assert.equal(r.res.status, 401, 'invalid Bearer never silently creates');
  if (before !== null) assert.equal(userCount(db), before);
});

test('plain login regression: new Apple user, then same sub same id', async () => {
  const db = freshDb('sqlite');
  const ctx = makeCtx(db, {});
  const a = await oauth.upsertOAuthUser(ctx,
    { provider: 'apple', providerId: 'apple-plain-1',
      email: 'p@privaterelay.appleid.com', emailVerified: true });
  assert.equal(a.created, true);
  const b = await oauth.upsertOAuthUser(ctx,
    { provider: 'apple', providerId: 'apple-plain-1', email: null });
  assert.equal(b.user.id, a.user.id);
  assert.equal(b.created, false);
});
