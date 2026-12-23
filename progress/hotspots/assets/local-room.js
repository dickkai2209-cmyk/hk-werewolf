/* HK狼人殺 — 本機房間碼流程 (2026-12-13 Group D；2026-12-15 安全收緊)
   本機 Bot 房：房號只係本機標籤，存 localStorage hk-local-room，
   永遠標明「本機 Bot 房（唔係真人房）」，亂入 4 位房號唔會變真人房。
   真人房係 6 位房號經 server（real-room.js），兩者唔混淆。
   座位名冊（roster）存 sessionStorage：大廳定落嘅座位號／名字／頭像
   一路帶去抽牌→夜晚→白天，唔再大廳一個樣、入局又洗牌換人。
   開房設定（權限／密碼）存 sessionStorage，密碼唔入 URL。 */
(function () {
  /* 真人房支援板子（單一真源，2026-12-18 查證）：
     real-room.js 開房分流同 server unsupported_board 錯誤都以呢 40 板為準（ninefix63 狼靈幻境真人）
     （server game-engine DECKS 同步，engine-batch6.test.js 有交叉核對）；
     第八批 Leung 定案 64 條跟建議，餘下 8 板入齊真人，共 39/39。
     6 人新手局鎖定：2 狼、預言家+獵人、2 民，無女巫、無警長。
     第四批新增 7 板：黑市商人／魔術師／騎士攝夢人／混子（8/10/12）／
     熊（server 已真判定贈道具、交換轉嫁、認榜樣陣營、熊咆哮）。
     第五批新增 6 板：夢魘攝夢／血月獵魔人／狼妃王子／單機械狼／
     假面舞會／詭術師（server 已真判定恐懼、封神迴刀、封鎖反彈、
     王子逆轉、機械學習、舞池少數、交換放逐死亡）。
     第六批新增 4 板：雙機械狼／雙重幻影／真黑夜傳說／狼父狼女
     （server 已真判定機械學習帶刀雙刀、幻影形態、附身反噬、
     吸血鬼兩條命、聖光、凝視連帶、方向帶走、王子白天選擇）。
     第八批新增 8 板：納尼亞／超級黑商／尋秦記／丘比特情侶／
     綠野仙蹤／鬼魅新娘／影子復仇者／殭屍（64 條定案跟建議，
     例外 S4B 狼王揀殺唔殺、Q2bB 焚狼發言唔投票、
     O6C 機械人揀引爆、B3B 新娘首晚揀新郎+證婚人、G1C 先達成先贏）。 */
  var REAL_BOARDS_BASE = ["6-rookie", "8-standard", "8-wolfking-guard", "8-idiot-fun",
    "10-standard", "10-wolfking-guard", "12-standard", "12-wolfking-guard",
    "12-gargoyle", "12-nightmare-knight", "12-crow", "12-wolfking-dreamer"];
  /* ★ 加板只改下面呢一行清單（協調者確認 server 已支援先填，
     填咗即全站生效，唔使改其他檔；real-room.js 後備清單要同步）。
     DECKS 證據（assets/game.js）：12-wolfbeauty＝狼美人騎士、
     12-white-wolf-king＝白狼王騎士、12-black-market＝黑市商人、
     12-magician＝魔術師、10-knight-dreamer＝騎士攝夢人、
     8/10/12-fool＝混子、12-bearking＝百變狼王（熊）、
     12-nightmare＝夢魘攝夢、12-bloodmoon＝血月獵魔人、
     12-wolflady＝狼妃王子、12-mechwolf＝單機械狼、
     12-masquerade＝假面舞會、12-trickster＝詭術師、
     12-doublemech＝雙機械狼、12-phantom＝雙重幻影、
     12-darknight＝真黑夜傳說、12-wolffamily＝狼父狼女、
     12-narnia＝納尼亞傳奇、12-supertrader＝超級黑商、
     12-qin＝尋秦記、10-cupids＝丘比特情侶、12-oz＝綠野仙蹤、
     12-bride＝鬼魅新娘、12-shadow＝影子復仇者、12-zombie＝殭屍。 */
  var REAL_BOARDS_EXTRA = ["12-wolfbeauty", "12-white-wolf-king",
    "8-fool", "10-knight-dreamer", "10-fool", "12-fool", "12-bearking",
    "12-black-market", "12-magician",
    "12-nightmare", "12-bloodmoon", "12-wolflady", "12-mechwolf",
    "12-masquerade", "12-trickster",
    "12-doublemech", "12-phantom", "12-darknight", "12-wolffamily",
    "12-narnia", "12-supertrader", "12-qin", "10-cupids",
    "12-oz", "12-bride", "12-shadow", "12-zombie", "12-wolf-spirit"]; /* ninefix63 第40板狼靈幻境真人（進階·偏狼，平衡版） */
  var REAL_BOARDS = REAL_BOARDS_BASE.concat(REAL_BOARDS_EXTRA.filter(function (b) {
    return REAL_BOARDS_BASE.indexOf(b) === -1; }));
  function isRealBoard(board) { return REAL_BOARDS.indexOf(board) !== -1; }
  function boardModeLabel(board) {
    return isRealBoard(board) ? "真人可玩" : "Bot練習 · 真人即將開放";
  }
  var KEY = "hk-local-room";
  function save(rec) { try { localStorage.setItem(KEY, JSON.stringify(rec)); } catch (e) {} return rec; }
  function load() {
    /* ninefix54-B: 存檔錯型正規化，code/board/view 只認字串 */
    try { var v = JSON.parse(localStorage.getItem(KEY) || "null");
      if (!v || typeof v !== "object" || Array.isArray(v)) return null;
      if (typeof v.code !== "string" || !v.code) return null;
      return { code: v.code, board: typeof v.board === "string" ? v.board : "",
        view: typeof v.view === "string" ? v.view : "host",
        source: typeof v.source === "string" ? v.source : "local",
        local: true, ts: typeof v.ts === "number" ? v.ts : 0 };
    } catch (e) { return null; }
  }
  function newCode() { return String(Math.floor(1000 + Math.random() * 9000)); }
  /* 登記一間本機 Bot 房；code 唔畀就隨機 4 位 */
  function register(board, view, source, code) {
    return save({ code: (typeof code === "string" && code) ? code : newCode(),
      board: typeof board === "string" ? board : "",
      view: typeof view === "string" && view ? view : "host",
      source: typeof source === "string" && source ? source : "local",
      local: true, ts: Date.now() });
  }
  function lobbyFor(board) {
    if (!board || typeof board !== "string") return "lobby-12.html";
    if (board.indexOf("6-") === 0) return "lobby-6.html";
    if (board.indexOf("8-") === 0 || board.indexOf("10-") === 0) return "lobby-fun.html";
    return "lobby-12.html";
  }
  function url(rec, extra) {
    rec = (rec && typeof rec === "object" && !Array.isArray(rec)) ? rec : {};
    var u = lobbyFor(rec.board) + "?room=" + encodeURIComponent(rec.code || "") +
      "&board=" + encodeURIComponent(rec.board || "") +
      "&view=" + encodeURIComponent(rec.view || "host") + "&local=1";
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
      if (!r || typeof r !== "object" || Array.isArray(r) ||
          !Array.isArray(r.players) || !r.players.length) return null;
      r.players = r.players.filter(function (x) {
        return x && typeof x === "object" && !Array.isArray(x); });
      if (!r.players.length) return null;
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
      if (!r || typeof r !== "object" || Array.isArray(r)) return null;
      if (typeof r.ts !== "number" || !isFinite(r.ts) ||
          Date.now() - r.ts < 0 || Date.now() - r.ts > 30 * 60 * 1000) return null; /* ninefix57-B: 未來 ts 過期 */
      if (board && r.board && r.board !== board) return null;
      return r;
    } catch (e) { return null; }
  }
  function clearCreate() { try { sessionStorage.removeItem(CREATE_KEY); } catch (e) {} }
  /* 單一對局狀態 key：roomId 唯一（day/night 以同一格式讀寫） */
  function stateKey(roomId) { return "hk-game-v1:" + String(roomId || ""); }
  window.HKLocalRoom = { REAL_BOARDS: REAL_BOARDS.slice(), REAL_BOARDS_EXTRA: REAL_BOARDS_EXTRA.slice(), isRealBoard: isRealBoard,
    boardModeLabel: boardModeLabel,
    register: register, load: load, newCode: newCode, lobbyFor: lobbyFor, url: url,
    stateKey: stateKey,
    saveRoster: saveRoster, loadRoster: loadRoster, clearRoster: clearRoster,
    saveCreate: saveCreate, loadCreate: loadCreate, clearCreate: clearCreate };
})();
