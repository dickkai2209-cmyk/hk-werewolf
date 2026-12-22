/* ============================================================================
   HK狼人殺 — 萌寵本機狀態 pet-state.js（2026-12-13 Group A unfinished build）
   誠實 client-side 機制：全部存 localStorage，唔扮伺服器、唔捏造好友數據。
   載入：tester.js 之後同步 <script>（要讀 window.HK_TESTER）。
   Keys：
     hk-owned-pets        {名: 數量} 真實擁有（扭蛋寫入；重複 = 突破材料）
     hk-owned-pets-tester 測試模式擁有（首次用自動種 18 隻 ×3，唔污染真實）
     hk-pet-stars         {名: 0..4} 突破星級
     hk-pet-intimacy      {名: 0..500} 親密度
     hk-pet-materials     {shard: 紫晶碎, essence: 月華精華}（-tester 測試版）
     hk-pet-dispatch      {missions:{id:{pet,startedAt,endsAt}}, idleLastClaim}
     hk-pet-race          {races,wins,bestRank,bestTime,last:{...}}
     hk-pet-visit         {pop,pats,blessings,day,patToday,blessToday,lastBless}
     hk-coins / hk-coins-tester          幣（新號 0／測試 99,999）
     hk-crystals / hk-crystals-tester    水晶（跟 gacha.html 既有約定）
     hk-dodge-cards / hk-dodge-cards-tester 迴避卡（新號 0／測試 99）
   新號零狀態：無寵、0 幣、0 水晶、0 材料，唔會自動派任何嘢。
   ============================================================================ */
(function () {
  var PETS = [
    { name: "月影狼寶", rarity: "SSR", slug: "moonwolf" },
    { name: "血月狼皇", rarity: "SSR", slug: "bloodmoon-king" },
    { name: "幻夜獨角", rarity: "SSR", slug: "unicorn" },
    { name: "血月蝙仔", rarity: "SR", slug: "bat" },
    { name: "占星貓頭鷹", rarity: "SR", slug: "owl" },
    { name: "女巫黑貓", rarity: "SR", slug: "blackcat" },
    { name: "翡翠小鹿", rarity: "SR", slug: "deer" },
    { name: "黃金幼獅", rarity: "SR", slug: "lion" },
    { name: "幽靈小狐", rarity: "SR", slug: "fox" },
    { name: "機械狼崽", rarity: "SR", slug: "mechwolf" },
    { name: "蜜絨絨", rarity: "SR", slug: "bee" },
    { name: "聖光白鴿", rarity: "R", slug: "dove" },
    { name: "熊貓", rarity: "R", slug: "panda" },
    { name: "企鵝", rarity: "R", slug: "penguin" },
    { name: "暗影烏鴉", rarity: "R", slug: "crow" },
    { name: "月餅兔寶", rarity: "R", slug: "moonrabbit" },
    { name: "熊啤啤", rarity: "R", slug: "bear" },
    { name: "招財柴犬", rarity: "R", slug: "shiba" }
  ];
  var BY_NAME = {};
  PETS.forEach(function (p) { BY_NAME[p.name] = p; });

  function tester() { return !!window.HK_TESTER; }
  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function setLs(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function loadObj(k, dflt) {
    /* ninefix51-B: array 都係 typeof object，之前 owned/materials 存成 [] 時
       加嘅名屬性會俾 JSON.stringify 掉走（派寵/材料靜靜消失）；只收 plain object。 */
    try { var v = JSON.parse(ls(k) || "null");
      return (v && typeof v === "object" && !Array.isArray(v)) ? v : (dflt || {}); }
    catch (e) { return dflt || {}; }
  }
  function cnt(v, cap) { var n = parseInt(v, 10); return isNaN(n) ? 0 : Math.min(cap, Math.max(0, n)); }
  function known(n) { return Object.prototype.hasOwnProperty.call(BY_NAME, n); }
  function saveObj(k, v) { setLs(k, JSON.stringify(v)); }
  function intOf(k, dflt) {
    var s = ls(k);
    if (s === null) return dflt;
    var n = parseInt(s, 10);
    return isNaN(n) ? dflt : Math.min(999999, Math.max(0, n)); /* ninefix51-B: 錯檔巨額 cap */
  }

  /* ---------- 擁有（數量含重複） ---------- */
  function ownedKey() { return tester() ? "hk-owned-pets-tester" : "hk-owned-pets"; }
  function ownedMap() {
    var m = loadObj(ownedKey());
    if (tester() && ls(ownedKey()) === null) {
      m = {};
      PETS.forEach(function (p) { m[p.name] = 3; }); /* 測試包：每隻 3 隻（含重複作突破材料） */
      saveObj(ownedKey(), m);
    }
    /* 出戰寵必然已擁有（舊存檔兼容）；新號無出戰寵，唔會因此有寵 */
    if (!tester()) {
      var eq = ls("hk-equipped-pet");
      if (eq && known(eq) && !(cnt(m[eq], 9999) > 0)) { m[eq] = 1; saveObj(ownedKey(), m); }
      /* fix-audit-2026-12-14-b starter柴犬同步：首頁贈咗/出戰係柴犬，
         小窩同圖鑑都要有；邊頁先入都補齊並寫返存檔 */
      if (!Object.keys(m).some(function (k) { return cnt(m[k], 9999) > 0; }) && !eq && !ls("hk-starter-pet-gift")) {
        m["招財柴犬"] = 1; saveObj(ownedKey(), m);
        setLs("hk-equipped-pet", "招財柴犬"); setLs("hk-starter-pet-gift", "1");
      } else if (ls("hk-starter-pet-gift") && eq === "招財柴犬" && !(cnt(m["招財柴犬"], 9999) > 0)) {
        m["招財柴犬"] = 1; saveObj(ownedKey(), m);
      }
    }
    return m;
  }
  function ownedCount(name) { return known(name) ? cnt(ownedMap()[name], 9999) : 0; } /* ninefix51-B: |0 會俾 2^31 溢出變負 */
  function ownedNames() {
    var m = ownedMap();
    return PETS.filter(function (p) { return cnt(m[p.name], 9999) > 0; }).map(function (p) { return p.name; });
  }
  function addOwned(names) {
    if (!Array.isArray(names)) return []; /* ninefix60-B: 錯型唔好throw死扭蛋流程 */
    var m = ownedMap(), fresh = [];
    names.forEach(function (n) {
      if (!known(n)) return; /* ninefix51-B: "toString" 等原型名唔係寵 */
      if (!(cnt(m[n], 9999) > 0)) fresh.push(n);
      m[n] = Math.min(9999, cnt(m[n], 9999) + 1);
    });
    saveObj(ownedKey(), m);
    return fresh;
  }
  function consumeDuplicate(name) {
    var m = ownedMap();
    if (!known(name) || cnt(m[name], 9999) < 2) return false;
    m[name] = cnt(m[name], 9999) - 1;
    saveObj(ownedKey(), m);
    return true;
  }
  function equipped() {
    var eq = ls("hk-equipped-pet");
    if (eq && known(eq) && ownedCount(eq) > 0) return eq;
    if (tester()) return "月影狼寶";
    var names = ownedNames();
    return names.length ? names[0] : null;
  }

  /* ---------- 資源 ---------- */
  var RES = {
    coins:    { key: "hk-coins",       tkey: "hk-coins-tester",       dflt: 0, tdflt: 99999, label: "幣" },
    crystals: { key: "hk-crystals",    tkey: "hk-crystals-tester",    dflt: 0, tdflt: 99999, label: "水晶" },
    dodge:    { key: "hk-dodge-cards", tkey: "hk-dodge-cards-tester", dflt: 0, tdflt: 99,    label: "迴避卡" }
  };
  function resGet(kind) {
    var r = Object.prototype.hasOwnProperty.call(RES,kind) ? RES[kind] : RES.coins; /* ninefix60-B: 原型kind唔拎function */
    return intOf(tester() ? r.tkey : r.key, tester() ? r.tdflt : r.dflt);
  }
  function resAdd(kind, delta) {
    if (!Object.prototype.hasOwnProperty.call(RES,kind)) return 0; /* ninefix60-B */
    var r = RES[kind];
    delta = Math.floor(Number(delta)); if (!isFinite(delta)) delta = 0; /* ninefix51-B: NaN 唔好寫入餘額 */
    var v = Math.min(999999, Math.max(0, resGet(kind) + delta));
    setLs(tester() ? r.tkey : r.key, String(v));
    paintTopbar();
    return v;
  }
  function paintTopbar() {
    var pills = document.querySelectorAll(".pill");
    for (var i = 0; i < pills.length; i++) {
      var b = pills[i].querySelector("b");
      if (!b) continue;
      var t = pills[i].textContent || "";
      if (t.indexOf("水晶") !== -1) b.textContent = resGet("crystals").toLocaleString("en-US");
      else if (t.indexOf("迴避卡") !== -1) b.textContent = resGet("dodge").toLocaleString("en-US");
      else if (t.indexOf("幣") !== -1) b.textContent = resGet("coins").toLocaleString("en-US");
    }
    var c = document.getElementById("crystals");
    if (c) c.textContent = resGet("crystals").toLocaleString("en-US");
  }

  /* ---------- 材料（紫晶碎／月華精華，突破用） ---------- */
  function matKey() { return tester() ? "hk-pet-materials-tester" : "hk-pet-materials"; }
  function materials() {
    var m = loadObj(matKey());
    if (tester() && ls(matKey()) === null) { m = { shard: 99, essence: 99 }; saveObj(matKey(), m); }
    return { shard: cnt(m.shard, 99999), essence: cnt(m.essence, 99999) };
  }
  function matAdd(kind, delta) {
    var m = materials();
    if (kind !== "shard" && kind !== "essence") return 0;
    delta = Math.floor(Number(delta)); if (!isFinite(delta)) delta = 0;
    m[kind] = Math.min(99999, Math.max(0, m[kind] + delta));
    saveObj(matKey(), m);
    return m[kind];
  }

  /* ---------- 星級／親密度 ---------- */
  var MAX_STAR = 4, MAX_INTIMACY = 500;
  function stars(name) { return known(name) ? cnt(loadObj("hk-pet-stars")[name], MAX_STAR) : 0; }
  function setStars(name, n) {
    var m = loadObj("hk-pet-stars");
    if (!known(name)) return 0;
    m[name] = cnt(n, MAX_STAR);
    saveObj("hk-pet-stars", m);
    return m[name];
  }
  function starText(name) {
    var s = stars(name), out = "";
    for (var i = 0; i < MAX_STAR; i++) out += i < s ? "★" : "☆";
    return out;
  }
  function intimacy(name) { return known(name) ? cnt(loadObj("hk-pet-intimacy")[name], MAX_INTIMACY) : 0; }
  function addIntimacy(name, delta) {
    if (!name || !known(name)) return 0;
    delta = Math.floor(Number(delta)); if (!isFinite(delta)) delta = 0;
    var m = loadObj("hk-pet-intimacy");
    m[name] = Math.min(MAX_INTIMACY, Math.max(0, cnt(m[name], MAX_INTIMACY) + delta));
    saveObj("hk-pet-intimacy", m);
    return m[name];
  }

  /* 頂欄真餘額：tester.js DOMContentLoaded 先寫 99,999，我哋後註冊覆寫返真數 */
  document.addEventListener("DOMContentLoaded", paintTopbar);

  window.HKPet = {
    PETS: PETS, BY_NAME: BY_NAME, MAX_STAR: MAX_STAR, MAX_INTIMACY: MAX_INTIMACY,
    tester: tester, loadObj: loadObj, saveObj: saveObj,
    ownedMap: ownedMap, ownedCount: ownedCount, ownedNames: ownedNames,
    addOwned: addOwned, consumeDuplicate: consumeDuplicate, equipped: equipped,
    coins: function () { return resGet("coins"); },
    crystals: function () { return resGet("crystals"); },
    dodge: function () { return resGet("dodge"); },
    addCoins: function (d) { return resAdd("coins", d); },
    addCrystals: function (d) { return resAdd("crystals", d); },
    addDodge: function (d) { return resAdd("dodge", d); },
    materials: materials, matAdd: matAdd,
    stars: stars, setStars: setStars, starText: starText,
    intimacy: intimacy, addIntimacy: addIntimacy,
    paintTopbar: paintTopbar
  };
})();
