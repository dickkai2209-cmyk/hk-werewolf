/* game-settings-overlay.js — 對局中設定半透明彈窗（2026-12-14）
   Leung 要求：對局中撳右上設定齒輪開半透明 Modal，唔跳去 settings.html
   （跳頁黑屏約 2 秒會中斷對局）。攔截 a[href="settings.html"] 點擊，
   原地彈窗；唔停對局計時器、唔 reload。
   設定存 localStorage hk-settings（同 settings.html / hk-state.js 同一格式，
   預設全開）；法官語音三語同步（hk-judge-lang yue/cmn/en，錄音/TTS/動態句一齊轉，無字幕視窗）。
   有 window.HKState.setSetting 就經佢即時套用，否則直接寫 localStorage
   （合併寫入，保留 denoise/stt/notify/musicVol 等其他鍵）。
   另外全站防長按選單：身份卡/舞台/座位/圖片 contextmenu 一律攔截
   （配合 layout-guard.css 第 33 節 user-select/touch-callout）。
   零依賴 IIFE；window.HKSettingsOverlay = { open, close } 方便測試。 */
(function () {
  "use strict";
  if (window.HKSettingsOverlay) return; /* 防重複載入 */

  var DEFAULTS = { music: true, sfx: true, judgeVoice: true, vibrate: true, peek: true };
  var ROWS = [
    { key: "music", label: "背景音樂" },
    { key: "sfx", label: "遊戲音效" },
    { key: "judgeVoice", label: "法官語音" },
    { key: "vibrate", label: "震動提示" }
  ];
  var LANGS = [
    { key: "yue", label: "廣東話" },
    { key: "cmn", label: "普通話" },
    { key: "en", label: "English" }
  ];

  function readSettings() {
    if (window.HKState && typeof window.HKState.settings === "function") {
      try { return window.HKState.settings(); } catch (e) { /* fall through */ }
    }
    var raw = {};
    try { raw = JSON.parse(localStorage.getItem("hk-settings") || "{}") || {}; } catch (e) { raw = {}; }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) raw = {}; /* ninefix59-B 錯型存檔 */
    var out = {};
    for (var k in DEFAULTS) out[k] = raw[k] === undefined ? DEFAULTS[k]
      : (raw[k] === "false" || raw[k] === 0) ? false : !!raw[k]; /* ninefix59-B 字串 false 跟 hk-state */
    return out;
  }

  function writeSetting(key, value) {
    if (window.HKState && typeof window.HKState.setSetting === "function") {
      window.HKState.setSetting(key, value); /* 即時套用（dataset/音量/偷窺攔截） */
      return;
    }
    var raw = {};
    try { raw = JSON.parse(localStorage.getItem("hk-settings") || "{}") || {}; } catch (e) { raw = {}; }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) raw = {}; /* ninefix59-B 錯型唔好 throw 死掣 */
    raw[key] = value;
    try { localStorage.setItem("hk-settings", JSON.stringify(raw)); } catch (e) {}
  }

  function readLang() {
    try {
      var l = localStorage.getItem("hk-judge-lang");
      return (l === "cmn" || l === "en") ? l : "yue";
    } catch (e) { return "yue"; }
  }

  function writeLang(lang) {
    if (window.HKJudge && typeof window.HKJudge.setLang === "function") {
      window.HKJudge.setLang(lang); /* 寫存檔＋停舊聲＋通知全站 */
      return;
    }
    try { localStorage.setItem("hk-judge-lang", lang); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent("hk-judge-lang", { detail: lang })); } catch (e) {}
  }

  /* ---------- Modal DOM（首次 open 先起，之後重用） ---------- */
  var overlay = null;
  var switchBtns = {}; /* key -> row button */
  var langBtns = {};   /* key -> lang button */

  function injectStyle() {
    if (document.getElementById("hkso-style")) return;
    var st = document.createElement("style");
    st.id = "hkso-style";
    st.textContent = [
      "#hkso-overlay{position:fixed;inset:0;z-index:200;display:none;align-items:center;justify-content:center;",
      "background:rgba(10,6,24,.55);padding:16px;box-sizing:border-box;",
      "-webkit-tap-highlight-color:transparent}",
      "#hkso-overlay.hkso-open{display:flex}",
      "#hkso-panel{width:min(320px,88vw);max-height:88vh;overflow-y:auto;box-sizing:border-box;",
      "background:rgba(28,16,56,.94);border:1.5px solid #d4af37;border-radius:16px;",
      "outline:1px solid rgba(245,215,110,.35);outline-offset:-6px;box-shadow:none;",
      "padding:18px 18px 16px;color:#ffe9a8;",
      "font-family:\"Noto Sans TC\",-apple-system,\"PingFang TC\",\"Microsoft JhengHei\",sans-serif;",
      "animation:hkso-in .16s ease-out}",
      "@keyframes hkso-in{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:scale(1)}}",
      "@media (prefers-reduced-motion:reduce){#hkso-panel{animation:none}}",
      "#hkso-head{position:relative;text-align:center;margin-bottom:10px}",
      "#hkso-title{margin:0;font-size:20px;font-weight:700;letter-spacing:4px;color:#ffe9a8;",
      "font-family:\"Noto Serif TC\",\"Noto Sans TC\",serif}",
      "#hkso-x{position:absolute;right:-6px;top:-8px;width:44px;height:44px;border:0;background:none;",
      "color:#f5d76e;font-size:20px;line-height:1;cursor:pointer;padding:0}",
      ".hkso-row{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;",
      "min-height:48px;padding:6px 2px;box-sizing:border-box;background:none;border:0;",
      "border-bottom:1px solid rgba(212,175,55,.22);color:#f3e9ff;font-size:16px;",
      "font-family:inherit;text-align:left;cursor:pointer}",
      ".hkso-row:last-of-type{border-bottom:0}",
      ".hkso-state{font-size:13px;color:#c9b8e8;margin-left:auto}",
      ".hkso-switch{flex:none;width:56px;height:32px;border-radius:16px;position:relative;",
      "border:1.5px solid rgba(212,175,55,.55);background:#1c1038;transition:background .15s}",
      ".hkso-switch::after{content:\"\";position:absolute;top:3px;left:3px;width:23px;height:23px;",
      "border-radius:50%;background:#8d7bb5;transition:left .15s,background .15s}",
      ".hkso-row[aria-checked=\"true\"] .hkso-switch{background:linear-gradient(180deg,#ffe9a3,#e8b93e 55%,#b8860b);",
      "border-color:#ffe9a3}",
      ".hkso-row[aria-checked=\"true\"] .hkso-switch::after{left:26px;background:#2a1c04}",
      ".hkso-row[aria-checked=\"true\"] .hkso-state{color:#f5d76e}",
      "#hkso-langlabel{padding:12px 2px 8px;font-size:16px;color:#f3e9ff}",
      "#hkso-langs{display:flex;gap:8px}",
      ".hkso-lang{flex:1;min-height:44px;border-radius:10px;border:1.5px solid #d4af37;",
      "background:rgba(14,8,28,.94);color:#ffe9a8;font-size:15px;font-weight:700;",
      "font-family:inherit;cursor:pointer;padding:0 4px}",
      ".hkso-lang.hkso-on{background:linear-gradient(180deg,#ffe9a3,#e8b93e 55%,#b8860b);color:#2a1c04;",
      "border-color:#ffe9a3}",
      "#hkso-close{width:100%;min-height:48px;margin-top:16px;border-radius:10px;",
      "border:1.5px solid #ffe9a3;background:linear-gradient(180deg,#ffe9a3,#e8b93e 55%,#b8860b);",
      "color:#2a1c04;font-size:17px;font-weight:700;letter-spacing:4px;font-family:inherit;cursor:pointer}"
    ].join("");
    document.head.appendChild(st);
  }

  function build() {
    injectStyle();
    overlay = document.createElement("div");
    overlay.id = "hkso-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "系統設定");

    var panel = document.createElement("div");
    panel.id = "hkso-panel";

    var head = document.createElement("div");
    head.id = "hkso-head";
    var title = document.createElement("h2");
    title.id = "hkso-title";
    title.textContent = "系統設定";
    var x = document.createElement("button");
    x.type = "button";
    x.id = "hkso-x";
    x.setAttribute("aria-label", "關閉");
    x.textContent = "✕";
    x.addEventListener("click", close);
    head.appendChild(title);
    head.appendChild(x);
    panel.appendChild(head);

    ROWS.forEach(function (row) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "hkso-row";
      btn.setAttribute("role", "switch");
      btn.setAttribute("aria-checked", "true");
      btn.setAttribute("aria-label", row.label);
      btn.setAttribute("data-hkso-key", row.key);

      var lab = document.createElement("span");
      lab.textContent = row.label;
      var state = document.createElement("span");
      state.className = "hkso-state";
      var sw = document.createElement("span");
      sw.className = "hkso-switch";
      sw.setAttribute("aria-hidden", "true");
      btn.appendChild(lab);
      btn.appendChild(state);
      btn.appendChild(sw);

      btn.addEventListener("click", function () {
        var next = btn.getAttribute("aria-checked") !== "true";
        writeSetting(row.key, next);
        paintRow(row.key, next);
        if (row.key === "vibrate" && next && navigator.vibrate) {
          try { navigator.vibrate(30); } catch (e) {}
        }
      });

      switchBtns[row.key] = btn;
      panel.appendChild(btn);
    });

    var langLabel = document.createElement("div");
    langLabel.id = "hkso-langlabel";
    langLabel.textContent = "法官語音語言";
    panel.appendChild(langLabel);

    var langs = document.createElement("div");
    langs.id = "hkso-langs";
    langs.setAttribute("role", "group");
    langs.setAttribute("aria-label", "法官語音語言");
    LANGS.forEach(function (lang) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "hkso-lang";
      b.setAttribute("data-hkso-lang", lang.key);
      b.setAttribute("aria-pressed", "false");
      b.textContent = lang.label;
      b.addEventListener("click", function () {
        writeLang(lang.key);
        paintLangs();
      });
      langBtns[lang.key] = b;
      langs.appendChild(b);
    });
    panel.appendChild(langs);

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.id = "hkso-close";
    closeBtn.textContent = "關閉";
    closeBtn.addEventListener("click", close);
    panel.appendChild(closeBtn);

    overlay.appendChild(panel);
    /* 撳半透明背景（panel 以外）關閉 */
    overlay.addEventListener("click", function (e) {
      if (e.target === overlay) close();
    });
    document.body.appendChild(overlay);
  }

  function paintRow(key, on) {
    var btn = switchBtns[key];
    if (!btn) return;
    btn.setAttribute("aria-checked", on ? "true" : "false");
    var state = btn.querySelector(".hkso-state");
    if (state) state.textContent = on ? "開" : "關";
  }

  function paintLangs() {
    var cur = readLang();
    LANGS.forEach(function (lang) {
      var b = langBtns[lang.key];
      if (!b) return;
      var on = lang.key === cur;
      if (on) b.classList.add("hkso-on"); else b.classList.remove("hkso-on");
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function paintAll() {
    var s = readSettings();
    ROWS.forEach(function (row) { paintRow(row.key, !!s[row.key]); });
    paintLangs();
  }

  function open() {
    if (!overlay) {
      if (!document.body) {
        document.addEventListener("DOMContentLoaded", open);
        return;
      }
      build();
    }
    paintAll(); /* 每次開都讀最新值（其他頁/設定頁改過都跟到） */
    overlay.classList.add("hkso-open");
    var closeBtn = document.getElementById("hkso-close");
    if (closeBtn) {
      try { closeBtn.focus({ preventScroll: true }); } catch (e) { closeBtn.focus(); }
    }
  }

  function close() {
    if (overlay) overlay.classList.remove("hkso-open");
  }

  function isOpen() {
    return !!(overlay && overlay.classList.contains("hkso-open"));
  }

  /* ---------- 攔截設定齒輪：開 Modal，唔跳頁 ---------- */
  document.addEventListener("click", function (e) {
    if (e.defaultPrevented) return;
    if (e.button !== undefined && e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var t = e.target;
    var a = t && t.closest ? t.closest('a[href="settings.html"]') : null;
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    open();
  }, true);

  /* Esc 關閉 */
  document.addEventListener("keydown", function (e) {
    if ((e.key === "Escape" || e.key === "Esc") && isOpen()) close();
  });

  /* ---------- 全站防長按選單（JS 層） ----------
     身份卡/舞台/座位/圖片長按唔彈 context menu；
     輸入框唔攔，保留貼上/選字。 */
  document.addEventListener("contextmenu", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) return;
    if (t.closest("#idcard, .idcard, #stage, .seat, img")) e.preventDefault();
  });

  /* 設定頁/其他分頁轉語言，彈窗即時同步 */
  window.addEventListener("hk-judge-lang", function () { if (overlay) paintLangs(); });
  window.addEventListener("storage", function (e) {
    if (e.key === "hk-judge-lang" && overlay) paintLangs();
  });
  window.HKSettingsOverlay = { open: open, close: close, isOpen: isOpen };
})();
