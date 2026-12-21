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
 * defence-in-depth), hk-cloud-* (sync metadata:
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
    try { return localStorage.getItem(TOKEN_KEY) || null; } catch (e) { return null; }
  }
  function setToken(t) {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch (e) {}
  }
  function meta() {
    try { return JSON.parse(localStorage.getItem(META_KEY) || "{}") || {}; }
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
    if (key === "hk-tester" || key === "hk-tester-optout" || key === TOKEN_KEY) return false;
    if (key === "hk-admin-key" || key === "hk-guest-queue-token" || key === "hk-room-join-pw") return false;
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
        if (k && isSyncableKey(k)) out[k] = localStorage.getItem(k);
      }
      if (window.HK_TESTER) {
        var ownedBackup = localStorage.getItem("hk-owned-extra-backup");
        var titlesBackup = localStorage.getItem("hk-titles-backup");
        if (ownedBackup !== null) out["hk-owned-extra"] = ownedBackup;
        if (titlesBackup !== null) out["hk-titles"] = titlesBackup;
      }
    } catch (e) {}
    return out;
  }
  function apply(data) {
    if (!data || typeof data !== "object") return;
    applying = true;
    try {
      var testerOwned = window.HK_TESTER ? localStorage.getItem("hk-owned-extra") : null;
      var testerTitles = window.HK_TESTER ? localStorage.getItem("hk-titles") : null;
      var local = collect();
      Object.keys(local).forEach(function (k) {
        if (!(k in data)) localStorage.removeItem(k);
      });
      Object.keys(data).forEach(function (k) {
        if (!isSyncableKey(k)) return;
        var v = data[k];
        localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
      });
      if (testerOwned !== null) localStorage.setItem("hk-owned-extra", testerOwned);
      if (testerTitles !== null) localStorage.setItem("hk-titles", testerTitles);
    } catch (e) {} finally { applying = false; }
    try {
      if (window.HKAvatar && HKAvatar.paintBalances) HKAvatar.paintBalances();
      if (window.HKAvatar && HKAvatar.apply) HKAvatar.apply();
      if (window.HKState && HKState.paint) HKState.paint();
    } catch (e) {}
    try {
      document.dispatchEvent(new CustomEvent("hk-cloud-applied", { detail: { data: data } }));
    } catch (e) {}
  }

  function request(method, path, body, opts) {
    var headers = { "Content-Type": "application/json" };
    var token = getToken();
    if (token) headers.Authorization = "Bearer " + token;
    return fetch(apiBase() + path, {
      method: method,
      headers: headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      keepalive: !!(opts && opts.keepalive),
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (json) {
        if (!res.ok) {
          var err = new Error(json.message || ("HTTP " + res.status));
          err.status = res.status; err.code = json.error; err.body = json;
          throw err;
        }
        return json;
      });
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
      lastError: lastError,
    };
  }
  function noteError(err) {
    lastError = err ? (err.code || err.message || String(err)) : null;
    if (err && err.status === 401) { setToken(null); setMeta({ version: 0 }); }
  }

  function push(opts) {
    if (!getToken()) return Promise.resolve({ skipped: "logged-out" });
    if (syncing) { pending = true; return Promise.resolve({ queued: true }); }
    syncing = true; pending = false;
    var m = meta();
    return request("PUT", "/api/save",
      { data: collect(), baseVersion: m.version || 0 }, opts)
      .then(function (r) {
        setMeta({ version: r.version, lastSyncAt: r.updatedAt || new Date().toISOString() });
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
      apply(r.data);
      setMeta({ version: r.version, lastSyncAt: r.updatedAt });
      return r;
    }).catch(function (err) { noteError(err); throw err; });
  }
  function merge() {
    if (!getToken()) return Promise.resolve({ skipped: "logged-out" });
    return request("POST", "/api/save/merge", { data: collect() })
      .then(function (r) {
        apply(r.data);
        setMeta({ version: r.version, lastSyncAt: r.updatedAt });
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
        apply(r.data);
        setMeta({ version: r.version, lastSyncAt: r.updatedAt });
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
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () {
      timer = null;
      push().catch(function () { /* status().lastError carries it */ });
    }, ms === undefined ? 2000 : ms);
  }

  function afterAuth(result) {
    if (result && result.token) setToken(result.token);
    setMeta({ version: 0 });
    return merge().then(function () { return result; },
      function () { return result; }); /* auth succeeded even if sync failed */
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
      setToken(null); setMeta({ version: 0, lastSyncAt: null });
      return { ok: true };
    };
    return request("POST", "/api/auth/logout", {}).then(done, done);
  }
  function deleteAccount() {
    return request("DELETE", "/api/auth/account").then(function (r) {
      setToken(null); setMeta({ version: 0, lastSyncAt: null });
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
