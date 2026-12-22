/* HK狼人殺 — 撳其他玩家頭像：個人檔案／加好友／公會／戰績／排行榜／座位筆記
   選目標階段（投票、夜晚技能等 window.__onSeat 啟用時）第一次撳照樣選人，
   已選中再撳先開檔案，唔阻對局操作。身份永遠唔顯示。 */
(function () {
  "use strict";
  if (window.HKPlayerProfile) return;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function loadJSON(store, key, fallback) {
    try {
      var v = JSON.parse(store.getItem(key) || "null");
      return v == null ? fallback : v;
    } catch (e) { return fallback; }
  }
  function H() { return window.HKState || null; }
  function friendsKey() {
    var h = H();
    return h && h.skey ? h.skey("hk-friends") : "hk-friends";
  }
  function friendStore() {
    var st = loadJSON(localStorage, friendsKey(), null);
    if (!st || typeof st !== "object") st = {};
    ["friends", "incoming", "outgoing", "blacklist"].forEach(function (k) {
      /* ninefix57-B: null 行唔好令開檔案讀 .id 死（實證） */
      st[k] = Array.isArray(st[k]) ? st[k].filter(function (f) {
        return f && typeof f === "object" && !Array.isArray(f); }).slice(0, 200) : []; /* ninefix62-B */
    });
    return st;
  }
  function saveFriends(st) {
    try { localStorage.setItem(friendsKey(), JSON.stringify(st)); } catch (e) {}
  }
  function demoByName(name) {
    var h = H();
    if (!h || !h.DEMO_PLAYERS) return null;
    return h.DEMO_PLAYERS.filter(function (p) { return p.name === name; })[0] || null;
  }
  function guildByName(name) {
    var h = H();
    if (!h || !h.allGuilds || !name) return null;
    return h.allGuilds().filter(function (g) { return g.name === name; })[0] || null;
  }
  function rankOf(demo) {
    var h = H();
    if (!h || !h.DEMO_PLAYERS || !demo) return 0;
    var sorted = h.DEMO_PLAYERS.slice().sort(function (a, b) { return b.score - a.score; });
    for (var i = 0; i < sorted.length; i++) if (sorted[i].id === demo.id) return i + 1;
    return 0;
  }
  function seatNo(el) {
    var n = parseInt(el.dataset && el.dataset.seat, 10);
    if (n) return n;
    var no = el.querySelector(".no");
    return no ? (parseInt(no.textContent, 10) || 0) : 0;
  }
  function playerFromSeat(el) {
    var seat = seatNo(el);
    if (!seat || el.classList.contains("empty") || el.classList.contains("me")) return null;
    var name = "", avatar = "";
    var g = loadJSON(sessionStorage, "hk-game-v1", null);
    if (g && Array.isArray(g.players)) {
      var p = g.players.filter(function (x) {
        return x && typeof x === "object" && x.seat === seat; })[0]; /* ninefix57-B: null 行 */
      if (p) {
        if (p.isMe) return null;
        name = typeof p.name === "string" ? p.name : "";
        avatar = typeof p.avatar === "string" ? p.avatar : "";
      }
    }
    if (!name) {
      var nm = el.querySelector(".rr-nm, .nm");
      name = nm ? nm.textContent.replace(/^\s*\d+號\s*·\s*/, "").replace(/（我）\s*$/, "").trim() : "";
    }
    if (!avatar) {
      var img = el.querySelector(".av img");
      avatar = img ? (img.getAttribute("src") || "") : "";
    }
    if (!name) name = seat + "號玩家";
    var demo = demoByName(name);
    return {
      seat: seat,
      name: name,
      avatar: avatar || (demo && demo.av) || "assets/crops/avatar10-01.webp",
      demo: demo,
      id: demo ? demo.id : "",
      lv: demo ? demo.lv : null,
      guildName: demo ? (demo.guild || "") : "",
      score: demo ? demo.score : null,
      games: demo ? demo.games : null,
      winRate: demo ? demo.winRate : null,
      statusText: demo ? (demo.statusText || "") : "對局中"
    };
  }

  function ensureCss() {
    if (document.getElementById("hkPlayerProfileCss")) return;
    var st = document.createElement("style");
    st.id = "hkPlayerProfileCss";
    st.textContent = [
      "#phone>#hkPlayerProfileBack{position:absolute;inset:0;z-index:150;display:none;align-items:flex-end;justify-content:center;background:rgba(5,2,14,.72)}",
      "#phone>#hkPlayerProfileBack.on{display:flex}",
      "#hkPlayerProfileSheet{width:100%;max-height:86%;overflow-y:auto;box-sizing:border-box;padding:14px 14px calc(14px + env(safe-area-inset-bottom));background:linear-gradient(180deg,#2b1b4d,#150b2b);border-top:2px solid #c9a227;color:#f3e9c8;font-family:'Noto Serif TC','Noto Sans TC',serif}",
      "#hkPlayerProfileSheet .pp-head{display:flex;gap:12px;align-items:center}",
      "#hkPlayerProfileSheet .pp-av{width:72px;height:72px;flex:none;border-radius:50%;object-fit:cover;object-position:center top;border:2px solid #d4af37;background:#1a1033}",
      "#hkPlayerProfileSheet h2{margin:0;font-size:21px;line-height:1.25;color:#ffe9a8}",
      "#hkPlayerProfileSheet .pp-sub{margin-top:4px;font-size:12.5px;line-height:1.6;color:#d8c995}",
      "#hkPlayerProfileSheet .pp-close{margin-left:auto;flex:none;width:36px;height:36px;border-radius:50%;border:1px solid #c9a227;background:rgba(20,12,40,.95);color:#ffe9a8;font-size:18px;font-weight:900;cursor:pointer}",
      "#hkPlayerProfileSheet .pp-actions{display:grid;grid-template-columns:repeat(4,1fr);gap:7px;margin:13px 0 4px}",
      "#hkPlayerProfileSheet .pp-actions button,#hkPlayerProfileSheet .pp-actions a{min-height:40px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;padding:6px 2px;border-radius:9px;border:1px solid #c9a227;background:linear-gradient(180deg,rgba(58,37,96,.96),rgba(24,12,46,.96));color:#ffe9a8;font:inherit;font-size:13px;font-weight:900;text-decoration:none;cursor:pointer;text-align:center}",
      "#hkPlayerProfileSheet .pp-actions .gold{background:linear-gradient(180deg,#ffe9a3,#e8b93e);color:#2a1c04}",
      "#hkPlayerProfileSheet .pp-actions button:disabled{opacity:.62;cursor:default}",
      "#hkPlayerProfileSheet section{margin-top:12px;padding:11px 12px;border:1px solid rgba(212,175,55,.45);border-radius:12px;background:rgba(12,6,26,.55)}",
      "#hkPlayerProfileSheet h3{margin:0 0 8px;font-size:15px;color:#ffe9a8;letter-spacing:1px}",
      "#hkPlayerProfileSheet .pp-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;text-align:center}",
      "#hkPlayerProfileSheet .pp-stat{padding:8px 2px;border-radius:9px;background:rgba(43,27,77,.72)}",
      "#hkPlayerProfileSheet .pp-stat b{display:block;font-size:18px;color:#fff3c4}",
      "#hkPlayerProfileSheet .pp-stat span{font-size:11px;color:#cbbd8f}",
      "#hkPlayerProfileSheet .pp-line{font-size:13.5px;line-height:1.75;color:#efe3ba}",
      "#hkPlayerProfileSheet .pp-line a{color:#ffe9a8;font-weight:900}",
      "#hkPlayerProfileSheet .pp-tags{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}",
      "#hkPlayerProfileSheet .pp-tags button{min-height:32px;padding:4px 10px;border-radius:8px;border:1px solid rgba(212,175,55,.7);background:rgba(14,8,28,.9);color:#e8d9a8;font:inherit;font-size:12.5px;font-weight:900;cursor:pointer}",
      "#hkPlayerProfileSheet .pp-tags button.on{background:linear-gradient(180deg,#ffe9a3,#e8b93e);color:#2a1c04}",
      "#hkPlayerProfileSheet textarea{width:100%;box-sizing:border-box;min-height:54px;padding:8px;border-radius:8px;border:1px solid #c9a227;background:#150b26;color:#fff6d8;font-size:16px;font-family:inherit}",
      "#hkPlayerProfileSheet .pp-msg{min-height:20px;margin-top:7px;font-size:12.5px;line-height:1.5;color:#ffe9a8;text-align:center}"
    ].join("");
    document.head.appendChild(st);
  }

  var back = null, current = null;
  function ensureDom() {
    ensureCss();
    if (back) return back;
    back = document.createElement("div");
    back.id = "hkPlayerProfileBack";
    back.innerHTML = '<div id="hkPlayerProfileSheet" role="dialog" aria-modal="true" aria-label="玩家個人檔案"></div>';
    (document.getElementById("phone") || document.body).appendChild(back);
    back.addEventListener("click", function (e) { if (e.target === back) close(); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && back.classList.contains("on")) close();
    });
    return back;
  }
  function close() { if (back) back.classList.remove("on"); current = null; }

  function friendState(p) {
    var st = friendStore();
    function has(list) {
      return list.some(function (f) { return (p.id && f.id === p.id) || f.name === p.name; });
    }
    if (has(st.friends)) return "friend";
    if (has(st.outgoing)) return "sent";
    if (has(st.incoming)) return "incoming";
    if (has(st.blacklist)) return "blacklist";
    return "none";
  }
  function addFriend(p) {
    var st = friendStore();
    var state = friendState(p);
    if (state !== "none" && state !== "incoming") return state;
    if (p.demo) {
      if (!st.friends.some(function (f) { return f.id === p.demo.id; })) {
        st.friends.push(Object.assign({ demo: true }, p.demo));
      }
      st.incoming = st.incoming.filter(function (f) { return f.id !== p.demo.id; });
      st.outgoing = st.outgoing.filter(function (f) { return f.id !== p.demo.id; });
      saveFriends(st);
      return "friend";
    }
    var id = p.id || p.name;
    if (!st.outgoing.some(function (f) { return f.id === id; })) {
      st.outgoing.push({ id: id, name: p.name, av: p.avatar, ts: Date.now() });
    }
    saveFriends(st);
    return "sent";
  }

  /* 合規 2026-12-15＋2026-12-17 第二批：局內舉報／封鎖／靜音／踢人
     （撳座位開檔案可達）。
     舉報揀原因後存本機 hk-reports 再經 HKCompliance POST server
     /api/reports，成功顯示編號、失敗標未送出稍後重試，唔扮有審核；
     封鎖寫入好友黑名單，同好友頁共用 hk-friends；
     靜音存 hk-muted-players 並派 hk-muted-changed，聊天／語音即時過濾；
     踢人只限真人房房主（二次確認後送 kick_player），其餘誠實說明。 */
  var REPORT_REASONS = ["辱罵騷擾", "作弊／外掛", "場外作弊", "冒充他人", "不當內容", "其他"];
  function saveReport(p, reason) {
    var rec = { source: "in-game", seat: p.seat,
      targetId: p.id || "", name: p.name || "",
      reason: REPORT_REASONS.indexOf(reason) >= 0 ? reason : "其他", note: "" };
    var room = window.HKRealRoom && HKRealRoom.state && HKRealRoom.state();
    if (room && room.code) rec.roomCode = room.code;
    if (window.HKCompliance && HKCompliance.saveReport)
      return HKCompliance.saveReport(rec); // 存本機＋POST server，rec.promise 跟結果
    /* commercial.js 未載入：先存本機，之後入有 commercial 嘅頁會自動補送 */
    var list = loadJSON(localStorage, "hk-reports", []);
    if (!Array.isArray(list)) list = [];
    rec.ts = Date.now(); rec.local = true; rec.sent = false;
    rec.status = "未送出，稍後重試";
    list.unshift(rec);
    try { localStorage.setItem("hk-reports", JSON.stringify(list.slice(0, 50))); } catch (e) {}
    return rec;
  }
  function mutedList() { /* ninefix57-B: null 行守衛 */
    var list = loadJSON(localStorage, "hk-muted-players", []);
    return Array.isArray(list) ? list.filter(function (m) {
      return m && typeof m === "object" && !Array.isArray(m); }).slice(0, 100) : []; /* ninefix62-B */
  }
  function isMuted(p) {
    return mutedList().some(function (m) {
      return (p.id && m.id === p.id) || m.name === p.name;
    });
  }
  function toggleMute(p) {
    var id = p.id || p.name;
    var has = isMuted(p);
    var list = mutedList().filter(function (m) { return m.id !== id && m.name !== p.name; });
    if (!has) list.unshift({ id: id, name: p.name, ts: Date.now() });
    try { localStorage.setItem("hk-muted-players", JSON.stringify(list.slice(0, 100))); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent("hk-muted-changed")); } catch (e) {}
    return !has;
  }
  function toggleBlock(p) {
    var st = friendStore();
    var id = p.id || p.name;
    var blocked = st.blacklist.some(function (f) { return f.id === id || f.name === p.name; });
    if (blocked) {
      st.blacklist = st.blacklist.filter(function (f) { return f.id !== id && f.name !== p.name; });
      saveFriends(st);
      return false;
    }
    st.friends = st.friends.filter(function (f) { return f.id !== id && f.name !== p.name; });
    st.incoming = st.incoming.filter(function (f) { return f.id !== id && f.name !== p.name; });
    st.outgoing = st.outgoing.filter(function (f) { return f.id !== id && f.name !== p.name; });
    st.blacklist.push(p.demo ? Object.assign({ demo: true }, p.demo)
      : { id: id, name: p.name, av: p.avatar });
    saveFriends(st);
    return true;
  }

  var NOTE_TAGS = ["好人", "狼", "神職", "平民", "金水", "查殺", "警長", "悍跳", "倒鉤", "表水差"];
  function notes() { /* ninefix57-B: 筆記錯型（字串等）唔好撳 tag/打字 throw */
    var n = loadJSON(sessionStorage, "hk-seat-notes", {});
    if (!n || typeof n !== "object" || Array.isArray(n)) return {};
    var out = {}; /* ninefix62-B: 只留1-12座位、tag白名單、text120，巨量筆記唔好每次打字成MB重寫 */
    for (var seat = 1; seat <= 12; seat++) {
      var v = n[seat]; if (!v || typeof v !== "object" || Array.isArray(v)) continue;
      out[seat] = { tags: (Array.isArray(v.tags) ? v.tags : []).filter(function (t) {
          return NOTE_TAGS.indexOf(t) >= 0; }).slice(0, 10),
        text: typeof v.text === "string" ? v.text.slice(0, 120) : "" };
    }
    return out;
  }
  function noteOf(all, seat) {
    var n = all[seat];
    if (!n || typeof n !== "object" || Array.isArray(n)) n = { tags: [], text: "" };
    if (!Array.isArray(n.tags)) n.tags = [];
    n.tags = n.tags.filter(function (t) { return typeof t === "string"; });
    if (typeof n.text !== "string") n.text = "";
    return n;
  }
  function saveNotes(n) {
    try { sessionStorage.setItem("hk-seat-notes", JSON.stringify(n)); } catch (e) {}
    if (window.__paintNotes) window.__paintNotes();
  }

  /* 踢人資格：真人房（HKRealRoom state）＋自己係房主＋對方係真人。
     回傳 {ok, why}；唔合資格俾誠實說明，唔扮踢到。 */
  function kickEligibility(p) {
    var st = window.HKRealRoom && HKRealRoom.state && HKRealRoom.state();
    if (!st || !st.you)
      return { ok: false, why: "而家唔係真人房（Bot 局），踢唔到人。" +
        "你可以靜音、封鎖或舉報「" + p.name + "」。" };
    if (!st.you.host)
      return { ok: false, why: "只有房主可以踢人，你唔係呢間房房主。" +
        "你可以靜音、封鎖或舉報「" + p.name + "」；緊急請電郵 Joybok@wolfkingculture.com。" };
    var target = (Array.isArray(st.players) ? st.players : []).filter(function (x) { return x && typeof x === "object" && x.seat === p.seat; })[0]; /* ninefix57-B */
    if (!target)
      return { ok: false, why: "呢位玩家已經唔喺房入面，唔使踢。" };
    if (target.isBot)
      return { ok: false, why: p.seat + "號係 Bot 座位，唔使踢，開局會自動填補。" };
    return { ok: true };
  }
  function render(p) {
    current = p;
    ensureDom();
    var sheet = document.getElementById("hkPlayerProfileSheet");
    var guild = guildByName(p.guildName);
    var rank = rankOf(p.demo);
    var fs = friendState(p);
    var friendLabel = fs === "friend" ? "已是好友" : fs === "sent" ? "申請已送出" :
      fs === "blacklist" ? "黑名單中" : "加好友";
    /* ninefix62-B: 顯示欄截長/頭像白名單，巨長名/data圖唔撐爆sheet */
    p = Object.assign({}, p, { name: String(p.name == null ? "" : p.name).slice(0, 60) || "玩家",
      id: String(p.id == null ? "" : p.id).slice(0, 128),
      avatar: (typeof p.avatar === "string" && p.avatar.length <= 2048 && /^(assets\/|data:image\/)/.test(p.avatar))
        ? p.avatar : "assets/crops/avatar10-01.webp",
      guildName: typeof p.guildName === "string" ? p.guildName.slice(0, 60) : "",
      statusText: typeof p.statusText === "string" ? p.statusText.slice(0, 80) : "對局中" });
    var note = noteOf(notes(), p.seat);
    var statsHtml = p.demo
      ? '<div class="pp-grid">' +
        '<div class="pp-stat"><b>' + esc(p.games) + '</b><span>總場數</span></div>' +
        '<div class="pp-stat"><b>' + esc(p.winRate) + '%</b><span>勝率</span></div>' +
        '<div class="pp-stat"><b>' + esc(Number(p.score).toLocaleString("en-US")) + '</b><span>天梯積分</span></div></div>'
      : '<div class="pp-line">呢位玩家未有公開戰績記錄。</div>';
    var guildHtml = guild
      ? '<div class="pp-line"><b>' + esc(guild.name) + '</b> · LV.' + esc(guild.lv) +
        ' · 成員 ' + esc(guild.members) + '/' + esc(guild.cap) + '<br>' + esc(guild.desc || "") +
        '<br><a href="guild-search.html">查看公會 ›</a></div>'
      : '<div class="pp-line">' + (p.guildName ? esc(p.guildName) : "未加入公會") +
        '<br><a href="guild-search.html">查看公會 ›</a></div>';
    var rankHtml = rank
      ? '<div class="pp-line">天梯排行榜第 <b>' + rank + '</b> 名 · ' +
        esc(Number(p.score).toLocaleString("en-US")) + ' 分<br><a href="ranking.html">查看排行榜 ›</a></div>'
      : '<div class="pp-line">暫時未上天梯排行榜。<br><a href="ranking.html">查看排行榜 ›</a></div>';

    sheet.innerHTML =
      '<div class="pp-head"><img class="pp-av" src="' + esc(p.avatar) + '" alt="' + esc(p.name) + '">' +
      '<div><h2>' + esc(p.seat) + '號 · ' + esc(p.name) + '</h2><div class="pp-sub">' +
      (p.lv ? "LV." + esc(p.lv) + " · " : "") + (p.id ? "ID " + esc(p.id) + " · " : "") +
      esc(p.statusText || "對局中") + '</div></div>' +
      '<button type="button" class="pp-close" data-pp="close" aria-label="關閉">×</button></div>' +
      '<div class="pp-actions">' +
      '<button type="button" class="gold" data-pp="friend"' +
        (fs === "friend" || fs === "sent" || fs === "blacklist" ? " disabled" : "") + '>' + friendLabel + '</button>' +
      '<button type="button" data-pp="goto" data-target="ppGuild">公會</button>' +
      '<button type="button" data-pp="goto" data-target="ppRecord">戰績</button>' +
      '<button type="button" data-pp="goto" data-target="ppRank">排行榜</button>' +
      '<button type="button" data-pp="report">舉報</button>' +
      '<button type="button" data-pp="block">' + (fs === "blacklist" ? "解除封鎖" : "封鎖") + '</button>' +
      '<button type="button" data-pp="mute">' + (isMuted(p) ? "解除靜音" : "靜音") + '</button>' +
      '<button type="button" data-pp="kick">踢人（房主）</button></div>' +
      '<div class="pp-tags" id="ppReportReasons" style="display:none" aria-label="揀舉報原因">' +
      REPORT_REASONS.map(function (r) {
        return '<button type="button" data-pp-reason="' + esc(r) + '">' + esc(r) + '</button>';
      }).join("") + '</div>' +
      '<div class="pp-msg" id="ppMsg" role="status"></div>' +
      '<section id="ppRecord"><h3>戰績記錄</h3>' + statsHtml + '</section>' +
      '<section id="ppGuild"><h3>所屬公會</h3>' + guildHtml + '</section>' +
      '<section id="ppRank"><h3>排行榜</h3>' + rankHtml + '</section>' +
      '<section id="ppNote"><h3>座位筆記</h3><div class="pp-tags">' +
      NOTE_TAGS.map(function (t) {
        return '<button type="button" data-pp-tag="' + esc(t) + '" class="' +
          ((note.tags || []).indexOf(t) >= 0 ? "on" : "") + '">' + esc(t) + '</button>';
      }).join("") + '</div>' +
      '<textarea id="ppNoteText" maxlength="120" placeholder="自由輸入筆記…例如：發言前後矛盾">' +
      esc(note.text || "") + '</textarea></section>';

    sheet.querySelector('[data-pp="close"]').onclick = close;
    sheet.querySelector('[data-pp="friend"]').onclick = function () {
      var result = addFriend(p);
      var msg = document.getElementById("ppMsg");
      if (msg) msg.textContent = result === "friend"
        ? "已加「" + p.name + "」做好友。"
        : "已送出好友申請畀「" + p.name + "」，等對方接受。";
      render(p);
      var msg2 = document.getElementById("ppMsg");
      if (msg2) msg2.textContent = msg ? msg.textContent : "";
    };
    var reportBtn = sheet.querySelector('[data-pp="report"]');
    var reasonBox = sheet.querySelector("#ppReportReasons");
    reportBtn.onclick = function () {
      var msg = document.getElementById("ppMsg");
      var open = reasonBox.style.display !== "none";
      reasonBox.style.display = open ? "none" : "flex";
      reportBtn.textContent = open ? "舉報" : "取消舉報";
      if (msg) msg.textContent = open ? "" :
        "舉報「" + p.name + "」：揀一個原因即送出伺服器。";
    };
    reasonBox.querySelectorAll("[data-pp-reason]").forEach(function (b) {
      b.onclick = function () {
        var reason = b.getAttribute("data-pp-reason");
        var rec = saveReport(p, reason);
        reasonBox.style.display = "none";
        reportBtn.textContent = "舉報";
        var msg = document.getElementById("ppMsg");
        if (msg) msg.textContent = "舉報「" + p.name + "」（" + reason + "）送出緊…";
        function showResult(r) {
          var m2 = document.getElementById("ppMsg");
          if (!m2) return;
          m2.textContent = r && r.sent
            ? "已送出伺服器（編號 " + (r.serverId || "—") + "）：舉報「" + p.name +
              "」（" + reason + "）。未有即時審核結果，緊急請電郵 Joybok@wolfkingculture.com。"
            : "舉報「" + p.name + "」（" + reason +
              "）未送出，稍後重試（已存本機，入頁會自動補送）。" +
              "緊急請電郵 Joybok@wolfkingculture.com。";
        }
        if (rec && rec.promise) rec.promise.then(showResult);
        else showResult(rec);
      };
    });
    sheet.querySelector('[data-pp="mute"]').onclick = function () {
      var nowMuted = toggleMute(p);
      render(p);
      var msg2 = document.getElementById("ppMsg");
      if (msg2) msg2.textContent = nowMuted
        ? "已靜音「" + p.name + "」：佢嘅聊天訊息會摺疊、語音即時靜音（只影響你部機）。"
        : "已解除「" + p.name + "」靜音，聊天同語音即時恢復。";
    };
    sheet.querySelector('[data-pp="kick"]').onclick = function () {
      var msg = document.getElementById("ppMsg");
      var elig = kickEligibility(p);
      if (!elig.ok) { if (msg) msg.textContent = elig.why; return; }
      /* 二次確認（內嵌，唔用原生 confirm 阻對局） */
      if (!msg) return;
      msg.innerHTML = "確定踢走 " + esc(p.seat) + "號「" + esc(p.name) +
        "」出房？踢走後佢要重新入房。<br>" +
        '<button type="button" data-pp-kick-confirm="1" style="margin:7px 5px 0;min-height:38px;' +
        'padding:6px 16px;border-radius:999px;border:1px solid #e74c3c;cursor:pointer;' +
        'background:linear-gradient(180deg,#e74c3c,#a93226);color:#fff;font:inherit;font-weight:900">確定踢人</button>' +
        '<button type="button" data-pp-kick-cancel="1" style="margin:7px 5px 0;min-height:38px;' +
        'padding:6px 16px;border-radius:999px;border:1px solid #c9a227;cursor:pointer;' +
        'background:rgba(20,12,40,.95);color:#ffe9a8;font:inherit;font-weight:900">取消</button>';
      msg.querySelector("[data-pp-kick-cancel]").onclick = function () {
        msg.textContent = "已取消，未踢走任何人。";
      };
      msg.querySelector("[data-pp-kick-confirm]").onclick = function () {
        var sent = window.HKRealRoom && HKRealRoom.kickPlayer
          ? HKRealRoom.kickPlayer(p.seat) : false;
        msg.textContent = sent
          ? "已送出踢人要求（" + p.seat + "號「" + p.name + "」），等伺服器處理，座位消失先算踢走。"
          : "踢人要求送唔出（未連接伺服器或你已唔係房主），未踢走任何人，請再試。";
        if (sent) setTimeout(close, 1600);
      };
    };
    sheet.querySelector('[data-pp="block"]').onclick = function () {
      var nowBlocked = toggleBlock(p);
      render(p);
      var msg2 = document.getElementById("ppMsg");
      if (msg2) msg2.textContent = nowBlocked
        ? "已封鎖「" + p.name + "」（加入黑名單，唔再收到佢嘅申請／邀請）。"
        : "已解除封鎖「" + p.name + "」（唔會自動加返好友）。";
    };
    sheet.querySelectorAll('[data-pp="goto"]').forEach(function (b) {
      b.onclick = function () {
        var target = document.getElementById(b.getAttribute("data-target"));
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      };
    });
    sheet.querySelectorAll("[data-pp-tag]").forEach(function (b) {
      b.onclick = function () {
        var all = notes();
        var n = noteOf(all, p.seat); /* ninefix57-B */
        var tag = b.getAttribute("data-pp-tag");
        var ix = n.tags.indexOf(tag);
        if (ix >= 0) n.tags.splice(ix, 1); else n.tags.push(tag);
        all[p.seat] = n;
        saveNotes(all);
        b.classList.toggle("on", ix < 0);
      };
    });
    var text = document.getElementById("ppNoteText");
    text.addEventListener("input", function () {
      var all = notes();
      var n = noteOf(all, p.seat); /* ninefix57-B */
      n.text = text.value.slice(0, 120);
      all[p.seat] = n;
      saveNotes(all);
    });
    back.classList.add("on");
    sheet.scrollTop = 0;
  }

  document.addEventListener("click", function (e) {
    if (back && back.classList.contains("on")) return;
    var seat = e.target.closest ? e.target.closest(".seat") : null;
    if (!seat) return;
    var p = playerFromSeat(seat);
    if (!p) return;
    /* 選目標階段：第一次撳俾原流程選人；已選中（.sel/.selgold）再撳先開檔案。 */
    if (window.__onSeat && !seat.classList.contains("sel") && !seat.classList.contains("selgold")) return;
    e.preventDefault();
    e.stopPropagation();
    render(p);
  }, true);

  window.HKPlayerProfile = { openPlayer: function (p) { if (p) render(p); return !!p; },
    kickEligibility: kickEligibility,
    openSeat: function (seatEl) {
    var p = playerFromSeat(seatEl);
    if (p) render(p);
    return !!p;
  }, close: close,
    /* 對局語音／聊天層讀靜音名單用（名單存 hk-muted-players） */
    isMuted: function (id, name) { return isMuted({ id: id || "", name: name || "" }); },
    mutedPlayers: mutedList };
})();
