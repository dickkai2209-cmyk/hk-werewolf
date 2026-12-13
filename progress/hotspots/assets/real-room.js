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
  var SUPPORTED = ["6-rookie","8-standard","8-wolfking-guard","8-idiot-fun",
    "10-standard","10-wolfking-guard","12-standard","12-wolfking-guard"];
  var AVS = ["assets/crops/avatar10-01.webp","assets/crops/avatar10-02.webp",
    "assets/crops/avatar10-03.webp","assets/crops/avatar10-04.webp",
    "assets/crops/avatar10-05.webp","assets/crops/avatar10-06.webp",
    "assets/crops/avatar10-07.webp","assets/crops/avatar10-08.webp",
    "assets/crops/avatar10-09.webp","assets/crops/avatar10-10.webp"];
  var state = null, myRole = null, prompt = null, voted = false, acted = false;
  var speaking = {}, mutedMap = {};

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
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
    return AVS[(p.seat - 1) % 10];
  }
  function toast(msg) {
    var t = $("toast");
    if (t) { t.textContent = msg; t.classList.add("show"); t.style.display = "block";
      clearTimeout(t._h); t._h = setTimeout(function () {
        t.classList.remove("show"); t.style.display = ""; }, 2600); }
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
    ".seat.rr-seat .av img{width:100%;height:100%;object-fit:cover;display:block;transform:scale(1.12);transform-origin:50% 18%}" +
    ".seat.rr-seat .ring{position:absolute !important;left:0 !important;top:0 !important;width:67px !important;height:67px !important;margin:0 !important;pointer-events:none;z-index:2}" +
    ".seat.rr-seat .no{position:absolute;top:0;left:7px;width:21px;height:21px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#3a2a5e,#150b26 72%);border:2px solid #d4af37;color:#ffe9a8;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;z-index:4;box-sizing:border-box}" +
    ".seat.rr-seat .readypill{display:block;width:54px;height:16px;margin:-8px auto 0;position:relative;z-index:4}" +
    ".seat.rr-seat .hostplaque{display:block;width:40px;height:16px;margin:-7px auto 0;position:relative;z-index:4}" +
    ".seat.rr-seat .emptyimg{width:67px;height:67px;display:block}" +
    ".seat .rr-nm{display:block;margin-top:1px;font-size:10px;line-height:1.15;color:#f3e9c8;" +
    "text-shadow:0 1px 2px #000;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".seat .rr-tag{display:inline-block;padding:0 5px;border-radius:999px;font-size:9px;line-height:14px;" +
    "background:rgba(24,10,40,.88);border:1px solid rgba(212,175,55,.65);color:#f5d76e;white-space:nowrap}" +
    ".seat.rr-speaking .av{box-shadow:0 0 0 2px #7be495,0 0 14px 4px rgba(123,228,149,.75)}" +
    ".seat.rr-off{opacity:.45;filter:grayscale(.7)}" +
    ".seat.rr-dead{opacity:.5;filter:grayscale(.9)}" +
    ".seat .rr-mute{position:absolute;bottom:14px;right:2px;z-index:5;font-size:11px;" +
    "background:rgba(0,0,0,.72);border-radius:999px;padding:1px 4px;color:#ffb3b3;line-height:1.2}" +
    "#rrPanel{position:absolute;left:50%;transform:translateX(-50%);bottom:86px;width:min(92%,340px);" +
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
    "#rrPanel button.rr-gold{background:linear-gradient(180deg,#f7dc8f,#c9a227);color:#241a05}";
  document.head.appendChild(css);

  /* ---------- 座位渲染（lobby / night / day 共用 stage） ---------- */
  function renderSeats() {
    var stage = $("stage");
    if (!stage || !state) return;
    stage.querySelectorAll(".seat").forEach(function (el) { el.remove(); });
    var n = state.size, bySeat = {};
    state.players.forEach(function (p) { bySeat[p.seat] = p; });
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
          under = '<img class="readypill" src="assets/crops/lobby139-ready-pill.png" alt="已準備">';
        var tags = "";
        if (p.isBot) tags += '<span class="rr-tag">Bot</span> ';
        if (p.botTakeover) tags += '<span class="rr-tag">Bot代打</span> ';
        if (!p.connected && !p.isBot) tags += '<span class="rr-tag">斷線</span> ';
        if (p.alive === false) tags += '<span class="rr-tag">出局</span> ';
        var mute = (!p.isBot && (mutedMap[s] !== undefined ? mutedMap[s] : p.muted))
          ? '<span class="rr-mute" aria-label="靜音">靜</span>' : "";
        d.innerHTML =
          '<div class="av"><img src="' + avatarSrc(p) + '" alt="' + esc(p.name) + '" class="botimg"></div>' +
          '<img class="ring" src="assets/crops/lobby139-ring-' + (p.ready || state.started ? "gold" : "silver") + '.png" alt="">' +
          '<span class="no">' + s + '</span>' + mute + under +
          '<span class="rr-nm">' + esc(p.name) + (isMe ? "（我）" : "") + '</span>' +
          (tags ? '<span>' + tags + '</span>' : "");
      }
      stage.appendChild(d);
    }
    var occ = $("occCount");
    if (occ) occ.textContent = (state.started ? "遊戲中 " : "等待開局 ") +
      state.players.length + "/" + state.size;
    var rn = $("roomNo"); if (rn) rn.textContent = state.code;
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
    return state.players.filter(function (p) { return p.alive !== false; });
  }
  function targetButtons(kind, label, allowSelf) {
    var mySeat = state.you.seat;
    var btns = aliveOthers()
      .filter(function (p) { return allowSelf || p.seat !== mySeat; })
      .map(function (p) {
        return '<button type="button" data-rr-act="' + kind + '" data-seat="' + p.seat + '">' +
          p.seat + "號 " + esc(p.name) + "</button>";
      }).join("");
    return '<div class="rr-btns">' + btns + "</div>";
  }
  function showPrompt(ev) {
    prompt = ev; acted = false;
    var stepName = { guard: "守衛守護", wolves: "狼人刀人", witch: "女巫行動", seer: "預言家查驗" }[ev.step] || ev.step;
    var extra = "";
    if (ev.step === "witch") {
      extra = "<p>今晚被刀：" + (ev.wolfTarget ? ev.wolfTarget + "號" : "無") +
        "。解藥" + (ev.saveLeft ? "可用" : "已用") + "，毒藥" + (ev.poisonLeft ? "可用" : "已用") + "。</p>" +
        '<div class="rr-btns">' +
        (ev.wolfTarget && ev.saveLeft ? '<button type="button" class="rr-gold" data-rr-act="witch-save">救 ' + ev.wolfTarget + "號</button>" : "") +
        '<button type="button" data-rr-act="witch-pass">唔用藥</button></div><p>或毒一人：</p>';
    }
    panel("<h3>第" + ev.day + "夜 · " + stepName + "</h3>" +
      "<p>你係「" + esc(ev.role) + "」，揀目標（經伺服器結算）。</p>" + extra +
      targetButtons(ev.step === "witch" ? "witch-poison" : ev.step, stepName, ev.step === "guard"));
    wirePanelButtons();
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
        if (act === "speech-done") { HKServer.speechDone(); hidePanel(); return; }
        if (acted) return; acted = true;
        var action = null;
        if (act === "guard") action = { kind: "guard", target: seat };
        else if (act === "wolves") action = { kind: "wolf_kill", target: seat };
        else if (act === "seer") action = { kind: "seer_check", target: seat };
        else if (act === "witch-save") action = { kind: "witch", save: true };
        else if (act === "witch-poison") action = { kind: "witch", poison: seat };
        else if (act === "witch-pass") action = { kind: "witch" };
        if (action) HKServer.nightAction(action);
        panel("<h3>已提交</h3><p>等其他玩家夜晚行動…</p>");
      });
    });
  }

  /* ---------- server 事件 ---------- */
  function onEvent(ev) {
    if (ev.type === "room_state") {
      state = ev;
      if (ev.you && ev.you.role) myRole = ev.you.role;
      renderSeats(); updateLobbyChrome();
      if (page === "night.html" || page === "day.html") {
        var ph = $("phaseName");
        var phaseText = { night: "第" + ev.day + "夜", day: "第" + ev.day + "日",
          speech: "第" + ev.day + "日 · 發言", vote: "第" + ev.day + "日 · 放逐投票",
          ended: "遊戲結束", lobby: "等待開局" }[ev.phase] || ev.phase;
        if (ph) ph.textContent = phaseText;
        var ml = $("modeLabel"); if (ml) ml.textContent = ev.size + "人真人房";
        var el = $("rrPanel");
        if (ev.phase === "ended") {
          /* game_over 可能喺跳頁期間錯過（重連只收到 room_state）：
             用 state.winner/roles 補返結算面板，唔好卡「等法官指示」。 */
          var roles = (ev.roles || []).map(function (r) {
            return r.seat + "號 " + esc(r.name) + "「" + esc(r.role) + "」"; }).join("<br>");
          panel("<h3>" + (ev.winner === "wolf" ? "狼人勝" : "好人勝") + "</h3><p>" + roles + "</p>" +
            '<div class="rr-btns"><button type="button" class="rr-gold" onclick="location.href=\'index.html\'">返首頁</button></div>');
        } else if (el && el.innerText.indexOf("連接伺服器中") !== -1)
          panel("<h3>真人局</h3><p>" + phaseText + "，等法官指示…" +
            (myRole ? "你係「" + esc(myRole) + "」。" : "") + "</p>");
      }
    } else if (ev.type === "your_role") {
      myRole = ev.role;
      try { sessionStorage.setItem("hk-server-role", JSON.stringify(ev)); } catch (e) {}
      toast("你嘅身份係「" + ev.role + "」" +
        (ev.wolfTeammates ? "，狼隊友：" + ev.wolfTeammates.join("、") + "號" : ""));
    } else if (ev.type === "game_started") {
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
      panel("<h3>查驗結果</h3><p>" + ev.target + "號係「" + (ev.isWolf ? "狼人" : "好人") + "」。</p>");
    } else if (ev.type === "wolf_vote") {
      toast("狼隊友 " + ev.fromSeat + "號想刀 " + ev.target + "號");
    } else if (ev.type === "day_announce") {
      var deaths = ev.deaths && ev.deaths.length ? ev.deaths.map(function (d) { return d.seat || d; }).join("、") + "號出局" : "平安夜，無人出局";
      if (page === "night.html") {
        try { sessionStorage.setItem("hk-server-day", JSON.stringify(ev)); } catch (e) {}
        location.href = "day.html?srv=1&room=" + encodeURIComponent(state ? state.code : "");
      } else panel("<h3>第" + ev.day + "日</h3><p>" + deaths + "。</p>");
    } else if (ev.type === "speech_turn") {
      var mine = state && state.you && ev.seat === state.you.seat;
      if (mine) {
        panel('<h3>到你發言</h3><p>開麥講完撳過咪。</p><div class="rr-btns">' +
          '<button type="button" class="rr-gold" data-rr-act="speech-done">講完過咪</button></div>');
        wirePanelButtons();
      } else panel("<h3>" + ev.seat + "號發言中</h3><p>聽緊…</p>");
    } else if (ev.type === "vote_begin") {
      var meP = state && state.players.filter(function (p) {
        return state.you && p.seat === state.you.seat; })[0];
      if (meP && meP.alive === false) {
        panel("<h3>放逐投票</h3><p>你已出局，觀戰等結果…</p>"); return;
      }
      voted = false;
      panel("<h3>放逐投票</h3><p>揀要投嘅玩家（經伺服器結算）。</p>" +
        targetButtons("vote", "投票", false) +
        '<div class="rr-btns" style="margin-top:6px"><button type="button" data-rr-act="vote" data-seat="0">棄票</button></div>');
      wirePanelButtons();
    } else if (ev.type === "vote_result") {
      panel("<h3>投票結果</h3><p>" + (ev.exiled ? ev.exiled + "號被放逐" : "無人被放逐") + "。</p>");
    } else if (ev.type === "game_over") {
      var roles = (ev.roles || []).map(function (r) {
        return r.seat + "號 " + esc(r.name) + "「" + esc(r.role) + "」"; }).join("<br>");
      panel("<h3>" + (ev.winner === "wolf" ? "狼人勝" : "好人勝") + "</h3><p>" + roles + "</p>" +
        '<div class="rr-btns"><button type="button" class="rr-gold" onclick="location.href=\'index.html\'">返首頁</button></div>');
    } else if (ev.type === "presence") {
      toast(ev.seat + "號" + (ev.connected ? "已連接" : "斷線（Bot代打）"));
    } else if (ev.type === "error") {
      var msgs = { room_not_found: "搵唔到呢個真人房號。", room_full: "房間已滿。",
        game_started: "遊戲已開始，入唔到。", not_all_ready: "未全部真人準備好。",
        host_only: "只有房主可以開始。", unsupported_board: "呢個板子未支援真人房。",
        already_in_room: "你已經喺房入面。", bad_token: "重連失敗，請重新入房。" };
      toast(msgs[ev.code] || ("伺服器錯誤：" + ev.code));
      if (ev.code === "room_not_found" || ev.code === "bad_token") {
        try { localStorage.removeItem("hk-server-room"); } catch (e) {}
      }
    }
  }
  HKServer.onEvent(onEvent);

  /* ---------- lobby 接線 ---------- */
  function updateLobbyChrome() {
    if (!state || page.indexOf("lobby") !== 0) return;
    var st = $("statusText");
    var humans = state.players.filter(function (p) { return !p.isBot; });
    var ready = humans.filter(function (p) { return p.ready; }).length;
    if (st) st.textContent = "真人房 " + state.code + " · 真人 " + humans.length +
      " 人，已準備 " + ready + "/" + humans.length +
      (state.players.length < state.size ? "，空位開局時 Bot 填補" : "");
    var btn = $("mainBtn");
    if (btn && state.you) {
      btn.textContent = state.you.host ? "開始遊戲"
        : (state.you.ready ? "取消準備" : "準備遊戲");
      btn.classList.toggle("purple", !state.you.host && !!state.you.ready);
    }
    var host = state.players.filter(function (p) { return p.host; })[0];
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
          location.href = "index.html";
        }, true);
      }
    });
    var inv = $("inviteBtn");
    if (inv && !inv._rrInv) { inv._rrInv = true;
      inv.addEventListener("click", function (e) {
        e.preventDefault(); e.stopImmediatePropagation();
        var code = state ? state.code : params.get("room");
        var link = location.origin + location.pathname.replace(/[^/]*$/, "") + "join-room.html?room=" + encodeURIComponent(code);
        var text = "HK狼人殺真人房號 " + code + "，撳連結跟房入嚟玩：" + link + "（WhatsApp 貼上都得）";
        if (navigator.share) navigator.share({ title: "HK狼人殺", text: text }).catch(function () {});
        else if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast("真人房號已複製：" + code); });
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
    var v = params.get("server");
    if (!v) { try { v = localStorage.getItem("hk-server-url"); } catch (e) {} }
    if (!v) return null;
    if (/^wss?:\/\//.test(v)) return v;
    var m = /^(https?):\/\/([^\/]+)(\/.*)?$/.exec(v.replace(/\/+$/, ""));
    if (!m) return null;
    var path = m[3] || "";
    if (!/\/ws$/.test(path)) path += "/ws";
    return (m[1] === "https" ? "wss://" : "ws://") + m[2] + path;
  }
  window.HKWsUrl = wsUrl;

  function enterLobby() {
    wireLobby();
    var mode = params.get("srv"); // create|join|rejoin
    var code = (params.get("room") || "").toUpperCase();
    var board = params.get("board") || "12-wolfking-guard";
    var st = $("statusText"); if (st) st.textContent = "連接真人伺服器中…";
    HKServer.connect(wsUrl(), 8000).then(function (ok) {
      if (!ok) { toast("連唔到真人伺服器，請檢查網絡再試。");
        if (st) st.textContent = "連唔到伺服器（真人房未接通）"; return; }
      if (mode === "create") HKServer.createRoom(board, myName(), myAvatarKey());
      else if (mode === "join") HKServer.joinRoom(code, myName(), myAvatarKey());
      else HKServer.reconnect(code, null);
    });
  }

  /* ---------- night/day 接線 ---------- */
  function enterGame() {
    wireVoiceButtons();
    // 本機 bot 面板唔好同真人面板打架：真人局隱藏本機 panel 內容
    var p = $("panel"); if (p) p.style.display = "none";
    panel("<h3>真人局</h3><p>連接伺服器中…</p>");
    HKServer.connect(wsUrl(), 8000).then(function (ok) {
      if (!ok) { panel("<h3>連唔到伺服器</h3><p>真人局未接通，請檢查網絡。</p>"); return; }
      HKServer.reconnect((params.get("room") || "").toUpperCase(), null);
    });
    var pass = $("passBtn");
    if (pass) pass.addEventListener("click", function (e) {
      e.stopImmediatePropagation(); HKServer.speechDone(); toast("已過咪。");
    }, true);
    var skill = $("skillBtn");
    if (skill) skill.addEventListener("click", function (e) {
      e.stopImmediatePropagation();
      toast(myRole ? "你嘅身份係「" + myRole + "」" : "身份等伺服器派發…");
    }, true);
  }

  /* ---------- create / join / hall 接線 ---------- */
  function goCreate(board) {
    location.href = lobbyFor(board) + "?srv=create&board=" + encodeURIComponent(board) + "&view=host";
  }
  function goJoin(code) {
    location.href = "lobby-12.html?srv=join&room=" + encodeURIComponent(code) + "&view=player";
  }
  function wireCreate() {
    var btn = $("createBtn");
    if (btn) btn.addEventListener("click", function (e) {
      var board = params.get("board") || "12-wolfking-guard";
      if (SUPPORTED.indexOf(board) === -1) {
        toast("呢個板子未支援真人房，開本機 Bot 房。"); return; // 原流程
      }
      e.preventDefault(); e.stopImmediatePropagation();
      goCreate(board);
    }, true);
    ["quickRoom", "joinRoom"].forEach(function (id) {
      var inp = $(id);
      if (inp) { inp.maxLength = 6; inp.removeAttribute("inputmode");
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
    if (inp) { inp.maxLength = 6; inp.removeAttribute("inputmode");
      inp.placeholder = "輸入 6 位真人房號（或 4 位本機房號）"; }
    var b = $("jgo");
    if (b) b.addEventListener("click", function (e) {
      var v = (inp.value || "").trim().toUpperCase();
      if (/^[A-Z2-9]{6}$/.test(v)) {
        e.preventDefault(); e.stopImmediatePropagation(); goJoin(v);
      }
    }, true);
  }
  function wireHall() {
    var online = document.querySelector(".online");
    HKServer.connect(wsUrl(), 8000).then(function (ok) {
      if (online) online.textContent = ok
        ? "真人伺服器已連接 · 快速配對開真人房（Bot補位）"
        : "本機 Bot 大堂 · 未接伺服器";
    });
    var q = $("quickMatch");
    if (q) q.addEventListener("click", function (e) {
      var board = page === "hall-6.html" ? "6-rookie"
        : page === "hall-fun.html" ? "8-standard" : "12-wolfking-guard";
      e.preventDefault(); e.stopImmediatePropagation();
      goCreate(board);
    }, true);
  }

  /* ---------- 啟動 ---------- */
  if (page.indexOf("lobby") === 0 && params.get("srv")) enterLobby();
  else if ((page === "night.html" || page === "day.html") && params.get("srv")) enterGame();
  else if (page === "create-room.html") wireCreate();
  else if (page === "join-room.html") wireJoin();
  else if (page.indexOf("hall") === 0) wireHall();

  window.HKRealRoom = { state: function () { return state; },
    supported: SUPPORTED.slice() };
})();
