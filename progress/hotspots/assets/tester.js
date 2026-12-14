/* ============================================================================
   HK狼人殺 — 測試版全開放 tester.js (2026-12-14)
   用途：公開測試連結暫時全開放，任何人入嚟預設有晒所有嘢，唔使
   加參數或開設定。真正上架時將 TEST_BUILD_OPEN_ALL 改返 false，
   即回復新號零狀態／測試模式 OPT-IN。設定頁仍可暫時熄咗預覽
   正式版（會記住 opt-out；?tester=1 可再開返）。
   用法：
     - settings.html「測試帳號」開關（寫入 localStorage hk-tester）
     - URL 參數 ?tester=1 開啟 / ?tester=0 關閉
     - window.HKTester.enable() / .disable() / .isOn()
   載入方式：同步 <script>（唔用 defer），放喺 <head> motion.js 之後。
   原因：各頁嘅擁有狀態（shop-dynamic / shop.html / profile-change）係
   inline script 喺 parse 期間同步由 localStorage 讀出嚟畫；tester.js
   必須喺嗰啲 script 之前種好 hk-owned-extra，否則畫完先改就太遲。
   開啟時會種嘅嘢（只寫 localStorage，唔改任何頁面預設值）：
     - hk-owned-extra：測試包 40 個名（9 人物＝8 舊商城人物＋暗夜爵士
       ［精選造型 380 水晶，2026-12-11 加入商城］＋6 框＋6 卡背＋7 場景＋
       8 特效＋4 道具）；原本嘅 list 會備份喺
       hk-owned-extra-backup，熄機嗰陣還原。
     - hk-equipped-pet：測試模式預設出戰寵（月影狼寶）；只喺開啟嗰陣／
       load 嗰陣未設過先會設為「月影狼寶」，平時 load 唔會覆寫已經換咗
       嘅寵（首頁出戰寵物顯示同萌寵小窩都讀呢個 key）。
   保持不變（進度，唔係物品）：Lv.1、EXP 0/500、信譽分 100、任務／成就
   0/30、扭蛋保底 0/20 及 0/30、場次／勝率／MVP／連勝 0。
   DOM 方面（DOMContentLoaded，開咗先做）：頂欄水晶／幣 99,999、迴避卡 99；
   寵物圖鑑計數 18/18；萌寵小窩圖鑑徽章 18/18；換角頁出戰萌寵位顯示
   月影狼寶；右下角浮動「測試」徽章；有 paintOwned()/paint() 嘅頁會
   再畫一次（防萬一）。搵唔到元素就靜靜跳過，唔會報錯。
   無新增外部資源；唔改零狀態預設值。
   ============================================================================ */
(function () {
  /* 上架開關：true＝測試版全開放；false＝正式版預設零狀態。 */
  var TEST_BUILD_OPEN_ALL = true;
  var FLAG = "hk-tester";
  var OPT_OUT_KEY = "hk-tester-optout";
  var OWNED_KEY = "hk-owned-extra";
  var BACKUP_KEY = "hk-owned-extra-backup";
  var TITLES_KEY = "hk-titles";
  var TITLES_BACKUP_KEY = "hk-titles-backup";
  var PET_KEY = "hk-equipped-pet";
  var TESTER_PET = "月影狼寶";
  /* 全開放名單跟現行商城／更換頁正式名稱；舊名保留作存檔相容。
     商城另有 HK_TESTER 全擁有判斷，呢度種名單係令大廳／更換頁等
     只讀 hk-owned-extra 嘅位置都一致全開。 */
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
  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function setLs(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function delLs(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function loadArr(k) {
    try { var v = JSON.parse(ls(k) || "[]"); return Array.isArray(v) ? v : []; }
    catch (e) { return []; }
  }
  function seedOwned() {
    if (ls(BACKUP_KEY) === null) setLs(BACKUP_KEY, JSON.stringify(loadArr(OWNED_KEY)));
    var cur = loadArr(OWNED_KEY);
    TESTER_OWNED.forEach(function (n) { if (cur.indexOf(n) === -1) cur.push(n); });
    setLs(OWNED_KEY, JSON.stringify(cur));
    if (ls(TITLES_BACKUP_KEY) === null) setLs(TITLES_BACKUP_KEY, JSON.stringify(loadArr(TITLES_KEY)));
    var titles = loadArr(TITLES_KEY);
    TESTER_TITLES.forEach(function (n) { if (titles.indexOf(n) === -1) titles.push(n); });
    setLs(TITLES_KEY, JSON.stringify(titles));
  }
  function restoreOwned() {
    var bak = ls(BACKUP_KEY);
    if (bak !== null) { setLs(OWNED_KEY, bak); delLs(BACKUP_KEY); }
    else {
      var cur = loadArr(OWNED_KEY).filter(function (n) { return TESTER_OWNED.indexOf(n) === -1; });
      setLs(OWNED_KEY, JSON.stringify(cur));
    }
    var titleBak = ls(TITLES_BACKUP_KEY);
    if (titleBak !== null) { setLs(TITLES_KEY, titleBak); delLs(TITLES_BACKUP_KEY); }
  }
  /* URL 參數 ?tester=1 / ?tester=0（喺頁面 parse 之前處理） */
  var param = null;
  try { param = new URLSearchParams(location.search).get("tester"); } catch (e) {}
  var enabling = false;
  if (param === "1") { delLs(OPT_OUT_KEY); setLs(FLAG, "1"); enabling = true; }
  else if (param === "0") { setLs(OPT_OUT_KEY, "1"); delLs(FLAG); }
  else if (TEST_BUILD_OPEN_ALL && ls(OPT_OUT_KEY) !== "1" && ls(FLAG) !== "1") {
    /* 測試版：新訪客／以前未開過嘅人，第一次入任何一頁即全開放。 */
    setLs(FLAG, "1");
  }
  var on = ls(FLAG) === "1";
  window.HK_TESTER = on;
  if (on) {
    seedOwned();
    if (enabling) setLs(PET_KEY, TESTER_PET);
    else if (ls(PET_KEY) === null) setLs(PET_KEY, TESTER_PET);
    try { document.documentElement.setAttribute("data-tester", "1"); } catch (e) {}
  } else {
    restoreOwned();
  }
  window.HKTester = {
    isOn: function () { return ls(FLAG) === "1"; },
    openAllBuild: TEST_BUILD_OPEN_ALL,
    enable: function () {
      delLs(OPT_OUT_KEY);
      setLs(FLAG, "1");
      seedOwned();
      setLs(PET_KEY, TESTER_PET);
      location.reload();
    },
    disable: function () {
      setLs(OPT_OUT_KEY, "1");
      delLs(FLAG);
      restoreOwned();
      location.reload();
    }
  };
  /* DOM 覆寫：頁面 load 完先做（頂欄數字、計數、出戰萌寵位、測試徽章） */
  document.addEventListener("DOMContentLoaded", function () {
    if (!window.HK_TESTER) return;
    /* 頂欄資源：水晶 99,999／幣 99,999／迴避卡 99 */
    var pills = document.querySelectorAll(".pill");
    for (var i = 0; i < pills.length; i++) {
      var p = pills[i], b = p.querySelector("b");
      if (!b) continue;
      var t = p.textContent || "";
      if (t.indexOf("水晶") !== -1) b.textContent = "99,999";
      else if (t.indexOf("迴避卡") !== -1) b.textContent = "99";
      else if (t.indexOf("幣") !== -1) b.textContent = "99,999";
    }
    /* 寵物圖鑑計數 18/18（pet-codex.html .counter；pet-nest.html #codexBadge） */
    var counter = document.querySelector(".counter");
    if (counter && counter.textContent.indexOf("已收集") !== -1) counter.textContent = "已收集 18 / 18";
    var badgeNum = document.getElementById("codexBadgeNum");
    if (badgeNum) badgeNum.textContent = "18/18";
    else { var badge = document.getElementById("codexBadge"); if (badge) badge.textContent = "圖鑑 18/18"; }
    /* 換角頁出戰萌寵位：顯示月影狼寶（profile-change.html / -dynamic.html） */
    var heropet = document.querySelector(".heropet");
    if (heropet) {
      heropet.innerHTML = "<img src=\"assets/crops/pet-moonwolf.png\" alt=\"月影狼寶\" style=\"width:64px;height:64px;object-fit:contain;display:block\">" +
        "<span>月影狼寶 · 出戰中</span>";
    }
    /* 有 repaint 函數嘅頁再畫一次（防排序邊緣情況；本身冪等） */
    try { if (typeof window.paintOwned === "function") window.paintOwned(); } catch (e) {}
    try { if (typeof window.paint === "function") window.paint(); } catch (e) {}
    /* 浮動「測試」徽章（右下角，底欄上面，唔阻撳掣） */
    var phone = document.getElementById("phone");
    if (phone && !document.querySelector(".tester-badge")) {
      var tag = document.createElement("div");
      tag.className = "tester-badge";
      tag.textContent = TEST_BUILD_OPEN_ALL ? "測試版" : "測試";
      phone.appendChild(tag);
    }
  });
})();
