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
    if (window.toast) toast("已更換頭像：" + a.name + "。");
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
    try { return JSON.parse(localStorage.getItem("hk-owned-extra") || "[]").indexOf(name) !== -1; } catch (e) { return false; }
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
        if (window.toast) toast("已更換頭像框：" + name + "。");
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
    a.innerHTML = '任務<span class="bdg">3</span>';
    bar.appendChild(a);
  }
  function paintBalances() {
    /* Group D 2026-12-13: topbar pills read real local balances.
       Fresh zero stays 0; tutorial rewards hk-coins/hk-dodge-cards show;
       tester shows 99,999/99,999/99 (same as tester.js, applied last
       so order between the two DOMContentLoaded handlers cannot undo it). */
    function num(k) { var v = parseInt(localStorage.getItem(k) || "0", 10); return isNaN(v) || v < 0 ? 0 : v; }
    function fmt(v) { return v.toLocaleString("en-US"); }
    var tester = !!window.HK_TESTER;
    /* Group B: tester balances are real too (hk-*-tester, default
       99,999/99,999/99) so task/mail grants and gacha spends show. */
    function tnum(k, d) { var v = localStorage.getItem(k); if (v === null) return d; var n = parseInt(v, 10); return isNaN(n) || n < 0 ? d : n; }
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
    var _exp = parseInt(localStorage.getItem(window.HK_TESTER ? "hk-exp-tester" : "hk-exp") || "0", 10) || 0;
    document.querySelectorAll(".topbar .lv i").forEach(function (el) { el.textContent = "Lv." + (Math.floor(_exp / 500) + 1); });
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
    'html[data-hk-frame] .seat.me.speaking .hk-frameov,html[data-hk-frame] .seat.me.raised .hk-frameov{filter:drop-shadow(0 0 6px rgba(245,215,110,.9))}',
    'html[data-hk-frame] .seat.me.sel .hk-frameov{filter:drop-shadow(0 0 6px rgba(255,90,90,.9))}',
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
      return FRAME_MAP[localStorage.getItem("hk-equipped-frame")] ||
             FRAME_MAP[localStorage.getItem("hk-equipped-shop-frame")] || 0;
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
  var frameTimer = null;
  function queueFrame() { clearTimeout(frameTimer); frameTimer = setTimeout(applyFrame, 60); }
  if (window.MutationObserver) {
    new MutationObserver(queueFrame).observe(document.documentElement, { childList: true, subtree: true });
  }
  window.addEventListener("resize", queueFrame);
  /* Leung 2026-12-13: 系統欄顯示手機電量;唔支援講明(唔扮有數)
     Battery API 只有部分 Android Chrome 有,iOS Safari 冇 -> 顯示「不支援」。 */
  function ensureBattery() {
    var bar = document.querySelector(".topbar");
    if (!bar || bar.querySelector(".hk-battery")) return;
    var el = document.createElement("span");
    el.className = "hk-battery";
    el.innerHTML = '<span class="hk-batt-ic" aria-hidden="true"><i></i></span><b>…</b>';
    var sig = bar.querySelector(".sig");
    if (sig && sig.parentNode === bar) bar.insertBefore(el, sig);
    else bar.appendChild(el);
    function unsupported() {
      el.classList.add("unsup");
      el.querySelector("b").textContent = "不支援";
      el.title = "此瀏覽器唔支援顯示手機電量";
      el.setAttribute("aria-label", "手機電量：此瀏覽器唔支援顯示");
    }
    if (!navigator.getBattery) { unsupported(); return; }
    navigator.getBattery().then(function (b) {
      function paint() {
        var pct = Math.round(b.level * 100);
        el.querySelector("b").textContent = pct + "%" + (b.charging ? "⚡" : "");
        el.querySelector(".hk-batt-ic i").style.width = pct + "%";
        el.classList.toggle("low", pct <= 20 && !b.charging);
        el.title = "手機電量 " + pct + "%" + (b.charging ? "（充電中）" : "");
        el.setAttribute("aria-label", el.title);
      }
      paint();
      b.addEventListener("levelchange", paint);
      b.addEventListener("chargingchange", paint);
    }).catch(unsupported);
  }
  function bind() {
    ensureBattery();
    applyFrame();
    apply();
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
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})();
