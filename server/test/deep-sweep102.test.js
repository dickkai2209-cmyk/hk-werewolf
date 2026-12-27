"use strict";
/* ninefix102-C server deep-sweep regression: the
   first-purchase-double authority (iap hasPriorPurchase)
   listPurchases()d EVERY purchase row the user ever made —
   monthly-claim rows accrue one per day, packs forever — and
   JSON-parsed each row's raw, on every crystal-pack verify
   (30/min/user), to answer one boolean. Probe (5,000 rows,
   ~2.5MB list): 200 checks = 8,768ms CPU sqlite / 3,807ms
   JSON before. Fix: db.hasPriorPurchase scoped EXISTS
   (userId+productId index) in both backends, iap prefers it
   and keeps the list fallback for db doubles without it.
   Semantics verbatim: same user, same productId, different
   txn, monthly-claim rows never count (case-sensitive). */
const test = require("node:test");
const assert = require("node:assert");
const { getDb, resetDb } = require("../src/db");
const { createIAPRouter } = require("../src/iap");
const { _internals: oauth } = require("../src/oauth");

const PRODUCT = "hk.crystals.880";

function seed(db, label) {
  const u = db.createUser({ email: "sweep102" + label + "@example.com",
    name: "Sweep102", provider: "email" });
  const other = db.createUser({
    email: "sweep102o" + label + "@example.com",
    name: "Sweep102Other", provider: "email" });
  const fresh = db.createUser({
    email: "sweep102f" + label + "@example.com",
    name: "Sweep102Fresh", provider: "email" });
  for (let i = 0; i < 300; i++) {
    const claim = i % 2 === 0;
    db.recordPurchase({
      userId: u.id,
      txnId: claim ? "monthly-claim:" + u.id + ":day" + i
        : "sweep102-txn-" + label + "-" + i,
      productId: claim ? "hk.monthly.pass" : "hk.crystals.80",
      amount: 78, currency: "HKD", status: "granted",
      raw: { platform: "apple", note: "sweep102-raw-" + i },
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    /* Fresh user: claims + other packs only, never the target. */
    db.recordPurchase({
      userId: fresh.id,
      txnId: claim ? "monthly-claim:" + fresh.id + ":day" + i
        : "sweep102-fresh-" + label + "-" + i,
      productId: claim ? "hk.monthly.pass" : "hk.crystals.80",
      amount: 78, currency: "HKD", status: "granted",
      raw: { platform: "apple" },
      createdAt: "2026-01-01T00:00:00.000Z",
    });
  }
  db.recordPurchase({ userId: u.id, txnId: "sweep102-target-" + label,
    productId: PRODUCT, amount: 688, currency: "HKD",
    status: "granted", raw: { platform: "apple" },
    createdAt: "2026-01-02T00:00:00.000Z" });
  /* A monthly-claim-prefixed txn carrying the target productId
     must still never count (the old startsWith guard). */
  db.recordPurchase({ userId: fresh.id,
    txnId: "monthly-claim:" + fresh.id + ":spoof",
    productId: PRODUCT, amount: 0, currency: "HKD",
    status: "granted", raw: { platform: "apple" },
    createdAt: "2026-01-02T00:00:00.000Z" });
  db.recordPurchase({ userId: other.id,
    txnId: "sweep102-other-" + label, productId: PRODUCT,
    amount: 688, currency: "HKD", status: "granted",
    raw: { platform: "apple" },
    createdAt: "2026-01-02T00:00:00.000Z" });
  db.recordPurchase({ userId: u.id,
    txnId: "sweep102-nullprod-" + label, productId: null,
    amount: 0, currency: "HKD", status: "granted", raw: null,
    createdAt: "2026-01-02T00:00:00.000Z" });
  return { u, other, fresh };
}

function checkSemantics(db, label) {
  const { u, other, fresh } = seed(db, label);
  assert.strictEqual(typeof db.hasPriorPurchase, "function",
    label + ": hasPriorPurchase present");
  const has = (uid, pid, except) =>
    db.hasPriorPurchase(uid, pid, except);

  assert.strictEqual(has(u.id, PRODUCT, "brand-new"), true,
    label + ": prior target purchase counts");
  assert.strictEqual(has(u.id, PRODUCT, "sweep102-target-" + label),
    false, label + ": the excepted txn alone does not count");
  assert.strictEqual(has(u.id, "hk.monthly.pass", "brand-new"), false,
    label + ": monthly-claim rows never count");
  assert.strictEqual(has(fresh.id, PRODUCT, "brand-new"), false,
    label + ": claim-prefixed spoof row never counts");
  assert.strictEqual(has(u.id, "hk.crystals.80", "brand-new"), true,
    label + ": other pack prior counts for its own product");
  assert.strictEqual(has(other.id, "hk.crystals.80", "brand-new"),
    false, label + ": another user's rows never count");
  assert.strictEqual(has("no-such-user", PRODUCT, "brand-new"), false,
    label + ": unknown user");
  assert.strictEqual(has(u.id, null, "brand-new"), true,
    label + ": null productId parity with the old list path");
  assert.strictEqual(has(u.id, undefined, "brand-new"), false,
    label + ": undefined productId never matches a stored row");

  /* Case-sensitivity: an upper-case MONTHLY-CLAIM: txn is not a
     claim row under the old startsWith, so it must count. */
  db.recordPurchase({ userId: fresh.id,
    txnId: "MONTHLY-CLAIM:" + fresh.id + ":upper",
    productId: PRODUCT, amount: 688, currency: "HKD",
    status: "granted", raw: { platform: "apple" },
    createdAt: "2026-01-03T00:00:00.000Z" });
  assert.strictEqual(has(fresh.id, PRODUCT, "brand-new"), true,
    label + ": MONTHLY-CLAIM: (upper) counts, startsWith parity");

  /* No raw load/parse: the scoped check must not JSON.parse at
     all (the old path parsed every row's raw). */
  const origParse = JSON.parse;
  let parses = 0;
  JSON.parse = function (...args) { parses++; return origParse(...args); };
  try {
    for (let i = 0; i < 20; i++) {
      has(u.id, PRODUCT, "sweep102-target-" + label);
      has(fresh.id, "hk.crystals.80", "brand-new");
    }
  } finally { JSON.parse = origParse; }
  assert.strictEqual(parses, 0,
    label + ": hasPriorPurchase parses no raw rows");

  /* listPurchases itself is unchanged for other callers. */
  const list = db.listPurchases(u.id);
  assert.strictEqual(list.length, 302, label + ": list row count");
  assert.ok(list.some((r) => r.txnId === "sweep102-target-" + label
    && r.raw && r.raw.platform === "apple"),
    label + ": list still returns parsed raw");
  return { u, other, fresh };
}

test("102C sqlite: hasPriorPurchase EXISTS semantics, no raw parse",
  () => {
    resetDb();
    try { checkSemantics(getDb({ backend: "memory" }), "sqlite"); }
    finally { resetDb(); }
  });

test("102C json: hasPriorPurchase parity semantics, no raw parse",
  () => {
    resetDb();
    try {
      checkSemantics(getDb({ backend: "json", dataDir: ":memory:" }),
        "json");
    } finally { resetDb(); }
  });

async function verifyHarness(db, user) {
  const ctx = {
    config: { JWT_SECRET: "test-secret" },
    db,
    sendJson(res, status, body) { res.status = status; res.body = body; },
    readBody: async (req) => req.body || {},
    logger: { error() {} },
    iapVerifiers: {
      apple: async ({ body, product }) => ({
        transactionId: body.transactionId,
        productId: product.productId, environment: "Sandbox" }),
    },
  };
  const router = createIAPRouter(ctx);
  const token = await oauth.issueToken(ctx, user, "email");
  return async function verify(productId, transactionId) {
    const req = { method: "POST",
      headers: { authorization: "Bearer " + token },
      body: { platform: "apple", productId, transactionId } };
    const res = { status: null, body: null, headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      writeHead(s) { this.status = s; }, end() {} };
    await router(req, res,
      new URL("/api/iap/verify", "http://localhost"));
    return res;
  };
}

test("102C iap: real db verify uses EXISTS, double rules unchanged",
  async () => {
    resetDb();
    try {
      const db = getDb({ backend: "memory" });
      const { u, fresh } = seed(db, "iap");
      /* The verify path must never fall back to the full list. */
      let listCalls = 0;
      const origList = db.listPurchases.bind(db);
      db.listPurchases = (...args) => { listCalls++; return origList(...args); };

      /* Prior target purchase on record (save flag absent):
         no second double — 880+100, not 1860. */
      const verifyU = await verifyHarness(db, u);
      const again = await verifyU(PRODUCT, "sweep102-new-txn-u");
      assert.strictEqual(again.status, 200);
      assert.strictEqual(again.body.grantedCrystals, 980);
      assert.strictEqual(again.body.firstPurchaseApplied, false);

      /* Fresh user with only claims/other packs (+ claim spoof):
         the double still applies — 880+100+880. */
      const verifyF = await verifyHarness(db, fresh);
      const first = await verifyF(PRODUCT, "sweep102-new-txn-f");
      assert.strictEqual(first.status, 200);
      assert.strictEqual(first.body.grantedCrystals, 1860);
      assert.strictEqual(first.body.firstPurchaseApplied, true);

      assert.strictEqual(listCalls, 0,
        "verify path never listPurchases()es the whole history");
    } finally { resetDb(); }
  });

test("102C iap: db double without hasPriorPurchase keeps list fallback",
  async () => {
    /* Minimal double in the deep-sweep85 shape: no scoped query,
       so the old list path must still block a second double. */
    const users = new Map(), saves = new Map(), purchases = new Map();
    let seq = 0;
    const clone = (v) => JSON.parse(JSON.stringify(v));
    const db = {
      getUserById(id) {
        const u = users.get(String(id));
        return u ? clone(u) : null;
      },
      createUser(u) {
        seq += 1;
        const user = { id: "u_" + seq, email: u.email || null,
          provider: u.provider || "email", name: u.name || null,
          createdAt: new Date().toISOString() };
        users.set(user.id, user);
        return clone(user);
      },
      getSave(userId) {
        const s = saves.get(String(userId));
        return s ? clone(s) : null;
      },
      upsertSave(userId, data, baseVersion) {
        const uid = String(userId);
        const cur = saves.get(uid);
        const curVersion = cur ? cur.version : 0;
        if (baseVersion !== undefined && baseVersion !== null &&
            Number(baseVersion) !== curVersion) {
          const err = new Error("save version conflict");
          err.code = "VERSION_CONFLICT";
          throw err;
        }
        const rec = { userId: uid, data: clone(data || {}),
          version: curVersion + 1,
          updatedAt: new Date().toISOString() };
        saves.set(uid, rec);
        return clone(rec);
      },
      recordPurchase(p) {
        const existing = purchases.get(String(p.txnId));
        if (existing) return { ...clone(existing), duplicate: true };
        seq += 1;
        const rec = { id: "p_" + seq, userId: p.userId || null,
          txnId: String(p.txnId), productId: p.productId || null,
          amount: p.amount ?? null, raw: p.raw ?? null,
          createdAt: p.createdAt || new Date().toISOString() };
        purchases.set(rec.txnId, rec);
        return { ...clone(rec), duplicate: false };
      },
      findPurchaseByTxn(txnId) {
        const r = purchases.get(String(txnId));
        return r ? clone(r) : null;
      },
      listPurchases(userId) {
        return [...purchases.values()]
          .filter((r) => r.userId === String(userId)).map(clone);
      },
    };
    const user = db.createUser({ email: "fb@example.com",
      provider: "email", name: "FB" });
    db.recordPurchase({ userId: user.id, txnId: "fb-prior",
      productId: PRODUCT, raw: { platform: "apple" } });
    const verify = await verifyHarness(db, user);
    const r = await verify(PRODUCT, "fb-new");
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.grantedCrystals, 980,
      "list fallback still blocks the second double");
    assert.strictEqual(r.body.firstPurchaseApplied, false);
  });
