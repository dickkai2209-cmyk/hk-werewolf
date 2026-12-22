/* HK狼人殺 — 邀請好友面板 + 在線 presence（2026-12-13）
   房內「邀請好友」三選：1) 遊戲中好友（好友列表，在線真人 server 推送邀請）
   2) WhatsApp 邀請（連結）3) 公會邀請（同公會在線成員 server 推送）。
   誠實規則：本機演示好友/未在線/未入公會一律標明，唔扮推送成功；
   本機 Bot 房無 server 房號，好友/公會推送停用並講明要開真人房。
   收到邀請：任何載入本檔嘅頁面彈窗，撳「入房」即跳真人房。 */
(function () {
  "use strict";
  if (!window.HKServer) return;
  var params = new URLSearchParams(location.search);
  var page = (location.pathname.split("/").pop() || "").toLowerCase();
  var PRESET_GUILD_NAMES = { "g-victoria": "維港狼影會", "g-moon": "月夜獵手團",
    "g-tst": "尖沙咀狼人殺", "g-lion": "獅山守護者" };
  var directory = null, directoryWaiters = [], invited = {}, panelCtx = null;
  var serverFriendsList = null, pendingInviteId = null; /* ninefix49-B */

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function load(k, d) { try { var v = JSON.parse(ls(k)); return v == null ? d : v; } catch (e) { return d; } }
  function tester() { return !!window.HK_TESTER; }
  function skey(b) { return tester() ? b + "-tester" : b; }
  function playerId() {
    var id = ls("hk-player-id");
    if (!id || !/^[A-Za-z0-9_-]{6,64}$/.test(id)) {
      id = "hk" + Date.now().toString(36) +
        Math.random().toString(36).slice(2, 10);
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
    if (av && /^a(0[1-9]|10)$/.test(av))
      return "assets/crops/avatar10-" + av.slice(1) + ".webp";
    return "assets/crops/avatar10-01.webp";
  }
  function myGuild() {
    if (window.HKState && HKState.myGuild) {
      var g = HKState.myGuild();
      if (g && cleanStr(g.id, 128)) return { id: cleanStr(g.id, 128), name: cleanStr(g.name, 64) }; /* ninefix58-C */
    }
    var st = load(skey("hk-guild"), null);
    if (!st || !cleanStr(st.joinedId, 128)) return null; /* ninefix58-C */
    /* ninefix57-B: custom 錯型/null 行 + 原型公會名守衛 */
    var custom = (Array.isArray(st.custom) ? st.custom : []).filter(function (x) {
      return x && typeof x === "object" && x.id === st.joinedId; })[0];
    return { id: cleanStr(st.joinedId, 128), /* ninefix58-C */
      name: cleanStr(custom && custom.name, 64) ||
        (Object.prototype.hasOwnProperty.call(PRESET_GUILD_NAMES, st.joinedId)
          ? PRESET_GUILD_NAMES[st.joinedId] : cleanStr(st.joinedId, 128)) };
  }
  function localFriends() {
    var st = load(skey("hk-friends"), null);
    return st && Array.isArray(st.friends) ? st.friends.slice(0, 500) : []; /* ninefix62-B */
  }
  /* ninefix49-B: 正式模式好友喺 server（hk-friends 本機只剩黑名單），
     之前面板只讀本機名單，正式用戶永遠見「未有遊戲好友」、directory
     亦送空 id list。撈 server 好友合併（同 id 以 server 為準）。 */
  function allFriends() { /* ninefix57-B: id=toString 等好友唔好被原型掉走（實證） */
    var seen = Object.create(null), merged = [];
    (serverFriendsList || []).concat(localFriends()).forEach(function (f) {
      if (!f || typeof f !== "object" || f.id == null || seen[String(f.id)]) return;
      seen[String(f.id)] = 1; merged.push(f);
    });
    return merged;
  }
  function refreshServerFriendsList() {
    if (!window.HKSocial || !HKSocial.hasToken || !HKSocial.hasToken())
      return Promise.resolve(null);
    return Promise.race([
      HKSocial.friends().then(function (d) {
        /* ninefix57-B: friends 錯型/null 行唔好 throw */
        serverFriendsList = (d && Array.isArray(d.friends) ? d.friends : [])
          .filter(function (f) { return f && typeof f === "object" && f.id != null; }).slice(0, 500) /* ninefix62-B */
          .map(function (f) {
            return { id: f.id, name: typeof f.name === "string" ? f.name : "玩家", server: true };
          });
        return serverFriendsList;
      }).catch(function () { return null; }),
      new Promise(function (res) { setTimeout(function () { res(null); }, 3000); })
    ]);
  }
  function toast(msg) {
    var t = $("toast");
    if (t) { t.textContent = msg; t.classList.add("show"); t.style.display = "block";
      clearTimeout(t._h); t._h = setTimeout(function () {
        t.classList.remove("show"); t.style.display = ""; }, 3000); return; }
    var d = document.createElement("div");
    d.textContent = msg;
    d.style.cssText = "position:absolute;left:50%;transform:translateX(-50%);bottom:120px;z-index:99;" +
      "background:rgba(24,10,40,.95);border:1px solid rgba(212,175,55,.85);color:#f3e9c8;" +
      "border-radius:999px;padding:8px 16px;font-size:13px;font-family:'Noto Serif TC',serif;max-width:88%;text-align:center";
    ($("phone") || document.body).appendChild(d);
    setTimeout(function () { d.remove(); }, 3000);
  }

  /* ---------- 樣式（跟紫金設計） ---------- */
  var css = document.createElement("style");
  css.textContent =
    "#phone>#hkInvitePanel,#phone>#hkInvitePop{position:absolute;left:50%;transform:translateX(-50%);bottom:86px;width:min(92%,344px);" +
    "z-index:130;background:linear-gradient(180deg,rgba(46,26,74,.98),rgba(16,8,26,.98));" +
    "border:1px solid rgba(212,175,55,.9);border-radius:12px;padding:12px;color:#f3e9c8;" +
    "font-family:'Noto Serif TC','Noto Sans TC',serif;text-align:center;box-sizing:border-box}" +
    "#phone>#hkInvitePop{bottom:auto;top:110px;z-index:140}" +
    "#hkInvitePanel h3,#hkInvitePop h3{font-size:16px;color:#f5d76e;margin:0 0 4px}" +
    "#hkInvitePanel p,#hkInvitePop p{font-size:13px;line-height:1.6;margin:0 0 8px}" +
    "#hkInvitePanel .hi-tabs{display:flex;gap:6px;justify-content:center;margin:8px 0}" +
    "#hkInvitePanel .hi-tabs button{flex:1;min-height:40px;border-radius:999px;cursor:pointer;" +
    "border:1px solid rgba(212,175,55,.8);background:rgba(24,10,40,.92);color:#e8d9ae;" +
    "font-family:inherit;font-size:13px;font-weight:700;padding:6px 2px}" +
    "#hkInvitePanel .hi-tabs button.on{background:linear-gradient(180deg,#f7dc8f,#c9a227);color:#241a05}" +
    "#hkInvitePanel .hi-list{max-height:264px;overflow-y:auto;text-align:left}" +
    "#hkInvitePanel .hi-row{display:flex;align-items:center;gap:8px;padding:6px 2px;" +
    "border-bottom:1px solid rgba(212,175,55,.25);font-size:13px}" +
    "#hkInvitePanel .hi-row img{width:36px;height:36px;border-radius:50%;object-fit:cover;" +
    "border:2px solid rgba(212,175,55,.8);flex:none}" +
    "#hkInvitePanel .hi-row .hi-nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    "#hkInvitePanel .hi-row .hi-st{display:block;font-size:11px;color:#cbbd92}" +
    "#hkInvitePanel .hi-row button,#hkInvitePanel .hi-btns button,#hkInvitePop button{" +
    "min-height:38px;padding:6px 14px;border-radius:999px;cursor:pointer;flex:none;" +
    "border:1px solid rgba(212,175,55,.8);background:rgba(24,10,40,.92);color:#f5d76e;" +
    "font-family:inherit;font-size:13px;font-weight:700}" +
    "#hkInvitePanel .hi-row button:disabled{opacity:.45;cursor:default}" +
    "#hkInvitePanel .hi-btns,#hkInvitePop .hi-btns{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin-top:8px}" +
    "#hkInvitePanel button.hi-gold,#hkInvitePop button.hi-gold{background:linear-gradient(180deg,#f7dc8f,#c9a227);color:#241a05}" +
    "#hkInvitePanel button.hi-wa{background:linear-gradient(180deg,#2ee06f,#128c4a);color:#fff;border-color:#7be495}" +
    "#hkInvitePanel .hi-note{font-size:12px;color:#cbbd92;line-height:1.6;padding:10px 4px}";
  document.head.appendChild(css);

  /* 面板開住時收起大廳人物+寵物動態層，唔好遮住邀請名單/ID/按鈕（Leung 2026-12-14） */
  function dynVisible(on) {
    var d = $("hkGameDyn");
    if (d) d.style.visibility = on ? "" : "hidden";
  }
  function panelEl() {
    var el = $("hkInvitePanel");
    if (!el) { el = document.createElement("div"); el.id = "hkInvitePanel";
      ($("phone") || document.body).appendChild(el); }
    el.style.display = "block";
    dynVisible(false);
    return el;
  }
  function hidePanel() {
    var el = $("hkInvitePanel"); if (el) el.style.display = "none";
    dynVisible(true);
  }

  /* ---------- presence ---------- */
  function wsUrl() {
    if (window.HKWsUrl) return window.HKWsUrl();
    var v = params.get("server") || ls("hk-server-url");
    return v || null; // null -> HKServer default (Render / localhost)
  }
  function hello() {
    var g = myGuild();
    HKServer.presenceHello({ playerId: playerId(), name: myName(),
      avatar: myAvatarKey(), guildId: g ? g.id : null, guildName: g ? g.name : null });
  }
  function ensurePresence() {
    return HKServer.connect(wsUrl(), 8000).then(function (ok) {
      if (ok) hello();
      return ok;
    });
  }
  function refreshDirectory() {
    return refreshServerFriendsList().then(function () {
      return ensurePresence();
    }).then(function (ok) {
      if (!ok) return null;
      return new Promise(function (resolve) {
        var done = false;
        directoryWaiters.push(function (d) { if (!done) { done = true; resolve(d); } });
        var g = myGuild();
        HKServer.inviteDirectory( /* ninefix58-C: id 清單封頂，唔好一次送幾千個 */
          allFriends().slice(0, 500).map(function (f) { return String(f.id).slice(0, 128); }),
          g ? g.id : null);
        setTimeout(function () { if (!done) { done = true; resolve(directory); } }, 3000);
      });
    });
  }

  /* ---------- 邀請面板 ---------- */
  function inviteLink(code) {
    /* ninefix49-B: file:// origin 係 "null"，唔好砌出 null/join-room 連結 */
    var base = /^https?:$/.test(location.protocol)
      ? location.origin + location.pathname.replace(/[^/]*$/, "")
      : "https://hkwerewolf.com/progress/hotspots/";
    return base + "join-room.html?room=" + encodeURIComponent(code) + "&auto=1";
  }
  function invitedKey(id) { return (panelCtx && panelCtx.code || "") + ":" + id; }
  function copyText(text) {
    function fallback() {
      try {
        var ta = document.createElement("textarea");
        ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand("copy"); ta.remove();
        toast(ok ? "邀請連結已複製。" : "複製唔到，請手動複製邀請連結。");
      } catch (e) { toast("複製唔到，請手動複製邀請連結。"); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText)
      navigator.clipboard.writeText(text)
        .then(function () { toast("邀請連結已複製。"); }, fallback);
    else fallback();
  }
  var STATUS = { online: "在線", in_room: "喺其他房間", gaming: "遊戲中" };
  function inviteBtn(p) {
    if (panelCtx.local) return '<button type="button" disabled>真人房先邀請到</button>';
    if (p.status === "gaming") return '<button type="button" disabled>遊戲中</button>';
    /* ninefix49-B: 已邀請跟房號+5分鐘過期，唔好新房都永遠 disabled */
    var ik = invitedKey(p.playerId);
    if (invited[ik] && Date.now() - invited[ik] < 300000)
      return '<button type="button" disabled>已邀請</button>';
    if (invited[ik]) delete invited[ik];
    return '<button type="button" class="hi-gold" data-hi-invite="' +
      esc(p.playerId) + '">邀請入房</button>';
  }
  function rowHtml(p, note) {
    return '<div class="hi-row"><img src="' + avatarSrc(p.avatar) + '" alt="">' +
      '<span class="hi-nm">' + esc(cleanStr(p.name, 64) || "玩家") + /* ninefix58-C */
      '<span class="hi-st">' + esc(note) + "</span></span>" + inviteBtn(p) + "</div>";
  }
  function friendsHtml() { /* ninefix57-B: directory 錯型唔好死面板（實證 pageerror） */
    var online = Object.create(null);
    (directory && Array.isArray(directory.friends) ? directory.friends.slice(0, 500) : []) /* ninefix62-B */
      .forEach(function (p) {
        if (p && typeof p === "object" && p.playerId) online[p.playerId] = p; });
    var friends = allFriends();
    if (!friends.length)
      return '<div class="hi-note">未有遊戲好友。去「好友」頁用朋友嘅邀請 ID 加好友，' +
        "對方在線就會喺度出現。<br>我嘅邀請 ID：" + esc(playerId()) + "</div>";
    var rows = friends.slice(0, 200).map(function (f) { /* ninefix58-C: 渲染封頂200防凍結 */
      var on = online[String(f.id)];
      if (on) return rowHtml(on, (Object.prototype.hasOwnProperty.call(STATUS, on.status) ? STATUS[on.status] : "在線")); /* ninefix57-B: status 原型名唔好出 function */
      var note = f.demo ? "本機演示玩家，未連伺服器" : "未在線";
      return '<div class="hi-row"><img src="' + esc((typeof f.av === "string" && f.av.length <= 2048 && /^(assets\/|data:image\/)/.test(f.av)) ? f.av : avatarSrc(null)) /* ninefix62-B data圖封2048 */ + '" alt="">' + /* ninefix57-B: av 只准本站/data */
        '<span class="hi-nm">' + esc(cleanStr(f.name, 64) || "玩家") + '<span class="hi-st">' + note + "</span></span>" + /* ninefix58-C */
        '<button type="button" disabled>邀請入房</button></div>';
    }).join("");
    return '<div class="hi-list">' + rows + "</div>" +
      '<div class="hi-note">我嘅邀請 ID：' + esc(playerId()) + "</div>";
  }
  function guildHtml() {
    var g = myGuild();
    if (!g) return '<div class="hi-note">未加入公會。去「公會」頁加入公會，' +
      "同公會在線成員會喺度出現，可以直接邀請入房。</div>";
    var members = (directory && Array.isArray(directory.guild) ? directory.guild.slice(0, 500) : []) /* ninefix62-B */
      .filter(function (p) { return p && typeof p === "object" && p.playerId; }); /* ninefix57-B */
    if (!members.length)
      return '<div class="hi-note">「' + esc(g.name) + "」而家無其他成員在線。" +
        "成員開住遊戲（首頁／大堂／房間）就會出現喺度。</div>";
    return '<div class="hi-list">' + members.slice(0, 200).map(function (p) { /* ninefix58-C */
      return rowHtml(p, "「" + g.name + "」· " + (Object.prototype.hasOwnProperty.call(STATUS, p.status) ? STATUS[p.status] : "在線")); /* ninefix57-B */
    }).join("") + "</div>";
  }
  function waHtml() {
    if (panelCtx.local)
      return '<div class="hi-note">本機 Bot 房房號只作本機標籤，朋友入唔到呢間房。' +
        "開真人房先可以用 WhatsApp 連結邀請朋友直接入房。</div>";
    return "<p>房號 <b>" + esc(panelCtx.code) + "</b><br>朋友撳連結會自動填房號入房。</p>" +
      '<div class="hi-btns"><button type="button" class="hi-wa" data-hi-wa="1">WhatsApp 邀請</button>' +
      '<button type="button" data-hi-copy="1">複製連結</button>' +
      '<button type="button" data-hi-share="1">其他分享</button></div>';
  }
  function renderPanel(tab) {
    var el = panelEl();
    var body = tab === "friends" ? friendsHtml()
      : tab === "guild" ? guildHtml() : waHtml();
    el.innerHTML = "<h3>邀請好友入房</h3>" +
      (panelCtx.local ? "<p>本機 Bot 房 · 好友/公會推送要開真人房先用到</p>"
        : "<p>真人房 " + esc(panelCtx.code) + " · 揀邀請方式</p>") +
      '<div class="hi-tabs">' +
      '<button type="button" data-hi-tab="friends" class="' + (tab === "friends" ? "on" : "") + '">遊戲好友</button>' +
      '<button type="button" data-hi-tab="wa" class="' + (tab === "wa" ? "on" : "") + '">WhatsApp</button>' +
      '<button type="button" data-hi-tab="guild" class="' + (tab === "guild" ? "on" : "") + '">公會邀請</button></div>' +
      body +
      '<div class="hi-btns"><button type="button" data-hi-refresh="1">重新整理在線</button>' +
      '<button type="button" data-hi-close="1">關閉</button></div>';
    el.querySelectorAll("button[data-hi-tab]").forEach(function (b) {
      b.addEventListener("click", function () { renderPanel(b.getAttribute("data-hi-tab")); });
    });
    el.querySelectorAll("button[data-hi-invite]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-hi-invite");
        if (HKServer.roomInvite(id)) {
          pendingInviteId = id;
          b.disabled = true; b.textContent = "邀請中…";
        } else toast("未連接伺服器，邀請未傳出。");
      });
    });
    var wa = el.querySelector("[data-hi-wa]");
    if (wa) wa.addEventListener("click", function () {
      var text = "HK狼人殺真人房 " + panelCtx.code +
        "，撳連結即入房一齊玩（唔夠人 Bot 補位）：" + inviteLink(panelCtx.code);
      var w = window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank");
      if (!w) copyText(text); /* popup 被擋就複製連結，唔好靜靜雞冇反應 */
    });
    var cp = el.querySelector("[data-hi-copy]");
    if (cp) cp.addEventListener("click", function () {
      var text = "HK狼人殺真人房 " + panelCtx.code + "：" + inviteLink(panelCtx.code);
      copyText(text);
    });
    var sh = el.querySelector("[data-hi-share]");
    if (sh) sh.addEventListener("click", function () {
      var text = "HK狼人殺真人房 " + panelCtx.code + "：" + inviteLink(panelCtx.code);
      if (navigator.share) navigator.share({ title: "HK狼人殺", text: text })
        .catch(function (err) {
          if (!err || err.name !== "AbortError") copyText(text);
        });
      else copyText(text);
    });
    el.querySelector("[data-hi-refresh]").addEventListener("click", function () {
      refreshDirectory().then(function () { renderPanel(tab); });
    });
    el.querySelector("[data-hi-close]").addEventListener("click", hidePanel);
  }
  function showPanel(ctx) {
    panelCtx = { local: !!(ctx && ctx.local), code: cleanStr(ctx && ctx.code, 32) }; /* ninefix58-C */
    try { localStorage.setItem("hk-newbie-invite", "1"); } catch (e) {}
    renderPanel("friends");
    refreshDirectory().then(function () {
      if ($("hkInvitePanel") && $("hkInvitePanel").style.display !== "none") {
        var on = $("hkInvitePanel").querySelector(".hi-tabs button.on");
        renderPanel(on ? on.getAttribute("data-hi-tab") : "friends");
      }
    });
  }

  /* ---------- 收到邀請 ---------- */
  function showInvitePop(rawEv) { /* ninefix58-C: 邀請 payload 型別消毒，錯型房號唔彈窗 */
    var code = cleanStr(rawEv && rawEv.code, 32);
    if (!/^[A-Za-z0-9-]{4,32}$/.test(code)) return;
    var ev = { fromName: cleanStr(rawEv.fromName, 64) || "好友", code: code,
      size: Math.min(12, Math.max(1, Math.floor(Number(rawEv.size)) || 12)),
      humans: Math.min(12, Math.max(0, Math.floor(Number(rawEv.humans)) || 0)),
      fromPlayerId: cleanStr(rawEv.fromPlayerId, 128) };
    var el = $("hkInvitePop");
    if (!el) { el = document.createElement("div"); el.id = "hkInvitePop";
      ($("phone") || document.body).appendChild(el); }
    el.style.display = "block";
    el.innerHTML = "<h3>🎉 好友邀請你入房</h3><p>" + esc(ev.fromName) +
      " 邀請你入真人房 <b>" + esc(ev.code) + "</b>（" + esc(ev.size) + "人局，真人 " +
      esc(ev.humans) + " 人，唔夠 Bot 補位）。</p>" +
      '<div class="hi-btns"><button type="button" class="hi-gold" data-hi-accept="1">入房</button>' +
      '<button type="button" data-hi-decline="1">唔去</button></div>';
    el.querySelector("[data-hi-accept]").addEventListener("click", function () {
      location.href = "lobby-12.html?srv=join&room=" + encodeURIComponent(ev.code) + "&view=player";
    });
    el.querySelector("[data-hi-decline]").addEventListener("click", function () {
      el.style.display = "none";
      HKServer.inviteDecline(ev.fromPlayerId);
    });
    clearTimeout(el._h);
    el._h = setTimeout(function () { el.style.display = "none"; }, 60000);
  }

  HKServer.onEvent(function (ev) {
    if (ev.type === "invite_directory") {
      directory = ev;
      var w = directoryWaiters; directoryWaiters = [];
      w.forEach(function (fn) { fn(ev); });
    } else if (ev.type === "room_invite") {
      if (!params.get("srv") || page.indexOf("lobby") !== 0) showInvitePop(ev);
      else toast((cleanStr(ev.fromName, 64) || "好友") + " 邀請你入房 " + cleanStr(ev.code, 32) + "（你已喺房入面）。"); /* ninefix58-C */
    } else if (ev.type === "invite_sent") {
      invited[invitedKey(ev.toPlayerId)] = Date.now();
      if (pendingInviteId === ev.toPlayerId) pendingInviteId = null;
      toast("邀請已傳送，等對方入房。");
      if (panelCtx && $("hkInvitePanel") && $("hkInvitePanel").style.display !== "none") {
        var on = $("hkInvitePanel").querySelector(".hi-tabs button.on");
        renderPanel(on ? on.getAttribute("data-hi-tab") : "friends");
      }
    } else if (ev.type === "invite_declined") {
      toast((cleanStr(ev.fromName, 64) || "好友") + " 婉拒咗邀請。"); /* ninefix58-C */
    } else if (ev.type === "error" &&
        ["invite_offline", "invite_rate_limited", "no_presence"].indexOf(ev.code) !== -1) {
      toast({ invite_offline: "對方已離線，邀請傳唔到。",
        invite_rate_limited: "邀請太頻密，等一陣再試。",
        no_presence: "未登記在線，重新整理再試。" }[ev.code]);
      /* ninefix49-B: 邀請失敗要還原掣，之前永遠停喺「邀請中…」disabled */
      pendingInviteId = null;
      if (panelCtx && $("hkInvitePanel") && $("hkInvitePanel").style.display !== "none") {
        var on2 = $("hkInvitePanel").querySelector(".hi-tabs button.on");
        renderPanel(on2 ? on2.getAttribute("data-hi-tab") : "friends");
      }
    } else if (ev.type === "status" && ev.status === "online") {
      hello();
    }
  });

  /* 本機 Bot 房：邀請掣開同一面板（真人房由 real-room 接管） */
  if (page.indexOf("lobby") === 0 && !params.get("srv")) {
    var inv = $("inviteBtn");
    if (inv && !inv._hiInv) { inv._hiInv = true;
      inv.addEventListener("click", function (e) {
        e.preventDefault(); e.stopImmediatePropagation();
        showPanel({ local: true, code: params.get("room") || "" });
      }, true);
    }
  }
  /* 首頁/大堂/好友/公會等頁：登記在線，先收到邀請推送 */
  if (["index.html", "friends.html", "guild.html", "guild-search.html"].indexOf(page) !== -1 ||
      page.indexOf("hall") === 0 || page === "create-room.html" || page === "join-room.html") {
    ensurePresence();
  }

  window.HKInvite = { showPanel: showPanel, hidePanel: hidePanel,
    playerId: playerId, refreshDirectory: refreshDirectory,
    directory: function () { return directory; } };
})();
