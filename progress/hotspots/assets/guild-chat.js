/* HK狼人殺 — 公會頻道聊天（2026-12-15 Leung「或者公會頻道聊天」）
   真人即時頻道：經 server presence 嘅 guildId 分流，server 保留最近 50 則。
   入口：訊息頁（mail.html）頂部「公會頻道」掣 + 公會頁「頻道」分頁。
   未入公會／連唔到伺服器一律講明，唔扮有訊息。 */
(function () {
  "use strict";
  if (!window.HKServer) return;
  var page = (location.pathname.split("/").pop() || "").toLowerCase();
  var PRESET = { "g-victoria": "維港狼影會", "g-moon": "月夜獵手團",
    "g-tst": "尖沙咀狼人殺", "g-lion": "獅山守護者" };
  var open = false, connected = false, msgs = [], seen = Object.create(null), online = 0; /* ninefix57-B: 原型 id 訊息唔好當重複掉走 */

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>\"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function load(k, d) { try { var v = JSON.parse(ls(k)); return v == null ? d : v; } catch (e) { return d; } }
  function tester() { return !!window.HK_TESTER; }
  function skey(b) { return tester() ? b + "-tester" : b; }
  function playerId() {
    var id = ls("hk-player-id");
    if (!id || !/^[A-Za-z0-9_-]{6,64}$/.test(id)) {
      id = "hk" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      try { localStorage.setItem("hk-player-id", id); } catch (e) {}
    }
    return id;
  }
  function cleanStr(v, cap) { /* ninefix58-C: 錯型字串唔好出 [object Object]/送上 server */
    return (typeof v === "string" && v.trim()) ? v.trim().slice(0, cap) : ""; }
  function myName() {
    var p = load("hk-profile", {});
    return cleanStr(p && p.name, 64) || cleanStr(ls("hk-player-name"), 64) || "阿傑";
  }
  function myAvatarKey() {
    var v = ls("hk-avatar");
    return v && /^a(0[1-9]|10)$/.test(v) ? v : "ajie";
  }
  function avatarSrc(av) {
    if (av === "ajie") return "assets/crops/ajie-avatar-256.webp";
    if (av && /^a(0[1-9]|10)$/.test(av)) return "assets/crops/avatar10-" + av.slice(1) + ".webp";
    return "assets/crops/avatar10-01.webp";
  }
  /* 第四批 B：正式模式公會以伺服器為準（/api/guilds mine），
     server 亦會用 authToken 驗證成員身份，client 自稱 guildId 無效。
     tester 先用本機演示公會。 */
  var serverGuild = null, serverGuildFetched = false;
  function ensureServerGuild() {
    if (tester() || serverGuildFetched || !window.HKSocial) {
      return Promise.resolve(serverGuild);
    }
    return HKSocial.guilds("").then(function (d) { /* ninefix57-B: 回應錯型唔好 throw */
      var mine = (d && d.mine && typeof d.mine === "object" && !Array.isArray(d.mine)) ? d.mine : null;
      serverGuild = mine && cleanStr(mine.id, 128) ? { id: cleanStr(mine.id, 128), /* ninefix58-C */
        name: cleanStr(mine.name, 64) } : null;
      serverGuildFetched = true;
      return serverGuild;
    }).catch(function () {
      /* ninefix50-B: 一次網絡失敗唔好成個 session 當未入公會，下次開面板再試 */
      return null;
    });
  }
  function myGuild() {
    if (!tester()) return serverGuild;
    if (window.HKState && HKState.myGuild) {
      var g = HKState.myGuild();
      if (g) return { id: g.id, name: g.name };
      return null;
    }
    var st = load(skey("hk-guild"), null);
    if (!st || !cleanStr(st.joinedId, 128)) return null; /* ninefix58-C */
    /* ninefix57-B: custom 錯型/null 行唔好死頁（實證 pageerror）；PRESET 原型名唔好出 function */
    var custom = (Array.isArray(st.custom) ? st.custom : []).filter(function (x) {
      return x && typeof x === "object" && x.id === st.joinedId; })[0];
    return { id: cleanStr(st.joinedId, 128), name: cleanStr(custom && custom.name, 64) || /* ninefix58-C */
      (Object.prototype.hasOwnProperty.call(PRESET, st.joinedId) ? PRESET[st.joinedId] : cleanStr(st.joinedId, 128)) };
  }
  /* 靜音實際過濾（2026-12-17 第二批）：hk-muted-players [{id,name,ts}]，
     id（playerId）或 name 匹配即摺疊，撳先展開；名單變更即時重畫。 */
  function isMuted(id, name) {
    var list = load("hk-muted-players", []);
    if (!Array.isArray(list)) return false;
    return list.some(function (m) { /* ninefix57-B: null 行守衛 */
      return m && typeof m === "object" &&
        ((id && m.id === id) || (name && (m.name === name || m.id === name)));
    });
  }
  var expandedMuted = Object.create(null); /* ninefix57-B: 原型 id 靜音唔好自動展開 */
  function timeText(ts) {
    var d = new Date(ts);
    if (isNaN(d.getTime())) return ""; /* ninefix50-B */
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  var css = document.createElement("style");
  css.textContent =
    "#hkGuildChat{position:fixed;top:0;bottom:0;left:50%;transform:translateX(-50%);" +
    "width:min(100vw,430px);z-index:9999;display:none;flex-direction:column;" +
    "background:linear-gradient(180deg,#1e1236,#0c0618);color:#f3e9c8;" +
    "font-family:'Noto Serif TC','Noto Sans TC',serif}" +
    "#hkGuildChat.on{display:flex}" +
    "#hkGuildChat .gc-head{flex:none;display:flex;align-items:center;gap:8px;padding:14px 14px 10px;" +
    "border-bottom:1px solid rgba(212,175,55,.55)}" +
    "#hkGuildChat .gc-title{flex:1;min-width:0}" +
    "#hkGuildChat .gc-title b{display:block;font-size:17px;color:#ffe9a8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    "#hkGuildChat .gc-title span{font-size:12px;color:#cbbd92}" +
    "#hkGuildChat .gc-close{flex:none;min-width:44px;min-height:40px;border-radius:999px;cursor:pointer;" +
    "border:1px solid rgba(212,175,55,.85);background:rgba(24,10,40,.92);color:#f5d76e;font-family:inherit;font-weight:900}" +
    "#hkGuildChat .gc-list{flex:1;overflow-y:auto;padding:12px 12px 8px;-webkit-overflow-scrolling:touch}" +
    "#hkGuildChat .gc-empty{text-align:center;color:#cbbd92;font-size:13.5px;line-height:1.9;padding:34px 18px}" +
    "#hkGuildChat .gc-empty a{color:#ffe9a8;font-weight:900}" +
    "#hkGuildChat .gc-row{display:flex;gap:8px;margin-bottom:12px;align-items:flex-start}" +
    "#hkGuildChat .gc-row.me{flex-direction:row-reverse}" +
    "#hkGuildChat .gc-row img{width:36px;height:36px;border-radius:50%;object-fit:cover;flex:none;" +
    "border:2px solid rgba(212,175,55,.8)}" +
    "#hkGuildChat .gc-wrap{max-width:72%;min-width:0}" + /* ninefix61-D bubble同player-chat修法 */
    "#hkGuildChat .gc-bub{min-width:44px;max-width:100%;padding:7px 11px 8px;border-radius:12px;font-size:14px;line-height:1.55;" +
    "background:rgba(46,26,74,.95);border:1px solid rgba(212,175,55,.45);word-break:normal;overflow-wrap:anywhere;text-align:left}" +
    "#hkGuildChat .gc-row.me .gc-bub{background:linear-gradient(180deg,#f7dc8f,#d9ae35);color:#2a1c04;border-color:#8a6d1f}" +
    "#hkGuildChat .gc-meta{font-size:11px;color:#cbbd92;margin:0 2px 3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" + /* ninefix61-D meta/time唔切 */
    "#hkGuildChat .gc-row.me .gc-meta{text-align:right}" +
    "#hkGuildChat .gc-foot{flex:none;display:flex;gap:8px;padding:10px 12px calc(12px + env(safe-area-inset-bottom));" +
    "border-top:1px solid rgba(212,175,55,.55)}" +
    "#hkGuildChat .gc-input{flex:1;min-width:0;min-height:44px;border-radius:999px;padding:8px 15px;" +
    "border:1px solid rgba(212,175,55,.8);background:rgba(10,5,22,.95);color:#f3e9c8;" +
    "font-family:inherit;font-size:16px;text-align:left;user-select:text;-webkit-user-select:text}" +
    "#hkGuildChat .gc-send{flex:none;min-width:68px;min-height:44px;border-radius:999px;cursor:pointer;" +
    "border:1px solid #8a6d1f;background:linear-gradient(180deg,#ffe9a3,#e8b93e 55%,#b8860b);" +
    "color:#2a1c04;font-family:inherit;font-size:15px;font-weight:900}" +
    "#hkGuildChat .gc-send:disabled{opacity:.5;cursor:default}" +
    "#hkGuildChat .gc-pin{flex:none;margin:10px 12px 0;padding:9px 12px;border:1px solid rgba(212,175,55,.65);border-radius:10px;background:rgba(36,18,66,.95);color:#e8dcc0;font-size:13px;line-height:1.6}" +
    "#hkGuildChat .gc-pin b{color:#ffe9a8}" +
    "#hkGuildChat .gc-emoji{flex:none;display:flex;gap:6px;padding:8px 12px 0;overflow-x:auto}" +
    "#hkGuildChat .gc-emoji button{flex:none;min-width:44px;min-height:38px;border-radius:999px;cursor:pointer;border:1px solid rgba(212,175,55,.55);background:rgba(24,10,40,.92);font-size:18px}" +
    ".gc-entry{display:flex;gap:8px;margin:0 0 10px}" +
    ".gc-entry button{flex:1;min-height:42px;border-radius:999px;cursor:pointer;font-family:'Noto Serif TC',serif;" +
    "font-size:14px;font-weight:900;border:1px solid rgba(212,175,55,.85);" +
    "background:rgba(24,10,40,.92);color:#e8d9ae}" +
    ".gc-entry button.on{background:linear-gradient(180deg,#7ec8f7,#2b7fc4);color:#06283d;border-color:#bfe6ff}" +
    "#hkGuildChat .gc-muted{display:block;cursor:pointer;border:1px dashed rgba(212,175,55,.6);" +
    "background:rgba(20,12,38,.75);color:#a99bc4;border-radius:12px;padding:8px 12px;font:inherit;font-size:13px;text-align:left}";
  document.head.appendChild(css);

  function panel() {
    var el = $("hkGuildChat");
    if (el) return el;
    el = document.createElement("div");
    el.id = "hkGuildChat";
    el.innerHTML =
      '<div class="gc-head"><div class="gc-title"><b id="gcName">公會頻道</b>' +
      '<span id="gcStatus">連接緊…</span></div>' +
      '<button type="button" class="gc-close" id="gcClose">收起</button></div>' +
      '<div class="gc-pin" id="gcPin"><b>📌 置頂公告</b><br><span id="gcPinTx">歡迎嚟到公會頻道，文明交流，組隊開局記得講明板子同時間。</span></div>' +
      '<div class="gc-list" id="gcList"></div>' +
      '<div class="gc-emoji" aria-label="快捷表情">' +
      ["🐺","🌙","👍","🎉","😂","❤️","🔥","👏"].map(function(e){
        return '<button type="button" data-gc-emoji="' + e + '" aria-label="加入表情 ' + e + '">' + e + '</button>';
      }).join("") + '</div>' +
      '<div class="gc-foot"><input class="gc-input" id="gcInput" type="text" maxlength="200" ' +
      'placeholder="同公會成員講句…" autocomplete="off">' +
      '<button type="button" class="gc-send" id="gcSend">傳送</button></div>';
    document.body.appendChild(el);
    $("gcClose").addEventListener("click", closePanel);
    el.querySelectorAll("[data-gc-emoji]").forEach(function(b){
      b.addEventListener("click", function(){
        var input = $("gcInput");
        input.value = (input.value + b.getAttribute("data-gc-emoji")).slice(0, 200);
        input.focus();
      });
    });
    $("gcSend").addEventListener("click", sendMsg);
    $("gcInput").addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); sendMsg(); }
    });
    return el;
  }
  function setStatus(t) { var s = $("gcStatus"); if (s) s.textContent = t; }
  function cleanMsg(m) { /* ninefix58-C: 歷史/即時訊息型別+長度消毒，巨型 text 唔好凍結 DOM */
    if (!m || typeof m !== "object" || Array.isArray(m)) return null;
    return { id: cleanStr(m.id, 128) || (typeof m.id === "number" && isFinite(m.id) ? String(m.id) : ""),
      playerId: cleanStr(m.playerId, 128), name: cleanStr(m.name, 64) || "玩家",
      text: typeof m.text === "string" ? m.text.slice(0, 500) : "",
      ts: (typeof m.ts === "number" && isFinite(m.ts)) ? m.ts : 0,
      avatar: cleanStr(m.avatar, 16) };
  }
  function cleanOnline(v) { return Math.min(99999, Math.max(0, Math.floor(Number(v)) || 0)); } /* ninefix58-C */
  function renderList() {
    var list = $("gcList"); if (!list) return;
    var g = myGuild();
    if (!g) {
      list.innerHTML = '<div class="gc-empty">' + (tester()
        ? '你未加入公會，入咗公會先有頻道聊天。'
        : '未加入公會（要登入註冊帳號並加入公會，先有頻道聊天）。') + '<br>' +
        '<a href="guild-search.html">去搵公會 →</a></div>';
      return;
    }
    if (!msgs.length) {
      list.innerHTML = '<div class="gc-empty">' +
        (connected ? "頻道暫時未有訊息，你講第一句啦。" : "連接緊伺服器…") + "</div>";
      return;
    }
    var me = playerId();
    list.innerHTML = msgs.map(function (m) {
      var mine = m.playerId === me;
      if (!mine && isMuted(m.playerId, m.name) && !expandedMuted[m.id]) {
        return '<div class="gc-row">' +
          '<img src="' + avatarSrc(m.avatar) + '" alt="">' +
          '<div class="gc-wrap"><div class="gc-meta">' + esc(m.name) + " · " + timeText(m.ts) + " · 已靜音</div>" +
          '<button type="button" class="gc-muted" data-gc-expand="' + esc(m.id) + '">' +
          "已靜音玩家訊息（撳展開）</button></div></div>";
      }
      return '<div class="gc-row' + (mine ? " me" : "") + '">' +
        '<img src="' + avatarSrc(m.avatar) + '" alt="">' +
        '<div class="gc-wrap"><div class="gc-meta">' + esc(mine ? "我" : m.name) + " · " + timeText(m.ts) + "</div>" +
        '<div class="gc-bub">' + esc(m.text) + "</div></div></div>";
    }).join("");
    list.querySelectorAll("[data-gc-expand]").forEach(function (b) {
      b.addEventListener("click", function () {
        expandedMuted[b.getAttribute("data-gc-expand")] = true; renderList();
      });
    });
    list.scrollTop = list.scrollHeight;
  }
  function addMsg(raw) {
    var m = cleanMsg(raw); /* ninefix58-C */
    if (!m) return;
    if (m.id && seen[m.id]) return;
    if (m.id) seen[m.id] = 1;
    msgs.push(m);
    if (msgs.length > 80) { msgs = msgs.slice(-80);
      seen = Object.create(null); msgs.forEach(function (x) { if (x.id) seen[x.id] = 1; }); }
    if (open) renderList();
  }
  function hello() {
    var g = myGuild();
    HKServer.presenceHello({ playerId: playerId(), name: myName(),
      avatar: myAvatarKey(), guildId: g ? g.id : null, guildName: g ? g.name : null });
  }
  function connect() {
    var g = myGuild();
    if (!g) { connected = false; setStatus("未加入公會"); renderList(); return; }
    setStatus("連接緊…");
    HKServer.connect(null, 8000).then(function (ok) {
      connected = !!ok;
      if (!ok) { setStatus("連唔到伺服器，撳傳送再試"); renderList(); return; }
      hello();
      HKServer.guildChatHistory();
      setTimeout(function () { if (open && connected) { hello(); HKServer.guildChatHistory(); } }, 1500);
    });
  }
  function sendMsg() {
    var input = $("gcInput"), text = (input.value || "").trim();
    if (!text) return;
    if (!myGuild()) { renderList(); setStatus("未加入公會，入咗公會先可以傳送"); return; }
    if (!connected || !HKServer.isOnline()) {
      connect();
      setStatus("連接緊，連到再撳傳送");
      return;
    }
    hello();
    if (HKServer.guildChat(text)) input.value = "";
    else { connected = false; setStatus("連唔到伺服器，撳傳送再試"); }
  }
  function openPanel() {
    var el = panel(), g = myGuild();
    open = true; el.classList.add("on");
    $("gcName").textContent = g ? g.name + " · 公會頻道" : "公會頻道";
    if (!tester() && !serverGuildFetched) {
      setStatus("讀取緊公會資料…");
      ensureServerGuild().then(function () {
        if (!open) return;
        var g2 = myGuild();
        $("gcName").textContent = g2 ? g2.name + " · 公會頻道" : "公會頻道";
        renderList(); connect();
      });
    }
    var pinTx = $("gcPinTx");
    if (pinTx) {
      var desc = "";
      try { var mg = tester() && window.HKState && HKState.myGuild(); desc = mg && (mg.desc || mg.note) || ""; } catch (e) {}
      pinTx.textContent = desc || "歡迎嚟到公會頻道，文明交流，組隊開局記得講明板子同時間。";
    }
    renderList(); connect();
  }
  function closePanel() {
    open = false;
    var el = $("hkGuildChat"); if (el) el.classList.remove("on");
  }

  HKServer.onEvent(function (ev) {
    if (!ev) return;
    if (ev.type === "guild_chat_history") {
      var g = myGuild();
      if (!g || ev.guildId !== g.id) return;
      connected = true;
      online = cleanOnline(ev.online); /* ninefix58-C */
      msgs = []; seen = Object.create(null); /* ninefix57-B */
      (Array.isArray(ev.messages) ? ev.messages : []).slice(-80).forEach(function (raw) {
        var m = cleanMsg(raw); if (!m) return; /* ninefix58-C */
        if (m.id) { if (seen[m.id]) return; seen[m.id] = 1; }
        msgs.push(m);
      });
      if (msgs.length > 80) msgs = msgs.slice(-80); /* ninefix57-B: 歷史同 addMsg 一致封頂，唔好 DOM 爆 */
      setStatus("在線成員 " + online + " 人");
      if (open) renderList();
    } else if (ev.type === "guild_chat") {
      var g2 = myGuild();
      if (!g2 || ev.guildId !== g2.id) return;
      online = cleanOnline(ev.online) || online; /* ninefix58-C */
      setStatus("在線成員 " + online + " 人");
      addMsg(ev.message);
    } else if (ev.type === "error" && open &&
        ["no_guild", "no_presence", "chat_rate_limited", "empty_message"].indexOf(ev.code) !== -1) {
      if (ev.code === "chat_rate_limited") setStatus("講得太快，等一等再傳");
      else if (ev.code === "no_guild") { setStatus("未加入公會"); renderList(); }
      else if (ev.code === "no_presence") { hello(); HKServer.guildChatHistory(); }
    } else if (ev.type === "status" && ev.status === "offline") {
      connected = false;
      if (open) setStatus("連線中斷，撳傳送再連");
    }
  });

  /* 入口注入 */
  function injectEntry() {
    if (page === "mail.html") {
      var main = $("mailMain");
      if (!main || $("gcEntry")) return;
      var bar = document.createElement("div");
      bar.className = "gc-entry"; bar.id = "gcEntry";
      bar.innerHTML = '<button type="button" class="on" id="gcOpenBtn">💬 公會頻道聊天</button>';
      main.parentNode.insertBefore(bar, main);
      $("gcOpenBtn").addEventListener("click", openPanel);
    } else if (page === "guild.html") {
      var tabs = $("gtabs");
      if (!tabs || $("gcTab")) return;
      var b = document.createElement("button");
      b.type = "button"; b.id = "gcTab"; b.textContent = "頻道";
      b.addEventListener("click", openPanel);
      tabs.appendChild(b);
    }
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", injectEntry);
  else injectEntry();

  try {
    if (new URLSearchParams(location.search).get("guildchat") === "1")
      setTimeout(openPanel, 60);
  } catch (e) {}
  window.addEventListener("hk-muted-changed", function () { if (open) renderList(); });
  window.addEventListener("storage", function (e) {
    if (e.key === "hk-muted-players" && open) renderList();
  });
  window.HKGuildChat = { open: openPanel, close: closePanel, isMuted: isMuted,
    _test: { setMsgs: function (list) { msgs = (Array.isArray(list) ? list : []).map(cleanMsg).filter(Boolean).slice(-80); seen = Object.create(null); /* ninefix58-C */
      msgs.forEach(function (m) { if (m.id) seen[m.id] = 1; }); open = true; panel().classList.add("on"); renderList(); } } };
})();
