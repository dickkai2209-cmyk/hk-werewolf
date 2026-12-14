/* ============================================================================
   HK狼人殺 — 共用動態系統 (B+C 計劃 · C 部分：遊戲感動態)
   檔案：homepage-hotspots/assets/motion.js
   做嘅嘢：粒子畫布、頁面過場、按掣音效（WebAudio 合成，零檔案、零網絡）。
   音效開關：讀 settings.html 嘅 localStorage "hk-settings" → sfx（預設開）。
   所有聲音只喺用戶手勢（撳掣）之後先播，唔會自動播放。
   減動效偏好（prefers-reduced-motion）：粒子唔出、過場唔延遲；音效唔受影響。
   ============================================================================ */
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
      return s.sfx !== false; /* settings.html 預設 sfx:true，未設定都當開 */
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
  function start(){ if(window.requestIdleCallback)requestIdleCallback(next,{timeout:3000}); else setTimeout(next,1200); }
  if(document.readyState==='complete')start();
  else window.addEventListener('load',start);
})();
