/* cardback-hd 2026-12-14 (Leung: 卡背好濛)
   根源:舊6張用 shop208 260x165 帶光暈底裁圖,卡身只佔約90px,放大即濛。
   修法:換緊裁原圖(cardback-old-* 321x441 / 新6張 417x630 / 原始 512x768)
   轉輕量WebP逐張內嵌按需載入,src先指線上已有嘅緊裁圖做兜底,
   載入後換data URI(快+清);JS失敗都唔會破圖。 */
(function () {
  var MAP = {
    'cardback-original.webp': 'original',
    'cardback-old-starry-harbour.png': 'starry-harbour',
    'cardback-old-bloodmoon-wolfking.png': 'bloodmoon-wolfking',
    'cardback-old-violet-gold-array.png': 'violet-gold-array',
    'cardback-old-phantom-wings.png': 'phantom-wings',
    'cardback-old-jade-secret.png': 'jade-secret',
    'cardback-old-classic-darkpattern.png': 'classic-darkpattern',
    'cardback-01-moonstars.png': 'moonstars',
    'cardback-02-bloodwolf.png': 'bloodwolf',
    'cardback-03-goldrose.png': 'goldrose',
    'cardback-04-amethyst.png': 'amethyst',
    'cardback-05-clockwork.png': 'clockwork',
    'cardback-06-zodiac.png': 'zodiac'
  };
  var loading = {};
  function slugOf(img) {
    var src = img.getAttribute('src') || '';
    if (src.indexOf('data:') === 0) return null;
    for (var k in MAP) if (src.indexOf(k) !== -1) return MAP[k];
    return null;
  }
  function swap(img, slug) {
    var uri = window.HKCARDBACK && HKCARDBACK[slug];
    if (uri && img.getAttribute('src') !== uri) img.src = uri;
  }
  function ensure(img) {
    var slug = slugOf(img);
    if (!slug) return;
    img.classList.add('hk-cb-hd');
    if (window.HKCARDBACK && HKCARDBACK[slug]) { swap(img, slug); return; }
    if (loading[slug]) { loading[slug].push(img); return; }
    loading[slug] = [img];
    var s = document.createElement('script');
    s.src = 'assets/cardback-art/' + slug + '.js';
    s.onload = function () {
      var imgs = loading[slug]; delete loading[slug];
      imgs.forEach(function (im) { swap(im, slug); });
      document.querySelectorAll('img').forEach(function (im) {
        if (slugOf(im) === slug) swap(im, slug);
      });
    };
    s.onerror = function () { delete loading[slug]; /* 保留線上緊裁圖兜底 */ };
    document.head.appendChild(s);
  }
  function scan(root) {
    (root || document).querySelectorAll('img').forEach(ensure);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { scan(); });
  else scan();
  new MutationObserver(function (muts) {
    muts.forEach(function (m) {
      m.addedNodes.forEach(function (n) {
        if (n.nodeType !== 1) return;
        if (n.tagName === 'IMG') ensure(n);
        else if (n.querySelectorAll) scan(n);
      });
    });
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
