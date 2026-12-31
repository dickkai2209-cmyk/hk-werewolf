/* HK狼人殺 — multiplayer server client (Group A).
   window.HKServer: connect / createRoom / joinRoom / reconnect / ready /
   start / nightAction / speechDone / vote / chat / voiceSignal / onEvent.
   Server URL resolution: ?server= > localStorage hk-server-url >
   same-origin /ws (when served over http/https) > none.
   狀態講法全站一致：connecting=「連接伺服器中…」、
   online=「伺服器已連接（真人多人房可用）」、
   reconnecting=「斷線，自動重連中…」、
   offline=「連唔到伺服器 · 本機 Bot 房（唔係真人房）」。
   第八批 WS 自動重連：connect() 成功入過（或嘗試入）之後斷線，
   指數退避 1→2→4→8→15→30 秒（封頂 30 秒、加 jitter、最多 8 次），
   重連成功自動用 reconnect token rejoin 原房（觀戰就重入觀戰），
   server 之後派 room_state 恢復狀態；主動 disconnect()/leave() 唔重連。
   未入房嘅 create/join/quick 唔自動重送（防重複開房），只恢復 socket，
   由頁面 pending 流程／用戶再撳。
   第九批 C guest 隊列 token：guest 排隊時 server 喺 queue_state 發
   guestQueueToken，本檔存 localStorage hk-guest-queue-token，之後
   queue_join/status/leave、presence_hello 自動帶返；server 重啟後
   dormant 隊列靠 token 認領（DB 只存 hash）。本頁排緊隊時斷線
   自動重連，會送 queue_status 認領；認領唔到（普通斷線 server 已
   取消排隊）就派 queue_left 同步頁面狀態，唔扮仲排緊。 */
(function () {
  "use strict";
  var ws = null;
  var state = "offline"; // offline|connecting|online|reconnecting
  var listeners = [];
  var iceServers = [{ urls: "stun:stun.l.google.com:19302" }];
  var room = null; // {code, seat, token, host, board}
  var lastState = null;
  var boards = [];
  var connectPromise = null;
  /* --- 自動重連狀態 --- */
  var wantConnected = false;      // connect() 之後 true；disconnect/leave 清除
  var lastUrl = null, lastTimeoutMs = 8000;
  var reconnectAttempts = 0;
  var reconnectTimer = null;
  var socketSeq = 0;              // 每條 socket 一個 id，舊 socket 事件唔好觸發重連
  var RECONNECT_MAX = 8;
  var RECONNECT_DELAYS = [1000, 2000, 4000, 8000, 15000, 30000, 30000, 30000];
  var desiredRoom = null;         // {code, token} 本頁入過／reconnect 過嘅房
  var desiredSpectate = null;     // {code, name, password}（密碼只留記憶體）
  var everOnline = false;         // 本頁成功連過先自動 rejoin（防舊房誤入）
  var wasQueued = false;          // 本頁排緊隊（queue_state 未完結）
  var pendingQueueReclaim = false; // 重連後等緊 queue_status 認領結果

  /* ninefix47-B: WS 位址安全閘。https/wss 自訂照用；http/ws 只准本機；
     超長 >512、帳密、query/hash、空白控制字元、其他 scheme 一律唔用，
     跌返預設 server（唔好連去 ?server= 塞入嚟嘅 http 位址）。 */
  function normalizeWs(u) {
    if (!u || typeof u !== "string") return null;
    u = u.trim();
    if (!u || u.length > 512 || /[\s\u0000-\u001F\u007F]/.test(u)) return null;
    try {
      var url = new URL(u, location.href);
      var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
      if (url.protocol === "https:") url.protocol = "wss:";
      else if (url.protocol === "http:" && local) url.protocol = "ws:";
      else if (url.protocol === "ws:" && !local) return null;
      else if (url.protocol !== "wss:" && url.protocol !== "ws:") return null;
      if (url.username || url.password || url.search || url.hash) return null;
      if (!url.pathname || url.pathname === "/") url.pathname = "/ws";
      return url.toString();
    } catch (e) { return null; }
  }
  function serverUrl() {
    try {
      var q = normalizeWs(new URLSearchParams(location.search).get("server"));
      if (q) return q;
      var saved = normalizeWs(localStorage.getItem("hk-server-url"));
      if (saved) return saved;
    } catch (e) {}
    if (/^https?:$/.test(location.protocol) &&
        /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
      return (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws";
    }
    // Production: pages live on GitHub Pages, game server on Render.
    return "wss://hk-werewolf-server.onrender.com/ws";
  }
  /* ninefix57-C: server 派嘅 ICE 清單消毒，壞條目唔好令 RTCPeerConnection throw 死 peer。 */
  function sanitizeIce57(list) {
    if (!Array.isArray(list)) return null;
    var out = [];
    list.slice(0, 8).forEach(function (x) {
      if (!x || typeof x !== "object") return;
      var urls = null;
      if (typeof x.urls === "string" && x.urls && x.urls.length <= 512) urls = x.urls;
      else if (Array.isArray(x.urls)) {
        urls = x.urls.filter(function (u) { return typeof u === "string" && u && u.length <= 512; }).slice(0, 4);
        if (!urls.length) urls = null;
      }
      if (!urls) return;
      var e = { urls: urls };
      if (typeof x.username === "string" && x.username.length <= 256) e.username = x.username;
      if (typeof x.credential === "string" && x.credential.length <= 256) e.credential = x.credential;
      out.push(e);
    });
    return out.length ? out : null;
  }
  /* ninefix57-C: ?server= 連結可以指向任意 wss；auth/guest/房間重連 token
     只准去預設/本機/用戶喺設定親手儲存嘅 host，連結指定嘅陌生 host 一律唔帶。 */
  var credentialOk = true;
  function trustedCredentialHost(target) {
    try {
      var host = new URL(target).hostname;
      if (host === "hk-werewolf-server.onrender.com" ||
          host === "localhost" || host === "127.0.0.1" || host === "::1") return true;
      var saved = normalizeWs(localStorage.getItem("hk-server-url"));
      return !!saved && new URL(saved).hostname === host;
    } catch (e) { return false; }
  }
  function emit(ev) {
    listeners.slice().forEach(function (fn) { try { fn(ev); } catch (e) {} });
    try { window.dispatchEvent(new CustomEvent("hk-server", { detail: ev })); } catch (e) {}
  }
  /* Registered-account token (cloud-save login) binds the room seat
     to the account for server match_records/ranking. Guest/absent
     token = unrecorded; the token is only sent to the game server. */
  function cleanToken(t) { /* ninefix57-B: 毒值/錯型 token 當無 */
    if (!t || typeof t !== "string" || t === "[object Object]" ||
        t === "undefined" || t === "null" || t.length > 4096 ||
        /[\s\u0000-\u001F\u007F]/.test(t)) return null;
    return t;
  }
  function authToken() {
    if (!credentialOk) return null; /* ninefix57-C */
    try { return cleanToken(localStorage.getItem("hk-auth-token")); } /* ninefix57-B */
    catch (e) { return null; }
  }
  function guestQueueToken() {
    if (!credentialOk) return null; /* ninefix57-C */
    try { return cleanToken(localStorage.getItem("hk-guest-queue-token")); } /* ninefix57-B */
    catch (e) { return null; }
  }
  function send(obj) {
    if (!ws || ws.readyState !== 1) return false;
    /* ninefix57-C: 陌生 ?server= host 唔帶任何 credential（連房間重連 token）。
       ninefix64-D: 私房密碼同 presence token 都係 credential，一併唔帶。 */
    if (obj && !credentialOk &&
        (obj.authToken || obj.guestQueueToken || obj.password ||
         obj.presenceToken || obj.type === "reconnect")) {
      obj = Object.assign({}, obj);
      delete obj.authToken; delete obj.guestQueueToken;
      delete obj.password; delete obj.presenceToken;
      if (obj.type === "reconnect") delete obj.token;
    }
    /* ninefix64-D: presence token 自動帶返（無就帶 null 表明支援，
       server 先會綁定 playerId；陌生 host 上面已剝走，唔會綁錯）。 */
    if (obj && obj.type === "presence_hello" &&
        !("presenceToken" in obj) && credentialOk) {
      var pt = null;
      try { pt = localStorage.getItem("hk-presence-token"); } catch (e) {}
      obj = Object.assign({}, obj, {
        presenceToken: /^pt_[A-Za-z0-9_-]{43}$/.test(pt || "") ? pt : null });
    }
    /* ninefix47-B: 出站名字/公會名剝走 bidi 控制字元（舊存檔/legacy key 都覆蓋）。 */
    if (obj && (typeof obj.name === "string" || typeof obj.guildName === "string")) {
      obj = Object.assign({}, obj);
      if (typeof obj.name === "string") obj.name = obj.name.replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "");
      if (typeof obj.guildName === "string") obj.guildName = obj.guildName.replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "");
    }
    /* Guest 隊列 token 自動帶返（頁面唔使逐個改）；已帶就唔覆蓋。 */
    if (obj && !obj.guestQueueToken &&
        (obj.type === "queue_join" || obj.type === "queue_status" ||
         obj.type === "queue_leave" || obj.type === "presence_hello")) {
      var gt = guestQueueToken();
      if (gt) obj = Object.assign({}, obj, { guestQueueToken: gt });
    }
    /* ninefix70-B: equipped effect sent on room/queue/presence/reconnect
       (server allowlists 8 names, junk -> null); reconnect carries current name */
    if (obj && ["create_room","join_room","quick_match","queue_join","presence_hello","reconnect","spectate_room"].indexOf(obj.type) !== -1 && !("effect" in obj)) {
      var fx70 = null;
      try { fx70 = localStorage.getItem("hk-equipped-effect") || null; } catch (e) {}
      obj = Object.assign({}, obj, { effect: fx70 });
    }
    /* hk-next: outfit/pet slug sync (server allowlists) */
    if (obj && ["create_room","join_room","quick_match","queue_join","presence_hello","reconnect","spectate_room"].indexOf(obj.type) !== -1 && !("outfit" in obj)) {
      var CH={"預設造型":"ajie","阿傑":"ajie","血月伯爵":"char10-01","星辰占卜師":"char10-02","霓虹夜行者":"char10-03","緋紅女武神":"char10-04","銀翼審判官":"char10-05","翡翠蝶姬":"char10-06","幽藍魔導士":"char10-07","黑玫瑰大小姐":"char10-08","機械狼獵手":"char10-09","月見巫女":"char10-10"};
      var PT={"月影狼寶":"moonwolf","血月狼皇":"bloodmoon-king","幻夜獨角":"unicorn","血月蝙仔":"bat","占星貓頭鷹":"owl","女巫黑貓":"blackcat","翡翠小鹿":"deer","黃金幼獅":"lion","幽靈小狐":"fox","機械狼崽":"mechwolf","蜜絨絨":"bee","聖光白鴿":"dove","熊貓":"panda","企鵝":"penguin","暗影烏鴉":"crow","月餅兔寶":"moonrabbit","熊啤啤":"bear","招財柴犬":"shiba"};
      var on="",pn=""; try{on=localStorage.getItem("hk-equipped")||"";pn=localStorage.getItem("hk-equipped-pet")||"";}catch(e){}
      obj = Object.assign({}, obj, { outfit: Object.prototype.hasOwnProperty.call(CH,on)?CH[on]:"ajie",
        pet: Object.prototype.hasOwnProperty.call(PT,pn)?PT[pn]:null });
    }
    if (obj && obj.type === "reconnect" && !obj.name) {
      var nm70 = "";
      try { nm70 = (JSON.parse(localStorage.getItem("hk-profile") || "{}").name) || localStorage.getItem("hk-player-name") || ""; } catch (e) {}
      if (nm70) obj = Object.assign({}, obj, { name: nm70 });
    }
    try { ws.send(JSON.stringify(obj)); } catch (e) { return false; } /* ninefix57-C */
    return true;
  }
  function savedRoom() { /* ninefix57-B+C: code/token 只認非空字串 */
    try {
      var v = JSON.parse(localStorage.getItem("hk-server-room") || "null");
      if (!v || typeof v !== "object" || Array.isArray(v) ||
          typeof v.code !== "string" || !v.code ||
          typeof v.token !== "string" || !v.token) return null;
      return v;
    } catch (e) { return null; }
  }
  function cancelReconnectTimer() {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  }
  /* 斷線排重連：退避封頂 + 上限次數，唔無限狂連 */
  function scheduleReconnect() {
    if (!wantConnected || reconnectTimer) return;
    if (reconnectAttempts >= RECONNECT_MAX) {
      state = "offline";
      emit({ type: "status", status: state, reconnectFailed: true,
        attempt: reconnectAttempts, maxAttempts: RECONNECT_MAX });
      return;
    }
    var base = RECONNECT_DELAYS[Math.min(reconnectAttempts, RECONNECT_DELAYS.length - 1)];
    var delay = base + Math.floor(Math.random() * 500); // jitter 防齊齊撞 server
    reconnectAttempts++;
    state = "reconnecting";
    emit({ type: "status", status: state, attempt: reconnectAttempts,
      maxAttempts: RECONNECT_MAX, delayMs: delay });
    reconnectTimer = setTimeout(function () {
      reconnectTimer = null;
      if (!wantConnected) return;
      connectInternal(lastUrl, lastTimeoutMs, true);
    }, delay);
  }
  /* 重連成功後自動 rejoin：用現有 reconnect token / spectate 機制，
     server 回 room_joined + room_state 恢復座位同階段。 */
  function autoRejoin() {
    if (!everOnline) return false;
    if (desiredSpectate && desiredSpectate.code) {
      return send({ type: "spectate_room", code: desiredSpectate.code,
        name: desiredSpectate.name, password: desiredSpectate.password || null });
    }
    /* ninefix47: 只 rejoin 本頁明確入過／reconnect() 過嘅房。
       以前 fallback 用 localStorage 舊房記錄：開新房／跟房未入到就斷線，
       或者喺好友／公會等 presence 頁斷線重連，都會靜靜雞入返舊房。
       明確 rejoin 唔受影響（reconnect() 會 set desiredRoom）。 */
    var target = desiredRoom;
    if (target && target.code && target.token) {
      desiredRoom = target;
      return send({ type: "reconnect", code: target.code, token: target.token,
        authToken: authToken() });
    }
    /* 排緊隊斷線：重連後認領（server 重啟 = dormant 認領返；
       普通斷線 = server 已取消，queue_counts 會同步 queue_left）。 */
    if (wasQueued) {
      pendingQueueReclaim = true;
      return send({ type: "queue_status", authToken: authToken() });
    }
    return false;
  }
  function connectInternal(url, timeoutMs, isRetry) {
    if (state === "online" && ws && ws.readyState === 1) return Promise.resolve(true);
    if ((state === "connecting" || state === "reconnecting") && connectPromise) return connectPromise;
    var target = normalizeWs(url) || serverUrl();
    if (!target || typeof WebSocket === "undefined") {
      state = "offline";
      emit({ type: "status", status: state });
      return Promise.resolve(false);
    }
    lastUrl = target; lastTimeoutMs = timeoutMs || 8000;
    credentialOk = trustedCredentialHost(target); /* ninefix57-C */
    if (!isRetry) state = "connecting";
    emit({ type: "status", status: state, attempt: reconnectAttempts,
      maxAttempts: RECONNECT_MAX });
    var mySeq = ++socketSeq;
    connectPromise = new Promise(function (resolve) {
      var settled = false;
      var sock = null; /* ninefix57-C: timeout 只關自己條 socket，唔誤關新連接 */
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        try { sock && sock.close(); } catch (e) {}
        resolve(false);
        if (mySeq === socketSeq) scheduleReconnect();
      }, timeoutMs || 8000); /* ninefix7: 同 real-room/invite-presence 嘅 8000 一致；
         舊 2500 喺 Render 冷啟動/慢網絡會過早判 offline 顯示本機 Bot 房 */
      try { ws = new WebSocket(target); } catch (e) {
        clearTimeout(timer); resolve(false);
        if (mySeq === socketSeq) scheduleReconnect();
        return;
      }
      sock = ws;
      sock.onopen = function () {
        if (mySeq !== socketSeq) { try { sock.close(); } catch (e) {} return; }
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        var wasRetry = isRetry || reconnectAttempts > 0;
        var attemptsUsed = reconnectAttempts;
        reconnectAttempts = 0;
        cancelReconnectTimer();
        state = "online";
        var rejoined = wasRetry ? autoRejoin() : false;
        everOnline = true;
        emit({ type: "status", status: state, reconnected: wasRetry,
          attempt: attemptsUsed, autoRejoined: rejoined });
        if (wasRetry) emit({ type: "reconnected", autoRejoined: rejoined,
          attempt: attemptsUsed });
        resolve(true);
      };
      sock.onerror = function () {
        if (mySeq !== socketSeq || settled) return;
        settled = true;
        clearTimeout(timer);
        try { sock.close(); } catch (e) {} /* ninefix57-C: 唔留 zombie socket 之後先 open */
        resolve(false);
        scheduleReconnect();
      };
      sock.onclose = function () {
        if (mySeq !== socketSeq) return;
        var was = state;
        if (was === "online" || was === "connecting" || was === "reconnecting") {
          if (wantConnected) scheduleReconnect();
          else { state = "offline"; emit({ type: "status", status: state }); }
        }
      };
      sock.onmessage = function (m) {
        if (mySeq !== socketSeq) return; /* ninefix57-C: 舊 socket 訊息唔好改新連接狀態 */
        var ev;
        try { ev = JSON.parse(m.data); } catch (e) { return; }
        if (!ev || typeof ev !== "object" || Array.isArray(ev)) return; /* ninefix47 + ninefix57-B: 陣列都唔收 */
        if (ev.type === "welcome") { /* ninefix57-C */
          var wIce = sanitizeIce57(ev.iceServers); if (wIce) iceServers = wIce;
          if (Array.isArray(ev.boards)) boards = ev.boards.filter(function (b) {
            return typeof b === "string"; }).slice(0, 200); /* ninefix57-B+C */
        }
        if (ev.type === "room_joined" || ev.type === "ice_servers") {
          var rIce = sanitizeIce57(ev.iceServers); if (rIce) iceServers = rIce;
        }
        if (ev.type === "room_joined") { /* ninefix57-B+C: 型別閘，錯型唔入 room/desiredRoom/存檔 */
          room = { code: typeof ev.code === "string" && ev.code && ev.code.length <= 64 ? ev.code : null,
            seat: Number.isInteger(ev.seat) && ev.seat >= 0 && ev.seat <= 12 ? ev.seat : null,
            token: typeof ev.token === "string" && ev.token && ev.token.length <= 512 ? ev.token : null,
            host: ev.host === true,
            board: typeof ev.board === "string" ? ev.board : null };
          ev.code = room.code; ev.token = room.token;
          if (!ev.spectator && ev.code && ev.token) {
            desiredRoom = { code: ev.code, token: ev.token };
            try { localStorage.setItem("hk-server-room", JSON.stringify(room)); } catch (e) {}
          }
        }
        if (ev.type === "presence_ok" && credentialOk &&
            typeof ev.presenceToken === "string" &&
            /^pt_[A-Za-z0-9_-]{43}$/.test(ev.presenceToken)) {
          /* ninefix64-D: 存 server 發嘅 presence token（綁 playerId，
             唔上雲、唔去陌生 host）。 */
          try { localStorage.setItem("hk-presence-token",
            ev.presenceToken); } catch (e) {}
        }
        if (ev.type === "kicked") { desiredRoom = null; desiredSpectate = null; }
        if (ev.type === "room_state") lastState = ev;
        if (ev.type === "queue_state") {
          wasQueued = true; pendingQueueReclaim = false;
          if (credentialOk && cleanToken(ev.guestQueueToken) && /* ninefix57-B+C */
              ev.guestQueueToken.length >= 8 && ev.guestQueueToken.length <= 512) {
            try { localStorage.setItem("hk-guest-queue-token",
              ev.guestQueueToken); } catch (e) {}
          } /* ninefix57-C: 錯型 token 唔存成 "[object Object]" 永久污染 */
        } else if (ev.type === "queue_left" ||
            ev.type === "queue_timeout" ||
            ev.type === "queue_cancelled" ||
            ev.type === "queue_matched") {
          wasQueued = false; pendingQueueReclaim = false;
        }
        emit(ev);
        if (ev.type === "queue_counts" && pendingQueueReclaim) {
          /* 認領唔到：排隊已取消，同步頁面唔好再顯示排緊。 */
          pendingQueueReclaim = false; wasQueued = false;
          emit({ type: "queue_left", reason: "disconnect",
            counts: ev.counts || null });
        }
      };
    });
    connectPromise.then(function () { connectPromise = null; });
    return connectPromise;
  }
  function connect(url, timeoutMs) {
    wantConnected = true;
    if (state === "online" && ws && ws.readyState === 1) return Promise.resolve(true);
    /* 用戶／頁面主動再 connect：取消等緊嘅退避，即刻試，次數重新計 */
    if (reconnectTimer) { cancelReconnectTimer(); reconnectAttempts = 0; }
    return connectInternal(url, timeoutMs, false);
  }
  /* 網絡返嚟／切返前景：唔使等退避完，即刻試一次（次數唔重置） */
  function retryNow() {
    if (!wantConnected || state === "online" || state === "connecting") return;
    if (!reconnectTimer) return;
    cancelReconnectTimer();
    connectInternal(lastUrl, lastTimeoutMs, true);
  }
  try {
    window.addEventListener("online", retryNow);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) retryNow();
    });
  } catch (e) {}
  window.HKServer = {
    connect: connect,
    status: function () { return state; },
    isOnline: function () { return state === "online"; },
    label: function () {
      if (state === "online") return "伺服器已連接（真人多人房可用）";
      if (state === "connecting") return "連接伺服器中…";
      if (state === "reconnecting") return "斷線，自動重連中…";
      return "連唔到伺服器 · 本機 Bot 房（唔係真人房）";
    },
    reconnectInfo: function () {
      return { status: state, attempt: reconnectAttempts,
        maxAttempts: RECONNECT_MAX, wantConnected: wantConnected,
        hasRoom: !!(desiredRoom && desiredRoom.code),
        wasQueued: wasQueued,
        hasGuestQueueToken: !!guestQueueToken(),
        spectating: !!(desiredSpectate && desiredSpectate.code) };
    },
    url: serverUrl,
    iceServers: function () { return iceServers; },
    room: function () { return room; },
    lastState: function () { return lastState; },
    boards: function () { return Array.isArray(boards) ? boards.slice() : []; }, /* ninefix57-C */
    onEvent: function (fn) {
      listeners.push(fn);
      return function () { listeners = listeners.filter(function (f) { return f !== fn; }); };
    },
    /* opts: {public:boolean, password:"1234"}；有密碼必定私房（server 再強制） */
    createRoom: function (board, name, avatar, opts) {
      opts = opts || {};
      return send({ type: "create_room", board: board, name: name, avatar: avatar || null,
        public: !opts.password && opts.public === true,
        password: opts.password || null, authToken: authToken() });
    },
    joinRoom: function (code, name, avatar, password) {
      return send({ type: "join_room", code: code, name: name, avatar: avatar || null,
        password: password || null, authToken: authToken() });
    },
    reconnect: function (code, token) {
      var s = savedRoom();
      var c = code || (s && s.code), t = token || (s && s.token);
      if (c && t) desiredRoom = { code: c, token: t };
      return send({ type: "reconnect", code: c, token: t,
        authToken: authToken() });
    },
    quickMatch: function (board, name, avatar) { return send({ type: "quick_match", board: board, name: name, avatar: avatar || null, authToken: authToken() }); },
    hostMute: function (seat, muted) { return send({ type: "host_mute", seat: seat, muted: muted !== false }); },
    hostSpeechNext: function () { return send({ type: "host_speech_next" }); },
    spectate: function (code, name, password) {
      desiredSpectate = { code: code, name: name, password: password || null };
      return send({ type: "spectate_room", code: code, name: name, password: password || null });
    },
    wolfChat: function (text) { return send({ type: "wolf_chat", text: text }); },
    presenceHello: function (info) { return send(Object.assign({}, info || {}, { type: "presence_hello", authToken: authToken() })); },
    inviteDirectory: function (friendIds, guildId) {
      return send({ type: "invite_directory", friendIds: friendIds || [], guildId: guildId || null }); },
    roomInvite: function (toPlayerId) { return send({ type: "room_invite", toPlayerId: toPlayerId }); },
    inviteDecline: function (toPlayerId) { return send({ type: "invite_decline", toPlayerId: toPlayerId }); },
    guildChatHistory: function () { return send({ type: "guild_chat_history" }); },
    guildChat: function (text) { return send({ type: "guild_chat", text: text }); },
    chatDirectory: function () { return send({ type: "chat_directory" }); },
    chatHistory: function (toPlayerId) { return send({ type: "chat_history", toPlayerId: toPlayerId }); },
    playerChat: function (toPlayerId, text, toName, toAvatar) {
      return send({ type: "player_chat", toPlayerId: toPlayerId, text: text,
        toName: toName || null, toAvatar: toAvatar || null }); },
    ready: function (ready) { return send({ type: "ready", ready: ready !== false }); },
    dodgeRole: function (role) { return send({ type: "dodge_role", role: role || null }); },
    start: function () { return send({ type: "start" }); },
    nightAction: function (action) { return send({ type: "night_action", action: action }); },
    action: function (action) { return send({ type: "night_action", action: action }); },
    speechDone: function () { return send({ type: "speech_done" }); },
    vote: function (target) { return send({ type: "vote", target: target }); },
    chat: function (text) { return send({ type: "chat", text: text }); },
    voiceSignal: function (kind, toSeat, data, extra) {
      var msg = { type: "voice", kind: kind, toSeat: toSeat, data: data || null };
      if (extra) for (var k in extra) /* ninefix57-C */
        if (k !== "__proto__" && k !== "constructor" && k !== "prototype") msg[k] = extra[k];
      return send(msg);
    },
    leave: function () {
      var ok = send({ type: "leave" });
      desiredRoom = null; desiredSpectate = null; room = null;
      wantConnected = false; cancelReconnectTimer(); reconnectAttempts = 0;
      return ok;
    },
    disconnect: function () {
      wantConnected = false; cancelReconnectTimer(); reconnectAttempts = 0;
      socketSeq++;
      try { ws && ws.close(); } catch (e) {}
      state = "offline";
      emit({ type: "status", status: state });
    },
    _send: send
  };
})();
