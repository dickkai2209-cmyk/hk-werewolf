/* HK狼人殺 — multiplayer server client (Group A).
   window.HKServer: connect / createRoom / joinRoom / reconnect / ready /
   start / nightAction / speechDone / vote / chat / voiceSignal / onEvent.
   Server URL resolution: ?server= > localStorage hk-server-url >
   same-origin /ws (when served over http/https) > none.
   狀態講法全站一致：connecting=「連接伺服器中…」、
   online=「伺服器已連接（真人多人房可用）」、
   offline=「連唔到伺服器 · 本機 Bot 房（唔係真人房）」。 */
(function () {
  "use strict";
  var ws = null;
  var state = "offline"; // offline|connecting|online
  var listeners = [];
  var iceServers = [{ urls: "stun:stun.l.google.com:19302" }];
  var room = null; // {code, seat, token, host, board}
  var lastState = null;
  var boards = [];
  var connectPromise = null;

  function normalizeWs(u) {
    if (!u) return u;
    try {
      var url = new URL(u, location.href);
      if (url.protocol === "http:") url.protocol = "ws:";
      else if (url.protocol === "https:") url.protocol = "wss:";
      if (!url.pathname || url.pathname === "/") url.pathname = "/ws";
      return url.toString();
    } catch (e) { return u; }
  }
  function serverUrl() {
    try {
      var q = new URLSearchParams(location.search).get("server");
      if (q) return normalizeWs(q);
      var saved = localStorage.getItem("hk-server-url");
      if (saved) return normalizeWs(saved);
    } catch (e) {}
    if (/^https?:$/.test(location.protocol) &&
        /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
      return (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws";
    }
    // Production: pages live on GitHub Pages, game server on Render.
    return "wss://hk-werewolf-server.onrender.com/ws";
  }
  function emit(ev) {
    listeners.slice().forEach(function (fn) { try { fn(ev); } catch (e) {} });
    try { window.dispatchEvent(new CustomEvent("hk-server", { detail: ev })); } catch (e) {}
  }
  /* Registered-account token (cloud-save login) binds the room seat
     to the account for server match_records/ranking. Guest/absent
     token = unrecorded; the token is only sent to the game server. */
  function authToken() {
    try { return localStorage.getItem("hk-auth-token") || null; }
    catch (e) { return null; }
  }
  function send(obj) {
    if (!ws || ws.readyState !== 1) return false;
    ws.send(JSON.stringify(obj));
    return true;
  }
  function connect(url, timeoutMs) {
    if (state === "online" && ws && ws.readyState === 1) return Promise.resolve(true);
    if (state === "connecting" && connectPromise) return connectPromise;
    var target = normalizeWs(url || serverUrl());
    if (!target || typeof WebSocket === "undefined") {
      state = "offline";
      emit({ type: "status", status: state });
      return Promise.resolve(false);
    }
    state = "connecting";
    emit({ type: "status", status: state });
    connectPromise = new Promise(function (resolve) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        state = "offline";
        try { ws && ws.close(); } catch (e) {}
        emit({ type: "status", status: state });
        resolve(false);
      }, timeoutMs || 8000); /* ninefix7: 同 real-room/invite-presence 嘅 8000 一致；
         舊 2500 喺 Render 冷啟動/慢網絡會過早判 offline 顯示本機 Bot 房 */
      try { ws = new WebSocket(target); } catch (e) {
        clearTimeout(timer); state = "offline"; resolve(false); return;
      }
      ws.onopen = function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        state = "online";
        emit({ type: "status", status: state });
        resolve(true);
      };
      ws.onerror = function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        state = "offline";
        emit({ type: "status", status: state });
        resolve(false);
      };
      ws.onclose = function () {
        var was = state;
        state = "offline";
        if (was === "online") emit({ type: "status", status: state });
      };
      ws.onmessage = function (m) {
        var ev;
        try { ev = JSON.parse(m.data); } catch (e) { return; }
        if (ev.type === "welcome") { if (ev.iceServers) iceServers = ev.iceServers; if (ev.boards) boards = ev.boards; }
        if ((ev.type === "room_joined" || ev.type === "ice_servers") && ev.iceServers) iceServers = ev.iceServers;
        if (ev.type === "room_joined") {
          room = { code: ev.code, seat: ev.seat, token: ev.token, host: ev.host, board: ev.board };
          try { localStorage.setItem("hk-server-room", JSON.stringify(room)); } catch (e) {}
        }
        if (ev.type === "room_state") lastState = ev;
        emit(ev);
      };
    });
    connectPromise.then(function () { connectPromise = null; });
    return connectPromise;
  }
  function savedRoom() {
    try { return JSON.parse(localStorage.getItem("hk-server-room") || "null"); }
    catch (e) { return null; }
  }
  window.HKServer = {
    connect: connect,
    status: function () { return state; },
    isOnline: function () { return state === "online"; },
    label: function () {
      if (state === "online") return "伺服器已連接（真人多人房可用）";
      if (state === "connecting") return "連接伺服器中…";
      return "連唔到伺服器 · 本機 Bot 房（唔係真人房）";
    },
    url: serverUrl,
    iceServers: function () { return iceServers; },
    room: function () { return room; },
    lastState: function () { return lastState; },
    boards: function () { return boards.slice(); },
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
      return send({ type: "reconnect", code: code || (s && s.code), token: token || (s && s.token),
        authToken: authToken() });
    },
    quickMatch: function (board, name, avatar) { return send({ type: "quick_match", board: board, name: name, avatar: avatar || null, authToken: authToken() }); },
    hostMute: function (seat, muted) { return send({ type: "host_mute", seat: seat, muted: muted !== false }); },
    hostSpeechNext: function () { return send({ type: "host_speech_next" }); },
    spectate: function (code, name, password) {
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
      if (extra) for (var k in extra) msg[k] = extra[k];
      return send(msg);
    },
    leave: function () { return send({ type: "leave" }); },
    disconnect: function () { try { ws && ws.close(); } catch (e) {} state = "offline"; },
    _send: send
  };
})();
