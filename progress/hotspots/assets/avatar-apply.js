/* HK Werewolf avatar system: 阿傑 + 10 supplied avatars (Leung 2026-12-12).
   Choice persists in localStorage hk-avatar; fresh default 阿傑.
   Entry (Leung 2026-12-12 19:23): tapping the top-left topbar avatar opens
   the avatar-edit modal site-wide. 更換人物 (outfit) never changes avatars. */
(function () {
  var LIST = [
    { id: "ajie", name: "阿傑", src: "assets/crops/ajie-avatar-256.webp" },
    { id: "a01", name: "銀髮眼鏡執事", src: "assets/crops/avatar10-01.webp" },
    { id: "a02", name: "栗髮珍珠少女", src: "assets/crops/avatar10-02.webp" },
    { id: "a03", name: "橘髮俏皮少年", src: "assets/crops/avatar10-03.webp" },
    { id: "a04", name: "黑長直紫眸少女", src: "assets/crops/avatar10-04.webp" },
    { id: "a05", name: "金髮綠眸貴族", src: "assets/crops/avatar10-05.webp" },
    { id: "a06", name: "粉髮雙馬尾星少女", src: "assets/crops/avatar10-06.webp" },
    { id: "a07", name: "黑銀挑染大叔", src: "assets/crops/avatar10-07.webp" },
    { id: "a08", name: "短髮元氣學妹", src: "assets/crops/avatar10-08.webp" },
    { id: "a09", name: "白髮兜帽少年", src: "assets/crops/avatar10-09.webp" },
    { id: "a10", name: "紫髮薔薇大小姐", src: "assets/crops/avatar10-10.webp" }
  ];
  function get() {
    try { var v = localStorage.getItem("hk-avatar"); if (v && LIST.some(function (a) { return a.id === v; })) return v; } catch (e) {}
    return "ajie";
  }
  function src(id) {
    var a = LIST.filter(function (x) { return x.id === (id || get()); })[0];
    return a ? a.src : LIST[0].src;
  }
  function apply() {
    var s = src();
    document.querySelectorAll(".topbar .avatar img, [data-self-avatar]").forEach(function (img) { img.src = s; });
  }
  function set(id) {
    try { localStorage.setItem("hk-avatar", id); } catch (e) {}
    apply();
    document.dispatchEvent(new CustomEvent("hk-avatar-change", { detail: { id: id, src: src(id) } }));
  }

  /* ---- avatar-edit modal (fine gold frame, text in frame, no shadows) ---- */
  var CSS = [
    ".hkav-back{position:fixed;inset:0;z-index:9990;background:rgba(8,4,20,.72);display:none;align-items:center;justify-content:center}",
    ".hkav-back.on{display:flex}",
    ".hkav-box{width:min(340px,calc(100vw - 32px));padding:14px 14px 12px;background:linear-gradient(180deg,#2b1b4d,#170d30);border:1px solid #c9a227;outline:1px solid rgba(212,175,55,.35);outline-offset:-4px;border-radius:4px;box-shadow:none;font-family:\"Noto Serif TC\",\"Noto Sans TC\",\"PingFang HK\",\"Microsoft JhengHei\",serif;font-weight:700}",
    ".hkav-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}",
    ".hkav-title{display:flex;align-items:center;justify-content:center;height:30px;padding:0 16px;border:1px solid #c9a227;border-radius:3px;color:#f0d98c;font-weight:900;font-size:15px;letter-spacing:2px;text-indent:2px}",
    ".hkav-close{width:30px;height:30px;padding:0;background:transparent;border:1px solid #c9a227;border-radius:3px;color:#f0d98c;font-family:inherit;font-weight:900;font-size:14px;cursor:pointer;box-shadow:none}",
    ".hkav-grid{display:grid;grid-template-columns:repeat(6,1fr);gap:8px}",
    ".hkav-cell{position:relative;padding:0;border:none;border-radius:50%;overflow:visible;background:#150b26;cursor:pointer;aspect-ratio:1;box-shadow:none}",
    ".hkav-cell::before{content:\"\";position:absolute;left:50%;top:50%;width:133.8%;height:133.8%;transform:translate(-50%,-50%);background:url(assets/crops/avatar-frame218.png) center/100% 100% no-repeat;pointer-events:none;z-index:2}",
    ".hkav-cell img{border-radius:50%}",
    ".hkav-cell img{width:100%;height:100%;object-fit:cover;display:block}",
    ".hkav-cell.on{outline:2px solid #ffe9a3;outline-offset:6px}",
    ".hkav-name{margin-top:10px;text-align:center;color:#e8d9ae;font-weight:900;font-size:13px;letter-spacing:1px}",
    ".hkav-actions{display:flex;gap:10px;margin-top:10px}",
    ".hkav-btn{flex:1;height:34px;padding:0 12px;background:linear-gradient(180deg,#ffe9a3,#e8b93e 55%,#b8860b);border:1px solid #8a6d1f;border-radius:3px;color:#2a1c04;font-family:inherit;font-weight:900;font-size:14px;letter-spacing:1px;cursor:pointer;box-shadow:none;text-shadow:none}",
    ".hkav-btn.ghost{background:transparent;border:1px solid #c9a227;color:#f0d98c}",
    ".topbar .avatar{cursor:pointer}",
    ".hkav-tabs{display:flex;gap:8px;margin-bottom:10px}",
    ".hkav-tab{flex:1;height:32px;background:transparent;border:1px solid #c9a227;border-radius:3px;color:#f0d98c;font-family:inherit;font-weight:900;font-size:14px;cursor:pointer;box-shadow:none}",
    ".hkav-tab.on{background:linear-gradient(180deg,#ffe9a3,#e8b93e 55%,#b8860b);color:#2a1c04}",
    ".hkav-fgrid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}",
    ".hkav-fcell{position:relative;padding:0;border:none;background:transparent;cursor:pointer;aspect-ratio:1;box-shadow:none}",
    ".hkav-fcell .fav{position:absolute;left:50%;top:50%;width:58%;height:58%;transform:translate(-50%,-50%);border-radius:50%;object-fit:cover}",
    ".hkav-fcell .ffr{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none}",
    ".hkav-fcell .flab{position:absolute;left:0;right:0;bottom:-2px;font-size:10px;font-weight:900;color:#e8d9ae;text-shadow:0 1px 2px #000}",
    ".hkav-fcell.on{outline:2px solid #ffe9a3;outline-offset:3px;border-radius:6px}",
    ".hkav-fcell.locked{opacity:.55}"
  ].join("\n");
  var back = null;
  function build() {
    if (back) return back;
    var st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    back = document.createElement("div");
    back.className = "hkav-back"; back.id = "hkAvModal";
    back.innerHTML =
      '<div class="hkav-box" role="dialog" aria-label="頭像編輯">' +
      '<div class="hkav-head"><span class="hkav-title">頭像編輯</span>' +
      '<button type="button" class="hkav-close" id="hkAvClose" aria-label="關閉">✕</button></div>' +
      '<div class="hkav-tabs"><button type="button" class="hkav-tab on" id="hkAvTabAv">頭像</button>' +
      '<button type="button" class="hkav-tab" id="hkAvTabFr">頭像框</button></div>' +
      '<div class="hkav-grid" id="hkAvGrid"></div>' +
      '<div class="hkav-fgrid" id="hkAvFGrid" style="display:none"></div>' +
      '<div class="hkav-name" id="hkAvName"></div>' +
      '<div class="hkav-actions"><button type="button" class="hkav-btn" id="hkAvRandom">🎲 隨機骰</button>' +
      '<button type="button" class="hkav-btn ghost" id="hkAvDone">完成</button></div></div>';
    document.body.appendChild(back);
    back.addEventListener("click", function (e) { if (e.target === back) close(); });
    back.querySelector("#hkAvClose").addEventListener("click", close);
    back.querySelector("#hkAvDone").addEventListener("click", close);
    back.querySelector("#hkAvRandom").addEventListener("click", function () {
      var cur = get(), pool = LIST.filter(function (a) { return a.id !== cur; });
      pick(pool[Math.floor(Math.random() * pool.length)].id);
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
    back.querySelector("#hkAvTabAv").addEventListener("click", function () { showTab(false); });
    back.querySelector("#hkAvTabFr").addEventListener("click", function () { showTab(true); });
    return back;
  }
  function render() {
    var cur = get(), grid = back.querySelector("#hkAvGrid");
    grid.innerHTML = LIST.map(function (a) {
      return '<button type="button" class="hkav-cell' + (a.id === cur ? " on" : "") + '" data-av="' + a.id + '" aria-label="' + a.name + '"><img src="' + a.src + '" alt="' + a.name + '"></button>';
    }).join("");
    var curA = LIST.filter(function (a) { return a.id === cur; })[0];
    back.querySelector("#hkAvName").textContent = "目前頭像：" + (curA ? curA.name : "阿傑");
    grid.querySelectorAll("[data-av]").forEach(function (b) {
      b.addEventListener("click", function () { pick(b.getAttribute("data-av")); });
    });
  }
  function pick(id) {
    set(id);
    render();
    var a = LIST.filter(function (x) { return x.id === id; })[0];
  }
  var FRAMES = [
    { name: "新月頭像框", no: 6, img: "assets/crops/shop208-frame-6.png" },
    { name: "血玫瑰頭像框", no: 2, img: "assets/crops/shop208-frame-2.png" },
    { name: "星穹頭像框", no: 3, img: "assets/crops/shop208-frame-3.png" },
    { name: "翡翠頭像框", no: 5, img: "assets/crops/shop208-frame-5.png" },
    { name: "銀狼頭像框", no: 4, img: "assets/crops/shop208-frame-4.png" },
    { name: "皇冠頭像框", no: 1, img: "assets/crops/shop208-frame-1.png" }
  ];
  function frameOwned(name) {
    if (window.HK_TESTER) return true;
    try { var raw = localStorage.getItem("hk-owned-extra") || "[]";
      if (raw.length > 100000) return false; /* ninefix62-B 巨檔唔逐框parse */
      var owned = JSON.parse(raw);
      return Array.isArray(owned) && owned.indexOf(name) !== -1; } catch (e) { return false; } /* ninefix62-B 字串子串唔當擁有框 */
  }
  function renderFrames() {
    var grid = back.querySelector("#hkAvFGrid"), cur = frameNo();
    var cells = [{ name: "預設框", no: 0, img: "" }].concat(FRAMES);
    grid.innerHTML = cells.map(function (f) {
      var owned = f.no === 0 || frameOwned(f.name);
      var fr = f.no ? '<img class="ffr" src="' + ((window.HK_FRAME_DATA || {})[f.no] || f.img) + '" alt="">' : "";
      return '<button type="button" class="hkav-fcell' + (f.no === cur ? " on" : "") + (owned ? "" : " locked") +
        '" data-frame="' + f.name + '" data-no="' + f.no + '" aria-label="' + f.name + '">' +
        '<img class="fav" src="' + src() + '" alt="">' + fr +
        '<span class="flab">' + (owned ? f.name.replace("頭像框", "") : "前往商城") + "</span></button>";
    }).join("");
    back.querySelector("#hkAvName").textContent = "目前頭像框：" +
      (cur ? FRAMES.filter(function (f) { return f.no === cur; })[0].name : "預設框");
    grid.querySelectorAll("[data-frame]").forEach(function (b) {
      b.addEventListener("click", function () {
        var name = b.getAttribute("data-frame"), no = +b.getAttribute("data-no");
        if (no && !frameOwned(name)) { location.href = "shop.html"; return; }
        try {
          if (no) localStorage.setItem("hk-equipped-frame", name);
          else { localStorage.removeItem("hk-equipped-frame"); localStorage.removeItem("hk-equipped-shop-frame"); }
        } catch (e) {}
        if (no && !window.HK_FRAME_DATA) loadFrameData(renderFrames); else applyFrame();
        renderFrames();
      });
    });
  }
  function showTab(frames) {
    back.querySelector("#hkAvTabAv").classList.toggle("on", !frames);
    back.querySelector("#hkAvTabFr").classList.toggle("on", frames);
    back.querySelector("#hkAvGrid").style.display = frames ? "none" : "";
    back.querySelector("#hkAvFGrid").style.display = frames ? "" : "none";
    back.querySelector("#hkAvRandom").style.display = frames ? "none" : "";
    if (frames) { if (!window.HK_FRAME_DATA) loadFrameData(renderFrames); renderFrames(); }
    else render();
  }
  function open() { build(); showTab(false); back.classList.add("on"); }
  function close() { if (back) back.classList.remove("on"); }
  function ensureTaskPlaque() {
    /* Leung 2026-12-13: corner task plaque missing on guild etc. Standard
       topbar pages get the 220 plaque beside the name banner; game pages
       (day/night/lobby/draw/settlement) and tasks itself excluded. */
    var page = (location.pathname.split("/").pop() || "");
    if (page !== "" && page !== "index.html") return; /* Leung: 任務只出主頁,其他頁唔注入 */
    var bar = document.querySelector(".topbar:not(.single)");
    if (!bar || !bar.querySelector(".who") || bar.querySelector(".taskbtn-hp,.taskbtn")) return;
    var a = document.createElement("a");
    a.className = "taskbtn-hp"; a.href = "tasks.html"; a.setAttribute("aria-label", "任務");
    a.innerHTML = '任務<span class="bdg" style="display:none"></span>';
    bar.appendChild(a);
  }
  function paintBalances() {
    /* Group D 2026-12-13: topbar pills read real local balances.
       Fresh zero stays 0; tutorial rewards hk-coins/hk-dodge-cards show;
       tester shows 99,999/99,999/99 (same as tester.js, applied last
       so order between the two DOMContentLoaded handlers cannot undo it). */
    function num(k) { var v; try { v = parseInt(localStorage.getItem(k) || "0", 10); } catch (e) { return 0; } return isNaN(v) || v < 0 ? 0 : v; }
    /* ninefix28: 千萬級餘額膠囊縮寫（同 hk-state fmtPill 一致；<1000萬逐字不變，
       唔好壓到設定圖示）；本檔係多數頁最後畫頂欄嗰個，兩處要一致 */
    function fmt(v) { v = Math.max(0, Number(v) || 0);
      if (v < 10000000) return v.toLocaleString("en-US");
      var u = v >= 1000000000 ? v / 1000000000 : v / 1000000;
      return (Math.floor(u * 10) / 10).toFixed(1).replace(/\.0$/, "") + (v >= 1000000000 ? "B" : "M"); }
    var tester = !!window.HK_TESTER;
    /* Group B: tester balances are real too (hk-*-tester, default
       99,999/99,999/99) so task/mail grants and gacha spends show. */
    function tnum(k, d) { var v; try { v = localStorage.getItem(k); } catch (e) { return d; } if (v === null) return d; var n = parseInt(v, 10); return isNaN(n) || n < 0 ? d : n; }
    var vals = tester
      ? { crystal: fmt(tnum("hk-crystals-tester", 99999)), coin: fmt(tnum("hk-coins-tester", 99999)), dodge: fmt(tnum("hk-dodge-cards-tester", 99)) }
      : { crystal: fmt(num("hk-crystals")), coin: fmt(num("hk-coins")), dodge: fmt(num("hk-dodge-cards")) };
    document.querySelectorAll(".pill").forEach(function (pill) {
      var b = pill.querySelector("b"); if (!b) return;
      var t = pill.textContent || "";
      if (t.indexOf("迴避卡") !== -1) b.textContent = vals.dodge;
      else if (t.indexOf("水晶") !== -1) { if (!b.id) b.textContent = vals.crystal; }
      else if (t.indexOf("幣") !== -1) b.textContent = vals.coin;
    });
    /* lobby dodge-card plaques read the same balance */
    /* ninefix28: 經驗負數夾 0，唔好出 Lv.負數（同 hk-state 一致） */
    var _exp = 0; try { _exp = Math.max(0, parseInt(localStorage.getItem(window.HK_TESTER ? "hk-exp-tester" : "hk-exp") || "0", 10) || 0); } catch (e) {}
    document.querySelectorAll(".topbar .lv i").forEach(function (el) { el.textContent = "Lv." + Math.min(999, Math.floor(_exp / 500) + 1); }); /* ninefix58-B: Lv 顯示 cap 同 hk-state/topbar 一致 */
    document.querySelectorAll(".dodgeCount").forEach(function (el) { el.textContent = "\u00d7" + vals.dodge; el.style.display = ""; });
  }

  /* ---- 頭像框同步 (2026-12-13): 6款唔同完整框,裝備後左上頂欄
     (layout-guard §19 html[data-hk-frame]) + 大廳/遊戲中自己座位同步換。
     裝備框用透明抽圖 avatar-frame-eq-*.webp 直接做頭像外框
     (174% 蓋面、孔徑=頭像88%),黃圈 border/座位 ring 圖熄走,唔雙層。
     名稱兼容 profile/lobby/shop 三套叫法。 ---- */
  /* binary webp 推唔到 GitHub snapshot(只收 UTF-8):6款框內嵌 data URI,
     線上即時生效,唔使等 Leung 解壓 binary 包;原檔仍喺 assets/crops/avatar-frame-eq-*.webp。
     注入 style 喺 layout-guard.css 之後,同權重 !important 以呢度為準。 */
  var FRAME_DATA = {};
  var frameDataLoading = false;
  function loadFrameData(cb) {
    if (window.HK_FRAME_DATA) { FRAME_DATA = window.HK_FRAME_DATA; cb && cb(); return; }
    if (frameDataLoading) return; frameDataLoading = true;
    var sc = document.createElement("script");
    sc.src = "assets/avatar-frames.js";
    sc.onload = function () { FRAME_DATA = window.HK_FRAME_DATA || {}; frameStyleDone = false; applyFrame(); cb && cb(); };
    document.head.appendChild(sc);
  }
  function frameCss() { return [
    'html[data-hk-frame] .avatar{border:none !important;outline:none !important;box-shadow:none !important}',
    'html[data-hk-frame] .avatar>img,html[data-hk-frame] .topbar .avatar img{border:none !important;outline:none !important;box-shadow:none !important}',
    'html[data-hk-frame] .avatar::before{width:174% !important;height:174% !important;z-index:5 !important;background-size:contain !important;background-position:center !important;background-repeat:no-repeat !important;border-radius:0 !important;overflow:visible !important}',
    'html[data-hk-frame="1"] .avatar::before{background-image:url("'+FRAME_DATA[1]+'") !important}',
    'html[data-hk-frame="2"] .avatar::before{background-image:url("'+FRAME_DATA[2]+'") !important}',
    'html[data-hk-frame="3"] .avatar::before{background-image:url("'+FRAME_DATA[3]+'") !important}',
    'html[data-hk-frame="4"] .avatar::before{background-image:url("'+FRAME_DATA[4]+'") !important}',
    'html[data-hk-frame="5"] .avatar::before{background-image:url("'+FRAME_DATA[5]+'") !important}',
    'html[data-hk-frame="6"] .avatar::before{background-image:url("'+FRAME_DATA[6]+'") !important}',
    'html[data-hk-frame] .seat.me .ring{display:none !important}',
    'html[data-hk-frame] .seat.me .av{border-color:transparent !important;outline:none !important;box-shadow:none !important}',
    'html[data-hk-frame] .seat.me.rr-speaking .av{box-shadow:0 0 0 2px #7be495,0 0 14px 4px rgba(123,228,149,.75) !important}',
    '.hk-frameov{position:absolute;object-fit:contain;z-index:3;pointer-events:none;border-radius:0 !important;overflow:visible !important}',
    'html[data-hk-frame] .seat.me.speaking .hk-frameov,html[data-hk-frame] .seat.me.raised .hk-frameov{filter:none}', /* ninefix70-B frame no shadow */
    'html[data-hk-frame] .seat.me.sel .hk-frameov{filter:none}', /* ninefix70-B frame no shadow */
    'html[data-hk-frame] .seat.me.dead .hk-frameov{filter:grayscale(.9);opacity:.55}',
    'html[data-hk-frame] .seat.me .no,html[data-hk-frame] .seat.me .badge,html[data-hk-frame] .seat.me .mebadge,html[data-hk-frame] .seat.me .handbadge,html[data-hk-frame] .seat.me .micbadge,html[data-hk-frame] .seat.me .sic{z-index:6 !important}',
    'html[data-hk-frame] .topbar .pills{position:relative;z-index:6}',
    'html[data-hk-frame] .seat.me .ribwrap,html[data-hk-frame] .seat.me .ribimg,html[data-hk-frame] .seat.me .rib,html[data-hk-frame] .seat.me .tlabel,html[data-hk-frame] .seat.me .nm,html[data-hk-frame] .seat.me .t{position:relative;z-index:6}'
  ].join("\n"); }
  var frameStyleDone = false;
  function ensureFrameStyle() {
    if (frameStyleDone) return; frameStyleDone = true;
    var st = document.createElement("style"); st.id = "hkFrameStyle";
    st.textContent = frameCss(); document.head.appendChild(st);
  }
  var FRAME_MAP = {
    "皇冠頭像框":1,"皇冠鑽":1,"狼王金冠框":1,
    "血玫瑰頭像框":2,"血玫瑰":2,"血月狼瞳框":2,
    "星穹頭像框":3,"星辰藍":3,"星月法陣框":3,
    "銀狼頭像框":4,"銀狼牙":4,"幻影羽翼框":4,
    "翡翠頭像框":5,"翡翠藤":5,"翡翠秘境框":5,
    "新月頭像框":6,"新月金":6,"經典銀月框":6
  };
  function frameNo() {
    try {
      /* ninefix58-B: 原型框名（toString 等）唔好拎 function 當框號，data-hk-frame 毒化＋框頁 crash */
      var a = localStorage.getItem("hk-equipped-frame"), b = localStorage.getItem("hk-equipped-shop-frame");
      return (Object.prototype.hasOwnProperty.call(FRAME_MAP, a) ? FRAME_MAP[a] : 0) ||
             (Object.prototype.hasOwnProperty.call(FRAME_MAP, b) ? FRAME_MAP[b] : 0) || 0;
    } catch (e) { return 0; }
  }
  var frameBusy = false;
  function applyFrame() {
    if (frameNo() && !window.HK_FRAME_DATA) { loadFrameData(); return; }
    ensureFrameStyle();
    if (frameBusy) return; frameBusy = true;
    try {
      var n = frameNo();
      if (n) document.documentElement.setAttribute("data-hk-frame", n);
      else document.documentElement.removeAttribute("data-hk-frame");
      document.querySelectorAll(".seat.me").forEach(function (seat) {
        var av = seat.querySelector(".av"); if (!av) return;
        var ov = seat.querySelector(":scope > .hk-frameov");
        if (!n) { if (ov) ov.remove(); return; }
        var sr = seat.getBoundingClientRect(), ar = av.getBoundingClientRect();
        if (!ar.width) return;
        if (getComputedStyle(seat).position === "static") seat.style.position = "relative";
        if (!ov) { ov = document.createElement("img"); ov.className = "hk-frameov"; ov.alt = ""; seat.appendChild(ov); }
        var src = FRAME_DATA[n] || ("assets/crops/avatar-frame-eq-" + n + ".webp");
        if (ov.getAttribute("src") !== src) ov.src = src;
        var size = ar.width * 1.74; /* 框直接做外框:孔徑=頭像88%,同 layout-guard §19 左上174%一致 */
        ov.style.width = size + "px"; ov.style.height = size + "px";
        ov.style.left = (ar.left - sr.left + ar.width / 2 - size / 2) + "px";
        ov.style.top = (ar.top - sr.top + ar.height / 2 - size / 2) + "px";
      });
    } finally { frameBusy = false; }
  }
  window.HKApplyFrame = applyFrame;

  /* ninefix70-B: equipped effect must appear IN GAME (was only shop/profile preview;
     hk-equipped-effect was never read by game pages). Entrance: once on game page
     load, plays ~2.4s then removes itself. Speaking: shown only while own seat is
     speaking. Chat frame: own chat bubble framed. No resident heavy animation. */
  var FX70 = {
    "血月登場特效": { kind: "entrance", img: "assets/crops/shop142-fx-bloodmoon.png", glow: "rgba(255,60,60,.55)" },
    "星辰降臨特效": { kind: "entrance", img: "assets/crops/shop142-fx-galaxy.png", glow: "rgba(140,110,255,.55)" },
    "金色聲浪": { kind: "speak", img: "assets/crops/shop142-fx-speak-1.png", glow: "rgba(255,200,70,.55)" },
    "紫晶光環": { kind: "speak", img: "assets/crops/shop142-fx-speak-2.png", glow: "rgba(190,90,255,.55)" },
    "暗影狼嘯": { kind: "speak", img: "assets/crops/shop142-fx-speak-3.png", glow: "rgba(255,90,90,.55)" },
    "古金卷軸框": { kind: "chat", img: "assets/crops/shop142-fx-chat-1.png", glow: "rgba(255,190,80,.85)" },
    "血月霓虹框": { kind: "chat", img: "assets/crops/shop142-fx-chat-2.png", glow: "rgba(255,70,110,.85)" },
    "星空流光框": { kind: "chat", img: "assets/crops/shop142-fx-chat-3.png", glow: "rgba(90,170,255,.85)" }
  };
  function fx70Equipped() {
    try { var n = localStorage.getItem("hk-equipped-effect") || "";
      return Object.prototype.hasOwnProperty.call(FX70, n) ? { name: n, fx: FX70[n] } : null;
    } catch (e) { return null; }
  }
  function fx70Page() { var m = location.pathname.match(/([^\/]+)\.html$/); return m ? m[1] : "index"; }
  function fx70Style() {
    if (document.getElementById("hkFx70Style")) return;
    var st = document.createElement("style"); st.id = "hkFx70Style";
    st.textContent = [
      /* ninefix71: effect halo sits BEHIND the avatar (z0, avatar z1) and the
         art itself is donut-masked (transparent centre) so it can never cover
         the face/avatar; glow spreads around the perimeter only. */
      ".seat .av{position:relative;z-index:1}",
      ".hk-fx71-halo{position:absolute;transform:translate(-50%,-50%);z-index:0;pointer-events:none}",
      ".hk-fx71-halo img{width:100%;height:auto;display:block}",
      ".hk-fx71-speak img{-webkit-mask-image:radial-gradient(ellipse 21% 48% at 50% 50%,transparent 0 76%,#000 100%);mask-image:radial-gradient(ellipse 21% 48% at 50% 50%,transparent 0 76%,#000 100%)}",
      ".hk-fx71-entrance img{-webkit-mask-image:radial-gradient(ellipse 14% 52% at 50% 50%,transparent 0 76%,#000 100%);mask-image:radial-gradient(ellipse 14% 52% at 50% 50%,transparent 0 76%,#000 100%)}",
      ".hk-fx71-halo .hk-fx71-glow{position:absolute;left:50%;top:50%;width:130%;aspect-ratio:1;transform:translate(-50%,-50%);border-radius:50%;mix-blend-mode:screen}",
      ".hk-fx71-speak{animation:hkFx71Pulse 1s ease-in-out infinite alternate}",
      "@keyframes hkFx71Pulse{from{opacity:.8;transform:translate(-50%,-50%) scale(.95)}to{opacity:1;transform:translate(-50%,-50%) scale(1.06)}}",
      ".hk-fx71-entrance{animation:hkFx71In 3.4s ease both}",
      "@keyframes hkFx71In{0%{opacity:0;transform:translate(-50%,-50%) scale(.55)}22%{opacity:1;transform:translate(-50%,-50%) scale(1)}78%{opacity:1}100%{opacity:0;transform:translate(-50%,-50%) scale(1.18)}}",
      "@media (prefers-reduced-motion:reduce){.hk-fx71-entrance,.hk-fx71-speak{animation:none!important}}"
    ].join("\n");
    document.head.appendChild(st);
  }
  var fx70EntranceDone = false;
  var fx71EntranceUntil = 0;
  function fx71Halo(eq, cls) {
    var halo = document.createElement("div");
    halo.className = "hk-fx71-halo " + cls;
    halo.setAttribute("aria-hidden", "true");
    halo.setAttribute("data-hk-fx70", eq.name);
    halo.innerHTML = '<span class="hk-fx71-glow" style="background:radial-gradient(circle,' + eq.fx.glow + ' 0%,rgba(0,0,0,0) 70%)"></span><img src="' + eq.fx.img + '" alt="">';
    return halo;
  }
  function fx71Place(seat, halo, scale) {
    var av = seat.querySelector(".av"); if (!av) return false;
    var sr = seat.getBoundingClientRect(), ar = av.getBoundingClientRect();
    if (!ar.width) return false;
    if (getComputedStyle(seat).position === "static") seat.style.position = "relative";
    var size = ar.width * scale;
    halo.style.width = size + "px"; /* height auto: fx art is a wide banner */
    halo.style.left = (ar.left - sr.left + ar.width / 2) + "px";
    halo.style.top = (ar.top - sr.top + ar.height / 2) + "px";
    return true;
  }
  function applyEffect70() {
    var page = fx70Page();
    var inGame = /^(lobby-6|lobby-12|lobby-fun|day|night|draw-card)$/.test(page);
    var eq = fx70Equipped();
    /* chat frame: own bubbles only, any page with player chat */
    var oldChat = document.getElementById("hkFx70ChatStyle");
    if (eq && eq.fx.kind === "chat") {
      if (!oldChat) { oldChat = document.createElement("style"); oldChat.id = "hkFx70ChatStyle"; document.head.appendChild(oldChat); }
      /* ninefix71: frame/glow around the bubble only; no art over the text */
      oldChat.textContent = ".pc-msg.me .pc-bubble{border:2px solid " + eq.fx.glow + "!important;box-shadow:0 0 12px " + eq.fx.glow + "!important}";
    } else if (oldChat) oldChat.remove();
    if (!inGame || !eq) return;
    fx70Style();
    if (eq.fx.kind === "entrance") {
      /* ninefix71: entrance halo behind own seat avatar, expanding around it;
         re-attached if real-room re-renders seats inside the 3.4s window. */
      var now71 = Date.now();
      if (!fx70EntranceDone) {
        fx70EntranceDone = true; fx71EntranceUntil = now71 + 9000; /* ninefix71: clock starts on art load, below */
        var iv71 = setInterval(function () {
          if (Date.now() >= fx71EntranceUntil) { clearInterval(iv71); return; }
          if (!document.querySelector(".hk-fx71-entrance")) applyEffect70();
        }, 300);
      }
      if (now71 < fx71EntranceUntil && !document.querySelector(".hk-fx71-entrance")) {
        var seat71 = document.querySelector(".seat.me");
        if (seat71) {
          var halo71 = fx71Halo(eq, "hk-fx71-entrance");
          seat71.insertBefore(halo71, seat71.firstChild);
          if (!fx71Place(seat71, halo71, 4.0)) halo71.remove();
          else {
            var img71 = halo71.querySelector("img");
            var arm71 = function () {
              fx71EntranceUntil = Date.now() + 3400;
              halo71.classList.remove("hk-fx71-entrance"); void halo71.offsetWidth;
              halo71.classList.add("hk-fx71-entrance");
              setTimeout(function () { halo71.remove(); }, 3450);
            };
            if (img71 && img71.complete && img71.naturalWidth) arm71();
            else if (img71) { img71.addEventListener("load", arm71, { once: true });
              setTimeout(function () { if (halo71.isConnected && !(img71.complete && img71.naturalWidth)) halo71.remove(); }, 9000); }
          }
        }
      }
    }
    if (eq.fx.kind === "speak") {
      document.querySelectorAll(".seat.me").forEach(function (seat) {
        var speaking = seat.classList.contains("speaking") || seat.classList.contains("rr-speaking");
        var img = seat.querySelector(":scope > .hk-fx71-speak");
        if (speaking && !img && !seat.querySelector(":scope > .hk71-seatfx")) {
          img = fx71Halo(eq, "hk-fx71-speak");
          seat.insertBefore(img, seat.firstChild);
          if (!fx71Place(seat, img, 2.6)) img.remove();
        } else if (!speaking && img) img.remove();
      });
    }
  }
  window.HKApplyEffect70 = applyEffect70;

  /* ninefix70-B: top crystal pill -> topup page (existing topup page, IAP-A copy
     unchanged; no prices/packages added). Coin pill behaviour untouched. */
  function bindCrystalPill70() {
    document.querySelectorAll(".topbar .pill").forEach(function (pill) {
      if (pill.closest("a") || pill.querySelector("a")) return;
      var img = pill.querySelector("img.pic");
      var isCrystal = (img && /ic-crystal/.test(img.getAttribute("src") || "")) || /水晶|Crystals/.test(pill.textContent || "");
      if (!isCrystal) return;
      pill.style.cursor = "pointer"; pill.setAttribute("role", "link"); pill.setAttribute("aria-label", "水晶，前往儲值");
      pill.addEventListener("click", function () { location.href = "topup.html"; });
    });
  }

  /* ninefix70-B: homepage nameplate tap -> rename (same hk-profile store as
     profile/HKState.setProfile, so every page syncs). */
  function bindRename70() {
    if (fx70Page() !== "index") return;
    var who = document.querySelector(".topbar .who"); if (!who || who.dataset.hkRename70) return;
    who.dataset.hkRename70 = "1";
    who.addEventListener("click", function (e) {
      e.preventDefault(); e.stopPropagation();
      var cur = "阿傑";
      try { cur = (window.HKState && HKState.profile().name) || JSON.parse(localStorage.getItem("hk-profile") || "{}").name || cur; } catch (err) {}
      var back = document.createElement("div"); back.className = "hkav-back on"; back.id = "hkRename70";
      back.innerHTML = '<div class="hkav-box" role="dialog" aria-label="改名">' +
        '<div class="hkav-head"><span class="hkav-title">改名</span><button type="button" class="hkav-close" aria-label="關閉">✕</button></div>' +
        '<input id="hkRename70Input" maxlength="12" style="width:100%;box-sizing:border-box;height:40px;padding:0 12px;background:#150b26;border:1px solid #c9a227;border-radius:3px;color:#ffe9a8;font-size:16px;font-weight:900" aria-label="新名字">' +
        '<div id="hkRename70Err" style="min-height:20px;color:#ff9a8a;font-size:12px;font-weight:700;padding-top:4px"></div>' +
        '<div class="hkav-actions"><button type="button" class="hkav-btn ghost" id="hkRename70Cancel">取消</button>' +
        '<button type="button" class="hkav-btn" id="hkRename70Save">保存</button></div></div>';
      document.body.appendChild(back);
      var input = back.querySelector("#hkRename70Input"); input.value = cur; input.focus(); input.select();
      function close() { back.remove(); }
      back.addEventListener("click", function (ev) { if (ev.target === back) close(); });
      back.querySelector(".hkav-close").addEventListener("click", close);
      back.querySelector("#hkRename70Cancel").addEventListener("click", close);
      back.querySelector("#hkRename70Save").addEventListener("click", function () {
        var name = input.value.trim().slice(0, 12);
        if (!name) { back.querySelector("#hkRename70Err").textContent = "名字唔可以係空白。"; return; }
        var title = "";
        try { title = (window.HKState && HKState.profile().title) || JSON.parse(localStorage.getItem("hk-profile") || "{}").title || ""; } catch (err) {}
        if (window.HKState && HKState.setProfile) HKState.setProfile(name, title);
        else { try { localStorage.setItem("hk-profile", JSON.stringify({ name: name, title: title })); } catch (err) {} }
        document.querySelectorAll(".topbar .who .nm, [data-hk-name]").forEach(function (el) { el.textContent = name; });
        /* ninefix70-B: server rename sync (friends/guild/ranking read users.name) */
        try {
          var tok70 = localStorage.getItem("hk-auth-token") || localStorage.getItem("hk-guest-token") || "";
          if (tok70) fetch("/api/auth/name", { method: "PATCH",
            headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tok70 },
            body: JSON.stringify({ name: name }) }).catch(function () {});
        } catch (err) {}
        if (window.HKState && HKState.paint) HKState.paint();
        close();
      });
    }, true);
  }

  /* ninefix71: unify old pet sprites (assets/crops/pet-<slug>.png, different
     look) to the transparent card art via hkPetArt, same as pet-breakthrough
     in 70. Lazy: only when the img scrolls into view (per-slug ~20KB). */
  var pet71Seen = typeof WeakSet !== "undefined" ? new WeakSet() : null;
  var pet71IO = null;
  function pet71Swap(img) {
    var m = (img.getAttribute("src") || "").match(/assets\/crops\/pet-([a-z0-9-]+)\.png$/);
    if (!m || img.dataset.hk71Pet) return;
    img.dataset.hk71Pet = m[1];
    var go = function () { window.hkPetArt(m[1], function (u) { if (u && img.isConnected) img.src = u; }); };
    if (window.hkPetArt) go();
    else if (!document.querySelector('script[src="assets/pet-art.js"]')) {
      var s = document.createElement("script"); s.src = "assets/pet-art.js";
      s.onload = go; document.body.appendChild(s);
    } else {
      var t = setInterval(function () { if (window.hkPetArt) { clearInterval(t); go(); } }, 200);
      setTimeout(function () { clearInterval(t); }, 5000);
    }
  }
  var pet71LastScan = 0;
  function pet71Scan() {
    var now = Date.now();
    if (now - pet71LastScan < 1000) return;
    pet71LastScan = now;
    document.querySelectorAll('img[src*="assets/crops/pet-"]').forEach(function (img) {
      if (!/assets\/crops\/pet-[a-z0-9-]+\.png$/.test(img.getAttribute("src") || "")) return;
      if (pet71Seen && pet71Seen.has(img)) return;
      if (pet71Seen) pet71Seen.add(img);
      if ("IntersectionObserver" in window) {
        if (!pet71IO) pet71IO = new IntersectionObserver(function (es) {
          es.forEach(function (e) { if (e.isIntersecting) { pet71IO.unobserve(e.target); pet71Swap(e.target); } });
        }, { rootMargin: "200px" });
        pet71IO.observe(img);
      } else pet71Swap(img);
    });
  }
  var frameTimer = null;
  function queueFrame() { clearTimeout(frameTimer); frameTimer = setTimeout(function(){ applyFrame(); applyEffect70(); pet71Scan(); }, 60); } /* ninefix70-B + 71 pet unify */
  if (window.MutationObserver) {
    new MutationObserver(queueFrame).observe(document.documentElement, { childList: true, subtree: true });
  }
  window.addEventListener("resize", queueFrame);
  /* Leung 2026-12-14: 頂欄唔要電池（唔再注入 hk-battery／「不支援」），
     資源行右移避開頭像框，見 layout-guard.css §30。 */
  function bind() {
    applyFrame();
    apply();
    applyEffect70(); bindCrystalPill70(); bindRename70(); pet71Scan(); /* ninefix70-B + 71 */
    ensureTaskPlaque();
    paintBalances();
    /* Group B: site-wide local state (profile name/title, wallet,
       unread-mail badge, settings apply) via assets/hk-state.js. */
    if (!window.HKState && !document.querySelector('script[src="assets/hk-state.js"]')) {
      var s = document.createElement("script"); s.src = "assets/hk-state.js";
      document.body.appendChild(s);
    } else if (window.HKState) { window.HKState.paint(); }
    /* Group B server phase: cloud save (assets/cloud-save.js). Only acts
       when a login token exists; logged-out/static pages are unaffected. */
    if (!window.HKCloud && !document.querySelector('script[src="assets/cloud-save.js"]')) {
      var cs = document.createElement("script"); cs.src = "assets/cloud-save.js";
      document.body.appendChild(cs);
    }
    document.querySelectorAll(".topbar .avatar").forEach(function (el) {
      el.setAttribute("aria-label", "頭像編輯");
      el.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); open(); }, true);
    });
  }
  window.HKAvatar = { list: LIST, get: get, set: set, src: src, apply: apply, open: open, close: close, paintBalances: paintBalances };
  /* 全站同一錢包來源：其他分頁/雲端改咗餘額即重畫；bfcache 返嚟都重畫，
     唔好首頁同圖鑑/板子各顯示一個數。 */
  window.addEventListener("storage", function (e) {
    if (!e.key || /^hk-(crystals|coins|dodge-cards)/.test(e.key)) paintBalances();
  });
  window.addEventListener("pageshow", function () { paintBalances(); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})();
