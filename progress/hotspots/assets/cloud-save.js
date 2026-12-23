/* HK Werewolf cloud save client (Group B). Loaded site-wide by the
 * avatar-apply.js hook; harmless when logged out or when the API is
 * unreachable (file://, static preview) — it only talks to the server
 * when a token exists or an auth method is called explicitly.
 *
 * window.HKCloud:
 *   status() -> {loggedIn, version, lastSyncAt, syncing, pending, lastError}
 *   register(email,password,name?) / login(email,password) /
 *   guest(name?) / upgrade(email,password,name?) -> {token,user}
 *        On success the token is stored (hk-auth-token) and local progress
 *        is MERGED with the account save (union; balances take max; fresh
 *        defaults never clobber server progress — see server/src/save.js),
 *        then the merged result is applied locally.
 *   me() / logout() / deleteAccount()
 *   collect() -> {"hk-*": value} syncable keys only
 *   apply(data) replace local syncable keys with data, repaint topbar
 *   push() PUT with baseVersion; on 409 automatically merges once
 *   pull() GET; applies server save (returns {empty:true} if none yet)
 *   merge() POST /api/save/merge with collect(), applies the result
 *   syncNow() first sync uploads local (merge); later: pull if the server
 *        version moved, otherwise push.
 * Auto-sync: when logged in, writes to syncable hk-* keys (this tab via a
 * localStorage wrapper, other tabs via the storage event) schedule a
 * debounced push (2s); a flush is attempted on page hide (keepalive).
 *
 * Never synced: hk-tester, hk-tester-optout, *-tester (tester state),
 * tester backups, hk-auth-token, hk-admin-key (admin credential),
 * hk-guest-queue-token (guest queue credential),
 * hk-room-join-pw (room password; sessionStorage today, excluded as
 * defence-in-depth), hk-server-room (room rejoin token — credential),
 * hk-account / hk-account-name / hk-guest / hk-guest-id (identity of
 * whoever is logged in on THIS device; syncing it contaminates the
 * next account), hk-server-url / hk-ui-lang / hk-judge-lang /
 * hk-settings / hk-terms-agreed (device preferences, same keep-list
 * as delete-account in settings.html), hk-cloud-* (sync metadata:
 * hk-cloud-meta {version,lastSyncAt}). While the test build is open to
 * everyone, collect() sends the pre-tester backups for owned items and
 * titles instead of the seeded all-owned lists, so test access does not
 * permanently grant account inventory.
 * API base: window.HK_API_BASE || "" (same origin).
 */
(function () {
  if (window.HKCloud) return;
  var TOKEN_KEY = "hk-auth-token";
  var META_KEY = "hk-cloud-meta";
  var applying = false;
  var syncing = false;
  var pending = false;
  var timer = null;
  var lastError = null;

  /* ninefix47-B: HK_API_BASE 再過安全閘（https 照用、http 只准本機、>512/帳密/
     query/hash 唔用行同源），就算其他頁 set 咗唔合規值都唔帶 token 出去。 */
  function apiBase() {
    var v = window.HK_API_BASE;
    if (!v || typeof v !== "string") return "";
    v = v.trim();
    if (!v || v.length > 512 || /[\s\u0000-\u001F\u007F]/.test(v)) return "";
    try {
      var u = new URL(v);
      var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
      if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) return "";
      if (u.username || u.password || u.search || u.hash) return "";
      return u.origin + u.pathname.replace(/[/]+$/, "");
    } catch (e) { return ""; }
  }
  function getToken() {
    try { var v = localStorage.getItem(TOKEN_KEY);
      /* ninefix55-B: 舊錯型毒值（[object Object]/undefined/null 字串）當無 token 並清走 */
      if (!v || v === "[object Object]" || v === "undefined" || v === "null") {
        if (v) localStorage.removeItem(TOKEN_KEY); return null; }
      return v; } catch (e) { return null; }
  }
  function setToken(t) {
    try {
      /* ninefix55-B: 只收非空字串 token；錯型清走，唔存 [object Object] 亦唔留舊帳號 token */
      if (typeof t === "string" && t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch (e) {}
  }
  function meta() {
    try { var m = JSON.parse(localStorage.getItem(META_KEY) || "{}");
      if (!m || typeof m !== "object" || Array.isArray(m)) return {};
      /* ninefix59-C: version 錯型（物件/字串）會原樣做 baseVersion 送上
         server、status() 亦回物件；統一消毒做非負整數，dirty/lastSyncAt 同步。 */
      var v = Math.floor(Number(m.version));
      m.version = (isFinite(v) && v > 0) ? v : 0;
      m.dirty = !!m.dirty;
      if (typeof m.lastSyncAt !== "string") m.lastSyncAt = null;
      return m; } /* ninefix55-B */
    catch (e) { return {}; }
  }
  function setMeta(patch) {
    var m = meta();
    for (var k in patch) m[k] = patch[k];
    try { localStorage.setItem(META_KEY, JSON.stringify(m)); } catch (e) {}
    return m;
  }
  function isSyncableKey(key) {
    if (!/^hk-[a-z0-9][a-z0-9-]*$/i.test(key)) return false;
    /* ninefix64-D: reserved-key compare is case-insensitive (an
       "HK-SERVER-ROOM" key used to collect/apply past the 48-B list)
       and the device presence identity + its token never sync. */
    key = key.toLowerCase();
    if (key === "hk-player-id" || key === "hk-server-role" ||
        key === "hk-presence-token") return false;
    if (key === "hk-tester" || key === "hk-tester-optout" || key === TOKEN_KEY) return false;
    if (key === "hk-admin-key" || key === "hk-guest-queue-token" || key === "hk-room-join-pw") return false;
    /* ninefix48-B: 房間重連 token／帳號身份／裝置偏好唔上雲（見檔頭）。
       hk-server-room 含 {code,seat,token}，之前會俾 collect() 帶上雲、
       apply() 喺另一部機／另一個帳號覆寫；hk-server-url 上雲更會令
       另一部機下次開頁將 auth token 送去嗰個位址。 */
    if (key === "hk-server-room" || key === "hk-account" || key === "hk-account-name" ||
        key === "hk-guest" || key === "hk-guest-id" || key === "hk-server-url" ||
        key === "hk-ui-lang" || key === "hk-judge-lang" || key === "hk-settings" ||
        key === "hk-terms-agreed") return false;
    if (key === "hk-owned-extra-backup" || key === "hk-titles-backup") return false;
    if (/-tester$/i.test(key)) return false;
    if (/^hk-cloud-/i.test(key)) return false;
    return true;
  }
  function collect() {
    var out = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        /* ninefix59-C: collect 之前無上限，單一毒值 3MB 照原樣上雲兼每次
           push 重送；同 apply 一致封頂 1M/值、500 key，超限 key 唔上雲
           （本機值保留，唔刪除）。 */
        if (k && isSyncableKey(k) && Object.keys(out).length < 500) {
          var v59 = localStorage.getItem(k);
          if (typeof v59 === "string" && v59.length <= 1000000) out[k] = v59;
        }
      }
      if (window.HK_TESTER) {
        var ownedBackup = localStorage.getItem("hk-owned-extra-backup");
        var titlesBackup = localStorage.getItem("hk-titles-backup");
        if (ownedBackup !== null && ownedBackup.length <= 1000000) out["hk-owned-extra"] = ownedBackup;
        if (titlesBackup !== null && titlesBackup.length <= 1000000) out["hk-titles"] = titlesBackup;
      }
    } catch (e) {}
    return out;
  }
  function apply(data) {
    /* ninefix48-B: 壞／空存檔唔可以清走本機進度。之前 apply({})／apply([])
       會刪晒所有 syncable key，null 值會存成字串 "null" 污染 profile。
       只接受 plain object 入面嘅字串值；無有效值就成個 no-op；
       寫入中途 throw（quota 等）就 rollback 返 apply 前快照。 */
    if (!data || typeof data !== "object" || Array.isArray(data)) return false;
    var clean = {}, invalid = {}, seen59 = 0;
    Object.keys(data).forEach(function (k) {
      var v = data[k];
      if (!isSyncableKey(k)) return;
      /* ninefix59-C: server/污染存檔 20000 key 會一次過寫爆 localStorage
         兼刪走不在名單嘅本機進度；封頂 500，超限當 invalid 保留本機。 */
      if (++seen59 > 500) { invalid[k] = 1; return; }
      if (typeof v === "string" && v.length <= 1000000) clean[k] = v;
      else invalid[k] = 1; /* 值壞咗嘅 key 保留本機值，唔當刪除 */
    });
    if (!Object.keys(clean).length) return false;
    applying = true;
    var snapshot = null;
    try {
      var testerOwned = window.HK_TESTER ? localStorage.getItem("hk-owned-extra") : null;
      var testerTitles = window.HK_TESTER ? localStorage.getItem("hk-titles") : null;
      var local = collect();
      snapshot = { local: local, owned: testerOwned, titles: testerTitles };
      Object.keys(local).forEach(function (k) {
        if (!(k in clean) && !(k in invalid)) localStorage.removeItem(k);
      });
      Object.keys(clean).forEach(function (k) { localStorage.setItem(k, clean[k]); });
      if (testerOwned !== null) localStorage.setItem("hk-owned-extra", testerOwned);
      if (testerTitles !== null) localStorage.setItem("hk-titles", testerTitles);
    } catch (e) {
      try {
        if (snapshot) {
          Object.keys(collect()).forEach(function (k) { localStorage.removeItem(k); });
          Object.keys(snapshot.local).forEach(function (k) {
            localStorage.setItem(k, snapshot.local[k]);
          });
          if (snapshot.owned !== null) localStorage.setItem("hk-owned-extra", snapshot.owned);
          if (snapshot.titles !== null) localStorage.setItem("hk-titles", snapshot.titles);
        }
      } catch (e2) {}
      applying = false;
      return false;
    }
    applying = false;
    try {
      if (window.HKAvatar && HKAvatar.paintBalances) HKAvatar.paintBalances();
      if (window.HKAvatar && HKAvatar.apply) HKAvatar.apply();
      if (window.HKState && HKState.paint) HKState.paint();
    } catch (e) {}
    try {
      document.dispatchEvent(new CustomEvent("hk-cloud-applied", { detail: { data: clean } }));
    } catch (e) {}
    return true;
  }

  function request(method, path, body, opts) {
    var headers = { "Content-Type": "application/json" };
    var token = getToken();
    if (token) headers.Authorization = "Bearer " + token;
    /* ninefix48-B: 15 秒 timeout。之前 fetch 掛住就 syncing 永遠 true，
       之後所有 push 只會 queued 唔會再送，成個 session 同步靜靜雞死。 */
    var ctrl = null, killTimer = null;
    try {
      if (window.AbortController) {
        ctrl = new AbortController();
        killTimer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 15000);
      }
    } catch (e) { ctrl = null; }
    var init = {
      method: method,
      headers: headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      keepalive: !!(opts && opts.keepalive),
    };
    if (ctrl) init.signal = ctrl.signal;
    return fetch(apiBase() + path, init).then(function (res) {
      if (killTimer) clearTimeout(killTimer);
      return res.json().catch(function () { return {}; }).then(function (json) {
        /* ninefix59-C: body 係 null/字串/陣列時 json.message 會 throw
           TypeError，err.status 遺失、401 清唔到過期 token。 */
        if (!json || typeof json !== "object" || Array.isArray(json)) json = {};
        if (!res.ok) {
          var err = new Error((typeof json.message === "string" && json.message) || ("HTTP " + res.status));
          err.status = res.status; err.code = json.error; err.body = json;
          throw err;
        }
        return json;
      });
    }, function (err) {
      if (killTimer) clearTimeout(killTimer);
      throw err;
    });
  }

  function status() {
    var m = meta();
    return {
      loggedIn: !!getToken(),
      version: m.version || 0,
      lastSyncAt: m.lastSyncAt || null,
      syncing: syncing,
      pending: pending,
      dirty: !!m.dirty,
      lastError: lastError,
    };
  }
  function noteError(err) {
    lastError = err ? (err.code || err.message || String(err)) : null;
    if (err && err.status === 401) {
      setToken(null); setMeta({ version: 0 });
      if (timer) { clearTimeout(timer); timer = null; }
      pending = false; /* dirty 保留：重新登入 merge 嗰陣要知本機有未同步寫入 */
    }
  }
  function clearDirtyIfIdle() { if (!pending) setMeta({ dirty: false }); }

  function push(opts) {
    if (!getToken()) return Promise.resolve({ skipped: "logged-out" });
    if (syncing) { pending = true; return Promise.resolve({ queued: true }); }
    syncing = true; pending = false;
    var m = meta();
    return request("PUT", "/api/save",
      { data: collect(), baseVersion: m.version || 0 }, opts)
      .then(function (r) {
        setMeta({ version: r.version, lastSyncAt: r.updatedAt || new Date().toISOString() });
        clearDirtyIfIdle();
        lastError = null;
        return r;
      })
      .catch(function (err) {
        if (err.status === 409) {
          syncing = false;
          return merge(); /* someone else saved: union-merge, apply result */
        }
        noteError(err);
        throw err;
      })
      .then(function (r) { syncing = false; drain(); return r; },
            function (err) { syncing = false; throw err; });
  }
  function pull() {
    if (!getToken()) return Promise.resolve({ skipped: "logged-out" });
    return request("GET", "/api/save").then(function (r) {
      lastError = null;
      if (!r.data) return { empty: true, version: 0 };
      if (apply(r.data)) {
        setMeta({ version: r.version, lastSyncAt: r.updatedAt });
        clearDirtyIfIdle();
      }
      return r;
    }).catch(function (err) { noteError(err); throw err; });
  }
  function merge() {
    if (!getToken()) return Promise.resolve({ skipped: "logged-out" });
    if (syncing) { pending = true; return Promise.resolve({ queued: true }); }
    return request("POST", "/api/save/merge", { data: collect() })
      .then(function (r) {
        /* ninefix59-C: server 回空/壞 data 時 apply 失敗，本機未同步寫入
           唔可以當已同步清 dirty，否則下次 pull 會覆蓋。 */
        if (apply(r.data)) { setMeta({ version: r.version, lastSyncAt: r.updatedAt }); clearDirtyIfIdle(); }
        else setMeta({ dirty: true });
        lastError = null;
        return r;
      })
      .catch(function (err) { noteError(err); throw err; });
  }
  function syncNow() {
    if (!getToken()) return Promise.resolve({ skipped: "logged-out" });
    return request("GET", "/api/save").then(function (r) {
      var m = meta();
      if (!r.data) return merge();           /* first sync: upload local */
      if ((r.version || 0) > (m.version || 0)) {
        /* ninefix48-B: 本機有未同步寫入（dirty/pending，例：離線玩完
           reload、登入 merge 失敗後繼續玩）就唔可以直接 apply 覆蓋，
           要行 merge 等 server 做 union/max。之前 dirty 寫入會俾
           server 新版靜靜雞冚走。 */
        if (m.dirty || pending) return merge();
        if (apply(r.data)) setMeta({ version: r.version, lastSyncAt: r.updatedAt });
        return r;
      }
      return push();
    }).catch(function (err) { noteError(err); throw err; });
  }
  function drain() {
    if (pending && getToken()) { pending = false; schedule(300); }
  }
  function schedule(ms) {
    if (!getToken() || applying) return;
    pending = true;
    setMeta({ dirty: true }); /* 跨 reload 記住有未同步寫入 */
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () {
      timer = null;
      push().catch(function () { /* status().lastError carries it */ });
    }, ms === undefined ? 2000 : ms);
  }

  function afterAuth(result) {
    /* ninefix59-C: 回應 token 錯型（物件等）之前會清走舊 token 再回成功，
       UI 以為登入咗其實已登出；當登入失敗拋錯俾 UI 顯示。 */
    if (!result || typeof result.token !== "string" || !result.token)
      throw new Error("登入回應無效，請重試");
    setToken(result.token);
    setMeta({ version: 0 });
    return merge().then(function () { return result; },
      function () { setMeta({ dirty: true }); return result; });
      /* auth succeeded even if sync failed; dirty 令下次 syncNow 行 merge 唔覆蓋 */
  }
  function register(email, password, name) {
    return request("POST", "/api/auth/register",
      { email: email, password: password, name: name }).then(afterAuth);
  }
  function login(email, password) {
    return request("POST", "/api/auth/login",
      { email: email, password: password }).then(afterAuth);
  }
  function guest(name) {
    return request("POST", "/api/auth/guest", { name: name }).then(afterAuth);
  }
  function upgrade(email, password, name) {
    return request("POST", "/api/auth/upgrade",
      { email: email, password: password, name: name }).then(function (r) {
        if (r && r.token) setToken(r.token);
        return r;
      });
  }
  function me() { return request("GET", "/api/auth/me"); }
  function logout() {
    var done = function () {
      if (timer) { clearTimeout(timer); timer = null; }
      pending = false;
      setToken(null); setMeta({ version: 0, lastSyncAt: null, dirty: false });
      return { ok: true };
    };
    /* ninefix48-B: 登出前 flush 未同步寫入（最多等 3 秒），唔好等
       2 秒 debounce 未到就清 token，令最後一手進度無上雲。 */
    var flush = (pending || meta().dirty)
      ? Promise.race([push().catch(function () {}),
          new Promise(function (res) { setTimeout(res, 3000); })])
      : Promise.resolve();
    return flush.then(function () {
      return request("POST", "/api/auth/logout", {}).then(done, done);
    });
  }
  function deleteAccount() {
    if (timer) { clearTimeout(timer); timer = null; }
    pending = false;
    return request("DELETE", "/api/auth/account").then(function (r) {
      setToken(null); setMeta({ version: 0, lastSyncAt: null, dirty: false });
      return r;
    });
  }

  /* ---- auto-sync hooks ---- */
  try {
    var origSet = localStorage.setItem.bind(localStorage);
    var origRemove = localStorage.removeItem.bind(localStorage);
    localStorage.setItem = function (k, v) {
      origSet(k, v);
      if (!applying && isSyncableKey(String(k))) schedule();
    };
    localStorage.removeItem = function (k) {
      origRemove(k);
      if (!applying && isSyncableKey(String(k))) schedule();
    };
  } catch (e) { /* storage unavailable: explicit API still works */ }
  window.addEventListener("storage", function (e) {
    if (e.key && isSyncableKey(e.key)) schedule();
    if (e.key === TOKEN_KEY && e.newValue) syncNow().catch(function () {});
  });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden" && pending && getToken()) {
      if (timer) { clearTimeout(timer); timer = null; }
      push({ keepalive: true }).catch(function () {});
    }
  });

  window.HKCloud = {
    status: status, collect: collect, apply: apply,
    push: push, pull: pull, merge: merge, syncNow: syncNow,
    register: register, login: login, guest: guest, upgrade: upgrade,
    me: me, logout: logout, deleteAccount: deleteAccount,
    getToken: getToken, isLoggedIn: function () { return !!getToken(); },
    isSyncableKey: isSyncableKey,
  };

  /* Returning logged-in player: reconcile once on load. */
  if (getToken()) {
    var boot = function () { syncNow().catch(function () {}); };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", boot);
    } else boot();
  }
})();
