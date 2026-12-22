/* HK狼人殺 — 玩家聊天（訊息頁，2026-12-15）
   經真人伺服器 presence 私訊其他玩家：即時送達；對方離線就暫存
   伺服器記憶體，對方下次上線入訊息頁會見到（伺服器重啟會清走，
   介面有寫明，唔扮永久保存）。 */
(function () {
  "use strict";
  var root = document.getElementById("chatMain");
  if (!root || !window.HKServer) return;

  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function load(k, d) { try { var v = JSON.parse(ls(k)); return v == null ? d : v; } catch (e) { return d; } }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>\"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function playerId() {
    var id = ls("hk-player-id");
    if (!id || !/^[A-Za-z0-9_-]{6,64}$/.test(id)) {
      id = "hk" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      try { localStorage.setItem("hk-player-id", id); } catch (e) {}
    }
    return id;
  }
  var ME = playerId();
  function myName() { /* ninefix57-B+C: 錯型名唔好出/送 [object Object]，trim+封頂64 */
    var p = load("hk-profile", {});
    if (p && typeof p === "object" && typeof p.name === "string" && p.name.trim())
      return p.name.trim().slice(0, 64);
    var n = ls("hk-player-name");
    return (typeof n === "string" && n.trim()) ? n.trim().slice(0, 64) : "阿傑";
  }
  function myAvatar() { var v = ls("hk-avatar"); return v && /^a(0[1-9]|10)$/.test(v) ? v : "ajie"; }
  function avatarSrc(av) {
    if (av === "ajie") return "assets/crops/ajie-avatar-256.webp";
    if (av && /^a(0[1-9]|10)$/.test(av)) return "assets/crops/avatar10-" + av.slice(1) + ".webp";
    return "assets/crops/avatar10-01.webp";
  }
  function guild() {
    if (window.HKState && HKState.myGuild) { var g = HKState.myGuild(); if (g) return g; }
    return null;
  }
  function timeText(ts) {
    var d = new Date(ts), now = new Date();
    if (isNaN(d.getTime())) return ""; /* ninefix50-B */
    var hm = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    return d.toDateString() === now.toDateString() ? hm
      : (d.getMonth() + 1) + "/" + d.getDate() + " " + hm;
  }

  /* 靜音實際過濾（2026-12-17 第二批）：讀 hk-muted-players
     [{id,name,ts}]（commercial.js HKCompliance.toggleMute／
     player-profile 同一格式），id 或 name 匹配即摺疊訊息。 */
  function mutedList() { /* ninefix57-B: null 行唔好令 isMuted 讀 .id 死（實證 rows=0） */
    var list = load("hk-muted-players", []);
    return Array.isArray(list) ? list.filter(function (m) {
      return m && typeof m === "object" && !Array.isArray(m); }) : [];
  }
  /* 穩定 ID 優先：條目有穩定 id 而查詢帶 id 時只認 id，同名唔誤傷；
     無 id 先用名對（同 commercial/voice 一致）。 */
  function isMuted(id, name) {
    return mutedList().some(function (m) {
      if (id && m.id === id) return true;
      if (id && m.id && m.id !== m.name) return false;
      return !!(name && (m.name === name || m.id === name));
    });
  }
  var expandedMuted = Object.create(null); /* ninefix57-B: 原型 id 唔好未撳當已展開 */ // message id -> true（用戶撳展開先睇）
  var css = document.createElement("style");
  css.textContent =
    "#chatMain{display:none;flex-direction:column;min-height:0}" +
    "#chatMain.on{display:flex}" +
    ".pc-status{font-size:12px;color:#cbbd92;text-align:center;margin:0 2px 8px;line-height:1.6}" +
    ".pc-status b{color:#8fe3a8}" +
    ".pc-search{display:flex;gap:7px;margin-bottom:9px}" +
    ".pc-search input{flex:1;min-width:0;height:40px;border-radius:999px;border:1px solid rgba(212,175,55,.75);" +
    "background:rgba(16,8,28,.92);color:#f3e9c8;padding:0 14px;font-size:16px;text-align:left!important}" +
    ".pc-search button{flex:none;height:40px;padding:0 16px;border-radius:999px;cursor:pointer;" +
    "border:1px solid #7fc4e8;background:linear-gradient(180deg,#bfe6f7,#5aa7d6);color:#0b2a3d;" +
    "font-family:inherit;font-weight:900;font-size:14px}" +
    ".pc-sec{font-size:13px;color:#f5d76e;font-weight:900;margin:8px 2px 6px}" +
    ".pc-list{flex:1;overflow-y:auto;min-height:0;-webkit-overflow-scrolling:touch}" +
    ".pc-row{display:flex;align-items:center;gap:10px;width:100%;text-align:left;cursor:pointer;" +
    "padding:10px 12px;margin-bottom:8px;border:1px solid rgba(201,162,39,.55);border-radius:10px;" +
    "background:rgba(20,12,38,.85);color:#f3e9c8;font-family:inherit}" +
    ".pc-row img{width:42px;height:42px;border-radius:50%;object-fit:cover;flex:none;border:2px solid rgba(212,175,55,.8)}" +
    ".pc-row .pc-tx{flex:1;min-width:0}" +
    ".pc-row .pc-nm{font-size:15px;font-weight:900;color:#ffe9a8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".pc-row .pc-sub{font-size:12px;color:#c4b6dd;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}" +
    ".pc-on{flex:none;font-size:11px;font-weight:900;color:#8fe3a8}" +
    ".pc-off{flex:none;font-size:11px;color:#a99bc4}" +
    ".pc-unread{flex:none;min-width:20px;height:20px;border-radius:999px;background:#e74c3c;color:#fff;" +
    "font-size:12px;font-weight:900;display:flex;align-items:center;justify-content:center;padding:0 5px}" +
    ".pc-empty{text-align:center;color:#cbbd92;font-size:13px;line-height:1.9;padding:26px 14px;" +
    "border:1px dashed rgba(201,162,39,.55);border-radius:10px;background:rgba(20,12,38,.7)}" +
    ".pc-head{display:flex;align-items:center;gap:9px;margin-bottom:8px}" +
    ".pc-head img{width:38px;height:38px;border-radius:50%;object-fit:cover;border:2px solid rgba(212,175,55,.8)}" +
    ".pc-head .pc-nm{flex:1;min-width:0;font-size:16px;font-weight:900;color:#ffe9a8;" +
    "white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".pc-back{flex:none;height:36px;padding:0 14px;border-radius:999px;cursor:pointer;" +
    "border:1px solid rgba(212,175,55,.85);background:rgba(24,10,40,.92);color:#f5d76e;" +
    "font-family:inherit;font-weight:900;font-size:13px}" +
    ".pc-msgs{flex:1;overflow-y:auto;min-height:0;padding:4px 2px 10px;-webkit-overflow-scrolling:touch}" +
    ".pc-msg{display:flex;margin:7px 0}" +
    ".pc-msg.me{justify-content:flex-end}" +
    ".pc-wrap{max-width:78%;min-width:0}" + /* ninefix61-D bubble: 寬度上限放wrapper,唔再同bubble %循環縮到Hi直排 */
    ".pc-bubble{min-width:44px;max-width:100%;padding:9px 13px;border-radius:16px;font-size:15px;line-height:1.55;" +
    "word-break:normal;overflow-wrap:anywhere;text-align:left}" +
    ".pc-msg.them .pc-bubble{background:rgba(46,26,74,.96);border:1px solid rgba(212,175,55,.55);color:#f3e9c8;border-bottom-left-radius:5px}" +
    ".pc-msg.me .pc-bubble{background:linear-gradient(180deg,#bfe6f7,#5aa7d6);color:#0b2a3d;font-weight:700;border-bottom-right-radius:5px}" +
    ".pc-time{font-size:10px;color:#a99bc4;margin-top:3px;text-align:right;white-space:nowrap;padding:0 2px}" + /* ninefix61-D time唔切 */
    ".pc-msg.them .pc-time{text-align:left}" +
    ".pc-compose{display:flex;gap:7px;padding-top:8px}" +
    ".pc-compose input{flex:1;min-width:0;height:44px;border-radius:999px;border:1px solid rgba(127,196,232,.85);" +
    "background:rgba(10,24,40,.94);color:#eaf6ff;padding:0 16px;font-size:16px;text-align:left!important}" +
    ".pc-compose button{flex:none;height:44px;padding:0 20px;border-radius:999px;cursor:pointer;" +
    "border:1px solid #7fc4e8;background:linear-gradient(180deg,#bfe6f7,#5aa7d6);color:#0b2a3d;" +
    "font-family:inherit;font-weight:900;font-size:15px}" +
    ".pc-compose button:disabled{opacity:.5;cursor:default}" +
    ".pc-muted{display:block;width:100%;text-align:left;cursor:pointer;border:1px dashed rgba(212,175,55,.6);" +
    "background:rgba(20,12,38,.75);color:#a99bc4;border-radius:14px;padding:8px 12px;font:inherit;font-size:13px}" +
    ".pc-muted-tag{flex:none;font-size:11px;font-weight:900;color:#ffb3b3}";
  document.head.appendChild(css);

  var players = [], conversations = [], peer = null, messages = [];
  var connected = false, connecting = false, searchText = "";

  function toast(msg) {
    var t = document.getElementById("toast");
    if (!t) return;
    t.textContent = msg; t.classList.add("show");
    clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove("show"); }, 3200);
  }
  function hello() {
    var g = guild();
    HKServer.presenceHello({ playerId: ME, name: myName(), avatar: myAvatar(),
      guildId: g && typeof g.id === "string" ? g.id : null, /* ninefix57-C */
      guildName: g && typeof g.name === "string" ? g.name.slice(0, 64) : null });
  }
  function refresh() { if (connected) HKServer.chatDirectory(); }
  function connect() {
    if (connected || connecting) return;
    connecting = true; render();
    HKServer.connect(null, 9000).then(function (ok) {
      connecting = false; connected = !!ok;
      if (ok) { hello(); setTimeout(refresh, 250); }
      render();
    });
  }
  function unreadTotal() {
    return conversations.reduce(function (n, c) { var u = Math.floor(Number(c && c.unread)); return n + (isFinite(u) && u > 0 ? u : 0); }, 0);
  }
  function paintBadge() {
    var b = document.getElementById("chatUnread");
    if (!b) return;
    var n = unreadTotal();
    b.textContent = n > 9 ? "9+" : String(n);
    b.style.display = n ? "inline-flex" : "none";
  }

  function statusHtml() {
    if (connecting) return '<p class="pc-status">連接緊聊天伺服器…</p>';
    if (!connected) return '<p class="pc-status">未連接到伺服器，撳下面「重新連接」再試。</p>' +
      '<div class="pc-search"><button type="button" id="pcRetry" style="flex:1">重新連接</button></div>';
    return '<p class="pc-status"><b>已連接</b> · 撳在線玩家即刻聊天；對方離線會暫存，佢上線就睇到。</p>';
  }
  function rowHtml(p, sub, unread) {
    var on = p.online || p.status === "online" || p.status === "in_room" || p.status === "gaming";
    var st = p.status === "gaming" ? "遊戲中" : p.status === "in_room" ? "喺房間" : on ? "在線" : "離線";
    return '<button type="button" class="pc-row" data-pc-peer="' + esc(p.playerId) + '">' +
      '<img src="' + avatarSrc(p.avatar) + '" alt="">' +
      '<span class="pc-tx"><span class="pc-nm">' + esc(p.name) + '</span>' +
      '<span class="pc-sub" style="display:block">' + esc(sub) + "</span></span>" +
      (unread ? '<span class="pc-unread">' + (unread > 9 ? "9+" : Math.floor(Number(unread)) || 0) + "</span>" : "") +
      '<span class="' + (on ? "pc-on" : "pc-off") + '">' + st + "</span></button>";
  }
  function renderList() {
    var q = searchText.trim().toLowerCase();
    var convIds = Object.create(null); /* ninefix57-B: __proto__ playerId 唔好寫唔入 */
    var html = statusHtml();
    html += '<div class="pc-search"><input id="pcSearch" type="search" maxlength="64" aria-label="搜尋玩家" ' +
      'placeholder="搜尋玩家名，或貼上玩家 ID" value="' + esc(searchText) + '">' +
      '<button type="button" id="pcGo">聊天</button></div>';
    var convs = conversations.filter(function (c) {
      if (!c || !c.peer || !c.peer.playerId) return false; /* ninefix50-B */
      convIds[c.peer.playerId] = 1;
      return !q || String(c.peer.name || "").toLowerCase().indexOf(q) !== -1;
    });
    if (convs.length) {
      html += '<div class="pc-sec">最近對話</div><div class="pc-list" id="pcList">' +
        convs.slice(0, 200).map(function (c) { /* ninefix57-C: 渲染封頂，搜尋先過濾後封頂 */
          if (isMuted(c.peer.playerId, c.peer.name))
            return rowHtml(c.peer, "已靜音 · 訊息已摺疊", 0);
          return rowHtml(c.peer, (c.lastFromMe ? "你：" : "") +
            (c.lastText == null ? "" : c.lastText), c.unread);
        }).join("");
    } else {
      html += '<div class="pc-list" id="pcList">';
    }
    var online = players.filter(function (p) {
      return p && p.playerId && !convIds[p.playerId] &&
        (!q || String(p.name || "").toLowerCase().indexOf(q) !== -1);
    });
    if (online.length) {
      html += '<div class="pc-sec">在線玩家（' + online.length + '）</div>' +
        online.slice(0, 200).map(function (p) { return rowHtml(p, "撳入去同佢聊天", 0); }).join(""); /* ninefix57-C */
    }
    if (!convs.length && !online.length) {
      html += '<div class="pc-empty">' + (connected
        ? "而家未有其他玩家在線。<br>叫朋友開遊戲入嚟，或者貼上佢嘅玩家 ID 直接留言，佢上線就睇到。<br>我嘅玩家 ID：" + esc(ME)
        : "連接伺服器後，呢度會列出在線玩家。") + "</div>";
    }
    html += "</div>";
    root.innerHTML = html;
    bindList();
  }
  function bindList() {
    var retry = document.getElementById("pcRetry");
    if (retry) retry.addEventListener("click", connect);
    var input = document.getElementById("pcSearch");
    if (input) input.addEventListener("input", function () {
      searchText = input.value;
      var pos = input.selectionStart;
      renderList();
      var again = document.getElementById("pcSearch");
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) {} }
    });
    var go = document.getElementById("pcGo");
    if (go) go.addEventListener("click", function () {
      var v = searchText.trim();
      var hit = players.concat(conversations.map(function (c) { return c && c.peer; }))
        .filter(function (p) { return p && (p.playerId === v || p.name === v); })[0];
      if (hit) { openPeer(hit); return; }
      if (/^[A-Za-z0-9_-]{6,64}$/.test(v) && v !== ME) {
        openPeer({ playerId: v, name: "玩家", avatar: null, online: false, status: "offline" });
        return;
      }
      toast("搵唔到呢位玩家，貼上佢嘅玩家 ID 或者等佢上線。");
    });
    root.querySelectorAll("[data-pc-peer]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-pc-peer");
        var p = players.concat(conversations.map(function (c) { return c && c.peer; }))
          .filter(function (x) { return x && x.playerId === id; })[0];
        if (p) openPeer(p);
      });
    });
  }
  function renderThread() {
    var on = peer.online || peer.status === "online" || peer.status === "in_room" || peer.status === "gaming";
    var html = '<div class="pc-head"><button type="button" class="pc-back" id="pcBack">‹ 返回</button>' +
      '<img src="' + avatarSrc(peer.avatar) + '" alt="">' +
      '<span class="pc-nm">' + esc(peer.name) + "</span>" +
      (isMuted(peer.playerId, peer.name) ? '<span class="pc-muted-tag">已靜音</span>' : "") +
      '<span class="' + (on ? "pc-on" : "pc-off") + '">' + (on ? "在線" : "離線 · 會暫存") + "</span></div>";
    html += '<div class="pc-msgs" id="pcMsgs">';
    if (!messages.length)
      html += '<div class="pc-empty">未有對話，講句「你好」開頭啦。</div>';
    html += messages.filter(function (m) { return m && typeof m === "object"; })
      .slice(-300).map(function (m) { /* ninefix57-C: null 行過濾＋只渲染最近 300 條 */
      var mine = m.from === ME;
      if (!mine && isMuted(m.from, peer.name) && !expandedMuted[m.id]) {
        return '<div class="pc-msg them"><div class="pc-wrap">' +
          '<button type="button" class="pc-muted" data-pc-expand="' + esc(m.id) + '">' +
          "已靜音玩家訊息（撳展開）</button>" +
          '<div class="pc-time">' + timeText(m.ts) + "</div></div></div>";
      }
      return '<div class="pc-msg ' + (mine ? "me" : "them") + '"><div class="pc-wrap">' +
        '<div class="pc-bubble">' + esc(m.text) + "</div>" +
        '<div class="pc-time">' + timeText(m.ts) + "</div></div></div>";
    }).join("") + "</div>";
    html += '<div class="pc-compose"><input id="pcText" type="text" maxlength="300" ' +
      'placeholder="輸入訊息…" autocomplete="off">' +
      '<button type="button" id="pcSend"' + (connected ? "" : " disabled") + ">傳送</button></div>";
    root.innerHTML = html;
    var box = document.getElementById("pcMsgs");
    if (box) box.scrollTop = box.scrollHeight;
    root.querySelectorAll("[data-pc-expand]").forEach(function (b) {
      b.addEventListener("click", function () {
        expandedMuted[b.getAttribute("data-pc-expand")] = true; renderThread();
      });
    });
    document.getElementById("pcBack").addEventListener("click", function () {
      peer = null; messages = []; refresh(); render();
    });
    var input = document.getElementById("pcText");
    function send() {
      var text = input.value.trim();
      if (!text) return;
      if (!connected) { toast("未連接到伺服器，等一陣再傳。"); connect(); return; }
      if (HKServer.playerChat(peer.playerId, text, peer.name, peer.avatar)) input.value = "";
      else toast("傳送唔到，重新連接緊…");
    }
    document.getElementById("pcSend").addEventListener("click", send);
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") send(); });
  }
  function render() {
    paintBadge();
    /* ninefix50-B: 重畫唔好清走打緊嘅訊息草稿同 focus */
    var old = document.getElementById("pcText");
    var draft = old ? old.value : null;
    var hadFocus = !!(old && document.activeElement === old);
    var sel = null;
    try { sel = old ? old.selectionStart : null; } catch (e) {}
    if (peer) renderThread(); else renderList();
    if (draft) {
      var again = document.getElementById("pcText");
      if (again && !again.value) {
        again.value = draft;
        if (hadFocus) { again.focus();
          try { again.setSelectionRange(sel, sel); } catch (e) {} }
      }
    }
  }
  function openPeer(p) {
    peer = p; messages = []; render();
    if (connected) HKServer.chatHistory(p.playerId);
    else connect();
  }

  HKServer.onEvent(function (ev) {
    if (!ev || !ev.type) return;
    if (ev.type === "status") {
      connected = ev.status === "online";
      if (connected) { hello(); setTimeout(refresh, 250); }
      render();
    } else if (ev.type === "chat_directory") {
      /* ninefix57-B: server 行錯型過濾，peer 要係物件先入列表 */
      players = (Array.isArray(ev.players) ? ev.players : []).filter(function (p) {
        return p && typeof p === "object" && !Array.isArray(p) && p.playerId; });
      conversations = (Array.isArray(ev.conversations) ? ev.conversations : []).filter(function (c) {
        return c && typeof c === "object" && !Array.isArray(c) &&
          c.peer && typeof c.peer === "object" && c.peer.playerId; });
      if (peer) {
        var fresh = players.concat(conversations.map(function (c) { return c && c.peer; }))
          .filter(function (p) { return p && p.playerId === peer.playerId; })[0];
        if (fresh) peer = fresh;
      }
      render();
    } else if (ev.type === "chat_history") {
      if (peer && ev.peer && ev.peer.playerId === peer.playerId) {
        peer = ev.peer;
        messages = (Array.isArray(ev.messages) ? ev.messages : [])
          .filter(function (m) { return m && typeof m === "object"; });
        conversations.forEach(function (c) {
          if (c && c.peer && c.peer.playerId === peer.playerId) c.unread = 0;
        });
        render();
      }
    } else if (ev.type === "player_chat" || ev.type === "player_chat_sent") {
      var m = ev.message;
      if (!m) return;
      if (peer && (m.from === peer.playerId || m.to === peer.playerId)) {
        if (!m.id || !messages.some(function (x) { return x.id === m.id; })) messages.push(m);
        if (ev.peer) peer = ev.peer;
        render();
        if (m.from === peer.playerId) HKServer.chatHistory(peer.playerId);
      } else {
        if (ev.type === "player_chat" &&
            !isMuted(m.from, ev.peer && ev.peer.name))
          toast((ev.peer && ev.peer.name ? ev.peer.name : "玩家") + " 傳咗訊息俾你");
        refresh();
      }
      if (ev.type === "player_chat_sent" && !ev.delivered)
        toast("對方離線，訊息已暫存，佢上線就睇到。");
    } else if (ev.type === "error" &&
        ["chat_rate_limited", "empty_message", "bad_player_id"].indexOf(ev.code) !== -1) {
      toast({ chat_rate_limited: "傳得太快，等一陣再傳。",
        empty_message: "訊息唔可以係空嘅。",
        bad_player_id: "玩家 ID 唔正確。" }[ev.code]);
    } else if (ev.type === "error" && ev.code === "no_presence" && connected) {
      hello(); setTimeout(refresh, 300);
    }
  });

  window.addEventListener("hk-muted-changed", render);
  window.addEventListener("storage", function (e) {
    if (e.key === "hk-muted-players") render();
  });
  setInterval(function () { if (root.classList.contains("on")) refresh(); }, 15000);
  window.HKPlayerChat = { open: function () { connect(); refresh(); render(); },
    unread: unreadTotal, isMuted: isMuted,
    _test: { setThread: function (p, msgs) { peer = p; messages = msgs || []; render(); },
      setList: function (ps, cs) { peer = null; players = ps || []; conversations = cs || []; render(); } } };
  render();
})();
