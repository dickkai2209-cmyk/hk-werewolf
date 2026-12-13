'use strict';
/**
 * HK Werewolf IAP catalogue — Group C (server phase).
 *
 * Prices / grants are copied from homepage-hotspots/topup.html (design 148):
 *   月夜通行證（月卡） HK$38  即得 300 水晶 · 每日領 30 水晶
 *   80 水晶    HK$8    bonus 0
 *   400 水晶   HK$38   bonus +20
 *   880 水晶   HK$78   bonus +100
 *   1,880 水晶 HK$158  bonus +300
 *   4,880 水晶 HK$388  bonus +1,000
 *   10,480 水晶 HK$788 bonus +2,600
 *   Every crystal pack carries 首充雙倍 (first-purchase double): the first
 *   purchase of that pack additionally grants the base amount once more
 *   (topup preview: 合計（首充） = pack + bonus + pack).
 *
 * Store product IDs below must be created verbatim in App Store Connect and
 * Google Play Console. The HKD figures are the reference / intended price
 * tier only — the store's localised price is authoritative at checkout and
 * may differ by storefront, tax and price-tier rounding.
 *
 * First-purchase-double scope: per productId, per account (each pack can be
 * doubled once), matching the per-pack 首充雙倍 tag on every pack card in
 * topup.html. If Leung instead wants one double per account in total, flip
 * FIRST_PURCHASE_SCOPE to 'account' — grant maths and the save flag key in
 * iap.js both follow this constant.
 */

const FIRST_PURCHASE_SCOPE = 'product'; // 'product' | 'account'

const MONTHLY_PASS = Object.freeze({
  productId: 'hk.monthly.pass',
  id: 'hk.monthly.pass',
  type: 'monthly_pass',
  // Store type recommendation: auto-renewing subscription (1 month).
  // iap.js also accepts a Google in-app-product token for this id as a
  // fallback, so a non-renewing / consumable setup still verifies.
  storeType: 'auto_renewing_subscription',
  name: '月夜通行證（月卡）',
  priceHkd: 38,
  currency: 'HKD',
  immediateCrystals: 300,
  dailyCrystals: 30,
  durationDays: 30,
  firstPurchaseDouble: false,
});

const CRYSTAL_PACKS = Object.freeze([
  { productId: 'hk.crystals.80',    baseCrystals: 80,    bonusCrystals: 0,    priceHkd: 8 },
  { productId: 'hk.crystals.400',   baseCrystals: 400,   bonusCrystals: 20,   priceHkd: 38 },
  { productId: 'hk.crystals.880',   baseCrystals: 880,   bonusCrystals: 100,  priceHkd: 78 },
  { productId: 'hk.crystals.1880',  baseCrystals: 1880,  bonusCrystals: 300,  priceHkd: 158 },
  { productId: 'hk.crystals.4880',  baseCrystals: 4880,  bonusCrystals: 1000, priceHkd: 388 },
  { productId: 'hk.crystals.10480', baseCrystals: 10480, bonusCrystals: 2600, priceHkd: 788 },
].map((p) => Object.freeze({
  ...p,
  id: p.productId,
  type: 'crystal_pack',
  storeType: 'consumable',
  name: `${p.baseCrystals.toLocaleString('en-US')} 水晶`,
  currency: 'HKD',
  firstPurchaseDouble: true,
})));

const PRODUCTS = Object.freeze([MONTHLY_PASS, ...CRYSTAL_PACKS]);

const BY_ID = new Map(PRODUCTS.map((p) => [p.productId, p]));

function getProduct(productId) {
  return BY_ID.get(String(productId || '')) || null;
}

function listProducts() {
  // Plain copies so callers / JSON serialisation never mutate the catalogue.
  return PRODUCTS.map((p) => ({ ...p }));
}

/**
 * Grant maths for one verified purchase.
 * @param {object} product catalogue entry (or productId string)
 * @param {{firstPurchase?: boolean}} [opts] firstPurchase = 首充雙倍 still unused
 * @returns {{productId,type,baseCrystals,bonusCrystals,firstPurchaseDoubleCrystals,
 *            immediateCrystals,totalCrystals,dailyCrystals,durationDays,firstPurchaseApplied}}
 */
function computeGrant(product, opts = {}) {
  const p = typeof product === 'string' ? getProduct(product) : product;
  if (!p) throw new Error(`unknown_product:${product}`);
  if (p.type === 'monthly_pass') {
    return {
      productId: p.productId,
      type: p.type,
      baseCrystals: p.immediateCrystals,
      bonusCrystals: 0,
      firstPurchaseDoubleCrystals: 0,
      immediateCrystals: p.immediateCrystals,
      totalCrystals: p.immediateCrystals,
      dailyCrystals: p.dailyCrystals,
      durationDays: p.durationDays,
      firstPurchaseApplied: false,
    };
  }
  const first = Boolean(opts.firstPurchase) && p.firstPurchaseDouble;
  const doubleCrystals = first ? p.baseCrystals : 0;
  const total = p.baseCrystals + p.bonusCrystals + doubleCrystals;
  return {
    productId: p.productId,
    type: p.type,
    baseCrystals: p.baseCrystals,
    bonusCrystals: p.bonusCrystals,
    firstPurchaseDoubleCrystals: doubleCrystals,
    immediateCrystals: total,
    totalCrystals: total,
    dailyCrystals: 0,
    durationDays: 0,
    firstPurchaseApplied: first,
  };
}

/** Save-data key that remembers which first-purchase doubles are spent. */
const FIRST_PURCHASE_SAVE_KEY = 'hk-iap-first-purchase';
/** Save-data keys shared with the client (topup.html / hk-state.js). */
const CRYSTALS_SAVE_KEY = 'hk-crystals';
const MONTHLY_PASS_SAVE_KEY = 'hk-monthly-pass';
/** Processed transaction ids mirrored into the save for grant/record atomicity. */
const PROCESSED_TXN_SAVE_KEY = 'hk-iap-processed';

function firstPurchaseFlagKey(productId) {
  return FIRST_PURCHASE_SCOPE === 'account' ? '__account__' : String(productId);
}

module.exports = {
  PRODUCTS,
  CRYSTAL_PACKS,
  MONTHLY_PASS,
  FIRST_PURCHASE_SCOPE,
  FIRST_PURCHASE_SAVE_KEY,
  CRYSTALS_SAVE_KEY,
  MONTHLY_PASS_SAVE_KEY,
  PROCESSED_TXN_SAVE_KEY,
  getProduct,
  listProducts,
  computeGrant,
  firstPurchaseFlagKey,
};
