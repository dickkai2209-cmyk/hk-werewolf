/* 人物 Canvas mesh 動態（2026-12-14 Leung：真人會動會重疊；10人物 mesh 呼吸眨眼海風專屬）
   根治重疊：舊 rig = 模糊全身底層 + 頭/上身/衣擺三部件各自旋轉，郁開就露底影；
   切換人物時舊 rig 冇清、快取路徑原圖冇隱藏，仲會雙重全圖疊住。
   新做法：單張全圖 Canvas 2D 網格變形，永遠只有一層，物理上唔可能重影。
   - 呼吸：胸口帶橫向微擴 + 上身縱向微升，腳底釘死
   - 海風：髮絲/衣擺邊緣（離中軸越遠越大）正弦+陣風飄，軀幹核心穩定
   - 頭部：繞頸微傾停頓打量；眨眼：每隻眼位已逐個量度，隨機 2.4–4.8s
   - 每個角色專屬參數喺 assets/char-mesh/<slug>.js（長髮大風、短髮細風、呼吸快慢）
   mountCharMesh(container, slug, heightPx)：清走容器內所有舊 rig/mesh、隱藏原圖；
   非同步載入用 generation token，快速切換唔會舊圖蓋新圖。失敗還原原圖。 */
(function () {
  var loaded = {};
  var REDUCED = false;
  try { REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

  function gauss(y, c, w) { var d = (y - c) / w; return Math.exp(-d * d); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function build(el, slug, d, heightPx, gen) {
    if (el.__meshGen !== gen) return false;
    /* 清走舊人物層：舊 mesh + 舊人物 rig（有 pr-chead 部件嗰啲），避免疊加；
       同場寵物 rig 保留，唔誤刪 */
    el.querySelectorAll('.charmesh').forEach(function (x) {
      if (x.__stop) x.__stop();
      x.remove();
    });
    el.querySelectorAll('.petrig').forEach(function (x) {
      if (x.querySelector('.pr-chead,.pr-cupper,.pr-chem')) x.remove();
    });
    var canvas = document.createElement('canvas');
    canvas.className = 'charmesh';
    canvas.setAttribute('aria-hidden', 'true');
    var H = heightPx || el.clientHeight || 292;
    var W = Math.round(H * d.ar);
    canvas.style.cssText = 'position:absolute;left:50%;bottom:4px;transform:translateX(-50%);' +
      'height:' + H + 'px;width:' + W + 'px;pointer-events:none;animation:none!important;opacity:1!important;visibility:visible!important';
    el.appendChild(canvas);
    /* 人物原圖全部隱藏（包括 profile-change 三層 hero-solid 疊圖）；
       唔誤傷同場寵物圖（.hero-pet 由寵物 rig 自己管） */
    el.querySelectorAll('img').forEach(function (im) {
      if (im.classList.contains('hero-pet')) return;
      im.style.opacity = '0'; im.style.visibility = 'hidden'; im.style.animation = 'none';
    });

    var img = new Image();
    var ctx = canvas.getContext('2d');
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);

    var COLS = 10, ROWS = 26;
    var seed = 0; for (var i = 0; i < slug.length; i++) seed += slug.charCodeAt(i) * (i + 3);
    var phase = (seed % 628) / 100;
    var tapT = -9, blinkAt = 1.2 + Math.random() * 2.4, blinkStart = -9, doubleBlink = false;
    var raf = 0, running = false, visible = true, t0 = performance.now();

    function disp(x, y, t) {
      /* x,y: 0..1；回傳 [dx,dy] 以畫布闊/高比例計 */
      var cx = 0.5;
      var edge = Math.pow(clamp(Math.abs(x - cx) * 2, 0, 1), 1.6);
      /* 腳底釘死：y>0.93 漸減到 0 */
      var pin = y > 0.93 ? clamp((1 - y) / 0.07, 0, 1) : 1;
      /* 海風：陣風包絡 + 雙頻正弦，方向以向右飄為主、偶爾回擺 */
      var gust = 0.55 + 0.45 * Math.sin(t * 0.37 + phase) * Math.sin(t * 0.13 + phase * 2);
      var wind = gust * (Math.sin(t * 1.7 + phase + y * 5.2) * 0.7 + Math.sin(t * 2.9 + phase * 3 + y * 9.0) * 0.3);
      var tapGust = Math.max(0, 1 - (t - tapT) * 1.4);
      var hairZone = gauss(y, d.hairY, 0.16);
      var hemZone = gauss(y, d.hemY, 0.15);
      var dx = wind * (d.hair * hairZone + d.hem * hemZone) * (0.25 + 0.75 * edge) * 0.010;
      dx += tapGust * Math.sin((t - tapT) * 14) * (hairZone + hemZone) * edge * 0.006;
      /* 呼吸：胸口帶（y~0.30）橫擴 + 上身微升，週期跟角色 */
      var br = Math.sin(t * Math.PI * 2 / d.breath + phase);
      var chest = gauss(y, 0.30, 0.13);
      dx += (x - cx) * br * chest * 0.020;
      var dy = -Math.max(0, br) * gauss(y, 0.24, 0.20) * 0.0045;
      /* 頭部繞頸（y~0.17）微傾：停頓-轉-停頓，用慢正弦整形 */
      var tilt = Math.sin(t * 0.45 + phase) ;
      tilt = tilt * tilt * tilt * d.sway;
      if (y < 0.17) dx += tilt * (0.17 - y) * 0.055;
      /* 點擊點頭 */
      var tapAge = t - tapT;
      if (tapAge >= 0 && tapAge < 0.6 && y < 0.20) dy += Math.sin(tapAge / 0.6 * Math.PI) * (0.20 - y) * 0.03;
      return [dx * pin, dy * pin];
    }

    function tri(sx0, sy0, sx1, sy1, sx2, sy2, dx0, dy0, dx1, dy1, dx2, dy2) {
      /* 仿射紋理三角形：clip + transform 映射源圖 */
      var den = (sy1 - sy2) * (sx0 - sx2) + (sx2 - sx1) * (sy0 - sy2);
      if (!den) return;
      var a = ((sy1 - sy2) * (dx0 - dx2) + (sx2 - sx1) * (dy0 - dy2)) / den;
      var b = ((sy2 - sy0) * (dx0 - dx2) + (sx0 - sx2) * (dy0 - dy2)) / den;
      var c = ((sy1 - sy2) * (dx1 - dx2) + (sx2 - sx1) * (dy1 - dy2)) / den;
      var e = ((sy2 - sy0) * (dx1 - dx2) + (sx0 - sx2) * (dy1 - dy2)) / den;
      var f = dx2 - a * sx2 - c * sy2;
      var g = dy2 - b * sx2 - e * sy2;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(dx0, dy0); ctx.lineTo(dx1, dy1); ctx.lineTo(dx2, dy2); ctx.closePath();
      ctx.clip();
      ctx.transform(a, b, c, e, f, g);
      /* 只畫呢格源圖範圍（外擴 2px 防接縫），唔好每格畫全圖拖慢 */
      var rx = Math.min(sx0, sx1, sx2) - 2, ry = Math.min(sy0, sy1, sy2) - 2;
      var rw = Math.max(sx0, sx1, sx2) - rx + 2, rh = Math.max(sy0, sy1, sy2) - ry + 2;
      ctx.drawImage(img, rx, ry, rw, rh, rx, ry, rw, rh);
      ctx.restore();
    }

    function draw(t) {
      var cw = canvas.width, ch = canvas.height;
      ctx.clearRect(0, 0, cw, ch);
      var iw = img.naturalWidth, ih = img.naturalHeight;
      if (!iw) return;
      /* 預算頂點位移 */
      var pts = [];
      for (var r = 0; r <= ROWS; r++) {
        pts.push([]);
        for (var c = 0; c <= COLS; c++) {
          var x = c / COLS, y = r / ROWS;
          var dd = REDUCED ? [0, 0] : disp(x, y, t);
          pts[r].push([(x + dd[0]) * cw, (y + dd[1]) * ch]);
        }
      }
      for (var r2 = 0; r2 < ROWS; r2++) {
        for (var c2 = 0; c2 < COLS; c2++) {
          var sx0 = c2 / COLS * iw, sx1 = (c2 + 1) / COLS * iw;
          var sy0 = r2 / ROWS * ih, sy1 = (r2 + 1) / ROWS * ih;
          var p00 = pts[r2][c2], p10 = pts[r2][c2 + 1], p01 = pts[r2 + 1][c2], p11 = pts[r2 + 1][c2 + 1];
          tri(sx0, sy0, sx1, sy0, sx0, sy1, p00[0], p00[1], p10[0], p10[1], p01[0], p01[1]);
          tri(sx1, sy0, sx1, sy1, sx0, sy1, p10[0], p10[1], p11[0], p11[1], p01[0], p01[1]);
        }
      }
      /* 眨眼：眼皮（膚色橢圓）+ 睫毛線，跟隨頭部位移 */
      if (!REDUCED && d.eyes) {
        var age = t - blinkStart;
        var lid = 0;
        if (age >= 0 && age < 0.16) lid = Math.sin(age / 0.16 * Math.PI);
        else if (doubleBlink && age >= 0.22 && age < 0.38) lid = Math.sin((age - 0.22) / 0.16 * Math.PI);
        if (lid > 0.03) {
          var ey = d.eyes[2] / 100;
          [d.eyes[0] / 100, d.eyes[1] / 100].forEach(function (ex) {
            var dd2 = disp(ex, ey, t);
            var px = (ex + dd2[0]) * cw, py = (ey + dd2[1]) * ch;
            var ew = cw * 0.045, eh = ch * 0.011 * lid + 1;
            ctx.save();
            ctx.fillStyle = d.skin || '#f0c8a8';
            ctx.beginPath(); ctx.ellipse(px, py, ew, eh, 0, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = 'rgba(60,35,25,0.85)';
            ctx.lineWidth = Math.max(1, ch * 0.0016);
            ctx.beginPath(); ctx.ellipse(px, py, ew, eh, 0, Math.PI * 0.08, Math.PI * 0.92); ctx.stroke();
            ctx.restore();
          });
        }
      }
    }

    function frame(now) {
      if (!running) return;
      var t = (now - t0) / 1000;
      if (t >= blinkAt) {
        blinkStart = t;
        doubleBlink = Math.random() < 0.22;
        blinkAt = t + 2.4 + Math.random() * 2.4;
      }
      if (visible && !document.hidden) draw(t);
      raf = requestAnimationFrame(frame);
    }
    function start() {
      if (running || REDUCED) { if (REDUCED) draw(0); return; }
      running = true;
      raf = requestAnimationFrame(frame);
    }
    canvas.__stop = function () { running = false; cancelAnimationFrame(raf); };
    el.__meshTap = function () { tapT = (performance.now() - t0) / 1000; blinkStart = tapT; doubleBlink = true; };
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (en) { visible = en[0].isIntersecting; }).observe(canvas);
    }
    img.onload = function () {
      if (el.__meshGen !== gen) return;
      draw(0.001);
      start();
    };
    img.onerror = function () {
      /* 載入失敗還原原圖，唔留空白 */
      canvas.remove();
      el.querySelectorAll('img').forEach(function (im) { im.style.opacity = ''; im.style.visibility = ''; });
    };
    img.src = d.img;
    return true;
  }

  window.mountCharMesh = function (el, slug, heightPx) {
    if (!el || !slug) return false;
    var gen = (el.__meshGen || 0) + 1;
    el.__meshGen = gen;
    /* 舊動態即時清除（2026-12-14 Leung）：載入期間原圖即刻隱藏+停舊呼吸/浮動，
       舊人物 rig 部件層即刻移除；舊 mesh 留作單層佔位到新 mesh 建好，永不雙層重疊。 */
    el.querySelectorAll('.petrig').forEach(function (x) {
      if (x.querySelector('.pr-chead,.pr-cupper,.pr-chem')) x.remove();
    });
    el.querySelectorAll('img').forEach(function (im) {
      if (!im.classList.contains('hero-pet')) {
        im.style.opacity = '0'; im.style.visibility = 'hidden'; im.style.animation = 'none';
      }
    });
    if (!el.__meshTapBound) {
      el.__meshTapBound = true;
      el.addEventListener('pointerdown', function () { if (el.__meshTap) el.__meshTap(); });
    }
    var store = window.HKCHARMESH;
    if (store && store[slug]) return build(el, slug, store[slug], heightPx, gen);
    if (!loaded[slug]) {
      loaded[slug] = 1;
      var s = document.createElement('script');
      s.src = 'assets/char-mesh/' + slug + '.js';
      s.onload = function () {
        var st = window.HKCHARMESH;
        if (st && st[slug]) build(el, slug, st[slug], heightPx, gen);
      };
      s.onerror = function () {
        loaded[slug] = 0;
        if (el.__meshGen === gen) el.querySelectorAll('img').forEach(function (im) {
          if (!im.classList.contains('hero-pet')) { im.style.opacity = ''; im.style.visibility = ''; }
        });
      };
      document.head.appendChild(s);
    } else {
      /* 檔案載入中：等佢到再 mount（generation 守門，舊請求自動失效） */
      var tries = 0;
      var iv = setInterval(function () {
        tries++;
        var st = window.HKCHARMESH;
        if (st && st[slug]) { clearInterval(iv); build(el, slug, st[slug], heightPx, gen); }
        else if (tries > 60 || el.__meshGen !== gen) clearInterval(iv);
      }, 100);
    }
    return false;
  };
})();
