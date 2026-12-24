/* HK狼人殺 — 真人房前台接線（2026-12-13）
   lobby/create/join/hall/night/day 共用：
   - 開房/跟房（6 位房號）經 HKServer 入真人房，支援板子先行真人房，
     未支援板子誠實回落本機 Bot 房（原流程不變）。
   - lobby 座位即時渲染真玩家（頭像/名字/準備/房主/斷線），
     空位標「空位·Bot填補」，開局後 Bot 座位標 Bot。
   - 語音：現有咪掣開/靜音，講緊座位發光，靜音座位顯示靜音標。
   - 夜晚/白天：server 事件面板（技能目標/發言過咪/放逐投票/結果），
     全部經 server，唔用本機 bot 引擎扮真人局。 */
(function () {
  "use strict";
  if (!window.HKServer) return;
  var params = new URLSearchParams(location.search);
  var page = (location.pathname.split("/").pop() || "").toLowerCase();
  /* 真人支援 40 板（ninefix63）：以 local-room.js 單一真源為準；night/day 未載
     local-room 時用同一份後備清單（改板要兩邊一齊改）。 */
  var SUPPORTED = (window.HKLocalRoom && HKLocalRoom.REAL_BOARDS)
    ? HKLocalRoom.REAL_BOARDS.slice()
    : ["6-rookie","8-standard","8-wolfking-guard","8-idiot-fun",
      "10-standard","10-wolfking-guard","12-standard","12-wolfking-guard",
      "12-gargoyle","12-nightmare-knight","12-crow","12-wolfking-dreamer",
      "12-wolfbeauty","12-white-wolf-king","8-fool","10-knight-dreamer",
      "10-fool","12-fool","12-bearking","12-black-market","12-magician",
      "12-nightmare","12-bloodmoon","12-wolflady","12-mechwolf",
      "12-masquerade","12-trickster",
      "12-doublemech","12-phantom","12-darknight","12-wolffamily",
      "12-narnia","12-supertrader","12-qin","10-cupids",
      "12-oz","12-bride","12-shadow","12-zombie","12-wolf-spirit"]; /* ninefix63 */
  /* 後備清單同 local-room.js REAL_BOARDS（40 板）同步；加板改嗰邊
     REAL_BOARDS_EXTRA 一行，呢度後備清單跟住補同一 id。 */
  var AVS = ["assets/crops/avatar10-01.webp","assets/crops/avatar10-02.webp",
    "assets/crops/avatar10-03.webp","assets/crops/avatar10-04.webp",
    "assets/crops/avatar10-05.webp","assets/crops/avatar10-06.webp",
    "assets/crops/avatar10-07.webp","assets/crops/avatar10-08.webp",
    "assets/crops/avatar10-09.webp","assets/crops/avatar10-10.webp","assets/crops/ajie-avatar-256.webp","assets/crops/avatar10-01.webp"]; /* fix-audit-2026-12-14-b */
  var state = null, myRole = null, prompt = null, voted = false, acted = false;
  var pendingJoinCode = ""; /* 等密碼重試嘅真人房號 */
  var speaking = {}, mutedMap = {};
  var currentSpeechSeat = 0, speechToken = 0, voiceEnsured = false;
  /* 警長狀態（第三批協議）：server room_state 帶就以佢為準，事件即時更新 */
  var sheriffSeat = 0, badgeSwallowed = false, sheriffCandidates = [];
  var mySignup = null, sheriffVoted = false, lastPhase = "";
  var magicianFirst = 0, giftItemSel = "查驗"; /* 第四批夜晚面板暫存 */
  var multiPicks = [], maskCheckSel = 0; /* 第五批：舞池/詭術多揀、假面兩段 */
  var mech2Sel = { identityIdx: null, form: "guard" }; /* 第六批：覺醒身份/幻影形態 */
  var isSpectator = false, spectateDelayMs = null; /* 第七批：觀戰延遲提示 */
  var phantomForm = "guard", monkShieldPicks = null; /* 第六批：幻影形態、聖僧兩段 */
  /* 第八批面板暫存：禮物/模式/多揀/兩段選擇（showPrompt keepSel 時保留） */
  var b8 = { gift: null, picks: [], mode: null, stage: 0,
    checkTarget: 0, swapFirst: 0, items: [] };
  var pendingEnter = null, pendingEnterDone = false;
  var wsFirstKnife = 0; /* ninefix63 火狼王第二刀：先揀第一刀再揀第二刀 */
  var seerResultSeenKey = ""; /* ninefix64 查驗結果 state resync 去重 */ /* 斷線重連後補入房動作 */

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "").replace(/[&<>"']/g, function (c) {
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
  /* ninefix56-B: server 事件中央消毒——數字欄只認有限整數（座位/日數等
     直入 panel innerHTML，字串 payload 會 XSS）、陣列欄只認陣列、
     step 只認 [a-z0-9_]。正常 server 數字/陣列完全唔受影響。 */
  function num56(v) { var n = Math.floor(+v); return isFinite(n) ? n : 0; }
  function arr56(v) { return Array.isArray(v) ? v : []; }
  /* ninefix56-C: players 防線——state 未經 normalize（錯型/null 行）都唔死渲染 */
  function rrPlayers() { return arr56(state && state.players).filter(function (p) {
    return p && typeof p === "object" && !Array.isArray(p); }); }
  function seatList56(v) {
    return arr56(v).map(function (x) { return num56(x && typeof x === "object" ? x.seat : x); })
      .filter(function (x) { return x >= 1 && x <= 24; });
  }
  var NUM_KEYS56 = ["seat", "target", "day", "exiled", "fromSeat", "toSeat",
    "sheriffSeat", "currentSpeaker", "wolfTarget", "lastDreamTarget",
    "lastCrowTarget", "lastCharmTarget", "lastFearTarget", "lastMaskCheck",
    "lastMechGuardTarget", "guardLast", "familyMate", "lastTarget",
    "lastSanction", "modelSeat", "burnedSeat", "whiteCatDelayed",
    "princeReversed", "princeImmune", "princeDeclined", "idiotFlipped",
    "giftSaved", "linkedExile", "trickSwappedFrom", "crowBonus",
    "loversDeath", "shooter", "fromSeat", "badgeFromSeat", "seconds",
    "attempt", "maxAttempts", "livesLeft", "size", "score"];
  var ARR_KEYS56 = ["deaths", "candidates", "seats", "roles", "wolfTeammates",
    "order", "swappedSeats", "learned", "gaze", "targets", "robotBlast",
    "checkedSeats", "usedSeats", "sheriffCandidates", "whiteSeats",
    "results", "log", "gifts", "items", "giftStock", "giftOptions"];
  function sanitizeEvent56(ev) {
    if (!ev || typeof ev !== "object" || Array.isArray(ev)) return null;
    NUM_KEYS56.forEach(function (k) {
      if (ev[k] !== undefined && ev[k] !== null) ev[k] = num56(ev[k]);
    });
    ARR_KEYS56.forEach(function (k) {
      if (ev[k] !== undefined && ev[k] !== null && !Array.isArray(ev[k])) ev[k] = [];
    });
    if (ev.step !== undefined)
      ev.step = /^[a-z0-9_]+$/.test(String(ev.step)) ? String(ev.step) : "unknown";
    if (ev.kind !== undefined && typeof ev.kind !== "string") ev.kind = "";
    if (ev.mvp !== undefined) { /* ninefix56-merge: mvp nested 消毒（C endPanel 守衛之外） */
      if (ev.mvp && typeof ev.mvp === "object" && !Array.isArray(ev.mvp)) {
        ev.mvp.seat = num56(ev.mvp.seat); ev.mvp.score = num56(ev.mvp.score);
        ev.mvp.name = typeof ev.mvp.name === "string" ? ev.mvp.name.slice(0, 40) : "";
      } else ev.mvp = null;
    }
    if (ev.type === "room_state") normalizeState56(ev);
    return ev;
  }
  function normalizeState56(st) {
    /* ninefix56-B: room_state 錯型（players 字串/null 行、size 2000）
       唔死座位圈、唔整 2000 個 DOM 凍結頁面 */
    var seen = {};
    st.players = arr56(st.players).filter(function (p) {
      return p && typeof p === "object" && !Array.isArray(p);
    }).filter(function (p) {
      p.seat = num56(p.seat);
      if (p.seat < 1 || p.seat > 24 || seen[p.seat]) return false;
      seen[p.seat] = 1;
      p.name = typeof p.name === "string" ? p.name.slice(0, 40) : ("玩家" + p.seat);
      if (typeof p.avatar !== "string") p.avatar = "";
      return true;
    });
    var sz = num56(st.size);
    st.size = (sz === 6 || sz === 8 || sz === 10 || sz === 12) ? sz
      : (st.players.length >= 6 && st.players.length <= 12 ? st.players.length : 12);
    if (!st.you || typeof st.you !== "object" || Array.isArray(st.you)) st.you = {};
    if (st.you.seat !== undefined) st.you.seat = num56(st.you.seat);
    st.day = Math.max(0, Math.min(99, num56(st.day)));
    st.code = typeof st.code === "string" ? st.code.slice(0, 16) : "";
    st.phase = typeof st.phase === "string" ? st.phase : "";
    st.board = typeof st.board === "string" ? st.board : "";
    st.roles = arr56(st.roles).filter(function (r) {
      return r && typeof r === "object" && !Array.isArray(r);
    }).map(function (r) {
      r.seat = num56(r.seat);
      r.name = typeof r.name === "string" ? r.name.slice(0, 40) : "";
      r.role = typeof r.role === "string" ? r.role.slice(0, 24) : "";
      return r;
    });
    st.log = arr56(st.log).filter(function (l) {
      return l && typeof l === "object" && !Array.isArray(l);
    }).map(function (l) {
      l.text = typeof l.text === "string" ? l.text.slice(0, 300) : "";
      return l;
    });
    if (st.mvp && typeof st.mvp === "object" && !Array.isArray(st.mvp)) {
      st.mvp.seat = num56(st.mvp.seat);
      st.mvp.score = num56(st.mvp.score);
      st.mvp.name = typeof st.mvp.name === "string" ? st.mvp.name.slice(0, 40) : "";
    } else if (st.mvp !== undefined) st.mvp = null;
    st.sheriffCandidates = seatList56(st.sheriffCandidates);
    if (st.currentSpeaker !== undefined) st.currentSpeaker = num56(st.currentSpeaker);
    return st;
  }
  function myName() {
    try { return localStorage.getItem("hk-player-name") || "阿傑"; } catch (e) { return "阿傑"; }
  }
  function myAvatarKey() {
    try { var v = localStorage.getItem("hk-avatar");
      if (v && /^a(0[1-9]|10)$/.test(v)) return v; } catch (e) {}
    return "ajie";
  }
  function avatarSrc(p) {
    if (p.avatar === "ajie") return "assets/crops/ajie-avatar-256.webp";
    if (p.avatar && /^a(0[1-9]|10)$/.test(p.avatar))
      return "assets/crops/avatar10-" + p.avatar.slice(1) + ".webp";
    return AVS[((num56(p.seat) - 1) % 12 + 12) % 12]; /* ninefix56-B */
  }
  function toast(msg) {
    var t = $("toast");
    if (t) { t.textContent = msg; t.classList.add("show"); t.style.display = "block";
      clearTimeout(t._h); t._h = setTimeout(function () {
        t.classList.remove("show"); t.style.display = ""; }, 2600); }
  }
  /* 第七批觀戰延遲提示：server 延遲觀戰事件防窺（spectate_delay /
     room_joined.spectateDelayMs / room_state.spectateDelayMs），
     誠實顯示俾觀戰者知畫面慢過真實對局；玩家永遠唔顯示。 */
  function showSpectateDelay(ms) {
    isSpectator = true;
    if (ms !== undefined && ms !== null && isFinite(Number(ms)))
      spectateDelayMs = Math.max(0, Math.floor(Number(ms)));
    var phone = $("phone") || document.body;
    var el = $("rrSpectateDelay");
    if (!el) {
      el = document.createElement("div");
      el.id = "rrSpectateDelay";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      phone.appendChild(el);
    }
    var delay = spectateDelayMs;
    if (delay === null) {
      el.innerHTML = "<strong>👁 觀戰中</strong>唔會見到任何人身份";
    } else if (delay > 0) {
      var secs = delay >= 1000 ? Math.round(delay / 1000) : delay / 1000;
      el.innerHTML = "<strong>👁 觀戰延遲 " + secs + " 秒</strong>" +
        "慢過真實對局（防窺）· 唔見身份";
    } else {
      el.innerHTML = "<strong>👁 觀戰中</strong>無延遲，唔會見到身份";
    }
    el.style.display = "block";
  }
  function hideSpectateDelay() {
    isSpectator = false;
    spectateDelayMs = null;
    var el = $("rrSpectateDelay");
    if (el) el.style.display = "none";
  }
  /* 靜音實際過濾（2026-12-17 第二批）：局內 chat/wolf_chat 來自
     hk-muted-players [{id,name,ts}] 嘅玩家唔出 toast，狼隊頻道摺疊。 */
  function isMutedPlayer(id, name) {
    try {
      var list = JSON.parse(localStorage.getItem("hk-muted-players") || "[]");
      if (!Array.isArray(list)) return false;
      return list.some(function (m) { if (!m || typeof m !== "object") return false; /* ninefix56-B */
        if (id && m.id === id) return true;
        if (id && m.id && m.id !== m.name) return false; /* 穩定ID優先，同名唔誤傷 */
        return !!(name && (m.name === name || m.id === name));
      });
    } catch (e) { return false; }
  }
  /* ICE 入房後接收：room_joined.iceServers 或 ice_servers 訊息，
     轉交 voice.js（建立 PeerConnection 前用最新一份）。 */
  var roomIceServers = null;
  function acceptIce(list) {
    if (!Array.isArray(list) || !list.length) return;
    roomIceServers = list;
    if (window.HKVoice && HKVoice.setIceServers) HKVoice.setIceServers(list);
  }
  function isHost() { return !!(state && state.you && state.you.host); }
  /* 踢人（房主）：送 {type:'kick_player',seat}，等 server 房間更新
     先算踢走；送唔出即回 false，唔扮成功。 */
  function kickPlayer(seat) {
    seat = Number(seat);
    if (!seat || !isHost()) return false;
    if (window.HKServer && HKServer._send)
      return HKServer._send({ type: "kick_player", seat: seat });
    return false;
  }
  function lobbyFor(board) {
    if (board.indexOf("6-") === 0) return "lobby-6.html";
    if (board.indexOf("8-") === 0 || board.indexOf("10-") === 0) return "lobby-fun.html";
    return "lobby-12.html";
  }

  /* ---------- 共用樣式（跟現有紫金設計，唔改版式） ---------- */
  var css = document.createElement("style");
  css.textContent =
    ".seat.rr-seat{position:absolute;width:67px;margin-left:-33.5px;margin-top:-33.5px;text-align:center;z-index:3;transform:none}" +
    ".seat.rr-seat .av{width:59px !important;height:59px !important;margin:4px auto 0 !important;border-radius:50%;overflow:hidden;background:#1a1026;position:relative}" +
    ".seat.rr-seat .av img{width:100%;height:100%;object-fit:cover;object-position:center top;display:block;transform:none}" +
    ".seat.rr-seat .ring{position:absolute !important;left:0 !important;top:0 !important;width:67px !important;height:67px !important;margin:0 !important;pointer-events:none;z-index:2}" +
    ".seat.rr-seat .no{position:absolute;top:0;left:7px;width:21px;height:21px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#3a2a5e,#150b26 72%);border:2px solid #d4af37;color:#ffe9a8;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;z-index:4;box-sizing:border-box}" +
    ".seat.rr-seat .readypill{display:block;width:54px;height:16px;margin:-8px auto 0;position:relative;z-index:4}" +
    ".readypill-wrap{position:relative;display:block;width:54px;height:16px;margin:-8px auto 0;z-index:4}" +
    ".seat .readypill-wrap img.readypill{display:block;width:100%;height:100%;margin:0}" +
    ".i18n-plate{display:none}" +
    "html[lang=en] .i18n-plate{display:flex;align-items:center;justify-content:center;position:absolute;z-index:3;box-sizing:border-box;text-align:center;pointer-events:none;font-family:'Noto Serif TC','Noto Sans TC',serif;font-weight:900;line-height:1.05}" +
    "html[lang=en] .plate-ready{left:12%;right:12%;top:9%;bottom:9%;border-radius:3px;z-index:5;background:linear-gradient(180deg,#2e7d32,#175c22 58%,#0f4a1a);color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.55);font-size:9.5px;letter-spacing:.2px}" +
    ".seat.rr-seat .hostplaque{display:block;width:40px;height:16px;margin:-7px auto 0;position:relative;z-index:4}" +
    ".seat.rr-seat .emptyimg{width:67px;height:67px;display:block}" +
    ".seat .rr-nm{display:block;margin-top:1px;font-size:10px;line-height:1.15;color:#f3e9c8;" +
    "text-shadow:0 1px 2px #000;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".seat .rr-tag{display:inline-block;padding:0 5px;border-radius:999px;font-size:9px;line-height:14px;" +
    "background:rgba(24,10,40,.88);border:1px solid rgba(212,175,55,.65);color:#f5d76e;white-space:nowrap}" +
    ".seat.rr-speaking .av{box-shadow:0 0 0 2px #7be495,0 0 14px 4px rgba(123,228,149,.75)}" +
    ".seat.rr-off{opacity:.45;filter:grayscale(.7)}" +
    ".seat.rr-dead .av{background:radial-gradient(circle at 50% 42%,#3a3a44,#101014 72%);display:flex;align-items:center;justify-content:center}" +
    ".seat .rr-skull{font-size:34px;line-height:1;filter:grayscale(1)}" +
    ".seat .rr-mute{position:absolute;bottom:14px;right:2px;z-index:5;font-size:11px;" +
    "background:rgba(0,0,0,.72);border-radius:999px;padding:1px 4px;color:#ffb3b3;line-height:1.2}" +
    "#rrPanel{position:absolute;left:50%;transform:translateX(-50%);bottom:178px;width:min(92%,340px);box-sizing:border-box;max-height:46dvh;overflow-y:auto;" +
    "z-index:60;background:linear-gradient(180deg,rgba(46,26,74,.97),rgba(16,8,26,.97));" +
    "border:1px solid rgba(212,175,55,.85);border-radius:12px;padding:12px;color:#f3e9c8;" +
    "font-family:'Noto Serif TC','Noto Sans TC',serif;text-align:center}" +
    "#rrPanel h3{font-size:16px;color:#f5d76e;margin:0 0 6px}" +
    "#rrPanel p{font-size:13px;line-height:1.6;margin:0 0 8px}" +
    "#rrPanel .rr-btns{display:flex;flex-wrap:wrap;gap:6px;justify-content:center}" +
    "#rrPanel button{min-height:40px;padding:6px 12px;border-radius:999px;cursor:pointer;" +
    "border:1px solid rgba(212,175,55,.8);background:rgba(24,10,40,.92);color:#f5d76e;" +
    "font-family:inherit;font-size:14px;font-weight:700}" +
    "#rrPanel button:active{transform:scale(.96)}" +
    "#rrPanel button.rr-gold{background:linear-gradient(180deg,#f7dc8f,#c9a227);color:#241a05}" +
    "#rrPanel button.rr-wa{background:linear-gradient(180deg,#2ee06f,#128c4a);color:#fff;border-color:#7be495}" +
    "#rrPanel .rr-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 2px;border-bottom:1px solid rgba(212,175,55,.25);font-size:13px;text-align:left}" +
    "#rrPanel .rr-row button{min-height:34px;font-size:12px;padding:4px 10px}" +
    "#rrPanel .rr-choice{display:block;width:100%;margin:7px 0;text-align:left;line-height:1.45;border-radius:12px}" +
    "#rrPanel .rr-choice small{display:block;font-size:12px;font-weight:700;opacity:.85;margin-top:2px}" +
    "#rrPanel textarea{width:100%;box-sizing:border-box;min-height:74px;border-radius:10px;padding:9px 11px;border:1px solid rgba(212,175,55,.8);background:rgba(0,0,0,.45);color:#f3e9c8;font-family:inherit;font-size:16px;line-height:1.6}" +
    "#rrMicBtn{position:absolute;right:10px;top:108px;z-index:61;min-height:40px;padding:6px 14px;border-radius:999px;cursor:pointer;border:1px solid rgba(212,175,55,.85);background:rgba(24,10,40,.92);color:#f5d76e;font-family:'Noto Serif TC','Noto Sans TC',serif;font-size:13px;font-weight:700}" +
    ".seat .rr-badge{position:absolute;top:-2px;right:2px;z-index:6;width:20px;height:20px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffe9a8,#c9a227 72%);border:1.5px solid #8a6d1f;color:#241a05;font-size:11px;font-weight:900;display:flex;align-items:center;justify-content:center;box-sizing:border-box}" +
    "#rrBoomBtn{position:absolute;right:10px;top:156px;z-index:61;min-height:40px;padding:6px 14px;border-radius:999px;cursor:pointer;border:1px solid rgba(255,150,150,.9);background:linear-gradient(180deg,rgba(120,20,20,.95),rgba(60,8,8,.95));color:#ffe1e1;font-family:'Noto Serif TC','Noto Sans TC',serif;font-size:13px;font-weight:900}" +
    "#rrPanel button.rr-danger{background:linear-gradient(180deg,#e5484d,#8f1d22);color:#fff;border-color:#ffb3b3}" +
    "#rrPanel button[disabled]{opacity:.45;cursor:default}" +
    "#rrSpectateDelay{position:absolute;left:10px;top:108px;z-index:61;max-width:min(64%,248px);box-sizing:border-box;padding:7px 10px;border-radius:10px;border:1px solid rgba(212,175,55,.85);background:linear-gradient(180deg,rgba(46,26,74,.94),rgba(16,8,26,.94));color:#f3e9c8;font-family:'Noto Serif TC','Noto Sans TC',serif;font-size:12px;line-height:1.4;text-align:left;pointer-events:none;overflow-wrap:break-word}" +
    "#rrSpectateDelay strong{display:block;font-size:14px;color:#f5d76e;line-height:1.3}" +
    "#rrPanel{overflow-wrap:break-word}" +
    "#rrPanel button{max-width:100%;box-sizing:border-box;white-space:normal;overflow-wrap:anywhere;line-height:1.35}" +
    "#rrPanel input{min-width:0;box-sizing:border-box}" +
    "#rrReconnect{position:absolute;left:50%;transform:translateX(-50%);top:64px;z-index:62;width:min(92%,340px);box-sizing:border-box;padding:8px 12px;border-radius:10px;border:1px solid rgba(212,175,55,.9);background:linear-gradient(180deg,rgba(90,40,10,.96),rgba(40,16,4,.96));color:#ffe9a8;font-family:'Noto Serif TC','Noto Sans TC',serif;font-size:13px;line-height:1.45;text-align:center;pointer-events:none;overflow-wrap:break-word}";
  document.head.appendChild(css);

  /* ---------- 座位渲染（lobby / night / day 共用 stage） ---------- */
  function renderSeats() {
    var stage = $("stage");
    if (!stage || !state) return;
    stage.querySelectorAll(".seat").forEach(function (el) { el.remove(); });
    var n = Math.max(1, Math.min(12, num56(state.size) || 12)), bySeat = {}; /* ninefix56-C size clamp */
    rrPlayers().forEach(function (p) { bySeat[p.seat] = p; });
    var mySeat = state.you && state.you.seat;
    for (var s = 1; s <= n; s++) {
      /* 6人房：六角形上三下三（-150 起順時針等距60°）；其他人數維持原角度 */
      var ang = ((n === 6 ? -150 + (s - 1) * 60 : -75 + (s - 1) * 360 / n)) * Math.PI / 180;
      var x = 49.75 + 38.56 * Math.cos(ang), y = 48.28 + 23.79 * Math.sin(ang);
      var p = bySeat[s];
      var d = document.createElement("div");
      d.dataset.seat = s;
      d.style.left = x + "%"; d.style.top = y + "%";
      if (!p) {
        d.className = "seat rr-seat empty";
        d.innerHTML = '<img class="emptyimg" src="assets/crops/lobby139-empty-seat.png" alt="空位">' +
          '<span class="no">' + s + '</span><span class="rr-tag">空位·Bot填補</span>';
      } else {
        var isMe = s === mySeat;
        d.className = "seat rr-seat" + (isMe ? " me" : "") + (p.ready ? " ready" : "") +
          (speaking[s] ? " rr-speaking" : "") +
          (!p.connected && !p.isBot ? " rr-off" : "") +
          (p.alive === false ? " rr-dead" : "");
        var under = "";
        if (p.host) under = '<img class="hostplaque" src="assets/crops/lobby139-host-plaque.png" alt="房主">';
        else if (!state.started && p.ready)
          under = '<span class="readypill-wrap"><img class="readypill" src="assets/crops/lobby139-ready-pill.png" alt="已準備"><span class="i18n-plate plate-ready" aria-hidden="true">已準備</span></span>';
        var tags = "";
        if (p.isBot) tags += '<span class="rr-tag">Bot</span> ';
        if (p.botTakeover) tags += '<span class="rr-tag">Bot代打</span> ';
        if (!p.connected && !p.isBot) tags += '<span class="rr-tag">斷線</span> ';
        if (p.idiotFlipped) tags += '<span class="rr-tag">翻牌出局·可發言</span> ';
        else if (p.alive === false) tags += '<span class="rr-tag">出局</span> ';
        if (hasSheriff() && sheriffSeat === s && !badgeSwallowed)
          tags += '<span class="rr-tag">警長</span> ';
        else if (hasSheriff() && sheriffCandidates.indexOf(s) !== -1 &&
          String(state.phase || "").indexOf("sheriff_") === 0)
          tags += '<span class="rr-tag">警上</span> ';
        if (p.hostMuted) tags += '<span class="rr-tag">房主靜音</span> ';
        else if (state.started && state.phase === "speech" && state.currentSpeaker === s)
          tags += '<span class="rr-tag">發言中</span> ';
        var mute = (!p.isBot && (p.hostMuted || p.micAllowed === false ||
          (mutedMap[s] !== undefined ? mutedMap[s] : p.muted)))
          ? '<span class="rr-mute" aria-label="靜音">靜</span>' : "";
        /* ninefix70-B: render other players' equipped effect from room_state players[].effect */
        var fx70Img = "";
        var FX70MAP = {"血月登場特效":"assets/crops/shop142-fx-bloodmoon.png","星辰降臨特效":"assets/crops/shop142-fx-galaxy.png","金色聲浪":"assets/crops/shop142-fx-speak-1.png","紫晶光環":"assets/crops/shop142-fx-speak-2.png","暗影狼嘯":"assets/crops/shop142-fx-speak-3.png"};
        if (p.effect && FX70MAP[p.effect] && state.started && state.phase === "speech" && state.currentSpeaker === s)
          /* ninefix71: halo BEHIND avatar (z0 under .av z1) + donut mask, never over face */
          fx70Img = '<div class="hk71-seatfx" aria-hidden="true" style="position:absolute;left:50%;top:32px;transform:translate(-50%,-50%);width:160px;pointer-events:none;z-index:0"><img src="' + FX70MAP[p.effect] + '" alt="" style="width:100%;height:auto;display:block;-webkit-mask-image:radial-gradient(ellipse 21% 48% at 50% 50%,transparent 0 76%,#000 100%);mask-image:radial-gradient(ellipse 21% 48% at 50% 50%,transparent 0 76%,#000 100%)"></div>';
        d.innerHTML = fx70Img +
          ((p.alive === false && !p.idiotFlipped)
            ? '<div class="av"><span class="rr-skull" role="img" aria-label="已出局">☠️</span></div>'
            : '<div class="av"><img src="' + avatarSrc(p) + '" alt="' + esc(p.name) + '" class="botimg"></div>') +
          '<img class="ring" src="assets/crops/lobby139-ring-' + (p.ready || state.started ? "gold" : "silver") + '.png" alt="">' +
          '<span class="no">' + s + '</span>' +
          (hasSheriff() && sheriffSeat === s && !badgeSwallowed
            ? '<span class="rr-badge" aria-label="警長">警</span>' : "") + mute + under +
          '<span class="rr-nm">' + esc(p.name) + (isMe ? "（我）" : "") + '</span>' +
          (tags ? '<span>' + tags + '</span>' : "");
      }
      stage.appendChild(d);
    }
    if (window.__paintNotes) window.__paintNotes();
    var occ = $("occCount");
    if (occ) occ.textContent = (state.started ? "遊戲中 " : "等待開局 ") +
      rrPlayers().length + "/" + num56(state.size); /* ninefix56-C */
    var rn = $("roomNo"); if (rn) rn.textContent = state.code;
    updateBoomBtn(); updateDuelBtn();
  }

  /* ---------- 語音前台 ---------- */
  function wireVoiceButtons() {
    ["capMicHost", "btnMicPlayer"].forEach(function (id) {
      var b = $(id);
      if (!b || b._rrVoice) return;
      b._rrVoice = true;
      b.addEventListener("click", function (e) {
        e.preventDefault(); e.stopImmediatePropagation();
        toggleVoice(b);
      }, true);
    });
  }
  function voiceLabel(b) {
    var on = window.HKVoice && HKVoice.isStarted() && !HKVoice.isMuted();
    var lab = $("micLabel");
    if (lab) lab.textContent = on ? "靜音" : "開麥聊天";
    if (b && b.id === "capMicHost")
      b.innerHTML = '<img src="assets/crops/lobby139-ic-mic.png" alt="">' +
        (on ? "靜音" : "語音麥克風");
  }
  function toggleVoice(b) {
    if (!window.HKVoice) { toast("語音未接通：語音模組未載入。"); return; }
    if (state && state.you && state.you.micAllowed === false) {
      toast(state.you.hostMuted ? "房主已靜音你，解除先開到麥。"
        : "控麥中：未到你發言／夜晚自動靜音。"); return; }
    if (!HKVoice.isStarted()) {
      HKVoice.start().then(function (r) {
        if (!r.ok) { toast(r.message || "語音未接通。"); return; }
        HKVoice.setMuted(false);
        mutedMap[state && state.you ? state.you.seat : 0] = false;
        toast("語音已接通，開麥中（再撳靜音）。");
        voiceLabel(b); renderSeats();
      });
    } else {
      var m = HKVoice.toggleMute();
      if (state && state.you) mutedMap[state.you.seat] = m;
      toast(m ? "已靜音。" : "開麥中。");
      voiceLabel(b); renderSeats();
    }
  }
  /* B1: 真人局跳頁（lobby->night->day）後自動接返語音，聽者都 start（靜音入場） */
  function ensureVoice() {
    if (voiceEnsured || !window.HKVoice) return;
    if (!window.HKServer || !HKServer.isOnline() || !HKServer.room()) return;
    voiceEnsured = true;
    HKVoice.start().then(function (r) {
      if (r && r.ok) {
        var mine = state && state.you && currentSpeechSeat === state.you.seat;
        if (!mine) HKVoice.setMuted(true);
        applyMicPolicy();
      } else voiceEnsured = false;
    });
  }
  if (window.HKVoice) {
    HKVoice.onSpeaking(function (seat, sp) { speaking[seat] = sp; renderSeats(); });
    HKVoice.onMute(function (seat, m) { mutedMap[seat] = m; renderSeats(); });
  }

  /* ---------- 夜晚/白天事件面板 ---------- */
  function panel(html) {
    var phone = $("phone") || document.body;
    var el = $("rrPanel");
    if (!el) { el = document.createElement("div"); el.id = "rrPanel"; phone.appendChild(el); }
    el.innerHTML = html; el.style.display = "block";
    return el;
  }
  function hidePanel() { var el = $("rrPanel"); if (el) el.style.display = "none"; }
  function aliveOthers() {
    if (!state) return [];
    return rrPlayers().filter(function (p) { return p.alive !== false; }); /* ninefix56-C */
  }
  function targetButtons(kind, label, allowSelf, excludeSeats) {
    var mySeat = state.you.seat;
    var btns = aliveOthers()
      .filter(function (p) { return (allowSelf || p.seat !== mySeat) &&
        !(excludeSeats && excludeSeats.indexOf(p.seat) !== -1); })
      .map(function (p) {
        return '<button type="button" data-rr-act="' + kind + '" data-seat="' + p.seat + '">' +
          p.seat + "號 " + esc(p.name) + "</button>";
      }).join("");
    return '<div class="rr-btns">' + btns + "</div>";
  }

  /* ---------- 第八批（39 板）夜/白天面板 ----------
     協議假設（等 A 路 server 對接核對，step 名即 night_prompt.step）：
     納尼亞 lion_gift / white_witch_gift {gift,target}、
       gift_holder_use {gift,target|null}、bomb_pass {target}、
       白天 day_choice kind=narnia_prince {activate}；
     超級黑商 super_trader_gift {gifts:[{item,target}×3],items,targets}、
       trader_gift_use {item,target|null}、
       alien_vote_kill {target,kill,activate}（S4B 狼王揀殺唔殺）；
     尋秦記 qin_choice {mode:burn|terracotta,target}、
       xiang_choice {mode:time_travel,target} /
       {mode:history,checkTarget,targets:[a,b],swapTargets:[a,b]}；
     丘比特 cupid_link {targets:[a,b]}、cupid_solo_kill {target|null}；
     綠野 oz_check {targets:[a,b,c]} → oz_convert {target|null}（兩段）、
       white_card_form {form:scarecrow|robot|lion,formName}、
       scarecrow_guard {targets:[a,b]}、oz_lion_hunt {target|null}、
       白天 day_choice kind=robot_detonate {activate}（O6C）；
     新娘 bride_choose {groom,witness,targets:[groom,witness]}（B3B）、
       bride_trio_kill {target|null}；
     影子 shadow_master {target}、shadow_co_kill {target|null}、
       avenger_assassinate {target|null}（夜 prompt 或 day_choice 兩邊都接）；
     殭屍 zombie_infect {targets:[0-2 人]}。
     容錯：server 未派 step／未知 step → 通用等待，唔爆；未知 step
     帶 candidates 就出揀人掣以 {kind:step,target} 提交。
     私人結果只顯示本人收到嘅 event（*_result/*_notice 等），唔推斷他人。 */
  var B8_ALIAS = { panda_gift_use: "gift_holder_use", gift_use_narnia: "gift_holder_use",
    trader_gift: "super_trader_gift", super_trader: "super_trader_gift",
    qin_action: "qin_choice", xiang_action: "xiang_choice",
    cupid: "cupid_link", bride: "bride_choose", shadow: "shadow_master",
    zombie: "zombie_infect", dorothy_check: "oz_check", bad_witch_check: "oz_check",
    dorothy_convert: "oz_convert", bad_witch_convert: "oz_convert",
    oz_lion: "oz_lion_hunt", trio_kill: "bride_trio_kill",
    shadow_avenger_kill: "shadow_co_kill", avenger_kill: "avenger_assassinate",
    qin: "qin_choice", xiang: "xiang_choice", white_form: "white_card_form",
    white_guard: "scarecrow_guard", white_hunt: "oz_lion_hunt",
    bride_knife: "bride_trio_kill", cupid_knife: "cupid_solo_kill",
    shadow_knife: "shadow_co_kill", alien_kill: "alien_vote_kill",
    narnia_poison: "gift_holder_use", shadow_inherit: "gift_holder_use" };
  var B8_STEPS = ["lion_gift", "white_witch_gift", "gift_holder_use", "bomb_pass",
    "super_trader_gift", "trader_gift_use", "alien_vote_kill",
    "qin_choice", "xiang_choice", "cupid_link", "cupid_solo_kill",
    "oz_check", "oz_convert", "white_card_form", "scarecrow_guard", "oz_lion_hunt",
    "bride_choose", "bride_trio_kill", "shadow_master", "shadow_co_kill",
    "avenger_assassinate", "zombie_infect"];
  var KNOWN_STEPS = ["guard", "wolves", "witch", "seer", "gargoyle", "dreamer", "poisoner", /* ninefix63 毒師 */
    "crow", "wolf_beauty", "hybrid", "magician", "black_market", "gift_use",
    "nightmare", "wolf_lady", "hunter_demon", "psychic", "mech_learn",
    "mech_skill", "dancer", "mask", "trickster", "bloodmoon_return",
    "mech2_learn", "mech2_skill", "phantom", "wolf_father", "wolf_daughter",
    "saint", "monk", "priest", "demon"].concat(B8_STEPS);
  function b8Canon(step) { /* ninefix56-B: 原型名唔當 alias */
    return (typeof step === "string" &&
      Object.prototype.hasOwnProperty.call(B8_ALIAS, step)) ? B8_ALIAS[step] : step; }
  function b8IsB8(step) { return B8_STEPS.indexOf(b8Canon(step)) !== -1; }
  function b8GiftList(ev, fallback) {
    var raw = ev.giftStock || ev.gifts || ev.items || ev.giftOptions || fallback || [];
    if (!Array.isArray(raw)) raw = []; /* ninefix56-B */
    return raw.map(function (g) {
      return (g && typeof g === "object")
        ? { id: String(g.id || g.name || ""), name: String(g.name || g.id || "") }
        : { id: String(g), name: String(g) };
    }).filter(function (g) { return g.id; });
  }
  function b8OptBtns(opts, sel) {
    return '<div class="rr-btns">' + opts.map(function (o) {
      return '<button type="button" data-rr-act="b8-opt" data-opt="' + esc(o.id) + '"' +
        (sel === o.id ? ' class="rr-gold"' : "") +
        (o.disabled ? " disabled" : "") + ">" + esc(o.name) + "</button>";
    }).join("") + "</div>";
  }
  function b8PassBtn(label) {
    return '<div class="rr-btns"><button type="button" data-rr-act="b8-pass">' +
      esc(label || "唔用") + "</button></div>";
  }
  function b8PickText(need) {
    return '<p id="rrB8Pick">已揀 ' + b8.picks.length + "/" + need +
      (b8.picks.length ? "：" + b8.picks.join("、") + "號" : "") + "</p>";
  }
  var NARNIA_GIFTS = ["毒藥", "無敵盾", "獵槍", "白貓", "刺客", "王子", "炸彈"];
  var TRADER_GIFTS = ["通靈查驗", "女巫毒", "獵人槍"];
  function b8PassiveGift(gift) {
    return ["無敵盾", "白貓", "王子", "獵槍", "獵人槍"].indexOf(gift) !== -1;
  }
  function b8Extra(ev) {
    var step = b8Canon(ev.step), h = "";
    if (ev.text) h += "<p>" + esc(ev.text) + "</p>";
    if (step === "lion_gift" || step === "white_witch_gift") {
      var lion = step === "lion_gift";
      h += "<p>" + (lion
        ? "每晚必須派 1 份禮物俾除自己外一位玩家（派中狼禮物消失、你唔知；唔可重複派同一人）。先揀禮物，再揀人。"
        : "每晚必須派 1 份禮物（可派自己；派中好人禮物消失、你唔知；唔可重複派同一人）。先揀禮物，再揀人。") +
        "</p>" + b8OptBtns(b8GiftList(ev, NARNIA_GIFTS), b8.gift) +
        (b8.gift ? "<p>已揀禮物「" + esc(b8.gift) + "」，再揀派俾邊個…</p>"
                 : "<p>先揀一份禮物…</p>");
    } else if (step === "gift_holder_use") {
      var gift = ev.gift || ev.item || "";
      h += "<p>你持有禮物「" + esc(gift) + "」：" +
        (b8PassiveGift(gift)
          ? "呢份禮物自動生效，唔使揀目標，撳確認等天亮。"
          : gift === "炸彈" ? "炸彈要傳俾下一位玩家。"
          : "揀一位玩家使用，或者留返之後用。") + "</p>" +
        b8PassBtn(b8PassiveGift(gift) ? "確認" : "唔用，留返");
    } else if (step === "bomb_pass") {
      h += "<p>你持有炸彈：揀一位玩家傳俾佢（下晚先收到；第三手當晚爆炸）。</p>";
    } else if (step === "super_trader_gift") {
      var left = b8GiftList(ev, TRADER_GIFTS).filter(function (g) {
        return !b8.items.some(function (x) { return x.item === g.id; }); });
      h += "<p>首晚派三份禮物俾三個唔同幸運兒（唔可派自己）。" +
        "查驗同毒第 2 夜起可用；第 2 夜你會知自己陣營。</p>" +
        (b8.items.length ? "<p>已派：" + b8.items.map(function (x) {
          return "「" + esc(x.item) + "」→" + x.target + "號"; }).join("；") + "</p>" : "") +
        b8OptBtns(left, b8.gift) +
        (b8.gift ? "<p>已揀「" + esc(b8.gift) + "」，再揀俾邊個…</p>"
                 : "<p>先揀一份禮物…（已派 " + b8.items.length + "/3）</p>");
    } else if (step === "trader_gift_use") {
      var item = ev.item || ev.gift || "";
      h += "<p>你係幸運兒，持有「" + esc(item) + "」：" +
        (item === "獵人槍" ? "出局時自動開槍（毒死唔開），唔使揀目標。"
          : "揀一位玩家使用，或者留返之後用。") + "</p>" +
        b8PassBtn(item === "獵人槍" ? "確認" : "唔用，留返");
    } else if (step === "alien_vote_kill") {
      h += "<p>你收到獵人槍並觸發異形票：唯一投你嘅 " +
        (ev.target ? ev.target + "號" : "玩家") +
        " 今晚可以被你擊殺。殺唔殺由你揀。</p>" +
        '<div class="rr-btns">' +
        '<button type="button" class="rr-danger" data-rr-act="b8-alien" data-kill="1">擊殺' +
        (ev.target ? " " + ev.target + "號" : "") + "</button>" +
        '<button type="button" data-rr-act="b8-alien" data-kill="0">唔殺，留佢一命</button></div>';
    } else if (step === "qin_choice") {
      h += "<p>二揀一（各一次）：焚書坑儒焚一人（救起都永久失技；" +
        "焚中狼佢翌日白天死、可發言唔可投票）／兵馬俑庇護自己或狼隊友" +
        "（守中非狼隊友技能失效、你唔知）。先揀技能，再揀人。</p>" +
        b8OptBtns([
          { id: "burn", name: "焚書坑儒", disabled: ev.burnUsed || ev.canBurn === false },
          { id: "terracotta", name: "兵馬俑", disabled: ev.terracottaUsed || ev.canTerracotta === false }
        ], b8.mode) +
        (b8.mode ? "<p>已揀「" + (b8.mode === "burn" ? "焚書坑儒" : "兵馬俑") + "」，再揀目標…</p>"
                 : "<p>先揀技能…</p>");
    } else if (step === "xiang_choice") {
      var deaths = ev.predictedDeaths || ev.deathSeats || ev.deaths || [];
      h += "<p>二揀一（各一次）：穿越時空救今晚死亡一人（可救自己）／" +
        "更改史書查一人真身份＋交換兩人。先揀技能。</p>" +
        b8OptBtns([
          { id: "time_travel", name: "穿越時空", disabled: ev.travelUsed || ev.timeTravelUsed || ev.canTimeTravel === false },
          { id: "history", name: "更改史書", disabled: ev.historyUsed || ev.canHistory === false }
        ], b8.mode);
      if (b8.mode === "time_travel")
        h += "<p>今晚死亡：" + (deaths.length
          ? deaths.map(function (d) { return (d.seat || d) + "號"; }).join("、")
          : "無人（或法官未公布）") + "。揀救邊個，或者唔救。</p>" + b8PassBtn("唔救");
      else if (b8.mode === "history")
        h += "<p>" + (b8.stage === 0 ? "第一步：揀查驗目標（真身份只俾你知）…"
          : b8.stage === 1 ? "查驗 " + b8.checkTarget + "號；第二步：揀交換第一位…"
          : "交換 " + b8.swapFirst + "號 ↔ 再揀第二位…") + "</p>";
    } else if (step === "cupid_link") {
      h += "<p>首晚連兩名情侶（可連自己，唔可放棄）。" +
        "一方死另一方殉情；你嘅勝負跟情侶。</p>" + b8PickText(2);
    } else if (step === "cupid_solo_kill") {
      h += "<p>第三方情侶已出局，你要單獨屠城：今晚刀一人，或者唔刀。</p>" +
        b8PassBtn("今晚唔刀");
    } else if (step === "oz_check") {
      h += "<p>查 3 位玩家係咪白牌（結果只俾你知），睇完先揀轉化邊張。</p>" +
        b8PickText(3);
    } else if (step === "oz_convert") {
      var res = ev.results || (ev.tonightCheck ? Object.keys(ev.tonightCheck.results || {}).map(function (s) {
        return { seat: Number(s), isWhite: !!ev.tonightCheck.results[s] }; }) : []);
      h += "<p>揀 1 張白牌變入你陣營（成功後你失去技能；揀中非白牌唔消耗；" +
        "同對方撞同一白牌，該白牌死、雙方技能消耗），或者唔轉化。</p>" +
        (res.length ? "<p>查驗結果：" + res.map(function (r) {
          return (r.seat || r.target) + "號" +
            (r.isWhite || r.white ? "係白牌" : "唔係白牌"); }).join("；") + "</p>" : "") +
        b8PassBtn("唔轉化");
    } else if (step === "white_card_form") {
      h += "<p>你被轉化，揀形態（當晚可用）：稻草人守 2 人免疫夜傷；" +
        "機械人被放逐時可揀引爆投你嘅異陣營玩家（自己一齊死）；" +
        "獅子隔晚狩獵異陣營。</p>" +
        '<div class="rr-btns">' +
        [["scarecrow", "稻草人"], ["robot", "機械人"], ["lion", "獅子"]].map(function (f) {
          return '<button type="button" data-rr-act="b8-form" data-form="' + f[0] +
            '" data-name="' + f[1] + '">' + f[1] + "</button>"; }).join("") + "</div>";
    } else if (step === "scarecrow_guard") {
      h += "<p>稻草人守護 2 人：免疫所有夜傷（包括毒）；異陣營唔受守。</p>" +
        b8PickText(2);
    } else if (step === "oz_lion_hunt") {
      h += "<p>獅子狩獵一位玩家（隔晚一次；中異陣營目標死），或者唔獵。</p>" +
        b8PassBtn("唔狩獵");
    } else if (step === "bride_choose") {
      h += "<p>首晚揀新郎同證婚人：三人背叛原陣營變第三方屠城；" +
        "證婚人會收到通知知情侶身份。</p>" +
        "<p>" + (b8.picks.length === 0 ? "先揀新郎…"
          : "新郎：" + b8.picks[0] + "號；再揀證婚人…") + "</p>" + b8PickText(2);
    } else if (step === "bride_trio_kill") {
      h += "<p>單身狼已死晒，三人組今晚刀一人（可被守／救），或者唔刀。</p>" +
        b8PassBtn("今晚唔刀");
    } else if (step === "shadow_master") {
      h += "<p>揀一位主人：主人死後你繼承佢身份、技能同坑位" +
        "（未變身查驗金水、唔計坑）。</p>";
    } else if (step === "avenger_assassinate") {
      h += "<p>你死亡，刺殺一位玩家：對立陣營倒牌、同陣營唔倒；" +
        "刺中未變身影子你獨自勝利。或者唔刺殺。</p>" + b8PassBtn("唔刺殺");
    } else if (step === "shadow_co_kill") {
      h += "<p>影子＋復仇者同生共死第三方：今晚共刀一人（無視救守），或者唔刀。</p>" +
        b8PassBtn("今晚唔刀");
    } else if (step === "zombie_infect") {
      h += "<p>感染 0–2 人（唔可感染自己；被感染者唔知、陣營不變）。" +
        "撳座位揀／取消，揀好撳確認（0 人都得）。</p>" + b8PickText(2) +
        '<div class="rr-btns"><button type="button" class="rr-gold" ' +
        'data-rr-act="b8-confirm">確認感染' +
        (b8.picks.length ? " " + b8.picks.join("、") + "號" : "（0 人）") +
        "</button></div>";
    }
    return h;
  }
  /* 第八批揀人設定：null=跟舊邏輯；hide=唔出揀人掣 */
  function b8TargetCfg(ev) {
    var step = b8Canon(ev.step);
    if (!b8IsB8(ev.step)) {
      if (KNOWN_STEPS.indexOf(ev.step) === -1 && Array.isArray(ev.candidates) &&
          ev.candidates.length) {
        return { kind: ev.step, allowSelf: true, hide: false,
          exclude: aliveOthers().filter(function (p) {
            return ev.candidates.indexOf(p.seat) === -1; })
            .map(function (p) { return p.seat; }) };
      }
      if (KNOWN_STEPS.indexOf(ev.step) === -1)
        return { kind: ev.step, allowSelf: false, exclude: [], hide: true };
      return null;
    }
    var given = ev.givenSeats || ev.usedSeats || ev.excludeSeats || [];
    var cfg = { kind: ev.step, allowSelf: false, exclude: given, hide: false };
    if (step === "lion_gift") cfg.hide = !b8.gift;
    else if (step === "white_witch_gift") { cfg.hide = !b8.gift; cfg.allowSelf = true; }
    else if (step === "gift_holder_use") {
      cfg.hide = b8PassiveGift(ev.gift || ev.item || "") && ev.usable !== true;
      cfg.allowSelf = !!ev.allowSelf;
    } else if (step === "super_trader_gift") {
      cfg.hide = !b8.gift;
      cfg.exclude = b8.items.map(function (x) { return x.target; });
    } else if (step === "trader_gift_use") {
      cfg.hide = (ev.item || ev.gift) === "獵人槍" && ev.usable !== true;
    } else if (step === "alien_vote_kill" || step === "white_card_form") cfg.hide = true;
    else if (step === "qin_choice") {
      cfg.hide = !b8.mode; cfg.allowSelf = b8.mode === "terracotta";
    } else if (step === "xiang_choice") {
      cfg.hide = !b8.mode; cfg.allowSelf = true;
      if (b8.mode === "history" && b8.stage === 2) cfg.exclude = [b8.swapFirst];
    } else if (step === "cupid_link" || step === "scarecrow_guard") {
      cfg.allowSelf = true; cfg.exclude = b8.picks.slice();
    } else if (step === "oz_check" || step === "bride_choose") {
      cfg.exclude = b8.picks.slice();
    } else if (step === "oz_convert") {
      var whites = ev.whiteSeats || (ev.tonightCheck ? Object.keys(ev.tonightCheck.results || {}).filter(function (s) {
        return ev.tonightCheck.results[s]; }).map(Number) : []) ||
        (ev.results || []).filter(function (r) {
        return r.isWhite || r.white; }).map(function (r) { return r.seat || r.target; });
      if (whites.length) cfg.exclude = aliveOthers().filter(function (p) {
        return whites.indexOf(p.seat) === -1; }).map(function (p) { return p.seat; });
    }
    return cfg;
  }
  function b8Submit(action, msg) {
    if (acted) return;
    acted = true;
    /* 第八批對接 A路 server payload（step 名以 server 為準） */
    var a = Object.assign({}, action), rawStep = prompt ? prompt.step : "";
    if (a.kind === "super_trader_gift" && a.gifts) {
      var byItem = {}; a.gifts.forEach(function (g) { byItem[g.item] = g.target; });
      a = { kind: "super_trader_gifts",
        check: byItem["通靈查驗"] || byItem.check || null,
        poison: byItem["女巫毒"] || byItem.poison || null,
        gun: byItem["獵人槍"] || byItem.gun || null };
    } else if (a.kind === "qin_choice") {
      a = { kind: "qin_action", action: a.mode || a.choice || null, target: a.target || null };
    } else if (a.kind === "xiang_choice") {
      a = a.mode === "history"
        ? { kind: "xiang_action", action: "history", target: a.checkTarget || null,
            targets: a.swapTargets || a.targets || [] }
        : { kind: "xiang_action", action: a.mode ? "travel" : null, target: a.target || null };
    } else if (a.kind === "white_card_form") {
      a = { kind: "white_form", form: a.formName || a.form };
    } else if (a.kind === "scarecrow_guard") a.kind = "white_guard";
    else if (a.kind === "oz_lion_hunt") a.kind = "white_hunt";
    else if (a.kind === "bride_trio_kill") a.kind = "bride_knife";
    else if (a.kind === "cupid_solo_kill") a.kind = "cupid_knife";
    else if (a.kind === "shadow_co_kill") a.kind = "shadow_knife";
    else if (a.kind === "alien_vote_kill")
      a = { kind: "alien_kill", activate: !!(a.kill || a.activate) };
    else if (a.kind === "cupid_link") a.kind = "cupid_lovers";
    else if (rawStep === "narnia_poison") a = { kind: "narnia_poison", target: a.target || null };
    else if (rawStep === "shadow_inherit")
      a = { kind: "shadow_inherit", target: a.target || null };
    HKServer.nightAction(a);
    panel("<h3>已提交</h3><p>" + esc(msg || "等其他玩家夜晚行動…") + "</p>");
  }
  /* 私人結果：只顯示本人收到嘅 event，文案優先用 server text */
  var B8_PRIVATE_TITLES = { narnia_gift_received: "收到禮物", bomb_received: "收到炸彈",
    gift_holder_result: "禮物結果", lion_gift_result: "派禮物結果",
    white_witch_gift_result: "派禮物結果", super_trader_faction: "黑商陣營",
    trader_gift_received: "收到黑商禮物", trader_gift_result: "禮物結果",
    alien_vote_result: "異形票結果", qin_result: "秦始皇結果",
    xiang_result: "項少龍結果", xiang_check_result: "史書查驗",
    lovers_notice: "情侶通知", cupid_result: "丘比特結果",
    oz_check_result: "白牌查驗結果", oz_convert_result: "轉化結果",
    white_card_notice: "白牌通知", white_card_result: "白牌結果",
    bride_notice: "鬼魅新娘通知", trio_notice: "三人組通知",
    shadow_notice: "影子通知", shadow_inherit: "影子繼承",
    avenger_faction: "復仇者陣營", avenger_result: "刺殺結果",
    zombie_result: "感染結果", prince_gift_result: "王子逆轉" };
  function showPrivateB8(ev) {
    var title = ev.title || B8_PRIVATE_TITLES[ev.type] || "私人結果";
    var body = ev.text || ev.message || "";
    if (!body) {
      var bits = [];
      if (ev.gift || ev.item) bits.push("禮物「" + (ev.gift || ev.item) + "」");
      if (ev.faction) bits.push("陣營：" + ev.faction);
      if (ev.role) bits.push("身份「" + ev.role + "」");
      if (ev.target) bits.push(ev.target + "號" +
        (ev.isWolf !== undefined ? "係「" + (ev.isWolf ? "狼人" : "好人") + "」" : ""));
      if (Array.isArray(ev.results) && ev.results.length)
        bits.push(ev.results.map(function (r) {
          return (r.seat || r.target) + "號" +
            (r.isWhite !== undefined ? (r.isWhite ? "係白牌" : "唔係白牌")
             : r.role ? "「" + r.role + "」"
             : r.isWolf !== undefined ? (r.isWolf ? "係狼人" : "係好人") : "");
        }).join("；"));
      var seats = ev.seats || ev.lovers || ev.trio || ev.deathSeats;
      if (Array.isArray(seats) && seats.length)
        bits.push(seats.map(function (x) { return (x.seat || x) + "號"; }).join("、"));
      if (ev.partner) bits.push("情侶係 " + ev.partner + "號");
      if (ev.groom) bits.push("新郎係 " + ev.groom + "號");
      if (ev.witness) bits.push("證婚人係 " + ev.witness + "號");
      if (ev.master) bits.push("主人係 " + ev.master + "號");
      body = bits.join("。") || "法官有私人訊息俾你。";
    }
    panel("<h3>" + esc(title) + "</h3><p>" + esc(body) + "</p>");
    toast(title + "（只俾你知）");
  }
  function isPrivateB8(type) {
    return !!B8_PRIVATE_TITLES[type] || /(_result|_notice|_received|_info)$/.test(type);
  }
  /* 重連橫額：唔覆蓋遊戲面板 */
  function showReconnectBanner(text) {
    if (!params.get("srv")) return;
    var phone = $("phone") || document.body;
    var el = $("rrReconnect");
    if (!el) {
      el = document.createElement("div");
      el.id = "rrReconnect";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      phone.appendChild(el);
    }
    el.textContent = text;
    el.style.display = "block";
  }
  function hideReconnectBanner() {
    var el = $("rrReconnect");
    if (el) el.style.display = "none";
  }
  function runPendingEnter() {
    if (!pendingEnter || pendingEnterDone) return;
    pendingEnterDone = true;
    var f = pendingEnter; pendingEnter = null; f();
  }
  function showPrompt(ev, keepSel) {
    if (!ev || !ev.step || !state || !state.you) {
      panel("<h3>夜晚行動</h3><p>等法官指示…</p>");
      return;
    }
    prompt = ev; acted = false; magicianFirst = 0; if (!keepSel) wsFirstKnife = 0; /* ninefix63 */
    multiPicks = []; maskCheckSel = 0;
    if (!keepSel) {
      mech2Sel = { identityIdx: null, form: "guard" };
      phantomForm = "guard"; monkShieldPicks = null;
      b8 = { gift: null, picks: [], mode: null, stage: 0,
        checkTarget: 0, swapFirst: 0, items: [] };
    }
    var stepName = { guard: "守衛守護", wolves: "狼人刀人", witch: "女巫行動", seer: "預言家查驗",
      gargoyle: "石像鬼查驗身份", dreamer: "攝夢人揀夢遊者", poisoner: "毒師用毒", /* ninefix63 */ crow: "烏鴉誹謗", wolf_beauty: "狼美人魅惑",
      hybrid: "混子認榜樣", magician: "魔術師交換", black_market: "黑市商人贈道具",
      gift_use: "幸運兒用道具", nightmare: "夢魘恐懼", wolf_lady: "狼妃封鎖",
      hunter_demon: "獵魔人狩獵", psychic: "通靈師查驗身份",
      mech_learn: "機械狼模仿", mech_skill: "機械狼技能",
      dancer: "舞者舞池", mask: "假面查探/俾假面", trickster: "詭術師交換",
      bloodmoon_return: "血月迴刀",
      mech2_learn: "機械狼模仿", mech2_skill: "機械狼技能",
      phantom: "幻影侍衞形態", wolf_father: "狼父凝視/噬殺",
      wolf_daughter: "狼女凝視", saint: "聖徒救贖", monk: "聖僧聖盾/聖裁",
      priest: "神父聖光", demon: "夜魘附身",
      lion_gift: "獅子派禮物", white_witch_gift: "白女巫派禮物",
      gift_holder_use: "用禮物", bomb_pass: "傳遞炸彈",
      super_trader_gift: "超級黑商派禮物", trader_gift_use: "幸運兒用禮物",
      alien_vote_kill: "異形票擊殺", qin_choice: "秦始皇行動",
      xiang_choice: "項少龍行動", cupid_link: "丘比特連情侶",
      cupid_solo_kill: "丘比特單獨屠城", oz_check: "查白牌",
      oz_convert: "轉化白牌", white_card_form: "白牌揀形態",
      scarecrow_guard: "稻草人守護", oz_lion_hunt: "獅子狩獵",
      bride_choose: "新娘揀新郎/證婚人", bride_trio_kill: "三人組刀人",
      shadow_master: "影子揀主人", shadow_co_kill: "影復共刀",
      avenger_assassinate: "復仇者刺殺", zombie_infect: "殭屍感染"
      }[b8Canon(ev.step)] || ev.step;
    if (ev.step === "mech_skill" && ev.learnedRole)
      stepName = "機械狼 · 模仿" + esc(ev.learnedRole); /* ninefix56-B */
    var extra = "";
    if (ev.step === "witch") {
      extra = "<p>今晚被刀：" + (ev.wolfTarget ? ev.wolfTarget + "號" : "無") +
        "。解藥" + (ev.saveLeft ? "可用" : "已用") + "，毒藥" + (ev.poisonLeft ? "可用" : "已用") + "。</p>" +
        '<div class="rr-btns">' +
        (ev.wolfTarget && ev.saveLeft ? '<button type="button" class="rr-gold" data-rr-act="witch-save">救 ' + ev.wolfTarget + "號</button>" : "") +
        '<button type="button" data-rr-act="witch-pass">唔用藥</button></div><p>或毒一人：</p>';
    }
    if (ev.step === "dreamer") extra = "<p>夢遊者今晚免疫狼刀；唔可以連續兩晚夢同一人" +
      (ev.lastDreamTarget ? "（昨晚夢咗 " + ev.lastDreamTarget + "號，今晚唔可以再夢佢）" : "") + "。</p>";
    if (ev.step === "crow") extra = "<p>被誹謗者今日放逐票 +1；唔可以連續兩晚誹謗同一人" +
      (ev.lastCrowTarget ? "（昨晚誹謗咗 " + ev.lastCrowTarget + "號）" : "") +
      '。</p><div class="rr-btns"><button type="button" data-rr-act="crow-pass">唔誹謗</button></div>';
    if (ev.step === "wolf_beauty") extra = "<p>魅惑一人：你被放逐／毒殺／槍殺時，魅惑目標殉情；唔可自魅、唔可連續兩晚魅同一人" +
      (ev.lastCharmTarget ? "（昨晚魅咗 " + ev.lastCharmTarget + "號）" : "") +
      '。</p><div class="rr-btns"><button type="button" data-rr-act="wolf-beauty-pass">唔魅惑</button></div>';
    if (ev.step === "gargoyle") extra = "<p>查驗一位玩家嘅具體身份，結果只會俾你知。</p>";
    if (ev.step === "hybrid") extra = "<p>首夜認一位榜樣：你之後跟榜樣陣營（唔知榜樣係邊邊）。" +
      '唔認就計平民邊。</p><div class="rr-btns">' +
      '<button type="button" data-rr-act="hybrid-pass">唔認榜樣</button></div>';
    if (ev.step === "magician") extra = "<p>揀兩位玩家交換：今晚所有夜行動目標會喺佢哋之間轉嫁。" +
      "每人每局最多被換一次" +
      (seatList56(ev.swappedSeats).length
        ? "（已換過：" + seatList56(ev.swappedSeats).join("、") + "號，唔可以再換）" : "") + /* ninefix56-B */
      '。</p><p id="rrMagFirst">先揀第一位…</p><div class="rr-btns">' +
      '<button type="button" data-rr-act="magician-pass">唔交換</button></div>';
    if (ev.step === "black_market") extra = "<p>贈一件道具俾一位玩家（成局一次）：贈中狼人你會出局。" +
      "先揀道具，再揀人。</p>" + '<div class="rr-btns">' +
      ["查驗", "毒藥", "免放逐"].map(function (item) {
        return '<button type="button" data-rr-act="gift-item" data-item="' + item + '"' +
          (giftItemSel === item ? ' class="rr-gold"' : "") + ">" + item + "</button>";
      }).join("") +
      '<button type="button" data-rr-act="black-market-pass">今晚唔贈</button></div>';
    if (ev.step === "gift_use") extra = "<p>你持有黑市道具「" + esc(ev.item || "") + "」：" +
      (ev.item === "毒藥" ? "揀一位玩家毒殺，或者留返之後用。" :
       "揀一位玩家查驗陣營，或者留返之後用。") +
      '</p><div class="rr-btns">' +
      '<button type="button" data-rr-act="gift-use-pass">唔用，留返</button></div>';
    if (ev.sealed) extra += "<p>血月封印：今晚神職技能失效（女巫解藥除外）。</p>";
    if (ev.step === "nightmare") extra = "<p>先獨自恐懼一位玩家，佢今晚技能失效；" +
      "唔可以連續兩晚恐懼同一人" +
      (ev.lastFearTarget ? "（昨晚恐懼咗 " + ev.lastFearTarget + "號）" : "") +
      "。之後同狼隊一齊刀人。</p>";
    if (ev.step === "wolf_lady") extra = "<p>最先封鎖一位玩家：神職查驗／毒／守護落佢身上會反彈施放者。" +
      "成功反彈一次後技能消耗。</p>";
    if (ev.step === "hunter_demon") extra = "<p>狩獵一位玩家：中狼目標出局，中好人你出局；" +
      "你被動免疫女巫毒。</p><div class=\"rr-btns\">" +
      '<button type="button" data-rr-act="hunter-demon-pass">唔狩獵</button></div>';
    if (ev.step === "psychic") extra = "<p>查驗一位玩家嘅真實身份，結果只會俾你知" +
      "（驗機械狼顯示佢模仿嘅身份）。</p>";
    if (ev.step === "mech_learn") extra = "<p>首夜模仿一位玩家，獲得佢嘅技能（第二晚起可用）；" +
      "你唔同狼隊見面、全程唔可以自爆，其餘狼出局後先帶刀。</p>";
    if (ev.step === "mech_skill") extra = "<p>" +
      (ev.skillKind === "check" ? "查驗一位玩家嘅真實身份，結果只會俾你知。" :
       ev.skillKind === "poison" ? "你有一瓶毒藥（全場一次），揀一位玩家毒殺，或者留返。" :
       "守護一位玩家（可守自己，唔可連守同一人）：擋狼刀，兼可抵擋女巫毒一次。") +
      '</p><div class="rr-btns">' +
      '<button type="button" data-rr-act="mech-skill-pass">唔用技能</button></div>';
    if (ev.step === "dancer") extra = "<p>揀 3 個未入過舞池嘅玩家入舞池（可揀自己：" +
      "你入池全池今晚免狼刀）；池入面少數陣營出局，平手無人死。</p>" +
      '<p id="rrMultiPick">已揀 0/3…</p>';
    if (ev.step === "mask") extra = "<p>先揀 1 人查探佢今晚係咪喺舞池，再揀 1 人俾假面" +
      "翻轉佢今晚舞池陣營（兩樣都唔可以連續兩晚同一人）。你免疫女巫毒。</p>" +
      '<p id="rrMaskStage">第一步：揀查探目標…</p><div class="rr-btns">' +
      '<button type="button" data-rr-act="mask-skip-check">唔查探</button>' +
      '<button type="button" data-rr-act="mask-skip-give" style="display:none">唔俾假面</button></div>';
    if (ev.step === "trickster") extra = "<p>揀 2 個未換過嘅玩家交換放逐死亡座位" +
      "（今日被放逐嘅一位會換另一位出局），或空換（唔可以連續兩晚空換）。" +
      "之後加入狼隊落刀。</p><p id=\"rrMultiPick\">已揀 0/2…</p>" +
      '<div class="rr-btns"><button type="button" data-rr-act="trickster-empty"' +
      (ev.emptyLast ? " disabled" : "") + ">空換</button></div>";
    if (ev.step === "bloodmoon_return") extra = "<p>你係最後一狼被放逐，迴刀一位玩家：" +
      "刀中最後一民或最後一神狼隊勝，否則好人勝。</p>";
    /* 第六批夜面板 */
    var mech2Slot = null;
    if (ev.step === "mech2_learn") extra = "<p>首夜模仿" +
      (ev.learnCount === 2 ? "兩位玩家，學習佢哋嘅技能做兩個身份" :
        "一位玩家，獲得佢嘅技能") +
      "（第二晚起可用）；你唔同狼隊見面、全程唔可以自爆。" +
      (ev.learnCount === 2 ? "最後一狼先帶刀；每晚揀一個身份，切換當晚主動技能鎖定。" : "") +
      "</p>" + (ev.learnCount === 2 ? '<p id="rrMultiPick">已揀 0/2…</p>' : "");
    if (ev.step === "mech2_skill" && ev.mech2) {
      var slots = ev.mech2.slots || [];
      if (slots.length >= 2) {
        extra = "<p>揀今晚身份：切換身份當晚主動技能鎖定，連續同身份先可用。</p>" +
          '<div class="rr-btns">' + slots.map(function (s) {
            return '<button type="button" data-rr-act="mech2-identity" data-idx="' +
              s.idx + '"' + (mech2Sel.identityIdx === s.idx ? ' class="rr-gold"' : "") +
              ">身份" + (s.idx === 0 ? "一" : "二") + "：" + esc(s.role) +
              (ev.mech2.prevIdentityIdx === s.idx ? "（上晚身份）" : "") + "</button>";
          }).join("") + "</div>";
        mech2Slot = mech2Sel.identityIdx !== null
          ? slots[mech2Sel.identityIdx] : null;
        if (mech2Slot && ev.mech2.prevIdentityIdx !== null &&
            ev.mech2.prevIdentityIdx !== mech2Sel.identityIdx) {
          extra += "<p>切換身份：今晚主動技能鎖定，撳下面確認。</p>" +
            '<div class="rr-btns"><button type="button" class="rr-gold" ' +
            'data-rr-act="mech2-confirm">確認身份（今晚鎖技能）</button></div>';
          mech2Slot = null;
        }
      } else mech2Slot = slots[0] || null;
      if (mech2Slot) {
        var k = mech2Slot.skillKind;
        extra += "<p>模仿「" + esc(mech2Slot.role) + "」：" +
          (k === "check" ? "查驗一位玩家，結果只會俾你知。" :
           k === "poison" ? "你有一瓶毒藥（全場一次），揀一位玩家毒殺，或者留返。" :
           k === "guard" ? "守護一位玩家（可守自己，唔可連守同一人）：擋狼刀，兼可抵擋女巫毒一次（剩 " + mech2Slot.antiPoison + " 次）。" :
           k === "phantom" ? "揀形態：守衛形態守一人擋所有夜傷；獵魔形態狩獵一次（剩 " + (mech2Slot.huntUsed ? 0 : 1) + " 次）兼免疫毒。" :
           k === "relearn" ? "模仿到機械狼：可重新模仿一位玩家，新技能翌晚生效，或者唔換。" :
           "今晚冇主動技能，撳確認等天亮。") + "</p>";
        if (k === "phantom") extra += '<div class="rr-btns">' +
          '<button type="button" data-rr-act="mech2-form" data-form="guard"' +
          (mech2Sel.form === "guard" ? ' class="rr-gold"' : "") + ">守衛形態</button>" +
          '<button type="button" data-rr-act="mech2-form" data-form="hunter"' +
          (mech2Sel.form === "hunter" ? ' class="rr-gold"' : "") + ">獵魔形態</button></div>";
        if (k !== "check") extra += '<div class="rr-btns">' +
          '<button type="button" data-rr-act="mech2-pass">' +
          (k ? "唔用技能" : "確認") + "</button></div>";
      }
    }
    if (ev.step === "phantom") extra = "<p>每晚揀形態：守衛形態守一人（包括自己）" +
      "抵擋所有夜間傷害，唔可連守同一人；獵魔形態狩獵剩 " +
      (ev.huntUsed ? 0 : 1) + " 次（中狼目標死，中好人你死），兼免疫毒。</p>" +
      '<div class="rr-btns">' +
      '<button type="button" data-rr-act="phantom-form" data-form="guard"' +
      (phantomForm === "guard" ? ' class="rr-gold"' : "") + ">守衛形態</button>" +
      '<button type="button" data-rr-act="phantom-form" data-form="hunter"' +
      (phantomForm === "hunter" ? ' class="rr-gold"' : "") + ">獵魔形態</button>" +
      '<button type="button" data-rr-act="phantom-pass">' +
      (phantomForm === "guard" ? "空守" : "唔狩獵") + "</button></div>";
    if (ev.step === "wolf_father") extra = ev.devour
      ? "<p>狼女已死：揀 1 人噬殺，之後加入狼隊一齊落刀。你唔可以自爆。</p>"
      : "<p>你唔喺狼隊、唔可以自爆；狼女喺 " + (ev.familyMate || "？") +
        "號。凝視揀 2 個未凝視過嘅玩家：其中一人今日被放逐，另一人一齊被放逐。</p>" +
        '<p id="rrMultiPick">已揀 0/2…</p>';
    if (ev.step === "wolf_daughter") extra = "<p>你喺狼隊，唔可以自爆、唔可以自刀；" +
      "狼父喺 " + (ev.familyMate || "？") + "號。繼承凝視揀 2 個未凝視過嘅玩家：" +
      "一人被放逐另一人一齊被放逐。</p>" + '<p id="rrMultiPick">已揀 0/2…</p>';
    if (ev.step === "saint") extra = "<p>救贖揀 1 人（唔可連續兩晚同一人" +
      (ev.lastTarget ? "，昨晚揀咗 " + ev.lastTarget + "號" : "") +
      "）。警告：目標係好人陣營，你會代替佢死亡；你死後可揀方向帶走最近狼人或平民。</p>";
    if (ev.step === "monk") {
      if (ev.shield && !monkShieldPicks) extra = "<p>聖盾：揀 2 人守護擋狼刀（可揀自己；" +
        "可揀第 3 人做後備，聖徒今晚救贖你先擴充到 3 人）。同女巫救同一人會奶穿。</p>" +
        '<p id="rrMultiPick">已揀 0/2…</p><div class="rr-btns">' +
        '<button type="button" class="rr-gold" data-rr-act="monk-shield-done">揀好聖盾</button></div>';
      else if (ev.sanction) extra = "<p>聖裁：揀 1 人（唔可連續兩晚同一人" +
        (ev.lastSanction ? "，昨晚聖裁咗 " + ev.lastSanction + "號" : "") +
        "）；佢今日被放逐，投佢嘅人明晚免狼刀。</p>";
    }
    if (ev.step === "priest") extra = "<p>你免疫毒藥。聖光揀 1 人（唔可連續兩晚同一人" +
      (ev.lastTarget ? "，昨晚照咗 " + ev.lastTarget + "號" : "") +
      "）：照中夜魘/吸血鬼即殺但之後失去聖光；照中好人/小狼解除附身。</p>";
    if (ev.step === "demon") extra = "<p>附身揀 1 個未附身過嘅玩家（包括自己）；" +
      "守衛守護或女巫毒落喺佢身上會失效，施放者反噬死亡。你唔可以自爆，" +
      "第二晚起唔再跟狼隊落刀。</p>";
    /* ninefix63 狼靈幻境真人（平衡版）：毒師/首夜唔刀/火第二刀/冰封/攝夢可守自己連守 */
    var isWS63 = state && state.board === "12-wolf-spirit";
    if (ev.step === "poisoner") extra = "<p>你係毒師：全程得 1 瓶毒（無解藥），揀一位玩家毒殺，或者留返。毒藥" +
      (ev.poisonLeft ? "可用" : "已用") + "。</p>" +
      (ev.sealed ? "<p>冰封之夜：預言家同毒師今晚被封印，揀咗都唔消耗、唔生效。</p>" : "") +
      '<div class="rr-btns"><button type="button" data-rr-act="poisoner-pass">唔用毒，留返</button></div>';
    if (ev.step === "wolves" && ev.firstNightNoKnife)
      extra = "<p>首夜狼隊只相認，唔可以刀人。確認隊友後撳下面等天亮。</p>" +
        '<div class="rr-btns"><button type="button" class="rr-gold" data-rr-act="wolves-first-pass">首夜唔刀，確認</button></div>';
    if (ev.step === "wolves" && ev.fireExtraKnife)
      extra = "<p>火狼王效果夜：狼隊今晚有兩刀。先揀第一刀目標，再揀第二刀目標（第二刀只刀平民，刀中神職唔生效；可以唔落第二刀）。</p>" +
        '<p id="rrWsKnife">' + (wsFirstKnife ? "第一刀：" + wsFirstKnife + "號；再揀第二刀…" : "先揀第一刀…") + "</p>" +
        (wsFirstKnife ? '<div class="rr-btns"><button type="button" data-rr-act="wolves-second-pass">唔落第二刀，提交第一刀</button></div>' : "");
    if (ev.step === "seer" && isWS63 && ev.sealed)
      extra = "<p>冰封之夜：預言家今晚被封印，查唔到。可以照揀一位查（結果查唔到），或者唔查。</p>" +
        '<div class="rr-btns"><button type="button" data-rr-act="seer-pass">唔查驗</button></div>';
    if (ev.step === "dreamer" && isWS63)
      extra = "<p>攝夢人：每晚必揀一位夢遊者（呢板可以守自己、可以連守同一人；連夢同一人第二晚夢死）。夢遊者今晚免疫狼刀同毒。</p>";
    if (b8IsB8(ev.step)) extra += b8Extra(ev);
    else if (KNOWN_STEPS.indexOf(ev.step) === -1) {
      extra += "<p>" + esc(ev.text ||
        "法官安排緊你嘅行動，請等候指示…") + "</p>";
    }
    var b8Cfg = b8TargetCfg(ev);
    var wolfBox = ""; /* ninefix70-B: voice only, wolf text chat UI removed */
    panel("<h3>第" + ev.day + "夜 · " + stepName + "</h3>" +
      "<p>你係「" + esc(ev.role) + "」" +
      (KNOWN_STEPS.indexOf(ev.step) === -1 && !b8IsB8(ev.step)
        ? "，等法官指示…</p>" : "，揀目標（經伺服器結算）。</p>") + extra +
      ((b8Cfg && b8Cfg.hide) || (ev.step === "wolves" && ev.firstNightNoKnife) ||
        (ev.step === "poisoner" && !ev.poisonLeft) ? "" : /* ninefix63 首夜唔出刀人掣；ninefix64 毒師無毒唔出目標掣（撳咗 error 會卡面板） */
      targetButtons(b8Cfg ? b8Cfg.kind :
          ev.step === "witch" ? "witch-poison" : ev.step, stepName,
        b8Cfg ? b8Cfg.allowSelf :
        ev.step === "guard" || ev.step === "magician" || ev.step === "poisoner" ||
        (ev.step === "dreamer" && state && state.board === "12-wolf-spirit") || /* ninefix63 */
        ev.step === "dancer" || ev.step === "mask" ||
        ev.step === "trickster" ||
        (ev.step === "mech_skill" && ev.skillKind === "guard") ||
        (ev.step === "phantom" && phantomForm === "guard") ||
        ev.step === "demon" ||
        (ev.step === "monk" && ev.shield && !monkShieldPicks) ||
        (ev.step === "mech2_skill" && mech2Slot &&
          (mech2Slot.skillKind === "guard" ||
           (mech2Slot.skillKind === "phantom" && mech2Sel.form === "guard"))),
        b8Cfg ? b8Cfg.exclude :
        ev.step === "gargoyle" ? (ev.checkedSeats || []) :
        ev.step === "dreamer" ? ((state && state.board === "12-wolf-spirit") ? [] : (ev.lastDreamTarget ? [ev.lastDreamTarget] : [])) : /* ninefix63 可連守 */
        ev.step === "crow" ? (ev.lastCrowTarget ? [ev.lastCrowTarget] : []) :
        ev.step === "magician" ? (ev.swappedSeats || []) :
        ev.step === "wolf_beauty" ? (ev.lastCharmTarget ? [ev.lastCharmTarget] : []) :
        ev.step === "nightmare" ? (ev.lastFearTarget ? [ev.lastFearTarget] : []) :
        ev.step === "dancer" || ev.step === "trickster" ?
          (aliveOthers().filter(function (p) {
            return (ev.usedSeats || []).indexOf(p.seat) === -1;
          }).length >= (ev.step === "dancer" ? 3 : 2) ? (ev.usedSeats || []) : []) :
        ev.step === "mask" ? (ev.lastMaskCheck ? [ev.lastMaskCheck] : []) :
        ev.step === "mech_skill" && ev.skillKind === "guard" ?
          (ev.lastMechGuardTarget ? [ev.lastMechGuardTarget] : []) :
        ev.step === "phantom" && phantomForm === "guard" ?
          (ev.guardLast ? [ev.guardLast] : []) :
        ev.step === "wolf_father" || ev.step === "wolf_daughter" ?
          (aliveOthers().filter(function (p) {
            return (ev.usedSeats || []).indexOf(p.seat) === -1 &&
              p.seat !== ev.familyMate &&
              (!state.you || p.seat !== state.you.seat);
          }).length >= 2
            ? (ev.usedSeats || []).concat(ev.familyMate ? [ev.familyMate] : [])
            : (ev.familyMate ? [ev.familyMate] : [])) :
        ev.step === "saint" || ev.step === "priest" ?
          (ev.lastTarget ? [ev.lastTarget] : []) :
        ev.step === "monk" && monkShieldPicks ?
          (ev.lastSanction ? [ev.lastSanction] : []) :
        ev.step === "demon" ?
          (aliveOthers().filter(function (p) {
            return (ev.usedSeats || []).indexOf(p.seat) === -1;
          }).length ? (ev.usedSeats || []) : []) :
        ev.step === "mech2_skill" && mech2Slot ?
          (mech2Slot.skillKind === "check" ? (mech2Slot.checkedSeats || []) :
           mech2Slot.skillKind === "guard" ||
           (mech2Slot.skillKind === "phantom" && mech2Sel.form === "guard")
             ? (mech2Slot.guardLast ? [mech2Slot.guardLast] : []) : []) :
        null)) + wolfBox);
    wirePanelButtons();
    /* ninefix70-B: wolf text send removed (voice only) */
  }
  function wirePanelButtons() {
    var el = $("rrPanel"); if (!el) return;
    el.querySelectorAll("button[data-rr-act]").forEach(function (b) {
      b.addEventListener("click", function () {
        var act = b.getAttribute("data-rr-act"), seat = Number(b.getAttribute("data-seat") || 0);
        if (act === "vote") {
          if (voted) return; voted = true;
          HKServer.vote(seat);
          panel("<h3>已投票</h3><p>" + (seat ? "投咗 " + seat + "號" : "棄票") + "，等其他玩家投票…</p>");
          return;
        }
        if (act === "shot") {
          HKServer._send({ type: "shot_action", target: seat });
          panel("<h3>已開槍</h3><p>" + (seat ? "帶走 " + seat + "號" : "壓槍，唔帶走任何人") + "。</p>");
          return;
        }
        if (act === "sheriff-signup") {
          var run = b.getAttribute("data-run") === "1";
          if (rrSend({ type: "sheriff_signup", run: run })) {
            mySignup = run;
            panel("<h3>警長競選 · 上警</h3><p>" + (run
              ? "你已舉手上警，等警上發言…（可改）" : "你已選擇唔上警，留警下投票。（可改）") +
              '</p><div class="rr-btns">' +
              '<button type="button" class="rr-gold" data-rr-act="sheriff-signup" data-run="1">舉手上警</button>' +
              '<button type="button" data-rr-act="sheriff-signup" data-run="0">唔上警</button></div>');
            wirePanelButtons();
          }
          return;
        }
        if (act === "sheriff-withdraw") {
          if (rrSend({ type: "sheriff_withdraw" })) {
            if (state && state.you) sheriffCandidates =
              sheriffCandidates.filter(function (x) { return x !== state.you.seat; });
            panel("<h3>已退水</h3><p>你已退出警長競選，成為警下投票者。</p>");
            renderSeats();
          }
          return;
        }
        if (act === "sheriff-vote") {
          if (sheriffVoted) return; sheriffVoted = true;
          if (rrSend({ type: "sheriff_vote", target: seat }))
            panel("<h3>已投票</h3><p>" + (seat ? "投咗 " + seat + "號做警長" : "棄票") +
              "，等其他警下玩家投票…</p>");
          else sheriffVoted = false;
          return;
        }
        if (act === "badge-transfer") {
          if (rrSend({ type: "badge_transfer", target: seat }))
            panel("<h3>警徽移交</h3><p>警徽俾咗 " + seat + "號。</p>");
          return;
        }
        if (act === "badge-tear") {
          panel("<h3>確認撕毀警徽？</h3><p>撕毀後今局無警長，唔可以反悔。</p>" +
            '<div class="rr-btns"><button type="button" class="rr-danger" data-rr-act="badge-tear-confirm">確認撕毀</button>' +
            '<button type="button" data-rr-act="badge-tear-cancel">取消</button></div>');
          wirePanelButtons(); return;
        }
        if (act === "badge-tear-confirm") {
          if (rrSend({ type: "badge_transfer", target: 0 })) {
            sheriffSeat = 0;
            panel("<h3>警徽已撕毀</h3><p>今局無警長。</p>"); renderSeats();
          }
          return;
        }
        if (act === "badge-tear-cancel") { showBadgeTransfer(state.you.seat, 0); return; }
        if (act === "wolf-boom-confirm") {
          if (rrSend({ type: "wolf_boom" }))
            panel("<h3>狼人自爆</h3><p>你已自爆出局，進入自爆遺言…</p>");
          return;
        }
        if (act === "wolf-boom-cancel") { hidePanel(); return; }
        if (act === "knight-duel") {
          if (rrSend({ type: "knight_duel", target: seat }))
            panel("<h3>騎士決鬥</h3><p>你向 " + seat + "號發動決鬥，等伺服器結算…</p>");
          return;
        }
        if (act === "speech-done") { speechToken++; currentSpeechSeat = 0; if (window.__dayTopbar && page === "day.html") __dayTopbar(state && state.day, "發言"); if (window.HKVoice && HKVoice.isStarted()) HKVoice.setMuted(true); HKServer.speechDone(); hidePanel(); return; }
        if (act === "speech-direction") {
          var dir = b.getAttribute("data-dir");
          if (rrSend({ type: "speech_direction", direction: dir }))
            panel("<h3>發言方向</h3><p>你揀咗" + (dir === "reverse" ? "逆序" : "順序") +
              "發言，你最後歸票。</p>");
          return;
        }
        if (act === "gift-item") {
          giftItemSel = b.getAttribute("data-item") || "查驗";
          if (prompt) showPrompt(prompt);
          return;
        }
        if (act === "magician" && !acted) {
          if (!magicianFirst) {
            magicianFirst = seat;
            var mf = $("rrMagFirst");
            if (mf) mf.textContent = "第一位：" + seat + "號，再揀第二位（唔可以同一人）…";
            return;
          }
          if (seat === magicianFirst) { toast("唔可以交換同一人，揀另一位。"); return; }
          acted = true;
          HKServer.nightAction({ kind: "magician_swap", targets: [magicianFirst, seat] });
          panel("<h3>已提交</h3><p>交換 " + magicianFirst + "號 ↔ " + seat +
            "號，等其他玩家夜晚行動…</p>");
          return;
        }
        if ((act === "dancer" || act === "trickster") && !acted) {
          var need = act === "dancer" ? 3 : 2;
          if (multiPicks.indexOf(seat) !== -1) { toast("已經揀咗呢位，揀另一位。"); return; }
          multiPicks.push(seat);
          var mp = $("rrMultiPick");
          if (mp) mp.textContent = "已揀 " + multiPicks.length + "/" + need +
            "：" + multiPicks.join("、") + "號" +
            (multiPicks.length < need ? "，再揀…" : "");
          if (multiPicks.length < need) return;
          acted = true;
          HKServer.nightAction(act === "dancer"
            ? { kind: "dancer_pool", targets: multiPicks.slice() }
            : { kind: "trickster_swap", targets: multiPicks.slice() });
          panel("<h3>已提交</h3><p>等其他玩家夜晚行動…</p>");
          return;
        }
        if (act === "trickster-empty" && !acted) {
          acted = true;
          HKServer.nightAction({ kind: "trickster_swap", targets: [] });
          panel("<h3>已提交</h3><p>今晚空換，等其他玩家夜晚行動…</p>");
          return;
        }
        if (act === "mask" && !acted) {
          if (!maskCheckSel && maskCheckSel !== -1) {
            maskCheckSel = seat;
            var ms = $("rrMaskStage");
            if (ms) ms.textContent = "查探 " + seat + "號；第二步：揀俾假面嘅目標…";
            var sk = document.querySelector('[data-rr-act="mask-skip-check"]');
            if (sk) sk.style.display = "none";
            var sg = document.querySelector('[data-rr-act="mask-skip-give"]');
            if (sg) sg.style.display = "";
            return;
          }
          acted = true;
          HKServer.nightAction({ kind: "mask_action",
            check: maskCheckSel > 0 ? maskCheckSel : null, target: seat });
          panel("<h3>已提交</h3><p>等其他玩家夜晚行動…</p>");
          return;
        }
        if (act === "mask-skip-check" && !acted) {
          maskCheckSel = -1;
          var ms2 = $("rrMaskStage");
          if (ms2) ms2.textContent = "唔查探；揀俾假面嘅目標…";
          b.style.display = "none";
          var sg2 = document.querySelector('[data-rr-act="mask-skip-give"]');
          if (sg2) sg2.style.display = "";
          return;
        }
        if (act === "mask-skip-give" && !acted) {
          acted = true;
          HKServer.nightAction({ kind: "mask_action",
            check: maskCheckSel > 0 ? maskCheckSel : null, target: null });
          panel("<h3>已提交</h3><p>等其他玩家夜晚行動…</p>");
          return;
        }
        /* 第六批白天選擇：王子發動/唔發動、狼女/聖徒方向 */
        if (act === "prince-activate" || act === "prince-decline") {
          if (rrSend({ type: "day_choice", kind: "prince",
              activate: act === "prince-activate" }))
            panel("<h3>王子逆轉</h3><p>" + (act === "prince-activate"
              ? "你發動逆轉時空，重新投票，今日免疫放逐。"
              : "你唔發動逆轉，照被放逐。") + "</p>");
          return;
        }
        if (act === "direction-choice") {
          var dir2 = b.getAttribute("data-dir");
          if (rrSend({ type: "day_choice", kind: "direction", direction: dir2 }))
            panel("<h3>方向帶走</h3><p>你揀咗" +
              (dir2 === "reverse" ? "逆序" : "正序") + "，等伺服器結算…</p>");
          return;
        }
        /* 第八批白天選擇：王子禮物逆轉/機械人引爆/復仇者刺殺/通用 */
        if (act === "b8-day-activate" || act === "b8-day-decline") {
          var dkind = b.getAttribute("data-kind") || "";
          if (rrSend({ type: "day_choice", kind: dkind,
              activate: act === "b8-day-activate" }))
            panel("<h3>" + esc(b.getAttribute("data-title") || "白天選擇") +
              "</h3><p>" + (act === "b8-day-activate"
                ? "你已發動，等伺服器結算…" : "你唔發動，等伺服器結算…") + "</p>");
          return;
        }
        if (act === "b8-day-target") {
          var tkind = b.getAttribute("data-kind") || "";
          if (rrSend({ type: "day_choice", kind: tkind,
              target: seat || null, activate: !!seat }))
            panel("<h3>已提交</h3><p>" + (seat
              ? "目標 " + seat + "號，等伺服器結算…" : "唔發動，等伺服器結算…") + "</p>");
          return;
        }
        /* 第八批夜晚面板選擇 */
        if (act === "b8-opt" && !acted && prompt) {
          var opt = b.getAttribute("data-opt") || "";
          var pstep = b8Canon(prompt.step);
          if (pstep === "qin_choice" || pstep === "xiang_choice") {
            if (b8.mode !== opt) { b8.mode = opt; b8.stage = 0;
              b8.checkTarget = 0; b8.swapFirst = 0; }
          } else b8.gift = opt;
          showPrompt(prompt, true);
          return;
        }
        if (act === "b8-form" && !acted) {
          b8Submit({ kind: "white_card_form",
            form: b.getAttribute("data-form") || "",
            formName: b.getAttribute("data-name") || "" },
            "已揀形態「" + (b.getAttribute("data-name") || "") + "」，等天亮…");
          return;
        }
        if (act === "b8-alien" && !acted) {
          var kill = b.getAttribute("data-kill") === "1";
          b8Submit({ kind: "alien_vote_kill",
            target: prompt ? (prompt.target || null) : null,
            kill: kill, activate: kill },
            kill ? "已決定擊殺異形票目標，等天亮…" : "已決定唔殺，等天亮…");
          return;
        }
        if (act === "b8-pass" && !acted && prompt) {
          var passStep = b8Canon(prompt.step);
          b8Submit({ kind: passStep, target: null,
            gift: prompt.gift || prompt.item || null,
            item: prompt.item || prompt.gift || null,
            mode: b8.mode || null });
          return;
        }
        if (act === "b8-confirm" && !acted && prompt &&
            b8Canon(prompt.step) === "zombie_infect") {
          b8Submit({ kind: "zombie_infect", targets: b8.picks.slice() },
            b8.picks.length ? "已感染 " + b8.picks.join("、") + "號，等天亮…"
                             : "今晚唔感染任何人，等天亮…");
          return;
        }
        if (prompt && b8IsB8(act) && !acted) {
          var step8 = b8Canon(act);
          if (step8 === "zombie_infect") {
            var zi = b8.picks.indexOf(seat);
            if (zi !== -1) b8.picks.splice(zi, 1);
            else if (b8.picks.length >= 2) { toast("最多感染 2 人，撳已揀座位可取消。"); return; }
            else b8.picks.push(seat);
            showPrompt(prompt, true);
            return;
          }
          if (step8 === "cupid_link" || step8 === "oz_check" ||
              step8 === "scarecrow_guard" || step8 === "bride_choose") {
            var need8 = step8 === "oz_check" ? 3 : 2;
            if (b8.picks.indexOf(seat) !== -1) { toast("已經揀咗呢位，揀另一位。"); return; }
            b8.picks.push(seat);
            if (b8.picks.length < need8) { showPrompt(prompt, true); return; }
            var picks8 = b8.picks.slice();
            if (step8 === "bride_choose")
              b8Submit({ kind: step8, groom: picks8[0], witness: picks8[1],
                targets: picks8 },
                "新郎 " + picks8[0] + "號、證婚人 " + picks8[1] + "號，等天亮…");
            else b8Submit({ kind: step8, targets: picks8 });
            return;
          }
          if (step8 === "super_trader_gift") {
            if (!b8.gift) { toast("先揀一份禮物。"); return; }
            b8.items.push({ item: b8.gift, target: seat });
            b8.gift = null;
            if (b8.items.length < 3) { showPrompt(prompt, true); return; }
            b8Submit({ kind: step8, gifts: b8.items.slice(),
              items: b8.items.map(function (x) { return x.item; }),
              targets: b8.items.map(function (x) { return x.target; }) },
              "三份禮物已派，等天亮…");
            return;
          }
          if (step8 === "lion_gift" || step8 === "white_witch_gift") {
            if (!b8.gift) { toast("先揀一份禮物。"); return; }
            b8Submit({ kind: step8, gift: b8.gift, target: seat },
              "已派「" + b8.gift + "」俾 " + seat + "號（派錯陣營禮物會消失），等天亮…");
            return;
          }
          if (step8 === "qin_choice") {
            if (!b8.mode) { toast("先揀焚書坑儒定兵馬俑。"); return; }
            b8Submit({ kind: step8, mode: b8.mode, choice: b8.mode, target: seat });
            return;
          }
          if (step8 === "xiang_choice") {
            if (!b8.mode) { toast("先揀穿越時空定更改史書。"); return; }
            if (b8.mode === "time_travel") {
              b8Submit({ kind: step8, mode: b8.mode, choice: b8.mode, target: seat },
                "已穿越救 " + seat + "號，等天亮…");
              return;
            }
            if (b8.stage === 0) { b8.checkTarget = seat; b8.stage = 1;
              showPrompt(prompt, true); return; }
            if (b8.stage === 1) { b8.swapFirst = seat; b8.stage = 2;
              showPrompt(prompt, true); return; }
            if (seat === b8.swapFirst) { toast("交換唔可以同一人，揀另一位。"); return; }
            b8Submit({ kind: step8, mode: b8.mode, choice: b8.mode,
              checkTarget: b8.checkTarget,
              targets: [b8.swapFirst, seat],
              swapTargets: [b8.swapFirst, seat] });
            return;
          }
          /* 單目標：bomb_pass/gift_holder_use/trader_gift_use/cupid_solo_kill/
             oz_convert/oz_lion_hunt/bride_trio_kill/shadow_master/
             shadow_co_kill/avenger_assassinate */
          b8Submit({ kind: step8, target: seat,
            gift: prompt.gift || prompt.item || null,
            item: prompt.item || prompt.gift || null });
          return;
        }
        /* 未知 step 帶 candidates：以 step 做 kind 提交，唔卡死 */
        if (prompt && act === prompt.step &&
            KNOWN_STEPS.indexOf(act) === -1 && !acted) {
          acted = true;
          HKServer.nightAction({ kind: act, target: seat });
          panel("<h3>已提交</h3><p>等其他玩家夜晚行動…</p>");
          return;
        }
        /* 第六批夜晚多段選擇 */
        if (act === "mech2-identity") {
          mech2Sel.identityIdx = Number(b.getAttribute("data-idx"));
          if (prompt) showPrompt(prompt, true);
          return;
        }
        if (act === "mech2-form") {
          mech2Sel.form = b.getAttribute("data-form") || "guard";
          if (prompt) showPrompt(prompt, true);
          return;
        }
        if (act === "phantom-form") {
          phantomForm = b.getAttribute("data-form") || "guard";
          if (prompt) showPrompt(prompt, true);
          return;
        }
        if ((act === "mech2-confirm" || act === "mech2-pass") && !acted) {
          acted = true;
          HKServer.nightAction({ kind: "mech2_skill",
            identityIdx: mech2Sel.identityIdx, target: null,
            form: mech2Sel.form });
          panel("<h3>已提交</h3><p>等其他玩家夜晚行動…</p>");
          return;
        }
        if (act === "phantom-pass" && !acted) {
          acted = true;
          HKServer.nightAction({ kind: "phantom_form",
            form: phantomForm, target: null });
          panel("<h3>已提交</h3><p>等其他玩家夜晚行動…</p>");
          return;
        }
        if (act === "monk-shield-done" && !acted) {
          if (multiPicks.length < 2) { toast("聖盾至少揀 2 人。"); return; }
          monkShieldPicks = multiPicks.slice();
          if (prompt && prompt.sanction) { showPrompt(prompt, true); return; }
          acted = true;
          HKServer.nightAction({ kind: "monk",
            targets: monkShieldPicks, target: null });
          panel("<h3>已提交</h3><p>等其他玩家夜晚行動…</p>");
          return;
        }
        if ((act === "mech2_learn" || act === "wolf_father" ||
             act === "wolf_daughter" ||
             (act === "monk" && prompt && prompt.shield && !monkShieldPicks)) &&
            !acted) {
          var need2 = act === "monk" ? 3 : 2;
          var min2 = 2;
          if (act === "mech2_learn" && prompt && prompt.learnCount === 1) {
            acted = true;
            HKServer.nightAction({ kind: "mech2_learn", targets: [seat] });
            panel("<h3>已提交</h3><p>等其他玩家夜晚行動…</p>");
            return;
          }
          if (act === "wolf_father" && prompt && prompt.devour) {
            acted = true;
            HKServer.nightAction({ kind: "wolf_father_devour", target: seat });
            panel("<h3>已提交</h3><p>噬殺 " + seat + "號，之後加入狼隊…</p>");
            return;
          }
          if (multiPicks.indexOf(seat) !== -1) { toast("已經揀咗呢位，揀另一位。"); return; }
          multiPicks.push(seat);
          var mp2 = $("rrMultiPick");
          if (mp2) mp2.textContent = "已揀 " + multiPicks.length + "/" + need2 +
            "：" + multiPicks.join("、") + "號" +
            (multiPicks.length < min2 ? "，再揀…" :
             act === "monk" ? "，可揀第 3 人後備或撳揀好聖盾" : "");
          if (multiPicks.length < need2) return;
          if (act === "monk") return; /* 等撳揀好聖盾（2-3 人） */
          acted = true;
          HKServer.nightAction(act === "mech2_learn"
            ? { kind: "mech2_learn", targets: multiPicks.slice() }
            : act === "wolf_father"
              ? { kind: "wolf_father_gaze", targets: multiPicks.slice() }
              : { kind: "wolf_daughter_gaze", targets: multiPicks.slice() });
          panel("<h3>已提交</h3><p>等其他玩家夜晚行動…</p>");
          return;
        }
        /* ninefix63 狼靈真人提交 */
        if ((act === "poisoner-pass" || act === "seer-pass" || act === "wolves-first-pass") && !acted) {
          acted = true;
          HKServer.nightAction(act === "poisoner-pass" ? { kind: "poisoner_poison", target: null }
            : act === "seer-pass" ? { kind: "seer_check", target: null }
            : { kind: "wolf_kill", target: null });
          panel("<h3>已提交</h3><p>等其他玩家夜晚行動…</p>"); return;
        }
        if (act === "wolves-second-pass" && !acted && wsFirstKnife) {
          acted = true;
          HKServer.nightAction({ kind: "wolf_kill", target: wsFirstKnife, secondTarget: null });
          panel("<h3>已提交</h3><p>第一刀 " + wsFirstKnife + "號，唔落第二刀，等其他狼隊友…</p>"); return;
        }
        if (act === "wolves" && prompt && prompt.fireExtraKnife && !acted) {
          if (!wsFirstKnife) { wsFirstKnife = seat; showPrompt(prompt, true); return; }
          if (seat === wsFirstKnife) { toast("第二刀要揀唔同目標。"); return; }
          acted = true;
          HKServer.nightAction({ kind: "wolf_kill", target: wsFirstKnife, secondTarget: seat });
          panel("<h3>已提交</h3><p>第一刀 " + wsFirstKnife + "號、第二刀 " + seat + "號，等其他狼隊友…</p>"); return;
        }
        if (acted) return; acted = true;
        var action = null;
        if (act === "guard") action = { kind: "guard", target: seat };
        else if (act === "wolves") action = { kind: "wolf_kill", target: seat };
        else if (act === "seer") action = { kind: "seer_check", target: seat };
        else if (act === "poisoner") action = { kind: "poisoner_poison", target: seat }; /* ninefix63 */
        else if (act === "witch-save") action = { kind: "witch", save: true };
        else if (act === "witch-poison") action = { kind: "witch", poison: seat };
        else if (act === "witch-pass") action = { kind: "witch" };
        else if (act === "gargoyle") action = { kind: "gargoyle_check", target: seat };
        else if (act === "dreamer") action = { kind: "dream", target: seat };
        else if (act === "crow") action = { kind: "crow_slander", target: seat };
        else if (act === "crow-pass") action = { kind: "crow_slander", target: null };
        else if (act === "wolf_beauty") action = { kind: "wolf_beauty_charm", target: seat };
        else if (act === "wolf-beauty-pass") action = { kind: "wolf_beauty_charm", target: null };
        else if (act === "hybrid") action = { kind: "hybrid_model", target: seat };
        else if (act === "hybrid-pass") action = { kind: "hybrid_model", target: null };
        else if (act === "magician-pass") action = { kind: "magician_swap", targets: null };
        else if (act === "black_market") action = { kind: "black_market_gift", target: seat, item: giftItemSel };
        else if (act === "black-market-pass") action = { kind: "black_market_gift", target: null };
        else if (act === "gift_use") action = { kind: "gift_use", target: seat };
        else if (act === "gift-use-pass") action = { kind: "gift_use", target: null };
        else if (act === "nightmare") action = { kind: "nightmare_fear", target: seat };
        else if (act === "wolf_lady") action = { kind: "wolf_lady_seal", target: seat };
        else if (act === "hunter_demon") action = { kind: "hunter_demon_hunt", target: seat };
        else if (act === "hunter-demon-pass") action = { kind: "hunter_demon_hunt", target: null };
        else if (act === "psychic") action = { kind: "psychic_check", target: seat };
        else if (act === "mech_learn") action = { kind: "mech_learn", target: seat };
        else if (act === "mech_skill") action = { kind: "mech_skill", target: seat };
        else if (act === "mech-skill-pass") action = { kind: "mech_skill", target: null };
        else if (act === "bloodmoon_return") action = { kind: "bloodmoon_return", target: seat };
        else if (act === "mech2_skill") action = { kind: "mech2_skill",
          identityIdx: mech2Sel.identityIdx, target: seat, form: mech2Sel.form };
        else if (act === "phantom") action = { kind: "phantom_form",
          form: phantomForm, target: seat };
        else if (act === "saint") action = { kind: "saint_redeem", target: seat };
        else if (act === "monk") action = { kind: "monk",
          targets: monkShieldPicks, target: seat };
        else if (act === "priest") action = { kind: "priest_holy", target: seat };
        else if (act === "demon") action = { kind: "demon_possess", target: seat };
        if (action) HKServer.nightAction(action);
        panel("<h3>已提交</h3><p>等其他玩家夜晚行動…</p>");
      });
    });
  }

  /* ---------- 控麥 ---------- */
  var lastMicAllowed = null;
  function applyMicPolicy() {
    if (!state || !state.you) return;
    var allowed = state.you.micAllowed !== false;
    if (window.HKVoice) HKVoice.setMicAllowed(allowed);
    if (lastMicAllowed !== null && allowed !== lastMicAllowed) {
      if (!allowed) toast(state.you.hostMuted ? "房主已靜音你嘅麥克風。"
        : state.phase === "night" ? "夜晚自動靜音，天亮發言先開麥。"
        : "控麥中：未到你發言，麥克風自動靜音。");
      else toast("可以開麥喇。");
    }
    lastMicAllowed = allowed;
    updateHostMicBtn();
  }
  function updateHostMicBtn() {
    var phone = $("phone") || document.body;
    var b = $("rrMicBtn");
    var show = state && state.you && state.you.host &&
      (page.indexOf("lobby") === 0 || page === "night.html" || page === "day.html");
    if (!show) { if (b) b.style.display = "none"; return; }
    if (!b) {
      b = document.createElement("button");
      b.id = "rrMicBtn"; b.type = "button"; b.textContent = "🎙 控麥";
      b.addEventListener("click", showMicPanel);
      phone.appendChild(b);
    }
    b.style.display = "block";
  }
  function showMicPanel() {
    if (!state || !state.you || !state.you.host) return;
    var rows = rrPlayers().filter(function (p) { return !p.isBot; }).map(function (p) { /* ninefix56-C */
      var me = p.seat === state.you.seat;
      var st = p.hostMuted ? "房主靜音中" : (p.micAllowed === false ? "控麥靜音" :
        (p.muted ? "已靜音" : "開麥中"));
      return '<div class="rr-row"><span>' + num56(p.seat) + "號 " + esc(p.name) + /* ninefix56-C */
        (me ? "（我）" : "") + " · " + st + "</span>" +
        (me ? "" : '<button type="button" data-rr-mute="' + num56(p.seat) + '" data-on="' + /* ninefix56-merge */
          (p.hostMuted ? "0" : "1") + '">' + (p.hostMuted ? "解除靜音" : "靜音") + "</button>") +
        "</div>";
    }).join("");
    var speech = state.phase === "speech"
      ? "<p>發言順序控麥：而家 " + state.currentSpeaker + "號發言，其他人自動靜音。</p>" +
        '<div class="rr-btns"><button type="button" class="rr-gold" data-rr-next="1">下一位發言 ›</button></div>'
      : state.phase === "night" ? "<p>夜晚全員自動靜音。</p>"
      : "<p>大堂自由開麥；入夜自動靜音，白天跟發言順序控麥。</p>";
    panel("<h3>🎙 房主控麥</h3>" + speech + rows +
      '<div class="rr-btns" style="margin-top:8px"><button type="button" data-rr-close="1">關閉</button></div>');
    var el = $("rrPanel");
    el.querySelectorAll("button[data-rr-mute]").forEach(function (b) {
      b.addEventListener("click", function () {
        HKServer.hostMute(Number(b.getAttribute("data-rr-mute")),
          b.getAttribute("data-on") === "1");
        setTimeout(showMicPanel, 350);
      });
    });
    var nx = el.querySelector("button[data-rr-next]");
    if (nx) nx.addEventListener("click", function () {
      HKServer.hostSpeechNext(); setTimeout(showMicPanel, 350); });
    var cl = el.querySelector("button[data-rr-close]");
    if (cl) cl.addEventListener("click", hidePanel);
  }

  /* ---------- WhatsApp 邀請 ---------- */
  function inviteLink(code) {
    return location.origin + location.pathname.replace(/[^/]*$/, "") +
      "join-room.html?room=" + encodeURIComponent(code) + "&auto=1";
  }
  function showInvitePanel(code) {
    markNewbie("invite");
    if (window.HKInvite) { HKInvite.showPanel({ code: code }); return; }
    var link = inviteLink(code);
    var text = "HK狼人殺真人房 " + code + "，撳連結即入房一齊玩（唔夠人 Bot 補位）" +
      (state && state.hasPassword ? "，密碼私房要入房主俾嘅 4 位密碼（密碼唔喺連結入面）" : "") +
      "：" + link;
    var wa = "https://wa.me/?text=" + encodeURIComponent(text);
    panel("<h3>邀請好友入房</h3><p>房號 <b>" + esc(code) + "</b><br>朋友撳連結會自動填房號入房。</p>" +
      '<div class="rr-btns">' +
      '<button type="button" class="rr-wa" data-rr-wa="1">WhatsApp 邀請</button>' +
      '<button type="button" data-rr-copy="1">複製連結</button>' +
      '<button type="button" data-rr-share="1">其他分享</button>' +
      '<button type="button" data-rr-close="1">關閉</button></div>');
    var el = $("rrPanel");
    el.querySelector("[data-rr-wa]").addEventListener("click", function () {
      window.open(wa, "_blank"); });
    el.querySelector("[data-rr-copy]").addEventListener("click", function () {
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () {
        toast("邀請連結已複製。"); }).catch(function () { toast("複製唔到，請手動複製邀請連結。"); });
      else toast("複製唔到，請手動複製邀請連結。");
    });
    el.querySelector("[data-rr-share]").addEventListener("click", function () {
      if (navigator.share) navigator.share({ title: "HK狼人殺", text: text }).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () {
        toast("邀請連結已複製。"); }).catch(function () { toast("複製唔到，請手動複製邀請連結。"); });
      else toast("複製唔到，請手動複製邀請連結。");
    });
    el.querySelector("[data-rr-close]").addEventListener("click", hidePanel);
  }

  /* ---------- 覆盤 / MVP / 分享圖 / 句式卡 / 狼隊頻道 ---------- */
  function markNewbie(k) { try { localStorage.setItem("hk-newbie-" + k, "1"); } catch (e) {} }
  var PHRASES = ["我係好人，唔好投我。", "我有身份，今晚會自證。",
    "跟住預言家查殺走。", "呢個發言好狼，重點聽。", "過咪，聽埋其他人先。"];
  function showReplay() {
    var log = arr56(state && state.log).filter(function (l) {
      return l && typeof l === "object"; }); /* ninefix56-B */
    var roles = arr56(state && state.roles).filter(function (r) {
      return r && typeof r === "object";
    }).map(function (r) {
      return num56(r.seat) + "號 " + esc(r.name) + "「" + esc(r.role) + "」"; }).join("<br>");
    panel("<h3>📜 覆盤</h3><p style='text-align:left'>" +
      (log.length ? log.map(function (l) { return "· " + esc(l.text); }).join("<br>")
        : "未有記錄。") + (roles ? "<br><br>" + roles : "") + "</p>" +
      '<div class="rr-btns"><button type="button" data-rr-close="1">關閉</button></div>');
    $("rrPanel").querySelector("[data-rr-close]").addEventListener("click", hidePanel);
  }
  function shareImage() {
    /* ninefix43: canvas share image follows UI language (EN branch only;
       zh-HK/zh-CN keep the original strings/layout exactly). */
    var _en = !!(window.HKI18n && HKI18n.get() === "en");
    var T = function (t) { return window.HKI18n ? HKI18n.t(t) : t; };
    var c = document.createElement("canvas"); c.width = 720; c.height = 960;
    var x = c.getContext("2d");
    var g = x.createLinearGradient(0, 0, 0, 960);
    g.addColorStop(0, "#2a1748"); g.addColorStop(1, "#0d0618");
    x.fillStyle = g; x.fillRect(0, 0, 720, 960);
    x.strokeStyle = "#d4af37"; x.lineWidth = 6; x.strokeRect(24, 24, 672, 912);
    x.textAlign = "center"; x.fillStyle = "#f5d76e";
    x.font = "900 54px 'Noto Serif TC',serif";
    x.fillText(_en ? T("HK狼人殺") : "HK狼人殺", 360, 120);
    x.font = "900 64px 'Noto Serif TC',serif"; x.fillStyle = "#fff3c4";
    x.fillText(_en ? T(state && state.winner === "wolf" ? "狼人勝" : "好人勝") : (state && state.winner === "wolf" ? "狼人勝" : "好人勝"), 360, 220);
    if (state && state.mvp) {
      x.font = "700 36px 'Noto Serif TC',serif"; x.fillStyle = "#f5d76e";
      x.fillText(_en ? ("🏆 MVP No. " + state.mvp.seat + " " + state.mvp.name +
        " (" + state.mvp.score + " pts)") : ("🏆 MVP " + state.mvp.seat + "號 " + state.mvp.name +
        "（" + state.mvp.score + "分）"), 360, 300);
    }
    x.font = "28px 'Noto Serif TC',serif"; x.fillStyle = "#f3e9c8";
    arr56(state && state.roles).filter(function (r) { return r && typeof r === "object"; }).slice(0, 12).forEach(function (r, i) { /* ninefix56-merge */
      var line = _en ? ("No. " + r.seat + " " + r.name + " \u201C" + T(r.role) + "\u201D")
                     : (r.seat + "號 " + r.name + "「" + r.role + "」");
      if (_en) { var fs = 28; x.font = fs + "px 'Noto Serif TC',serif";
        while (x.measureText(line).width > 640 && fs > 16) { fs -= 2; x.font = fs + "px 'Noto Serif TC',serif"; } }
      x.fillText(line, 360, 380 + i * 42);
      if (_en) x.font = "28px 'Noto Serif TC',serif";
    });
    x.font = "24px 'Noto Serif TC',serif"; x.fillStyle = "#b9a86a";
    x.fillText(_en ? T("香港廣東話狼人殺 · 一齊湊局") : "香港廣東話狼人殺 · 一齊湊局", 360, 900);
    c.toBlob(function (blob) {
      var file = new File([blob], "hk-werewolf-result.png", { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: _en ? T("HK狼人殺戰績") : "HK狼人殺戰績" }).catch(function () {});
      } else {
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = "hk-werewolf-result.png";
        a.click(); toast(_en ? T("分享圖已下載。") : "分享圖已下載。");
      }
    }, "image/png");
  }
  function endPanel(winner, rolesHtml) {
    var mvp = state && state.mvp && typeof state.mvp === "object"
      ? "<p>🏆 MVP：" + num56(state.mvp.seat) + "號 " + esc(state.mvp.name) +
        "（" + num56(state.mvp.score) + "分）</p>" : ""; /* ninefix56-C */
    panel("<h3>" + (winner === "wolf" ? "狼人勝" : "好人勝") + "</h3>" + mvp +
      "<p>" + rolesHtml + "</p>" +
      '<div class="rr-btns"><button type="button" data-rr-replay="1">📜 覆盤</button>' +
      '<button type="button" data-rr-shareimg="1">🖼 分享圖</button>' +
      '<button type="button" class="rr-gold" onclick="location.href=\'index.html\'">返首頁</button></div>');
    var el = $("rrPanel");
    el.querySelector("[data-rr-replay]").addEventListener("click", showReplay);
    el.querySelector("[data-rr-shareimg]").addEventListener("click", shareImage);
  }


  /* ---------- 警長 UI（第三批協議，server A 同步開發） ----------
     phase: sheriff_signup|sheriff_speech|sheriff_vote|sheriff_pk_speech|
       sheriff_pk_vote|last_words|badge_transfer|boom_last_words
     未知事件/欄位容錯：唔識就忽略，唔 crash。6 人局無警長，全部唔顯示。 */
  function hasSheriff() {
    if (!state) return false;
    if (state.size === 6) return false;
    if (state.board && String(state.board).indexOf("6-") === 0) return false;
    return true;
  }
  function myPlayer() {
    if (!state || !state.you) return null;
    return rrPlayers().filter(function (p) { return p.seat === state.you.seat; })[0] || null; /* ninefix56-C */
  }
  function amAlive() { var me = myPlayer(); return !!(me && me.alive !== false); }
  var WOLF_ROLES = ["狼人", "狼王", "白狼王", "惡靈騎士", "石像鬼", "狼美人",
    "血月使徒", "夢魘", "機械狼", "狼妃", "假面", "詭術師", "狼父", "狼女", "壞女巫"];
  function amWolf() {
    if (state && state.you && (state.you.faction === "wolf" || state.you.isWolf)) return true;
    return WOLF_ROLES.indexOf(myRole) !== -1;
  }
  function rrSend(obj) {
    var ok = !!(window.HKServer && HKServer._send && HKServer._send(obj));
    if (!ok) toast("未連接伺服器，操作未傳出，請再試。");
    return ok;
  }
  function seatName(seat) {
    seat = num56(seat); /* ninefix56-B: seat 字串 payload 唔入 panel */
    var p = state && rrPlayers().filter(function (x) { return x.seat === seat; })[0]; /* ninefix56-B+C */
    return seat + "號" + (p ? " " + esc(p.name) : "");
  }
  function secsText(sec) { sec = num56(sec); return sec ? "（" + sec + "秒）" : ""; } /* ninefix56-B */
  function boomEligible() {
    if (!hasSheriff() || !state || !state.started) return false;
    if (page !== "day.html" && page !== "night.html") return false;
    // Server action flag is authoritative （機械狼/假面/石像鬼 etc. never boom).
    if (state.you && state.you.canWolfBoom !== undefined)
      return !!state.you.canWolfBoom;
    if (!amAlive() || !amWolf()) return false;
    return ["speech", "vote", "sheriff_speech", "sheriff_pk_speech",
      "sheriff_vote", "sheriff_pk_vote", "speech_direction"].indexOf(state.phase) !== -1;
  }
  function updateBoomBtn() {
    var phone = $("phone") || document.body;
    var b = $("rrBoomBtn");
    if (!boomEligible()) { if (b) b.style.display = "none"; return; }
    if (!b) {
      b = document.createElement("button");
      b.id = "rrBoomBtn"; b.type = "button"; b.textContent = "💥 狼人自爆";
      b.addEventListener("click", function () {
        panel("<h3>確認自爆？</h3><p>自爆即出局，跳過今輪發言／投票直接入夜，唔可以反悔。</p>" +
          '<div class="rr-btns"><button type="button" class="rr-danger" data-rr-act="wolf-boom-confirm">確認自爆</button>' +
          '<button type="button" data-rr-act="wolf-boom-cancel">取消</button></div>');
        wirePanelButtons();
      });
      phone.appendChild(b);
    }
    b.style.display = "block";
  }
  function updateDuelBtn() {
    var phone = $("phone") || document.body;
    var b = $("rrDuelBtn");
    var show = state && state.you && state.you.canKnightDuel && state.phase === "speech" &&
      (page === "day.html" || page === "night.html");
    if (!show) { if (b) b.style.display = "none"; return; }
    if (!b) {
      b = document.createElement("button");
      b.id = "rrDuelBtn"; b.type = "button"; b.textContent = "⚔ 騎士決鬥";
      b.addEventListener("click", function () {
        panel("<h3>騎士決鬥（每局一次）</h3><p>白天發言、投票前可發動，唔使有警長。<!-- ninefix62-D -->決鬥狼人：狼死即入夜；決鬥好人：你出局，發言繼續。揀目標：</p>" +
          targetButtons("knight-duel", "決鬥", false, null));
        wirePanelButtons();
      });
      phone.appendChild(b);
    }
    b.style.display = "block";
  }
  function openMySpeechMic() {
    var myToken = speechToken;
    function setSt(t) { var el = $("rrMicStatus"); if (el) el.textContent = t; }
    if (!window.HKVoice) { setSt("🎙 語音模組未載入，請重新整理再試。"); return; }
    HKVoice.start().then(function (r) {
      var stillMine = myToken === speechToken && state && state.you &&
        currentSpeechSeat === state.you.seat;
      if (!stillMine) { if (HKVoice.isStarted()) HKVoice.setMuted(true); return; }
      if (r && r.ok) { HKVoice.setMuted(false); setSt("🎙 咪已開，講嘢啦（講完撳過咪）。"); }
      else setSt("🎙 " + ((r && r.message) || "開唔到咪，請檢查麥克風權限。"));
    });
  }
  function showSheriffSignup(ev) {
    if (!hasSheriff()) return;
    var canRun = amAlive();
    panel("<h3>警長競選 · 上警" + secsText(ev && ev.seconds) + "</h3>" +
      "<p>" + (canRun ? "想爭警徽就上警，唔上就留警下投票。" +
        (mySignup === true ? "<br>你已選擇上警（可改）。" :
         mySignup === false ? "<br>你已選擇唔上警（可改）。" : "")
        : "你已出局，觀戰警長競選…") + "</p>" +
      (canRun ? '<div class="rr-btns">' +
        '<button type="button" class="rr-gold" data-rr-act="sheriff-signup" data-run="1">舉手上警</button>' +
        '<button type="button" data-rr-act="sheriff-signup" data-run="0">唔上警</button></div>' : ""));
    wirePanelButtons();
  }
  function showSheriffSpeech(seat, seconds, pk) {
    if (!hasSheriff()) return;
    currentSpeechSeat = seat;
    var mine = state && state.you && seat === state.you.seat;
    var iAmCandidate = state && state.you &&
      sheriffCandidates.indexOf(state.you.seat) !== -1;
    if (window.__dayTopbar && page === "day.html")
      __dayTopbar(state && state.day, seat + "號" + (pk ? "PK發言中" : "警上發言中"));
    if (mine) {
      panel("<h3>到你" + (pk ? "PK" : "警上") + "發言" + secsText(seconds) + "</h3>" +
        '<p id="rrMicStatus">🎙 開咪中…</p><div class="rr-btns">' +
        '<button type="button" class="rr-gold" data-rr-act="speech-done">講完過咪</button>' +
        '<button type="button" data-rr-act="sheriff-withdraw">退水</button></div>');
      wirePanelButtons(); ensureVoice(); openMySpeechMic();
    } else {
      if (window.HKVoice && HKVoice.isStarted()) HKVoice.setMuted(true);
      panel("<h3>" + seatName(seat) + (pk ? " PK發言中" : " 警上發言中") +
        secsText(seconds) + "</h3><p>聽緊…" +
        (sheriffCandidates.length ? "<br>警上：" +
          sheriffCandidates.map(function (x) { return x + "號"; }).join("、") : "") + "</p>" +
        (iAmCandidate ? '<div class="rr-btns"><button type="button" data-rr-act="sheriff-withdraw">退水</button></div>' : ""));
      wirePanelButtons();
    }
    renderSeats();
  }
  function showSheriffVote(candidates, seconds, pk) {
    if (!hasSheriff()) return;
    sheriffCandidates = seatList56(candidates && candidates.length ? candidates : sheriffCandidates); /* ninefix56-B */
    sheriffVoted = false;
    var me = myPlayer();
    var iAmCandidate = state && state.you &&
      sheriffCandidates.indexOf(state.you.seat) !== -1;
    if (!me || me.alive === false) {
      panel("<h3>警長投票" + (pk ? "（PK）" : "") + "</h3><p>" +
        (me && me.idiotFlipped ? "你已翻牌出局，失去投票權，觀戰等結果…"
          : "你已出局，觀戰等結果…") + "</p>");
      return;
    }
    if (iAmCandidate) {
      panel("<h3>警長投票" + (pk ? "（PK）" : "") + secsText(seconds) + "</h3>" +
        "<p>你喺警上，唔可以投票，等警下投票結果…</p>");
      return;
    }
    var btns = sheriffCandidates.map(function (seat) {
      return '<button type="button" data-rr-act="sheriff-vote" data-seat="' + seat + '">' +
        seatName(seat) + "</button>";
    }).join("");
    panel("<h3>警下投票選警長" + (pk ? "（PK）" : "") + secsText(seconds) + "</h3>" +
      "<p>揀一位警上候選人（經伺服器結算）。</p>" +
      '<div class="rr-btns">' + btns +
      '<button type="button" data-rr-act="sheriff-vote" data-seat="0">棄票</button></div>');
    wirePanelButtons();
  }
  function votesText(votes) {
    if (!votes || typeof votes !== "object") return ""; /* ninefix56-B */
    if (Array.isArray(votes)) return votes.filter(function (v) {
      return v && typeof v === "object";
    }).map(function (v) {
      return num56(v.seat || v.target) + "號 " +
        num56(v.count != null ? v.count : v.votes) + "票";
    }).join("；");
    return Object.keys(votes).filter(function (k) { return num56(k) >= 1; })
      .map(function (k) { return num56(k) + "號 " + num56(votes[k]) + "票"; }).join("；");
  }
  function showBadgeTransfer(fromSeat, seconds) {
    if (!hasSheriff()) return;
    var mine = state && state.you && fromSeat === state.you.seat;
    if (!mine) {
      panel("<h3>警徽移交" + secsText(seconds) + "</h3><p>" + seatName(fromSeat) +
        " 警長出局，決定緊移交警徽俾邊個…</p>");
      return;
    }
    var btns = aliveOthers()
      .filter(function (p) { return p.seat !== fromSeat; })
      .map(function (p) {
        return '<button type="button" data-rr-act="badge-transfer" data-seat="' + p.seat + '">' +
          "俾 " + p.seat + "號 " + esc(p.name) + "</button>";
      }).join("");
    panel("<h3>移交警徽" + secsText(seconds) + "</h3>" +
      "<p>你係警長，揀一位存活玩家繼承警徽，或者撕毀警徽。</p>" +
      '<div class="rr-btns">' + btns +
      '<button type="button" class="rr-danger" data-rr-act="badge-tear">撕毀警徽</button></div>');
    wirePanelButtons();
  }
  function showSpeechDirection(sheriff, seconds) {
    var mine = state && state.you && sheriff === state.you.seat;
    if (window.__dayTopbar && page === "day.html")
      __dayTopbar(state && state.day, sheriff + "號警長揀發言方向");
    if (mine) {
      panel("<h3>警長揀發言方向" + secsText(seconds) + "</h3>" +
        "<p>順序：由你下家開始順住講；逆序：由你上家開始逆住講。你最後歸票。" +
        "唔揀就預設順序。</p>" + '<div class="rr-btns">' +
        '<button type="button" class="rr-gold" data-rr-act="speech-direction" data-dir="forward">順序發言</button>' +
        '<button type="button" data-rr-act="speech-direction" data-dir="reverse">逆序發言</button></div>');
      wirePanelButtons();
    } else {
      panel("<h3>" + seatName(sheriff) + " 警長揀緊發言方向" + secsText(seconds) +
        "</h3><p>等警長揀順序／逆序，警長最後歸票…</p>");
    }
    renderSeats();
  }
  function showLastWords(seat, seconds, kind) {
    currentSpeechSeat = seat;
    var mine = state && state.you && seat === state.you.seat;
    var title = kind === "boom" ? "自爆遺言" : kind === "exile" ? "放逐遺言" : "遺言";
    if (window.__dayTopbar && page === "day.html")
      __dayTopbar(state && state.day, seat + "號" + title + "中");
    if (mine) {
      panel("<h3>到你" + title + secsText(seconds) + "</h3>" +
        '<p id="rrMicStatus">🎙 開咪中…</p><div class="rr-btns">' +
        '<button type="button" class="rr-gold" data-rr-act="speech-done">講完過咪</button></div>');
      wirePanelButtons(); ensureVoice(); openMySpeechMic();
    } else {
      if (window.HKVoice && HKVoice.isStarted()) HKVoice.setMuted(true);
      panel("<h3>" + seatName(seat) + " " + title + "中" + secsText(seconds) +
        "</h3><p>聽緊…" + (badgeSwallowed ? "<br>雙爆吞警徽，警徽流失，今局無警長。" : "") + "</p>");
    }
    renderSeats();
  }
  /* room_state phase 變化（重連/跳頁）補返對應面板 */
  function syncSheriffFromState(ev) {
    if (typeof ev.sheriffSeat === "number") sheriffSeat = ev.sheriffSeat;
    if (typeof ev.badgeSwallowed === "boolean") badgeSwallowed = ev.badgeSwallowed;
    if (Array.isArray(ev.sheriffCandidates)) sheriffCandidates = ev.sheriffCandidates.slice();
    if (badgeSwallowed) sheriffSeat = 0;
  }
  function sheriffPhasePanel(ev) {
    if (!hasSheriff() || page !== "day.html") return;
    var ph = ev.phase;
    if (ph === "sheriff_signup") showSheriffSignup(ev);
    else if (ph === "sheriff_speech" || ph === "sheriff_pk_speech") {
      var seat = ev.currentSpeaker || currentSpeechSeat;
      if (seat) showSheriffSpeech(seat, ev.seconds, ph === "sheriff_pk_speech");
    } else if (ph === "sheriff_vote" || ph === "sheriff_pk_vote")
      showSheriffVote(ev.sheriffCandidates || sheriffCandidates, ev.seconds,
        ph === "sheriff_pk_vote");
    else if (ph === "badge_transfer")
      showBadgeTransfer(ev.badgeFromSeat || sheriffSeat, ev.seconds);
    else if (ph === "speech_direction")
      showSpeechDirection(ev.sheriffSeat || sheriffSeat, ev.seconds || 15);
    else if (ph === "last_words" || ph === "boom_last_words") {
      var ls2 = ev.currentSpeaker || currentSpeechSeat;
      if (ls2) showLastWords(ls2, ev.seconds,
        ph === "boom_last_words" ? "boom" : (ev.lastWordsKind || ""));
    }
  }

  /* 白天選擇面板（第六批王子/方向；第八批王子禮物/機械人/復仇者/通用） */
  function showDayChoice(ev) {
    if (!ev || !ev.kind) {
      panel("<h3>白天選擇</h3><p>等法官指示…</p>");
      return;
    }
    if (ev.kind === "narnia_prince" || ev.kind === "prince_gift" || ev.kind === "gift_prince") {
      panel("<h3>王子逆轉（禮物）</h3><p>" + esc(ev.text ||
        "你被放逐：發動王子逆轉取消今次放逐（連刺客單票一齊取消）重新投票，定唔發動？") +
        '</p><div class="rr-btns">' +
        '<button type="button" class="rr-gold" data-rr-act="b8-day-activate" data-kind="' + ev.kind + '" data-title="王子逆轉">發動逆轉</button>' +
        '<button type="button" data-rr-act="b8-day-decline" data-kind="' + ev.kind + '" data-title="王子逆轉">唔發動</button></div>');
    } else if (ev.kind === "robot_detonate" || ev.kind === "robot") {
      panel("<h3>機械人引爆</h3><p>" + esc(ev.text ||
        "你被放逐：引爆會炸走投你嘅異陣營玩家，你自己一齊死；唔引爆就留命被放逐。") +
        '</p><div class="rr-btns">' +
        '<button type="button" class="rr-danger" data-rr-act="b8-day-activate" data-kind="' + ev.kind + '" data-title="機械人引爆">引爆</button>' +
        '<button type="button" data-rr-act="b8-day-decline" data-kind="' + ev.kind + '" data-title="機械人引爆">唔引爆</button></div>');
    } else if (ev.kind === "avenger_assassinate" || ev.kind === "revenge" || ev.kind === "alien_vote_kill" ||
        (Array.isArray(ev.candidates) && ev.candidates.length)) {
      var cands8 = (ev.candidates && ev.candidates.length) ? ev.candidates
        : aliveOthers().filter(function (p) {
            return !state.you || p.seat !== state.you.seat; })
          .map(function (p) { return p.seat; });
      var title8 = (ev.kind === "avenger_assassinate" || ev.kind === "revenge") ? "復仇者刺殺"
        : ev.kind === "alien_vote_kill" ? "異形票擊殺" : (ev.title || "白天選擇");
      panel("<h3>" + esc(title8) + "</h3><p>" + esc(ev.text ||
        ((ev.kind === "avenger_assassinate" || ev.kind === "revenge")
          ? "刺殺一位玩家：對立陣營倒牌、同陣營唔倒；刺中未變身影子獨自勝利。"
          : "揀一位玩家，或者唔發動。")) + '</p><div class="rr-btns">' +
        cands8.map(function (seat) {
          return '<button type="button" data-rr-act="b8-day-target" data-kind="' +
            esc(ev.kind) + '" data-seat="' + seat + '">' + seatName(seat) + "</button>";
        }).join("") +
        '<button type="button" data-rr-act="b8-day-target" data-kind="' +
        esc(ev.kind) + '" data-seat="0">唔發動</button></div>');
    } else if (ev.kind === "prince") {
      panel("<h3>王子逆轉時空（15秒）</h3><p>" + esc(ev.text ||
        "你被放逐：發動逆轉重新投票（今日免疫放逐），定唔發動照被放逐？逾時自動發動。") +
        '</p><div class="rr-btns">' +
        '<button type="button" class="rr-gold" data-rr-act="prince-activate">發動逆轉</button>' +
        '<button type="button" data-rr-act="prince-decline">唔發動</button></div>');
    } else if (ev.kind !== "direction") {
      panel("<h3>" + esc(ev.title || ev.role || "白天選擇") + "</h3><p>" +
        esc(ev.text || "法官俾你一個選擇：發動定唔發動？") +
        '</p><div class="rr-btns">' +
        '<button type="button" class="rr-gold" data-rr-act="b8-day-activate" data-kind="' +
        esc(ev.kind) + '">發動</button>' +
        '<button type="button" data-rr-act="b8-day-decline" data-kind="' +
        esc(ev.kind) + '">唔發動</button></div>');
    } else {
      panel("<h3>" + esc(ev.role || "") + " · 方向帶走（15秒）</h3><p>" +
        esc(ev.text || "揀正序或逆序帶走目標。逾時自動揀方向。") +
        '</p><div class="rr-btns">' +
        '<button type="button" class="rr-gold" data-rr-act="direction-choice" data-dir="forward">正序</button>' +
        '<button type="button" data-rr-act="direction-choice" data-dir="reverse">逆序</button></div>');
    }
    wirePanelButtons();
  }

  /* ---------- server 事件 ---------- */
  function onEvent(ev) {
    ev = sanitizeEvent56(ev); /* ninefix56-B */
    if (!ev) return;
    if (ev.type === "status") {
      if (ev.status === "reconnecting") {
        showReconnectBanner("⚠ 斷線，自動重連中（第 " + (ev.attempt || 1) +
          "/" + (ev.maxAttempts || 8) + " 次）…唔使重新整理");
        var stR = $("statusText");
        if (stR && page.indexOf("lobby") === 0) stR.textContent = "斷線，自動重連中…";
      } else if (ev.status === "offline" && ev.reconnectFailed) {
        showReconnectBanner("⚠ 自動重連失敗，請檢查網絡後重新整理頁面再入房。");
      } else if (ev.status === "online") {
        hideReconnectBanner();
        if (ev.reconnected) toast("已重連，恢復房間狀態中…");
        runPendingEnter();
      }
    } else if (ev.type === "reconnected") {
      hideReconnectBanner();
      toast(ev.autoRejoined ? "已重連並返入房間，恢復狀態中…"
                             : "已重連伺服器。");
      runPendingEnter();
    } else if (ev.type === "queue_left" || ev.type === "queue_timeout" ||
        ev.type === "queue_cancelled") {
      /* ninefix47: 配對已完結（斷線認領唔到/逾時/取消）唔好再顯示「配對中」 */
      var qq = $("rrPanel");
      if (qq && qq.querySelector("[data-qq-waiting]")) {
        panel("<h3>一鍵湊局已取消</h3><p>" +
          (ev.type === "queue_timeout" ? "等太耐未湊夠人，配對已逾時。"
            : "配對已中斷（可能係斷線），未入到真人房。") +
          "可以再試一鍵湊局，或者開房邀請朋友。</p>" +
          '<div class="rr-btns"><button type="button" data-qq-back="1">返大廳</button></div>');
        var qb = $("rrPanel").querySelector("[data-qq-back]");
        if (qb) qb.addEventListener("click", function () {
          location.href = hallFor(params.get("board") || "12-wolfking-guard");
        });
      }
    } else if (ev.type === "room_state") {
      hideReconnectBanner();
      state = ev;
      if (ev.spectator) showSpectateDelay(ev.spectateDelayMs);
      else if (ev.you && ev.you.seat) hideSpectateDelay();
      syncSheriffFromState(ev);
      var qqWait = $("rrPanel");
      if (qqWait && qqWait.querySelector("[data-qq-waiting]")) hidePanel();
      if (ev.you && ev.you.role) myRole = ev.you.role;
      /* ninefix64 預言家重連/跳頁錯過 seer_result：state.you.seerResult 補 toast（去重） */
      if (ev.you && ev.you.seerResult) {
        var sr64 = ev.you.seerResult;
        var srKey = sr64.day + "/" + sr64.target + "/" + sr64.isWolf + "/" + !!sr64.unknown;
        if (srKey !== seerResultSeenKey) {
          seerResultSeenKey = srKey;
          toast("查驗結果：" + (sr64.target ? sr64.target + "號" : "") +
            (sr64.unknown || sr64.isWolf === null || sr64.isWolf === undefined
              ? "查唔到" + (sr64.sealed ? "（冰封之夜）" : "")
              : "係「" + (sr64.isWolf ? "狼人" : "好人") + "」"));
        }
      }
      renderSeats(); updateLobbyChrome(); applyMicPolicy();
      if (page === "night.html" || page === "day.html") ensureVoice();
      if (page === "night.html" || page === "day.html") {
        var ph = $("phaseName");
        var phaseMap56 = { night: "第" + ev.day + "夜", day: "第" + ev.day + "日",
          speech: "第" + ev.day + "日 · 發言", vote: "第" + ev.day + "日 · 放逐投票",
          sheriff_signup: "第" + ev.day + "日 · 警長上警",
          sheriff_speech: "第" + ev.day + "日 · 警上發言",
          sheriff_vote: "第" + ev.day + "日 · 警下投票",
          sheriff_pk_speech: "第" + ev.day + "日 · 警長PK發言",
          sheriff_pk_vote: "第" + ev.day + "日 · 警長PK投票",
          last_words: "第" + ev.day + "日 · " +
            (ev.lastWordsKind === "exile" ? "放逐遺言" : "遺言"),
          speech_direction: "第" + ev.day + "日 · 警長揀發言方向",
          prince_choice: "第" + ev.day + "日 · 王子逆轉選擇",
          badge_transfer: "第" + ev.day + "日 · 警徽移交",
          boom_last_words: "第" + ev.day + "日 · 自爆遺言",
          ended: "遊戲結束", lobby: "等待開局" };
        var phaseText = Object.prototype.hasOwnProperty.call(phaseMap56, ev.phase)
          ? phaseMap56[ev.phase] : ev.phase; /* ninefix56-merge 原型 phase 唔拎函數 */
        if (ph) ph.textContent = phaseText;
        if (window.__dayTopbar && page === "day.html") __dayTopbar(ev.day,
          ev.phase === "speech" ? ((state.currentSpeaker || currentSpeechSeat) ? (state.currentSpeaker || currentSpeechSeat) + "號發言中" : "發言")
          : (Object.prototype.hasOwnProperty.call({ day: 1, vote: 1, ended: 1, lobby: 1 }, ev.phase)
            ? { day: "公佈死訊", vote: "放逐投票", ended: "遊戲結束", lobby: "等待開局" }[ev.phase]
            : ev.phase)); /* ninefix56-merge */
        var ml = $("modeLabel"); if (ml) ml.textContent = ev.size + "人真人房";
        var el = $("rrPanel");
        if (ev.phase === "ended") {
          /* game_over 可能喺跳頁期間錯過（重連只收到 room_state）：
             用 state.winner/roles 補返結算面板，唔好卡「等法官指示」。 */
          var roles = arr56(ev.roles).filter(function (r) {
            return r && typeof r === "object"; }).map(function (r) {
            return num56(r.seat) + "號 " + esc(r.name) + "「" + esc(r.role) + "」"; }).join("<br>"); /* ninefix56-B */
          /* ninefix64 錯過 game_over 重連：state 附身揭曉補返 */
          if (ev.wolfSpiritPossessedSeat) roles += "<br>狼靈附身：" +
            num56(ev.wolfSpiritPossessedSeat) + "號「" +
            esc(ev.wolfSpiritPossessedRole || "") + "」（完局揭曉）";
          endPanel(ev.winner, roles);
        } else if (el && el.innerText.indexOf("連接伺服器中") !== -1)
          panel("<h3>真人局</h3><p>" + esc(phaseText) + "，等法官指示…" + /* ninefix56-C phase payload 唔入 innerHTML */
            (myRole ? "你係「" + esc(myRole) + "」。" : "") + "</p>");
        /* 警長 phase 變化先補面板（重連/跳頁），同 phase 唔重畫免洗走選擇 */
        if (ev.phase !== lastPhase) sheriffPhasePanel(ev);
      }
      lastPhase = ev.phase;
      updateBoomBtn(); updateDuelBtn();
    } else if (ev.type === "ice_servers") {
      acceptIce(ev.iceServers);
    } else if (ev.type === "kicked") {
      /* 被房主踢出：停語音、清房間記錄、清楚提示後返首頁 */
      if (window.HKVoice) HKVoice.stop();
      hideSpectateDelay();
      try { localStorage.removeItem("hk-server-room"); } catch (e) {}
      state = null;
      panel("<h3>已被踢出房間</h3><p>" + esc(ev.message || "房主已將你踢出呢間真人房。") +
        (ev.reason ? "<br>原因：" + esc(ev.reason) : "") +
        "<br>3 秒後自動返首頁。</p>" +
        '<div class="rr-btns"><button type="button" class="rr-gold" data-rr-home="1">即刻返首頁</button></div>');
      var homeBtn = $("rrPanel") && $("rrPanel").querySelector("[data-rr-home]");
      if (homeBtn) homeBtn.addEventListener("click", function () { location.href = "index.html"; });
      setTimeout(function () { location.href = "index.html"; }, 3000);
    } else if (ev.type === "spectate_delay") {
      showSpectateDelay(ev.delayMs);
    } else if (ev.type === "room_joined") {
      hideReconnectBanner();
      acceptIce(ev.iceServers);
      if (ev.spectator) showSpectateDelay(ev.spectateDelayMs);
      else hideSpectateDelay();
      if (window.HKDodge && ev.board) { var _dr = HKDodge.selectedRole(ev.board, ev.code) || ((HKDodge.selection() || {}).board === ev.board ? HKDodge.selection().role : ""); if (_dr) HKServer.dodgeRole(_dr); }
      if (ev.quickMatch) { markNewbie("quick"); toast(ev.matched
        ? "一鍵湊局成功：入咗真人房 " + ev.code + "（空位 Bot 補）。"
        : "一鍵湊局：開咗新真人房 " + ev.code + "，等朋友入嚟，唔夠人 Bot 補。"); }
    } else if (ev.type === "mic_control") {
      if (state && state.you && ev.seat === state.you.seat) {
        if (window.HKVoice) HKVoice.setMicAllowed(ev.micAllowed !== false);
        toast(ev.hostMuted ? "房主已靜音你嘅麥克風。"
          : ev.micAllowed === false ? "控麥中，麥克風自動靜音。" : "房主解除咗你嘅靜音。");
      } else toast(ev.seat + "號" + (ev.hostMuted ? "俾房主靜音。" : "解除房主靜音。"));
    } else if (ev.type === "your_role") {
      myRole = ev.role;
      try { sessionStorage.setItem("hk-server-role", JSON.stringify(ev)); } catch (e) {}
      toast("你嘅身份係「" + ev.role + "」" +
        (seatList56(ev.wolfTeammates).length ? "，狼隊友：" + seatList56(ev.wolfTeammates).join("、") + "號" : "") + /* ninefix56-B */
        (ev.familyMate ? "，家人喺 " + ev.familyMate + "號" : ""));
    } else if (ev.type === "game_started") {
      if (window.HKDodge) HKDodge.consumeForServer(ev.board || (state && state.board) || "");
      toast("真人局開局，入夜！");
      if (page.indexOf("lobby") === 0) {
        setTimeout(function () {
          location.href = "night.html?srv=1&room=" + encodeURIComponent(ev.code || (state && state.code) || "") +
            "&board=" + encodeURIComponent(ev.board || (state && state.board) || "");
        }, 900);
      }
    } else if (ev.type === "night_begin") {
      if (page === "day.html") location.href = "night.html?srv=1&room=" + encodeURIComponent(state ? state.code : "");
      else panel("<h3>第" + ev.day + "夜</h3><p>天黑請閉眼，等法官叫你行動…</p>");
    } else if (ev.type === "night_prompt") {
      showPrompt(ev);
    } else if (ev.type === "seer_result") {
      seerResultSeenKey = ev.day + "/" + ev.target + "/" + ev.isWolf + "/" + !!ev.unknown; /* ninefix64 */
      /* ninefix63 附身/冰封查唔到，唔當好人 */
      if (ev.unknown || ev.isWolf === null || ev.isWolf === undefined)
        panel("<h3>查驗結果</h3><p>" + (ev.target ? ev.target + "號" : "") + "查唔到" +
          (ev.sealed ? "（冰封之夜，預言家被封印）" : "") + "。</p>");
      else panel("<h3>查驗結果</h3><p>" + ev.target + "號係「" + (ev.isWolf ? "狼人" : "好人") + "」。</p>");
    } else if (ev.type === "gargoyle_result") {
      panel("<h3>石像鬼查驗</h3><p>" + ev.target + "號嘅身份係「" + esc(ev.role) + "」。</p>");
    } else if (ev.type === "psychic_result") {
      panel("<h3>通靈師查驗</h3><p>" + ev.target + "號嘅身份係「" + esc(ev.role) + "」。</p>");
    } else if (ev.type === "mech_result") {
      panel("<h3>機械狼模仿</h3><p>你模仿咗 " + ev.target + "號「" + esc(ev.role) +
        "」，第二晚起可用佢嘅技能。</p>");
    } else if (ev.type === "mech_check_result") {
      panel("<h3>機械狼查驗</h3><p>" + ev.target + "號嘅身份係「" + esc(ev.role) + "」。</p>");
    } else if (ev.type === "mask_result") {
      toast("查探：" + ev.target + "號" + (ev.inPool ? "喺今晚舞池" : "唔喺今晚舞池") + "。");
    } else if (ev.type === "mech2_result") {
      panel("<h3>機械狼模仿</h3><p>你" + (ev.relearn ? "重新" : "") + "模仿咗 " +
        (ev.learned || []).map(function (x) {
          return x.target + "號「" + esc(x.role) + "」"; }).join("、") +
        "，技能翌晚起可用。</p>");
    } else if (ev.type === "mech2_check_result") {
      panel("<h3>機械狼查驗</h3><p>" + ev.target + "號係「" +
        esc(ev.role) + "」。</p>");
    } else if (ev.type === "gaze_result") {
      panel("<h3>凝視</h3><p>你凝視咗 " + (ev.gaze || []).join("、") +
        "號：其中一人今日被放逐，另一人一齊被放逐。" +
        (ev.familyMate ? "家人喺 " + ev.familyMate + "號。" : "") + "</p>");
    } else if (ev.type === "priest_result") {
      panel("<h3>神父聖光</h3><p>" + (ev.result === "holy_kill"
        ? "聖光照殺 " + ev.target + "號，之後失去聖光。"
        : ev.result === "cleared"
          ? ev.target + "號係好人/小狼，如有附身已解除。"
          : "聖光照咗 " + ev.target + "號，冇事發生。") + "</p>");
    } else if (ev.type === "vampire_result") {
      panel("<h3>吸血鬼</h3><p>你失去一條命，剩 " + ev.livesLeft +
        " 條（唔公布）。</p>");
    } else if (ev.type === "wolf_team_joined") {
      toast(ev.seat + "號加入狼隊，狼隊友：" +
        (ev.wolfTeammates || []).join("、") + "號");
    } else if (ev.type === "day_choice_prompt") {
      showDayChoice(ev);
    } else if (ev.type === "prince_choice_pending") {
      if (!(state && state.you && ev.seat === state.you.seat))
        panel("<h3>王子逆轉選擇</h3><p>" + ev.seat +
          "號王子被放逐，決定緊發唔發動逆轉時空…</p>");
    } else if (ev.type === "day_choice_pending") {
      if (!(state && state.you && ev.seat === state.you.seat))
        panel("<h3>" + esc(ev.title ||
          ({ narnia_prince: "王子逆轉選擇", robot_detonate: "機械人引爆選擇",
             avenger_assassinate: "復仇者刺殺選擇" }[ev.kind] || "方向帶走")) +
          "</h3><p>" + ev.seat + "號" + esc(ev.text ||
            "出局，決定緊點揀…") + "</p>");
    } else if (ev.type === "day_choice_result") {
      toast(ev.text || (ev.seat + "號" +
        (ev.kind && ev.kind !== "direction"
          ? (ev.activate === false || ev.target === null ? "唔發動" : "已發動") +
            (ev.target ? "，目標 " + ev.target + "號" : "")
          : "揀咗" + (ev.direction === "reverse" ? "逆序" : "正序") +
            (ev.target ? "，帶走 " + ev.target + "號" : "，無目標")) + "。"));
    } else if (ev.type === "bloodmoon_return_pending") {
      panel("<h3>血月迴刀夜</h3><p>血月使徒係最後一狼被放逐，遊戲未結束：" +
        "今晚佢會迴刀一位玩家，刀中最後一民或最後一神狼隊勝。</p>");
      toast("血月迴刀夜，遊戲未結束。");
    } else if (ev.type === "gravekeeper_result") {
      panel("<h3>守墓人資訊</h3><p>昨日被放逐嘅 " + ev.target + "號係「" +
        (ev.faction === "wolf" ? "狼人陣營" : "好人陣營") + "」。</p>");
    } else if (ev.type === "hybrid_result") {
      panel("<h3>混子認榜樣</h3><p>" + (ev.modelSeat
        ? "你認咗 " + ev.modelSeat + "號做榜樣，之後跟佢陣營（唔知係邊邊）。"
        : "你無認榜樣，計平民邊。") + "</p>");
    } else if (ev.type === "magician_result") {
      panel("<h3>魔術師交換</h3><p>今晚交換 " +
        (ev.targets || []).join("號 ↔ ") + "號，夜行動目標會轉嫁。</p>");
    } else if (ev.type === "black_market_result") {
      panel("<h3>黑市商人贈道具</h3><p>" + (ev.success
        ? "已贈「" + esc(ev.item || "") + "」俾 " + ev.target + "號。"
        : ev.reason === "gifted_wolf" ? "贈中狼人，交易失敗，你出局。"
        : ev.reason === "target_dead" ? "目標今晚已出局，道具未贈出，之後可以再贈。"
        : "贈道具未成功。") + "</p>");
    } else if (ev.type === "gift_received") {
      panel("<h3>收到黑市道具</h3><p>你係幸運兒，收到「" + esc(ev.item || "") + "」：" +
        (ev.item === "免放逐" ? "被放逐時自動免放逐一次。"
          : "聽晚起可以喺夜晚使用。") + "</p>");
      toast("收到黑市道具「" + (ev.item || "") + "」。");
    } else if (ev.type === "gift_result") {
      panel("<h3>道具結果</h3><p>" + (ev.item === "查驗"
        ? ev.target + "號係「" + (ev.isWolf ? "狼人" : "好人") + "」。"
        : "已用毒藥毒 " + ev.target + "號。") + "</p>");
    } else if (ev.type === "bear_roar") {
      toast(ev.text || (ev.roar ? "熊咆哮了！" : "熊沒有咆哮。"));
      panel("<h3>熊咆哮</h3><p>" + esc(ev.text || (ev.roar ? "熊咆哮了！" : "熊沒有咆哮。")) +
        "</p><p>熊左右鄰座有存活狼人先會咆哮。</p>");
    } else if (ev.type === "shot_prompt") {
      var cands = seatList56(ev.candidates).map(function (s) { /* ninefix56-B */
        var pp = state && rrPlayers().filter(function (p) { return p.seat === s; })[0]; /* ninefix56-C */
        return '<button type="button" data-rr-act="shot" data-seat="' + s + '">' +
          s + "號" + (pp ? " " + esc(pp.name) : "") + "</button>"; }).join("");
      panel("<h3>開槍</h3><p>你係「" + esc(ev.role || "") + "」，出局可以開槍帶走一位玩家，或者壓槍。</p>" +
        '<div class="rr-btns">' + cands +
        '<button type="button" data-rr-act="shot" data-seat="0">壓槍</button></div>');
      wirePanelButtons();
    } else if (ev.type === "shot_pending") {
      panel("<h3>開槍中</h3><p>" + ev.seat + "號出局，決定緊開槍帶走邊個…</p>");
    } else if (ev.type === "shot_result") {
      toast(ev.shooter + "號開槍" + (ev.target ? "帶走 " + ev.target + "號" : "壓槍") + "。");
    } else if (ev.type === "player_kicked") {
      toast("房主踢走咗 " + ev.seat + "號" + (ev.name ? "「" + ev.name + "」" : "") + "。");
    } else if (ev.type === "seat_changed") {
      if (state && state.you) state.you.seat = ev.seat;
      toast("座位重排，你而家係 " + ev.seat + "號。");
    } else if (ev.type === "wolf_vote") {
      /* ninefix64 首夜 pass 唔好出「刀 null號」；火夜顯示埋第二刀 */
      toast(ev.firstNightNoKnife || !ev.target
        ? "狼隊友 " + ev.fromSeat + "號確認首夜唔刀"
        : "狼隊友 " + ev.fromSeat + "號想刀 " + ev.target + "號" +
          (ev.secondTarget ? "，第二刀 " + ev.secondTarget + "號" : ""));
    } else if (ev.type === "poisoner_result") { /* ninefix63 */
      panel("<h3>毒師</h3><p>" + (ev.sealed
        ? "冰封之夜，毒藥被封印，唔消耗、唔生效。"
        : ev.target ? "已落毒 " + ev.target + "號（天亮結算先知結果；目標若今晚已刀死，毒藥唔消耗）。" /* ninefix64 poisonLeft 係結算前數字，唔好寫剩幾瓶 */
        : "今晚唔用毒，留返之後。") + "</p>");
    } else if (ev.type === "wolf_spirit_flip") { /* ninefix63 翻牌暗示 */
      panel("<h3>狼王翻牌</h3><p>" + ev.seat + "號翻牌為「" + esc(ev.role || "") + "」。" +
        (ev.effect === "ice_seal" ? "下一晚預言家同毒師被冰封，狼隊唔可以自爆。"
         : ev.effect === "fire_extra_knife" ? "佢留多一晚，下一晚狼隊有兩刀（第二刀只刀平民），狼隊唔可以自爆；點完刀先退出。"
         : "最後一狼，冇死後效果。") + "</p>");
      toast(ev.seat + "號翻牌「" + (ev.role || "") + "」");
    } else if (ev.type === "day_announce") {
      var deaths = (seatList56(ev.deaths).length ? seatList56(ev.deaths).join("、") + "號出局" : "平安夜，無人出局") + /* ninefix56-B */
        (ev.bearRoar === true ? "。熊咆哮了！" : ev.bearRoar === false ? "。熊沒有咆哮。" : "") +
        (ev.burnedSeat ? "。" + ev.burnedSeat + "號被焚書焚中，今日可發言唔可投票" : "") +
        (ev.whiteCatDelayed ? "。" + ev.whiteCatDelayed + "號白貓延遲死亡，今日投票後出局" : "") +
        (ev.poisonHint ? "。" + esc(ev.poisonHintText || "昨晚有人中毒，但毒藥似乎失效了。") : ""); /* ninefix63 毒失效暗示 */
      if (page === "night.html") {
        try { sessionStorage.setItem("hk-server-day", JSON.stringify(ev)); } catch (e) {}
        location.href = "day.html?srv=1&room=" + encodeURIComponent(state ? state.code : "");
      } else panel("<h3>第" + ev.day + "日</h3><p>" + deaths + "。</p>");
    } else if (ev.type === "speech_turn") {
      currentSpeechSeat = ev.seat;
      if (window.__dayTopbar && page === "day.html") __dayTopbar(state && state.day, ev.seat + "號發言中");
      var myToken = ++speechToken;
      var mine = state && state.you && ev.seat === state.you.seat;
      if (!mine && window.HKVoice && HKVoice.isStarted()) HKVoice.setMuted(true); // 過咪關咪
      ensureVoice();
      if (mine) {
        /* Leung: 輪到我發言開咪講嘢,唔係選擇句式 */
        panel('<h3>到你發言</h3><p id="rrMicStatus">🎙 開咪中…</p><div class="rr-btns">' +
          '<button type="button" class="rr-gold" data-rr-act="speech-done">講完過咪</button></div>');
        wirePanelButtons();
        (function openMic() {
          function setSt(t) { var el = $("rrMicStatus"); if (el) el.textContent = t; }
          if (!window.HKVoice) { setSt("🎙 語音模組未載入，請重新整理再試。"); return; }
          HKVoice.start().then(function (r) {
            /* B3: 慢授權 resolve 時仲係自己發言先開咪 */
            var stillMine = myToken === speechToken && state && state.you &&
              currentSpeechSeat === state.you.seat;
            if (!stillMine) { if (HKVoice.isStarted()) HKVoice.setMuted(true); return; }
            if (r && r.ok) { HKVoice.setMuted(false); setSt("🎙 咪已開，講嘢啦（講完撳過咪）。"); }
            else setSt("🎙 " + ((r && r.message) || "開唔到咪，請檢查麥克風權限。"));
          });
        })();
      } else panel("<h3>" + ev.seat + "號發言中</h3><p>聽緊…</p>");
    } else if (ev.type === "vote_begin") {
      var meP = state && rrPlayers().filter(function (p) { /* ninefix56-C */
        return state.you && p.seat === state.you.seat; })[0];
      if (meP && meP.idiotFlipped) {
        panel("<h3>放逐投票</h3><p>你已翻牌出局，失去投票權（發言階段仍可發言），觀戰等結果…</p>"); return;
      }
      if ((meP && (meP.cannotVote || meP.noVote || meP.burnedWolf)) ||
          (state.you && (state.you.cannotVote || state.you.noVote ||
            state.you.burnedWolf))) {
        panel("<h3>放逐投票</h3><p>你被焚書坑儒焚中：今日可以發言，唔可以投票，" +
          "投票後出局。觀戰等結果…</p>"); return;
      }
      if (meP && meP.alive === false) {
        panel("<h3>放逐投票</h3><p>你已出局，觀戰等結果…</p>"); return;
      }
      voted = false;
      var giftNote = (state.you && state.you.blackMarketGift &&
        state.you.blackMarketGift.item === "免放逐" &&
        !state.you.blackMarketGift.used)
        ? "<p>你持有「免放逐」道具：今輪被放逐會自動免放逐一次。</p>" : "";
      panel("<h3>放逐投票</h3><p>揀要投嘅玩家（經伺服器結算）。</p>" + giftNote +
        targetButtons("vote", "投票", false) +
        '<div class="rr-btns" style="margin-top:6px"><button type="button" data-rr-act="vote" data-seat="0">棄票</button></div>');
      wirePanelButtons();
    } else if (ev.type === "vote_result") {
      panel("<h3>投票結果</h3><p>" + (ev.princeReversed ? ev.princeReversed + "號王子逆轉時空，免疫今次放逐，重新投票。"
        : ev.princeImmune ? ev.princeImmune + "號王子今日免疫放逐，無人被放逐。"
        : ev.princeDeclined ? ev.princeDeclined + "號王子唔發動逆轉，照被放逐。"
        : ev.idiotFlipped ? ev.idiotFlipped + "號白癡翻牌出局，失去投票權，之後每輪仍可發言。"
        : ev.giftSaved ? ev.giftSaved + "號用免放逐道具，無人被放逐"
        : ev.exiled ? ev.exiled + "號被放逐，進入放逐遺言" : "無人被放逐") +
        (ev.linkedExile ? "<br>凝視連帶：" + ev.linkedExile + "號一齊被放逐。" : "") +
        (ev.trickSwappedFrom ? "<br>詭術師交換放逐死亡：" + ev.trickSwappedFrom +
          "號換成 " + ev.exiled + "號出局。" : "") +
        (ev.crowBonus ? "<br>" + ev.crowBonus + "號被烏鴉誹謗，放逐票 +1。" : "") +
        (ev.burnedSeat ? "<br>" + ev.burnedSeat + "號被焚書焚中，今日可發言唔可投票，之後出局。" : "") +
        (ev.robotDetonated ? "<br>機械人引爆" +
          (Array.isArray(ev.robotBlast) && ev.robotBlast.length
            ? "，炸走 " + ev.robotBlast.join("、") + "號" : "") + "。" : "") +
        (ev.loversDeath ? "<br>情侶殉情：" + ev.loversDeath + "號出局。" : "") +
        (ev.assassinMark ? "<br>刺客單票已標記，目標翌晚出局。" : "") + "</p>");
    } else if (ev.type === "game_over") {
      var roles = arr56(ev.roles).filter(function (r) {
        return r && typeof r === "object"; }).map(function (r) {
        return num56(r.seat) + "號 " + esc(r.name) + "「" + esc(r.role) + "」"; }).join("<br>"); /* ninefix56-B */
      markNewbie("finished");
      if (ev.mvp && state) state.mvp = ev.mvp;
      if (ev.log && state) state.log = ev.log;
      if (ev.roles && state) state.roles = ev.roles;
      if (state) state.winner = ev.winner;
      if (ev.wolfSpiritPossessedSeat) roles += "<br>狼靈附身：" + num56(ev.wolfSpiritPossessedSeat) + "號「" + esc(ev.wolfSpiritPossessedRole || "") + "」（完局揭曉）"; /* ninefix63 */
      endPanel(ev.winner, roles);
    } else if (ev.type === "sheriff_signup_begin") {
      mySignup = null; showSheriffSignup(ev);
    } else if (ev.type === "sheriff_candidates") {
      sheriffCandidates = seatList56(ev.seats && ev.seats.length ? ev.seats : ev.candidates); /* ninefix56-B */
      renderSeats();
      panel("<h3>警上名單</h3><p>" + (sheriffCandidates.length
        ? sheriffCandidates.map(function (x) { return seatName(x); }).join("、")
        : "無人上警") + "</p><p>等警上發言…</p>");
    } else if (ev.type === "sheriff_speech_begin") {
      showSheriffSpeech(ev.seat, ev.seconds,
        !!(ev.pk || (state && state.phase === "sheriff_pk_speech")));
    } else if (ev.type === "sheriff_withdraw") {
      sheriffCandidates = sheriffCandidates.filter(function (x) { return x !== ev.seat; });
      toast(ev.seat + "號退水，成為警下投票者。");
      renderSeats();
    } else if (ev.type === "sheriff_vote_begin") {
      showSheriffVote(ev.candidates || ev.seats, ev.seconds,
        !!(ev.pk || (state && state.phase === "sheriff_pk_vote")));
    } else if (ev.type === "sheriff_elected") {
      sheriffSeat = ev.seat; badgeSwallowed = false; sheriffCandidates = [];
      var vt = votesText(ev.votes);
      panel("<h3>警長當選</h3><p>" + seatName(ev.seat) + " 當選警長，警徽喺佢手（放逐投票 1.5 票）。" +
        (vt ? "<br>" + esc(vt) : "") + "</p>");
      toast(ev.seat + "號當選警長。"); renderSeats();
    } else if (ev.type === "sheriff_none") {
      sheriffSeat = 0; sheriffCandidates = [];
      var swallowed = badgeSwallowed || /swallow|boom|雙爆/.test(String(ev.reason || ""));
      if (swallowed) badgeSwallowed = true;
      panel("<h3>" + (swallowed ? "雙爆吞警徽" : "無警長") + "</h3><p>" +
        (swallowed ? "雙爆吞警徽，警徽流失，今局無警長。"
          : "今局無警長" + (ev.reason ? "（" + esc(ev.reason) + "）" : "") + "。") + "</p>");
      renderSeats();
    } else if (ev.type === "badge_transfer_begin") {
      showBadgeTransfer(ev.fromSeat, ev.seconds);
    } else if (ev.type === "badge_transferred") {
      sheriffSeat = ev.toSeat || 0;
      panel("<h3>警徽移交</h3><p>" + (ev.toSeat
        ? seatName(ev.fromSeat) + " 將警徽俾咗 " + seatName(ev.toSeat) + "，新警長誕生。"
        : seatName(ev.fromSeat) + " 撕毀警徽，今局無警長。") + "</p>");
      renderSeats();
    } else if (ev.type === "wolf_boom") {
      if (ev.swallowedBadge) { badgeSwallowed = true; sheriffSeat = 0; sheriffCandidates = []; }
      panel("<h3>狼人自爆</h3><p>" + seatName(ev.seat) + " 自爆出局。" +
        (ev.bloodmoonSeal ? "<br>血月使徒自爆，今晚神職技能被封印。" : "") +
        (ev.swallowedBadge ? "<br>雙爆吞警徽，警徽流失，今局無警長。" : "") + "</p>");
      toast(ev.seat + "號狼人自爆" + (ev.swallowedBadge ? "，雙爆吞警徽" : "") + "。");
      renderSeats(); updateBoomBtn(); updateDuelBtn();
    } else if (ev.type === "knight_duel") {
      panel("<h3>騎士決鬥</h3><p>" + seatName(ev.seat) + " 向 " + seatName(ev.target) + " 發動決鬥：" +
        (ev.success ? "對方係狼人，已出局，即將入夜。" : "對方係好人，騎士出局，發言繼續。") + "</p>");
      renderSeats(); updateBoomBtn(); updateDuelBtn();
    } else if (ev.type === "speech_direction_begin") {
      showSpeechDirection(ev.sheriffSeat, ev.seconds);
    } else if (ev.type === "speech_direction") {
      toast(ev.sheriffSeat + "號警長揀咗" +
        (ev.direction === "reverse" ? "逆序" : "順序") + "發言，警長最後歸票。");
      panel("<h3>發言方向</h3><p>" + seatName(ev.sheriffSeat) + " 警長揀咗" +
        (ev.direction === "reverse" ? "逆序" : "順序") + "發言" +
        (seatList56(ev.order).length
          ? "，順序：" + seatList56(ev.order).map(function (x) { return x + "號"; }).join(" → ") : "") + /* ninefix56-B */
        "。</p>");
    } else if (ev.type === "last_words_begin") {
      showLastWords(ev.seat, ev.seconds, ev.kind || "");
    } else if (ev.type === "chat") {
      if (!isMutedPlayer(ev.playerId || ev.id, ev.name))
        toast(ev.seat + "號 " + ev.name + "：" + ev.text);
    } else if (ev.type === "wolf_chat") {
      var wolfMuted = isMutedPlayer(ev.playerId || ev.id, ev.name);
      if (!wolfMuted) toast("🐺狼隊 " + ev.seat + "號：" + ev.text);
      var wl = $("rrWolfLog");
      if (wl) wl.innerHTML += "<br>" + num56(ev.seat) + "號：" + /* ninefix56-C */
        (wolfMuted ? "已靜音玩家訊息" : esc(ev.text));
    } else if (ev.type === "presence") {
      toast(ev.seat + "號" + (ev.connected ? "已連接" : "斷線（Bot代打）"));
    } else if (isPrivateB8(ev.type)) {
      showPrivateB8(ev);
    } else if (ev.type === "error") {
      var msgs = { room_not_found: "搵唔到呢個真人房號，唔會入 Bot 房扮真人房。",
        room_full: "房間已滿。",
        game_started: "遊戲已開始，入唔到。", not_all_ready: "未全部真人準備好。",
        host_only: "只有房主可以開始。", unsupported_board: "呢個板子未支援真人房。",
        already_in_room: "你已經喺房入面。", bad_token: "重連失敗，請重新入房。",
        password_required: "呢間係密碼私房，要入 4 位房間密碼。",
        wrong_password: "房間密碼唔啱。",
        bad_password: "房間密碼要 4 位數字。",
        too_many_attempts: "密碼連錯太多次，請等 1 分鐘再試。",
        not_speech: "而家唔係發言階段。", duel_needs_sheriff: "無存活警長，騎士唔可以決鬥。", duel_speech_only: "騎士只可以喺白天發言階段決鬥。",
        kick_not_host: "踢唔到：只有房主可以踢人。",
        not_host: "只有房主可以咁做。",
        kick_target_not_found: "踢唔到：呢位玩家已經唔喺房入面。",
        cannot_kick_bot: "Bot 座位唔使踢，開局會自動填補。",
        cannot_kick_self: "唔可以踢自己。",
        bad_target: "踢唔到：呢個座位唔係可踢嘅真人玩家。",
        not_in_room: "你唔喺房入面。",
        spectator_only: "觀戰者唔可以咁做。",
        crow_repeat: "唔可以連續兩晚誹謗同一人。",
        magician_swap_repeat: "呢位玩家今局已被交換過，唔可以再換。",
        bad_gift_item: "揀啱道具先（查驗／毒藥／免放逐）。",
        not_speech_direction: "而家唔係揀發言方向階段。",
        bad_direction: "方向要揀順序或者逆序。",
        idiot_no_vote: "白癡已翻牌出局，失去投票權（仍可發言）。",
        not_sheriff_phase: "而家唔係警長競選階段。",
        not_candidate: "你唔喺警上，唔可以退水。",
        candidate_no_vote: "警上候選人唔可以投票。",
        not_sheriff: "只有警長可以移交警徽。",
        boom_not_allowed: "而家唔可以自爆。",
        not_wolf: "只有狼人可以自爆。",
        gaze_repeat: "唔可以凝視已經凝視過嘅玩家。",
        saint_repeat: "唔可以連續兩晚救贖同一人。",
        sanction_repeat: "唔可以連續兩晚聖裁同一人。",
        priest_repeat: "唔可以連續兩晚聖光同一人。",
        possess_repeat: "唔可以附身已經附身過嘅玩家。",
        phantom_guard_repeat: "唔可以連續兩晚守同一人。",
        mech_guard_repeat: "唔可以連續兩晚守同一人。",
        mech_check_repeat: "呢位已經查驗過。",
        bad_identity: "揀返今晚身份先。",
        no_day_choice: "而家唔係白天選擇階段。",
        no_prince_choice: "而家唔係王子選擇階段。",
        gift_repeat: "唔可以重複派禮物俾同一人。",
        bad_gift: "揀返一份未派嘅禮物先。",
        bad_mode: "揀返技能先。",
        infect_limit: "最多感染 2 人。",
        cannot_vote: "你今日唔可以投票（可以發言）。",
        wolf_spirit_first_night_no_knife: "首夜狼隊只相認，唔可以刀人。",
        wolf_spirit_boom_banned: "冰／火狼王效果日，狼隊唔可以自爆。",
        no_poison_left: "毒藥已經用咗，今晚唔可以再毒。" }; /* ninefix64 */
      toast(ev.message || (Object.prototype.hasOwnProperty.call(msgs, ev.code)
        ? msgs[ev.code] : ("伺服器錯誤：" + ev.code))); /* ninefix56-B: code=toString 唔出 function */
      /* ninefix64 夜晚行動被拒（未記錄）：恢復 prompt 俾玩家重揀，
         唔好卡「已提交」等逾時。已記錄/唔係你步就唔恢復。 */
      if (prompt && state && state.phase === "night" && acted &&
          ["already_acted", "not_your_step", "not_night"].indexOf(ev.code) === -1)
        showPrompt(prompt, true);
      /* 密碼私房：彈窗入密碼再重試入房／觀戰，密碼唔入 URL */
      if ((ev.code === "password_required" || ev.code === "wrong_password") &&
          (params.get("srv") === "join" || params.get("srv") === "spectate")) {
        var code2 = pendingJoinCode || (params.get("room") || "").toUpperCase();
        var pwIn = window.prompt("密碼私房 " + code2 + "：請輸入 4 位房間密碼", "");
        if (pwIn && /^\d{4}$/.test(pwIn.trim())) {
          try { sessionStorage.setItem("hk-room-join-pw", pwIn.trim()); } catch (e) {}
          if (params.get("srv") === "spectate") HKServer.spectate(code2, myName(), pwIn.trim());
          else HKServer.joinRoom(code2, myName(), myAvatarKey(), pwIn.trim());
        } else {
          var stEl = $("statusText");
          if (stEl) stEl.textContent = "入唔到房：密碼私房未入啱密碼";
          setTimeout(function () { location.href = "join-room.html?room=" + encodeURIComponent(code2); }, 1200);
        }
        return;
      }
      /* 亂房號／房唔存在：講明並返跟房頁，唔留喺假大廳扮真人房 */
      if (ev.code === "room_not_found" &&
          (params.get("srv") === "join" || params.get("srv") === "spectate")) {
        var stEl2 = $("statusText");
        if (stEl2) stEl2.textContent = "搵唔到呢個真人房號";
        setTimeout(function () { location.href = "join-room.html"; }, 1200);
        return;
      }
      if (ev.code === "game_started" && !ev.message && params.get("room")) {
        panel("<h3>遊戲已開始</h3><p>入唔到做玩家，可以觀戰。</p>" +
          '<div class="rr-btns"><button type="button" class="rr-gold" data-rr-spec="1">👁 觀戰呢局</button></div>');
        $("rrPanel").querySelector("[data-rr-spec]").addEventListener("click", function () {
          location.href = "night.html?srv=spectate&room=" +
            encodeURIComponent(params.get("room").toUpperCase());
        });
      }
      if (ev.code === "room_not_found" || ev.code === "bad_token") {
        try { localStorage.removeItem("hk-server-room"); } catch (e) {}
      }
    }
  }
  HKServer.onEvent(function (ev) {
    try { if (ev && ev.type) onEvent(ev); } catch (e) { /* 未知事件/欄位唔 crash */ }
  });

  /* ---------- lobby 接線 ---------- */
  function updateLobbyChrome() {
    if (!state || page.indexOf("lobby") !== 0) return;
    var st = $("statusText");
    var humans = rrPlayers().filter(function (p) { return !p.isBot; }); /* ninefix56-C */
    var ready = humans.filter(function (p) { return p.ready; }).length;
    if (st) st.textContent = (state.hasPassword ? "密碼私房 " :
      state.public ? "公開真人房 " : "真人房 ") + state.code + " · 真人 " + humans.length +
      " 人，已準備 " + ready + "/" + humans.length +
      (rrPlayers().length < num56(state.size) ? "，空位開局時 Bot 填補" : ""); /* ninefix56-C */
    var btn = $("mainBtn");
    if (btn && state.you) {
      btn.textContent = state.you.host ? "開始遊戲"
        : (state.you.ready ? "取消準備" : "準備遊戲");
      btn.classList.toggle("purple", !state.you.host && !!state.you.ready);
    }
    var r2 = $("row2Text");
    if (r2 && params.get("view") !== "player")
      r2.textContent = (state.hasPassword ? "密碼私房" : state.public ? "公開房" : "真人房") +
        " · " + (params.get("speak") === "free" ? "自由麥" : "輪流發言");
    var host = rrPlayers().filter(function (p) { return p.host; })[0]; /* ninefix56-C */
    var r1 = $("row1Text");
    if (r1 && host && params.get("view") === "player")
      r1.textContent = host.name + " · 真人房";
  }
  function wireLobby() {
    var btn = $("mainBtn");
    if (btn && !btn._rrMain) {
      btn._rrMain = true;
      btn.addEventListener("click", function (e) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!state || !state.you) { toast("連接伺服器中…"); return; }
        if (state.you.host) HKServer.start();
        else HKServer.ready(!state.you.ready);
      }, true);
    }
    ["leaveBtn", "leaveTopBtn"].forEach(function (id) {
      var b = $(id);
      if (b && !b._rrLeave) { b._rrLeave = true;
        b.addEventListener("click", function (e) {
          e.preventDefault(); e.stopImmediatePropagation();
          if (window.HKVoice) HKVoice.stop();
          HKServer.leave();
          try { localStorage.removeItem("hk-server-room"); } catch (err) {}
          try { sessionStorage.removeItem("hk-room-create"); sessionStorage.removeItem("hk-room-join-pw"); } catch (err) {}
          location.href = "index.html";
        }, true);
      }
    });
    var inv = $("inviteBtn");
    if (inv && !inv._rrInv) { inv._rrInv = true;
      inv.textContent = "邀請好友";
      inv.addEventListener("click", function (e) {
        e.preventDefault(); e.stopImmediatePropagation();
        var code = state ? state.code : params.get("room");
        if (!code) { toast("連接伺服器中，攞到房號先邀請。"); return; }
        showInvitePanel(code);
      }, true);
    }
    wireVoiceButtons();
  }

  /* hk-server-url 合約衝突修正（2026-12-13 功能審計 B）：
     server 同源部署注入 hk-server-url=location.origin（http，API base 用），
     server-client.js 將佢當 WS URL 原樣用 → ws://host/（無 /ws）握手失敗，
     真人房全線連唔到。呢度將 http(s) base 轉做 ws(s)://host/ws 先 connect，
     唔改 localStorage（login/settings/topup 仲要用 http base）。 */
  function wsUrl() {
    /* ninefix47-B: 同 server-client 同一安全閘（https/wss 照用、http/ws 只准本機、
       >512/帳密/query/hash 唔用）；唔合規 return null，HKServer 跌返預設。 */
    var cand = [params.get("server")];
    try { cand.push(localStorage.getItem("hk-server-url")); } catch (e) {}
    for (var i = 0; i < cand.length; i++) {
      var v = cand[i];
      if (!v || typeof v !== "string" || v.length > 512 || /[\s\u0000-\u001F\u007F]/.test(v)) continue;
      try {
        var u = new URL(v.trim());
        var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
        if (u.protocol === "https:") u.protocol = "wss:";
        else if (u.protocol === "http:" && local) u.protocol = "ws:";
        else if (u.protocol === "ws:" && !local) continue;
        else if (u.protocol !== "wss:" && u.protocol !== "ws:") continue;
        if (u.username || u.password || u.search || u.hash) continue;
        var path = u.pathname.replace(/\/+$/, "");
        if (!/\/ws$/.test(path)) path += "/ws";
        return u.protocol + "//" + u.host + path;
      } catch (e) {}
    }
    return null;
  }
  window.HKWsUrl = wsUrl;

  function enterLobby() {
    wireLobby();
    var mode = params.get("srv"); // create|join|quick|rejoin
    var code = (params.get("room") || "").toUpperCase();
    var board = params.get("board") || "12-wolfking-guard";
    var st = $("statusText"); if (st) st.textContent = mode === "quick" ? "一鍵湊局配對中…" : "連接真人伺服器中…";
    if (mode === "quick") showQuickWaiting(board);
    pendingEnterDone = false;
    pendingEnter = function () { doEnterLobby(mode, code, board, st); };
    HKServer.connect(wsUrl(), 8000).then(function (ok) {
      if (!ok) { toast("連唔到真人伺服器，自動重連中…");
        if (st) st.textContent = "斷線，自動重連中…";
        showReconnectBanner("⚠ 連唔到伺服器，自動重連中…唔使重新整理");
        return; }
      runPendingEnter();
    });
  }
  function doEnterLobby(mode, code, board, st) {
    {
      if (mode === "quick") HKServer.quickMatch(board, myName(), myAvatarKey());
      else if (mode === "create") {
        /* 開房設定（權限／密碼）由 create-room 經 session 交接，密碼唔入 URL；
           無交接（直接入連結）預設公開房，唔靜靜雞變私房或掉轉。 */
        var cr = window.HKLocalRoom ? HKLocalRoom.loadCreate(board) : null;
        var perm = cr ? cr.perm : (params.get("perm") === "private" ? "private" : "public");
        if (perm === "private" && !(cr && /^\d{4}$/.test(cr.pw || ""))) {
          toast("密碼私房要先喺開房頁設定 4 位密碼。");
          if (st) st.textContent = "未開房：密碼私房未設定密碼";
          setTimeout(function () { location.href = "create-room.html?board=" + encodeURIComponent(board); }, 1200);
          return;
        }
        HKServer.createRoom(board, myName(), myAvatarKey(),
          { public: perm !== "private", password: perm === "private" ? cr.pw : null });
      }
      else if (mode === "join") {
        pendingJoinCode = code;
        var jpw = null;
        try { jpw = sessionStorage.getItem("hk-room-join-pw"); } catch (e) {}
        HKServer.joinRoom(code, myName(), myAvatarKey(), jpw);
      }
      else HKServer.reconnect(code, null);
    }
  }

  /* ---------- night/day 接線 ---------- */
  function enterGame() {
    wireVoiceButtons();
    // 本機 bot 面板唔好同真人面板打架：真人局隱藏本機 panel 內容
    var p = $("panel"); if (p) p.style.display = "none";
    panel("<h3>真人局</h3><p>連接伺服器中…</p>");
    wireGameButtons();
    pendingEnterDone = false;
    pendingEnter = function () { doEnterGame(); };
    HKServer.connect(wsUrl(), 8000).then(function (ok) {
      if (!ok) {
        panel("<h3>斷線重連中</h3><p>連唔到伺服器，自動重連中，唔使重新整理…</p>");
        showReconnectBanner("⚠ 連唔到伺服器，自動重連中…唔使重新整理");
        return;
      }
      runPendingEnter();
    });
  }
  function doEnterGame() {
    {
      if (params.get("srv") === "spectate") {
        pendingJoinCode = (params.get("room") || "").toUpperCase();
        var spw = null;
        try { spw = sessionStorage.getItem("hk-room-join-pw"); } catch (e) {}
        HKServer.spectate(pendingJoinCode, myName(), spw);
        panel("<h3>👁 觀戰中</h3><p>睇緊真人局，唔會見到任何人身份。</p>");
      } else HKServer.reconnect((params.get("room") || "").toUpperCase(), null);
      setTimeout(ensureVoice, 600); // B1 跳頁自動接返（room_state 到咗再 ensure 一次）
    }
    wireGameButtons();
  }
  var gameButtonsWired = false;
  function wireGameButtons() {
    if (gameButtonsWired) return;
    gameButtonsWired = true;
    var pass = $("passBtn");
    if (pass) pass.addEventListener("click", function (e) {
      e.stopImmediatePropagation();
      /* 過咪只限自己發言 + 關咪 */
      if (!state || !state.you || currentSpeechSeat !== state.you.seat) {
        toast("未到你發言，唔可以過咪。"); return;
      }
      speechToken++; currentSpeechSeat = 0; if (window.__dayTopbar && page === "day.html") __dayTopbar(state && state.day, "發言");
      if (window.HKVoice && HKVoice.isStarted()) HKVoice.setMuted(true);
      HKServer.speechDone(); toast("已過咪，咪已關。");
    }, true);
    var skill = $("skillBtn");
    if (skill) skill.addEventListener("click", function (e) {
      e.stopImmediatePropagation();
      toast(myRole ? "你嘅身份係「" + myRole + "」" : "身份等伺服器派發…");
    }, true);
  }

  /* ---------- create / join / hall 接線 ---------- */
  function goCreate(board, perm, speak, sheriff) {
    location.href = lobbyFor(board) + "?srv=create&board=" + encodeURIComponent(board) +
      "&view=host&perm=" + encodeURIComponent(perm || "public") +
      "&speak=" + encodeURIComponent(speak || "turn") +
      (sheriff ? "&sheriff=" + encodeURIComponent(sheriff) : "");
  }
  /* 讀開房頁而家揀咗嘅權限／密碼／發言模式 */
  function readCreateSettings() {
    var permBtn = document.querySelector("#permSeg button.on");
    var speakBtn = document.querySelector("#speakSeg button.on");
    var pwEl = $("pw");
    return { perm: permBtn ? permBtn.getAttribute("data-v") : "public",
      speak: speakBtn ? speakBtn.getAttribute("data-v") : "turn",
      pw: pwEl ? (pwEl.value || "").trim() : "" };
  }
  function goJoin(code) {
    location.href = "lobby-12.html?srv=join&room=" + encodeURIComponent(code) + "&view=player";
  }
  function wireCreate() {
    var btn = $("createBtn");
    if (btn) btn.addEventListener("click", function (e) {
      var board = params.get("board") || "12-wolfking-guard";
      var set = readCreateSettings();
      /* 私房密碼先驗證：唔啱就停，唔可以跌返公開房照開 */
      if (set.perm === "private" && !/^\d{4}$/.test(set.pw)) {
        e.preventDefault(); e.stopImmediatePropagation();
        toast("請輸入 4 位數字房間密碼（密碼私房唔會變公開房）");
        return;
      }
      if (window.HKLocalRoom) HKLocalRoom.saveCreate({ board: board, perm: set.perm,
        pw: set.perm === "private" ? set.pw : "", speak: set.speak,
        sheriff: params.get("sheriff") || "" });
      if (SUPPORTED.indexOf(board) === -1) {
        toast("呢個板真人版即將開放，開本機 Bot 練習房（唔係真人房）。"); return; // 原流程（本機）
      }
      e.preventDefault(); e.stopImmediatePropagation();
      goCreate(board, set.perm, set.speak, params.get("sheriff") || "");
    }, true);
    ["quickRoom", "joinRoom"].forEach(function (id) {
      var inp = $(id);
      if (inp) { inp.maxLength = 6; inp.removeAttribute("inputmode");
        /* ninefix23: 真人房號係英數，type=tel 喺 iPhone 得數字鍵盤打唔到字母 */
        inp.type = "text"; inp.setAttribute("autocapitalize", "characters");
        inp.setAttribute("autocorrect", "off"); inp.setAttribute("spellcheck", "false");
        inp.setAttribute("enterkeyhint", "go");
        inp.placeholder = "輸入 6 位真人房號（或 4 位本機房號）"; }
    });
    [["quickJoin", "quickRoom"], ["joinBtn", "joinRoom"]].forEach(function (pair) {
      var b = $(pair[0]);
      if (b) b.addEventListener("click", function (e) {
        var v = ($(pair[1]).value || "").trim().toUpperCase();
        if (/^[A-Z2-9]{6}$/.test(v)) {
          e.preventDefault(); e.stopImmediatePropagation(); goJoin(v);
        }
      }, true);
    });
  }
  function wireJoin() {
    var inp = $("jr");
    var preRoom = (params.get("room") || "").toUpperCase();
    if (inp && /^[A-Z2-9]{6}$/.test(preRoom)) {
      inp.value = preRoom;
      if (params.get("auto") === "1") { goJoin(preRoom); return; }
    }
    if (inp) { inp.maxLength = 6; inp.removeAttribute("inputmode");
      inp.type = "text"; inp.setAttribute("autocapitalize", "characters");
      inp.setAttribute("autocorrect", "off"); inp.setAttribute("spellcheck", "false");
      inp.setAttribute("enterkeyhint", "go");
      inp.placeholder = "輸入 6 位真人房號（或 4 位本機房號）"; }
    var b = $("jgo");
    if (b) b.addEventListener("click", function (e) {
      var v = (inp.value || "").trim().toUpperCase();
      if (/^[A-Z2-9]{6}$/.test(v)) {
        e.preventDefault(); e.stopImmediatePropagation(); goJoin(v);
      }
    }, true);
  }
  /* 一鍵湊局（最小版 2026-12-17）：先俾清楚選擇，唔作假房間／假人數。
     - Bot 補位即開：入真人房配對，空位開局時 Bot 填補（server 現有行為）。
     - 約朋友等齊真人：系統未有預約排隊，唔扮有；只複製／分享邀請文字
       約定時間，唔入配對、唔開房。
     - 取消：未入房之前隨時取消，唔會開房。 */
  var QUICK_INFO = {
    "hall-6.html": { board: "6-rookie", label: "6人新手局", size: 6 },
    "hall-fun.html": { board: "8-standard", label: "8人預女獵（標準）", size: 8 },
    "hall-12.html": { board: "12-wolfking-guard", label: "12人狼王守衛", size: 12 }
  };
  var BOARD_LABEL = { "6-rookie": "6人新手局", "8-standard": "8人預女獵（標準）",
    "12-wolfking-guard": "12人狼王守衛" };
  function hallFor(board) {
    if (board.indexOf("6-") === 0) return "hall-6.html";
    if (board.indexOf("8-") === 0 || board.indexOf("10-") === 0) return "hall-fun.html";
    return "hall-12.html";
  }
  function showQuickWaiting(board) {
    var label = BOARD_LABEL[board] || board;
    var size = parseInt(board, 10) || "";
    panel("<h3 data-qq-waiting=\"1\">一鍵湊局配對中…</h3>" +
      "<p>目標 <b>" + esc(label) + "</b>" + (size ? "（" + size + "人局）" : "") +
      "<br>等待伺服器安排真人房；真人人數入房後喺大廳顯示。<br>唔夠人會 Bot 補位。</p>" +
      '<div class="rr-btns"><button type="button" data-qq-back="1">取消配對，返大廳</button></div>');
    $("rrPanel").querySelector("[data-qq-back]").addEventListener("click", function () {
      if (window.HKVoice) HKVoice.stop();
      HKServer.leave();
      try { localStorage.removeItem("hk-server-room"); } catch (err) {}
      location.href = hallFor(board);
    });
  }
  function showQuickFailed(board) {
    panel("<h3>連唔到伺服器</h3><p>一鍵湊局未接通，未入到真人房（唔會入 Bot 房扮）。請檢查網絡再試。</p>" +
      '<div class="rr-btns"><button type="button" class="rr-gold" data-qq-back="1">返大廳</button></div>');
    $("rrPanel").querySelector("[data-qq-back]").addEventListener("click", function () {
      location.href = hallFor(board);
    });
  }
  function showQuickPanel(info) {
    panel("<h3>一鍵湊局</h3>" +
      "<p><b>" + esc(info.label) + "</b> · 真人可玩<br>" +
      "先搵現有公開真人房；冇就開新真人房等朋友入。<br>" +
      "真人人數入房後喺大廳顯示，唔會作假人數。</p>" +
      '<button type="button" class="rr-choice rr-gold" data-qq="bot">唔夠人 Bot 補位即開' +
      "<small>入真人房配對，空位開局時 Bot 填補</small></button>" +
      '<button type="button" class="rr-choice" data-qq="reserve">約朋友等齊真人' +
      "<small>複製邀請文字約定時間，唔入配對；系統未有預約排隊</small></button>" +
      '<div class="rr-btns"><button type="button" data-qq="cancel">取消</button></div>');
    var el = $("rrPanel"); el.style.bottom = "92px";
    el.querySelector('[data-qq="cancel"]').addEventListener("click", function () {
      hidePanel(); toast("已取消一鍵湊局，未入房。");
    });
    el.querySelector('[data-qq="reserve"]').addEventListener("click", function () {
      var link = location.origin + location.pathname.replace(/[^/]*$/, "") +
        "create-room.html?board=" + encodeURIComponent(info.board);
      var text = "約定一齊玩 HK狼人殺【" + info.label + "】真人房！" +
        "到時我開房俾 6 位房號你入，或者去開房頁揀呢個板：" + link;
      function manual() {
        panel("<h3>約朋友等齊真人</h3><p>複製以下文字 send 俾朋友約時間（未入配對、未開房）：</p>" +
          '<textarea readonly id="rrReserveText"></textarea>' +
          '<div class="rr-btns" style="margin-top:8px"><button type="button" data-qq-close="1">關閉</button></div>');
        var ta = $("rrReserveText"); ta.value = text; ta.focus(); ta.select();
        $("rrPanel").querySelector("[data-qq-close]").addEventListener("click", hidePanel);
      }
      if (navigator.share) {
        navigator.share({ title: "HK狼人殺", text: text })
          .then(function () { hidePanel(); toast("邀請已分享，未入配對。"); })
          .catch(function () { manual(); });
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          hidePanel(); toast("邀請文字已複製，send 俾朋友約時間啦（未入配對）。");
        }).catch(manual);
      } else manual();
    });
    el.querySelector('[data-qq="bot"]').addEventListener("click", function () {
      panel("<h3 data-qq-waiting=\"1\">一鍵湊局配對中…</h3>" +
        "<p>目標 <b>" + esc(info.label) + "</b>（" + info.size + "人局）<br>" +
        "等待伺服器安排真人房；真人人數入房後顯示。<br>唔夠人會 Bot 補位。</p>" +
        '<div class="rr-btns"><button type="button" data-qq="cancel-wait">取消配對</button></div>');
      var timer = setTimeout(function () {
        location.href = lobbyFor(info.board) + "?srv=quick&board=" +
          encodeURIComponent(info.board) + "&view=player";
      }, 900);
      $("rrPanel").querySelector('[data-qq="cancel-wait"]').addEventListener("click", function () {
        clearTimeout(timer); hidePanel();
        toast("已取消一鍵湊局，未入房。");
      });
    });
  }
  function wireHall() {
    var online = document.querySelector(".online");
    HKServer.connect(wsUrl(), 8000).then(function (ok) {
      if (online) online.textContent = ok
        ? "伺服器已連接 · 一鍵湊局入真人房，唔夠人 Bot 補位"
        : "連唔到伺服器 · 本機 Bot 房（唔係真人房）";
    });
    var q = $("quickMatch");
    if (q) q.textContent = "一鍵湊局";
    if (q) q.addEventListener("click", function (e) {
      e.preventDefault(); e.stopImmediatePropagation();
      showQuickPanel(QUICK_INFO[page] || QUICK_INFO["hall-12.html"]);
    }, true);
  }

  /* ---------- 啟動 ---------- */
  if (page.indexOf("lobby") === 0 && params.get("srv")) enterLobby();
  else if ((page === "night.html" || page === "day.html") && params.get("srv")) enterGame();
  else if (page === "create-room.html") wireCreate();
  else if (page === "join-room.html") wireJoin();
  else if (page.indexOf("hall") === 0) wireHall();

  window.HKRealRoom = { state: function () { return state; },
    isHost: isHost, kickPlayer: kickPlayer,
    iceServers: function () { return roomIceServers; },
    isMutedPlayer: isMutedPlayer,
    supported: SUPPORTED.slice(), inviteLink: inviteLink,
    showInvitePanel: showInvitePanel, showMicPanel: showMicPanel,
    showReplay: showReplay, shareImage: shareImage, phrases: PHRASES.slice(),
    /* headless 測試注入（唔影響正常流程） */
    _test: { setState: function (st) { state = st && typeof st === "object" ? normalizeState56(st) : st; syncSheriffFromState(st || {}); },
      onEvent: onEvent, renderSeats: renderSeats, updateBoomBtn: updateBoomBtn,
      setRole: function (r) { myRole = r; },
      showPrompt: showPrompt, showDayChoice: showDayChoice,
      b8State: function () { return b8; },
      reconnectBanner: function () { var el = $("rrReconnect");
        return el ? { text: el.textContent, display: el.style.display } : null; },
      spectateDelay: function () { return { isSpectator: isSpectator,
        delayMs: spectateDelayMs }; },
      sheriff: function () { return { sheriffSeat: sheriffSeat,
        badgeSwallowed: badgeSwallowed, sheriffCandidates: sheriffCandidates.slice() }; } } };
})();
