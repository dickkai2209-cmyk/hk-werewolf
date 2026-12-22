/* ============================================================================
   HK狼人殺 — 測試版全開放 tester.js（2026-12-15 Leung 改返預設全開放）
   普通連結預設全開放：99,999 水晶／幣、迴避卡 99、全擁有、寵物 18/18。
   設定頁熄掣或 ?tester=0 可預覽正式版零狀態，並以 hk-tester-optout
   記住，唔會自動彈返開；設定頁開掣或 ?tester=1 即清除 opt-out。
   指定身份選單同 3× 加速係另一層 tester tools，只限 ?tester=1 入口，
   再靠 sessionStorage hk-tester-mode 喺同一分頁流程延續，普通全開放
   唔會外露呢啲工具。真正上架前將 OPEN_ALL_BUILD 改 false，即全站
   預設正式版零狀態（tools 仍然只限 ?tester=1）。
   唔污染正常存檔：全擁有／稱號／出戰寵／造型／頭像框喺全開放期間
   經 session 虛擬覆蓋層（virtual overlay）讀寫，正常 key
   hk-owned-extra / hk-titles / hk-equipped-pet / hk-equipped /
   hk-equipped-frame / hk-equipped-scene / hk-equipped-effect /
   hk-equipped-cardback 永遠唔會被全開放寫入；錢包等沿用 -tester 後綴 key。
   hk-owned-extra-backup / hk-titles-backup 只喺全開放期間留低正常值
   畀 cloud-save 識別「唔好同步測試擁有」，熄全開放即還原＋刪除。
   載入方式：同步 <script>，放喺 <head>（各頁 inline script 讀擁有之前）。
   ============================================================================ */
(function () {
  var OPEN_ALL_BUILD = true; /* 正式上架開關：改 false 即預設零狀態 */
  var SESSION_KEY = "hk-tester-mode"; /* 只代表指定身份／加速 tools */
  var OPT_OUT_KEY = "hk-tester-optout";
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
  /* ---- 開關判定 ----
     ?tester=1：開全開放 + 指定身份／加速 tools（tools 靠 session 延續）。
     ?tester=0：熄 tools + 記住 opt-out，預覽正式版零狀態。
     無參數：全開放跟 OPEN_ALL_BUILD 同 opt-out；tools 只跟 session。 */
  var param = null;
  try { param = new URLSearchParams(location.search).get("tester"); } catch (e) {}
  if (param === "1") { setSs(SESSION_KEY, "1"); delLs(OPT_OUT_KEY); }
  else if (param === "0") {
    delSs(SESSION_KEY); delSs("hk-speed"); setLs(OPT_OUT_KEY, "1");
  }
  var toolsOn = ss(SESSION_KEY) === "1";
  var on = OPEN_ALL_BUILD && ls(OPT_OUT_KEY) !== "1";
  /* 舊 hk-tester 旗標唔再用；hk-tester-optout 係現行零狀態記憶，唔可刪。 */
  delLs("hk-tester");
  restoreLegacy();
  window.HK_OPEN_ALL = on;
  window.HK_TESTER_TOOLS = toolsOn;
  window.HK_TESTER = on; /* 相容既有全開放判斷（錢包／擁有／寵物） */
  try {
    if (on) document.documentElement.setAttribute("data-tester", "1");
    else document.documentElement.removeAttribute("data-tester");
    if (toolsOn) document.documentElement.setAttribute("data-tester-tools", "1");
    else document.documentElement.removeAttribute("data-tester-tools");
  } catch (e) {}

  if (on) {
    /* 留低正常值畀 cloud-save：tester 擁有唔入雲端存檔 */
    if (ls(BACKUP_KEY) === null) setLs(BACKUP_KEY, JSON.stringify(loadArrRaw(OWNED_KEY)));
    if (ls(TITLES_BACKUP_KEY) === null) setLs(TITLES_BACKUP_KEY, JSON.stringify(loadArrRaw(TITLES_KEY)));
    /* 虛擬覆蓋層：tester 讀寫以下 key 全部去 session，唔掂正常存檔 */
    var VIRTUAL = {};
    [OWNED_KEY, TITLES_KEY, PET_KEY, "hk-equipped", "hk-equipped-frame",
     "hk-equipped-scene", "hk-equipped-effect", "hk-equipped-cardback",
     "hk-equipped-shop-frame"] /* ninefix52-B 場景/特效/卡背 + ninefix53-B 商城框名裝備唔好漏入正式存檔 */
      .forEach(function (k) { VIRTUAL[k] = "hk-tester-virtual:" + k; });
    function virtualGet(k) {
      var raw = ss(VIRTUAL[k]);
      if (raw !== null) {
        try { var w = JSON.parse(raw); /* ninefix60-B: 錯型wrapper唔好回"null"/"undefined"毒化裝備,當無虛擬值行預設 */ if (w && typeof w === "object" && !Array.isArray(w) && (w.removed || typeof w.v === "string")) return w.removed ? null : w.v; } catch (e) {}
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
        if (this === localStorage && Object.prototype.hasOwnProperty.call(VIRTUAL,k)) return virtualGet(k); /* ninefix60-B */
        return rawGet.call(this, k);
      };
      Storage.prototype.setItem = function (k, v) {
        if (this === localStorage && Object.prototype.hasOwnProperty.call(VIRTUAL,k)) { /* ninefix60-B: 原型key唔入虛擬層 */
          setSs(VIRTUAL[k], JSON.stringify({ v: String(v) })); return;
        }
        return rawSet.call(this, k, v);
      };
      Storage.prototype.removeItem = function (k) {
        if (this === localStorage && Object.prototype.hasOwnProperty.call(VIRTUAL,k)) { /* ninefix60-B */
          setSs(VIRTUAL[k], JSON.stringify({ removed: true })); return;
        }
        return rawDel.call(this, k);
      };
    } catch (e) {}
  }

  window.HKTester = {
    /* isOn = 全開放（設定頁開關／排名演示註明）；tools 另用 isToolsOn。 */
    isOn: function () { return OPEN_ALL_BUILD && ls(OPT_OUT_KEY) !== "1"; },
    isOpenAll: function () { return OPEN_ALL_BUILD && ls(OPT_OUT_KEY) !== "1"; },
    isToolsOn: function () { return ss(SESSION_KEY) === "1"; },
    openAllBuild: OPEN_ALL_BUILD,
    enable: function () {
      delLs(OPT_OUT_KEY);
      var u = new URL(location.href); u.searchParams.delete("tester");
      location.href = u.toString();
    },
    disable: function () {
      setLs(OPT_OUT_KEY, "1");
      delSs(SESSION_KEY); delSs("hk-speed");
      var u = new URL(location.href); u.searchParams.delete("tester");
      location.href = u.toString();
    },
    /* ninefix53-B: 刪除帳號專用 raw purge。虛擬層開住時普通 removeItem 只寫 session 標記，
       正式 hk-owned-extra/hk-titles/裝備+backup 會留低並喺刪除後復活；呢度用 raw 方法
       清晒 hk-*（keep 除外，含 backup 同虛擬標記），唔經虛擬層。 */
    purgeAccountData: function (keep) {
      keep = keep || {};
      var removed = 0;
      try {
        var keys = [];
        for (var i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
        keys.forEach(function (k) {
          if (k && k.indexOf("hk-") === 0 && !keep[k]) { delLs(k); removed++; }
        });
      } catch (e) {}
      try {
        var skeys = [];
        for (var j = 0; j < sessionStorage.length; j++) skeys.push(sessionStorage.key(j));
        skeys.forEach(function (k) {
          if (k && k.indexOf("hk-") === 0) { delSs(k); removed++; }
        });
      } catch (e) {}
      return removed;
    }
  };
  /* DOM 覆寫（全開放）：頂欄 99,999／迴避卡 99、圖鑑 18/18。
     「測試」徽章只限 tools。只改顯示文字，唔寫正常存檔（錢包真值喺 -tester key）。 */
  document.addEventListener("DOMContentLoaded", function () {
    if (!window.HK_TESTER && !window.HK_TESTER_TOOLS) return;
    /* 頂欄餘額只由 avatar-apply paintBalances / HKState.paint 畫真值
       （hk-crystals[-tester] 等同一份 key，全站一致）。
       以前呢度硬寫 99,999，同真值 paint 邊個後行就邊個贏，
       令首頁 96,396、圖鑑變第二個數（2026-12-15 Leung 實測）。 */
    var counter = window.HK_TESTER ? document.querySelector(".counter") : null;
    if (counter && counter.textContent.indexOf("已收集") !== -1) counter.textContent = "已收集 18 / 18";
    var badgeNum = window.HK_TESTER ? document.getElementById("codexBadgeNum") : null;
    if (badgeNum) badgeNum.textContent = "18/18";
    else if (window.HK_TESTER) { var badge = document.getElementById("codexBadge"); if (badge) badge.textContent = "圖鑑 18/18"; }
    var heropet = window.HK_TESTER ? document.querySelector(".heropet") : null;
    if (heropet) {
      heropet.innerHTML = "<img src=\"assets/crops/pet-moonwolf.png\" alt=\"月影狼寶\" style=\"width:64px;height:64px;object-fit:contain;display:block\">" +
        "<span>月影狼寶 · 出戰中</span>";
    }
    try { if (typeof window.paintOwned === "function") window.paintOwned(); } catch (e) {}
    try { if (typeof window.paint === "function") window.paint(); } catch (e) {}
    var phone = document.getElementById("phone");
    if (window.HK_TESTER_TOOLS && phone && !document.querySelector(".tester-badge")) {
      var tag = document.createElement("div");
      tag.className = "tester-badge";
      tag.textContent = "測試";
      phone.appendChild(tag);
    }
  });
})();
