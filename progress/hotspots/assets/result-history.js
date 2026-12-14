/* HK狼人殺 — 對局覆盤歷史 (2026-12-13 Group D)
   hk-game-result（sessionStorage）係今局結算；完局同時 append 入
   localStorage hk-game-result-history（最多 20 局，id 去重），
   profile-change 戰績／覆盤讀呢度。新號無紀錄＝空，唔造假數據。 */
(function () {
  var KEY = "hk-game-result-history";
  function load() {
    try { var v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; }
    catch (e) { return []; }
  }
  function record(res) {
    if (!res || !res.players || !res.players.length) return load();
    if (!res.id) res.id = (res.room || "") + "-" + (res.board || "") + "-" + (res.ts || Date.now());
    if (!res.ts) res.ts = Date.now();
    var list = load().filter(function (r) { return r && r.id !== res.id; });
    list.unshift(res);
    list = list.slice(0, 20);
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {}
    return list;
  }
  /* 歷史 + 今局 session 結算（未入歷史都顯示到） */
  function all() {
    var list = load();
    try {
      var raw = sessionStorage.getItem("hk-game-result");
      if (raw) {
        var cur = JSON.parse(raw);
        if (cur && cur.players && cur.players.length &&
            !list.some(function (r) { return r.id && cur.id && r.id === cur.id; })) list = [cur].concat(list);
      }
    } catch (e) {}
    return list;
  }
  window.HKResultHistory = { load: load, record: record, all: all };
})();
