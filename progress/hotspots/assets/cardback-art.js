/* cardback-hd2 2026-12-14 (Leung: 遊戲時所有卡背不夠高清)
   根源:源圖上限舊6張321x441/新6張417x630,抽卡中央大卡背顯示約170px闊,
   Retina要約510px,瀏覽器直接放大即濛;遊戲頁之前仲冇載入呢個高清載入器。
   修法:預先Lanczos放大+銳化做642/626px高清WebP逐張內嵌按需載入
   (原始768x1152真縮小),src先指線上緊裁圖做兜底,載入後換data URI;
   JS失敗都唔會破圖。源圖本身冇更大版,呢個係源圖上限內最清。 */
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
  function loadHd(img) {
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
  /* ninefix7 perf: HD 卡背每張 360-576KB，商城 13 張全在 DOM 時舊版一入頁
     全載 (~5.6MB)。改 IntersectionObserver 近視窗 (600px) 先載該張，
     未到嘅保留線上緊裁圖兜底，版式/美術不變；無 IO 嘅舊瀏覽器照舊即載。 */
  var io = null;
  if (window.IntersectionObserver) {
    io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        io.unobserve(en.target);
        loadHd(en.target);
      });
    }, { rootMargin: "600px 0px" });
  }
  function ensure(img) {
    if (!slugOf(img)) return;
    if (window.HKCARDBACK && HKCARDBACK[slugOf(img)]) { loadHd(img); return; }
    if (io) { io.observe(img); return; }
    loadHd(img);
  }
  function scan(root) {
    (root || document).querySelectorAll('img').forEach(ensure);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { scan(); });
  else scan();
  new MutationObserver(function (muts) {
    muts.forEach(function (m) {
      /* 抽卡中央卡背係JS改src(裝備卡背),唔係新增節點,要偵測屬性變更 */
      if (m.type === 'attributes' && m.target.tagName === 'IMG') { ensure(m.target); return; }
      m.addedNodes.forEach(function (n) {
        if (n.nodeType !== 1) return;
        if (n.tagName === 'IMG') ensure(n);
        else if (n.querySelectorAll) scan(n);
      });
    });
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
})();
