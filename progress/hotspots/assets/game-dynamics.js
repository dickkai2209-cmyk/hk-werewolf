/* 遊戲中人物+寵物新動態（2026-12-14 Leung：新動態覆蓋舊，遊戲中都要出現）
   人物 = char-mesh.js Canvas 網格（呼吸/眨眼/海風，腳底釘死，單層唔重疊）
   寵物 = pet-rig.js 部件 rig（呼吸/眨眼/搖尾拍翼等真習性，唔上下浮）
   覆蓋舊動態：mount 前清走舊 rig/mesh/原圖 sprite，永遠只有一層。
   位置：大廳/夜晚 = 露台中間企位（唔遮座位/中間框/按鈕）；
         白天 = 發言企位（自己發言人物 mesh，寵物常駐企位旁，舊 sprite 移除）。 */
(function () {
  var PETS = {
    "月影狼寶": "moonwolf", "血月狼皇": "bloodmoon-king", "幻夜獨角": "unicorn",
    "血月蝙仔": "bat", "占星貓頭鷹": "owl", "女巫黑貓": "blackcat",
    "翡翠小鹿": "deer", "黃金幼獅": "lion", "幽靈小狐": "fox", "機械狼崽": "mechwolf",
    "蜜絨絨": "bee", "聖光白鴿": "dove", "熊貓": "panda", "企鵝": "penguin",
    "暗影烏鴉": "crow", "月餅兔寶": "moonrabbit", "熊啤啤": "bear", "招財柴犬": "shiba"
  };
  var CHARS = {
    "預設造型": "ajie", "阿傑": "ajie", "血月伯爵": "char10-01", "星辰占卜師": "char10-02",
    "霓虹夜行者": "char10-03", "緋紅女武神": "char10-04", "銀翼審判官": "char10-05",
    "翡翠蝶姬": "char10-06", "幽藍魔導士": "char10-07", "黑玫瑰大小姐": "char10-08",
    "機械狼獵手": "char10-09", "月見巫女": "char10-10"
  };
  var FLY = { "血月蝙仔": 1, "占星貓頭鷹": 1, "蜜絨絨": 1, "暗影烏鴉": 1 };
  function ls(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
  function petName() {
    var n = ls("hk-equipped-pet");
    if (!n && window.HK_TESTER) n = "月影狼寶";
    /* ninefix59-B: 原型寵名（toString/constructor）唔好當真寵出名牌/載 function slug */
    return Object.prototype.hasOwnProperty.call(PETS, n) ? n : "";
  }
  function charSlug() {
    var n = ls("hk-equipped");
    return Object.prototype.hasOwnProperty.call(CHARS, n) ? CHARS[n] : "ajie"; /* ninefix59-B 原型造型名 */
  }

  function ensureAssets(cb) {
    if (!document.querySelector('link[href*="pet-rig.css"]')) {
      var l = document.createElement("link");
      l.rel = "stylesheet"; l.href = "assets/pet-rig.css";
      document.head.appendChild(l);
    }
    var need = [];
    if (!window.mountRig) need.push("assets/pet-rig.js");
    if (!window.mountCharMesh) need.push("assets/char-mesh.js");
    if (!need.length) return cb();
    var left = need.length;
    need.forEach(function (src) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = s.onerror = function () { if (--left === 0) cb(); };
      document.head.appendChild(s);
    });
  }

  var PET_BY_SLUG={}; Object.keys(PETS).forEach(function(k){PET_BY_SLUG[PETS[k]]=k;});
  function mountPet(box, heightPx, slug) {
    var n = slug && PET_BY_SLUG[slug] ? PET_BY_SLUG[slug] : petName();
    if (!n || !window.mountRig) { box.style.display = "none"; return; }
    box.style.display = "";
    box.innerHTML = '<img alt="' + n + '" style="width:100%;height:100%;object-fit:contain">';
    mountRig(box, "pet", PETS[n], heightPx);
    /* 寵物名固定名牌：深紫底金邊牌，唔俾白字裸疊畫面（月影狼寶/狼皇） */
    var plate = document.createElement("div");
    plate.className = "gd-petname";
    plate.textContent = n;
    plate.style.cssText = "position:absolute;left:50%;bottom:calc(100% + 2px);transform:translateX(-50%);" +
      "z-index:6;pointer-events:none;white-space:nowrap;padding:2px 8px;border-radius:999px;" +
      "background:linear-gradient(180deg,#3a2560,#1c1038 55%,#120826);" +
      "border:1.5px solid #d4af37;color:#ffe9a8;font-size:10px;font-weight:900;" +
      "letter-spacing:1px;line-height:1.3;text-shadow:0 1px 2px #000;" +
      "box-shadow:inset 0 0 0 1px rgba(245,215,110,.35),0 2px 6px rgba(0,0,0,.45)";
    box.style.overflow = "visible";
    box.appendChild(plate);
  }
  function mountChar(box, heightPx, slug) {
    if (!window.mountCharMesh) return;
    box.innerHTML = '<img alt="" style="width:100%;height:100%;object-fit:contain">';
    mountCharMesh(box, slug || charSlug(), heightPx);
  }

  /* 大廳/夜晚：露台中間人物+寵物企位 */
  function companion(page) {
    var phone = document.getElementById("phone");
    if (!phone || document.getElementById("hkGameDyn")) return;
    var stage = document.createElement("div");
    stage.id = "hkGameDyn";
    var isNight = page === "night";
    stage.style.cssText = "position:absolute;z-index:4;pointer-events:none;" +
      (isNight
        ? "left:50%;bottom:10px;transform:translateX(-50%);width:96px;height:100px;"
        : "left:45%;bottom:40px;transform:translateX(-50%);width:100px;height:78px;");
    stage.innerHTML =
      '<div class="gd-char" style="position:absolute;left:0;bottom:0;width:56px;height:100%;pointer-events:auto"></div>' +
      '<div class="gd-pet" style="position:absolute;right:0;bottom:0;width:40px;height:40px;pointer-events:auto"></div>';
    phone.appendChild(stage);
    mountChar(stage.querySelector(".gd-char"), isNight ? 100 : 78);
    var pb=stage.querySelector(".gd-pet"); if(!isNight){pb.style.width="40px";pb.style.height="40px";} mountPet(pb, isNight ? 40 : 40);
    /* 夜晚舊寵物 sprite 位（設計213隱藏）保持隱藏，唔同新寵物重疊 */
    var old = document.querySelector(".standee");
    if (old && isNight) old.style.display = "none";
  }

  /* 白天：發言企位覆蓋舊動態 */
  function dayStandee() {
    var standee = document.getElementById("standee");
    var fig = document.getElementById("standeeFig");
    var oldPet = document.getElementById("standeePet");
    if (!standee || !fig) return;
    /* 舊寵物 sprite 永久隱藏，換新 rig 常駐企位左邊。
       唔好 remove：day.html setStandee 會再掂 #standeePet，
       移除會令佢 throw 卡死流程（警長投票後公佈死訊）。 */
    if (oldPet) { oldPet.hidden = true; oldPet.style.display = "none"; }
    var petBox = document.createElement("div");
    petBox.className = "gd-daypet";
    petBox.style.cssText = "position:absolute;left:0;bottom:24px;width:38px;height:38px;z-index:2";
    standee.appendChild(petBox);
    mountPet(petBox, 38);
    /* 人物：自己/法官企位用 mesh（跟裝備造型）；Bot 發言保留原 fig，mesh 清走唔重疊 */
    var charBox = document.createElement("div");
    charBox.className = "gd-daychar";
    charBox.style.cssText = "position:absolute;right:2px;bottom:24px;width:54px;height:94px;z-index:1;display:none";
    standee.appendChild(charBox);
    var cur = "";
    function mySeat() {
      try {
        var g = JSON.parse(sessionStorage.getItem("hk-game-v1") ||
          localStorage.getItem("hk-game-v1") || "null");
        if (g && g.mySeat) return +g.mySeat;
      } catch (e) {}
      return 0;
    }
    function sync() {
      /* Leung 2026-12-31: 右下人物/寵物跟當前發言者。
         自己發言先出自己造型 mesh＋自己出戰寵 rig；
         其他人發言收起自己寵，show 返嗰位玩家嘅寵物 sprite（setStandee 俾）。 */
      var seat = +(standee.dataset.seat || 0);
      var mine = seat ? (seat === mySeat()) :
        (fig.getAttribute("src") || "").indexOf("ajie-fullbody") !== -1;
      var outfit = standee.dataset.outfit || "", petSlug = standee.dataset.pet || "";
      var hasLook = !mine && seat && (outfit || petSlug);
      petBox.style.display = (mine || petSlug) ? "" : "none";
      if (oldPet && !mine && !petSlug && oldPet.getAttribute("src")) {
        oldPet.hidden = false; oldPet.style.display = "";
      } else if (oldPet) { oldPet.hidden = true; oldPet.style.display = "none"; }
      var key = (mine ? charSlug() : outfit) + "|" + seat + "|" + petSlug;
      if (key === cur) return;
      cur = key;
      if (mine || hasLook) {
        charBox.style.display = "";
        fig.style.opacity = "0"; fig.style.visibility = "hidden"; fig.style.animation = "none";
        mountChar(charBox, 94, mine ? "" : outfit);
        if (petSlug) mountPet(petBox, 38, petSlug);
        else if (mine) mountPet(petBox, 38);
      } else {
        charBox.style.display = "none";
        charBox.querySelectorAll(".charmesh,.petrig").forEach(function (x) {
          if (x.__stop) x.__stop(); x.remove();
        });
        fig.style.opacity = ""; fig.style.visibility = ""; fig.style.animation = "";
      }
    }
    new MutationObserver(sync).observe(fig, { attributes: true, attributeFilter: ["src"] });
    new MutationObserver(sync).observe(standee, { attributes: true, attributeFilter: ["data-seat","data-outfit","data-pet"] });
    if (oldPet) new MutationObserver(sync).observe(oldPet, { attributes: true, attributeFilter: ["src"] });
    sync();
  }

  function init() {
    var page = (location.pathname.split("/").pop() || "").replace(".html", "");
    ensureAssets(function () {
      if (page === "day") dayStandee();
      else if (page === "night" || page.indexOf("lobby-") === 0) companion(page);
    });
    /* 裝備變更（另一分頁/面板）即時跟新動態，唔留舊層 */
    window.addEventListener("storage", function (e) {
      if (e.key === "hk-equipped-pet" || e.key === "hk-equipped") location.reload();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
