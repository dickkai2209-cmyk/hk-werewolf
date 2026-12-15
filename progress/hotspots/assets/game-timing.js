/* ============================================================================
   HK狼人殺 — 網殺官方標準時間 + 測試 3× 加速 (2026-12-14 Leung 指示)
   白天：上警 15s／投票 15s／發言 12人120s・6,8,10人60s／
         警長發言 12人150s・10人90s／遺言 12人120s・6,8,10人60s／
         狼人自爆遺言 30s（僅首夜死者＋白天出局者有遺言，
         第二晚起夜裡死亡無遺言）。
   夜晚：入夜特殊 → 守衛 → 狼人 → 女巫 → 預言家；
         狼人 30s，守衛／女巫／預言家／入夜特殊各 25s。
   Bot 同真人同一標準窗：Bot 講完／確認完即提早過麥／進入下一步
   （同真人撳「過麥」一樣），唔再有 Bot 專屬短秒數倒數。
   測試加速掣：只喺 ?tester=1 tools（同 session 之後頁面）顯示；普通連結預設全開放唔出加速掣
   「加速：1× / 3×」；3× 時所有對局倒數除 3（120→40、30→10、15→5），
   法官語音 1.8×。正式對局無掣、永遠 1×。
   ============================================================================ */
(function () {
  "use strict";
  var param = null;
  try { param = new URLSearchParams(location.search).get("tester"); } catch (e) {}
  try {
    if (param === "1") {
      sessionStorage.setItem("hk-tester-mode", "1");
      localStorage.removeItem("hk-tester-optout");
    } else if (param === "0") {
      sessionStorage.removeItem("hk-tester-mode");
      sessionStorage.removeItem("hk-speed");
      localStorage.setItem("hk-tester-optout", "1");
    }
  } catch (e) {}
  var tester = false;
  try { tester = sessionStorage.getItem("hk-tester-mode") === "1"; } catch (e) {}
  var speed = 1;
  try { if (tester && sessionStorage.getItem("hk-speed") === "3") speed = 3; } catch (e) {}

  function big(n) { return Number(n) >= 12; }
  var HKTime = {
    tester: tester,
    speed: function () { return speed; },
    scaled: function (secs) { return secs / speed; },
    voiceRate: function () { return speed === 3 ? 1.8 : 1; },
    raise: 15,
    vote: 15,
    boomLastWords: 30,
    speak: function (n, isSheriff) {
      if (isSheriff) return big(n) ? 150 : 90;
      return big(n) ? 120 : 60;
    },
    lastWords: function (n) { return big(n) ? 120 : 60; },
    night: function (step) { return step === "wolf" || step === "wolves" ? 30 : 25; },
    setSpeed: function (s) {
      if (!tester) return 1;
      var old = speed;
      speed = s === 3 ? 3 : 1;
      try { sessionStorage.setItem("hk-speed", String(speed)); } catch (e) {}
      if (speed !== old) {
        /* 當前倒數即時按比例伸縮；法官語音即時改倍速 */
        if (typeof window.__hkTimerRescale === "function") window.__hkTimerRescale(old, speed);
        try { window.dispatchEvent(new CustomEvent("hk-speed", { detail: { speed: speed } })); } catch (e) {}
      }
      paint();
      return speed;
    }
  };
  window.HKTime = HKTime;

  var btn = null;
  function paint() {
    if (!btn) return;
    btn.textContent = "加速：" + speed + "×";
    btn.setAttribute("aria-pressed", String(speed === 3));
    btn.classList.toggle("on", speed === 3);
  }
  function mount() {
    if (!tester || btn) return;
    var host = document.getElementById("phone") || document.body;
    btn = document.createElement("button");
    btn.type = "button";
    btn.id = "hkSpeedBtn";
    btn.title = "測試模式：對局倒數加速";
    btn.style.cssText =
      "position:absolute;top:104px;left:6px;z-index:60;min-width:64px;height:30px;" +
      "padding:0 8px;border-radius:8px;border:1.5px solid #c9a227;cursor:pointer;" +
      "background:rgba(20,12,40,.94);color:#ffe9a8;font-size:12px;font-weight:900;" +
      "font-family:\"Noto Serif TC\",\"Noto Sans TC\",serif";
    btn.addEventListener("click", function () { HKTime.setSpeed(speed === 3 ? 1 : 3); });
    host.appendChild(btn);
    paint();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
