"use strict";
/* HK狼人殺 batch-85 C server deep sweep: parallel IAP verifies of
   the same crystal pack (different transaction ids) BOTH received
   the first-purchase double. applyGrant checked the purchases
   table inside the per-user lock, but recordPurchase runs after
   that lock is released, so the second grant still saw
   priorPurchase=false — and the save flag, written atomically
   with the first grant, was ignored whenever the table could
   answer. Probe: 880 pack granted 1860 + 1860 (balance 3720)
   instead of 1860 + 980 (2840). Sequential verifies were fine,
   which is why the suite never saw it. */
const test = require("node:test");
const assert = require("node:assert");
const { createIAPRouter } = require("../src/iap");
const { _internals: oauth } = require("../src/oauth");

function mockDb() {
  const users = new Map(), saves = new Map(), purchases = new Map();
  let seq = 0;
  const clone = (v) => JSON.parse(JSON.stringify(v));
  return {
    users, saves, purchases,
    getUserById(id) {
      const u = users.get(String(id));
      return u ? clone(u) : null;
    },
    createUser(u) {
      seq += 1;
      const user = { id: `u_${seq}`, email: u.email || null,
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
        version: curVersion + 1, updatedAt: new Date().toISOString() };
      saves.set(uid, rec);
      return clone(rec);
    },
    recordPurchase(p) {
      const existing = purchases.get(String(p.txnId));
      if (existing) return { ...clone(existing), duplicate: true };
      seq += 1;
      const rec = { id: `p_${seq}`, userId: p.userId || null,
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
}

async function setup() {
  const db = mockDb();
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
  const user = db.createUser(
    { email: "p@example.com", provider: "email", name: "P" });
  const token = await oauth.issueToken(ctx, user, "email");
  const headers = { authorization: `Bearer ${token}` };
  async function verify(productId, transactionId) {
    const req = { method: "POST", headers,
      body: { platform: "apple", productId, transactionId } };
    const res = { status: null, body: null, headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      writeHead(s) { this.status = s; }, end() {} };
    await router(req, res, new URL("/api/iap/verify", "http://localhost"));
    return res;
  }
  return { db, user, verify };
}

test("85C: parallel verifies of one pack grant the double once", async () => {
  const { db, user, verify } = await setup();
  const [a, b] = await Promise.all([
    verify("hk.crystals.880", "txn-A"),
    verify("hk.crystals.880", "txn-B"),
  ]);
  assert.strictEqual(a.status, 200);
  assert.strictEqual(b.status, 200);
  const grants = [a.body.grantedCrystals, b.body.grantedCrystals]
    .sort((x, y) => y - x);
  assert.deepStrictEqual(grants, [1860, 980],
    "880+100+880 double once, then 880+100 (was 1860+1860)");
  assert.strictEqual(
    [a, b].filter((r) => r.body.firstPurchaseApplied).length, 1);
  assert.strictEqual(db.getSave(user.id).data["hk-crystals"], "2840");
  assert.strictEqual(db.purchases.size, 2);
});

test("85C: parallel verifies of different packs keep each double", async () => {
  const { db, user, verify } = await setup();
  const [a, b] = await Promise.all([
    verify("hk.crystals.80", "txn-A"),
    verify("hk.crystals.880", "txn-B"),
  ]);
  assert.strictEqual(a.body.grantedCrystals, 160, "80+80 double");
  assert.strictEqual(b.body.grantedCrystals, 1860, "880+100+880 double");
  assert.strictEqual(a.body.firstPurchaseApplied, true);
  assert.strictEqual(b.body.firstPurchaseApplied, true);
  assert.strictEqual(db.getSave(user.id).data["hk-crystals"], "2020");
});

test("85C: spent save flag blocks double even if record is missing", async () => {
  const { db, user, verify } = await setup();
  /* First grant landed in the save but its purchase record was
     lost (recordPurchase failure): the flag alone must block a
     second double on the next pack. */
  db.upsertSave(user.id, {
    "hk-crystals": "1860",
    "hk-iap-first-purchase": JSON.stringify(
      { "hk.crystals.880": { transactionId: "txn-lost", at: 1 } }),
  });
  const r = await verify("hk.crystals.880", "txn-next");
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.grantedCrystals, 980);
  assert.strictEqual(r.body.firstPurchaseApplied, false);
  assert.strictEqual(db.getSave(user.id).data["hk-crystals"], "2840");
});

test("85C: wiped save flag still blocked by the purchases table", async () => {
  const { db, user, verify } = await setup();
  const first = await verify("hk.crystals.880", "txn-1");
  assert.strictEqual(first.body.grantedCrystals, 1860);
  const save = db.getSave(user.id);
  const tampered = { ...save.data };
  delete tampered["hk-iap-first-purchase"];
  db.upsertSave(user.id, tampered, save.version);
  const second = await verify("hk.crystals.880", "txn-2");
  assert.strictEqual(second.body.grantedCrystals, 980);
  assert.strictEqual(second.body.firstPurchaseApplied, false);
  assert.strictEqual(db.getSave(user.id).data["hk-crystals"], "2840");
});
