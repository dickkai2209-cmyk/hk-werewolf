/* ninefix61-D load: 圖示保留舊PNG(binary webp推唔到) */
/* HK狼人殺共用頂欄 TopBar（2026-12-16 Leung）
   首頁調整好嘅頂欄抽成共用組件：所有分頁用同一份 DOM + assets/topbar.css，
   位置/尺寸/間距/素材100%一致。任務/觀戰/訊息只喺首頁顯示；
   內頁保留頭像框+Lv牌、阿傑名牌、水晶/幣/寶箱膠囊、設定/信箱、金色分隔線，
   ninefix29 IAP A路：水晶/幣膠囊只顯示餘額（span，唔連儲值、無+掣），幾何不變；
   橫線下方接返各頁自己嘅標題同篩選列。唔好喺個別頁再寫舊頂欄。 */
(function () {
  "use strict";
  var page = (location.pathname.split("/").pop() || "index.html");
  var isHome = page === "" || page === "index.html";
  var bar = document.querySelector("#phone .topbar");
  if (!bar) return;
  bar.classList.add("hk-topbar", isHome ? "hk-topbar-home" : "hk-topbar-inner");
  document.documentElement.setAttribute("data-hk-topbar", isHome ? "home" : "inner");
  if (isHome) return; /* 首頁 DOM 已係標準形，保留 pcOpen/spectateBtn 綁定唔重建 */

  var oldAvatar = bar.querySelector(".avatar img");
  var avatarSrc = oldAvatar ? oldAvatar.getAttribute("src") : "assets/crops/ajie-avatar-256.webp";
  function num(k, d) {
    try {
      var v = localStorage.getItem(k);
      if (v === null) return d;
      var x = parseInt(v, 10);
      return isNaN(x) || x < 0 ? d : x;
    } catch (e) { return d; }
  }
  function fmt(v) { /* ninefix58-B: 同 hk-state fmtPill 一致，千萬級縮寫唔好撐爆膠囊 */
    if (v < 10000000) return v.toLocaleString("en-US");
    var x = v >= 1000000000 ? v / 1000000000 : v / 1000000;
    return (Math.floor(x * 10) / 10).toFixed(1).replace(/\.0$/, "") + (v >= 1000000000 ? "B" : "M");
  }
  var tester = !!window.HK_TESTER;
  var vals = tester
    ? [num("hk-crystals-tester", 99999), num("hk-coins-tester", 99999), num("hk-dodge-cards-tester", 99)]
    : [num("hk-crystals", 0), num("hk-coins", 0), num("hk-dodge-cards", 0)];
  var lv = Math.min(999, Math.floor(num(tester ? "hk-exp-tester" : "hk-exp", 0) / 500) + 1); /* ninefix58-B: Lv 顯示 cap */

  bar.innerHTML =
    '<a class="avatar" href="profile.html" aria-label="玩家頭像／阿傑">' +
      '<img loading="eager" fetchpriority="high" decoding="async" src="' + avatarSrc + '" alt="阿傑">' +
      '<span class="lv"><i>Lv.' + lv + '</i></span></a>' +
    '<a class="who" href="profile.html" aria-label="阿傑，前往改名"><span class="nm">阿傑</span></a>' +
    '<div class="pills">' +
      '<span class="pill"><img loading="lazy" decoding="async" class="pic" src="assets/crops/ic-crystal.png" alt=""> 水晶 <b id="crystals">' + fmt(vals[0]) + '</b></span>' +
      '<span class="pill"><img loading="lazy" decoding="async" class="pic" src="assets/crops/tasks144-ic-coin.png" alt=""> 幣 <b>' + fmt(vals[1]) + '</b></span>' +
      '<a class="pill" href="shop-items.html" aria-label="迴避卡"><img loading="lazy" decoding="async" class="pic" src="assets/crops/ic-chest.png" alt=""><span class="pill-sr">迴避卡</span><b>' + fmt(vals[2]) + '</b></a>' +
    '</div>' +
    '<a class="ic" href="settings.html" aria-label="設定"><img loading="lazy" decoding="async" src="assets/crops/ic-gear.png" alt="設定"></a>' +
    '<a class="ic" href="mail.html" aria-label="郵件"><img loading="lazy" decoding="async" src="assets/crops/ic-mail.png" alt="郵件"></a>' +
    '<div class="topdiv"></div>';
})();
