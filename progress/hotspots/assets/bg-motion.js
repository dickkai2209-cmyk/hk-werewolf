/* HK狼人殺 — 背景動態層 builder (Leung 2026-12-12 19:21「所有背景動態」)
   Builds .hk-bgfx overlay as first child of #phone. Gacha pages skipped
   (already animated). Reduced-motion: nothing built. */
(function () {
  "use strict";
  try {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  } catch (e) {}
  var page = (location.pathname.split("/").pop() || "").toLowerCase();
  if (page === "gacha.html" || page === "gacha-star.html") return;
  function build() {
    var phone = document.getElementById("phone");
    if (!phone || phone.querySelector(".hk-bgfx")) return;
    var day = false; /* 2026-12-13 全站夜晚維港，唔用日景動態 */
    var pet = /^pet-/.test(page);
    var fx = document.createElement("div");
    fx.className = "hk-bgfx" + (day ? " day" : "") + (pet ? " pet" : "");
    fx.setAttribute("aria-hidden", "true");
    var html = '<i class="glow"></i><i class="cloud c1"></i><i class="cloud c2"></i><i class="water"></i>';
    if (!day) html += '<i class="shoot"></i><i class="shoot s2"></i>';
    fx.innerHTML = html;
    if (!day) {
      for (var i = 0; i < 14; i++) /* perf audit C: 26→14 粒星，閃爍密度相若 */ {
        var s = document.createElement("i");
        s.className = "star";
        s.style.left = (Math.random() * 98).toFixed(1) + "%";
        s.style.top = (Math.random() * 52).toFixed(1) + "%";
        s.style.animationDelay = (-Math.random() * 3).toFixed(2) + "s";
        s.style.animationDuration = (2.2 + Math.random() * 2.4).toFixed(2) + "s";
        fx.appendChild(s);
      }
    }
    phone.insertBefore(fx, phone.firstChild);
  }
  /* perf: 背景層等空閒先建，唔阻首屏 */
  function idleBuild() {
    if (window.requestIdleCallback) requestIdleCallback(build, { timeout: 1200 });
    else setTimeout(build, 400);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", idleBuild);
  else idleBuild();
})();
