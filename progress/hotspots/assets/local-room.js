/* HK狼人殺 — 本機房間碼流程 (2026-12-13 Group D；2026-12-15 安全收緊)
   本機 Bot 房：房號只係本機標籤，存 localStorage hk-local-room，
   永遠標明「本機 Bot 房（唔係真人房）」，亂入 4 位房號唔會變真人房。
   真人房係 6 位房號經 server（real-room.js），兩者唔混淆。
   座位名冊（roster）存 sessionStorage：大廳定落嘅座位號／名字／頭像
   一路帶去抽牌→夜晚→白天，唔再大廳一個樣、入局又洗牌換人。
   開房設定（權限／密碼）存 sessionStorage，密碼唔入 URL。 */
(function () {
  var KEY = "hk-local-room";
  function save(rec) { try { localStorage.setItem(KEY, JSON.stringify(rec)); } catch (e) {} return rec; }
  function load() {
    try { var v = JSON.parse(localStorage.getItem(KEY) || "null"); return v && v.code ? v : null; }
    catch (e) { return null; }
  }
  function newCode() { return String(Math.floor(1000 + Math.random() * 9000)); }
  /* 登記一間本機 Bot 房；code 唔畀就隨機 4 位 */
  function register(board, view, source, code) {
    return save({ code: code || newCode(), board: board || "", view: view || "host",
      source: source || "local", local: true, ts: Date.now() });
  }
  function lobbyFor(board) {
    if (!board) return "lobby-12.html";
    if (board.indexOf("6-") === 0) return "lobby-6.html";
    if (board.indexOf("8-") === 0 || board.indexOf("10-") === 0) return "lobby-fun.html";
    return "lobby-12.html";
  }
  function url(rec, extra) {
    var u = lobbyFor(rec.board) + "?room=" + encodeURIComponent(rec.code) +
      "&board=" + encodeURIComponent(rec.board) + "&view=" + encodeURIComponent(rec.view) + "&local=1";
    if (extra) u += extra;
    return u;
  }
  /* ---- 座位名冊：大廳→抽牌→夜晚→白天同一份 ---- */
  var ROSTER_KEY = "hk-local-roster";
  function saveRoster(rec) {
    try { sessionStorage.setItem(ROSTER_KEY, JSON.stringify(rec)); } catch (e) {}
    return rec;
  }
  function loadRoster(board, room) {
    try {
      var r = JSON.parse(sessionStorage.getItem(ROSTER_KEY) || "null");
      if (!r || !Array.isArray(r.players) || !r.players.length) return null;
      if (board && r.board !== board) return null;
      if (room && String(r.room) !== String(room)) return null;
      return r;
    } catch (e) { return null; }
  }
  function clearRoster() { try { sessionStorage.removeItem(ROSTER_KEY); } catch (e) {} }
  /* ---- 開房設定交接（密碼只放 session，唔入 URL／localStorage） ---- */
  var CREATE_KEY = "hk-room-create";
  function saveCreate(rec) {
    rec = rec || {}; rec.ts = Date.now();
    try { sessionStorage.setItem(CREATE_KEY, JSON.stringify(rec)); } catch (e) {}
    return rec;
  }
  function loadCreate(board) {
    try {
      var r = JSON.parse(sessionStorage.getItem(CREATE_KEY) || "null");
      if (!r || Date.now() - (r.ts || 0) > 30 * 60 * 1000) return null;
      if (board && r.board && r.board !== board) return null;
      return r;
    } catch (e) { return null; }
  }
  function clearCreate() { try { sessionStorage.removeItem(CREATE_KEY); } catch (e) {} }
  /* 單一對局狀態 key：roomId 唯一（day/night 以同一格式讀寫） */
  function stateKey(roomId) { return "hk-game-v1:" + String(roomId || ""); }
  window.HKLocalRoom = { register: register, load: load, newCode: newCode, lobbyFor: lobbyFor, url: url,
    stateKey: stateKey,
    saveRoster: saveRoster, loadRoster: loadRoster, clearRoster: clearRoster,
    saveCreate: saveCreate, loadCreate: loadCreate, clearCreate: clearCreate };
})();
