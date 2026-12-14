/* 人物 WebGL 32x32 連續網格動態（2026-12-14 Leung：10人物似真人待機、零裂縫零鬼影唔靜止）
   根治重疊：舊 rig = 模糊全身底層 + 頭/上身/衣擺三部件各自旋轉，郁開就露底影；
   切換人物時舊 rig 冇清、快取路徑原圖冇隱藏，仲會雙重全圖疊住。
   新做法：單張全圖 WebGL 連續網格變形（assets/mesh-gl.js，零接縫），永遠只有一層，物理上唔可能重影。
   - 呼吸：胸口帶橫向微擴 + 上身縱向微升，腳底釘死
   - 海風：髮絲/衣擺邊緣（離中軸越遠越大）正弦+陣風飄，軀幹核心穩定
   - 頭部：繞頸微傾停頓打量；無假眼皮貼片（硬編碼 eyes/skin 已由數據檔刪除）
   - 源圖映射入中央 70%（四邊 15% 安全邊距），髮/衣擺飄都唔切邊；
     格仔舞台（.char-card-stage/data-stage）canvas fit 入舞台置中、人物佔 76%，
     名稱下方獨立 24px 欄唔踩字；非舞台 canvas 按 1/0.76 放大補償，大小/腳底不變。
   - 每個角色專屬參數喺 assets/char-mesh/<slug>.js（長髮大風、短髮細風、呼吸快慢）
   mountCharMesh(container, slug, heightPx)：清走容器內所有舊 rig/mesh、隱藏原圖；
   非同步載入用 generation token，快速切換唔會舊圖蓋新圖。失敗還原原圖。 */
(function () {
  var loaded = {};
  var REDUCED = false;
  try { REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

  /* 100%保底CSS（人物專屬規格）：腳底鎖定 origin 50% 96%、scaleY 1->1.022、rotate ±0.7deg、3.0s
     （2026-12-14 Leung 動態加大：肉眼可見呼吸+重心微晃，五官均勻唔崩）。
     用獨立 scale/rotate 屬性，唔覆蓋置中 translateX(-50%)，唔上下平移。
     高 specificity 蓋過舊動態 kill-switch（#homeChar>img animation:none），載入中/WebGL失敗都一定郁。 */
  if (!document.getElementById('hk-char-fallback-css')) {
    var st = document.createElement('style'); st.id = 'hk-char-fallback-css';
    st.textContent =
      '@keyframes hk-char-fb-breathe{0%,100%{scale:1 1;rotate:-0.7deg}50%{scale:1 1.022;rotate:0.7deg}}' +
      'html body .charmesh.fallback,html body .char-loading-fallback>img:not(.hero-pet),' +
      'html body #homeChar.char-loading-fallback>img,html body #sceneBox.char-loading-fallback .hero-char{' +
      'transform-origin:50% 96%!important;animation:hk-char-fb-breathe 3s ease-in-out infinite!important}' +
      '.charspark{position:absolute;pointer-events:none;z-index:6;line-height:1;opacity:.2;' +
      'animation:hk-charspark 2.8s ease-in-out infinite}' +
      '@keyframes hk-charspark{0%,100%{opacity:.15;scale:.7}50%{opacity:.95;scale:1.15}}' +
      '.charspark.blue-dust{animation:hk-blue-dust 3.4s ease-in-out infinite}' +
      '@keyframes hk-blue-dust{0%,100%{opacity:.12;scale:.6;translate:0 5px}50%{opacity:.95;scale:1.2;translate:0 -7px}}' +
      '@media (prefers-reduced-motion:reduce){html body .charmesh.fallback,' +
      'html body .char-loading-fallback>img,.charspark{animation:none!important}}';
    document.head.appendChild(st);
  }
  /* 角色專屬外圍光效：只喺人物兩側邊緣閃，唔覆蓋五官/身體中心 */
  var SPARKS = {
    'ajie': ['\u2726', '#ffe9a8'], 'char10-01': ['\u25c6', '#ff5a6e'],
    'char10-02': ['\u2726', '#ffe9a8'], 'char10-03': ['\u2726', '#6ee7ff'],
    'char10-04': ['\u2726', '#ff8fa3'], 'char10-05': ['\u2726', '#ffd76e'],
    'char10-06': ['\u273f', '#7dffb0'], 'char10-07': ['\u2726', '#7db4ff'],
    'char10-08': ['\u273f', '#e0455a'], 'char10-09': ['\u2726', '#bfe9ff'],
    'char10-10': ['\u2726', '#ffb7d5']
  };
  function addSparks(el, slug) {
    el.querySelectorAll('.charspark').forEach(function (x) { x.remove(); });
    var cfg = SPARKS[slug]; if (!cfg || REDUCED) return;
    /* 幽藍魔導士（深藍秘法師）：魔導書藍色光塵浮動，8粒圍繞下半身/書本外圍，唔遮五官 */
    var blue = slug === 'char10-07';
    (blue ? [[6,46],[94,42],[10,62],[90,60],[16,78],[84,76],[4,84],[96,86]]
          : [[7, 22], [93, 34], [10, 58], [90, 68]]).forEach(function (pos, i) {
      var sp = document.createElement('span');
      sp.className = 'charspark' + (blue ? ' blue-dust' : ''); sp.textContent = cfg[0]; sp.setAttribute('aria-hidden', 'true');
      sp.style.cssText = 'left:' + pos[0] + '%;top:' + pos[1] + '%;color:' + cfg[1] +
        ';font-size:' + (i % 2 ? 10 : 13) + 'px;text-shadow:0 0 7px ' + cfg[1] +
        ';animation-delay:' + (i * (blue ? 0.43 : 0.7)) + 's;transform:translate(-50%,-50%)';
      el.appendChild(sp);
    });
  }

  var INSET = 0.15, SCALE = 1 - INSET * 2; /* 0.70：四邊15%安全邊距 */
  function gauss(y, c, w) { var d = (y - c) / w; return Math.exp(-d * d); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function sstep(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  var glQueue = null;
  function withMeshGL(cb) {
    if (window.HKMeshGL) { cb(); return; }
    if (!glQueue) {
      glQueue = [];
      var sc = document.createElement('script');
      sc.src = 'assets/mesh-gl.js';
      sc.onload = sc.onerror = function () { var q = glQueue; glQueue = null; q.forEach(function (f) { f(); }); };
      document.head.appendChild(sc);
    }
    glQueue.push(cb);
  }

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
    var stage = el.classList.contains('char-card-stage') || el.hasAttribute('data-stage');
    var H, W;
    if (stage) {
      /* 格仔舞台：canvas fit 入舞台置中，人物喺中央 76%，唔出界唔踩名 */
      var sw = el.clientWidth || 120, sh = el.clientHeight || 160;
      H = Math.floor(Math.min(sh, sw / d.ar) * (0.76 / SCALE)); W = Math.floor(H * d.ar); /* 本體約76%舞台 */
      canvas.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);' +
        'height:' + H + 'px;width:' + W + 'px;pointer-events:none;opacity:1!important;visibility:visible!important';
    } else {
      /* 非舞台：canvas 放大 1/0.76 補償，人物視覺高/腳底同以前一樣 */
      var visualH = heightPx || el.clientHeight || 292;
      H = Math.round(visualH / SCALE); W = Math.round(visualH * d.ar / SCALE);
      canvas.style.cssText = 'position:absolute;left:50%;bottom:' + (4 - Math.round(H * INSET)) + 'px;transform:translateX(-50%);' +
        'height:' + H + 'px;width:' + W + 'px;pointer-events:none;opacity:1!important;visibility:visible!important';
    }
    el.appendChild(canvas);
    addSparks(el, slug);
    /* 載入期間原圖行 CSS 底部錨點呼吸保底（唔靜止唔消失）；
       第一幀畫好先同步隱藏全部原圖層，永遠只有一層可見 */
    el.classList.add('char-loading-fallback');
    el.querySelectorAll('img').forEach(function (im) {
      if (im.classList.contains('hero-pet')) return;
      im.style.opacity = ''; im.style.visibility = ''; im.style.animation = '';
    });

    var img = new Image(); img.crossOrigin = 'anonymous';
    var ctx = canvas.getContext('2d');
    /* Retina HiDPI（2026-12-14 Leung）：iPhone DPR=3，舊上限2令人物得2/3解像度
       俾寵物<img>（瀏覽器全DPR渲染）更模糊。內部像素=CSS×DPR（上限3），
       CSS尺寸不變；mesh-gl viewport跟canvas.width/height、LINEAR採樣。
       源圖1440px高（assets/char-mesh/<slug>.js），唔再560px放大。 */
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);

    var COLS = 32, ROWS = 32; /* 32x32單一連續網格，0接縫 */
    var seed = 0; for (var i = 0; i < slug.length; i++) seed += slug.charCodeAt(i) * (i + 3);
    var phase = (seed % 628) / 100;
    var tapT = -9;
    var raf = 0, running = false, visible = true, t0 = performance.now();

    function disp(x, y, t) {
      /* x,y: 0..1（源圖座標）；回傳 [dx,dy] 比例。分區全部 smoothstep 平滑過渡 */
      var cx = 0.5;
      /* 腳底鎖死：y>0.85 位移=0，0.75-0.85 平滑漸減，雙靴穩踩地面 */
      var pin = 1 - sstep(0.75, 0.85, y);
      if (pin <= 0) return [0, 0];
      /* 胸腔呼吸 y0.28-0.52 中心區：3.2秒週期，垂直約±2.5px+肩膊起伏（2026-12-14 幅度×1.5，腳底鎖死不變） */
      var br = Math.sin(t * Math.PI * 2 / 3.2 + phase);
      var chest = sstep(0.20, 0.34, y) * (1 - sstep(0.46, 0.58, y));
      var dx = (x - cx) * br * chest * 0.045;
      var dy = -br * chest * 0.0115;
      /* 頭部微傾 y<0.25：6.5秒週期重心微晃，同呼吸錯頻 */
      var headW = 1 - sstep(0.10, 0.25, y);
      dx += Math.sin(t * Math.PI * 2 / 6.5 + phase * 1.7) * headW * (0.25 - y) * 0.026 * d.sway;
      /* 髮絲/衣擺海風：外緣 |x-0.5|>0.16 且 y0.20-0.85，根部固定尾端飄 */
      var edge = sstep(0.16, 0.42, Math.abs(x - cx));
      var windZone = sstep(0.16, 0.30, y) * (1 - sstep(0.78, 0.85, y));
      var gust = 0.75 + 0.4 * Math.sin(t * 0.37 + phase) * Math.sin(t * 0.13 + phase * 2);
      var amp = 0.35 + d.hair * gauss(y, d.hairY, 0.16) + d.hem * gauss(y, d.hemY, 0.15);
      dx += Math.sin(t * 2.0 + y * 6.5 + phase) * edge * windZone * gust * amp * 0.019; /* 海風髮/裙擺/披風幅度×1.7 */
      /* 點擊：一陣風 + 點頭（保底互動，唔上下跳） */
      var tapAge = t - tapT;
      if (tapAge >= 0 && tapAge < 0.6) {
        dx += Math.sin(tapAge * 22) * (1 - tapAge / 0.6) * edge * windZone * 0.006;
        if (y < 0.20) dy += Math.sin(tapAge / 0.6 * Math.PI) * (0.20 - y) * 0.03;
      }
      return [dx * pin, dy * pin];
    }

    var renderer = null;
    function draw(t) {
      if (!renderer) return;
      renderer.draw(REDUCED ? null : function (x, y) { return disp(x, y, t); });
    }

    function frame(now) {
      if (!running) return;
      var t = (now - t0) / 1000;
      if (visible && !document.hidden) draw(t);
      raf = requestAnimationFrame(frame);
    }
    function start() {
      if (running || REDUCED) { if (REDUCED) draw(0); return; }
      running = true;
      raf = requestAnimationFrame(frame);
    }
    canvas.__stop = function () { running = false; cancelAnimationFrame(raf); if (renderer) renderer.dispose(); el.querySelectorAll('.charspark').forEach(function (x) { x.remove(); }); };
    el.__meshTap = function () { tapT = (performance.now() - t0) / 1000; };
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (en) { visible = en[0].isIntersecting; }).observe(canvas);
    }
    img.onload = function () {
      if (el.__meshGen !== gen) return;
      withMeshGL(function () {
        if (el.__meshGen !== gen) return;
        try { renderer = window.HKMeshGL ? HKMeshGL.create(canvas, img, COLS, ROWS, INSET) : null; } catch (e) { renderer = null; }
        if (!renderer) { /* mesh-gl載唔到:乾淨原圖+CSS保底呼吸,唔用三角形clip唔靜止 */
          var c2 = canvas.getContext('2d'); c2.clearRect(0,0,canvas.width,canvas.height);
          c2.drawImage(img, INSET*canvas.width, INSET*canvas.height, SCALE*canvas.width, SCALE*canvas.height);
          canvas.classList.add('fallback','ready'); hideImgs(); return; }
        draw(0.001);
        canvas.classList.add('ready');
        if (!renderer.gl) canvas.classList.add('fallback'); /* WebGL失敗CSS接力 */
        hideImgs();
        if (renderer.gl) start();
      });
    };
    function hideImgs() {
      el.classList.remove('char-loading-fallback');
      el.querySelectorAll('img').forEach(function (im) {
        if (im.classList.contains('hero-pet')) return;
        im.style.opacity = '0'; im.style.visibility = 'hidden'; im.style.animation = 'none';
      });
    }
    img.onerror = function () {
      /* 載入失敗還原原圖 + CSS 保底呼吸，唔留空白唔靜止 */
      canvas.remove();
      el.classList.add('char-loading-fallback');
      el.querySelectorAll('img').forEach(function (im) {
        if (!im.classList.contains('hero-pet')) { im.style.opacity = ''; im.style.visibility = ''; im.style.animation = ''; }
      });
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
    el.classList.add('char-loading-fallback'); /* 載入未完成即刻保底郁 */
    el.querySelectorAll('img').forEach(function (im) {
      if (!im.classList.contains('hero-pet')) {
        im.style.opacity = ''; im.style.visibility = ''; im.style.animation = '';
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
          if (!im.classList.contains('hero-pet')) { im.style.opacity = ''; im.style.visibility = ''; im.style.animation = ''; }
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
