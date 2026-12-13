/* HK狼人殺 — 本機房間碼流程 (2026-12-13 Group D)
   未接多人伺服器：房號只係本機 Bot 房嘅標籤，存 localStorage
   hk-local-room，唔會扮成真人房／在線配對。建立／快速配對／跟房
   加入全部經呢度登記，lobby 讀返顯示「本機 Bot 房」。 */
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
  window.HKLocalRoom = { register: register, load: load, newCode: newCode, lobbyFor: lobbyFor, url: url };
})();
