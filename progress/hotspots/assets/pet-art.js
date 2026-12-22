/* 單隻寵物透明立繪按需載入（perf 2026-12-14：拆走 pet-transparent.js 18隻360KB同步載入，
   每頁只載出戰/當前嗰隻約20KB，唔阻首屏。舊全包檔保留俾其他頁/快取相容。）
   hkPetArt(slug, function(uri|null){...}) */
(function () {
  var loading = Object.create(null); /* ninefix59-B: 原型 slug 唔好撞 loading/HKPET 原型 */
  window.hkPetArt = function (slug, cb) {
    if (typeof cb !== "function") return;
    if (!slug || typeof slug !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) { cb(null); return; }
    if (window.HKPET && Object.prototype.hasOwnProperty.call(HKPET, slug) && typeof HKPET[slug] === "string") { cb(HKPET[slug]); return; }
    if (loading[slug]) { loading[slug].push(cb); return; }
    loading[slug] = [cb];
    var s = document.createElement('script');
    s.src = 'assets/pet-transparent/' + slug + '.js';
    s.onload = function () {
      var cbs = loading[slug]; delete loading[slug];
      var uri = (window.HKPET && Object.prototype.hasOwnProperty.call(HKPET, slug) && typeof HKPET[slug] === "string") ? HKPET[slug] : null;
      cbs.forEach(function (f) { try { f(uri); } catch (e) {} });
    };
    s.onerror = function () {
      /* 拆檔缺失兜底（2026-12-14 熊貓破圖：拆檔未上線+PNG fallback亦未上線）：
         改載舊全包 pet-transparent.js，唔好直接回 null 令原圖破圖 */
      var cbs = loading[slug]; delete loading[slug];
      var f = document.createElement('script');
      f.src = 'assets/pet-transparent.js';
      f.onload = function () {
        var uri = (window.HKPET && Object.prototype.hasOwnProperty.call(HKPET, slug) && typeof HKPET[slug] === "string") ? HKPET[slug] : null;
        cbs.forEach(function (cb2) { try { cb2(uri); } catch (e) {} });
      };
      f.onerror = function () {
        cbs.forEach(function (cb2) { try { cb2(null); } catch (e) {} });
      };
      document.head.appendChild(f);
    };
    document.head.appendChild(s);
  };
})();
