/* ninefix61-D load: 角花保留舊PNG(binary webp推唔到) */
/* HK狼人殺共用內頁外框 SubPageLayout（2026-12-16 Leung）
   角色圖鑑／板子配置／好友列表／我的戰績紀錄共用同一外框組件：
   注入同一組金色捲草角（板子配置頁素材 boards200-corner-*）＋左右直通金線，
   金線底端對齊底部導航欄頂，唔中途斷裂。標題高度由 subpage-layout.css 統一。 */
(function () {
  "use strict";
  var phone = document.getElementById("phone");
  if (!phone || !phone.classList.contains("hk-subpage")) return;
  if (phone.querySelector(".hk-subframe")) return;
  var frame = document.createElement("div");
  frame.className = "hk-subframe";
  frame.setAttribute("aria-hidden", "true");
  frame.innerHTML =
    '<img class="hk-corner l" src="assets/crops/boards200-corner-tl.png" alt="">' +
    '<img class="hk-corner r" src="assets/crops/boards200-corner-tr.png" alt="">' +
    '<div class="hk-side l"></div><div class="hk-side r"></div>';
  phone.appendChild(frame);
  function align() {
    var nav = phone.querySelector(".bottomnav");
    if (!nav) return;
    var pr = phone.getBoundingClientRect();
    var nr = nav.getBoundingClientRect();
    var bottom = Math.max(0, Math.round(pr.bottom - nr.top));
    frame.style.bottom = bottom + "px";
  }
  align();
  window.addEventListener("resize", align);
  window.addEventListener("orientationchange", align);
  if (window.requestAnimationFrame) requestAnimationFrame(align);
})();
