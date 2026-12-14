/* 單隻寵物透明立繪按需載入（perf 2026-12-14：拆走 pet-transparent.js 18隻360KB同步載入，
   每頁只載出戰/當前嗰隻約20KB，唔阻首屏。舊全包檔保留俾其他頁/快取相容。）
   hkPetArt(slug, function(uri|null){...}) */
(function () {
  var loading = {};
  window.hkPetArt = function (slug, cb) {
    if (!slug) { cb(null); return; }
    if (window.HKPET && HKPET[slug]) { cb(HKPET[slug]); return; }
    if (loading[slug]) { loading[slug].push(cb); return; }
    loading[slug] = [cb];
    var s = document.createElement('script');
    s.src = 'assets/pet-transparent/' + slug + '.js';
    s.onload = function () {
      var cbs = loading[slug]; delete loading[slug];
      var uri = (window.HKPET && HKPET[slug]) || null;
      cbs.forEach(function (f) { try { f(uri); } catch (e) {} });
    };
    s.onerror = function () {
      var cbs = loading[slug]; delete loading[slug];
      cbs.forEach(function (f) { try { f(null); } catch (e) {} });
    };
    document.head.appendChild(s);
  };
})();
