/* WebGL textured mesh 渲染器（2026-12-14 Leung：全人物寵物網格裂縫碎塊統一修）
   舊 Canvas2D clip 三角形逐格仿射：面上/衫身見方格斜線接縫、邊緣碎塊。
   改 WebGL 單一連續網格：相鄰三角形共用頂點，紋理連續插值，
   零接縫、零碎塊；頂點位移嚴格 clamp 喺畫布內，唔飛出邊界。
   全站共用一個離屏 GL context（18寵+11人同場都唔爆 context 上限），
   每幀渲染後即時貼回目標 2D canvas。
   WebGL 唔可用時 fallback 乾淨原圖（無變形、無貼片），絕不回退三角形 clip。 */
(function () {
  if (window.HKMeshGL) return;
  var shared = null, sharedFailed = false;

  function initShared() {
    if (shared || sharedFailed) return shared;
    try {
      var cv = document.createElement('canvas');
      var gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, depth: false, stencil: false })
        || cv.getContext('experimental-webgl', { alpha: true, premultipliedAlpha: true });
      if (!gl) { sharedFailed = true; return null; }
      function sh(type, src) {
        var s = gl.createShader(type);
        gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      }
      var prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER,
        'attribute vec2 aPos;attribute vec2 aUv;varying vec2 vUv;' +
        'void main(){vUv=aUv;gl_Position=vec4(aPos,0.0,1.0);}'));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER,
        'precision mediump float;varying vec2 vUv;uniform sampler2D uTex;' +
        'void main(){gl_FragColor=texture2D(uTex,vUv);}'));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link');
      gl.useProgram(prog);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); /* premultiplied */
      shared = {
        cv: cv, gl: gl, prog: prog,
        aPos: gl.getAttribLocation(prog, 'aPos'),
        aUv: gl.getAttribLocation(prog, 'aUv'),
        bufPos: gl.createBuffer(), bufUv: gl.createBuffer()
      };
    } catch (e) { sharedFailed = true; shared = null; }
    return shared;
  }

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* create(canvas, sourceImgOrCanvas, cols, rows, inset)
     回傳 {draw(dispFn), dispose(), gl:boolean}；dispFn(x,y,vi)->[dx,dy]（0..1 比例） */
  function create(canvas, src, cols, rows, inset) {
    var scale = 1 - inset * 2;
    var tctx = canvas.getContext('2d');
    var S = initShared();
    var tex = null;
    if (S) {
      var gl = S.gl;
      tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); }
      catch (e) { tex = null; }
    }
    var nv = cols * rows * 6;
    var pos = new Float32Array(nv * 2), uv = new Float32Array(nv * 2);
    var grid = new Float32Array((cols + 1) * (rows + 1) * 2);
    var disposed = false;

    function drawStatic() {
      var cw = canvas.width, ch = canvas.height;
      tctx.clearRect(0, 0, cw, ch);
      tctx.drawImage(src, inset * cw, inset * ch, scale * cw, scale * ch);
    }

    function draw(dispFn) {
      if (disposed) return;
      if (!S || !tex) {
        /* 保底：WebGL 失敗改 Canvas2D 分區微動（橫切條帶+平滑位移），唔全靜止、唔用假貼片 */
        if (!dispFn) { drawStatic(); return; }
        var cw2 = canvas.width, ch2 = canvas.height;
        if (!cw2 || !ch2) return;
        var sw = (src.naturalWidth || src.width), sh = (src.naturalHeight || src.height);
        tctx.clearRect(0, 0, cw2, ch2);
        var strips = 56;
        for (var i = 0; i < strips; i++) {
          var y0 = i / strips, y1 = (i + 1) / strips, ym = (y0 + y1) / 2;
          var dl = dispFn(0, ym, 0), dc = dispFn(0.5, ym, 0), dr = dispFn(1, ym, 0);
          var dxl = dl ? dl[0] : 0, dxr = dr ? dr[0] : 0, dyc = dc ? dc[1] : 0;
          var destX = (inset + dxl * scale) * cw2;
          var destW = Math.max(1, (scale + (dxr - dxl) * scale) * cw2);
          var destY = (inset + (y0 + dyc) * scale) * ch2;
          var destH = scale * ch2 / strips + 1.5;
          tctx.drawImage(src, 0, y0 * sh, sw, sh / strips + 1, destX, destY, destW, destH);
        }
        return;
      }
      var gl = S.gl, cw = canvas.width, ch = canvas.height;
      if (!cw || !ch) return;
      /* 頂點位移：clamp 喺畫布安全範圍內，永不超出原圖/畫布邊界 */
      var vi = 0;
      for (var r = 0; r <= rows; r++) {
        for (var c = 0; c <= cols; c++, vi++) {
          var x = c / cols, y = r / rows;
          var dd = dispFn ? dispFn(x, y, vi) : null;
          var px = clamp(inset + (x + (dd ? dd[0] : 0)) * scale, 0.004, 0.996);
          var py = clamp(inset + (y + (dd ? dd[1] : 0)) * scale, 0.004, 0.996);
          grid[vi * 2] = px * 2 - 1;
          grid[vi * 2 + 1] = 1 - py * 2;
        }
      }
      var k = 0;
      function vert(c, r) {
        var gi = r * (cols + 1) + c;
        pos[k] = grid[gi * 2]; pos[k + 1] = grid[gi * 2 + 1];
        uv[k] = c / cols; uv[k + 1] = r / rows;
        k += 2;
      }
      for (var r2 = 0; r2 < rows; r2++) {
        for (var c2 = 0; c2 < cols; c2++) {
          vert(c2, r2); vert(c2 + 1, r2); vert(c2, r2 + 1);
          vert(c2 + 1, r2); vert(c2 + 1, r2 + 1); vert(c2, r2 + 1);
        }
      }
      if (S.cv.width !== cw) S.cv.width = cw;
      if (S.cv.height !== ch) S.cv.height = ch;
      gl.viewport(0, 0, cw, ch);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(S.prog);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.bindBuffer(gl.ARRAY_BUFFER, S.bufPos);
      gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(S.aPos);
      gl.vertexAttribPointer(S.aPos, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, S.bufUv);
      gl.bufferData(gl.ARRAY_BUFFER, uv, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(S.aUv);
      gl.vertexAttribPointer(S.aUv, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, nv);
      /* 同步貼回（唔使 preserveDrawingBuffer） */
      tctx.clearRect(0, 0, cw, ch);
      tctx.drawImage(S.cv, 0, 0);
    }

    return {
      gl: !!(S && tex),
      draw: draw,
      dispose: function () {
        disposed = true;
        if (S && tex) { try { S.gl.deleteTexture(tex); } catch (e) {} tex = null; }
      }
    };
  }

  /* 確保 mesh-gl 載入（引擎檔案可能先於本檔執行） */
  var loading = null;
  function ensure(cb) {
    if (window.HKMeshGL) { cb(); return; }
    if (!loading) {
      loading = [];
      var s = document.createElement('script');
      s.src = 'assets/mesh-gl.js';
      s.onload = function () { var q = loading; loading = null; q.forEach(function (f) { f(); }); };
      s.onerror = function () { var q = loading; loading = null; q.forEach(function (f) { f(); }); };
      document.head.appendChild(s);
    }
    loading.push(cb);
  }

  window.HKMeshGL = { create: create, ensure: ensure };
})();
