/* HK狼人殺 — 商業級體驗層 commercial.js (2026-12-14)
   1) Web Audio 合成音效 + Haptics + 高光時刻 2 秒演出（跟 hk-settings 開關）
   2) 結算上帝視角復盤時間線 + 9:16 分享戰報圖
   3) 香港段位徽章 + 賽季獎勵 + 新手 3 步引導
   4) PWA manifest/meta + 邀局 Deep Link + 正式版隱藏測試 UI
   純疊加層：唔改遊戲規則；所有數據讀真實本機狀態，冇就誠實顯示。 */
(function () {
  "use strict";
  var page = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  var params = new URLSearchParams(location.search);
  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function setLs(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function settings() {
    var s = {}; try { s = JSON.parse(ls("hk-settings") || "{}") || {}; } catch (e) {}
    if (!s || typeof s !== "object" || Array.isArray(s)) s = {};
    var off = function (v) { return v === false || v === "false" || v === 0; }; /* ninefix59-B 字串 false 跟 hk-state */
    return { sfx: !off(s.sfx), vibrate: !off(s.vibrate) };
  }
  function petSlugOf(name) { /* ninefix59-B 原型寵名 */
    return Object.prototype.hasOwnProperty.call(PET_SLUG, name) ? PET_SLUG[name] : null;
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  /* ninefix59-C: 錯型/超長字串閘（物件唔出 [object Object]、長度封頂） */
  function cleanStr59(v, max) {
    if (typeof v === "string") return v.slice(0, max || 64);
    if (typeof v === "number" && isFinite(v)) return String(v).slice(0, max || 64);
    return "";
  }
  function cleanNum59(v, lo, hi) {
    var n = Math.floor(Number(v));
    return isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo;
  }

  /* ---------- 4) PWA + 正式版清理 ---------- */
  (function pwa() {
    var head = document.head;
    function meta(name, content) {
      if (document.querySelector('meta[name="' + name + '"]')) return;
      var m = document.createElement("meta"); m.name = name; m.content = content; head.appendChild(m);
    }
    if (!document.querySelector('link[rel="manifest"]')) {
      var l = document.createElement("link"); l.rel = "manifest"; l.href = "manifest.json"; head.appendChild(l);
    }
    meta("theme-color", "#1b1035");
    meta("mobile-web-app-capable", "yes");
    meta("apple-mobile-web-app-capable", "yes");
    meta("apple-mobile-web-app-status-bar-style", "black-translucent");
    meta("apple-mobile-web-app-title", "HK狼人殺");
    var vp = document.querySelector('meta[name="viewport"]');
    if (vp && vp.content.indexOf("viewport-fit") === -1) vp.content += ", viewport-fit=cover";
    if ("serviceWorker" in navigator && location.protocol.indexOf("http") === 0) {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    }
    /* 普通預設全開放唔出測試 UI；只有 ?tester=1 tools 先顯示徽章。 */
    if (params.get("tester") !== "1" && !window.HK_TESTER_TOOLS) {
      var st = document.createElement("style");
      st.textContent = ".tester-badge,#testerBtn,.tester-btn,[data-tester-ui]{display:none!important}";
      head.appendChild(st);
    }
  })();

  /* 邀局 Deep Link：?join=2408 打開即入房 */
  (function deepLink() {
    var join = params.get("join");
    if (join && page === "index.html") {
      /* ninefix49-B: 之前跳 lobby-12 無 srv=join，入咗本機 Bot 房唔係真人房；
         跟 invite-presence 一致行 join-room auto 入房，房號格式唔啱唔跳。 */
      if (/^[A-Za-z0-9]{4,8}$/.test(join))
        location.replace("join-room.html?room=" + encodeURIComponent(join) + "&auto=1");
      return;
    }
    if (/^lobby-/.test(page)) {
      var invite = document.getElementById("inviteBtn");
      if (invite && !document.getElementById("hkCopyJoinLink")) {
        var b = document.createElement("button");
        b.type = "button"; b.id = "hkCopyJoinLink"; b.className = invite.className;
        b.textContent = "複製邀局連結";
        b.style.cssText = "margin-top:6px;font-size:12px";
        invite.parentNode.insertBefore(b, invite.nextSibling);
        b.addEventListener("click", function () {
          var room = params.get("room") || (document.getElementById("roomNo") || {}).textContent || "";
          var url = (/^https?:$/.test(location.protocol)
              ? location.origin + location.pathname.replace(/[^/]*$/, "")
              : "https://hkwerewolf.com/progress/hotspots/") +
            "join-room.html?room=" + encodeURIComponent(String(room).trim()) + "&auto=1";
          function done() { b.textContent = "已複製連結"; setTimeout(function () { b.textContent = "複製邀局連結"; }, 1800); } function fail() { b.textContent = "複製失敗，請手動複製"; setTimeout(function () { b.textContent = "複製邀局連結"; }, 2200); }
          if (navigator.share) navigator.share({ title: "HK狼人殺邀局", text: "入嚟玩狼人殺！房號 " + room, url: url }).then(done, function (err) {
            /* ninefix49-B: 分享失敗（非取消）改複製，唔好靜靜雞冇反應 */
            if (err && err.name === "AbortError") return;
            if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, fail);
            else fail();
          });
          else if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, fail);
          else fail();
        });
      }
    }
  })();

  /* ---------- 1) 音效 + 震動 + 高光 ---------- */
  var AC = null;
  function audio() {
    if (!settings().sfx) return null;
    try {
      if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === "suspended") AC.resume();
      return AC;
    } catch (e) { return null; }
  }
  function tone(freq, t0, dur, type, gain, slideTo) {
    var ac = audio(); if (!ac) return;
    var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + t0;
    o.type = type || "sine"; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(gain || 0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(t0, dur, gain, freq) {
    var ac = audio(); if (!ac) return;
    var len = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, len, ac.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = ac.createBufferSource(); src.buffer = buf;
    var f = ac.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = freq || 400;
    var g = ac.createGain(); g.gain.value = gain || 0.25;
    src.connect(f); f.connect(g); g.connect(ac.destination); src.start(ac.currentTime + t0);
  }
  function vibrate(p) {
    if (!settings().vibrate || !navigator.vibrate) return;
    try { navigator.vibrate(p); } catch (e) {}
  }
  var SFX = {
    tick: function () { tone(880, 0, 0.07, "square", 0.035); tone(58, 0, 0.16, "sine", 0.16, 44); },
    heavy: function () { tone(96, 0, 0.42, "sine", 0.34, 38); noise(0, 0.28, 0.3, 520); vibrate([40, 30, 80]); },
    coin: function () { tone(1318, 0, 0.12, "triangle", 0.14); tone(1760, 0.09, 0.22, "triangle", 0.14); },
    horn: function () { [523, 659, 784, 1046].forEach(function (f, i) { tone(f, i * 0.11, 0.34, "triangle", 0.15); }); vibrate(35); },
    skill: function () { tone(740, 0, 0.3, "sine", 0.1, 1180); tone(1480, 0.08, 0.26, "sine", 0.06); }
  };
  var PET_SLUG = { "月影狼寶": "moonwolf", "血月狼皇": "bloodmoon-king", "幻夜獨角": "unicorn",
    "血月蝙仔": "bat", "占星貓頭鷹": "owl", "女巫黑貓": "blackcat", "翡翠小鹿": "deer",
    "黃金幼獅": "lion", "幽靈小狐": "fox", "機械狼崽": "mechwolf", "蜜絨絨": "bee",
    "聖光白鴿": "dove", "熊貓": "panda", "企鵝": "penguin", "暗影烏鴉": "crow",
    "月餅兔寶": "rabbit", "熊啤啤": "bear", "招財柴犬": "shiba" };
  var hlBusy = false;
  function highlight(title, sub) {
    if (hlBusy) return; hlBusy = true;
    var petName = cleanStr59(ls("hk-equipped-pet") || "", 64); /* ninefix59-C */
    if (!petSlugOf(petName)) petName = ""; /* ninefix59-B/C 毒值/原型寵名唔好出名牌/載 function slug */
    var wrap = document.createElement("div");
    wrap.setAttribute("role", "status");
    wrap.style.cssText = "position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;" +
      "pointer-events:none;background:radial-gradient(circle at 50% 42%,rgba(245,215,110,.28),rgba(10,4,24,.45) 62%,transparent 78%)";
    wrap.innerHTML = '<div style="text-align:center;animation:hkHlPop 2s ease both">' +
      '<div style="width:118px;height:118px;margin:0 auto;border-radius:50%;border:3px solid #f5d76e;' +
      'background:radial-gradient(circle,#3a2566,#170d33);box-shadow:0 0 42px rgba(245,215,110,.75);' +
      'display:flex;align-items:center;justify-content:center;overflow:hidden">' +
      '<span style="font-size:44px;color:#ffe9a8;font-family:serif;font-weight:900">◆</span></div>' +
      '<div style="margin-top:12px;font:900 27px \'Noto Serif TC\',serif;color:#ffe9a8;text-shadow:0 2px 14px #000">' + esc(title) + "</div>" +
      (sub ? '<div style="margin-top:4px;font:700 14px \'Noto Serif TC\',serif;color:#f3e9c8;text-shadow:0 1px 8px #000">' + esc(sub) + "</div>" : "") +
      (petName ? '<div style="margin-top:3px;font:700 12px \'Noto Serif TC\',serif;color:#d8c690">' + esc(petName) + " 一齊慶祝</div>" : "") +
      "</div><style>@keyframes hkHlPop{0%{opacity:0;transform:scale(.72)}16%{opacity:1;transform:scale(1.05)}26%{transform:scale(1)}82%{opacity:1}100%{opacity:0;transform:scale(1.02)}}</style>";
    document.body.appendChild(wrap);
    /* ninefix59-C: petName=toString/constructor 會拎到原型 function 當 slug */
    if (petName && window.hkPetArt && petSlugOf(petName)) {
      window.hkPetArt(petSlugOf(petName), function (uri) {
        if (!uri || !wrap.parentNode) return;
        var box = wrap.querySelector("div div");
        if (box) box.innerHTML = '<img alt="" src="' + uri + '" style="width:104px;height:104px;object-fit:contain">';
      });
    }
    setTimeout(function () { wrap.remove(); hlBusy = false; }, 2050);
  }
  window.HKCommercial = { sfx: SFX, highlight: highlight, vibrate: vibrate };

  /* 合規 2026-12-15：共用客服／舉報常數（好友、局內、結算頁各自寫入
     同一 hk-reports 本機記錄；未有伺服器舉報 API 前唔扮已送出）。
     扭蛋機率公示保留喺 gacha.html 機率說明（SSR 3.0%／SR 15.0%／R 82.0%），
     呢度唔改機率。 */
  /* 舉報／封鎖／靜音／踢人最小集前端（2026-12-17 補）：
     - 舉報：揀原因後存本機 hk-reports 再 POST server /api/reports；
       成功標 sent:true+編號，失敗標未送出稍後重試（最多 5 次），
       唔扮有審核結果，緊急請電郵客服。
     - 封鎖：寫好友黑名單 hk-friends(-tester)，同好友頁共用。
     - 靜音：存本機 hk-muted-players 名單，toggle 後派 hk-muted-changed；
       聊天（player-chat/guild-chat/real-room）同語音（voice.js）即時過濾。
     - 踢人：真人房房主經 real-room 送 kick_player；非房主／Bot 局
       誠實說明，唔扮已踢走任何人。 */
  var REPORT_REASONS = ["辱罵騷擾", "作弊／外掛", "場外作弊", "冒充他人", "不當內容", "其他"];
  function mutedList() {
    var list = [];
    try { list = JSON.parse(ls("hk-muted-players") || "[]"); if (!Array.isArray(list)) list = []; } catch (e) {}
    /* ninefix27: 錯型條目（null/數字）唔好令 muteEntryMatches 讀 .id 死 */
    /* ninefix59-C: 讀取封頂同寫入一致（100），污染名單 20000 條唔好全掃 */
    return list.filter(function (m) { return m && typeof m === "object" && !Array.isArray(m); }).slice(0, 100);
  }
  /* 穩定 ID 優先（第三批）：條目有穩定 id（id≠name）而查詢帶 id 時，
     只認 id，唔用名匹配——同名唔同人唔誤傷。查詢冇 id（Bot 局只有名）
     或舊條目 id=name，先用名匹配。 */
  function muteEntryMatches(m, id, name) {
    if (id && m.id === id) return true;
    if (id && m.id && m.id !== m.name) return false;
    return !!(name && (m.name === name || m.id === name));
  }
  function isMutedIdName(id, name) {
    return mutedList().some(function (m) { return muteEntryMatches(m, id, name); });
  }
  function emitMutedChanged() {
    try { window.dispatchEvent(new CustomEvent("hk-muted-changed")); } catch (e) {}
  }
  /* 舉報真送出（2026-12-17 第二批）：先存本機 hk-reports，再 POST
     server /api/reports。Server base 跟 real-room.js 同一來源：
     ?server= > localStorage hk-server-url（http base 或 ws URL 都轉返
     http origin）> 預設 Render。成功標 sent:true+serverId；失敗標
     sent:false「未送出，稍後重試」，入頁／開舉報記錄時自動重試，
     每宗最多試 5 次，唔無限重試。唔扮有審核結果。 */
  /* ninefix47-B: server origin 安全閘（https/wss 照用、http/ws 只准本機、
     >512/帳密/query/hash 唔用，跌返預設；唔帶 token 去 http 位址）。 */
  function safeServerOrigin(v) {
    if (!v || typeof v !== "string") return null;
    v = v.trim();
    if (!v || v.length > 512 || /[\s\u0000-\u001F\u007F]/.test(v)) return null;
    try {
      var u = new URL(v);
      var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
      if (u.username || u.password || u.search || u.hash) return null;
      if (u.protocol === "https:" || u.protocol === "wss:") return "https://" + u.host;
      if ((u.protocol === "http:" || u.protocol === "ws:") && local) return "http://" + u.host;
      return null;
    } catch (e) { return null; }
  }
  function reportServerBase() {
    /* ninefix64-D: ?server= link host must be production/local/the
       user's own saved host (60-C rule) — reports carry names/reasons
       and must not be POSTed to a stranger's server from a link. */
    var q = safeServerOrigin(params.get("server"));
    var saved = safeServerOrigin(ls("hk-server-url"));
    if (q) {
      var qHost = new URL(q).host;
      if (qHost === "hk-werewolf-server.onrender.com" ||
          /^(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?$/.test(qHost) ||
          (saved && new URL(saved).host === qHost)) return q;
    }
    return saved || "https://hk-werewolf-server.onrender.com";
  }
  function reportsList() {
    var list = [];
    try { list = JSON.parse(ls("hk-reports") || "[]"); if (!Array.isArray(list)) list = []; } catch (e) {}
    /* ninefix27: 錯型條目（數字等）唔好令自動重試 patchReport 寫 .attempts 死頁 */
    /* ninefix59-C: 讀取封頂同 storeReports 一致（50），污染 300 宗唔好入頁
       一次過 POST 300 次舉報 */
    return list.filter(function (r) { return r && typeof r === "object" && !Array.isArray(r); }).slice(0, 50);
  }
  function storeReports(list) { setLs("hk-reports", JSON.stringify(list.slice(0, 50))); }
  function reportKey(r) { return [r.ts, r.targetId || r.id || "", r.name || r.targetName || "", r.reason || ""].join("|"); }
  function patchReport(rec, patch) {
    var list = reportsList(), key = reportKey(rec), hit = null;
    list.forEach(function (r) { if (!hit && reportKey(r) === key) { hit = r; } });
    if (hit) { for (var k in patch) hit[k] = patch[k]; storeReports(list); }
    for (var k2 in patch) rec[k2] = patch[k2];
    try {
      window.dispatchEvent(new CustomEvent("hk-report-updated", { detail: rec }));
    } catch (e) {}
    return rec;
  }
  function reportPayload(rec) {
    var roomCode = rec.roomCode || "";
    if (!roomCode) {
      try { roomCode = (JSON.parse(ls("hk-server-room") || "null") || {}).code || ""; } catch (e) {}
    }
    var myName = "";
    try { myName = (JSON.parse(ls("hk-profile") || "{}") || {}).name || ls("hk-player-name") || ""; } catch (e) {}
    /* ninefix59-C: 錯型/超長欄位唔好原樣送 server（物件 detail、20萬字等） */
    return {
      targetId: cleanStr59(rec.targetId || rec.id || "", 128),
      targetName: cleanStr59(rec.targetName || rec.name || "", 64),
      reason: cleanStr59(rec.reason || "其他", 32) || "其他",
      detail: cleanStr59(rec.detail || rec.note || "", 500),
      roomCode: cleanStr59(roomCode, 32),
      reporterId: cleanStr59(rec.reporterId || ls("hk-player-id") || "", 128),
      reporterName: cleanStr59(rec.reporterName || myName, 64)
    };
  }
  var reportInFlight = {};
  function saneAttempts(rec) { /* ninefix59-B: attempts 毒值夾 0–5 整數，唔好永遠唔重試/無限重試 */
    var n = Math.floor(Number(rec.attempts));
    rec.attempts = isFinite(n) ? Math.max(0, Math.min(5, n)) : 0;
    var lt = Number(rec.lastTry);
    rec.lastTry = (isFinite(lt) && lt > 0 && lt <= Date.now()) ? lt : 0;
    return rec.attempts;
  }
  function submitReport(rec) {
    if (!rec || typeof rec !== "object" || Array.isArray(rec) || rec.sent) return Promise.resolve(rec);
    saneAttempts(rec);
    var key = reportKey(rec);
    if (reportInFlight[key]) return reportInFlight[key];
    /* ninefix59-C: attempts 錯型（"x"）之前令重試永遠唔入 pending 又唔封頂 */
    if (rec.attempts >= 5) {
      patchReport(rec, { attempts: rec.attempts, sent: false, status: "未送出（已重試多次），請電郵客服" });
      return Promise.resolve(rec);
    }
    patchReport(rec, { attempts: rec.attempts + 1, lastTry: Date.now(),
      sent: false, status: "送出緊…" });
    var ctrl = ("AbortController" in window) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 8000) : null;
    var p = fetch(reportServerBase() + "/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reportPayload(rec)),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      if (!res.ok) throw new Error("http " + res.status);
      return res.json();
    }).then(function (data) {
      if (!data || data.ok !== true) throw new Error("bad response");
      return patchReport(rec, { sent: true, serverId: data.id || "",
        serverStatus: data.status || "received",
        status: "已送出伺服器" + (data.id ? "（編號 " + data.id + "）" : "") });
    }).catch(function () {
      if (timer) clearTimeout(timer);
      return patchReport(rec, { sent: false, status: "未送出，稍後重試" });
    }).then(function (r) { delete reportInFlight[key]; return r; });
    reportInFlight[key] = p;
    return p;
  }
  /* 重試未送出：force=true（開舉報記錄／手動）即刻試；自動入頁重試
     只試上次嘗試隔咗 60 秒以上嘅，連同其他頁（好友／結算）寫落嘅
     舊格式記錄一齊補送。 */
  function retryReports(force) {
    var now = Date.now();
    var pending = reportsList().filter(function (r) {
      if (!r || r.sent) return false;
      saneAttempts(r); /* ninefix59-B */
      return r.attempts < 5 && (force || !r.lastTry || now - r.lastTry > 60000);
    }).slice(0, 10); /* ninefix59-C: 每批最多補送 10 宗，唔好入頁洪水式 POST */
    return Promise.all(pending.map(function (r) { return submitReport(r); }));
  }
  window.HKCompliance = {
    supportEmail: "Joybok@wolfkingculture.com",
    supportMailto: "mailto:Joybok@wolfkingculture.com?subject=" +
      encodeURIComponent("HK狼人殺客服支援"),
    ageNotice: "建議 12 歲或以上玩家 · 未成年請先徵得家長同意",
    reportReasons: REPORT_REASONS,
    reports: reportsList,
    reportServerBase: reportServerBase,
    submitReport: submitReport,
    retryReports: retryReports,
    saveReport: function (rec) {
      var list = reportsList();
      /* ninefix59-B/C: 非物件 rec 喺 strict mode 賦值會 throw；欄位先消毒封頂再存 */
      if (!rec || typeof rec !== "object" || Array.isArray(rec)) rec = {};
      rec.targetId = cleanStr59(rec.targetId || rec.id || "", 128);
      rec.name = cleanStr59(rec.targetName || rec.name || "", 64);
      rec.detail = cleanStr59(rec.detail || rec.note || "", 500);
      rec.id = cleanStr59(rec.id, 128);
      rec.targetName = cleanStr59(rec.targetName, 64);
      rec.note = cleanStr59(rec.note, 500);
      rec.roomCode = cleanStr59(rec.roomCode, 32);
      rec.reporterId = cleanStr59(rec.reporterId, 128);
      rec.reporterName = cleanStr59(rec.reporterName, 64);
      if (REPORT_REASONS.indexOf(rec.reason) === -1) rec.reason = "其他";
      rec.ts = Date.now(); rec.local = true; rec.sent = false;
      rec.attempts = 0; rec.status = "未送出，稍後重試";
      list.unshift(rec);
      storeReports(list);
      rec.promise = submitReport(rec);
      return rec;
    },
    mutedPlayers: mutedList,
    isMuted: isMutedIdName,
    toggleMute: function (p) {
      if (!p || typeof p !== "object" || Array.isArray(p)) return false; /* ninefix59-B 錯型唔好加空靜音 */
      p = { id: cleanStr59(p.id, 128), name: cleanStr59(p.name, 64) }; /* ninefix59-C */
      if (!p.id && !p.name) return false; /* ninefix59-B */
      var id = p.id || p.name || "";
      var list = mutedList();
      var has = list.some(function (m) { return muteEntryMatches(m, p.id || "", p.name || ""); });
      if (has) {
        list = list.filter(function (m) { return !muteEntryMatches(m, p.id || "", p.name || ""); });
      } else {
        list.unshift({ id: id, name: p.name || id, ts: Date.now() });
      }
      setLs("hk-muted-players", JSON.stringify(list.slice(0, 100)));
      emitMutedChanged();
      return !has;
    },
    kickNotice: "踢人只限真人房房主：喺真人房撳玩家座位開檔案，房主可以踢走真人玩家；" +
      "Bot 局／非房主踢唔到人。你亦可以靜音、封鎖或舉報呢位玩家；" +
      "緊急請電郵 Joybok@wolfkingculture.com。"
  };
  /* 入頁自動補送未送出舉報（隔 60 秒節流、最多 5 次）＋返嚟 online 再試 */
  setTimeout(function () { retryReports(false); }, 1200);
  window.addEventListener("online", function () { retryReports(false); });

  /* 對局事件偵測（面板文字變化）+ 倒數最後 3 秒 */
  (function watchGame() {
    var seen = {}, lastTick = "";
    function check() {
      var title = (document.getElementById("panelTitle") || {}).textContent || "";
      var body = (document.getElementById("panelBody") || {}).textContent || "";
      var txt = title + " " + body;
      function once(key, fn) { if (txt.indexOf(key) !== -1 && !seen[key + txt.slice(0, 60)]) { seen[key + txt.slice(0, 60)] = 1; fn(); } }
      once("當選警長", function () { SFX.horn(); highlight("警長誕生", body.trim().slice(0, 34)); });
      once("開槍帶走", function () { SFX.heavy(); });
      once("自爆帶走", function () { SFX.heavy(); });
      if (/票型|放逐投票 · 結果|開票/.test(title)) once(title, function () { SFX.coin(); });
      /* 倒數 00:03/00:02/00:01 或（3秒） */
      var m = document.body.innerText.match(/00:0([123])\b|（([123])秒）/);
      var v = m ? (m[1] || m[2]) : "";
      if (v && v !== lastTick) { lastTick = v; SFX.tick(); }
      if (!v) lastTick = "";
    }
    if (page === "day.html" || page === "night.html") {
      new MutationObserver(function () { check(); }).observe(document.body, { childList: true, subtree: true, characterData: true });
      document.addEventListener("click", function (e) {
        var t = (e.target.closest("button") || {}).textContent || "";
        if (/開槍|落刀|刀佢|確認擊殺/.test(t)) SFX.heavy();
        else if (/查驗|守護|救人|毒殺|發動技能/.test(t)) SFX.skill();
      }, true);
    }
    if (/^gacha/.test(page)) {
      new MutationObserver(function () {
        var hit = document.querySelector(".res.SSR,.res.SR");
        if (hit && !hit.dataset.hkFx) {
          hit.dataset.hkFx = "1"; SFX.coin();
          if (hit.classList.contains("SSR")) highlight("SSR 萌寵降臨", hit.textContent.trim().slice(0, 24));
        }
      }).observe(document.body, { childList: true, subtree: true });
    }
  })();

  /* ---------- 3) 段位 ---------- */
  var RANKS = [
    { at: 0, name: "見習市民", color: "#cbbd8f" }, { at: 100, name: "旺角偵探", color: "#8fd8ff" },
    { at: 300, name: "尖沙咀獵人", color: "#9fe8a8" }, { at: 600, name: "中環審判官", color: "#d3a6ff" },
    { at: 1000, name: "維港狼王", color: "#ffe9a8" }
  ];
  function ladder() {
    /* ninefix59-C: ladder 錯型/巨額會出 [object Object]分／1e15 撐爆徽章 */
    try { if (window.HKState && HKState.stats) return cleanNum59(HKState.stats().ladder, 0, 999999); } catch (e) {}
    return 0;
  }
  function rankOf(score) {
    score = cleanNum59(score, 0, 999999); /* ninefix59-C */
    var r = RANKS[0], next = null;
    RANKS.forEach(function (x, i) { if (score >= x.at) { r = x; next = RANKS[i + 1] || null; } });
    return { rank: r, next: next, score: score };
  }
  window.HKCommercial.rank = function () { return rankOf(ladder()); };
  function rankBadge() {
    var info = rankOf(ladder());
    var el = document.createElement("span");
    el.className = "hk-rank-badge";
    el.title = "天梯 " + info.score + " 分" + (info.next ? " · 距「" + info.next.name + "」仲差 " + (info.next.at - info.score) + " 分" : " · 已達最高段位");
    el.textContent = "◆ " + info.rank.name + " · " + info.score + "分";
    el.style.cssText = "display:inline-block;margin:4px 0 0 6px;padding:2px 10px;border:1px solid " + info.rank.color +
      ";border-radius:999px;color:" + info.rank.color + ";background:rgba(20,10,40,.72);" +
      "font:900 11px 'Noto Serif TC',serif;vertical-align:middle;white-space:nowrap";
    return el;
  }
  (function showRank() {
    if (document.querySelector(".hk-rank-badge")) return;
    var anchor = null;
    if (page === "profile.html") anchor = document.getElementById("profileTitleLine");
    else if (page === "ranking.html") anchor = document.getElementById("mebar");
    else if (/^lobby-/.test(page)) anchor = document.querySelector(".gamebar .room");
    if (!anchor) return;
    var badge = rankBadge();
    if (page === "ranking.html") { badge.style.cssText += ";position:absolute;right:8px;top:-22px;z-index:5"; anchor.style.position = "relative"; anchor.appendChild(badge); }
    else anchor.parentNode.insertBefore(badge, anchor.nextSibling);
    /* 賽季獎勵：每月一次，段位達旺角偵探以上可領（本機入帳，誠實標示） */
    if (page === "profile.html" && ladder() >= 100) {
      var season = new Date().toISOString().slice(0, 7);
      if (ls("hk-season-claimed") !== season) {
        var btn = document.createElement("button");
        btn.type = "button"; btn.textContent = "領取賽季獎勵（金幣 +200）";
        btn.style.cssText = "display:block;margin:8px auto 0;padding:8px 16px;border:1px solid #c9a227;border-radius:999px;" +
          "background:linear-gradient(180deg,#ffe9a3,#e8b93e);color:#2a1c04;font:900 13px 'Noto Serif TC',serif;cursor:pointer";
        btn.addEventListener("click", function () {
          setLs("hk-season-claimed", season);
          if (window.HKState && HKState.grant) HKState.grant({ coins: 200 });
          btn.textContent = "賽季獎勵已領取"; btn.disabled = true; SFX.coin();
        });
        badge.parentNode.insertBefore(btn, badge.nextSibling);
      }
    }
  })();

  /* 新手 3 步引導（首次入新手場/新手大廳，完成派新手獎勵一次） */
  (function rookieGuide() {
    if (page !== "hall-6.html" && page !== "lobby-6.html") return;
    if (ls("hk-rookie-guide") === "1") return;
    /* 6 人新手板鎖定：預言家＋獵人＋2 平民＋2 狼人，無女巫、無警長，
       引導唔可以教上警／警徽嗰套。 */
    var steps = [
      ["第 1 步 · 偷窺底牌", "開局後長按左下角身份卡，就可以偷睇自己嘅身份，記住唔好畀人睇到。6 人新手板係預言家＋獵人＋2 平民對 2 狼人，無女巫、無警長。"],
      ["第 2 步 · 發言同投票", "天亮後輪流發言：預言家報查驗結果、其他人表水，之後全場投票放逐最可疑嗰個。呢個板無警長，唔使上警，票數人人平等。"],
      ["第 3 步 · 座位筆記同安全", "撳任何玩家座位可以寫筆記，記錄邊個跳預言家、邊個可疑。遇到騷擾，撳座位開玩家檔案，入面有舉報、封鎖同靜音。"]
    ];
    /* 第十批 B（2026-12-18）：引導改非模態緊湊卡，唔再全屏暗罩遮主掣。
       - wrap 本身 pointer-events:none，非卡區點擊直穿去頁面（主 CTA、
         底欄、座位全部照撳）；只有卡本身 pointer-events:auto。
       - 卡縮細（標題/內文/下一步收緊）兼可「收起」成一條細欄，
         收起後下一步隱藏、「跳過」（hall/lobby 頁面注入）同展開照用。
       - 卡底邊用 JS 量度下半主 CTA 頂邊再抬高 10px（hall 快速配對/
         一鍵湊局/底欄、lobby 開始/準備/邀請），卡永遠唔壓住主 CTA；
         隊列面板遲注入、轉向/resize 都會重新量度。
       DOM 合約不變：wrap > 卡 > #hkGuideNext（直屬子元素），頁面注入
       「跳過」靠呢個結構定位同移除 wrap；下一步/完成派獎邏輯不變。
       第十一批 B（2026-12-18）：預設收起。首次入嚟只見一條細欄入口
       （「新手引導 1/3」＋步驟名＋金色「展開」＋頁面注入「跳過」），
       唔再一入大廳就遮住房間列表；撳「展開」先睇內文同下一步，
       展開後行到第 2/3 步保持展開（唔會每步自動收返）。未完成就
       離開/重入，照舊預設收起，入口仍然喺度。
       第十二批 B（2026-12-18）：hall-6 收起細欄改入流，唔再浮層壓房行。
       十一批細欄浮喺隊列面板之上，正好壓住最底嗰行房（390 壓第 3 行、
       375 壓第 2 行下半＋第 3 行）。而家收起時細欄插喺 main 入面
       房間標籤（.seclabel）之前、佔自己一行，body 加 hk-guide-inflow
       俾 hall-6 CSS 暫代教學行位置＋輕微收緊介紹卡騰位（見 hall-6
       ninefix12 block），3 行房完整喺隊列之上，細欄同房行/主 CTA/
       雙掣/底欄零重疊。撳「展開」先變返原本浮層卡（錨點邏輯不變），
       收起返即刻入流；跳過/完成移除 wrap 時清走 class，教學行同
       介紹卡即刻還原十一批版面。lobby-6 無 .seclabel 錨點，維持
       原本浮層細欄，行為不變。 */
    var i = 0, collapsed = true, wrap = document.createElement("div");
    wrap.id = "hkRookieGuide";
    var anchor = page === "hall-6.html"
      ? document.querySelector("#phone main .seclabel") : null;
    function inflow() { return collapsed && !!(anchor && anchor.parentNode); }
    function applyMode() {
      if (inflow()) {
        wrap.style.cssText = "position:relative;width:100%;margin:4px 0 0;" +
          "z-index:1;pointer-events:none";
        if (wrap.parentNode !== anchor.parentNode || wrap.nextSibling !== anchor) {
          anchor.parentNode.insertBefore(wrap, anchor);
        }
        document.body.classList.add("hk-guide-inflow");
        return;
      }
      document.body.classList.remove("hk-guide-inflow");
      wrap.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);" +
        "bottom:18px;width:min(420px,calc(100vw - 16px));z-index:9997;pointer-events:none";
      if (wrap.parentNode !== document.body) document.body.appendChild(wrap);
      place();
    }
    function place() {
      if (!wrap.parentNode || inflow()) return;
      var vh = window.innerHeight || document.documentElement.clientHeight;
      var sels = ["#hkQueueBtn", "#quickMatch", ".duobtn", ".bottomnav",
        "#mainBtn", "#inviteBtn"];
      var ctaTop = null;
      sels.forEach(function (sel) {
        var el = document.querySelector(sel);
        if (!el) return;
        var r = el.getBoundingClientRect();
        /* 只計下半部、真係喺畫面入面嘅主掣；俾底欄壓住/推出畫面嘅
           舊掣（top 超出視窗）唔當錨點，避免卡被推到怪位。 */
        if (r.width > 0 && r.height > 0 && r.top > vh * 0.45 && r.top < vh) {
          if (ctaTop === null || r.top < ctaTop) ctaTop = r.top;
        }
      });
      var bottom = ctaTop === null ? 18 : Math.max(8, Math.round(vh - ctaTop + 10));
      if (wrap.style.bottom !== bottom + "px") wrap.style.bottom = bottom + "px";
    }
    function draw() {
      wrap.innerHTML = '<div style="position:relative;pointer-events:auto;' +
        'background:linear-gradient(180deg,#2b1b4d,#170d33);border:1.5px solid #c9a227;' +
        'border-radius:14px;padding:' + (collapsed ? (inflow() ? "5px 12px" : "8px 14px") : "12px 14px") +
        ';color:#f3e9c8;font-family:\'Noto Serif TC\',serif;box-shadow:0 10px 36px rgba(0,0,0,.55);' +
        'max-height:calc(100dvh - 24px);overflow:auto' +
        (collapsed ? ";min-height:" + (inflow() ? "48px" : "58px") + ";box-sizing:border-box" : "") + '">' +
        '<div style="display:flex;align-items:center;gap:6px;padding-right:72px;min-height:28px">' +
        '<span style="font-size:12px;color:#d8c690;font-weight:900;white-space:nowrap">新手引導 ' + (i + 1) + " / 3</span>" +
        (collapsed ? '<span style="font-size:12px;font-weight:900;color:#ffe9a8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + steps[i][0] + "</span>" : "") +
        '<button type="button" id="hkGuideCollapse" aria-expanded="' + (!collapsed) + '" ' +
        'aria-label="' + (collapsed ? "展開新手引導" : "收起新手引導") + '" ' +
        'style="flex:none;min-height:' + (collapsed ? "36px" : "28px") + ';padding:3px 12px;border-radius:999px;' +
        (collapsed
          ? 'border:1px solid #8a6d1f;background:linear-gradient(180deg,#ffe9a3,#e8b93e);color:#2a1c04;'
          : 'border:1px solid rgba(212,175,55,.65);background:rgba(20,10,36,.55);color:#ffe9a8;') +
        'font:900 12px \'Noto Serif TC\',serif;cursor:pointer">' +
        (collapsed ? "展開 ›" : "收起") + "</button></div>" +
        (collapsed ? "" :
          '<div style="font-size:16px;font-weight:900;color:#ffe9a8;margin:2px 0 4px;padding-right:72px">' + steps[i][0] + "</div>" +
          '<p style="font-size:12.5px;line-height:1.55;margin:0 0 10px">' + steps[i][1] + "</p>") +
        '<button type="button" id="hkGuideNext" style="width:100%;min-height:40px;padding:9px;border:0;border-radius:999px;' +
        (collapsed ? "display:none;" : "") +
        'background:linear-gradient(180deg,#ffe9a3,#e8b93e);color:#2a1c04;font:900 14px \'Noto Serif TC\',serif;cursor:pointer">' +
        (i < 2 ? "下一步" : "完成 · 領新手獎勵（金幣 +100）") + "</button></div>";
      wrap.querySelector("#hkGuideCollapse").addEventListener("click", function () {
        collapsed = !collapsed; draw(); applyMode();
      });
      wrap.querySelector("#hkGuideNext").addEventListener("click", function () {
        i++;
        if (i < 3) { draw(); applyMode(); return; }
        setLs("hk-rookie-guide", "1");
        if (window.HKState && HKState.grant) HKState.grant({ coins: 100 });
        SFX.coin();
        document.body.classList.remove("hk-guide-inflow");
        wrap.remove();
      });
    }
    draw(); applyMode();
    /* 主 CTA 可能遲過引導出現（hall 隊列面板）或版面遲定型：
       首幾秒同 resize/轉向時重新量度，卡底邊永遠喺主 CTA 之上。 */
    if (window.requestAnimationFrame) requestAnimationFrame(place);
    [120, 400, 1000].forEach(function (ms) { setTimeout(place, ms); });
    window.addEventListener("resize", place);
    window.addEventListener("orientationchange", place);
    if (window.MutationObserver && document.body) {
      var placeTimer = null;
      var placeObs = new MutationObserver(function () {
        if (!wrap.parentNode) {
          /* 跳過（頁面注入）直接移除 wrap：清走入流 class，
             教學行/介紹卡即刻還原，唔好留低收緊版面。 */
          document.body.classList.remove("hk-guide-inflow");
          placeObs.disconnect(); return;
        }
        clearTimeout(placeTimer); placeTimer = setTimeout(place, 60);
      });
      placeObs.observe(document.body, { childList: true, subtree: true });
    }
  })();

  /* ---------- 2) 結算復盤時間線 + 9:16 分享圖 ---------- */
  if (page === "settlement.html") {
    var r = null;
    try { r = JSON.parse(sessionStorage.getItem("hk-game-result") || "null"); } catch (e) {}
    /* ninefix54-C: 同 settlement 一致消毒 players/timeline（null 行唔好復盤段死） */
    if (r && Array.isArray(r.players)) r.players = r.players.filter(function (x) { return x && typeof x === "object" && !Array.isArray(x); });
    if (r && !Array.isArray(r.timeline)) r.timeline = [];
    if (r) r.timeline = (r.timeline || []).filter(function (x) { return x && typeof x === "object" && !Array.isArray(x); });
    /* ninefix59-C: 污染 players/timeline 3000 行會整 64萬字 DOM 凍結結算頁；
       真局最多 12 人，復盤渲染封頂 24 人/60 行 */
    if (r && Array.isArray(r.players)) r.players = r.players.slice(0, 24);
    if (r && Array.isArray(r.timeline)) r.timeline = r.timeline.slice(0, 60);
    if (r && Array.isArray(r.players)) r.players.forEach(function (p) { /* ninefix59-B/C 巨量封頂（cleanStr 物件名->""，唔好 String() 變 [object Object]） */
      p.name = cleanStr59(p.name, 40);
      p.role = cleanStr59(p.role, 40);
    });
    if (r && Array.isArray(r.players) && r.players.length) {
      if (Math.floor(Number(r.mvpSeat)) > 0 && Math.floor(Number(r.mvpSeat)) === Math.floor(Number(r.mySeat))) setTimeout(function () { SFX.horn(); highlight("全場 MVP", r.myRole + " · 評分 +" + r.myScore); }, 450);
      /* ninefix54-B/C 合併: commercial 重讀 sessionStorage，seat 要數字化先入 innerHTML（同 settlement 主段一致，唔好 XSS） */
      var seatNo54 = function (v) { var n = Math.floor(Number(v)); return (isFinite(n) && n >= 1 && n <= 99) ? n : 0; };
      var seatName = function (s) {
        var sn = seatNo54(s);
        var p = sn ? r.players.filter(function (x) { return seatNo54(x.seat) === sn; })[0] : null;
        return p ? sn + "號" + cleanStr59(p.name, 64) + "（" + cleanStr59(p.role, 32) + "）" : sn + "號"; /* ninefix59-C */
      };
      var lines = [];
      (r.timeline || []).forEach(function (ev) {
        if (ev.kind === "night") {
          var bits = [];
          if (ev.wolfVictim) bits.push("狼刀 " + seatName(ev.wolfVictim));
          else bits.push("狼人空刀");
          if (ev.witchSave) bits.push("女巫救人" + (ev.saved ? "（成功）" : ""));
          if (ev.witchPoison) bits.push("女巫毒 " + seatName(ev.witchPoison));
          if (ev.seerTarget) bits.push("預言家驗 " + seatName(ev.seerTarget));
          if (ev.psychicTarget) bits.push("通靈師驗 " + seatName(ev.psychicTarget));
          if (ev.guardProtect) bits.push("守衛守 " + seatNo54(ev.guardProtect) + "號");
          if (Array.isArray(ev.deaths) && ev.deaths.length) bits.push("死者：" + ev.deaths.slice(0, 24).map(seatName).join("、")); /* ninefix54-B/C 合併同步 settlement 硬化 */
          else bits.push("平安夜");
          lines.push(["第 " + cleanNum59(ev.day, 0, 99) + " 夜", bits.join("；")]); /* ninefix59-C */
        } else if (ev.kind === "sheriff") {
          lines.push(["第 " + cleanNum59(ev.day, 0, 99) + " 日 · 警長競選",
            ev.winner ? seatName(ev.winner) + " 當選（" + (Math.floor(Number((ev.tally && typeof ev.tally === "object" && !Array.isArray(ev.tally)) ? ev.tally[ev.winner] : 0)) || 0) + "票）" : "無人當選"]);
        } else if (ev.kind === "shot") {
          lines.push(["第 " + cleanNum59(ev.day, 0, 99) + " 天 · 開槍",
            seatName(ev.shooter) + " 開槍帶走 " + seatName(ev.target)]);
        } else if (ev.kind === "exile") {
          var tallyObj54 = (ev.tally && typeof ev.tally === "object" && !Array.isArray(ev.tally)) ? ev.tally : {};
          var votersObj54 = (ev.voters && typeof ev.voters === "object" && !Array.isArray(ev.voters)) ? ev.voters : {};
          var tally = Object.keys(tallyObj54).slice(0, 24).map(function (s) {
            var vs54 = Array.isArray(votersObj54[s]) ? votersObj54[s] : [];
            var seat54 = Math.floor(Number(s)); seat54 = (isFinite(seat54) && seat54 >= 1 && seat54 <= 99) ? seat54 : 0;
            return seat54 + "號 " + (Math.floor(Number(tallyObj54[s])) || 0) + "票（" +
              vs54.slice(0, 24).map(function (v) { var n = Math.floor(Number(v)); return (isFinite(n) && n >= 1 && n <= 99) ? n : 0; }).filter(Boolean).join("、") + "）";
          }).join("；");
          lines.push(["第 " + cleanNum59(ev.day, 0, 99) + " 日 · 放逐投票",
            (tally || "無票") + (ev.exiled ? " → 放逐 " + seatName(ev.exiled) : " → 無人放逐")]);
        }
      });
      var sec = document.createElement("section");
      sec.id = "hkRecap";
      sec.style.cssText = "margin:14px 12px 84px;padding:14px;border:1.5px solid #c9a227;border-radius:14px;" +
        "background:rgba(23,13,51,.88);color:#f3e9c8;font-family:'Noto Serif TC',serif";
      sec.innerHTML = '<h3 style="margin:0 0 8px;font-size:16px;color:#ffe9a8;text-align:center">上帝視角復盤</h3>' +
        '<p style="font-size:12.5px;line-height:1.7;margin:0 0 10px">' +
        r.players.slice().sort(function (a, b) { return seatNo54(a.seat) - seatNo54(b.seat); })
          .map(function (p) { return seatNo54(p.seat) + "號" + esc(cleanStr59(p.name, 64)) + "＝" + esc(cleanStr59(p.role, 32)); }).join("、") + "</p>" +
        (lines.length ? lines.map(function (l) {
          return '<div style="padding:7px 0;border-top:1px solid rgba(201,162,39,.35)">' +
            '<b style="color:#f5d76e;font-size:13px">' + esc(l[0]) + '</b>' +
            '<div style="font-size:12.5px;line-height:1.65">' + esc(l[1]) + "</div></div>";
        }).join("") : '<p style="font-size:12.5px">呢局未有時間線紀錄（舊局），下一局開始會完整記錄每夜行動同票型。</p>');
      var grid = document.getElementById("goodGrid");
      if (grid && grid.parentNode) grid.parentNode.insertBefore(sec, grid.nextSibling);

      /* 9:16 分享戰報圖 */
      var shareBtn = document.getElementById("shareBtn");
      if (shareBtn && !document.getElementById("hkShare916")) {
        var sb = document.createElement("button");
        sb.type = "button"; sb.id = "hkShare916"; sb.className = shareBtn.className;
        sb.innerHTML = "<span>分享戰績圖 9:16</span>";
        shareBtn.parentNode.insertBefore(sb, shareBtn.nextSibling);
        sb.addEventListener("click", function () { share916(r); });
      }
    }
  }
  function loadImg(src) {
    return new Promise(function (res) {
      if (!src) return res(null);
      var im = new Image(); im.crossOrigin = "anonymous";
      im.onload = function () { res(im); }; im.onerror = function () { res(null); };
      im.src = src;
    });
  }
  function share916(r) {
    var petName = cleanStr59(ls("hk-equipped-pet") || "", 64); /* ninefix59-C */
    var petP = (petName && window.hkPetArt && petSlugOf(petName))
      ? new Promise(function (res) { window.hkPetArt(petSlugOf(petName), function (u) { loadImg(u).then(res); }); })
      : Promise.resolve(null);
    var me = r.players.filter(function (p) { return p.isMe; })[0] || {};
    /* ninefix59-C: avatar 錯型/超長唔好當 src 載入 */
    var avatar59 = (typeof me.avatar === "string" && me.avatar.length <= 2000000) ? me.avatar : null;
    Promise.all([loadImg("assets/crops/qaB-cine-bg.webp"), loadImg(avatar59), petP]).then(function (imgs) {
      /* ninefix43: canvas share image follows UI language (EN branch only). */
      var _en = !!(window.HKI18n && HKI18n.get() === "en");
      var T = function (t) { return window.HKI18n ? HKI18n.t(t) : t; };
      var c = document.createElement("canvas"); c.width = 1080; c.height = 1920;
      var x = c.getContext("2d");
      var g = x.createLinearGradient(0, 0, 0, 1920);
      g.addColorStop(0, "#2b1b4d"); g.addColorStop(1, "#10081f");
      x.fillStyle = g; x.fillRect(0, 0, 1080, 1920);
      if (imgs[0]) { x.globalAlpha = 0.55; x.drawImage(imgs[0], 0, 0, 1080, 1920); x.globalAlpha = 1; }
      x.strokeStyle = "#c9a227"; x.lineWidth = 6; x.strokeRect(36, 36, 1008, 1848);
      x.textAlign = "center";
      x.fillStyle = "#ffe9a3"; x.font = "900 84px 'Noto Serif TC',serif";
      x.fillText(_en ? T("HK狼人殺") : "HK狼人殺", 540, 190);
      x.font = "700 40px 'Noto Serif TC',serif"; x.fillStyle = "#d8c690";
      x.fillText(_en ? T("HK狼人殺・狼王文化 · 戰績戰報") : "HK狼人殺・狼王文化 · 戰績戰報", 540, 258);
      if (imgs[1]) {
        x.save(); x.beginPath(); x.arc(540, 470, 130, 0, 7); x.clip();
        x.drawImage(imgs[1], 410, 340, 260, 260); x.restore();
        x.strokeStyle = "#f5d76e"; x.lineWidth = 6;
        x.beginPath(); x.arc(540, 470, 130, 0, 7); x.stroke();
      }
      if (imgs[2]) x.drawImage(imgs[2], 700, 560, 300, 300);
      var win = _en ? T(r.myWin ? "勝利" : "雖敗猶榮") : (r.myWin ? "勝利" : "雖敗猶榮");
      x.fillStyle = r.myWin ? "#ffe9a8" : "#f3e9c8";
      x.font = "900 96px 'Noto Serif TC',serif"; x.fillText(win, 540, 820);
      if (r.mvpSeat === r.mySeat) {
        x.fillStyle = "#f5d76e"; x.font = "900 54px 'Noto Serif TC',serif";
        x.fillText(_en ? T("◆ 全場 MVP ◆") : "◆ 全場 MVP ◆", 540, 910);
      }
      x.fillStyle = "#f3e9c8"; x.font = "700 44px 'Noto Serif TC',serif";
      /* ninefix59-C: 分享圖欄位消毒，唔出 [object Object] */
      x.fillText(_en ? (T(cleanStr59(r.boardName, 32) + "板") + " · I am No. " + cleanNum59(r.mySeat, 0, 99) + " " + T(cleanStr59(r.myRole, 32)))
                     : (cleanStr59(r.boardName, 32) + "板 · 我係 " + cleanNum59(r.mySeat, 0, 99) + "號 " + cleanStr59(r.myRole, 32)), 540, 1010);
      x.fillText(_en ? ("Rating +" + cleanNum59(r.myScore, 0, 99999) + " · " + (cleanNum59(r.days, 0, 99) || "-") + " days total")
                     : ("評分 +" + cleanNum59(r.myScore, 0, 99999) + " · 共 " + (cleanNum59(r.days, 0, 99) || "-") + " 日"), 540, 1085);
      var info = rankOf(ladder());
      x.fillStyle = info.rank.color; x.font = "900 44px 'Noto Serif TC',serif";
      x.fillText(_en ? ("Rank: " + T(info.rank.name)) : ("段位：" + info.rank.name), 540, 1170);
      x.textAlign = "left"; x.font = "700 36px 'Noto Serif TC',serif"; x.fillStyle = "#e8dcc0";
      var y = 1290;
      r.players.slice(0, 24).sort(function (a, b) { return cleanNum59(a.seat, 0, 99) - cleanNum59(b.seat, 0, 99); }).forEach(function (p) { /* ninefix59-C */
        x.fillStyle = p.isMe ? "#ffe9a3" : "#e8dcc0";
        var _line = _en ? ("No. " + cleanNum59(p.seat, 0, 99) + " " + T(cleanStr59(p.role, 32)) + " · " + cleanStr59(p.name, 64) +
            (p.alive ? " · " + T("存活") : " · " + T(cleanStr59(p.deathReason, 32) || "出局")))
          : (cleanNum59(p.seat, 0, 99) + "號 " + cleanStr59(p.role, 32) + " · " + cleanStr59(p.name, 64) + (p.alive ? " · 存活" : " · " + (cleanStr59(p.deathReason, 32) || "出局"))); /* ninefix59-C */
        if (_en) { var _fs = 36; x.font = "700 " + _fs + "px 'Noto Serif TC',serif";
          while (x.measureText(_line).width > 820 && _fs > 20) { _fs -= 2; x.font = "700 " + _fs + "px 'Noto Serif TC',serif"; } }
        x.fillText(_line, 130, y);
        if (_en) x.font = "700 36px 'Noto Serif TC',serif";
        y += 52;
      });
      x.textAlign = "center"; x.fillStyle = "#cbbd8f"; x.font = "700 34px 'Noto Serif TC',serif";
      x.fillText(_en ? T("香港狼人殺 · 一齊嚟維港捉狼") : "香港狼人殺 · 一齊嚟維港捉狼", 540, 1820);
      c.toBlob(function (blob) {
        if (!blob) return;
        var file = new File([blob], "hk-werewolf-916.png", { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          navigator.share({ title: _en ? T("HK狼人殺戰績") : "HK狼人殺戰績", files: [file] }).catch(function () {});
        } else {
          var a = document.createElement("a");
          a.href = URL.createObjectURL(blob); a.download = "hk-werewolf-916.png";
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        }
      }, "image/png");
    });
  }

  /* ---------- 首頁任務紅徽包七日新手鏈（第三批） ----------
     查證：hk-state taskClaimable() 只計 newbie 頭 4 項（index 0-3），
     七日新手鏈係 tasks.html newbie index 4-10（chain 0-6，順序解鎖），
     之前首頁紅徽漏計；而且 index.html 冇載 hk-state，紅徽根本冇人畫。
     呢度：有 HKState 就用佢做底數再加鏈可領數（唔重複計頭 4 項）；
     冇 HKState（首頁）就用同一批 localStorage 訊號複算底數+鏈。
     鏈可領＝達標 + 未領（hk-tasks-claimed newbie-(4+i)≠once）
     + 上一步已領（chainLocked 同 tasks.html 一致）。只計數唔派獎。 */
  function taskTester() {
    if (window.HKState && HKState.tester) return HKState.tester();
    if (typeof window.HK_OPEN_ALL === "boolean") return window.HK_OPEN_ALL;
    if (typeof window.HK_TESTER === "boolean") return window.HK_TESTER;
    try {
      var q = new URLSearchParams(location.search).get("tester");
      if (q === "1") return true;
      if (q === "0") return false;
      return localStorage.getItem("hk-tester-optout") !== "1";
    } catch (e) { return true; }
  }
  function taskSkey(base) { return taskTester() ? base + "-tester" : base; }
  function taskLoad(k, d) {
    try { var v = JSON.parse(ls(k)); return v == null ? d : v; } catch (e) { return d; }
  }
  function taskToday() { var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0"); }
  function taskWeekKey() { var d = new Date(); var day = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - day);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0"); }
  function chainClaimable() {
    try {
      var claimed = taskLoad(taskSkey("hk-tasks-claimed"), {}) || {};
      var signin = taskLoad(taskSkey("hk-signin"), null) || { claimed: [], last: "" };
      var friends = taskLoad(taskSkey("hk-friends"), null);
      var friendN = friends && Array.isArray(friends.friends) ? friends.friends.length
        : (!friends && taskTester() ? 6 : 0); /* ninefix59-C */
      var guild = taskLoad(taskSkey("hk-guild"), null);
      var guildJoined = !!((guild && guild.joinedId) || taskTester());
      var mails = taskLoad(taskSkey("hk-mail"), []) || [];
      var hist = taskLoad("hk-game-result-history", []) || [];
      var prog = [
        ((Array.isArray(signin.claimed) && signin.claimed.length) || signin.last) ? 1 : 0,
        ls(taskSkey("hk-tutorial-done")) ? 1 : 0,
        (ls("hk-equipped-pet") || taskTester()) ? 1 : 0,
        friendN >= 1 ? 1 : 0,
        guildJoined ? 1 : 0,
        (Array.isArray(mails) && mails.some(function (m) { return m && typeof m === "object" && m.claimed; })) ? 1 : 0, /* ninefix59-C: null 行唔好令成個徽章計 0 */
        ((Array.isArray(hist) && hist.length >= 1) || taskTester()) ? 1 : 0
      ];
      var n = 0;
      prog.forEach(function (v, i) {
        var idx = 4 + i; /* tasks.html newbie index */
        if (v < 1) return;
        if (claimed["newbie-" + idx] === "once") return; /* 已領唔重計 */
        if (i > 0 && claimed["newbie-" + (idx - 1)] !== "once") return; /* 未解鎖 */
        n++;
      });
      return n;
    } catch (e) { return 0; }
  }
  /* 冇 HKState 時複算 hk-state taskClaimable 底數（訊號/期數同源） */
  function baseClaimableNoState() {
    try {
      var claimed = taskLoad(taskSkey("hk-tasks-claimed"), {}) || {};
      var st = taskLoad("hk-stats", {}) || {};
      var daily = (st.daily && st.daily.date === taskToday()) ? st.daily : {};
      var weekly = (st.weekly && st.weekly.week === taskWeekKey()) ? st.weekly : {};
      var signin = taskLoad(taskSkey("hk-signin"), null) || { claimed: [], last: "" };
      var friends = taskLoad(taskSkey("hk-friends"), null);
      var friendN = friends && Array.isArray(friends.friends) ? friends.friends.length : 0; /* ninefix59-C */
      var guild = taskLoad(taskSkey("hk-guild"), null);
      var joined = !!((guild && guild.joinedId) || taskTester());
      var petN = taskTester() ? 18 : Math.min(18, (ls("hk-equipped-pet") ? 1 : 0) +
        (Array.isArray(taskLoad("hk-gachastar-owned", [])) ? taskLoad("hk-gachastar-owned", []).length : 0));
      var mails = taskLoad(taskSkey("hk-mail"), []) || [];
      var prof = taskLoad("hk-profile", {}) || {};
      var guide = 0;
      if (ls(taskSkey("hk-tutorial-done"))) guide++;
      if (Array.isArray(signin.claimed) && signin.claimed.length) guide++; /* ninefix59-C */
      if (ls("hk-equipped-pet") || taskTester()) guide++;
      if (joined) guide++;
      if (friendN >= 1) guide++;
      if (Array.isArray(mails) && mails.some(function (m) { return m && typeof m === "object" && m.claimed; })) guide++; /* ninefix59-C */
      if ((prof.name && prof.name !== "阿傑") || prof.title) guide++;
      if ((taskLoad("hk-owned-extra", []) || []).length || taskTester()) guide++;
      var hist = taskLoad("hk-game-result-history", []) || [];
      var advWins = 0;
      /* ninefix59-C: null 行唔好令底數歸零；歷史掃描封頂最近 500 局，
         唔好每次 storage 事件掃 20000 局 */
      if (Array.isArray(hist)) hist.slice(-500).forEach(function (r) {
        if (!r || typeof r !== "object" || Array.isArray(r)) return;
        var players59 = Array.isArray(r.players) ? r.players : [];
        if (r.myWin && players59.length === 12) advWins++; /* 同 hk-state stats 一致 */
      });
      var defs = [
        ["daily", taskToday(), [null, [daily.games12 || 0, 1], [daily.voteWolf || 0, 3], [daily.mvp || 0, 3]]],
        ["weekly", taskWeekKey(), [[weekly.games12 || 0, 10], [weekly.mvp || 0, 5],
          [weekly.guildGames || 0, 5], [weekly.dispatch || 0, 3]]],
        ["newbie", "once", [[ls(taskSkey("hk-tutorial-done")) ? 1 : 0, 1],
          [(ls("hk-equipped-pet") || taskTester()) ? 1 : 0, 1],
          [joined ? Math.min(3, friendN) : Math.min(2, friendN), 3], [guide, 8]]],
        ["achieve", "once", [[st.seerWolf || 0, 20], [st.witchSavePoison || 0, 1],
          [advWins, 50], [petN, 18]]]
      ];
      var n = 0;
      defs.forEach(function (d) {
        d[2].forEach(function (t, i) {
          if (t && t[0] >= t[1] && claimed[d[0] + "-" + i] !== d[1]) n++;
        });
      });
      if (signin.last !== taskToday()) n++;
      return n;
    } catch (e) { return 0; }
  }
  function taskClaimableTotal() {
    var base = (window.HKState && HKState.taskClaimable)
      ? HKState.taskClaimable() : baseClaimableNoState();
    return base + chainClaimable();
  }
  function paintTaskBadge() {
    var els = document.querySelectorAll(".taskbtn-hp .bdg, .taskbtn .bdg");
    if (!els.length) return 0;
    var n = taskClaimableTotal();
    els.forEach(function (el) {
      el.textContent = n > 9 ? "9+" : String(n);
      el.style.display = n > 0 ? "" : "none";
    });
    return n;
  }
  window.HKCommercial.taskClaimable = taskClaimableTotal;
  window.HKCommercial.chainClaimable = chainClaimable;
  window.HKCommercial.paintTaskBadge = paintTaskBadge;
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", paintTaskBadge);
  else paintTaskBadge();
  /* hk-state paint 可能喺我哋之後畫返舊數（漏鏈）：延遲再畫一次校正，
     同埋返頁/跨頁領取後（storage/pageshow）即時更新。 */
  setTimeout(paintTaskBadge, 350);
  window.addEventListener("pageshow", paintTaskBadge);
  window.addEventListener("storage", function (e) {
    if (e.key && e.key.indexOf("hk-") === 0) paintTaskBadge();
  });
})();
