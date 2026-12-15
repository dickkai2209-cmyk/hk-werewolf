/* ============================================================================
   HK狼人殺 — 測試模式 tester.js（2026-12-15 安全收緊）
   正常模式（預設）：無指定身份選單、無加速掣、無 99,999、無全擁有。
   Tester 只可以由 URL ?tester=1 開啟；開咗之後靠 sessionStorage
   hk-tester-mode 喺同一分頁流程（大廳→抽牌→夜晚）延續，閂分頁即完。
   ?tester=0 即時熄。舊版 localStorage hk-tester / 全開放種子一律清除／
   還原，唔再有「任何人入嚟自動全開放」。
   唔污染正常存檔：全擁有／稱號／出戰寵／造型／頭像框喺 tester 期間
   經 session 虛擬覆蓋層（virtual overlay）讀寫，正常 key
   hk-owned-extra / hk-titles / hk-equipped-pet / hk-equipped /
   hk-equipped-frame 永遠唔會被 tester 寫入；錢包等沿用 -tester 後綴 key。
   hk-owned-extra-backup / hk-titles-backup 只喺 tester 期間留低正常值
   畀 cloud-save 識別「唔好同步 tester 擁有」，返正常模式即還原＋刪除。
   載入方式：同步 <script>，放喺 <head>（各頁 inline script 讀擁有之前）。
   ============================================================================ */
(function () {
  var SESSION_KEY = "hk-tester-mode";
  var OWNED_KEY = "hk-owned-extra";
  var BACKUP_KEY = "hk-owned-extra-backup";
  var TITLES_KEY = "hk-titles";
  var TITLES_BACKUP_KEY = "hk-titles-backup";
  var PET_KEY = "hk-equipped-pet";
  var TESTER_PET = "月影狼寶";
  var TESTER_OWNED = [
    /* 10 人物造型 */
    "血月伯爵", "星辰占卜師", "霓虹夜行者", "緋紅女武神",
    "銀翼審判官", "翡翠蝶姬", "幽藍魔導士", "黑玫瑰大小姐",
    "機械狼獵手", "月見巫女",
    /* 頭像框（商城名＋更換頁名＋舊名） */
    "血月狼瞳框", "星月法陣框", "翡翠秘境框", "幻影羽翼框",
    "狼王金冠框", "經典銀月框",
    "新月頭像框", "血玫瑰頭像框", "星穹頭像框", "翡翠頭像框",
    "銀狼頭像框", "皇冠頭像框",
    "新月金", "血月玫瑰", "星辰藍", "翡翠藤", "銀狼牙", "皇冠鑽",
    /* 13 卡背＋舊名 */
    "原始卡背", "星夜維港卡背", "血月狼皇卡背", "紫金法陣卡背",
    "幻影羽翼卡背", "翡翠秘境卡背", "經典暗紋卡背",
    "月亮星辰卡背", "血月狼卡背", "金玫瑰卡背", "紫水晶卡背",
    "齒輪時鐘卡背", "星盤卡背",
    "星月", "血月狼", "金玫瑰", "紫水晶", "齒輪鐘錶", "十二宮星盤",
    /* 7 場景＋舊名 */
    "維多利亞港", "香港・山頂景", "香港・霓虹旺角",
    "台灣・九份山城", "台灣・台北101星空",
    "日本・京都鳥居", "日本・富士山月",
    "太平山頂", "旺角夜市", "九份", "台北101", "京都櫻", "富士山",
    /* 8 特效＋舊名 */
    "血月登場特效", "星辰降臨特效", "金色聲浪", "紫晶光環",
    "暗影狼嘯", "古金卷軸框", "血月霓虹框", "星空流光框",
    "血月", "星辰", "金聲浪", "紫晶", "古金卷軸", "血月霓虹", "星空流光",
    /* 道具 */
    "身份迴避卡", "迴避卡", "迴避卡 x3", "雙倍經驗卡",
    "幸運金幣袋", "超值道具禮包",
    /* 成就限定獎勵 */
    "秘藥星環", "限定卡背"
  ];

  var TESTER_TITLES = ["神探", "榮耀狼王"];
  var rawGet = null, rawSet = null, rawDel = null;
  try {
    rawGet = Storage.prototype.getItem;
    rawSet = Storage.prototype.setItem;
    rawDel = Storage.prototype.removeItem;
  } catch (e) {}
  function ls(k) { try { return rawGet.call(localStorage, k); } catch (e) { return null; } }
  function setLs(k, v) { try { rawSet.call(localStorage, k, v); } catch (e) {} }
  function delLs(k) { try { rawDel.call(localStorage, k); } catch (e) {} }
  function ss(k) { try { return rawGet.call(sessionStorage, k); } catch (e) { return null; } }
  function setSs(k, v) { try { rawSet.call(sessionStorage, k, v); } catch (e) {} }
  function delSs(k) { try { rawDel.call(sessionStorage, k); } catch (e) {} }
  function loadArrRaw(k) {
    try { var v = JSON.parse(ls(k) || "[]"); return Array.isArray(v) ? v : []; }
    catch (e) { return []; }
  }
  /* 舊版污染清理：有 backup 即還原正常擁有／稱號並刪 backup；
     出戰寵若係 tester 種落嘅月影狼寶而正常存檔根本未擁有，移除。 */
  function restoreLegacy() {
    var hadBackup = false;
    var bak = ls(BACKUP_KEY);
    if (bak !== null) { setLs(OWNED_KEY, bak); delLs(BACKUP_KEY); hadBackup = true; }
    var titleBak = ls(TITLES_BACKUP_KEY);
    if (titleBak !== null) { setLs(TITLES_KEY, titleBak); delLs(TITLES_BACKUP_KEY); hadBackup = true; }
    if (hadBackup && ls(PET_KEY) === TESTER_PET) {
      var ownedPets = {};
      try { ownedPets = JSON.parse(ls("hk-owned-pets") || "{}") || {}; } catch (e) {}
      if (!(ownedPets[TESTER_PET] > 0)) delLs(PET_KEY);
    }
    return hadBackup;
  }
  /* ---- 開關判定：只認 ?tester=1 入口 + 同 session 延續 ---- */
  var param = null;
  try { param = new URLSearchParams(location.search).get("tester"); } catch (e) {}
  if (param === "1") setSs(SESSION_KEY, "1");
  else if (param === "0") { delSs(SESSION_KEY); delSs("hk-speed"); }
  var on = ss(SESSION_KEY) === "1";
  /* 舊持久旗標一律唔再有效（設定頁舊開關寫嘅 hk-tester 都唔算數） */
  delLs("hk-tester"); delLs("hk-tester-optout");
  restoreLegacy();
  window.HK_TESTER = on;
  try {
    if (on) document.documentElement.setAttribute("data-tester", "1");
    else document.documentElement.removeAttribute("data-tester");
  } catch (e) {}

  if (on) {
    /* 留低正常值畀 cloud-save：tester 擁有唔入雲端存檔 */
    if (ls(BACKUP_KEY) === null) setLs(BACKUP_KEY, JSON.stringify(loadArrRaw(OWNED_KEY)));
    if (ls(TITLES_BACKUP_KEY) === null) setLs(TITLES_BACKUP_KEY, JSON.stringify(loadArrRaw(TITLES_KEY)));
    /* 虛擬覆蓋層：tester 讀寫以下 key 全部去 session，唔掂正常存檔 */
    var VIRTUAL = {};
    [OWNED_KEY, TITLES_KEY, PET_KEY, "hk-equipped", "hk-equipped-frame"]
      .forEach(function (k) { VIRTUAL[k] = "hk-tester-virtual:" + k; });
    function virtualGet(k) {
      var raw = ss(VIRTUAL[k]);
      if (raw !== null) {
        try { var w = JSON.parse(raw); return w && w.removed ? null : String(w.v); }
        catch (e) { return raw; }
      }
      if (k === OWNED_KEY || k === TITLES_KEY) {
        var merged = loadArrRaw(k);
        var extra = k === OWNED_KEY ? TESTER_OWNED.concat(loadArrRaw(OWNED_KEY + "-tester"))
                                    : TESTER_TITLES.concat(loadArrRaw(TITLES_KEY + "-tester"));
        extra.forEach(function (n) { if (merged.indexOf(n) === -1) merged.push(n); });
        return JSON.stringify(merged);
      }
      if (k === PET_KEY) return TESTER_PET;
      return ls(k); /* 造型／頭像框：由正常裝備起步，改動只入虛擬層 */
    }
    try {
      Storage.prototype.getItem = function (k) {
        if (this === localStorage && VIRTUAL[k]) return virtualGet(k);
        return rawGet.call(this, k);
      };
      Storage.prototype.setItem = function (k, v) {
        if (this === localStorage && VIRTUAL[k]) {
          setSs(VIRTUAL[k], JSON.stringify({ v: String(v) })); return;
        }
        return rawSet.call(this, k, v);
      };
      Storage.prototype.removeItem = function (k) {
        if (this === localStorage && VIRTUAL[k]) {
          setSs(VIRTUAL[k], JSON.stringify({ removed: true })); return;
        }
        return rawDel.call(this, k);
      };
    } catch (e) {}
  }

  window.HKTester = {
    isOn: function () { return ss(SESSION_KEY) === "1"; },
    openAllBuild: false,
    enable: function () {
      var u = new URL(location.href); u.searchParams.set("tester", "1");
      location.href = u.toString();
    },
    disable: function () {
      delSs(SESSION_KEY); delSs("hk-speed");
      var u = new URL(location.href); u.searchParams.delete("tester");
      location.href = u.toString();
    }
  };
  /* DOM 覆寫（只限 tester）：頂欄 99,999／迴避卡 99、圖鑑 18/18、測試徽章。
     只改顯示文字，唔寫正常存檔（錢包真值喺 -tester key）。 */
  document.addEventListener("DOMContentLoaded", function () {
    if (!window.HK_TESTER) return;
    var pills = document.querySelectorAll(".pill");
    for (var i = 0; i < pills.length; i++) {
      var p = pills[i], b = p.querySelector("b");
      if (!b) continue;
      var t = p.textContent || "";
      if (t.indexOf("水晶") !== -1) b.textContent = "99,999";
      else if (t.indexOf("迴避卡") !== -1) b.textContent = "99";
      else if (t.indexOf("幣") !== -1) b.textContent = "99,999";
    }
    var counter = document.querySelector(".counter");
    if (counter && counter.textContent.indexOf("已收集") !== -1) counter.textContent = "已收集 18 / 18";
    var badgeNum = document.getElementById("codexBadgeNum");
    if (badgeNum) badgeNum.textContent = "18/18";
    else { var badge = document.getElementById("codexBadge"); if (badge) badge.textContent = "圖鑑 18/18"; }
    var heropet = document.querySelector(".heropet");
    if (heropet) {
      heropet.innerHTML = "<img src=\"assets/crops/pet-moonwolf.png\" alt=\"月影狼寶\" style=\"width:64px;height:64px;object-fit:contain;display:block\">" +
        "<span>月影狼寶 · 出戰中</span>";
    }
    try { if (typeof window.paintOwned === "function") window.paintOwned(); } catch (e) {}
    try { if (typeof window.paint === "function") window.paint(); } catch (e) {}
    var phone = document.getElementById("phone");
    if (phone && !document.querySelector(".tester-badge")) {
      var tag = document.createElement("div");
      tag.className = "tester-badge";
      tag.textContent = "測試";
      phone.appendChild(tag);
    }
  });
})();
