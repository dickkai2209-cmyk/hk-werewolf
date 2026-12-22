/* ============================================================================
   HK狼人殺 — 本機狀態 hk-state.js (2026-12-13, Group B social/economy)
   誠實本機版：未連伺服器，所有進度只存呢部機 localStorage。
   零狀態：新號水晶/幣/迴避卡 0、戰績 0、好友 0、未入公會。
   測試版預設全開放（tester.js OPEN_ALL_BUILD；設定熄掣/?tester=0 記住
   hk-tester-optout 預覽零狀態）：錢包/好友/郵件/公會/任務領取用 -tester
   後綴 key，唔污染新號；熄全開放即還原零狀態。指定身份/加速 tools
   只限 ?tester=1，唔影響呢度嘅全開放判斷。
   錢包 key 沿用既有：hk-crystals(/-tester, gacha) · hk-coins (tutorial)
   · hk-dodge-cards (tutorial)。頂欄膠囊由 paint() 畫真餘額。
   其他組可 call：HKState.recordGame({win,faction,mvp,board,role})
   HKState.bump('games12'|'voteWolf'|'mvp'|'dispatch'|'donate'|'seerWolf')
   HKState.grant({crystals,coins,dodge,items:{名:數},owned:[名],titles:[名]})
   ============================================================================ */
(function () {
  "use strict";
  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function setLs(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  /* ninefix25: 錯型 JSON（舊版/雲同步寫壞型別）唔好令成頁死：預設係陣列要陣列、預設係物件要物件，唔啱型用返預設 */
  function load(k, d) { try { var v = JSON.parse(ls(k)); if (v === null || v === undefined) return d;
    if (Array.isArray(d)) return Array.isArray(v) ? v : d;
    if (d && typeof d === "object") return (v && typeof v === "object" && !Array.isArray(v)) ? v : d;
    return v; } catch (e) { return d; } }
  function save(k, v) { setLs(k, JSON.stringify(v)); }
  function tester() {
    /* tester() 喺呢度代表「全開放」，唔係指定身份/加速 tools。 */
    if (typeof window.HK_OPEN_ALL === "boolean") return window.HK_OPEN_ALL;
    if (typeof window.HK_TESTER === "boolean") return window.HK_TESTER;
    try {
      var param = new URLSearchParams(location.search).get("tester");
      if (param === "1") return true;
      if (param === "0") return false;
      try { return localStorage.getItem("hk-tester-optout") !== "1"; } catch (e) { return true; }
    } catch (e) { return true; }
  }
  function skey(base) { return tester() ? base + "-tester" : base; }
  /* ninefix47-B: 剝走 bidi/RTL 控制字元（U+061C、U+200E/200F、U+202A-202E、U+2066-2069），防名字/稱號顯示混淆；ZWJ/ZWNJ 唔剝（emoji 家庭圖/正常文字要用）。esc() 一併剝，其他玩家名經 innerHTML 顯示都唔帶控制字元。 */
  function cleanName(s) { return String(s == null ? "" : s).replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, ""); }
  function esc(s) { return cleanName(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function fmt(n) { /* ninefix61-B: Infinity/巨額唔好出 ∞/31位數撐爆版面（顯示封頂，餘額本身不變） */
    var v = Number(n || 0); if (!isFinite(v)) v = v > 0 ? 999999999 : 0;
    v = Math.max(-999999999, Math.min(999999999, v));
    return v.toLocaleString("en-US"); }
  function today() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function weekKey() {
    var d = new Date(); var day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  /* ---------- 錢包 ---------- */
  var WALLET = {
    crystals: { key: function () { return skey("hk-crystals"); }, def: function () { return tester() ? 99999 : 0; }, label: "水晶" },
    coins: { key: function () { return skey("hk-coins"); }, def: function () { return tester() ? 99999 : 0; }, label: "幣" },
    dodge: { key: function () { return skey("hk-dodge-cards"); }, def: function () { return tester() ? 99 : 0; }, label: "迴避卡" }
  };
  function balCap(cur) { return cur === "dodge" ? 9999 : 999999; } /* ninefix53-B: 錢包 cap 同其他頁一致 */
  function bal(cur) {
    var w = Object.prototype.hasOwnProperty.call(WALLET, cur) ? WALLET[cur] : null; /* ninefix61-B: 原型幣種唔好拎 function throw */
    if (!w) return 0;
    var v = ls(w.key()); if (v === null) return w.def();
    var n = parseInt(v, 10); return isNaN(n) ? w.def() : Math.min(balCap(cur), Math.max(0, n));
  }
  function setBal(cur, n) {
    if (!Object.prototype.hasOwnProperty.call(WALLET, cur)) return; /* ninefix61-B */
    n = Math.round(Number(n)); if (!isFinite(n)) n = 0;
    setLs(WALLET[cur].key(), String(Math.min(balCap(cur), Math.max(0, n))));
  }
  function wallet() { return { crystals: bal("crystals"), coins: bal("coins"), dodge: bal("dodge") }; }
  function items() { return load(skey("hk-items"), {}); }
  function grant(r) {
    r = r || {}; var parts = [];
    ["crystals", "coins", "dodge"].forEach(function (cur) {
      var amt = Math.round(Number(r[cur]));
      if (isFinite(amt) && amt > 0) { setBal(cur, bal(cur) + amt); parts.push(WALLET[cur].label + " +" + fmt(amt)); }
    });
    if (r.items && typeof r.items === "object" && !Array.isArray(r.items)) {
      var it = items();
      Object.keys(r.items).slice(0, 50).forEach(function (name) { /* ninefix61-B: 巨量物品名封頂 */
        name = String(name).slice(0, 60);
        /* ninefix54-B: __proto__ 等 key 寫唔入又扮派咗，跳過 */
        if (name === "__proto__" || name === "constructor" || name === "prototype") return;
        var cnt = Math.round(Number(r.items[name]));
        if (!isFinite(cnt) || cnt <= 0) return;
        it[name] = Math.min(9999, Math.max(0, Math.round(Number(it[name]) || 0)) + Math.min(9999, cnt)); /* ninefix53-B */
        parts.push(name + " ×" + cnt);
      });
      save(skey("hk-items"), it);
    }
    if (Array.isArray(r.owned) && r.owned.length) { /* ninefix54-C: 只收字串陣列 */
      var owned = load(skey("hk-owned-extra"), []);
      r.owned.slice(0, 100).forEach(function (n) { if (typeof n !== "string" || !n) return; n = n.slice(0, 60); /* ninefix61-B */ if (owned.indexOf(n) === -1) owned.push(n); parts.push("造型「" + n + "」"); });
      save(skey("hk-owned-extra"), owned);
    }
    if (Array.isArray(r.titles) && r.titles.length) { /* ninefix54-C */
      var t = titles();
      r.titles.slice(0, 100).forEach(function (n) { if (typeof n !== "string" || !n) return; n = n.slice(0, 60); /* ninefix61-B */ if (t.indexOf(n) === -1) t.push(n); parts.push("稱號「" + n + "」"); });
      save(skey("hk-titles"), t);
    }
    paint();
    return parts.join("、");
  }
  function spend(cost) {
    cost = cost || {};
    var clean = {};
    for (var cur in cost) {
      var amt = Math.round(Number(cost[cur]));
      if (!Object.prototype.hasOwnProperty.call(WALLET, cur) || !isFinite(amt) || amt < 0) return false; /* ninefix61-B: spend 原型幣種唔好 throw */
      if (amt > 0) clean[cur] = amt;
    }
    for (var c1 in clean) if (bal(c1) < clean[c1]) return false;
    for (var c2 in clean) setBal(c2, bal(c2) - clean[c2]);
    paint(); return true;
  }

  /* ---------- 個人檔案（名字/稱號，全站） ---------- */
  /* 信譽分同一來源（2026-12-18 第十三批C）：全部讀 hk-reputation，
     預設 100（正式零狀態信譽 100，launch-pack 口徑）；舊預設 99 同
     寫死 99 佔位已統一，唔再 99／100／0 三個講法。 */
  function reputation() {
    var v = parseInt(ls("hk-reputation"), 10);
    return isNaN(v) ? 100 : Math.max(0, Math.min(100, v));
  }
  function profile() {
    var p = load("hk-profile", {});
    /* ninefix27: 名/稱號錯型（物件/陣列）唔好全站顯示 [object Object] */
    /* ninefix28: 讀取同 setProfile 同一上限（名12/稱號10字，雲同步/舊存檔超長
       唔好撐爆個人檔案版面）；用 Array.from 截，唔切斷 emoji 代理對 */
    var rawName = (typeof p.name === "string") ? cleanName(p.name).trim() : "";
    var nm = rawName ? Array.from(rawName).slice(0, 12).join("")
      : (typeof p.name === "number" && isFinite(p.name)) ? String(p.name) : "阿傑";
    var ti = (typeof p.title === "string") ? Array.from(cleanName(p.title).trim()).slice(0, 10).join("")
      : (typeof p.title === "number" && isFinite(p.title)) ? String(p.title) : "";
    return { name: nm, title: ti, id: "882041" };
  }
  function setProfile(name, title) {
    /* ninefix53-B: 用 Array.from 截，同 profile() 讀取一致，唔切斷 emoji 代理對 */
    name = Array.from(cleanName(name).trim()).slice(0, 12).join("") || "阿傑";
    title = Array.from(cleanName(title).trim()).slice(0, 10).join("");
    save("hk-profile", { name: name, title: title });
    paint();
    return profile();
  }
  function titles() {
    /* ninefix27: 稱號清單只留字串，錯型條目唔好出 [object Object] chip */
    /* ninefix53-B: 去重+去空+上限，唔好重複 chip 撐爆個人檔案頁 */
    var all = [];
    load("hk-titles", []).forEach(function (n) {
      if (typeof n === "string" && n) n = n.slice(0, 30); /* ninefix61-B: 巨長稱號唔好撐爆檔案頁 */
      if (typeof n === "string" && n && all.indexOf(n) === -1 && all.length < 100) all.push(n);
    });
    if (tester()) load("hk-titles-tester", []).forEach(function (n) { if (typeof n !== "string" || !n) return; n = n.slice(0, 30); /* ninefix61-B */
      if (all.indexOf(n) === -1 && all.length < 100) all.push(n); });
    return all;
  }

  /* ---------- 戰績 / 任務計數 ---------- */
  function blankPeriod(stampKey, stamp) {
    var o = { games: 0, games12: 0, voteWolf: 0, mvp: 0, dispatch: 0, donate: 0, guildGames: 0 };
    o[stampKey] = stamp; return o;
  }
  function gameHistory() {
    var list = load("hk-game-result-history", []);
    if (!Array.isArray(list)) return [];
    /* ninefix53-B: players 要真 array、條目要物件，null/字串 players 唔好令 profile 成頁死 */
    return list.slice(0, 100).filter(function (r) { return r && typeof r === "object" && !Array.isArray(r) && Array.isArray(r.players); }) /* ninefix61-B: 巨量歷史封頂（真記錄本身封20局） */
      .map(function (r) {
        var copy = {}; for (var k in r) copy[k] = r[k];
        copy.players = r.players.slice(0, 24).filter(function (x) { return x && typeof x === "object" && !Array.isArray(x); }); /* ninefix61-B */
        return copy;
      }).filter(function (r) { return r.players.length; });
  }
  function isMvp(r) { /* ninefix53-B: 兩邊都要有座位先計 MVP，唔好 undefined===undefined 誤計 */
    return r.mvpSeat != null && r.mvpSeat !== "" && r.mySeat != null && r.mySeat !== "" &&
      String(r.mvpSeat) === String(r.mySeat);
  }
  function histText(v, dflt) {
    if (typeof v === "string" && v) return v.slice(0, 40);
    if (typeof v === "number" && isFinite(v)) return String(v);
    return dflt || "";
  }
  function stats() {
    var s = load("hk-stats", {});
    var base = { games: 0, wins: 0, mvp: 0, streak: 0, bestStreak: 0, goodGames: 0, goodWins: 0,
      wolfGames: 0, wolfWins: 0, advGames: 0, advWins: 0, seerWolf: 0, witchSavePoison: 0,
      dispatch: 0, ladder: 0, history: [] };
    for (var k in base) if (s[k] === undefined) s[k] = base[k];
    if (!s.daily || typeof s.daily !== "object" || Array.isArray(s.daily) || s.daily.date !== today()) s.daily = blankPeriod("date", today());
    if (!s.weekly || typeof s.weekly !== "object" || Array.isArray(s.weekly) || s.weekly.week !== weekKey()) s.weekly = blankPeriod("week", weekKey());
    /* ninefix49-C: 計數器錯型/負數/超大值消毒做非負整數，唔好字串 "999" 當達標、
       bump 亦唔會字串串接（"999"+1） */
    var cleanCount = function (v) { var n = (typeof v === "number") ? Math.floor(v) : 0; return isFinite(n) && n > 0 ? Math.min(n, 999999) : 0; };
    ["games","games12","voteWolf","mvp","dispatch","donate","guildGames"].forEach(function (k) {
      s.daily[k] = cleanCount(s.daily[k]); s.weekly[k] = cleanCount(s.weekly[k]); });
    s.seerWolf = cleanCount(s.seerWolf); s.witchSavePoison = cleanCount(s.witchSavePoison);
    s.dispatch = cleanCount(s.dispatch);
    /* 總戰績由真對局歷史 hk-game-result-history（Group D 結算寫入）推導，
       同 profile-change 一致；無歷史就全 0。 */
    var hist = gameHistory();
    s.games = hist.length; s.wins = 0; s.mvp = 0; s.goodGames = 0; s.goodWins = 0;
    s.wolfGames = 0; s.wolfWins = 0; s.advGames = 0; s.advWins = 0; s.ladder = 0;
    s.streak = 0; s.bestStreak = 0;
    var chrono = hist.slice().reverse();
    chrono.forEach(function (r) {
      var me = r.players.filter(function (x) { return x.isMe; })[0] || {};
      var wolf = me.faction === "wolf";
      var mvp = isMvp(r);
      if (r.myWin) s.wins++;
      if (mvp) s.mvp++;
      if (wolf) { s.wolfGames++; if (r.myWin) s.wolfWins++; }
      else { s.goodGames++; if (r.myWin) s.goodWins++; }
      if (r.players.length === 12) { s.advGames++; if (r.myWin) s.advWins++; }
      s.streak = r.myWin ? s.streak + 1 : 0;
      if (s.streak > s.bestStreak) s.bestStreak = s.streak;
      s.ladder = Math.max(0, s.ladder + (r.myWin ? 25 : -10) + (mvp ? 10 : 0));
    });
    s.history = hist.map(function (r) {
      var me = r.players.filter(function (x) { return x.isMe; })[0] || {};
      var ts = (typeof r.ts === "number" && isFinite(r.ts) && r.ts > 0) ? r.ts : null;
      var d = ts ? new Date(ts) : null;
      return { date: (d && !isNaN(d.getTime()))
          ? d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0")
          : "—", /* ninefix53-B: 壞 ts 唔好出 NaN-NaN-NaN */
        board: histText(r.boardName, "") || histText(r.board, "") || "對局",
        role: histText(r.myRole, "") || histText(me.role, ""),
        win: !!r.myWin, mvp: isMvp(r), faction: me.faction || "good" };
    });
    return s;
  }
  function saveStats(s) {
    /* 只存計數器，總戰績唔存（由對局歷史推導，避免雙計） */
    save("hk-stats", { seerWolf: s.seerWolf || 0, witchSavePoison: s.witchSavePoison || 0,
      dispatch: s.dispatch || 0, daily: s.daily, weekly: s.weekly });
  }
  function bump(counter, n) {
    /* ninefix54-B: counter 白名單，原型名唔好入計數器 */
    if (["games","games12","voteWolf","mvp","dispatch","donate","guildGames",
         "seerWolf","witchSavePoison"].indexOf(counter) === -1) return stats();
    n = Math.floor(Number(n)); if (!isFinite(n) || n === 0) n = 1; /* ninefix53-B: NaN/巨額增量消毒 */
    n = Math.max(-9999, Math.min(9999, n));
    var s = stats();
    if (s.daily[counter] !== undefined) s.daily[counter] += n;
    if (s.weekly[counter] !== undefined) s.weekly[counter] += n;
    if (counter === "dispatch") s.dispatch += n;
    if (counter === "seerWolf") s.seerWolf += n;
    if (counter === "witchSavePoison") s.witchSavePoison += n;
    saveStats(s); return stats();
  }
  function recordGame(rec) {
    rec = rec || {};
    var players = [];
    var n = Math.floor(Number(rec.players)); /* ninefix53-B: 人數夾 1–12，巨額唔好 loop 死頁 */
    if (!isFinite(n) || n < 1) n = 12; n = Math.min(12, n);
    for (var i = 1; i <= n; i++) players.push({ seat: i, name: i === 1 ? profile().name : "玩家" + i,
      role: i === 1 ? (rec.role || "") : "", faction: i === 1 ? (rec.faction || "good") : "good",
      alive: true, isMe: i === 1 });
    var hist = gameHistory();
    hist.unshift({ id: "hkstate-" + Date.now() + "-" + Math.floor(Math.random() * 9999),
      ts: Date.now(), board: rec.board || "對局", boardName: rec.board || "對局",
      winner: rec.win ? (rec.faction || "good") : (rec.faction === "wolf" ? "good" : "wolf"),
      myRole: rec.role || "", mySeat: 1, myWin: !!rec.win,
      mvpSeat: rec.mvp ? 1 : 0, players: players });
    save("hk-game-result-history", hist.slice(0, 20));
    var s = stats();
    s.daily.games++; s.weekly.games++;
    if (n === 12 || rec.advanced) { s.daily.games12++; s.weekly.games12++; }
    if (rec.mvp) { s.daily.mvp++; s.weekly.mvp++; }
    saveStats(s); return stats();
  }

  /* ---------- 設定（persist + apply） ---------- */
  var SET_DEF = { music: true, sfx: true, judgeVoice: true, vibrate: true, denoise: true, peek: true, stt: true, notify: true, musicVol: 70 };
  function settings() {
    var s = load("hk-settings", {}), out = {};
    /* ninefix53-B: 設定錯型消毒——布林只收 boolean（字串 "false" 唔好當開）、
       音量夾 0–100 整數（巨額唔好入 CSS var/滑桿） */
    for (var k in SET_DEF) {
      if (k === "musicVol") {
        var vn = Number(s[k]);
        var v = (s[k] !== undefined && s[k] !== null && s[k] !== "" && isFinite(vn)) ? Math.round(vn) : SET_DEF[k];
        out[k] = Math.max(0, Math.min(100, v));
      } else if (typeof s[k] === "boolean") out[k] = s[k];
      else if (s[k] === "false" || s[k] === 0) out[k] = false; /* 字串/數字型保留用戶意圖 */
      else if (s[k] === "true" || s[k] === 1) out[k] = true;
      else out[k] = SET_DEF[k];
    }
    return out;
  }
  function setSetting(k, v) {
    var s = settings();
    if (!(k in SET_DEF)) return s; /* ninefix53-B: 未知設定 key 唔好寫入存檔 */
    s[k] = v; s = (function () { var t = {}; for (var kk in SET_DEF) t[kk] = s[kk]; return t; })();
    save("hk-settings", s); applySettings(); return settings();
  }
  function applySettings() {
    var s = settings(), h = document.documentElement;
    h.setAttribute("data-hk-music", s.music ? "1" : "0");
    h.setAttribute("data-hk-sfx", s.sfx ? "1" : "0");
    h.setAttribute("data-hk-judge-voice", s.judgeVoice ? "1" : "0");
    h.setAttribute("data-hk-vibrate", s.vibrate ? "1" : "0");
    h.setAttribute("data-hk-peek", s.peek ? "1" : "0");
    h.setAttribute("data-hk-notify", s.notify ? "1" : "0");
    h.setAttribute("data-hk-denoise", s.denoise ? "1" : "0");
    h.setAttribute("data-hk-stt", s.stt ? "1" : "0");
    h.style.setProperty("--hk-music-vol", String((s.musicVol || 0) / 100));
    /* 只控制背景音樂 audio；真人語音 <audio data-hk-voice-seat> 唔可以俾
       音樂開關 mute／壓到 musicVol，否則熄音樂會聽唔到其他玩家講嘢
       （2026-12-15 語音測試實測） */
    document.querySelectorAll("audio:not([data-hk-voice-seat])").forEach(function (a) {
      a.muted = !s.music; a.volume = Math.min(1, Math.max(0, (s.musicVol || 0) / 100));
    });
    /* 通知 voice-extras.js 背景音樂即時跟開關/音量（合成 BGM，唔經 audio 元素） */
    try { window.dispatchEvent(new CustomEvent("hk-settings", { detail: s })); } catch (e) {}
    return s;
  }
  function vibrate(pattern) {
    if (!settings().vibrate || !navigator.vibrate) return false;
    try { return navigator.vibrate(pattern || 15); } catch (e) { return false; }
  }
  /* 身份卡已改撳開彈窗，唔再有長按偷窺攔截。 */

  /* ---------- 郵件（本機） ---------- */
  function mailKey() { return skey("hk-mail"); }
  function mails() {
    var list = load(mailKey(), null);
    if (!Array.isArray(list)) { /* ninefix25: 郵箱存檔錯型當新郵箱重建，唔好 list.filter 死頁 */
      list = [
        { id: "welcome", from: "HK狼人殺系統", title: "歡迎來到維港狼夜",
          body: "歡迎加入 HK狼人殺！呢度係你嘅系統郵箱，活動獎勵同公告會寄到呢度。附件係新手見面禮，撳「領取附件」即入帳。",
          attach: { coins: 100 }, read: false, claimed: false, ts: Date.now() },
        { id: "local-note", from: "HK狼人殺系統", title: "本機演示說明",
          body: "目前版本未連伺服器：好友、公會、排行入面嘅其他玩家係本機演示資料，你自己嘅進度（任務、郵件、好友、公會、設定）會存喺呢部機，唔會上傳。",
          attach: null, read: false, claimed: false, ts: Date.now() - 1000 }
      ];
      save(mailKey(), list);
    }
    /* ninefix27: 郵件條目錯型（null/數字/缺欄，舊版/雲同步）唔好死頁/出 NaN 日期：
       只留物件條目，欄位逐個正規化；附件只留物件（領取邏輯再逐幣種計） */
    var seenIds = Object.create(null); /* ninefix54-B: id=__proto__ 都要去重 */
    return list.slice(0, 200).filter(function (m) { return m && typeof m === "object" && !Array.isArray(m); }) /* ninefix61-B: 巨量郵箱封頂，唔好成頁凍 */
      .map(function (m, idx) {
        var at = null;
        if (m.attach && typeof m.attach === "object" && !Array.isArray(m.attach)) {
          at = {};
          ["crystals", "coins", "dodge"].forEach(function (c) {
            var v = m.attach[c];
            if (typeof v === "number" && isFinite(v) && v > 0) at[c] = Math.min(999999, Math.floor(v)); /* ninefix50-C: 附件金額 cap，防錯檔巨額入帳 */
          });
          if (m.attach.items && typeof m.attach.items === "object" && !Array.isArray(m.attach.items)) {
            at.items = {};
            Object.keys(m.attach.items).slice(0, 20).forEach(function (n) { /* ninefix61-B */
              var v = m.attach.items[n];
              if (typeof v === "number" && isFinite(v) && v > 0) at.items[String(n).slice(0, 60)] = Math.min(999999, Math.floor(v)); /* ninefix61-B */
            });
            if (!Object.keys(at.items).length) delete at.items;
          }
          ["owned", "titles"].forEach(function (c) {
            if (Array.isArray(m.attach[c])) {
              var arr = m.attach[c].slice(0, 20).filter(function (n) { return typeof n === "string"; }).map(function (n) { return n.slice(0, 60); }); /* ninefix61-B */
              if (arr.length) at[c] = arr;
            }
          });
          if (!Object.keys(at).length) at = null;
        }
        return {
          id: (function () { /* ninefix50-C: 重複 id 加後綴，唔好開錯信/刪晒兩封 */
            var base = (typeof m.id === "string" && m.id) ? m.id.slice(0, 128) : "m-legacy-" + idx; /* ninefix61-B */
            var id = base, k = 2;
            while (seenIds[id]) { id = base + "-" + k; k++; }
            seenIds[id] = 1; return id;
          })(),
          from: (typeof m.from === "string" && m.from) ? m.from.slice(0, 60) : "HK狼人殺系統", /* ninefix61-B: 巨長欄位封頂 */
          title: (typeof m.title === "string") ? m.title.slice(0, 120) : "",
          body: (typeof m.body === "string") ? m.body.slice(0, 2000) : "",
          attach: at,
          read: !!m.read, claimed: !!m.claimed,
          ts: (typeof m.ts === "number" && isFinite(m.ts) && m.ts > 0) ? m.ts : Date.now()
        };
      });
  }
  function saveMails(list) { save(mailKey(), Array.isArray(list) ? list.slice(0, 200) : list); paint(); } /* ninefix61-B */
  function addMail(title, body, attach) {
    var list = mails();
    list.unshift({ id: "m" + Date.now() + Math.floor(Math.random() * 999), from: "HK狼人殺系統", /* ninefix61-B: addMail 錯型/巨長消毒 */
      title: (typeof title === "string" ? title.slice(0, 120) : ""),
      body: (typeof body === "string" ? body.slice(0, 2000) : ""),
      attach: (attach && typeof attach === "object" && !Array.isArray(attach)) ? attach : null, read: false, claimed: false, ts: Date.now() });
    saveMails(list);
  }
  function unreadMail() { return mails().filter(function (m) { return !m.read; }).length; }

  /* ---------- 本機演示玩家 / 公會（誠實標示，唔扮真人） ---------- */
  var DEMO_PLAYERS = [
    { id: "100231", name: "小琳", lv: 24, av: "assets/crops/avatar10-02.webp", status: "gaming", statusText: "遊戲中", line: "房間 #8520 遊戲中", room: "8520", score: 2810, winRate: 58, games: 312 },
    { id: "100318", name: "阿軒", lv: 19, av: "assets/crops/avatar10-01.webp", status: "online", statusText: "在線中", line: "在線中", score: 2540, winRate: 54, games: 268, guild: "維港狼影會" },
    { id: "100402", name: "Kiki", lv: 15, av: "assets/crops/avatar10-06.webp", status: "online", statusText: "在線中", line: "在線中", score: 2490, winRate: 52, games: 201, guild: "月夜獵手團" },
    { id: "100517", name: "大雄", lv: 31, av: "assets/crops/avatar10-07.webp", status: "ready", statusText: "準備中", line: "房間 #2408 準備中", room: "2408", score: 2690, winRate: 56, games: 405 },
    { id: "100629", name: "Shadow", lv: 12, av: "assets/crops/avatar10-09.webp", status: "off", statusText: "2小時前在線", line: "2小時前在線", score: 2410, winRate: 49, games: 156, guild: "尖沙咀狼人殺" },
    { id: "100744", name: "小夜", lv: 20, av: "assets/crops/avatar10-04.webp", status: "online", statusText: "在線中", line: "在線中", score: 2360, winRate: 51, games: 230 },
    { id: "100001", name: "夜神K", lv: 38, av: "assets/crops/avatar10-10.webp", status: "online", statusText: "在線中", line: "在線中", score: 2980, winRate: 63, games: 520, guild: "維港狼影會" },
    { id: "100855", name: "月影", lv: 17, av: "assets/crops/avatar10-03.webp", status: "online", statusText: "在線中", line: "在線中", score: 2210, winRate: 50, games: 180 },
    { id: "100902", name: "菜菜", lv: 9, av: "assets/crops/avatar10-05.webp", status: "online", statusText: "在線中", line: "在線中", score: 1980, winRate: 46, games: 97 }
  ];
  var PRESET_GUILDS = [
    { id: "g-victoria", name: "維港狼影會", lv: 5, members: 28, cap: 40, note: "需審核", mode: "apply", activity: 4820, crest: "assets/crops/qaE-guild-crest-1.png", desc: "每晚 21:00 準時開 12 人進階局，歡迎組隊上分！" },
    { id: "g-moon", name: "月夜獵手團", lv: 4, members: 22, cap: 35, note: "自由加入", mode: "join", activity: 3610, crest: "assets/crops/qaE-guild-crest-2.png", desc: "輕鬆組隊，新手友善。" },
    { id: "g-tst", name: "尖沙咀狼人殺", lv: 6, members: 38, cap: 45, note: "12人進階", mode: "apply", activity: 5290, crest: "assets/crops/qaE-guild-crest-3.png", desc: "主打 12 人進階場，衝天梯。" },
    { id: "g-lion", name: "獅山守護者", lv: 3, members: 15, cap: 30, note: "自由加入", mode: "join", activity: 2140, crest: "assets/crops/qaE-guild-crest-4.png", desc: "週末局為主，氣氛輕鬆。" }
  ];


  /* ---------- 公會（本機） ---------- */
  function guildState() {
    var g = load(skey("hk-guild"), null);
    /* ninefix54-B/C: 公會存檔（B版較嚴：name/note/desc 截長、joined 時 role 回落會員）錯型（字串/陣列/欄位錯型）正規化，唔好 guild/ranking 成頁死 */
    if (g && (typeof g !== "object" || Array.isArray(g))) g = null;
    if (g) {
      var num = function (v) { var n = Math.floor(Number(v));
        return isFinite(n) && n > 0 ? Math.min(999999, n) : 0; };
      if (typeof g.joinedId !== "string") g.joinedId = "";
      if (!Array.isArray(g.applied)) g.applied = [];
      g.applied = g.applied.slice(0, 100).filter(function (x) { return typeof x === "string"; }).map(function (x) { return x.slice(0, 128); }); /* ninefix61-B: 巨量申請封頂 */
      if (!Array.isArray(g.custom)) g.custom = [];
      g.custom = g.custom.slice(0, 50).filter(function (x) { /* ninefix61-B: 巨量自建公會封頂 */
        return x && typeof x === "object" && !Array.isArray(x) &&
          typeof x.id === "string" && typeof x.name === "string"; })
        .map(function (x) {
          return { id: x.id.slice(0, 128), name: x.name.slice(0, 30), /* ninefix61-B */ lv: Math.max(1, num(x.lv) || 1),
            members: num(x.members) || 1, cap: num(x.cap) || 40,
            note: typeof x.note === "string" ? x.note.slice(0, 60) : "新公會",
            mode: x.mode === "join" ? "join" : "apply", activity: num(x.activity),
            custom: true,
            crest: (typeof x.crest === "string" && /^assets\//.test(x.crest))
              ? x.crest : "assets/crops/qaE-guild-crest-1.png",
            desc: typeof x.desc === "string" ? x.desc.slice(0, 120) : "" };
        });
      g.contribution = num(g.contribution);
      g.donated = num(g.donated);
      if (typeof g.checkin !== "string") g.checkin = "";
      if (!g.taskClaimed || typeof g.taskClaimed !== "object" || Array.isArray(g.taskClaimed))
        g.taskClaimed = {};
      if (typeof g.role !== "string") g.role = g.joinedId ? "會員" : "";
    }
    if (!g) {
      g = { joinedId: tester() ? "g-victoria" : "", contribution: 0, donated: 0,
        applied: [], custom: [], checkin: "", taskClaimed: {}, role: tester() ? "會員" : "" };
      /* 舊版 hk_custom_guilds 遷移 */
      var old = load("hk_custom_guilds", []);
      if (Array.isArray(old)) old.forEach(function (c) {
        if (!c || typeof c !== "object" || Array.isArray(c) || typeof c.name !== "string") return;
        g.custom.push({ id: "g-custom-" + c.name, name: c.name, lv: c.lv || 1,
          members: parseInt(c.members, 10) || 1, cap: 40, note: c.note || "新公會",
          mode: "apply", activity: 0, crest: c.crest || "assets/crops/qaE-guild-crest-1.png", desc: c.note || "" });
      });
      save(skey("hk-guild"), g);
    }
    return g;
  }
  function saveGuild(g) { save(skey("hk-guild"), g); }
  function allGuilds() {
    var g = guildState();
    return PRESET_GUILDS.concat(g.custom).map(function (x) {
      var y = {}; for (var k in x) y[k] = x[k];
      if (g.joinedId === y.id) { y.members = y.members + (y.custom ? 0 : 1); y.activity = y.activity + g.contribution; }
      return y;
    });
  }
  function myGuild() {
    var g = guildState(); if (!g.joinedId) return null;
    return allGuilds().filter(function (x) { return x.id === g.joinedId; })[0] || null;
  }
  function joinGuild(id, role) { /* ninefix61-B: 錯型 id/role 唔好寫入存檔 */
    var g = guildState();
    g.joinedId = (typeof id === "string" ? id.slice(0, 128) : "");
    g.role = (typeof role === "string" && role ? role.slice(0, 30) : "會員"); g.contribution = 0;
    g.applied = g.applied.filter(function (x) { return x !== id; });
    saveGuild(g); return g;
  }
  function leaveGuild() {
    var g = guildState();
    g.joinedId = ""; g.role = ""; g.contribution = 0; g.checkin = "";
    saveGuild(g); return g;
  }
  function createGuild(name, desc) {
    name = cleanName(name).trim().slice(0, 30); desc = cleanName(desc || "").slice(0, 120); /* ninefix61-B: 同 guildState 正規化上限一致 */
    var g = guildState();
    var guild = { id: "g-custom-" + Date.now(), name: name, lv: 1, members: 1, cap: 40,
      note: desc || "新公會", mode: "apply", activity: 0, custom: true,
      crest: "assets/crops/qaE-guild-crest-1.png", desc: desc || "" };
    g.custom.push(guild); saveGuild(g);
    joinGuild(guild.id, "會長");
    return guild;
  }


  /* ninefix7: 教學完成 key 跟模式分開（tutorial 寫 hk-tutorial-done[-tester]），
     舊版呢度只讀正式 key，全開放完成教學任務鏈永遠唔計。 */
  /* ---------- 任務可領取數（首頁紅徽真數，唔再寫死 3） ----------
     同 tasks.html TASKS 定義一致：達標未領先計；簽到格可領計 1
     （每日簽到任務簽到時自動入帳，唔重複計）。冇可領 = 0，紅徽隱藏。 */
  function taskClaimable() {
    try {
      var claimed = load(skey("hk-tasks-claimed"), {}) || {};
      var st = stats();
      var signin = load(skey("hk-signin"), null);
      if (!signin || typeof signin !== "object" || Array.isArray(signin) || !Array.isArray(signin.claimed))
        signin = { claimed: [], last: "" }; /* ninefix49-C: 簽到錯型唔好令紅徽計錯/死 */
      if (typeof signin.last !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(signin.last)) signin.last = "";
      else if (signin.last > today()) signin.last = today();
      var friends = load(skey("hk-friends"), null);
      var friendN = friends && friends.friends ? friends.friends.length : 0;
      var guild = load(skey("hk-guild"), null);
      var joined = !!(guild && guild.joinedId) || tester();
      var petN = tester() ? 18 : Math.min(18, (ls("hk-equipped-pet") ? 1 : 0) +
        (Array.isArray(load("hk-gachastar-owned", [])) ? load("hk-gachastar-owned", []).length : 0));
      var guide = 0;
      if (ls(skey("hk-tutorial-done"))) guide++;
      if (signin.claimed && signin.claimed.length) guide++;
      if (ls("hk-equipped-pet") || tester()) guide++;
      if (joined) guide++;
      if (friendN >= 1) guide++;
      if (mails().some(function (m) { return m.claimed; })) guide++;
      var prof = profile(); if (prof.name !== "阿傑" || prof.title) guide++;
      if ((load("hk-owned-extra", []) || []).length || tester()) guide++;
      var defs = [
        ["daily", today(), [null, [st.daily.games12,1], [st.daily.voteWolf||0,3], [st.daily.mvp,3]]],
        ["weekly", weekKey(), [[st.weekly.games12,10], [st.weekly.mvp,5], [st.weekly.guildGames||0,5], [st.weekly.dispatch,3]]],
        ["newbie", "once", [[ls(skey("hk-tutorial-done"))?1:0,1],
          [(ls("hk-equipped-pet")||tester())?1:0,1],
          [joined ? Math.min(3,friendN) : Math.min(2,friendN),3], [guide,8]]],
        ["achieve", "once", [[st.seerWolf,20], [st.witchSavePoison,1], [st.advWins,50], [petN,18]]]
      ];
      var n = 0;
      defs.forEach(function (d) {
        d[2].forEach(function (t, i) {
          if (t && t[0] >= t[1] && claimed[d[0] + "-" + i] !== d[1]) n++;
        });
      });
      if (signin.last !== today()) n++; /* 今日簽到格可領 */
      return n;
    } catch (e) { return 0; }
  }

  /* ---------- 全站繪製：頂欄餘額 / 名字 / 稱號 / 未讀郵件 ---------- */
  function paint() {
    var w = wallet(), p = profile();
    document.documentElement.setAttribute("data-hk-compact-pills",
      (w.crystals >= 100 || w.coins >= 100 || w.dodge >= 10) ? "1" : "0");
    /* ninefix28: 頂欄膠囊千萬級餘額縮寫（12,345,678 兩幣種已壓到設定圖示；
       <1000萬顯示逐字不變，唔改餘額本身/其他位置 fmt） */
    var fmtPill = function (n) {
      n = Math.max(0, Number(n) || 0);
      if (n < 10000000) return fmt(n);
      var v = n >= 1000000000 ? (n / 1000000000) : (n / 1000000);
      var s = (Math.floor(v * 10) / 10).toFixed(1).replace(/\.0$/, "");
      return s + (n >= 1000000000 ? "B" : "M");
    };
    document.querySelectorAll(".topbar .pill").forEach(function (pill) {
      var b = pill.querySelector("b"); if (!b) return;
      var t = pill.textContent || "";
      if (t.indexOf("水晶") !== -1) b.textContent = fmtPill(w.crystals);
      else if (t.indexOf("迴避卡") !== -1) b.textContent = fmtPill(w.dodge);
      else if (t.indexOf("幣") !== -1) b.textContent = fmtPill(w.coins);
    });
    /* ninefix28: 經驗負數（舊存檔/雲同步）唔好全站出 Lv.負數 */
    var _exp = 0; try { _exp = Math.max(0, parseInt(localStorage.getItem(skey("hk-exp")) || "0", 10) || 0); } catch (e) {}
    var _lv = Math.min(999, Math.floor(_exp / 500) + 1); /* ninefix58-B: 巨額 exp 顯示 cap，唔好 Lv.2000000000 撐爆頂欄（exp 本身不變） */
    document.querySelectorAll(".topbar .lv i").forEach(function (el) { el.textContent = "Lv." + _lv; });
    document.querySelectorAll("[data-hk-rep]").forEach(function (el) { el.textContent = String(reputation()); });
    document.querySelectorAll(".topbar .who .nm, [data-hk-name]").forEach(function (el) { el.textContent = p.name; });
    document.querySelectorAll(".topbar .who").forEach(function (el) { el.classList.toggle("hk-custom-name", p.name !== "阿傑"); });
    document.querySelectorAll("[data-hk-title]").forEach(function (el) {
      el.textContent = p.title ? "「" + p.title + "」" : "";
      el.style.display = p.title ? "" : "none";
    });
    var unread = 0;
    try { unread = unreadMail(); } catch (e) {}
    document.querySelectorAll('a.ic[href="mail.html"]').forEach(function (a) {
      var badge = a.querySelector(".hk-mail-badge");
      if (!unread) { if (badge) badge.remove(); return; }
      if (!badge) {
        badge = document.createElement("span"); badge.className = "hk-mail-badge";
        badge.style.cssText = "position:absolute;top:-4px;right:-6px;min-width:15px;height:15px;padding:0 3px;border-radius:999px;background:#c0392b;color:#fff;font-family:'Noto Serif TC','Noto Sans TC','PingFang HK','Microsoft JhengHei',serif;font-size:10px;font-weight:900;line-height:15px;text-align:center;pointer-events:none";
        a.style.position = "relative"; a.appendChild(badge);
      }
      badge.textContent = unread > 9 ? "9+" : String(unread);
    });
    var _tc = 0; try { _tc = taskClaimable(); } catch (e) {}
    document.querySelectorAll(".taskbtn-hp .bdg, .taskbtn .bdg").forEach(function (el) {
      el.textContent = _tc > 9 ? "9+" : String(_tc);
      el.style.display = _tc > 0 ? "" : "none";
    });
    applySettings();
  }

  window.HKState = {
    load: load, save: save, skey: skey, tester: tester, esc: esc, fmt: fmt,
    today: today, weekKey: weekKey,
    wallet: wallet, bal: bal, grant: grant, spend: spend, items: items,
    profile: profile, setProfile: setProfile, cleanName: cleanName, titles: titles, reputation: reputation,
    stats: stats, bump: bump, taskClaimable: taskClaimable, recordGame: recordGame,
    settings: settings, setSetting: setSetting, applySettings: applySettings, vibrate: vibrate,
    mails: mails, saveMails: saveMails, addMail: addMail, unreadMail: unreadMail,
    DEMO_PLAYERS: DEMO_PLAYERS, PRESET_GUILDS: PRESET_GUILDS, paint: paint,
    guildState: guildState, saveGuild: saveGuild, allGuilds: allGuilds, myGuild: myGuild,
    joinGuild: joinGuild, leaveGuild: leaveGuild, createGuild: createGuild
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", paint);
  else paint();
  /* ninefix26: 另一分頁改名/錢包/郵件，本頁頂欄即時重繪（之前名字要 reload 先更新） */
  window.addEventListener("storage", function (e) {
    if (!e.key || /^(hk-profile|hk-crystals|hk-coins|hk-dodge-cards|hk-exp|hk-reputation|hk-mail|hk-settings)/.test(e.key)) paint();
  });
})();
