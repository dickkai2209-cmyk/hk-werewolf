/* HK狼人殺 — friends/guilds real API client (batch 4B).
 * Talks to server/src/social.js with the existing account token
 * (hk-auth-token, same as cloud-save.js). Server base resolution
 * matches commercial.js reports: ?server= > localStorage
 * hk-server-url (http or ws URL) > production Render server.
 * No demo data here: callers render honest empty/login states. */
(function () {
  "use strict";
  if (window.HKSocial) return;

  function apiBase() {
    var v = null;
    try {
      v = new URLSearchParams(location.search).get("server") ||
        localStorage.getItem("hk-server-url");
    } catch (e) {}
    if (v) {
      var m = /^(?:https?|wss?):\/\/([^\/]+)/.exec(String(v).trim());
      if (m) return (/^https:|^wss:/.test(v) ? "https://" : "http://") + m[1];
    }
    if (/^https?:$/.test(location.protocol) &&
        /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
      return location.origin;
    }
    return "https://hk-werewolf-server.onrender.com";
  }
  function token() {
    try { return localStorage.getItem("hk-auth-token") || null; }
    catch (e) { return null; }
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
          if (!res.ok) {
            var err = new Error(json.message || ("HTTP " + res.status));
            err.status = res.status;
            err.code = json.error;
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
  };
  function errorText(err) {
    if (err && err.code && ERROR_TEXT[err.code]) return ERROR_TEXT[err.code];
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
    guilds: function (q) {
      return request("GET", "/api/guilds?limit=50" +
        (q ? "&q=" + encodeURIComponent(q) : ""));
    },
    guild: function (id) {
      return request("GET", "/api/guilds/" + encodeURIComponent(id));
    },
    createGuild: function (name) {
      return request("POST", "/api/guilds", { name: name });
    },
    joinGuild: function (id) {
      return request("POST",
        "/api/guilds/" + encodeURIComponent(id) + "/join", {});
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
