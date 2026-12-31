/* HK狼人殺 — 語音附加系統 voice-extras.js (2026-12-15)
   1) 背景音樂：Web Audio 合成輕柔循環（哥德／維港夜氛圍），零素材檔。
      跟 hk-settings music 開關＋musicVol 音量；首次用戶互動後先啟動
      （autoplay 政策）；自己開咪期間（hk-mic-open：真人房 unmute／
      Bot 房本機咪／按住發言，唔依賴 STT 或語音偵測）即 duck 到近靜音，
      關咪先恢復，避免 BGM 低音俾咪收返造成蓬蓬聲；法官講嘢／他人語音
      維持 duck 到 22%，唔搶人聲。只控制自己合成嘅 gain，永不 mute 真人語音
      <audio data-hk-voice-seat> 或法官錄音。
   2) 語音轉文字 STT：Web Speech API 真接。開咗 hk-settings stt 之後，
      自己發言／按住發言期間即時辨識，語言跟 hk-judge-lang；結果只喺
      自己畫面底部細字幕條顯示，唔傳送、唔儲存，講完幾秒消失。
      唔支援嘅瀏覽器誠實提示並自動熄掣，唔扮有。辨識失敗唔卡流程，
      唔同 WebRTC／錄音搶咪出錯（全部 try/catch，失敗即停）。
   經 motion.js 全站載入（同 i18n.js 一樣），唔使逐頁加 script。 */
(function () {
  "use strict";
  if (window.HKBgm && window.HKStt) return;

  function readSettings() {
    var s;
    try { s = JSON.parse(localStorage.getItem("hk-settings") || "{}") || {}; }
    catch (e) { return {}; }
    if (!s || typeof s !== "object" || Array.isArray(s)) return {}; /* ninefix59-B 錯型存檔 */
    /* ninefix59-B: 字串 "false"/0 跟 hk-state 當熄，唔好 BGM/STT 照開 */
    ["music", "stt"].forEach(function (k) {
      if (s[k] === "false" || s[k] === 0) s[k] = false;
      else if (s[k] === "true" || s[k] === 1) s[k] = true;
    });
    return s;
  }
  function judgeLang() {
    try {
      var l = localStorage.getItem("hk-judge-lang");
      return (l === "cmn" || l === "en") ? l : "yue";
    } catch (e) { return "yue"; }
  }

  /* ================= 背景音樂（合成） ================= */
  var bgm = {
    ctx: null, master: null, timer: null, nextBar: 0, barIdx: 0,
    playing: false, interacted: false, duckSources: {}, duckTimer: null
  };
  /* Am(add9) → Fmaj7 → Cmaj7 → E7，維港夜慢板 pad；頻率 Hz */
  var CHORDS = [
    { bass: 55.00, notes: [220.00, 261.63, 329.63, 493.88] },   /* A1 / Am(add9) */
    { bass: 43.65, notes: [174.61, 220.00, 261.63, 329.63] },   /* F1 / Fmaj7 */
    { bass: 65.41, notes: [196.00, 246.94, 329.63, 392.00] },   /* C2 / Cmaj7 */
    { bass: 41.20, notes: [164.81, 207.65, 246.94, 293.66] }    /* E1 / E7 */
  ];
  var BAR = 4.8; /* 每 chord 秒數，慢呼吸 */
  /* 稀疏撥弦旋律（A 小調五聲），固定譜唔亂跳，[bar內拍位(0-3), 頻率] */
  var MELODY = [
    [[0, 659.25], [2, 587.33]], [[1, 523.25], [3, 440.00]],
    [[0, 493.88], [2, 659.25]], [[1, 622.25], [3, 493.88]]
  ];

  /* duck 分級：自己開咪（mic*）或 STT 收音中壓到近靜音（正常音量 3%），
     關咪／停 STT 先恢復；法官／他人語音維持 22%。多來源取最低。 */
  var DUCK_MIC = 0.03, DUCK_OTHER = 0.22;
  function duckFactor() {
    var f = 1;
    Object.keys(bgm.duckSources).forEach(function (src) {
      var level = (src.indexOf("mic") === 0 || src === "stt") ? DUCK_MIC : DUCK_OTHER;
      if (level < f) f = level;
    });
    return f;
  }
  function bgmTargetGain() {
    var s = readSettings();
    if (s.music === false) return 0;
    var volN = Number(s.musicVol);
    var vol = (s.musicVol !== undefined && s.musicVol !== null && s.musicVol !== "" && isFinite(volN) ? volN : 70) / 100; /* ninefix59-B 字串音量 */
    return 0.16 * Math.min(1, Math.max(0, vol)) * duckFactor();
  }
  function applyGain(fast) {
    if (!bgm.ctx || !bgm.master) return;
    var t = bgm.ctx.currentTime;
    try {
      bgm.master.gain.cancelScheduledValues(t);
      bgm.master.gain.setTargetAtTime(bgmTargetGain(), t, fast ? 0.08 : 0.35);
    } catch (e) {}
  }
  function padNote(freq, t0, dur, vol, type) {
    var c = bgm.ctx;
    var o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
    o.type = type || "triangle"; o.frequency.value = freq;
    o2.type = "sine"; o2.frequency.value = freq; o2.detune.value = 5;
    f.type = "lowpass"; f.frequency.value = 850; f.Q.value = 0.4;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + dur * 0.32);
    g.gain.setValueAtTime(vol, t0 + dur * 0.72);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(f); o2.connect(f); f.connect(g); g.connect(bgm.master);
    o.start(t0); o2.start(t0); o.stop(t0 + dur + 0.1); o2.stop(t0 + dur + 0.1);
  }
  function pluck(freq, t0) {
    var c = bgm.ctx;
    var o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
    o.type = "sine"; o.frequency.value = freq;
    f.type = "lowpass"; f.frequency.value = 1800;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.6);
    o.connect(f); f.connect(g); g.connect(bgm.master);
    o.start(t0); o.stop(t0 + 1.7);
  }
  function scheduleBar(idx, t0) {
    var ch = CHORDS[idx % CHORDS.length];
    padNote(ch.bass * 2, t0, BAR + 0.6, 0.08, "sine"); /* 低音層 0.20→0.08，減蓬蓬聲；旋律／和弦唔改 */
    ch.notes.forEach(function (n) { padNote(n, t0, BAR + 0.6, 0.055, "triangle"); });
    (MELODY[idx % MELODY.length] || []).forEach(function (m) {
      pluck(m[1], t0 + m[0] * (BAR / 4));
    });
  }
  function bgmTick() {
    if (!bgm.playing || !bgm.ctx) return;
    while (bgm.nextBar < bgm.ctx.currentTime + 1.2) {
      scheduleBar(bgm.barIdx, Math.max(bgm.nextBar, bgm.ctx.currentTime + 0.05));
      bgm.barIdx++;
      bgm.nextBar += BAR;
    }
  }
  function bgmStart() {
    var s = readSettings();
    if (s.music === false || !bgm.interacted) return false;
    try {
      if (!bgm.ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        bgm.ctx = new AC();
        bgm.master = bgm.ctx.createGain();
        bgm.master.gain.value = 0;
        bgm.master.connect(bgm.ctx.destination);
      }
      if (bgm.ctx.state === "suspended") bgm.ctx.resume();
      if (!bgm.playing) {
        bgm.playing = true;
        bgm.nextBar = bgm.ctx.currentTime + 0.08;
        bgmTick();
        bgm.timer = setInterval(bgmTick, 600);
      }
      applyGain(false);
      return true;
    } catch (e) { return false; }
  }
  function bgmStop() {
    bgm.playing = false;
    if (bgm.timer) { clearInterval(bgm.timer); bgm.timer = null; }
    if (bgm.ctx && bgm.master) {
      try {
        bgm.master.gain.setTargetAtTime(0, bgm.ctx.currentTime, 0.12);
      } catch (e) {}
    }
  }
  function bgmSync() {
    var s = readSettings();
    if (s.music === false) { if (bgm.playing) bgmStop(); return; }
    if (bgm.interacted) { if (!bgm.playing) bgmStart(); else applyGain(false); }
  }
  function setDuck(source, on) {
    if (on) bgm.duckSources[source] = true;
    else delete bgm.duckSources[source];
    applyGain(true);
  }
  /* ducking 來源：自己開咪（主，開咪即壓、關咪先恢復，唔等 RMS／STT）、
     法官出聲、他人語音有人講、STT 收音。source 分開計，任一開咪來源
     仲開住就維持近靜音，唔會俾另一來源關閉誤恢復。 */
  window.addEventListener("hk-mic-open", function (e) {
    var d = e.detail || {};
    setDuck(d.source || "mic", !!d.open);
  });
  /* 載入時真人房已開咪（事件早過本檔載入）即同步，唔漏 duck */
  try {
    if (window.HKVoice && HKVoice.isStarted && HKVoice.isStarted() &&
        HKVoice.isMuted && !HKVoice.isMuted()) setDuck("mic", true);
  } catch (e) {}
  window.addEventListener("hk-judge-speaking", function (e) {
    setDuck("judge", !!(e.detail && e.detail.speaking));
  });
  window.addEventListener("hk-voice-speaking", function (e) {
    if (e.detail && e.detail.speaking) {
      setDuck("voice", true);
      clearTimeout(bgm.duckTimer);
      bgm.duckTimer = setTimeout(function () { setDuck("voice", false); }, 2500);
    }
  });
  window.addEventListener("hk-stt-active", function (e) {
    setDuck("stt", !!(e.detail && e.detail.active));
  });
  /* 首次互動先啟動（autoplay 政策）；切頁唔重疊：每頁得一個實例，
     pagehide 即停，唔留多重播放 */
  function firstInteract() {
    bgm.interacted = true;
    bgmSync();
  }
  ["pointerdown", "keydown", "touchend", "click"].forEach(function (ev) {
    window.addEventListener(ev, firstInteract, { passive: true });
  });
  window.addEventListener("pagehide", function () {
    /* 離頁咪必關：清走 duck，bfcache 恢復唔會留住近靜音 */
    bgm.duckSources = {};
    clearTimeout(bgm.duckTimer);
    bgmStop();
  });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { if (bgm.ctx) { try { bgm.ctx.suspend(); } catch (e) {} } }
    else if (bgm.playing && bgm.ctx) { try { bgm.ctx.resume(); } catch (e) {} }
  });
  /* 設定即時跟隨：hk-settings 事件＋storage＋輕量輪詢（音量 slider） */
  var lastSig = "";
  setInterval(function () {
    var s = readSettings();
    var sig = (s.music === false ? "0" : "1") + "|" + (s.musicVol == null ? 70 : s.musicVol);
    if (sig !== lastSig) { lastSig = sig; bgmSync(); }
  }, 700);
  window.addEventListener("hk-settings", bgmSync);
  window.addEventListener("storage", function (e) { if (e.key === "hk-settings") bgmSync(); });

  window.HKBgm = {
    start: function () { bgm.interacted = true; return bgmStart(); },
    stop: bgmStop,
    sync: bgmSync,
    isPlaying: function () { return bgm.playing; },
    duck: setDuck,
    duckFactor: duckFactor,
    isDucked: function () { return duckFactor() < 1; },
    gainValue: function () { return bgm.master ? bgm.master.gain.value : 0; },
    targetGain: bgmTargetGain
  };

  /* ================= 語音轉文字 STT ================= */
  var RecCtor = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  var stt = { rec: null, wanted: false, active: false, finalText: "", hideTimer: null, restartTimer: null, fatal: false };
  var STT_LANG = { yue: "yue-Hant-HK", cmn: "zh-CN", en: "en-US" };

  function captionEl() {
    var el = document.getElementById("hk-stt-caption");
    if (el) return el;
    el = document.createElement("div");
    el.id = "hk-stt-caption";
    el.setAttribute("aria-live", "polite");
    el.style.cssText = [
      "position:fixed", "left:50%", "transform:translateX(-50%)",
      "bottom:calc(env(safe-area-inset-bottom,0px) + 86px)", "z-index:260",
      "max-width:min(340px,88vw)", "box-sizing:border-box",
      "padding:8px 14px", "border-radius:12px",
      "background:rgba(14,8,28,.94)", "border:1.5px solid #d4af37",
      "color:#ffe9a8", "font-size:14px", "line-height:1.5",
      "text-align:center", "pointer-events:none", "display:none",
      "box-shadow:none", "text-shadow:none",
      "font-family:\"Noto Sans TC\",-apple-system,\"PingFang TC\",sans-serif"
    ].join(";");
    document.body.appendChild(el);
    return el;
  }
  function showCaption(text, holdMs) {
    try {
      var el = captionEl();
      el.textContent = text;
      el.style.display = "block";
      clearTimeout(stt.hideTimer);
      if (holdMs) stt.hideTimer = setTimeout(function () { el.style.display = "none"; }, holdMs);
    } catch (e) {}
  }
  function hideCaptionSoon(ms) {
    clearTimeout(stt.hideTimer);
    stt.hideTimer = setTimeout(function () {
      var el = document.getElementById("hk-stt-caption");
      if (el) el.style.display = "none";
    }, ms || 3500);
  }
  function sttEnabled() { return readSettings().stt !== false; }
  function autoTurnOff() {
    /* 唔支援就自動熄掣，唔扮有；同步設定頁 toggle（如喺嗰頁） */
    try {
      var s = readSettings(); s.stt = false;
      localStorage.setItem("hk-settings", JSON.stringify(s));
      window.dispatchEvent(new CustomEvent("hk-settings", { detail: s }));
      var t = document.querySelector('input[data-set="stt"]');
      if (t) t.checked = false;
    } catch (e) {}
  }
  function emitActive() {
    try {
      window.dispatchEvent(new CustomEvent("hk-stt-active", { detail: { active: stt.active } }));
    } catch (e) {}
  }
  function sttStart() {
    return false; /* Leung 2026-12-31: 按住發言純語音，唔做語音轉文字，
                     唔出「未獲麥克風權限」提示，唔出字幕 */
    if (!sttEnabled()) return false;
    if (!RecCtor) {
      showCaption("此瀏覽器不支援語音轉文字", 3600);
      autoTurnOff();
      return false;
    }
    if (stt.wanted && stt.rec) return true;
    stt.wanted = true; stt.fatal = false; stt.finalText = "";
    return launchRec();
  }
  function launchRec() {
    try {
      var rec = new RecCtor();
      stt.rec = rec;
      rec.lang = STT_LANG[judgeLang()] || "yue-Hant-HK";
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.onstart = function () { stt.active = true; emitActive(); };
      rec.onresult = function (e) {
        var interim = "";
        for (var i = e.resultIndex; i < e.results.length; i++) {
          var r = e.results[i];
          if (r.isFinal) stt.finalText += r[0].transcript;
          else interim += r[0].transcript;
        }
        var text = (stt.finalText + interim).trim();
        if (text) showCaption(text, 0);
      };
      rec.onerror = function (e) {
        var err = e && e.error;
        if (err === "not-allowed" || err === "service-not-allowed") {
          stt.fatal = true; stt.wanted = false;
          /* 權限提示已移除 */
        } else if (err === "language-not-supported") {
          /* 粵語碼唔支援就退 zh-HK 再試一次，唔卡流程 */
          if (rec.lang === "yue-Hant-HK" && stt.wanted) {
            stt.rec = null;
            setTimeout(function () {
              if (!stt.wanted) return;
              STT_LANG.yue = "zh-HK";
              launchRec();
            }, 300);
            stt.fatal = true; /* 阻止 onend 重複 restart */
          } else {
            stt.fatal = true; stt.wanted = false;
            showCaption("此瀏覽器不支援語音轉文字", 3600);
            autoTurnOff();
          }
        }
        /* no-speech / aborted / network：交 onend 決定重啟，唔出錯字幕 */
      };
      rec.onend = function () {
        stt.active = false; emitActive();
        if (stt.rec === rec) stt.rec = null;
        if (stt.wanted && !stt.fatal) {
          /* Chrome 講一陣會自己停；仲喺發言就靜靜重啟 */
          clearTimeout(stt.restartTimer);
          stt.restartTimer = setTimeout(function () {
            if (stt.wanted && !stt.rec) launchRec();
          }, 350);
        }
      };
      rec.start();
      return true;
    } catch (e) {
      stt.rec = null;
      return false; /* 辨識起唔到唔卡發言流程 */
    }
  }
  function sttStop() {
    var was = stt.wanted || stt.active;
    stt.wanted = false;
    clearTimeout(stt.restartTimer);
    if (stt.rec) {
      try { stt.rec.stop(); } catch (e) {}
      stt.rec = null;
    }
    stt.active = false; emitActive();
    if (was) hideCaptionSoon(3500); /* 講完幾秒消失，唔留記錄 */
  }
  /* 轉法官語言時 STT 跟住轉 */
  window.addEventListener("hk-judge-lang", function () {
    if (stt.wanted) { sttStop(); stt.wanted = true; launchRec(); }
  });
  window.addEventListener("pagehide", sttStop);

  /* ================= Bot 開咪字幕 + 廣東話 TTS =================
     Bot 發言唔再空白乾等：同步出字幕（座位+暱稱+台詞），
     同時用廣東話 TTS 讀出（跟 hk-settings judgeVoice/sfx 開關；
     瀏覽器唔支援/被 autoplay 擋就只出字幕，唔卡流程）。 */
  var botCapTimer = null;
  function botCaptionEl() {
    var el = document.getElementById("hk-bot-caption");
    if (el) return el;
    el = document.createElement("div");
    el.id = "hk-bot-caption";
    el.setAttribute("aria-live", "polite");
    el.style.cssText = [
      "position:fixed", "left:50%", "transform:translateX(-50%)",
      "bottom:calc(env(safe-area-inset-bottom,0px) + 118px)", "z-index:255",
      "max-width:min(350px,90vw)", "box-sizing:border-box",
      "padding:8px 14px", "border-radius:12px",
      "background:rgba(20,12,40,.95)", "border:1.5px solid #c9a227",
      "color:#fdf6d8", "font-size:14px", "line-height:1.55",
      "text-align:left", "pointer-events:none", "display:none",
      "box-shadow:none", "text-shadow:none",
      "font-family:\"Noto Serif TC\",\"Noto Sans TC\",serif", "font-weight:700"
    ].join(";");
    document.body.appendChild(el);
    return el;
  }
  function botSpeak(seat, name, text, holdMs) {
    if (!text) return false;
    try {
      var el = botCaptionEl();
      el.textContent = "🎙 " + seat + "號" + (name ? " " + name : "") + "：「" + text + "」";
      el.style.display = "block";
      clearTimeout(botCapTimer);
      botCapTimer = setTimeout(function () { el.style.display = "none"; },
        holdMs || Math.min(9000, 2600 + String(text).length * 130));
    } catch (e) {}
    try {
      var s = readSettings();
      var voiceOn = s.judgeVoice !== undefined ? s.judgeVoice !== false : s.sfx !== false;
      if (voiceOn && window.speechSynthesis && window.SpeechSynthesisUtterance) {
        window.speechSynthesis.cancel();
        var u = new SpeechSynthesisUtterance(String(text));
        u.lang = judgeLang() === "en" ? "en-US" : (judgeLang() === "cmn" ? "zh-CN" : "zh-HK");
        u.rate = (window.HKTime && HKTime.voiceRate) ? HKTime.voiceRate() : 1;
        window.speechSynthesis.speak(u);
      }
    } catch (e) {}
    return true;
  }
  function botStop() {
    clearTimeout(botCapTimer);
    var el = document.getElementById("hk-bot-caption");
    if (el) el.style.display = "none";
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
  }
  window.HKBotVoice = { speakLine: botSpeak, stop: botStop };

  window.HKStt = {
    supported: function () { return !!RecCtor; },
    start: sttStart,
    stop: sttStop,
    isActive: function () { return stt.active; },
    lang: function () { return STT_LANG[judgeLang()]; }
  };
})();
