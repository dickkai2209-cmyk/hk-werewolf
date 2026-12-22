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

  /* 10人物主體呼吸（2026-12-14 Leung）：GPU整圖獨立 scale/rotate 屬性，
     唔覆蓋各頁 translate 置中；錨點雙腳靴底 50% 96%，3.2秒
     scaleY 1->1.024 / scaleX 1->0.992 / rotate -0.6->+0.6deg。
     WebGL mesh 只做髮絲/衣擺外緣海風，兩層幅度分工、五官均勻唔崩。
     首頁 canvas 有 translateX(-50%) 置中，呢度用 transform 版同規格覆寫舊3.0s動畫，唔雙重疊加。 */
  if (!document.getElementById('hk-char-fallback-css')) {
    var st = document.createElement('style'); st.id = 'hk-char-fallback-css';
    st.textContent =
      '@keyframes hk-char-breathe-main{0%,100%{scale:1 1;rotate:-0.6deg}50%{scale:0.992 1.024;rotate:0.6deg}}' +
      '@keyframes hk-char-home-breathe{0%,100%{transform:translateX(-50%) scale(1,1) rotate(-0.6deg)}50%{transform:translateX(-50%) scale(0.992,1.024) rotate(0.6deg)}}' +
      'html body .charmesh.ready,html body .char-loading-fallback>img:not(.hero-pet),' +
      'html body #sceneBox.char-loading-fallback .hero-char{' +
      'transform-origin:50% 96%!important;animation:hk-char-breathe-main 3.2s ease-in-out infinite!important;will-change:scale,rotate}' +
      'html body #homeStage #homeChar .charmesh.ready,html body #homeStage #homeChar.char-loading-fallback>img{transform-origin:50% 96%!important;animation:hk-char-home-breathe 3.2s ease-in-out infinite!important}' +
      /* 專屬粒子全部純CSS形狀，零Unicode字元（避免手機缺字變方格） */
      '.charfx-layer{position:absolute;z-index:6;pointer-events:none;overflow:visible;contain:layout style}' +
      '.charfx{position:absolute;pointer-events:none;transform:translate(-50%,-50%);will-change:transform,opacity}' +
      '.charfx-orb,.charfx-dust{border-radius:50%;background:radial-gradient(circle,#fff 0%,var(--c) 34%,transparent 72%);filter:drop-shadow(0 0 6px var(--c));animation:hk-charfx-float var(--d,3s) ease-in-out infinite}' +
      '.charfx-star{background:var(--c);clip-path:polygon(50% 0,62% 38%,100% 50%,62% 62%,50% 100%,38% 62%,0 50%,38% 38%);filter:drop-shadow(0 0 6px var(--c));animation:hk-charfx-rise var(--d,3.2s) ease-in-out infinite}' +
      '.charfx-gem{background:radial-gradient(circle at 35% 30%,#fff 0%,#ff8a96 24%,#d90429 62%,#650010 100%);clip-path:polygon(50% 0,100% 38%,50% 100%,0 38%);filter:drop-shadow(0 0 8px #ff2445);animation:hk-charfx-gem 3.5s ease-in-out infinite}' +
      '.charfx-glint{height:3px;border-radius:99px;background:linear-gradient(90deg,transparent,#fff 42%,var(--c) 58%,transparent);filter:drop-shadow(0 0 5px #fff);opacity:0;animation:hk-charfx-glint 4s ease-in-out infinite}' +
      '.charfx-petal,.charfx-feather{background:linear-gradient(135deg,#fff8,var(--c) 48%,transparent 105%);border-radius:90% 4px 90% 4px;filter:drop-shadow(0 0 5px var(--c));animation:hk-charfx-fall var(--d,4.4s) ease-in-out infinite}' +
      '.charfx-feather{border-radius:100% 2px 100% 2px;animation-name:hk-charfx-feather}' +
      '.charfx-bookglow{border-radius:50%;background:radial-gradient(circle,rgba(190,225,255,.72) 0%,rgba(70,145,255,.34) 38%,transparent 72%);filter:blur(2px);animation:hk-charfx-pulse 2.8s ease-in-out infinite}' +
      '.charfx-rune{border:1.5px solid var(--c);transform:translate(-50%,-50%) rotate(45deg);filter:drop-shadow(0 0 6px var(--c));animation:hk-charfx-rune 3s ease-in-out infinite}' +
      '.charfx-crescent{border-radius:50%;box-shadow:5px 2px 0 var(--c);filter:drop-shadow(0 0 7px var(--c));animation:hk-charfx-pulse 3.6s ease-in-out infinite}' +
      '.charfx-butterfly{animation:hk-charfx-butterfly var(--d,5s) ease-in-out infinite}' +
      '.charfx-butterfly::before,.charfx-butterfly::after{content:"";position:absolute;top:0;width:55%;height:100%;background:radial-gradient(ellipse at center,#ffffff 0%,#baffd2 28%,var(--c) 62%,rgba(40,220,130,.25) 82%,transparent 100%);border-radius:80% 20% 80% 20%;filter:drop-shadow(0 0 6px var(--c));animation:hk-charfx-wing .55s ease-in-out infinite alternate}' +
      '.charfx-butterfly::before{left:0;transform-origin:100% 50%}.charfx-butterfly::after{right:0;transform-origin:0 50%;animation-delay:-.28s}' +
      '@keyframes hk-charfx-float{0%,100%{opacity:.18;transform:translate(-50%,-42%) scale(.72)}50%{opacity:.95;transform:translate(-50%,-68%) scale(1.14)}}' +
      '@keyframes hk-charfx-rise{0%,100%{opacity:.15;transform:translate(-50%,-30%) scale(.65) rotate(0deg)}50%{opacity:1;transform:translate(-50%,-86%) scale(1.12) rotate(24deg)}}' +
      '@keyframes hk-charfx-gem{0%,72%,100%{opacity:.45;transform:translate(-50%,-50%) scale(.82)}82%{opacity:1;transform:translate(-50%,-50%) scale(1.28)}90%{opacity:.72;transform:translate(-50%,-50%) scale(1)}}' +
      '@keyframes hk-charfx-glint{0%,68%,100%{opacity:0;transform:translate(-92%,-50%) rotate(-24deg) scaleX(.45)}78%{opacity:.96}88%{opacity:0;transform:translate(-8%,-50%) rotate(-24deg) scaleX(1)}}' +
      '@keyframes hk-charfx-fall{0%,100%{opacity:.16;transform:translate(-68%,-78%) rotate(-24deg)}50%{opacity:.92;transform:translate(-30%,-18%) rotate(34deg)}}' +
      '@keyframes hk-charfx-feather{0%,100%{opacity:.18;transform:translate(-50%,-72%) rotate(-38deg)}50%{opacity:.95;transform:translate(-50%,-24%) rotate(18deg)}}' +
      '@keyframes hk-charfx-pulse{0%,100%{opacity:.34;transform:translate(-50%,-50%) scale(.86)}50%{opacity:.92;transform:translate(-50%,-50%) scale(1.12)}}' +
      '@keyframes hk-charfx-rune{0%,100%{opacity:.22;transform:translate(-50%,-50%) rotate(45deg) scale(.78)}50%{opacity:.96;transform:translate(-50%,-50%) rotate(135deg) scale(1.08)}}' +
      '@keyframes hk-charfx-butterfly{0%,100%{opacity:.72;transform:translate(-82%,-34%) rotate(-8deg)}50%{opacity:1;transform:translate(-18%,-78%) rotate(10deg)}}' +
      '@keyframes hk-charfx-wing{from{scale:.55 1}to{scale:1 1}}' +
      '@media (prefers-reduced-motion:reduce){html body .charmesh.ready,' +
      'html body #homeStage #homeChar .charmesh.ready,html body #homeStage #homeChar.char-loading-fallback>img,' +
      'html body .char-loading-fallback>img,.charfx{animation:none!important}.charfx-layer{display:none!important}}';
    document.head.appendChild(st);
  }
  /* 10位專屬光效（現行名對應：血月伯爵=暗夜爵士紅寶石、幽藍魔導士=深藍秘法師、
     黑玫瑰大小姐=黑薔薇少女、機械狼獵手=機械偵探；唔改角色名/名冊）。
     座標係人物 canvas 百分比（源圖入中央70%，身體約 x20-80/y15-85），
     粒子主要喺外緣/裙邊/手邊，唔遮五官；眼鏡反光先掃面部上方。 */
  var CHAR_FX = {
    'ajie': [['dust',22,34,9,'#ffe9a8'],['star',78,30,12,'#ffe9a8'],['dust',18,62,8,'#ffd76e'],['dust',82,66,9,'#ffe9a8'],['star',72,82,10,'#fff3c4']],
    'char10-01': [['gem',80,49,14,'#ff2445'],['orb',18,58,10,'#ff5a6e'],['dust',82,36,9,'#ff5a6e'],['dust',78,70,8,'#ffb0ba'],['star',86,54,11,'#ff8294']],
    'char10-02': [['star',28,48,14,'#ffe9a8'],['star',72,46,12,'#fff3c4'],['dust',20,64,9,'#ffe9a8'],['dust',80,62,9,'#bfe9ff'],['star',24,28,11,'#fff'],['dust',76,26,8,'#ffe9a8'],['dust',34,78,8,'#fff3c4'],['dust',66,80,8,'#ffe9a8']],
    'char10-03': [['glint',50,18,42,'#6ee7ff'],['dust',18,42,9,'#6ee7ff'],['dust',82,48,9,'#ff6ee7'],['star',20,72,11,'#6ee7ff'],['dust',80,76,8,'#ffe66e']],
    'char10-04': [['feather',20,36,18,'#ff8fa3'],['feather',80,42,16,'#ffb0ba'],['feather',24,66,15,'#ff5a6e'],['feather',76,72,17,'#ffd0d6'],['dust',16,54,8,'#ff8fa3'],['dust',84,60,8,'#fff']],
    'char10-05': [['feather',19,34,18,'#ffd76e'],['feather',81,40,16,'#fff3c4'],['feather',23,66,15,'#ffe9a8'],['feather',77,72,17,'#ffd76e'],['dust',15,52,8,'#fff'],['dust',85,58,8,'#ffd76e']],
    'char10-06': [['butterfly',18,60,28,'#59ffa0'],['butterfly',82,66,24,'#9dffc4'],['dust',18,48,8,'#7dffb0'],['dust',82,52,8,'#d8ffe4'],['star',70,30,10,'#7dffb0']],
    'char10-07': [['bookglow',27,48,54,'#6db7ff'],['rune',17,39,10,'#9fd2ff'],['rune',38,57,8,'#6db7ff'],['dust',18,46,9,'#7db4ff'],['dust',24,68,8,'#bfe9ff'],['dust',84,40,8,'#7db4ff'],['star',18,28,11,'#bfe9ff'],['dust',66,80,8,'#9fd2ff']],
    'char10-08': [['petal',22,30,12,'#e0455a'],['petal',78,38,11,'#ff8294'],['petal',18,58,11,'#c9183a'],['petal',82,64,12,'#ffb0ba'],['petal',30,80,10,'#e0455a'],['petal',68,84,11,'#ff5a6e'],['dust',84,26,8,'#ffb0ba']],
    'char10-09': [['glint',51,21,38,'#bfe9ff'],['dust',18,44,9,'#bfe9ff'],['dust',82,50,9,'#6ee7ff'],['star',20,72,11,'#d8f4ff'],['dust',80,76,8,'#9fd2ff']],
    'char10-10': [['crescent',78,24,17,'#ffd6e8'],['dust',20,34,9,'#ffb7d5'],['dust',82,48,8,'#fff3c4'],['star',18,62,11,'#ffd6e8'],['dust',76,72,9,'#ffb7d5'],['dust',28,82,8,'#fff'],['star',66,84,10,'#ffe9a8']]
  };
  function addCharFx(el, slug, canvas, stage) {
    el.querySelectorAll('.charfx-layer,.charspark').forEach(function (x) { x.remove(); });
    var cfg = Object.prototype.hasOwnProperty.call(CHAR_FX,slug)?CHAR_FX[slug]:null; /* ninefix60-B: 原型slug唔拎function當cfg */ if (!Array.isArray(cfg) || REDUCED) return;
    var layer = document.createElement('span');
    layer.className = 'charfx-layer'; layer.dataset.slug = slug; layer.setAttribute('aria-hidden', 'true');
    function sync() {
      layer.style.left = canvas.offsetLeft + 'px';
      layer.style.top = canvas.offsetTop + 'px';
      layer.style.width = canvas.offsetWidth + 'px';
      layer.style.height = canvas.offsetHeight + 'px';
      layer.style.transform = stage ? 'translate(-50%,-50%)' : 'translateX(-50%)';
    }
    sync(); requestAnimationFrame(sync);
    cfg.forEach(function (it, i) {
      var sp = document.createElement('span');
      sp.className = 'charfx charfx-' + it[0];
      var size = it[3];
      sp.style.cssText = 'left:' + it[1] + '%;top:' + it[2] + '%;width:' + size + 'px;height:' +
        (it[0] === 'glint' ? 3 : it[0] === 'butterfly' ? Math.round(size * .62) : size) + 'px;' +
        '--c:' + it[4] + ';--d:' + (3 + (i % 4) * .45) + 's;animation-delay:' + (-i * .57) + 's';
      layer.appendChild(sp);
    });
    el.appendChild(layer);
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
    addCharFx(el, slug, canvas, stage);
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
    canvas.__stop = function () { running = false; cancelAnimationFrame(raf); if (renderer) renderer.dispose(); el.querySelectorAll('.charfx-layer,.charspark').forEach(function (x) { x.remove(); }); };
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
    /* ninefix60-B: slug白名單(ajie/char10-NN),原型/路徑毒值唔build唔載 */
    if (!el || typeof slug !== 'string' || !/^(ajie|char10-\d\d)$/.test(slug)) return false;
    heightPx = (typeof heightPx === 'number' && isFinite(heightPx) && heightPx > 0) ? Math.min(800, heightPx) : heightPx;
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
    if (store && Object.prototype.hasOwnProperty.call(store,slug) && store[slug] && typeof store[slug] === 'object' && isFinite(store[slug].ar) && store[slug].ar > 0) return build(el, slug, store[slug], heightPx, gen); /* ninefix60-B */
    if (!loaded[slug]) {
      loaded[slug] = 1;
      var s = document.createElement('script');
      s.src = 'assets/char-mesh/' + slug + '.js';
      s.onload = function () {
        var st = window.HKCHARMESH;
        if (st && Object.prototype.hasOwnProperty.call(st,slug) && st[slug] && typeof st[slug] === 'object' && isFinite(st[slug].ar) && st[slug].ar > 0) build(el, slug, st[slug], heightPx, gen); /* ninefix60-B */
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
        if (st && Object.prototype.hasOwnProperty.call(st,slug) && st[slug] && typeof st[slug] === 'object' && isFinite(st[slug].ar) && st[slug].ar > 0) { clearInterval(iv); build(el, slug, st[slug], heightPx, gen); } /* ninefix60-B */
        else if (tries > 60 || el.__meshGen !== gen) clearInterval(iv);
      }, 100);
    }
    return false;
  };
})();
