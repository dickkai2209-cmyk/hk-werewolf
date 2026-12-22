/* HK狼人殺 — 對局覆盤歷史 (2026-12-13 Group D)
   hk-game-result（sessionStorage）係今局結算；完局同時 append 入
   localStorage hk-game-result-history（最多 20 局，id 去重），
   profile-change 戰績／覆盤讀呢度。新號無紀錄＝空，唔造假數據。 */
(function () {
  var KEY = "hk-game-result-history";
  function load() {
    try { var v = JSON.parse(localStorage.getItem(KEY) || "[]");
      /* ninefix54-B: 歷史條目/players 錯型過濾，唔好 replay/profile 死頁 */
      return Array.isArray(v) ? v.slice(0, 20).filter(function (r) { /* ninefix60-B: 歷史封20局 */
        return r && typeof r === "object" && !Array.isArray(r) &&
          Array.isArray(r.players) && r.players.some(function (x) {
            return x && typeof x === "object" && !Array.isArray(x); });
      }) : [];
    } catch (e) { return []; }
  }
  function sameMatch(a, b) {
    if (!a || !b) return false;
    if (a.id && b.id) return a.id === b.id;
    /* ninefix49-B: session 結算未有 id、歷史已有生成 id，之前 all()
       當兩局重複顯示；用 room+board+ts 認返同一局。 */
    return !!(a.ts && b.ts && a.ts === b.ts &&
      (a.room || "") === (b.room || "") && (a.board || "") === (b.board || ""));
  }
  function save(list) {
    /* ninefix49-B: quota 爆就逐半縮短重試，唔好成份歷史靜靜雞寫唔入 */
    var cur = list.slice(0, 20);
    while (true) {
      try { localStorage.setItem(KEY, JSON.stringify(cur)); return cur; }
      catch (e) {
        if (cur.length <= 1) return cur;
        cur = cur.slice(0, Math.max(1, Math.floor(cur.length / 2)));
      }
    }
  }
  function record(res) {
    if (!res || typeof res !== "object" || Array.isArray(res) ||
        !Array.isArray(res.players)) return load();
    /* ninefix60-B: players封24/timeline封60,巨量結算唔好存3MB入localStorage */
    res.players = res.players.slice(0, 24).filter(function (x) {
      return x && typeof x === "object" && !Array.isArray(x); });
    if (Array.isArray(res.timeline)) res.timeline = res.timeline.slice(0, 60);
    if (!res.players.length) return load();
    if (!(typeof res.ts === "number" && isFinite(res.ts) && res.ts > 0)) res.ts = Date.now(); /* ninefix60-B */
    if (typeof res.id !== "string" || !res.id) res.id = ""; /* ninefix60-B: 物件id唔入存檔 */
    if (!res.id) res.id = (res.room || "") + "-" + (res.board || "") + "-" + res.ts;
    var list = load().filter(function (r) { return r && !sameMatch(r, res); });
    list.unshift(res);
    return save(list);
  }
  /* 歷史 + 今局 session 結算（未入歷史都顯示到） */
  function all() {
    var list = load();
    try {
      var raw = sessionStorage.getItem("hk-game-result");
      if (raw) {
        var cur = JSON.parse(raw);
        if (cur && typeof cur === "object" && !Array.isArray(cur) &&
            Array.isArray(cur.players) && cur.players.some(function (x) { return x && typeof x === "object" && !Array.isArray(x); }) && /* ninefix60-B: session今局同load一樣過濾null行 */
            !list.some(function (r) { return sameMatch(r, cur); })) cur.players = cur.players.slice(0, 24).filter(function (x) { return x && typeof x === "object" && !Array.isArray(x); }); list = [cur].concat(list); /* ninefix60-B */
      }
    } catch (e) {}
    return list;
  }
  window.HKResultHistory = { load: load, record: record, all: all };
})();
