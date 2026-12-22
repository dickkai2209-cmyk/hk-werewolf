/* ============================================================================
   HK狼人殺 — 共用動態系統 (B+C 計劃 · C 部分：遊戲感動態)
   檔案：homepage-hotspots/assets/motion.js
   做嘅嘢：粒子畫布、頁面過場、按掣音效（WebAudio 合成，零檔案、零網絡）。
   音效開關：讀 settings.html 嘅 localStorage "hk-settings" → sfx（預設開）。
   所有聲音只喺用戶手勢（撳掣）之後先播，唔會自動播放。
   減動效偏好（prefers-reduced-motion）：粒子唔出、過場唔延遲；音效唔受影響。
   ============================================================================ */
/* 背景音樂合成+語音轉文字:經 motion.js 全站載入 voice-extras.js,唔使逐頁加 script */
(function () {
  if (window.HKBgm || document.querySelector('script[src*="voice-extras.js"]')) return;
  var cur = document.currentScript;
  var base = cur && cur.src ? cur.src.replace(/motion\.js.*$/, "") : "assets/";
  var s = document.createElement("script");
  s.src = base + "voice-extras.js";
  (document.head || document.documentElement).appendChild(s);
})();
/* 顯示語言(繁/簡/英):經 motion.js 全站載入 i18n.js,唔使逐頁加 script
   ninefix27 拆載入:繁中預設只載 core;簡/英先載對應字典檔再載 core
   (async=false 保執行次序,入頁即譯唔閃中文);頁內切換由 core lazy load。 */
(function () {
  if (window.HKI18n || document.querySelector('script[src*="i18n.js"]')) return;
  var cur = document.currentScript;
  var base = cur && cur.src ? cur.src.replace(/motion\.js.*$/, "") : "assets/";
  var lang = "zh-HK";
  try { lang = new URLSearchParams(location.search).get("uilang") || localStorage.getItem("hk-ui-lang") || "zh-HK"; } catch (e) {}
  var head = document.head || document.documentElement;
  /* ninefix37: EN/簡體字典未到前先隱藏頁面,避免登入跳轉後瞬態繁中閃爍;
     字典到步套用後即顯示,3秒保險自動顯示(字典失敗唔會白屏)。繁中預設唔隱藏。 */
  if (lang === "en" || lang === "zh-CN") {
    try {
      /* ninefix44: html lang 即時跟語言,唔等字典到步先由core apply改 */
      document.documentElement.lang = lang;
      document.documentElement.style.visibility = "hidden";
      var _t0 = Date.now();
      var _iv = setInterval(function () {
        if ((window.HKI18n && HKI18n.dictReady()) || Date.now() - _t0 > 3000) {
          clearInterval(_iv);
          if (window.HKI18n) HKI18n.apply();
          document.documentElement.style.visibility = "";
        }
      }, 30);
    } catch (e) {}
  }
  if (lang === "en" || lang === "zh-CN") {
    var d = document.createElement("script");
    d.async = false;
    try { d.fetchPriority = "high"; } catch (e) {}
    d.src = base + (lang === "en" ? "i18n-en.js" : "i18n-sc.js");
    head.appendChild(d);
  }
  var s = document.createElement("script");
  s.async = false;
  try { s.fetchPriority = "high"; } catch (e) {}
  s.src = base + "i18n.js";
  head.appendChild(s);
})();
(function () {
  "use strict";

  var reduced = false;
  try {
    reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  } catch (e) { reduced = false; }

  /* ================= 音效：WebAudio 合成 ================= */
  var AC = null;

  function sfxOn() {
    try {
      var s = JSON.parse(localStorage.getItem("hk-settings") || "{}");
      if (!s || typeof s !== "object" || Array.isArray(s)) s = {};
      return !(s.sfx === false || s.sfx === "false" || s.sfx === 0); /* ninefix59-B 字串 false 跟 hk-state；預設開 */
    } catch (e) { return true; }
  }

  /* 懶建立 AudioContext；第一次手勢先建立，之後 resume（等延遲音效都播到） */
  function audioCtx() {
    if (!AC) {
      var Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      try { AC = new Ctor(); } catch (e) { return null; }
    }
    if (AC.state === "suspended") { try { AC.resume(); } catch (e) {} }
    return AC;
  }

  function tone(freq, dur, type, vol, delay, slideTo) {
    var c = audioCtx();
    if (!c) return;
    var t0 = c.currentTime + (delay || 0);
    var o = c.createOscillator();
    var g = c.createGain();
    o.type = type || "sine";
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(c.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  function noiseBurst(dur, vol, f0, f1, delay) {
    var c = audioCtx();
    if (!c) return;
    var t0 = c.currentTime + (delay || 0);
    var len = Math.max(1, Math.floor(c.sampleRate * dur));
    var buf = c.createBuffer(1, len, c.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    var src = c.createBufferSource();
    src.buffer = buf;
    var f = c.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 1.1;
    f.frequency.setValueAtTime(f0, t0);
    f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    var g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(g);
    g.connect(c.destination);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  var HKAudio = {
    /* 輕撳聲 */
    tap: function () {
      if (!sfxOn()) return;
      tone(1250, 0.06, "sine", 0.07, 0, 880);
    },
    /* 成功：兩音和弦 */
    success: function () {
      if (!sfxOn()) return;
      tone(523.25, 0.14, "sine", 0.10, 0);
      tone(783.99, 0.20, "sine", 0.10, 0.09);
    },
    /* 翻牌 / 扭蛋機轉動：掃頻噪聲 */
    flip: function () {
      if (!sfxOn()) return;
      noiseBurst(0.28, 0.09, 500, 2600, 0);
    },
    /* 扭蛋揭示：四音星光琶音 */
    sparkle: function () {
      if (!sfxOn()) return;
      var notes = [1046.5, 1318.5, 1568, 2093];
      for (var i = 0; i < notes.length; i++) tone(notes[i], 0.12, "sine", 0.07, i * 0.06);
    }
  };
  window.HKAudio = HKAudio;

  /* 第一次手勢預熱 AudioContext（等 1 秒後先出嘅揭示音都播到） */
  var warmed = false;
  document.addEventListener("pointerdown", function () {
    if (warmed) return;
    warmed = true;
    if (sfxOn()) audioCtx();
  }, { passive: true });

  /* ================= 按掣音效（事件委派，全站通用） ================= */
  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    /* 抽牌：牌堆入面嘅牌 → 翻牌聲 */
    var card = t.closest(".arc .card");
    if (card) { HKAudio.flip(); return; }

    var el = t.closest("button, a");
    if (!el) return;
    if (el.disabled) return;
    if (el.getAttribute("aria-disabled") === "true") return;

    /* 扭蛋單抽 / 十連：轉動聲（唔播一般撳聲，唔重疊） */
    if (el.id === "singleBtn" || el.id === "tenBtn") { HKAudio.flip(); return; }

    /* 領取 / 簽到：成功聲（等 150ms，等個掣狀態轉好先響） */
    if (el.hasAttribute("data-claim") || el.id === "checkin") {
      setTimeout(function () { HKAudio.success(); }, 150);
      return;
    }

    HKAudio.tap();
  });

  /* ================= 揭示音效：等 modal / 揭示層彈出先響 ================= */
  function watchShow(id, fn) {
    var el = document.getElementById(id);
    if (!el || !window.MutationObserver) return;
    var was = el.classList.contains("show");
    var mo = new MutationObserver(function () {
      var now = el.classList.contains("show");
      if (now && !was) fn();
      was = now;
    });
    mo.observe(el, { attributes: true, attributeFilter: ["class"] });
  }
  watchShow("resultModal", function () { HKAudio.sparkle(); }); /* gacha / gacha-star */
  watchShow("reveal", function () { HKAudio.success(); });      /* draw-card 全屏揭示 */

  /* ================= 粒子：金色餘燼 + 紫色星塵 ================= */
  function startParticles() {
    if (reduced) return;
    var cv = document.createElement("canvas");
    cv.id = "hk-particles";
    cv.setAttribute("aria-hidden", "true");
    document.body.appendChild(cv);
    var cx = cv.getContext("2d");
    if (!cx) return;

    var W = 0, H = 0, parts = [], running = false, raf = 0;
    var MAX = 12; /* perf audit C: 40→26 粒，肉眼密度相若 */

    function resize() {
      var DPR = 1; /* perf: 全屏 canvas 像素 -30% */
      W = window.innerWidth;
      H = window.innerHeight;
      cv.width = Math.round(W * DPR);
      cv.height = Math.round(H * DPR);
      cv.style.width = W + "px";
      cv.style.height = H + "px";
      cx.setTransform(DPR, 0, 0, DPR, 0, 0);
    }

    function make() {
      return {
        x: Math.random() * W,
        y: Math.random() * H,
        r: 3.2 + Math.random() * 4.2, /* 柔光暈半徑（2026-12-14：硬邊菱形/圓點改 soft radial glow） */
        vy: -(0.03 + Math.random() * 0.11),
        vx: (Math.random() - 0.5) * 0.06,
        a: 0.10 + Math.random() * 0.22,
        tw: Math.random() * Math.PI * 2,
        ts: 0.004 + Math.random() * 0.01,
        gold: Math.random() < 0.7
      };
    }

    var lastDraw = 0;
    function tick(ts) {
      if (!running) return;
      raf = requestAnimationFrame(tick);
      /* perf: 粒子慢漂，30fps 足夠，慳一半 canvas 重繪 */
      if (ts && ts - lastDraw < 33) return;
      lastDraw = ts || 0;
      cx.clearRect(0, 0, W, H);
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        p.y += p.vy;
        p.x += p.vx;
        p.tw += p.ts;
        if (p.y < -4) { p.y = H + 4; p.x = Math.random() * W; }
        if (p.x < -4) p.x = W + 4;
        else if (p.x > W + 4) p.x = -4;
        var al = p.a * (0.65 + 0.35 * Math.sin(p.tw));
        var rgb = p.gold ? "245,215,110" : "192,125,255";
        var g = cx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
        g.addColorStop(0, "rgba(255,248,220," + Math.min(1, al * 2.2).toFixed(3) + ")");
        g.addColorStop(0.35, "rgba(" + rgb + "," + al.toFixed(3) + ")");
        g.addColorStop(1, "rgba(" + rgb + ",0)");
        cx.beginPath();
        cx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        cx.fillStyle = g;
        cx.fill();
      }
    }

    function start() {
      if (running || document.hidden) return;
      running = true;
      raf = requestAnimationFrame(tick);
    }
    function stop() {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }

    resize();
    for (var i = 0; i < MAX; i++) parts.push(make());
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) stop(); else start();
    });
    start();
  }
  /* perf: 粒子等瀏覽器空閒先起，唔同首屏載入搶主線程 */
  if (window.requestIdleCallback) requestIdleCallback(startParticles, { timeout: 1500 });
  else setTimeout(startParticles, 600);

  /* ================= 頁面過場：撳內部連結 → 淡出 180ms 再跳頁 ================= */
  if (!reduced) {
    var leaving = false;
    document.addEventListener("click", function (e) {
      if (leaving) return;
      if (e.defaultPrevented) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var t = e.target;
      if (!t || !t.closest) return;
      var a = t.closest("a[href]");
      if (!a) return;
      if (a.hasAttribute("download") || a.target === "_blank") return;
      var href = a.getAttribute("href");
      if (!href) return;
      if (/^(#|javascript:|mailto:|tel:)/i.test(href)) return;
      if (href.indexOf("://") !== -1 || href.charAt(0) === "/") return;
      if (!/\.html([?#]|$)/.test(href)) return;
      /* navfast 2026-12-14 (Leung: 每頁都慢有 delay): 取消離場淡出等待,
         所有內部連結撳即跳,唔再 preventDefault + setTimeout。 */
      return;
    });
  }
})();

/* 背景動態層 loader (Leung 2026-12-12 19:21「所有背景動態」) — additive */
(function () {
  var l = document.createElement("link");
  l.rel = "stylesheet"; l.href = "assets/bg-motion.css";
  document.head.appendChild(l);
  var s = document.createElement("script");
  s.src = "assets/bg-motion.js"; s.defer = true;
  document.head.appendChild(s);
})();

/* ============================================================================
   效能（2026-12-13 function audit C）：離屏動畫暫停 + 圖片懶載/非同步解碼。
   只郁 animation-play-state 同 img loading/decoding 屬性，唔改外觀/版式。
   ============================================================================ */
(function () {
  "use strict";
  var ANIM_SEL = ".rcard > img,.item > img.cardart,.item.person .art img,.scard .art," +
    "#grid img,.slot img,.slot-pet img,.rowillu .crop img,.avpick-cell img,.mode img," +
    ".stage .art,#art,#homePetImg,.hero-pet,.hero-char,.standee .fig,.racer img";
  var io = null;
  if (window.IntersectionObserver) {
    io = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        entries[i].target.classList.toggle("hk-anim-paused", !entries[i].isIntersecting);
      }
    }, { rootMargin: "120px" });
  }
  function process(root) {
    if (!root || root.nodeType !== 1) return;
    var imgs = root.tagName === "IMG" ? [root] : root.querySelectorAll("img");
    for (var i = 0; i < imgs.length; i++) {
      var im = imgs[i];
      if (!im.getAttribute("decoding")) im.decoding = "async";
      if (!im.complete && im.loading === "auto" && !im.hasAttribute("loading")) {
        var r = im.getBoundingClientRect();
        if (r.top > window.innerHeight * 1.6) im.loading = "lazy";
      }
    }
    if (io) {
      var els = root.matches && root.matches(ANIM_SEL) ? [root] : [];
      var found = root.querySelectorAll ? root.querySelectorAll(ANIM_SEL) : [];
      for (var j = 0; j < found.length; j++) els.push(found[j]);
      for (var k = 0; k < els.length; k++) {
        if (!els[k].dataset.hkIo) { els[k].dataset.hkIo = "1"; io.observe(els[k]); }
      }
    }
  }
  function init() {
    process(document.body);
    if (window.MutationObserver) {
      var pending = [], scheduled = false;
      var mo = new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++)
          for (var j = 0; j < muts[i].addedNodes.length; j++) pending.push(muts[i].addedNodes[j]);
        if (!scheduled) {
          scheduled = true;
          requestAnimationFrame(function () {
            scheduled = false;
            var nodes = pending; pending = [];
            for (var i = 0; i < nodes.length; i++) process(nodes[i]);
          });
        }
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();

/* hk-prefetch 2026-12-13: faster page switching */
(function(){var seen={};function pf(h){if(!h||seen[h])return;seen[h]=1;var l=document.createElement('link');l.rel='prefetch';l.href=h;document.head.appendChild(l);}
document.addEventListener('pointerdown',function(e){var a=e.target.closest&&e.target.closest('a[href$=".html"],a[href*=".html?"]');if(a)pf(a.getAttribute('href'));},true);
/* fix-audit-2026-12-14-b: 唔再 idle 預載全部底欄頁搶頻寬/主線程，撳先預載 */
/* perf 2026-12-14 每頁delay:唔再將全部圖設lazy(首屏hero/nav俾lazy拖慢FCP);
   只加async解碼,below-fold lazy由上面process()按位置處理。 */
document.querySelectorAll('img:not([decoding])').forEach(function(i){i.decoding='async';});})();

/* hk-bottomnav-active 2026-12-13 修復第3項：底欄 active 隨頁高亮。
   各頁寫死嘅 .on 有漏（gacha/mail/minigames/寵物系/rules/topup 無 active）
   有錯（settings/terms 寫死首頁）；統一按現頁檔名重定，唔卡喺板子／首頁。
   子頁歸屬：角色圖鑑系→角色、個人系（檔案/任務/設定/條款）→我的、
   其餘首頁入口（大廳/公會/排名/商城/扭蛋/寵物/郵件/小遊戲/規則/儲值）→首頁。 */
(function () {
  var MAP = {
    "roles.html": "roles.html", "role-detail.html": "roles.html",
    "boards.html": "boards.html",
    "friends.html": "friends.html",
    "profile.html": "profile.html", "profile-change.html": "profile.html",
    "tasks.html": "profile.html", "settings.html": "profile.html",
    "terms.html": "profile.html"
  };
  function apply() {
    var page = (location.pathname.split("/").pop() || "index.html").toLowerCase();
    if (!page) page = "index.html";
    var target = MAP[page] || "index.html";
    document.querySelectorAll(".bottomnav .navrow a[href], .bottomnav.navrow a[href]").forEach(function (a) {
      var href = (a.getAttribute("href") || "").split(/[?#]/)[0].split("/").pop().toLowerCase();
      var on = href === target;
      a.classList.toggle("on", on);
      if (on) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply);
  else apply();
})();

/* hk-fluency 2026-12-13: SW快取+預載,撳另一頁即刻顯示 */
(function(){
 if('serviceWorker' in navigator && location.protocol.indexOf('http')===0){navigator.serviceWorker.register('sw.js').catch(function(){});}
 var done={};
 function pre(h,prerender){if(!h||done[h])return;done[h]=1;try{
   if(prerender && HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules')){var sc=document.createElement('script');sc.type='speculationrules';sc.textContent=JSON.stringify({prerender:[{urls:[h]}]});document.head.appendChild(sc);return;}
 }catch(e){} var l=document.createElement('link');l.rel='prefetch';l.href=h;l.as='document';document.head.appendChild(l);}
 function hrefOf(e){var a=e.target.closest&&e.target.closest('a[href]');if(!a)return null;var h=a.getAttribute('href');if(!h||h.indexOf('.html')===-1||/^(https?:)?\/\//.test(h))return null;return h;}
 document.addEventListener('pointerdown',function(e){var h=hrefOf(e);if(h)pre(h,true);},true);
 document.addEventListener('touchstart',function(e){var h=hrefOf(e);if(h)pre(h,true);},{capture:true,passive:true});
 /* fix-audit-2026-12-14-b: 底欄即時按壓回饋 */
 document.addEventListener('pointerdown',function(e){var a=e.target.closest&&e.target.closest('.bottomnav a[href]');if(a)a.classList.add('hk-pressed');},true);
})();

/* navfast 2026-12-14: 空閒時逐個預載底欄 5 頁入 SW 快取,切頁即刻顯示。
   已快取嘅頁 SW 直接回快取唔行網絡;逐個相隔 500ms,唔搶首屏頻寬。
   省流量模式 / 2G 唔預載。 */
(function(){
  try{
    var conn=navigator.connection;
    if(conn&&(conn.saveData||/(^|-)2g$/.test(conn.effectiveType||'')))return;
  }catch(e){}
  var PAGES=['index.html','roles.html','boards.html','friends.html','profile.html'];
  var cur=(location.pathname.split('/').pop()||'index.html').toLowerCase();
  var queue=PAGES.filter(function(p){return p!==cur;});
  function next(){
    var p=queue.shift(); if(!p)return;
    fetch(p,{credentials:'same-origin'}).catch(function(){}).then(function(){setTimeout(next,500);});
  }
  function start(){/* ninefix61-D load: 底欄預載延至idle 12秒後,唔同當前頁圖片搶頻寬(撳掣pointerdown預載不變) */setTimeout(function(){if(window.requestIdleCallback)requestIdleCallback(next,{timeout:5000});else next();},12000);}
  if(document.readyState==='complete')start();
  else window.addEventListener('load',start);
})();

/* hk-imgfast 2026-12-14: 其他頁load圖慢
   1) 首屏可見圖(頂欄/底欄/hero)唔好lazy:改eager+高優先,唔再等IntersectionObserver先載。
   2) 撳連結一刻即預載目標頁圖片入SW快取,入頁即刻有圖。
   3) 空閒逐個預載常用頁HTML,切頁唔使等網絡。省流量/2G唔預載。 */
(function(){
  function eagerVisible(){
    var vh=window.innerHeight||800;
    document.querySelectorAll('img').forEach(function(im){
      if(im.complete&&im.naturalWidth)return;
      var r=im.getBoundingClientRect();
      if(r.top<vh&&r.bottom>0){im.loading='eager';try{im.fetchPriority='high';}catch(e){}}
      else if(r.top>=vh*1.6){try{im.fetchPriority='low';}catch(e){}}
    });
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',eagerVisible);
  else eagerVisible();
  var MANIFEST={"shop.html":["assets/crops/ajie-avatar-256.webp","assets/crops/shop208-back.png","assets/crops/shop208-gacha.png","assets/crops/shop142-tab-featured-on.png","assets/crops/shop142-tab-char-on.png","assets/crops/shop142-tab-frame-off.png","assets/crops/shop142-tab-back-off.png","assets/crops/shop142-tab-scene-off.png","assets/crops/shop142-tab-effect-off.png","assets/crops/shop142-tab-items-off.png","assets/crops/shop208-frame-1.png","assets/crops/shop208-cardback-1.png","assets/crops/shop142-item-4.png","assets/crops/shop142-item-1.png","assets/crops/shop142-fx-bloodmoon.png","assets/crops/shop142-featured-bloodmoon.png","assets/crops/shop142-featured-banner.png","assets/crops/shop-div-limited-full.png","assets/crops/char10-01-512.webp","assets/crops/char10-02-512.webp","assets/crops/shop-div-popular-full.png","assets/crops/char10-03-512.webp","assets/crops/char10-04-512.webp","assets/crops/char10-05-512.webp","assets/crops/shop-div-featured-full.png","assets/crops/char10-06-512.webp","assets/crops/char10-07-512.webp","assets/crops/char10-10-512.webp","assets/crops/char10-08-512.webp","assets/crops/char10-09-512.webp","assets/crops/shop208-frame-2.png","assets/crops/shop208-frame-3.png","assets/crops/shop208-frame-4.png","assets/crops/shop208-frame-5.png","assets/crops/shop208-frame-6.png","assets/crops/shop208-cardback-2.png","assets/crops/shop208-cardback-3.png","assets/crops/shop208-cardback-4.png","assets/crops/shop208-cardback-5.png","assets/crops/shop208-cardback-6.png"],"pet-nest.html":["assets/crops/ajie-avatar-256.webp","assets/crops/pet-home-bg-1170x2080.webp","assets/crops/petnest151-room-back.png","assets/crops/petnest151-room-journal.png","assets/crops/petnest151-medal-bag-alpha.png","assets/crops/petnest151-medal-shop-alpha.png","assets/crops/petnest151-medal-codex-alpha.png","assets/crops/petnest151-btn-dispatch.png","assets/crops/petnest151-btn-deploy.png","assets/crops/petnest151-btn-gacha.png","assets/crops/petnest151-detail-bg.jpg","assets/crops/petnest151-detail-back.png","assets/crops/petnest151-detail-codex.png","assets/crops/petnest151-card-moonwolf.jpg","assets/crops/petnest151-medal-feed.png","assets/crops/petnest151-medal-travel.png","assets/crops/pet-card-bat.jpg","assets/crops/pet-card-owl.jpg","assets/crops/pet-card-blackcat.jpg","assets/crops/petnest151-detail-deploy.png","assets/crops/petnest151-detail-gacha.png","assets/crops/petnest151-visit-bg.jpg","assets/crops/petnest151-visit-back.png","assets/crops/petnest151-visit-pop.png","assets/crops/petnest151-medal-owner.png","assets/crops/petnest151-visit-bubble.png","assets/crops/petnest151-btn-pat.png","assets/crops/petnest151-btn-bless.png","assets/crops/lobby-btn-gold.png"],"pet-codex.html":["assets/crops/petcodex152-frame-l.png","assets/crops/petcodex152-frame-r.png","assets/crops/petcodex152-frame-t.png","assets/crops/petcodex152-frame-b.png","assets/crops/petcodex152-counter.png","assets/crops/petcodex152-tab-purple.png","assets/crops/petcodex152-tab-gold.png","assets/crops/pet-home-bg-1170x2080.webp"],"gacha.html":["assets/crops/ajie-avatar-256.webp","assets/crops/g136-back.png","assets/crops/g136-layer-title-base.png","assets/crops/g136-layer-title-moon.png","assets/crops/g136-rate.png","assets/crops/qaC-g136-layer-base.webp","assets/crops/qaC-g136-layer-ring.webp","assets/crops/qaC-g136-layer-ball.webp","assets/crops/qaC-g136-layer-bubble-wolf.webp","assets/crops/qaC-g136-layer-bubble-owl.webp","assets/crops/qaC-g136-layer-bubble-bat.webp","assets/crops/qaC-g136-layer-bubble-cat.webp","assets/crops/qaC-g136-layer-moon-sky.webp","assets/crops/g136-banner.png","assets/crops/g136-chip-ssr.png","assets/crops/g136-chip-sr.png","assets/crops/g136-chip-evo.png","assets/crops/g136-chip-snack.png","assets/crops/g136-chip-travel.png","assets/crops/g136-pity.png","assets/crops/g136-pull-dark.png","assets/crops/g136-pull-gold.png","assets/crops/qaC-goldscroll-wide.png"],"gacha-star.html":["assets/crops/ajie-avatar-256.webp","assets/crops/gachastar162-back.png","assets/crops/gachastar162-title.png","assets/crops/gachastar162-rate.png","assets/crops/qaC-gachastar-scene.webp","assets/crops/gachastar162-banner.png","assets/crops/gachastar162-chip-frame.png","assets/crops/gachastar162-chip-cardback.png","assets/crops/gachastar162-chip-scene.png","assets/crops/gachastar162-chip-fx.png","assets/crops/gachastar162-chip-item.png","assets/crops/gachastar162-chest.png","assets/crops/gachastar160-rates.png","assets/crops/gachastar162-pity.png","assets/crops/gachastar162-pull-dark.png","assets/crops/gachastar162-pull-gold.png","assets/crops/qaC-goldscroll-wide.png"],"minigames.html":["assets/crops/ajie-avatar-256.webp","assets/crops/mg-garland-top.png","assets/crops/mg-garland-l.png","assets/crops/mg-garland-r.png","assets/crops/mg-star.png","assets/crops/mg-lantern-l.png","assets/crops/mg-lantern-r.png","assets/crops/mg-back.png","assets/crops/qaD-mg-reward.png","assets/crops/mg-tabstar.png","assets/crops/mg-tabcap-l.png","assets/crops/mg-tabcap-r.png","assets/crops/minigames-dice.jpg","assets/crops/pet-moonwolf.png","assets/crops/pet-panda.png","assets/crops/cardback-original.webp","assets/crops/bubble-blackcat.png","assets/crops/lobby139-ic-mic.png","assets/crops/minigames-invite.png","assets/crops/lobby139-cap-pill.png","assets/crops/lobby-btn-gold.png"],"tasks.html":["assets/crops/ajie-avatar-256.webp","assets/crops/tasks144-sign-ic1.png","assets/crops/tasks144-sign-ic2.png","assets/crops/tasks144-sign-ic3.png","assets/crops/tasks144-sign-ic4.png","assets/crops/tasks144-sign-ic5.png","assets/crops/tasks144-sign-ic6.png","assets/crops/tasks144-sign-ic7.png","assets/crops/tasks144-back.png","assets/crops/tasks144-sign-frame.png","assets/crops/tasks144-cell.png","assets/crops/tasks144-cell-today.png","assets/crops/tasks144-tab-daily-off.png","assets/crops/tasks144-tab-daily-on.png","assets/crops/tasks144-tab-weekly-off.png","assets/crops/tasks144-tab-weekly-on.png","assets/crops/tasks144-tab-newbie-off.png","assets/crops/tasks144-tab-newbie-on.png","assets/crops/tasks144-tab-achieve-off.png","assets/crops/tasks144-tab-achieve-on.png","assets/crops/tasks144-row-frame.png","assets/crops/tasks144-row-frame-bar.png","assets/crops/tasks144-pbar.png","assets/crops/tasks144-btn-claim.png","assets/crops/tasks144-btn-go.png","assets/crops/tasks144-btn-doing.png","assets/crops/tasks144-btn-dark-blank.png"],"ranking.html":["assets/crops/ajie-avatar-256.webp","assets/crops/ranking196-own.png","assets/crops/ranking196-pod2.png","assets/crops/ranking196-pod1.png","assets/crops/ranking196-pod3.png","assets/crops/ranking196-back.png","assets/crops/ranking196-tab-dark.png","assets/crops/ranking196-tab-gold.png","assets/crops/ranking196-rowframe.png","assets/crops/shop-title-standard-clean.png"],"guild.html":["assets/crops/ajie-avatar-256.webp","assets/crops/guild197-head-ring.png","assets/crops/qaE-guild-crest-big.png","assets/crops/guild197-ic-megaphone.png","assets/crops/guild197-ic-people.png","assets/crops/guild-hall-bg-1170x2080.webp","assets/crops/guild197-card-frame.png","assets/crops/guild197-btn-gold.png","assets/crops/guild197-gtab-dark.png","assets/crops/guild197-gtab-gold.png","assets/crops/guild197-btn-foot.png","assets/crops/qa-guild-title-blank.png"],"hall-6.html":["assets/crops/ajie-avatar-256.webp","assets/crops/fav-seer.png","assets/crops/hall166-back.png","assets/crops/hall166-corner-tl.png","assets/crops/hall166-corner-tr.png","assets/crops/hall166-corner-bl.png","assets/crops/hall166-corner-br.png","assets/crops/hall166-divider.png","assets/crops/hall166-join.png","assets/crops/hall166-duo-gold.png","assets/crops/hall166-duo-dark.png","assets/crops/qaA-hall-join.png","assets/crops/qaA-hall-duo-gold.png","assets/crops/qaA-hall-duo-dark.png"],"hall-12.html":["assets/crops/ajie-avatar-256.webp","assets/crops/hall166-wolf.png","assets/crops/hall166-back.png","assets/crops/hall166-corner-tl.png","assets/crops/hall166-corner-tr.png","assets/crops/hall166-corner-bl.png","assets/crops/hall166-corner-br.png","assets/crops/hall166-divider.png","assets/crops/hall166-join.png","assets/crops/hall166-duo-gold.png","assets/crops/hall166-duo-dark.png","assets/crops/qaA-hall-join.png","assets/crops/qaA-hall-duo-gold.png","assets/crops/qaA-hall-duo-dark.png"],"hall-fun.html":["assets/crops/ajie-avatar-256.webp","assets/crops/fav-witch.png","assets/crops/hall166-back.png","assets/crops/hall166-corner-tl.png","assets/crops/hall166-corner-tr.png","assets/crops/hall166-corner-bl.png","assets/crops/hall166-corner-br.png","assets/crops/hall166-divider.png","assets/crops/hall166-join.png","assets/crops/hall166-duo-gold.png","assets/crops/hall166-duo-dark.png","assets/crops/qaA-hall-join.png","assets/crops/qaA-hall-duo-gold.png","assets/crops/qaA-hall-duo-dark.png"],"lobby-6.html":["assets/crops/lobby139-ic-signal.png","assets/crops/lobby139-ic-gear.png","assets/crops/qaA-lobby-ic-exit.png","assets/crops/lobby203-ic-board.png","assets/crops/lobby203-ic-lock.png","assets/crops/lobby204-divider.png","assets/crops/lobby139-ic-swap.png","assets/crops/lobby139-ic-mic.png","assets/crops/lobby139-ic-help.png","assets/crops/lobby139-ic-chat.png","assets/crops/lobby139-empty-seat.png","assets/crops/lobby139-host-hand.png","assets/crops/lobby139-host-plaque.png","assets/crops/lobby139-ready-pill.png","assets/crops/lobby139-panel.png","assets/crops/lobby139-sidebtn-purple.png","assets/crops/lobby139-sidebtn-red.png","assets/crops/lobby139-cap-pill.png","assets/crops/lobby139-dodge-card.png","assets/crops/lobby139-dodge-plaque.png","assets/crops/lobby139-playerbtn.png","assets/crops/lobby139-btn-gold.png","assets/crops/lobby139-btn-purple.png","assets/crops/lobby-btn-gold.png","assets/crops/qaA-lobby139-sidebtn-purple.png","assets/crops/qaA-lobby139-sidebtn-red.png","assets/crops/qaA-lobby139-btn-gold.png","assets/crops/qaA-lobby139-btn-purple.png","assets/crops/qaA-lobby-dodge-plaque.png","assets/crops/qaA-lobby-playerbtn.png"],"lobby-12.html":["assets/crops/lobby139-ic-signal.png","assets/crops/lobby139-ic-gear.png","assets/crops/qaA-lobby-ic-exit.png","assets/crops/lobby203-ic-board.png","assets/crops/lobby203-ic-lock.png","assets/crops/lobby204-divider.png","assets/crops/lobby139-ic-swap.png","assets/crops/lobby139-ic-mic.png","assets/crops/lobby139-ic-help.png","assets/crops/lobby139-ic-chat.png","assets/crops/lobby139-empty-seat.png","assets/crops/lobby139-host-hand.png","assets/crops/lobby139-host-plaque.png","assets/crops/lobby139-ready-pill.png","assets/crops/lobby139-panel.png","assets/crops/lobby139-sidebtn-purple.png","assets/crops/lobby139-sidebtn-red.png","assets/crops/lobby139-cap-pill.png","assets/crops/lobby139-dodge-card.png","assets/crops/lobby139-dodge-plaque.png","assets/crops/lobby139-playerbtn.png","assets/crops/lobby139-btn-gold.png","assets/crops/lobby139-btn-purple.png","assets/crops/lobby-btn-gold.png","assets/crops/qaA-lobby139-sidebtn-purple.png","assets/crops/qaA-lobby139-sidebtn-red.png","assets/crops/qaA-lobby139-btn-gold.png","assets/crops/qaA-lobby139-btn-purple.png","assets/crops/qaA-lobby-dodge-plaque.png","assets/crops/qaA-lobby-playerbtn.png"],"lobby-fun.html":["assets/crops/lobby139-ic-signal.png","assets/crops/lobby139-ic-gear.png","assets/crops/qaA-lobby-ic-exit.png","assets/crops/lobby203-ic-board.png","assets/crops/lobby203-ic-lock.png","assets/crops/lobby204-divider.png","assets/crops/lobby139-ic-swap.png","assets/crops/lobby139-ic-mic.png","assets/crops/lobby139-ic-help.png","assets/crops/lobby139-ic-chat.png","assets/crops/lobby139-empty-seat.png","assets/crops/lobby139-host-hand.png","assets/crops/lobby139-host-plaque.png","assets/crops/lobby139-ready-pill.png","assets/crops/lobby139-panel.png","assets/crops/lobby139-sidebtn-purple.png","assets/crops/lobby139-sidebtn-red.png","assets/crops/lobby139-cap-pill.png","assets/crops/lobby139-dodge-card.png","assets/crops/lobby139-dodge-plaque.png","assets/crops/lobby139-playerbtn.png","assets/crops/lobby139-btn-gold.png","assets/crops/lobby139-btn-purple.png","assets/crops/lobby-btn-gold.png","assets/crops/qaA-lobby139-sidebtn-purple.png","assets/crops/qaA-lobby139-sidebtn-red.png","assets/crops/qaA-lobby139-btn-gold.png","assets/crops/qaA-lobby139-btn-purple.png","assets/crops/qaA-lobby-dodge-plaque.png","assets/crops/qaA-lobby-playerbtn.png"],"profile-change.html":["assets/crops/profile141-harbour.jpg","assets/crops/ajie-fullbody-1024.webp","assets/crops/ajie-avatar-256.webp","assets/crops/task-scroll-icon.png","assets/crops/pet-shiba.png","assets/crops/char10-01-512.webp","assets/crops/char10-02-512.webp","assets/crops/char10-03-512.webp","assets/crops/char10-04-512.webp","assets/crops/char10-05-512.webp","assets/crops/char10-06-512.webp","assets/crops/char10-07-512.webp","assets/crops/char10-08-512.webp","assets/crops/char10-09-512.webp","assets/crops/char10-10-512.webp","assets/crops/lobby-medallion.png","assets/crops/lobby-btn-gold.png","assets/crops/profile141-equip-ribbon.png","assets/crops/profile141-btn-change.png","assets/crops/profile141-rec-panel.jpg","assets/crops/profile141-rec-row.jpg","assets/crops/profile141-rec-review.png","assets/crops/qaE-taskplaque-clean.png"],"settings.html":["assets/crops/ajie-avatar-256.webp","assets/crops/settings163-back.png","assets/crops/settings163-sec-audio.png","assets/crops/settings163-corner.png","assets/crops/settings163-toggle.png","assets/crops/settings163-sec-game.png","assets/crops/settings163-sec-account.png","assets/crops/settings163-slider-track.png","assets/crops/settings163-slider-knob.png","assets/crops/settings163-btn-support.png","assets/crops/settings163-btn-logout.png"],"mail.html":["assets/crops/ajie-avatar-256.webp","assets/crops/night-plaque-gold.jpg","assets/crops/settings163-back.png"],"rules.html":["assets/crops/ajie-avatar-256.webp","assets/crops/night-plaque-gold.jpg","assets/crops/lobby-btn-gold.png","assets/crops/roles201-tab-purple.png","assets/crops/roles201-tab-gold.png"],"topup.html":["assets/crops/ajie-avatar-256.webp","assets/crops/topup148-back.png","assets/crops/topup148-price-month.png","assets/crops/topup148-tag.png","assets/crops/topup148-crystal-80.png","assets/crops/topup148-price-8.png","assets/crops/topup148-crystal-400.png","assets/crops/topup148-price-38.png","assets/crops/topup148-crystal-880.png","assets/crops/topup148-price-78.png","assets/crops/topup148-crystal-1880.png","assets/crops/topup148-price-158.png","assets/crops/topup148-crystal-4880.png","assets/crops/topup148-price-388.png","assets/crops/topup148-crystal-10480.png","assets/crops/topup148-price-788.png","assets/crops/topup148-month-frame.png","assets/crops/topup148-pack-frame.png"],"boards.html":["assets/crops/ajie-avatar-256.webp","assets/crops/boards200-corner-tl.png","assets/crops/boards200-corner-tr.png","assets/crops/boards200-divider.png","assets/crops/boards200-diamond.png","assets/crops/boards200-rail-l.png","assets/crops/boards200-rail-r.png","assets/crops/boards200-tab-dark.png","assets/crops/boards200-tab-gold.png","assets/crops/boards200-subtab-dark.png","assets/crops/boards200-subtab-gold.png","assets/crops/boards200-row-frame.png","assets/crops/lobby-btn-gold.png"],"roles.html":["assets/crops/ajie-avatar-256.webp","assets/crops/roles201-corner-l.png","assets/crops/roles201-corner-r.png","assets/crops/roles201-bottom-diamond.png","assets/crops/roles201-tab-purple.png","assets/crops/roles201-tab-gold.png","assets/crops/roles210-badge-wolf.png","assets/crops/roles210-badge-god.png","assets/crops/roles210-badge-civ.png","assets/crops/roles210-badge-neutral.png","assets/crops/roles210-badge-third.png"],"friends.html":["assets/crops/ajie-avatar-256.webp","assets/crops/friends199-frame-tl.png","assets/crops/friends199-frame-tr.png","assets/crops/friends199-add.png","assets/crops/friends199-btn-join.png","assets/crops/friends199-btn-invite.png","assets/crops/friends199-row.png","assets/crops/friends199-tab-dark.png","assets/crops/friends199-tab-gold.png"],"profile.html":["assets/crops/ajie-avatar-256.webp","assets/crops/task-scroll-icon.png","assets/crops/night-plaque-gold.jpg","assets/crops/lobby-btn-gold.png","assets/crops/qaE-taskplaque-clean.png"],"create-room.html":["assets/crops/hall166-tabs-flip.png","assets/crops/ajie-avatar-256.webp","assets/crops/hall166-tabs.png","assets/crops/hall166-seg.png","assets/crops/cr98-mini-gold.png","assets/crops/hall166-create-plaque.png","assets/crops/hall166-back.png","assets/crops/hall166-corner-tl.png","assets/crops/hall166-corner-tr.png","assets/crops/hall166-corner-bl.png","assets/crops/hall166-corner-br.png","assets/crops/cr98-shield.png","assets/crops/cr98-join.png"],"join-room.html":["assets/crops/ajie-avatar-256.webp","assets/crops/nav-people.png","assets/crops/night-plaque-gold.jpg","assets/crops/qaA-join-small.png","assets/crops/qaA-join-mid.png","assets/crops/qaA-join-big.png","assets/crops/hall166-back.png"],"draw-card.html":["assets/crops/cardback-original.webp","assets/crops/lobby139-ic-signal.png","assets/crops/lobby139-ic-gear.png","assets/crops/audit2G-ic-exit.png","assets/crops/ajie-avatar-256.webp","assets/crops/qaB-btn-gold-wide.png"],"settlement.html":["assets/crops/settle171-wolf-plaque.png","assets/crops/settle171-wolficon.png","assets/crops/settle171-gold-plaque.png","assets/crops/settle171-ic-gift.png","assets/crops/settle171-ic-mic.png","assets/crops/cardback-original.webp","assets/crops/settle216-topbar.jpg","assets/crops/settle171-ribbon-red.png","assets/crops/settle171-ribbon-blue.png","assets/crops/settle171-ribbon-gold.png","assets/crops/settle171-btn-share.png","assets/crops/settle171-btn-talk.png","assets/crops/settle171-btn-continue.png","assets/crops/groupG-settle-gold-plaque.png"],"pet-detail.html":["assets/crops/ajie-avatar-256.webp","assets/crops/lobby-btn-gold.png","assets/crops/lobby139-cap-pill.png"],"pet-dispatch.html":["assets/crops/ajie-avatar-256.webp","assets/crops/petnest-back.png","assets/crops/night-plaque-gold.jpg","assets/crops/lobby139-cap-pill.png","assets/crops/lobby-btn-gold.png"],"index.html":["assets/crops/ajie-fullbody-1024.webp","assets/crops/ajie-avatar-256.webp","assets/crops/task-scroll-icon.png","assets/crops/plaque-shop.png","assets/crops/plaque-rules.png","assets/crops/modecard-rookie.png","assets/crops/modecard-fun.png","assets/crops/modecard-adv.png","assets/crops/shortcut-create.png","assets/crops/shortcut-join.png","assets/crops/shortcut-pet.png","assets/crops/shortcut-guild.png","assets/crops/shortcut-rank.png","assets/crops/minigames-dice.jpg","assets/crops/playercard153-panel.png","assets/crops/playercard153-title.png","assets/crops/playercard153-close.png","assets/crops/playercard153-avatar.png","assets/crops/playercard153-ribbon.png","assets/crops/playercard153-copy.png","assets/crops/playercard153-stat1.png","assets/crops/playercard153-stat2.png","assets/crops/playercard153-stat3.png","assets/crops/playercard153-roles.png","assets/crops/playercard153-role-seer.png","assets/crops/playercard153-role-wolfking.png","assets/crops/playercard153-role-witch.png","assets/crops/playercard153-petrow.png","assets/crops/playercard153-petbtn.png","assets/crops/playercard153-btn-change.png","assets/crops/playercard153-btn-edit.png","assets/crops/qaA-taskplaque220.png"]};
  var preloaded={};
  function preloadPage(href){
    var page=(href||'').split(/[?#]/)[0].split('/').pop();
    var urls=MANIFEST[page]; if(!urls||preloaded[page])return; preloaded[page]=1;
    urls.forEach(function(u){var i=new Image();i.decoding='async';i.src=u;});
  }
  document.addEventListener('pointerdown',function(e){
    var a=e.target.closest&&e.target.closest('a[href]'); if(a)preloadPage(a.getAttribute('href'));
  },true);
  document.addEventListener('touchstart',function(e){
    var a=e.target.closest&&e.target.closest('a[href]'); if(a)preloadPage(a.getAttribute('href'));
  },{capture:true,passive:true});
  try{
    var conn=navigator.connection;
    if(conn&&(conn.saveData||/(^|-)2g$/.test(conn.effectiveType||'')))return;
  }catch(e){}
  var cur=(location.pathname.split('/').pop()||'index.html').toLowerCase();
  var queue=['shop.html','pet-nest.html','gacha.html','minigames.html','tasks.html','ranking.html','guild.html','hall-12.html','profile-change.html','settings.html','mail.html'].filter(function(p){return p!==cur;});
  function next(){var p=queue.shift();if(!p)return;fetch(p,{credentials:'same-origin'}).catch(function(){}).then(function(){setTimeout(next,900);});}
  function start(){/* ninefix61-D load: 11頁HTML預載延至idle 20秒後+慢網唔預載 */try{var c=navigator.connection;if(c&&((c.downlink&&c.downlink<2)||/2g|3g/.test(c.effectiveType||'')))return;}catch(e){}setTimeout(function(){if(window.requestIdleCallback)requestIdleCallback(next,{timeout:5000});else next();},20000);}
  if(document.readyState==='complete')start();else window.addEventListener('load',start);
})();

/* brokenimg 2026-12-14 全站破圖兜底:載入失敗自動重試一次(網絡瞬斷),
   再失敗隱藏破圖icon(唔出?框);有自訂onerror鏈嘅圖(寵物/角色卡)唔干預。 */
(function(){
  document.addEventListener('error',function(e){
    var im=e.target;
    if(!im||im.tagName!=='IMG'||im.onerror)return;
    var src=im.getAttribute('src')||'';
    if(!src||src.indexOf('data:')===0)return;
    if(!im.dataset.hkBrokenImg){
      im.dataset.hkBrokenImg='1';
      setTimeout(function(){im.src=src+(src.indexOf('?')<0?'?':'&')+'hkimg=1';},600);
    }else{
      im.style.visibility='hidden';
    }
  },true);
})();

/* ninefix7 perf: 隱藏時加 hk-hidden 暫停 CSS 動畫（motion.css），可見即移除。 */
(function(){function sync(){document.documentElement.classList.toggle('hk-hidden',!!document.hidden);}document.addEventListener('visibilitychange',sync);sync();})();

/* ninefix23: toast 讀屏播報 — 全站 #toast 補 role=status/aria-live（已有嘅唔覆寫） */
(function(){
  function fix(){var t=document.getElementById('toast');if(!t)return;
    if(!t.getAttribute('role'))t.setAttribute('role','status');
    if(!t.getAttribute('aria-live'))t.setAttribute('aria-live','polite');}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',fix);else fix();
})();

/* ninefix24: IME 組字期間 Enter 唔觸發送出/搜尋/入房（capture 攔截，普通 Enter 照舊） */
(function(){
  document.addEventListener('keydown',function(e){
    if(e.key==='Enter'&&(e.isComposing||e.keyCode===229)){
      var el=e.target;
      if(el&&(el.tagName==='INPUT'||el.tagName==='TEXTAREA'))e.stopPropagation();
    }
  },true);
})();

/* ninefix24: 房號框貼上自動清空格/連字號+轉大寫（貼「 A2B3C4 」唔再俾 maxlength 截尾） */
(function(){
  var IDS=['jr','quickRoom','joinRoom','spectateCode','invCode'];
  function wire(){
    IDS.forEach(function(id){
      var el=document.getElementById(id);
      if(!el||el.dataset.hkRoomNorm)return;
      el.dataset.hkRoomNorm='1';
      el.addEventListener('paste',function(e){
        var txt=(e.clipboardData||window.clipboardData||{}).getData?((e.clipboardData||window.clipboardData).getData('text')||''):'';
        if(!txt)return;
        e.preventDefault();
        var clean=txt.replace(/[\s\-]/g,'').toUpperCase();
        var a=el.selectionStart==null?el.value.length:el.selectionStart;
        var b=el.selectionEnd==null?a:el.selectionEnd;
        el.value=(el.value.slice(0,a)+clean+el.value.slice(b)).slice(0,el.maxLength>0?el.maxLength:undefined);
        el.dispatchEvent(new Event('input',{bubbles:true}));
      });
      el.addEventListener('input',function(){
        var v=el.value,nv=v.replace(/[\s\-]/g,'').toUpperCase();
        if(nv!==v){el.value=nv;}
      });
    });
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',wire);else wire();
})();


/* ninefix25: 離線提示 — 斷網即出頂部橫額（唔阻撳掣），恢復短暫顯示已恢復先收起。
   之前全站無離線提示，用戶斷網只見功能靜默失敗；server-client 嘅 online 重連照舊。 */
(function(){
  var bar=null,timer=null;
  function ensure(){
    if(bar)return bar;
    bar=document.createElement('div');
    bar.id='hkOfflineBanner';
    bar.setAttribute('role','status');
    bar.setAttribute('aria-live','polite');
    bar.style.cssText='position:fixed;left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top,0px) + 8px);z-index:99999;max-width:92vw;padding:8px 16px;border-radius:999px;background:rgba(20,12,28,.92);color:#ffe9a8;border:1px solid rgba(255,217,104,.55);font-size:14px;line-height:1.4;text-align:center;pointer-events:none;display:none;box-shadow:0 4px 18px rgba(0,0,0,.45)';
    (document.body||document.documentElement).appendChild(bar);
    return bar;
  }
  function show(msg,sticky){
    var b=ensure();b.textContent=msg;b.style.display='block';
    if(timer){clearTimeout(timer);timer=null;}
    if(!sticky)timer=setTimeout(function(){b.style.display='none';},2600);
  }
  window.addEventListener('offline',function(){show('網絡中斷，連返自動恢復',true);});
  window.addEventListener('online',function(){show('網絡已恢復',false);});
  if(navigator.onLine===false){
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){show('網絡中斷，連返自動恢復',true);});
    else show('網絡中斷，連返自動恢復',true);
  }
})();

/* ninefix45+46: keyboard access for non-native clicky elements.
   45: [role=button] divs (roles .rcard) had no tabindex/key handler.
   46: also no-role clicky elements found by full scan (boards article.card,
   lobby .seat / p.tappable / .room, draw-card #cine, shop .item.scene .art,
   lobby sheet .item[data-kind], petstage-class cursor:pointer outermost, ...).
   Detection: explicit selectors from scan + outermost computed cursor:pointer.
   Excluded: native a/button/input/select/textarea/label, aria-hidden,
   aria-disabled="true" (e.g. join-room span.goldbtn 遊戲中), descendants of
   an already-interactive ancestor, canvas/svg, pointer-events:none.
   Keyboard-only change: role=button + tabindex=0 + Enter/Space click();
   no visual/layout/text change for touch/mouse. Focus outline: layout-guard.css
   [role="button"]:focus-visible (tutorial has its own equivalent). */
(function(){
  var NATIVE=/^(A|BUTTON|INPUT|SELECT|TEXTAREA|LABEL|SUMMARY)$/;
  var EXPLICIT='.item.scene .art,.item[data-kind],#stage .seat';
  function insideInteractive(el){
    var a=el.parentElement;
    while(a&&a!==document.body){
      if(NATIVE.test(a.tagName))return true;
      if(a.getAttribute&&(a.getAttribute('role')==='button'||a.hasAttribute('tabindex')))return true;
      a=a.parentElement;
    }
    return false;
  }
  function upgradeEl(el){
    if(!el||el.nodeType!==1||NATIVE.test(el.tagName))return;
    if(el.hasAttribute('tabindex'))return;
    if(el.getAttribute('aria-hidden')==='true')return;
    if(el.getAttribute('aria-disabled')==='true')return;
    if(!el.getAttribute('role'))el.setAttribute('role','button');
    el.setAttribute('tabindex','0');
    el.setAttribute('data-hk-kb','1');
    if(!el.getAttribute('aria-label')&&!(el.textContent||'').trim()){
      var img=el.querySelector&&el.querySelector('img[alt]');
      var name=(el.title||(img&&img.getAttribute('alt'))||'').trim();
      if(name)el.setAttribute('aria-label',name);
    }
  }
  function scan(root){
    if(!root||!root.querySelectorAll)return;
    root.querySelectorAll('[role="button"]').forEach(function(el){
      if(!NATIVE.test(el.tagName))upgradeEl(el);
    });
    root.querySelectorAll(EXPLICIT).forEach(function(el){
      if(!insideInteractive(el))upgradeEl(el);
    });
    var els=root.querySelectorAll('div,span,article,section,li,p,img,figure,header,footer,nav,aside,h1,h2,h3,h4,td');
    els.forEach(function(el){
      if(el.hasAttribute('tabindex')||el.getAttribute('role'))return;
      if(el.getAttribute('aria-hidden')==='true'||el.getAttribute('aria-disabled')==='true')return;
      if(insideInteractive(el))return;
      var s;
      try{s=getComputedStyle(el);}catch(e){return;}
      if(s.cursor!=='pointer'||s.pointerEvents==='none')return;
      var r=el.getBoundingClientRect();
      if(s.display!=='none'&&s.visibility!=='hidden'&&(r.width<12||r.height<12))return;
      upgradeEl(el);
    });
  }
  function init(){
    scan(document);
    if(window.MutationObserver){
      var mo=new MutationObserver(function(muts){
        muts.forEach(function(m){m.addedNodes.forEach(function(n){
          if(n.nodeType===1)scan(n.parentNode&&n.parentNode!==document.body?n:document);
        });});
      });
      mo.observe(document.documentElement,{childList:true,subtree:true});
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
  document.addEventListener('keydown',function(e){
    if(e.key!=='Enter'&&e.key!==' ')return;
    var el=e.target;
    if(!el||!el.getAttribute||el.getAttribute('role')!=='button')return;
    if(NATIVE.test(el.tagName))return;
    e.preventDefault();el.click();
  });
})();
