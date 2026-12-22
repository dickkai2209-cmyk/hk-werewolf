/* ============================================================================
   HK狼人殺 — 廣東話法官台詞 judge-lines.js (2026-12-13)
   來源：phase1-pack/02_工程與錄音規格書/HK狼人殺_廣東話法官30句錄音台詞表.md
   30 句全收錄（id / 檔名 / 觸發時機 / 台詞原文，一字不改）。
   用法：<script src="assets/judge-lines.js"></script> 之後
         HKJudge.say("night_falls")            // 法官語音（無字幕視窗，中間面板已有資訊）
         HKJudge.say("seer_wolf", {private:true})
         HKJudge.text("dawn") / HKJudge.file("dawn")
   Promise：say() / speakText() 回傳 Promise，錄音/TTS 真正播完（或失敗/
         無聲/被新一句打斷）先 resolve，12 秒逾時上限防卡死；
         HKJudge.whenDone() 回傳當前播放 Promise（無播放即 resolve）。
         舊呼叫忽略回傳值不受影響。
   發聲：跟 settings.html 嘅 localStorage "hk-settings" → sfx 開關（預設開，
         同 motion.js 一致）；sfx 熄咗唔出聲（亦無字幕視窗）。
         2026-12-15 Leung 指示粵語／普通話／英文語音同步轉換：
         一個 hk-judge-lang（yue/cmn/en，預設 yue）同時控制法官錄音
         （粵 audio/judge/*.mp3＋內嵌、普 audio/judge/cmn/*.mp3、
         英 audio/judge/en/*.mp3）、TTS 語言同動態句（普/英動態句播
         judge-audio-dyn.js 內嵌錄音片段拼接，播唔到先 fallback TTS），
         設定頁同對局設定彈窗即時同步，轉語言即停舊語言播放。
         預設先播 mp3，播唔到（404/自動播放被擋）先 fallback TTS。
         熄錄音改 TTS：window.HK_JUDGE_AUDIO = false 或 HKJudge.useAudio = false。
   字幕視窗已移除（2026-12-15 Leung：唔要法官視窗，中間已經有）：
         say() 只播語音，唔再彈頂部法官框；opts.banner 參數保留相容但無作用。
   ============================================================================ */
(function () {
  "use strict";
  var LINES = {
    deal_cards:      { n: 1,  file: "judge_01_deal_cards.mp3",      when: "開局抽底牌",            text: "各位玩家留意喇，而家抽身份底牌，千祈唔好俾人偷睇呀。" },
    night_falls:     { n: 2,  file: "judge_02_night_falls.mp3",     when: "入夜",                  text: "天黑喇，大家合埋對眼啦。" },
    cupid_open:      { n: 3,  file: "judge_03_cupid_open.mp3",      when: "邱比特（第1夜）",       text: "丘比特，擘大對眼啦，揀兩位玩家連成情侶。" },
    cupid_close:     { n: 4,  file: "judge_04_cupid_close.mp3",     when: "邱比特結束",            text: "丘比特，合埋對眼啦。" },
    guard_open:      { n: 5,  file: "judge_05_guard_open.mp3",      when: "守衛行動",              text: "守衛，擘大對眼啦，今晚你想守護邊一位玩家呀？" },
    guard_close:     { n: 6,  file: "judge_06_guard_close.mp3",     when: "守衛結束",              text: "守衛，合埋對眼啦。" },
    wolf_open:       { n: 7,  file: "judge_07_wolf_open.mp3",       when: "狼人睜眼",              text: "狼人，擘大對眼啦，認清楚隊友，決定今晚落刀邊個，或者空刀都得。" },
    wolf_close:      { n: 8,  file: "judge_08_wolf_close.mp3",      when: "狼人結束",              text: "狼人，合埋對眼啦。" },
    witch_open:      { n: 9,  file: "judge_09_witch_open.mp3",      when: "女巫行動",              text: "女巫，擘大對眼啦，今晚呢位玩家倒牌，你用解藥定毒藥呀？" },
    witch_close:     { n: 10, file: "judge_10_witch_close.mp3",     when: "女巫結束",              text: "女巫，合埋對眼啦。" },
    seer_open:       { n: 11, file: "judge_11_seer_open.mp3",      when: "預言家行動",            text: "預言家，擘大對眼啦，今晚你想查邊一位玩家嘅身份呀？" },
    seer_good:       { n: 12, file: "judge_12_seer_good.mp3",       when: "驗出好人（僅本人聽）",  text: "佢係好人嚟㗎。" },
    seer_wolf:       { n: 13, file: "judge_13_seer_wolf.mp3",       when: "驗出狼人（僅本人聽）",  text: "佢係狼人嚟㗎。" },
    seer_close:      { n: 14, file: "judge_14_seer_close.mp3",      when: "預言家結束",            text: "預言家，合埋對眼啦。" },
    dawn:            { n: 15, file: "judge_15_dawn.mp3",            when: "天亮",                  text: "天光喇，大家擘大對眼啦。" },
    peace_night:     { n: 16, file: "judge_16_peace_night.mp3",     when: "昨夜平安夜",            text: "尋晚係平安夜，冇人倒牌。" },
    death_announce:  { n: 17, file: "judge_17_death_announce.mp3",  when: "昨夜有死訊",            text: "尋晚有人倒牌，大家睇清楚死訊啦。" },
    sheriff_run:     { n: 18, file: "judge_18_sheriff_run.mp3",     when: "舉手上警",              text: "而家開始選警長，想上警嘅玩家舉手啦。" },
    sheriff_vote:    { n: 19, file: "judge_19_sheriff_vote.mp3",    when: "警長投票",              text: "請警下玩家投票，揀出今局警長。" },
    sheriff_elected: { n: 20, file: "judge_20_sheriff_elected.mp3", when: "警長當選",              text: "新警長誕生喇，請決定今日發言順序。" },
    last_words:      { n: 21, file: "judge_21_last_words.mp3",      when: "遺言時間",              text: "請倒牌玩家講遺言啦。" },
    speak_start:     { n: 22, file: "judge_22_speak_start.mp3",     when: "輪流發言開始",          text: "請跟住順序輪流發言，每人一百二十秒。" },
    time_warning:    { n: 23, file: "judge_23_time_warning.mp3",    when: "發言餘 15 秒",          text: "發言時間仲剩十五秒咋。" },
    vote_start:      { n: 24, file: "judge_24_vote_start.mp3",      when: "放逐投票",              text: "發言完喇，而家開始放逐投票，揀你覺得係狼人嘅玩家啦。" },
    vote_tie:        { n: 25, file: "judge_25_vote_tie.mp3",        when: "平票 PK",               text: "平票喇，請平票玩家輪流ＰＫ發言。" },
    hunter_shot:     { n: 26, file: "judge_26_hunter_shot.mp3",     when: "獵人／狼王開槍",        text: "開槍技能觸發喇，揀一位玩家帶走啦。" },
    knight_duel:     { n: 27, file: "judge_27_knight_duel.mp3",     when: "騎士決鬥",              text: "騎士發動決鬥喇，大家睇清楚結果啦。" },
    wolf_boom:       { n: 28, file: "judge_28_wolf_boom.mp3",       when: "狼人自爆",              text: "有狼人自爆，發言即刻停止，直接入黑夜！" },
    good_win:        { n: 29, file: "judge_29_good_win.mp3",        when: "好人勝利",              text: "所有狼人出晒局，好人陣營贏咗喇！" },
    wolf_win:        { n: 30, file: "judge_30_wolf_win.mp3",        when: "狼人勝利",              text: "屠邊成功，狼人陣營贏咗喇！" }
  };

  var TEXT_CMN = {
    deal_cards: "各位玩家请注意，现在开始抽取身份底牌，千万不要让别人偷看。",
    night_falls: "天黑请闭眼。",
    cupid_open: "丘比特请睁眼，请选择两位玩家连成情侣。",
    cupid_close: "丘比特请闭眼。",
    guard_open: "守卫请睁眼，今晚你想守护哪一位玩家？",
    guard_close: "守卫请闭眼。",
    wolf_open: "狼人请睁眼，请确认队友并决定今晚的目标，或者选择空刀。",
    wolf_close: "狼人请闭眼。",
    witch_open: "女巫请睁眼，今晚这位玩家倒牌，你要用解药还是毒药？",
    witch_close: "女巫请闭眼。",
    seer_open: "预言家请睁眼，今晚你想查验哪一位玩家的身份？",
    seer_good: "他是好人。",
    seer_wolf: "他是狼人。",
    seer_close: "预言家请闭眼。",
    dawn: "天亮了，各位玩家请睁眼。",
    peace_night: "昨晚是平安夜，无人倒牌。",
    death_announce: "昨晚有玩家倒牌，请大家看清楚死讯。",
    sheriff_run: "现在开始警长竞选，想上警的玩家请举手。",
    sheriff_vote: "请警下玩家投票选出本局警长。",
    sheriff_elected: "恭喜新任警长诞生，请决定今天的发言顺序。",
    last_words: "请倒牌玩家发表遗言。",
    speak_start: "请按顺序轮流发言，每位一百二十秒。",
    time_warning: "发言时间还剩最后十五秒。",
    vote_start: "发言结束，现在开始放逐投票，请选择你认为是狼人的玩家。",
    vote_tie: "出现平票，请平票玩家轮流进行 PK 发言。",
    hunter_shot: "触发开枪技能，请选择一位玩家带走。",
    knight_duel: "骑士发动决斗！请大家看清楚决斗结果。",
    wolf_boom: "有狼人自爆，发言立即终止，直接进入黑夜！",
    good_win: "所有狼人已经出局，好人阵营获胜！",
    wolf_win: "达成屠边条件，狼人阵营获胜！"
  };
  var TEXT_EN = {
    deal_cards: "Attention, everyone. Please draw your identity card now, and do not let anyone peek.",
    night_falls: "Night falls. Everyone, close your eyes.",
    cupid_open: "Cupid, open your eyes. Choose two players to become lovers.",
    cupid_close: "Cupid, close your eyes.",
    guard_open: "Guard, open your eyes. Who would you like to protect tonight?",
    guard_close: "Guard, close your eyes.",
    wolf_open: "Werewolves, open your eyes. Confirm your teammates and choose tonight's target, or skip the kill.",
    wolf_close: "Werewolves, close your eyes.",
    witch_open: "Witch, open your eyes. This player was attacked tonight. Will you use the antidote or the poison?",
    witch_close: "Witch, close your eyes.",
    seer_open: "Seer, open your eyes. Whose identity would you like to check tonight?",
    seer_good: "He is a good player.",
    seer_wolf: "He is a werewolf.",
    seer_close: "Seer, close your eyes.",
    dawn: "Daybreak. Everyone, open your eyes.",
    peace_night: "Last night was a peaceful night. No one died.",
    death_announce: "A player died last night. Please check the death announcement.",
    sheriff_run: "The sheriff election begins now. Players who want to run, please raise your hand.",
    sheriff_vote: "Players not running, please vote for this game's sheriff.",
    sheriff_elected: "Congratulations to our new sheriff. Please decide today's speaking order.",
    last_words: "Eliminated player, please give your last words.",
    speak_start: "Please speak in turn, one hundred and twenty seconds each.",
    time_warning: "Fifteen seconds of speaking time remaining.",
    vote_start: "Speeches are over. The exile vote begins now. Choose the player you believe is a werewolf.",
    vote_tie: "There is a tie. Tied players, please give your PK speeches in turn.",
    hunter_shot: "The shooting skill is triggered. Choose one player to take with you.",
    knight_duel: "The Knight starts a duel! Everyone, watch the result carefully.",
    wolf_boom: "A werewolf has self-destructed! Speeches stop immediately, and night falls at once!",
    good_win: "All werewolves are eliminated. The good team wins!",
    wolf_win: "The slaughter condition is met. The werewolves win!"
  };

  function judgeLang() {
    try {
      var l = localStorage.getItem("hk-judge-lang");
      return (l === "cmn" || l === "en") ? l : "yue"; /* 預設廣東話 */
    } catch (e) { return "yue"; }
  }
  /* 三語同步切換：寫存檔＋停舊語言播放＋通知全站 UI 即時重畫 */
  function setJudgeLang(lang) {
    if (lang !== "yue" && lang !== "cmn" && lang !== "en") lang = "yue";
    try { localStorage.setItem("hk-judge-lang", lang); } catch (e) {}
    if (typeof currentPlay !== "undefined" && currentPlay) finishPlay(currentPlay, true);
    try { window.dispatchEvent(new CustomEvent("hk-judge-lang", { detail: lang })); } catch (e) {}
    return lang;
  }
  function hasLine(id) { return Object.prototype.hasOwnProperty.call(LINES, id); } /* ninefix59-B 原型句 id */
  function lineText(id) {
    var lang = judgeLang();
    if (!hasLine(id)) return "";
    if (lang === "cmn" && Object.prototype.hasOwnProperty.call(TEXT_CMN, id) && TEXT_CMN[id]) return TEXT_CMN[id];
    if (lang === "en" && Object.prototype.hasOwnProperty.call(TEXT_EN, id) && TEXT_EN[id]) return TEXT_EN[id];
    return LINES[id].text || "";
  }
  function linePath(id) {
    var lang = judgeLang();
    return (lang === "yue" ? "audio/judge/" : "audio/judge/" + lang + "/") + (hasLine(id) ? LINES[id].file : "");
  }

  function sfxOn() {
    try {
      var s = JSON.parse(localStorage.getItem("hk-settings") || "{}");
      if (!s || typeof s !== "object" || Array.isArray(s)) s = {};
      /* 法官語音獨立開關 judgeVoice；舊存檔未有就跟 sfx（相容）。
         ninefix59-B: 字串 "false"/0 跟 hk-state 當熄 */
      var off = function (v) { return v === false || v === "false" || v === 0; };
      return s.judgeVoice !== undefined ? !off(s.judgeVoice) : !off(s.sfx);
    } catch (e) { return true; }
  }

  var lastId = ""; /* 法官字幕視窗已移除，只播語音 */

  /* ---- 播放 Promise 管理（2026-12-14 夜晚語音腰斬修復）----
     每句有聲播放開一個 session；播完/失敗/無聲 resolve。
     新一句打斷舊句：舊 Promise 即 resolve（唔 hang），同時停舊錄音/TTS。
     12 秒逾時上限：錄音/TTS 卡死都 resolve 兼停聲，流程唔會卡死。 */
  var currentPlay = null, playGen = 0;
  function emitJudgeSpeaking(on) {
    /* 通知背景音樂 ducking（voice-extras.js），法官講嘢壓低 BGM */
    try { window.dispatchEvent(new CustomEvent("hk-judge-speaking", { detail: { speaking: !!on } })); } catch (e) {}
  }
  function finishPlay(session, stopSound) {
    if (!session || session.done) return;
    session.done = true;
    clearTimeout(session.timer);
    if (currentPlay === session) { currentPlay = null; emitJudgeSpeaking(false); }
    if (stopSound) {
      try { if (audioEl) audioEl.pause(); } catch (e) {}
      try { if ("speechSynthesis" in window) speechSynthesis.cancel(); } catch (e) {}
    }
    if (session.force) { var f = session.force; session.force = null; f(); }
    session.resolve();
  }
  function startPlay() {
    if (currentPlay) finishPlay(currentPlay, true); /* 打斷舊播放，舊 Promise resolve */
    var session = { gen: ++playGen, done: false, force: null, resolve: null, promise: null, timer: null };
    session.promise = new Promise(function (resolve) { session.resolve = resolve; });
    session.timer = setTimeout(function () { finishPlay(session, true); }, 12000);
    currentPlay = session;
    emitJudgeSpeaking(true);
    return session;
  }
  function isCurrentPlay(session) { return !!session && !session.done && currentPlay === session; }
  /* work 完成（或失敗）就收尾；被打斷/逾時時 finishPlay 已 resolve，呢度 no-op */
  function trackPlay(session, work) {
    Promise.resolve(work).then(
      function () { finishPlay(session, false); },
      function () { finishPlay(session, false); });
    return session.promise;
  }

  function tts(text, session) {
    return new Promise(function (resolve) {
      var settled = false;
      function done() { if (settled) return; settled = true; resolve(); }
      if (!isCurrentPlay(session)) { done(); return; }
      session.force = done; /* 被打斷/逾時即 resolve，唔等 onend */
      if (!("speechSynthesis" in window)) { done(); return; }
      /* voices 未載入完 getVoices() 會係空：等 voiceschanged（最多 1.2 秒），
         唔好因為揀唔到 voice 就無聲；被打斷即走，唔卡流程 */
      var vs0 = speechSynthesis.getVoices() || [];
      if (!vs0.length) {
        var waited = false;
        var proceed = function () { if (!waited) { waited = true; speakNow(); } };
        try { speechSynthesis.addEventListener("voiceschanged", proceed, { once: true }); } catch (e) {}
        setTimeout(proceed, 1200);
        session.force = function () { waited = true; done(); };
        return;
      }
      speakNow();
      function speakNow() {
      if (settled || !isCurrentPlay(session)) { done(); return; }
      session.force = done;
      try {
        speechSynthesis.cancel();
        var u = new SpeechSynthesisUtterance(text);
        var lang = judgeLang();
        u.lang = lang === "en" ? "en-US" : (lang === "cmn" ? "zh-CN" : "yue-HK");
        u.rate = 1.02 * (window.HKTime ? HKTime.voiceRate() : 1); /* 測試3×語音1.8倍 */
        /* TTS 跟足所揀語言：粵只用粵語 voice（冇就唔出聲，唔用普通話讀粵語台詞）；
           普／英揀對應 voice，冇就交系統按 u.lang 揀 */
        var vs = speechSynthesis.getVoices() || [];
        var re = lang === "en" ? /^en/i : (lang === "cmn" ? /zh[-_]CN|cmn/i : /yue|zh[-_]HK/i);
        var found = false;
        for (var i = 0; i < vs.length; i++) {
          if (re.test(vs[i].lang || "")) { u.voice = vs[i]; found = true; break; }
        }
        if (lang === "yue" && !found) { done(); return; }
        u.onend = done;
        u.onerror = done;
        speechSynthesis.speak(u);
      } catch (e) { done(); }
      }
    });
  }

  var audioEl = null, playQueue = [], playing = false;
  /* ninefix9 拆句懶載：舊版入頁 idle 即全載 judge-audio-yue.js 936KB（49 句）。
     改為播邊句先載邊句 assets/judge-audio/yue-<id>.js（每句 6–50KB，載過入快取）。
     拆句檔載唔到（例如未推齊）先 fallback 舊全檔，行為同舊版一致。 */
  var clipLoading = Object.create(null); /* ninefix61-B: 原型檔名唔好撞快取 */
  function assetBase() {
    var cur = document.querySelector('script[src*="judge-lines"]');
    var src = cur ? cur.getAttribute("src") : "assets/judge-lines.js";
    return src.replace(/judge-lines\.js.*$/, "");
  }
  function loadClip(file) {
    if (!clipLoading[file]) {
      clipLoading[file] = new Promise(function (resolve) {
        var sc = document.createElement("script");
        sc.src = assetBase() + file;
        sc.onload = function () { resolve(true); };
        sc.onerror = function () { resolve(false); };
        document.head.appendChild(sc);
      });
    }
    return clipLoading[file];
  }
  function loadYueKeys(keys) {
    var map = window.HK_JUDGE_YUE_AUDIO || {};
    var missing = keys.filter(function (k) { return !map[k]; });
    if (!missing.length) return Promise.resolve(map);
    return Promise.all(missing.map(function (k) { return loadClip("judge-audio/yue-" + k + ".js"); }))
      .then(function () {
        map = window.HK_JUDGE_YUE_AUDIO || {};
        if (keys.every(function (k) { return map[k]; })) return map;
        return loadClip("judge-audio-yue.js").then(function () { return window.HK_JUDGE_YUE_AUDIO || null; });
      });
  }
  function playSrc(src, fallbackText, session) {
    return new Promise(function (resolve) {
      var settled = false;
      function done() { if (settled) return; settled = true; resolve(); }
      function fail() {
        if (settled) return; settled = true;
        /* 錄音播唔到 fallback TTS，要等 TTS 播完先 resolve；
           已被打斷就唔好再出 fallback 聲 */
        if (fallbackText && isCurrentPlay(session)) tts(fallbackText, session).then(resolve, resolve);
        else resolve();
      }
      if (!isCurrentPlay(session)) { done(); return; }
      session.force = done; /* 打斷/逾時：即 resolve，唔觸發 fallback */
      try {
        if (!audioEl) audioEl = new Audio();
        audioEl.onended = done;
        audioEl.onerror = fail;
        audioEl.src = src;
        /* playbackRate 必須喺 set src 之後先設：Chrome set src 會 reset 做 1，
           之前設會令測試3×語音1.8倍永遠唔生效（2026-12-15 語音測試實測） */
        audioEl.playbackRate = window.HKTime ? HKTime.voiceRate() : 1; /* 測試3×語音1.8倍 */
        var p = audioEl.play();
        if (p && p.catch) p.catch(fail);
      } catch (e) { fail(); }
    });
  }
  /* ninefix9：普/英動態片段同樣拆句懶載（dyn-<lang>-<key>.js），全檔做 fallback */
  function loadDynKeys(lang, keys) {
    function langMap() { return (window.HK_JUDGE_DYN_AUDIO || {})[lang] || {}; }
    var missing = keys.filter(function (k) { return !langMap()[k]; });
    if (!missing.length) return Promise.resolve(langMap());
    return Promise.all(missing.map(function (k) { return loadClip("judge-audio/dyn-" + lang + "-" + k + ".js"); }))
      .then(function () {
        if (keys.every(function (k) { return langMap()[k]; })) return langMap();
        return loadClip("judge-audio-dyn.js").then(function () { return langMap(); });
      });
  }
  function playKeys(keys, fallbackText, session, map) {
    playQueue = keys.slice(); playing = true;
    function next(i) {
      if (!isCurrentPlay(session) || i >= keys.length) { playing = false; return Promise.resolve(); }
      var k = keys[i];
      var src = (map || window.HK_JUDGE_YUE_AUDIO || {})[k];
      if (typeof src !== "string" || !src) return next(i + 1); /* ninefix61-B: 原型/錯型片段唔好當音源 */
      /* 多段拼接逐段等晒；只有最後一段失敗先 fallback TTS（同舊行為一致） */
      return playSrc(src, i === keys.length - 1 ? fallbackText : "", session)
        .then(function () { return next(i + 1); });
    }
    return next(0);
  }
  function playFile(file, fallbackText, session) {
    return playSrc(file, fallbackText, session);
  }

  window.HKJudge = {
    LINES: LINES,
    useAudio: true, /* 錄音已入 audio/judge/*.mp3，預設先播 mp3，失敗 fallback TTS */
    lang: judgeLang,
    setLang: setJudgeLang, /* yue/cmn/en 三語同步：錄音/TTS/動態句一齊轉（無字幕視窗） */
    text: function (id) { return hasLine(id) ? lineText(id) : ""; },
    file: function (id) { return hasLine(id) ? linePath(id) : ""; },
    last: function () { return lastId; },
    /* 回傳 Promise：錄音/TTS 播完（或失敗/無聲/被打斷）先 resolve */
    say: function (id, opts) {
      if (!hasLine(id)) return Promise.resolve(); /* ninefix59-B 原型句 id 唔好播 undefined */
      var line = LINES[id];
      opts = opts || {};
      lastId = id;
      var text = lineText(id);
      /* 法官視窗已移除：唔彈字幕框，中間面板已有資訊 */
      try { var _s = JSON.parse(localStorage.getItem("hk-settings") || "{}");
        if (_s && typeof _s === "object" && _s.vibrate !== false && _s.vibrate !== "false" && _s.vibrate !== 0 && navigator.vibrate) navigator.vibrate(15); } catch (e) {}
      /* sfx 熄/voice:false 唔出聲（唔打斷緊播嘅聲） */
      if (!sfxOn() || opts.voice === false) return Promise.resolve();
      var session = startPlay();
      var work;
      if (window.HK_JUDGE_AUDIO !== false && window.HKJudge.useAudio && judgeLang() !== "yue") {
        work = playFile(linePath(id), text, session); /* 普/英錄音，播唔到 fallback 同語言 TTS */
      } else if (window.HK_JUDGE_AUDIO !== false && window.HKJudge.useAudio) {
        work = loadYueKeys([id]).then(function (a) {
          if (!isCurrentPlay(session)) return; /* 載入期間被新一句打斷，唔好播舊句 */
          if (a && a[id]) return playKeys([id], text, session);
          return playFile(linePath(id), text, session);
        });
      } else {
        work = tts(text, session);
      }
      return trackPlay(session, work);
    },
    /* 動態法官句（座位號等）：粵語錄音碎片拼接，唔用裝置 TTS。
       回傳 Promise，拼接段段播完先 resolve；無錄音/無聲即 resolve。 */
    speakText: function (text) {
      if (!sfxOn() || !text || typeof text !== "string") return Promise.resolve(); /* ninefix59-B 錯型文字 */
      var lang = judgeLang();
      if (lang !== "yue") {
        /* 普/英動態句：先播內嵌錄音片段拼接（judge-audio-dyn.js，
           唔靠裝置有冇普/英 voice），載入/播放失敗先 fallback TTS */
        var t = null, mm, dkeys = null;
        if (/輪到你發言/.test(text)) { dkeys = ["your_turn"]; t = lang === "en" ? "It's your turn to speak." : "现在轮到你发言。"; }
        else if (/平安日|平安夜/.test(text)) { dkeys = ["peace_day"]; t = lang === "en" ? "Last night was peaceful. No one died." : "昨晚是平安夜，无人倒牌。"; }
        else if (/平票.*無人當選|平票.*冇人當選/.test(text)) { dkeys = ["sheriff_tie"]; t = lang === "en" ? "Tie vote. No sheriff is elected." : "平票，无人当选警长。"; }
        else if (/正在行動|行動緊/.test(text)) { dkeys = ["role_acting"]; t = lang === "en" ? "Please wait. A role is taking action." : "请等待，角色正在行动。"; }
        else if ((mm = text.match(/(獵人|狼王)開槍帶走\s*(\d+)號/)) && +mm[2] >= 1 && +mm[2] <= 12) { dkeys = [(mm[1] === "獵人" ? "hunter_shot_prefix" : "wolfking_shot_prefix"), "seat" + (+mm[2])]; /* ninefix61-B: 座位只准1-12，唔好載 seat999999 碎片+全檔fallback */ t = lang === "en" ? "The " + (mm[1] === "獵人" ? "Hunter" : "Wolf King") + " shoots player " + mm[2] + "." : (mm[1] === "獵人" ? "猎人" : "狼王") + "开枪带走" + mm[2] + "号。"; }
        else if ((mm = text.match(/(\d+)號放逐出局/)) && +mm[1] >= 1 && +mm[1] <= 12) { dkeys = ["seat" + (+mm[1]), "exile_suffix"]; /* ninefix61-B */ t = lang === "en" ? "Player " + mm[1] + " is exiled." : mm[1] + "号被放逐出局。"; }
        if (!t) return Promise.resolve();
        var sess2 = startPlay();
        var dwork = loadDynKeys(lang, dkeys).then(function (map) {
          if (!isCurrentPlay(sess2)) return;
          if (map && dkeys.every(function (k) { return map[k]; }))
            return playKeys(dkeys, t, sess2, map);
          return tts(t, sess2);
        });
        return trackPlay(sess2, dwork);
      }
      var keys = null, m;
      if (/輪到你發言/.test(text)) keys = ["your_turn"];
      else if (/平安日/.test(text)) keys = ["peace_day"];
      else if (/平票.*無人當選|平票.*冇人當選/.test(text)) keys = ["sheriff_tie"];
      else if (/正在行動|行動緊/.test(text)) keys = ["role_acting"];
      else if ((m = text.match(/(獵人|狼王)開槍帶走\s*(\d+)號/)) && +m[2] >= 1 && +m[2] <= 12) keys = [(m[1] === "獵人" ? "hunter_shot_prefix" : "wolfking_shot_prefix"), "seat" + (+m[2])]; /* ninefix61-B */
      else if ((m = text.match(/(\d+)號放逐出局/)) && +m[1] >= 1 && +m[1] <= 12) keys = ["seat" + (+m[1]), "exile_suffix"]; /* ninefix61-B */
      if (!keys) return Promise.resolve(); /* 粵語模式冇錄音嘅動態句唔出聲 */
      var session = startPlay();
      var work = loadYueKeys(keys).then(function (a) {
        if (!isCurrentPlay(session) || !a) return;
        return playKeys(keys, "", session);
      });
      return trackPlay(session, work);
    },
    /* 當前播放 Promise；無播放即 resolve。夜晚步驟 advance 前等佢，唔腰斬語音 */
    whenDone: function () { return currentPlay ? currentPlay.promise : Promise.resolve(); },
    hide: function () { var b = document.getElementById("hk-judge-line"); if (b) b.remove(); }
  };
  /* 測試加速切換：緊播嘅法官錄音即時改倍速 */
  window.addEventListener("hk-speed", function () {
    try { if (audioEl) audioEl.playbackRate = window.HKTime ? HKTime.voiceRate() : 1; } catch (e) {}
  });
  /* 其他分頁轉語言：即停舊語言播放（UI 經 storage 事件同步重畫） */
  window.addEventListener("storage", function (e) {
    if (e.key === "hk-judge-lang" && currentPlay) finishPlay(currentPlay, true);
  });
  /* ninefix9：移除入頁 idle 全載 936KB 法官錄音，改播句時逐句懶載（loadYueKeys） */
})();
