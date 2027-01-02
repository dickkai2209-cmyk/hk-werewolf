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
      if (!Array.isArray(st[k])) st[k] = [];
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
      var p = g.players.filter(function (x) { return x.seat === seat; })[0];
      if (p) {
        if (p.isMe) return null;
        name = p.name || "";
        avatar = p.avatar || "";
        var real = { id: p.id || p.playerId || "", lv: p.lv || p.level || null,
          guildName: p.guildName || p.guild || "", score: (p.score != null ? p.score : null),
          games: (p.games != null ? p.games : null),
          winRate: (p.winRate != null ? p.winRate : null),
          rank: p.rank || 0, statusText: p.statusText || "" };
        var demo0 = demoByName(name);
        return { seat: seat, name: name,
          avatar: avatar || (demo0 && demo0.av) || "assets/crops/avatar10-01.webp",
          demo: null, id: real.id, lv: real.lv, guildName: real.guildName,
          score: real.score, games: real.games, winRate: real.winRate,
          rank: real.rank, statusText: real.statusText || "對局中" };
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

  /* R4 2027-01-01 全面重構：單一 CSS（清走舊紫底／bottom-sheet／effect-C 三層 override 疊加）。
     單層玻璃：sheet modal rgba(18,22,42,.85) blur12 border1px rgba(200,169,110,.75) radius16；
     內層掣／統計／輸入 rgba(18,22,42,.58) 無框，section 只用分隔線，唔再雙層框。
     文字 #F5E6C8／#B8C0D4；唯一發光主掣＝加好友琥珀 999 glow，active scale(.96)；
     無黃 scrollbar（隱藏），safe-area padding，高度跟 #phone 100dvh。 */
  function ensureCss() {
    if (document.getElementById("hkPlayerProfileCss")) return;
    var st = document.createElement("style");
    st.id = "hkPlayerProfileCss";
    st.textContent = [
      "#phone>#hkPlayerProfileBack{position:absolute;inset:0;z-index:150!important;display:none;align-items:flex-end;justify-content:center;box-sizing:border-box;padding:calc(12px + env(safe-area-inset-top)) 0 0;background:rgba(5,8,20,.55)}",
      "#phone>#hkPlayerProfileBack.on{display:flex}",
      "#hkPlayerProfileSheet{position:relative;width:100%;max-height:71dvh;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;box-sizing:border-box;padding:20px 16px calc(16px + env(safe-area-inset-bottom));background:rgba(18,22,42,.62);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border:1px solid rgba(200,169,110,.75);border-bottom:0;border-radius:20px 20px 0 0;color:#F5E6C8;font-family:'Noto Serif TC','Noto Sans TC','PingFang HK',sans-serif}",
      "#hkPlayerProfileSheet::-webkit-scrollbar{display:none;width:0;height:0}",
      "#hkPlayerProfileSheet::before{content:'';position:absolute;top:8px;left:50%;transform:translateX(-50%);width:44px;height:5px;border-radius:999px;background:rgba(200,169,110,.55)}",
      "#hkPlayerProfileSheet button{transition:transform .12s ease;cursor:pointer}",
      "#hkPlayerProfileSheet button:active{transform:scale(.96)}",
      "#hkPlayerProfileSheet .pp-head{display:flex;gap:12px;align-items:center}",
      "#hkPlayerProfileSheet .pp-avwrap{position:relative;flex:none}",
      "#hkPlayerProfileSheet .pp-av{width:66px;height:66px;display:block;border-radius:50%;object-fit:cover;object-position:center top;border:1px solid rgba(200,169,110,.75);background:rgba(18,22,42,.58)}",
      "#hkPlayerProfileSheet .pp-seatbadge{position:absolute;right:-4px;bottom:-4px;width:24px;height:24px;border-radius:50%;background:rgba(18,22,42,.85);border:1px solid rgba(200,169,110,.75);color:#F5E6C8;font-size:13px;font-weight:900;display:flex;align-items:center;justify-content:center}",
      "#hkPlayerProfileSheet h2{margin:0;font-size:19px;line-height:1.25;color:#F5E6C8}",
      "#hkPlayerProfileSheet .pp-sub{margin-top:4px;font-size:12.5px;line-height:1.6;color:#B8C0D4}",
      "#hkPlayerProfileSheet .pp-online{display:inline-block;width:8px;height:8px;border-radius:50%;background:#3ddc74;vertical-align:1px}",
      "#hkPlayerProfileSheet .pp-close{margin-left:auto;flex:none;width:34px;height:34px;border-radius:50%;border:1px solid rgba(200,169,110,.45);background:rgba(18,22,42,.58);color:#F5E6C8;font-size:18px;font-weight:900}",
      "#hkPlayerProfileSheet .pp-actions{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:16px 0 2px}",
      "#hkPlayerProfileSheet .pp-actions button{min-height:40px;height:40px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;gap:3px;padding:4px 1px;border-radius:12px;min-width:0;border:1px solid rgba(200,169,110,.45);background:rgba(18,22,42,.58);color:#F5E6C8;font:inherit;font-size:13.5px;font-weight:900;white-space:nowrap}",
      "#hkPlayerProfileSheet .pp-actions button svg{width:14px;height:14px;flex:none}",
      "#hkPlayerProfileSheet .pp-actions .pp-danger svg{width:11px;height:11px}",
      "html body #phone #hkPlayerProfileSheet .pp-actions button.gold{border-radius:12px;border-color:rgba(200,169,110,.75);background:rgba(200,147,58,.28);color:#F6D88C}",
      "#hkPlayerProfileSheet .pp-actions button:disabled{opacity:.55;box-shadow:none;cursor:default}",
      "#hkPlayerProfileSheet .pp-actions .pp-danger{border-color:rgba(229,72,77,.6);background:rgba(229,72,77,.16);color:#ff9d9d;font-size:11.5px}",
      "#hkPlayerProfileSheet section{margin-top:14px;padding:16px 14px;font-weight:400;border:1px solid rgba(200,169,110,.45);border-radius:16px;background:rgba(18,22,42,.58);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}",
      "#hkPlayerProfileSheet h3{margin:0 0 12px;font-size:16px;color:#F5E6C8;letter-spacing:1px}",
      "#hkPlayerProfileSheet .pp-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;text-align:center}",
      "#hkPlayerProfileSheet .pp-stat{padding:16px 2px;border-radius:12px;background:rgba(18,22,42,.58);border:1px solid rgba(200,169,110,.18)}",
      "#hkPlayerProfileSheet .pp-stat b{display:block;font-size:26px;line-height:1.25;color:#F5E6C8}",
      "#hkPlayerProfileSheet .pp-stat span{font-size:12px;color:#B8C0D4}",
      "#hkPlayerProfileSheet .pp-line{font-size:14px;line-height:1.65;color:#F5E6C8;min-width:0;font-weight:400}",
      "#hkPlayerProfileSheet .pp-row{display:flex;align-items:center;gap:10px}",
      "#hkPlayerProfileSheet .pp-row .pp-line{flex:1 1 auto}",
      "#hkPlayerProfileSheet .pp-more{display:inline-block;flex:none;min-width:max-content;white-space:nowrap;color:#F6D88C;font-size:13px;font-weight:900;text-decoration:none;padding-bottom:2px}",
      "#hkPlayerProfileSheet .pp-tags{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}",
      "#hkPlayerProfileSheet .pp-tags[hidden]{display:none}",
      "#hkPlayerProfileSheet .pp-tags button{min-height:34px;padding:4px 11px;border-radius:999px;border:1px solid rgba(200,169,110,.35);background:rgba(18,22,42,.58);color:#B8C0D4;font:inherit;font-size:12.5px;font-weight:900}",
      "#hkPlayerProfileSheet .pp-tags button.on{border-color:rgba(200,169,110,.75);background:rgba(200,147,58,.28);color:#F5E6C8}",
      "#hkPlayerProfileSheet textarea{width:100%;box-sizing:border-box;min-height:56px;padding:10px 12px;border-radius:16px;border:1px solid rgba(200,169,110,.45);background:rgba(18,22,42,.58);color:#F5E6C8;font-size:16px;font-family:inherit;resize:none}",
      "#hkPlayerProfileSheet textarea::placeholder{color:#B8C0D4}",
      "#hkPlayerProfileSheet .pp-msg{min-height:0;margin-top:6px;font-size:12.5px;line-height:1.5;color:#B8C0D4;text-align:center}",
      "#hkPlayerProfileSheet .pp-msg:empty{display:none}",
      "#hkPlayerProfileSheet .pp-confirm{display:flex;gap:8px;justify-content:center;margin-top:8px}",
      "#hkPlayerProfileSheet .pp-confirm button{min-height:40px;padding:6px 18px;border-radius:999px;border:1px solid rgba(200,169,110,.45);background:rgba(18,22,42,.58);color:#F5E6C8;font:inherit;font-weight:900}",
      "#hkPlayerProfileSheet .pp-confirm .pp-confirm-danger{border-color:rgba(229,72,77,.6);background:rgba(229,72,77,.18);color:#ff9d9d}",
      /* kit-profile 2027-01-02 Leung玩家資料彈窗素材圖鑑直接裁切接入（pp-*.png，真DOM真數據唔焗阿軒） */
      "#hkPlayerProfileSheet .pp-avwrap::after{content:'';position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:86px;height:86px;background:url(assets/crops/pp-avframe.png) center/contain no-repeat;pointer-events:none}",
      "#hkPlayerProfileSheet .pp-av{border-color:#E8C87E;box-shadow:0 0 14px rgba(246,216,140,.5)}",
      "#hkPlayerProfileSheet .pp-close{background:url(assets/crops/pp-close.png) center/100% 100% no-repeat!important;border:0!important;color:transparent!important}",
      "#hkPlayerProfileSheet .pp-actions button{background:url(assets/crops/pp-btn-dark.png) center/100% 100% no-repeat!important;border:0!important;color:#F6D88C!important}",
      "#hkPlayerProfileSheet .pp-actions button:nth-child(n+5){background-image:url(assets/crops/pp-btn-grey.png)!important;color:#D8DEEA!important}",
      "html body #phone #hkPlayerProfileSheet .pp-actions button.gold{background-image:url(assets/crops/pp-btn-gold.png)!important;color:#3A2204!important}",
      "html body #phone #hkPlayerProfileSheet .pp-actions button.pp-danger{background-image:url(assets/crops/pp-btn-danger.png)!important;color:#ff9d9d!important}",
      "html body #phone #hkPlayerProfileSheet section#ppGuild,html body #phone #hkPlayerProfileSheet section#ppRank,html body #phone #hkPlayerProfileSheet section#ppNote{background:url(assets/crops/pp-row.png) center/100% 100% no-repeat!important;border:0!important}",
      "html body #phone #hkPlayerProfileSheet #ppRecord{background-image:url(assets/crops/pp-section.png)!important}",
      "html body #phone #hkPlayerProfileSheet .pp-stat{background:url(assets/crops/pp-stat.png) center/100% 100% no-repeat!important;border:0!important}",
      "#hkPlayerProfileSheet .pp-stat b{color:#F6D88C}"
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
  function mutedList() {
    var list = loadJSON(localStorage, "hk-muted-players", []);
    return Array.isArray(list) ? list : [];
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
  function notes() { return loadJSON(sessionStorage, "hk-seat-notes", {}); }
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
    var target = (st.players || []).filter(function (x) { return x.seat === p.seat; })[0];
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
    var rank = p.rank || 0;
    var fs = friendState(p);
    var friendLabel = fs === "friend" ? "已是好友" : fs === "sent" ? "申請已送出" :
      fs === "blacklist" ? "黑名單中" : "加好友";
    var note = notes()[p.seat] || { tags: [], text: "" };
    var statsHtml = (p.games != null && p.winRate != null && p.score != null)
      ? '<div class="pp-grid">' +
        '<div class="pp-stat"><b>' + esc(p.games) + '</b><span>總場數</span></div>' +
        '<div class="pp-stat"><b>' + esc(p.winRate) + '%</b><span>勝率</span></div>' +
        '<div class="pp-stat"><b>' + esc(Number(p.score).toLocaleString("en-US")) + '</b><span>天梯積分</span></div></div>'
      : '<div class="pp-line">呢位玩家未有公開戰績記錄。</div>';
    var guildHtml = guild
      ? '<div class="pp-row"><div class="pp-line"><b>' + esc(guild.name) + '</b> · LV.' + esc(guild.lv) +
        ' · 成員 ' + esc(guild.members) + '/' + esc(guild.cap) +
        '</div><a class="pp-more" href="guild-search.html">查看公會 ›</a></div>' +
        (guild.desc ? '<div class="pp-line">' + esc(guild.desc) + '</div>' : "")
      : '<div class="pp-row"><div class="pp-line">' + (p.guildName ? esc(p.guildName) : "未加入公會") +
        '</div><a class="pp-more" href="guild-search.html">查看公會 ›</a></div>';
    var rankHtml = rank
      ? '<div class="pp-row"><div class="pp-line"><span class="pp-trophy">🏆</span>天梯排行榜第 <b>' + rank + '</b> 名 · ' +
        esc(Number(p.score).toLocaleString("en-US")) + ' 分</div><a class="pp-more" href="ranking.html">查看排行榜 ›</a></div>'
      : '<div class="pp-row"><div class="pp-line">暫時未上天梯排行榜。</div><a class="pp-more" href="ranking.html">查看排行榜 ›</a></div>';

    sheet.innerHTML =
      '<div class="pp-head"><span class="pp-avwrap"><img class="pp-av" src="' + esc(p.avatar) + '" alt="' + esc(p.name) + '">' +
      '<span class="pp-seatbadge">' + esc(p.seat) + '</span></span>' +
      '<div><h2>' + esc(p.seat) + '號 · ' + esc(p.name) + '</h2><div class="pp-sub">' +
      (p.lv ? "LV." + esc(p.lv) + " · " : "") + (p.id ? "ID " + esc(p.id) + " · " : "") +
      esc(p.statusText || "對局中") + ' <span class="pp-online"></span></div></div>' +
      '<button type="button" class="pp-close" data-pp="close" aria-label="關閉">×</button></div>' +
      '<div class="pp-actions">' +
      '<button type="button" class="gold" data-pp="friend"' +
        (fs === "friend" || fs === "sent" || fs === "blacklist" ? " disabled" : "") + '><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="8" r="3.4"/><path d="M2.5 19c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5z"/><circle cx="17" cy="9" r="2.7"/><path d="M16.4 14.2c2.6.2 4.4 1.7 5.1 4.8h-4.2c-.3-2-1-3.6-2.4-4.6z"/></svg>' + friendLabel + '</button>' +
      '<button type="button" data-pp="goto" data-target="ppGuild"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l7 3v6c0 4.4-3 7.4-7 9-4-1.6-7-4.6-7-9V6z"/><path d="M12 8c1.8 1.6 2.6 2.8 2.6 4.2A2.6 2.6 0 0 1 12 15a2.6 2.6 0 0 1-2.6-2.8C9.4 10.8 10.2 9.6 12 8z" fill="currentColor" stroke="none"/></svg>公會</button>' +
      '<button type="button" data-pp="goto" data-target="ppRecord"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 3h12v2h3v3a5 5 0 0 1-5 5h-.4A6 6 0 0 1 13 16.9V19h3v2H8v-2h3v-2.1A6 6 0 0 1 8.4 13H8a5 5 0 0 1-5-5V5h3zm-1 4v1a3 3 0 0 0 3 3V7zm14 0h-3v4a3 3 0 0 0 3-3z"/></svg>戰績</button>' +
      '<button type="button" data-pp="goto" data-target="ppRank"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="9" r="6"/><path d="M12 5.6l1.1 2.2 2.4.4-1.7 1.7.4 2.4L12 11.2l-2.2 1.1.4-2.4-1.7-1.7 2.4-.4z" fill="#141a30"/><path d="M8.5 14L6 21l4-2 2 2.4L14 19l4 2-2.5-7a7.5 7.5 0 0 1-7 0z"/></svg>排行榜</button>' +
      '<button type="button" data-pp="mute"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 9v6h4l6 5V4L8 9z"/><path d="M16 9c1.2 1.6 1.2 4.4 0 6M18.5 6.5c2.4 3.2 2.4 7.8 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' + (isMuted(p) ? "解除靜音" : "靜音") + '</button>' +
      '<button type="button" data-pp="report"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5 3h2v18H5zM9 4h11l-3 4 3 4H9z"/></svg>舉報</button>' +
      '<button type="button" data-pp="block"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/></svg>' + (fs === "blacklist" ? "解除封鎖" : "封鎖") + '</button>' +
      '<button type="button" class="pp-danger" data-pp="kick"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3L22 20H2z"/><path d="M11 9h2v6h-2zM11 16.8h2V19h-2z" fill="#2a0d10"/></svg>踢人（房主）</button></div>' +
      '<div class="pp-tags" id="ppReportReasons" hidden aria-label="揀舉報原因">' +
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
    var reportBtnHtml = reportBtn.innerHTML;
    reportBtn.onclick = function () {
      var msg = document.getElementById("ppMsg");
      var open = !reasonBox.hidden;
      reasonBox.hidden = open;
      reportBtn.innerHTML = open ? reportBtnHtml : "取消舉報";
      if (msg) msg.textContent = open ? "" :
        "舉報「" + p.name + "」：揀一個原因即送出伺服器。";
    };
    reasonBox.querySelectorAll("[data-pp-reason]").forEach(function (b) {
      b.onclick = function () {
        var reason = b.getAttribute("data-pp-reason");
        var rec = saveReport(p, reason);
        reasonBox.hidden = true;
        reportBtn.innerHTML = reportBtnHtml;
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
        "」出房？踢走後佢要重新入房。" +
        '<span class="pp-confirm">' +
        '<button type="button" class="pp-confirm-danger" data-pp-kick-confirm="1">確定踢人</button>' +
        '<button type="button" data-pp-kick-cancel="1">取消</button></span>';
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
        var n = all[p.seat] || { tags: [], text: "" };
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
      var n = all[p.seat] || { tags: [], text: "" };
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
