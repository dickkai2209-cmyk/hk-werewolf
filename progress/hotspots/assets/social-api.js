/* HK狼人殺 — friends/guilds real API client (batch 4B).
 * Talks to server/src/social.js with the existing account token
 * (hk-auth-token, same as cloud-save.js). Server base resolution
 * matches commercial.js reports: ?server= > localStorage
 * hk-server-url (http or ws URL) > production Render server.
 * No demo data here: callers render honest empty/login states. */
(function () {
  "use strict";
  if (window.HKSocial) return;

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
  function apiBase() {
    try {
      var q = safeServerOrigin(new URLSearchParams(location.search).get("server"));
      if (q) return q;
      var saved = safeServerOrigin(localStorage.getItem("hk-server-url"));
      if (saved) return saved;
    } catch (e) {}
    if (/^https?:$/.test(location.protocol) &&
        /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
      return location.origin;
    }
    return "https://hk-werewolf-server.onrender.com";
  }
  function token() { /* ninefix57-B: 毒值 token 當未登入，唔好帶 [object Object] 出街 */
    try {
      var t = localStorage.getItem("hk-auth-token");
      if (!t || t === "[object Object]" || t === "undefined" || t === "null" ||
          t.length > 4096 || /[\s\u0000-\u001F\u007F]/.test(t)) return null;
      return t;
    } catch (e) { return null; }
  }
  function request(method, path, body) {
    var headers = { "Content-Type": "application/json" };
    var t = token();
    if (t) headers.Authorization = "Bearer " + t;
    return fetch(apiBase() + path, {
      method: method,
      headers: headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(function (res) {
      return res.json().catch(function () { return {}; })
        .then(function (json) {
          /* ninefix57-B: 回應只收 plain object；null/字串/陣列唔好令 caller 讀 .status 死（實證） */
          if (!json || typeof json !== "object" || Array.isArray(json)) json = {};
          if (!res.ok) {
            var err = new Error(typeof json.message === "string" && json.message
              ? json.message : ("HTTP " + res.status));
            err.status = res.status;
            err.code = typeof json.error === "string" ? json.error : null;
            err.body = json;
            throw err;
          }
          return json;
        });
    });
  }
  var ERROR_TEXT = {
    unauthorized: "要登入註冊帳號先用到呢個功能。",
    guest_not_allowed: "遊客帳號用唔到，要登入註冊帳號先用到。",
    cannot_add_self: "唔可以加自己做好友。",
    user_not_found: "搵唔到呢位註冊玩家，檢查暱稱或玩家 ID。",
    ambiguous_name: "有幾位玩家同名，請改用玩家 ID 邀請。",
    already_friends: "已經係好友喇。",
    request_pending: "已經送出過申請，等對方接受。",
    request_not_found: "呢個好友申請已經唔存在，請重新整理。",
    friend_not_found: "對方已經唔係你好友。",
    invalid_guild_name: "公會名要 2–16 個字。",
    guild_name_taken: "已有同名公會，改個名再試。",
    already_in_guild: "你已經有公會（一人一會），要先退出而家嗰個。",
    guild_not_found: "搵唔到呢個公會，請重新整理。",
    not_in_guild: "你唔係呢個公會嘅成員。",
    owner_only: "只有會長先做到呢個操作。",
    owner_must_transfer_or_dissolve: "會長要先轉讓會長，或者解散公會，先可以退出。",
    member_not_found: "對方唔係呢個公會嘅成員。",
    rate_limited: "操作太頻密，稍等一陣再試。",
    social_unavailable: "伺服器社交功能暫時未開通。",
    not_friends: "要先成為好友先邀請到入房。",
    bad_room_code: "房號要係 6 位真人房號。",
    room_not_found: "搵唔到呢間房，可能已經散咗。",
    game_started: "呢局已經開咗，入唔到。",
    room_full: "呢間房已經滿人。",
    not_in_room: "要先開房／入房，先邀請到好友。",
    already_in_room: "對方已經喺呢間房入面。",
    invite_not_found: "呢個邀請已經唔存在，請重新整理。",
    invite_expired: "邀請已經過期，請朋友再邀請一次。",
    room_gone: "呢間房已經散咗。",
    rooms_unavailable: "伺服器房間功能暫時未開通。",
    invalid_guild_profile: "簡介／公告太長，縮短再試。",
    nothing_to_update: "未有改動。",
    application_pending: "已經申請咗，等會長審核。",
    application_not_found: "呢個申請已經處理咗，請重新整理。",
    applicant_only: "只有申請者先取消到呢個申請。",
    invalid_application_message: "申請留言太長，縮短再試。",
    guild_full: "公會已經滿人（到咗成員上限）。",
    member_limit_below_count: "成員上限唔可以低過而家成員數。",
    password_required_for_invite: "呢間係密碼私房：邀請時要填埋 4 位房間密碼，好友先入到。",
    wrong_room_password: "房間密碼唔啱，檢查再邀請。",
    match_not_found: "搵唔到呢局回放（可能唔係你打嘅局）。",
    history_unavailable: "伺服器對局記錄暫時未開通。",
    bad_season: "賽季格式唔啱。",
  };
  function errorText(err) {
    if (err && err.code && Object.prototype.hasOwnProperty.call(ERROR_TEXT, err.code)) return ERROR_TEXT[err.code]; /* ninefix57-B: code 原型名唔好回 function */
    if (err && err.status) return "伺服器回應錯誤（" + err.status + "），稍後再試。";
    return "未連到伺服器，稍後再試。";
  }

  window.HKSocial = {
    apiBase: apiBase,
    hasToken: function () { return !!token(); },
    request: request,
    errorText: errorText,
    friends: function () { return request("GET", "/api/friends"); },
    sendFriendRequest: function (target) {
      return request("POST", "/api/friends/requests", { target: target });
    },
    acceptFriendRequest: function (id) {
      return request("POST",
        "/api/friends/requests/" + encodeURIComponent(id) + "/accept", {});
    },
    declineFriendRequest: function (id) {
      return request("POST",
        "/api/friends/requests/" + encodeURIComponent(id) + "/decline", {});
    },
    cancelFriendRequest: function (id) {
      return request("DELETE",
        "/api/friends/requests/" + encodeURIComponent(id));
    },
    removeFriend: function (userId) {
      return request("DELETE", "/api/friends/" + encodeURIComponent(userId));
    },
    /* Batch 5C room invites: inviter must hold a seat in the room;
       invite expires server-side (default 5 min). */
    /* Password rooms: pass the 4-digit password; server verifies it
       and returns it only to the invitee on accept (autofill). */
    inviteFriendToRoom: function (userId, code, password) {
      var body = { code: code };
      if (password) body.password = password;
      return request("POST",
        "/api/friends/" + encodeURIComponent(userId) + "/room-invite",
        body);
    },
    roomInvites: function () {
      return request("GET", "/api/friends/room-invites");
    },
    acceptRoomInvite: function (id) {
      return request("POST",
        "/api/friends/room-invites/" + encodeURIComponent(id) + "/accept",
        {});
    },
    declineRoomInvite: function (id) {
      return request("POST",
        "/api/friends/room-invites/" + encodeURIComponent(id) + "/decline",
        {});
    },
    /* Real per-board queue counts (quick-match queue joins over WS
       queue_join; see friends.html panel / rooms.js protocol). */
    matchmakingQueues: function () {
      return request("GET", "/api/matchmaking/queues");
    },
    /* Batch 6C: season ranking + replay history (server records). */
    ranking: function (season) {
      return request("GET", "/api/ranking?limit=50&season=" +
        encodeURIComponent(season || "all"));
    },
    matchHistory: function (limit) {
      return request("GET", "/api/matches/history?limit=" +
        (Number(limit) > 0 ? Math.floor(Number(limit)) : 20));
    },
    matchDetail: function (matchId) {
      return request("GET",
        "/api/matches/" + encodeURIComponent(matchId));
    },
    guilds: function (q) {
      return request("GET", "/api/guilds?limit=50" +
        (q ? "&q=" + encodeURIComponent(q) : ""));
    },
    guild: function (id) {
      return request("GET", "/api/guilds/" + encodeURIComponent(id));
    },
    createGuild: function (name, opts) {
      return request("POST", "/api/guilds",
        Object.assign({ name: name }, opts || {}));
    },
    updateGuild: function (id, patch) {
      return request("PATCH",
        "/api/guilds/" + encodeURIComponent(id), patch || {});
    },
    joinGuild: function (id, message) {
      return request("POST",
        "/api/guilds/" + encodeURIComponent(id) + "/join",
        message ? { message: message } : {});
    },
    guildApplications: function (id) {
      return request("GET",
        "/api/guilds/" + encodeURIComponent(id) + "/applications");
    },
    approveGuildApplication: function (id, appId) {
      return request("POST", "/api/guilds/" + encodeURIComponent(id) +
        "/applications/" + encodeURIComponent(appId) + "/approve", {});
    },
    rejectGuildApplication: function (id, appId) {
      return request("POST", "/api/guilds/" + encodeURIComponent(id) +
        "/applications/" + encodeURIComponent(appId) + "/reject", {});
    },
    cancelGuildApplication: function (id, appId) {
      return request("DELETE", "/api/guilds/" + encodeURIComponent(id) +
        "/applications/" + encodeURIComponent(appId));
    },
    leaveGuild: function (id) {
      return request("POST",
        "/api/guilds/" + encodeURIComponent(id) + "/leave", {});
    },
    transferGuild: function (id, targetId) {
      return request("POST",
        "/api/guilds/" + encodeURIComponent(id) + "/transfer",
        { targetId: targetId });
    },
    dissolveGuild: function (id) {
      return request("DELETE", "/api/guilds/" + encodeURIComponent(id));
    },
  };
})();
