/* HK狼人殺 — Bot 單人局共用遊戲邏輯 (assets/game.js)
   用途：night.html / day.html / settlement.html / 大堂座位 共用。
   狀態只放 sessionStorage（key: hk-game-v1 / hk-game-result），唔用 localStorage 存局內狀態。
   純邏輯部分（DECKS / createGame / nightResolve / botVote / tally / winCheck /
   sheriffElection / simulateGame）唔依賴 DOM，可畀 Node 直接 require 做模擬測試。
   勝負：boards.html 冇 win-rule 欄位，全板一律用屠邊（狼贏：好人存活 ≤ 狼存活；
   好人贏：狼全部出局）。第三方角色（混子／鬼魅新娘／影子／復仇者／殭屍／白牌）
   計入好人一方做屠邊比較，佢哋冇獨立勝利條件（v1 限制）。
   夜晚技能（已實裝）：狼人刀人、預言家查驗、女巫救／毒、守衛守護。
   夜晚當白板（vanilla，只發言＋投票）：獵人、白癡、騎士（決鬥係白天技能）、
   攝夢人、通靈師、獵魔人、守墓人、王子、魔術師、神父、舞者、熊、獅子、熊貓、
   桃樂斯、項少龍、超級黑商、幻影侍衞、丘比特、白牌、混子、鬼魅新娘、影子、
   復仇者、殭屍。白癡另有白天免死一次（翻牌）；狼王死後開槍（隨機好人）。
   自爆：v1 唔實裝（bot 永遠唔自爆；同一白天兩狼自爆吞警徽規則亦因此唔會觸發）。
   騎士決鬥：bot 騎士只喺「目標真係狼」而且 25% 機率先決鬥（模擬有查驗資訊先敢出手）。
*/
(function (root) {
  "use strict";
  var WOLF = ["狼人", "狼王", "石像鬼", "狼美人", "血月使徒", "夢魘", "機械狼", "狼妃",
    "白女巫", "壞女巫", "大機", "小機", "覺醒機械狼", "詭術師", "秦始皇", "夜魘", "吸血鬼", "假面"];
  var THIRD = ["混子", "鬼魅新娘", "影子", "復仇者", "殭屍", "白牌"];
  var NIGHT_ROLES = ["預言家", "女巫", "守衛"]; // 狼人刀人由狼隊集體做
  function isWolf(r) { return WOLF.indexOf(r) !== -1; }
  function isThird(r) { return THIRD.indexOf(r) !== -1; }
  function factionOf(r) { return isWolf(r) ? "wolf" : (isThird(r) ? "third" : "good"); }
  function hasNightAction(r) { return r === "預言家" || r === "女巫" || r === "守衛" || isWolf(r); }

  // 牌堆：全部 33 板，照 boards.html 嘅配置（角色名用部署實名：守衛=守衞→顯示守衛）
  var DECKS = {
    "6-rookie": ["狼人", "狼人", "預言家", "獵人", "平民", "平民"],
    "8-standard": ["狼人", "狼人", "預言家", "女巫", "獵人", "平民", "平民", "平民"],
    "8-wolfking-guard": ["狼人", "狼王", "預言家", "獵人", "守衛", "平民", "平民", "平民"],
    "8-fool": ["狼人", "狼人", "預言家", "女巫", "獵人", "平民", "平民", "混子"],
    "8-idiot-fun": ["狼人", "狼人", "預言家", "女巫", "白癡", "平民", "平民", "平民"],
    "10-standard": ["狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "白癡", "平民", "平民", "平民"],
    "10-wolfking-guard": ["狼人", "狼人", "狼王", "預言家", "女巫", "獵人", "守衛", "平民", "平民", "平民"],
    "10-knight-dreamer": ["狼人", "狼人", "狼王", "預言家", "女巫", "騎士", "攝夢人", "平民", "平民", "平民"],
    "10-cupids": ["狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "丘比特", "平民", "平民", "平民"],
    "10-fool": ["狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "平民", "平民", "平民", "混子"],
    "12-standard": ["狼人", "狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "白癡", "平民", "平民", "平民", "平民"],
    "12-fool": ["狼人", "狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "白癡", "平民", "平民", "平民", "混子"],
    "12-wolfking-guard": ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫", "獵人", "守衛", "平民", "平民", "平民", "平民"],
    "12-wolfking-dreamer": ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫", "獵人", "攝夢人", "平民", "平民", "平民", "平民"],
    "12-gargoyle": ["狼人", "狼人", "狼人", "石像鬼", "預言家", "女巫", "獵人", "守墓人", "平民", "平民", "平民", "平民"],
    "12-wolfbeauty": ["狼人", "狼人", "狼人", "狼美人", "預言家", "女巫", "騎士", "守衛", "平民", "平民", "平民", "平民"],
    "12-bloodmoon": ["狼人", "狼人", "狼人", "血月使徒", "預言家", "女巫", "獵魔人", "白癡", "平民", "平民", "平民", "平民"],
    "12-nightmare": ["狼人", "狼人", "狼人", "夢魘", "預言家", "女巫", "獵人", "攝夢人", "平民", "平民", "平民", "平民"],
    "12-mechwolf": ["狼人", "狼人", "狼人", "機械狼", "守衛", "女巫", "獵人", "通靈師", "平民", "平民", "平民", "平民"],
    "12-wolflady": ["狼人", "狼人", "狼人", "狼妃", "預言家", "女巫", "守衛", "王子", "平民", "平民", "平民", "平民"],
    "12-narnia": ["狼人", "狼人", "狼人", "白女巫", "預言家", "女巫", "獅子", "熊貓", "平民", "平民", "平民", "平民"],
    "12-oz": ["狼人", "狼人", "壞女巫", "預言家", "女巫", "桃樂斯", "平民", "平民", "平民", "白牌", "白牌", "白牌"],
    "12-doublemech": ["狼人", "狼人", "大機", "小機", "守衛", "女巫", "獵人", "通靈師", "平民", "平民", "平民", "平民"],
    "12-phantom": ["狼人", "狼人", "覺醒機械狼", "石像鬼", "幻影侍衞", "女巫", "獵人", "通靈師", "平民", "平民", "平民", "平民"],
    "12-supertrader": ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫", "守衛", "超級黑商", "平民", "平民", "平民", "平民"],
    "12-qin": ["狼人", "狼人", "夢魘", "秦始皇", "預言家", "女巫", "攝夢人", "項少龍", "平民", "平民", "平民", "平民"],
    "12-bearking": ["狼人", "狼人", "狼王", "預言家", "女巫", "獵人", "攝夢人", "熊", "平民", "平民", "平民", "平民"],
    "12-trickster": ["狼人", "狼人", "狼人", "詭術師", "預言家", "女巫", "魔術師", "王子", "平民", "平民", "平民", "平民"],
    "12-darknight": ["狼人", "狼人", "夜魘", "吸血鬼", "預言家", "女巫", "守衛", "神父", "平民", "平民", "平民", "平民"],
    "12-masquerade": ["狼人", "狼人", "狼人", "假面", "預言家", "女巫", "白癡", "舞者", "平民", "平民", "平民", "平民"],
    "12-bride": ["狼人", "狼人", "狼王", "預言家", "女巫", "守衛", "獵人", "平民", "平民", "平民", "平民", "鬼魅新娘"],
    "12-shadow": ["狼人", "狼人", "狼人", "預言家", "女巫", "守衛", "平民", "平民", "平民", "影子", "復仇者", "混子"],
    "12-zombie": ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫", "守衛", "獵人", "平民", "平民", "平民", "殭屍"]
  };
  var BOARD_NAMES = {
    "6-rookie": "新手局", "8-standard": "8人 · 預女獵（標準）", "8-wolfking-guard": "8人 · 狼王守衛",
    "8-fool": "8人 · 混血兒娛樂", "8-idiot-fun": "8人 · 白痴歡樂局",
    "10-standard": "10人 · 預女獵白（標準）", "10-wolfking-guard": "10人 · 狼王守衛",
    "10-knight-dreamer": "10人 · 騎士攝夢人", "10-cupids": "10人 · 丘比特情侶", "10-fool": "10人 · 混血兒局",
    "12-standard": "標準場", "12-fool": "混子", "12-wolfking-guard": "狼王守衛", "12-wolfking-dreamer": "狼王攝夢人",
    "12-gargoyle": "石像鬼守墓人", "12-wolfbeauty": "狼美人騎士", "12-bloodmoon": "血月獵魔人",
    "12-nightmare": "夢魘攝夢", "12-mechwolf": "單機械狼", "12-wolflady": "狼妃王子",
    "12-narnia": "納尼亞傳奇", "12-oz": "綠野仙蹤", "12-doublemech": "雙機械狼", "12-phantom": "雙重幻影",
    "12-supertrader": "超級黑商", "12-qin": "尋秦記", "12-bearking": "百變狼王", "12-trickster": "詭術師",
    "12-darknight": "真黑夜傳說", "12-masquerade": "假面舞會", "12-bride": "鬼魅新娘",
    "12-shadow": "影子復仇者", "12-zombie": "殭屍"
  };
  // 警長：8人 none（唔選）、10人 optional（選）、12人有（選）、6人唔選
  function sheriffEnabled(boardId) {
    if (!boardId) return false;
    if (boardId.indexOf("8-") === 0 || boardId.indexOf("6-") === 0) return false;
    return true;
  }
  var BOT_NAMES = ["小琳", "阿軒", "Kiki", "大雄", "Shadow", "小夜", "夜神K", "小希", "阿明", "悠悠", "阿誠", "阿海", "小風", "菜菜", "月影", "阿飛"];
  var BOT_AVATARS = [];
  for (var ai = 1; ai <= 12; ai++) BOT_AVATARS.push("assets/pack3/avatar-" + String(ai).padStart(2, "0") + "-" +
    ["blood-earl", "star-diviner", "neon-walker", "scarlet-valkyrie", "silver-judge", "jade-butterfly",
     "azure-mage", "black-rose", "mech-wolf-hunter", "moon-miko", "diviner-girl", "crown-wolf-king"][ai - 1] + ".png");
  var ROLE_ART_NO = { "狼人": 1, "平民": 2, "預言家": 3, "女巫": 4, "獵人": 5, "守衛": 6, "狼王": 7, "騎士": 8,
    "白癡": 9, "魔術師": 10, "獵魔人": 12, "通靈師": 13, "狼美人": 14, "血月使徒": 15, "機械狼": 17,
    "夢魘": 19, "石像鬼": 20, "守墓人": 21, "攝夢人": 22, "丘比特": 31, "熊": 32, "影子": 40, "復仇者": 41,
    "鬼魅新娘": 42, "超級黑商": 48, "假面": 58, "舞者": 59, "詭術師": 83, "神父": 86, "夜魘": 87,
    "吸血鬼": 88, "混子": 93, "桃樂斯": 103, "壞女巫": 104, "白牌": 105, "殭屍": 106, "王子": 110,
    "狼妃": 111, "大機": 112, "小機": 113, "覺醒機械狼": 114, "幻影侍衞": 115, "秦始皇": 132,
    "項少龍": 133, "獅子": 134, "熊貓": 135, "白女巫": 136 };
  function roleArt(role) { return "assets/roles/" + String(ROLE_ART_NO[role] || 1).padStart(3, "0") + ".webp"; }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rnd) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function pick(arr, rnd) { return arr[Math.floor(rnd() * arr.length)]; }

  function createGame(boardId, room, myRole, opts) {
    opts = opts || {};
    var rnd = opts.rnd || Math.random;
    var deck = (DECKS[boardId] || DECKS["12-wolfking-guard"]).slice();
    var n = deck.length;
    var mySeat = 4;
    var roles = new Array(n + 1); // 1-based by seat
    if (myRole && deck.indexOf(myRole) !== -1) {
      deck.splice(deck.indexOf(myRole), 1);
      roles[mySeat] = myRole;
    } else {
      // 未抽牌直入 night：阿傑隨機攞一張
      var di = Math.floor(rnd() * deck.length);
      roles[mySeat] = deck.splice(di, 1)[0];
    }
    var rest = shuffle(deck, rnd);
    var ri = 0;
    for (var s = 1; s <= n; s++) { if (s === mySeat) continue; roles[s] = rest[ri++]; }
    var names = shuffle(BOT_NAMES.slice(), rnd);
    var avs = shuffle(BOT_AVATARS.slice(), rnd);
    var players = [], ni = 0, avi = 0;
    for (var seat = 1; seat <= n; seat++) {
      var me = seat === mySeat;
      players.push({ seat: seat, name: me ? "阿傑" : names[ni++], avatar: me ? "assets/crops/avatar-default.png" : avs[avi++],
        role: roles[seat], faction: factionOf(roles[seat]), alive: true, isMe: me,
        deathReason: "", idiotFlipped: false, likes: 0, score: 0 });
    }
    return { v: 1, room: room || "2408", board: boardId, boardName: BOARD_NAMES[boardId] || boardId,
      sheriffOn: sheriffEnabled(boardId), day: 1, phase: "night",
      players: players, mySeat: mySeat, myRole: roles[mySeat],
      sheriffSeat: 0, election: null, knightUsed: false,
      witchSaveUsed: false, witchPoisonUsed: false,
      seerChecks: [], // {day, seat, result:"金水"|"查殺"}
      seerKnown: {}, // bot seer 記低嘅查驗（seat -> 金水/查殺），用嚟影響 bot 投票
      log: [], lastNight: null, lastExile: null, lastTally: null,
      dayPhase: "", speakIdx: 0, speakLines: [], winner: "", result: null };
  }
  function alivePlayers(g) { return g.players.filter(function (p) { return p.alive; }); }
  function aliveSeats(g) { return alivePlayers(g).map(function (p) { return p.seat; }); }
  function player(g, seat) { return g.players[seat - 1]; }
  function wolfCount(g) { return alivePlayers(g).filter(function (p) { return p.faction === "wolf"; }).length; }
  function goodCount(g) { return alivePlayers(g).filter(function (p) { return p.faction !== "wolf"; }).length; }
  function winCheck(g) {
    if (wolfCount(g) === 0) return "good";
    if (goodCount(g) <= wolfCount(g)) return "wolf";
    return "";
  }
  function kill(g, seat, reason) {
    var p = player(g, seat);
    if (!p || !p.alive) return null;
    p.alive = false; p.deathReason = reason || "";
    return p;
  }
  // 狼王死後開槍：隨機射一隻存活好人（v1 簡化規則，阿傑係狼王都一樣隨機）
  function wolfKingShot(g, rnd) {
    var goods = alivePlayers(g).filter(function (p) { return p.faction !== "wolf"; });
    if (!goods.length) return null;
    var t = pick(goods, rnd);
    kill(g, t.seat, "狼王槍殺");
    return t.seat;
  }
  function afterDeath(g, seat, rnd) {
    // 白癡唔喺呢度處理（只限放逐翻牌）；狼王死後開槍
    var p = player(g, seat);
    if (p && p.role === "狼王" && alivePlayers(g).length > 0 && !winCheck(g)) {
      return wolfKingShot(g, rnd);
    }
    return null;
  }

  // ---- 夜晚 ----
  // choices: {wolfVictim, seerTarget, witchSave(bool), witchPoison(seat|0), guardProtect}
  // 未填嘅 bot 選擇由 botNightChoices 補齊；阿傑嘅選擇由夜晚頁傳入。
  function botNightChoices(g, rnd) {
    var c = {};
    var alive = aliveSeats(g);
    var wolves = alivePlayers(g).filter(function (p) { return p.faction === "wolf"; });
    var nonWolf = alive.filter(function (s) { return player(g, s).faction !== "wolf"; });
    if (wolves.length && nonWolf.length) c.wolfVictim = pick(nonWolf, rnd);
    var seer = alivePlayers(g).find(function (p) { return p.role === "預言家"; });
    if (seer) {
      var unknown = alive.filter(function (s) { return s !== seer.seat && !(g.seerKnown[s]); });
      if (unknown.length) c.seerTarget = pick(unknown, rnd);
    }
    var witch = alivePlayers(g).find(function (p) { return p.role === "女巫"; });
    if (witch && !g.witchSaveUsed) c.witchSave = rnd() < 0.7; // bot 女巫 70% 救人
    if (witch && !g.witchPoisonUsed && g.day > 1 && wolves.length) {
      // bot 女巫只毒佢查驗過／已知係狼嘅目標，否則唔毒
      var knownWolf = Object.keys(g.seerKnown).filter(function (s) { return g.seerKnown[s] === "查殺" && player(g, +s).alive; });
      if (knownWolf.length && rnd() < 0.5) c.witchPoison = +knownWolf[0];
    }
    var guard = alivePlayers(g).find(function (p) { return p.role === "守衛"; });
    if (guard) c.guardProtect = pick(alive, rnd);
    return c;
  }
  function nightResolve(g, choices, rnd) {
    rnd = rnd || Math.random;
    choices = choices || {};
    var victim = choices.wolfVictim || 0;
    var saved = false, poisoned = 0;
    // 守衛守中 → 刀唔死（守救同守）
    if (victim && choices.guardProtect === victim) victim = 0;
    // 女巫救
    if (victim && choices.witchSave && !g.witchSaveUsed) { saved = true; victim = 0; g.witchSaveUsed = true; }
    if (choices.witchPoison && !g.witchPoisonUsed) { poisoned = choices.witchPoison; g.witchPoisonUsed = true; }
    var deaths = [];
    if (victim) { kill(g, victim, "夜殺"); deaths.push(victim); afterDeath(g, victim, rnd); }
    if (poisoned && player(g, poisoned).alive) { kill(g, poisoned, "毒殺"); deaths.push(poisoned); afterDeath(g, poisoned, rnd); }
    // 預言家查驗結果記低（bot 同阿傑都一樣記）
    if (choices.seerTarget) {
      var t = player(g, choices.seerTarget);
      var res = t.faction === "wolf" ? "查殺" : "金水";
      var checker = alivePlayers(g).find(function (pp) { return pp.role === "預言家"; });
      g.seerChecks.push({ day: g.day, seat: choices.seerTarget, result: res, by: checker ? checker.seat : 0 });
      g.seerKnown[choices.seerTarget] = res;
    }
    g.lastNight = { victim: victim, saved: saved, poisoned: poisoned, deaths: deaths,
      guardProtect: choices.guardProtect || 0, seerTarget: choices.seerTarget || 0 };
    return g.lastNight;
  }

  // ---- 警長 ----
  function botRaise(g, seat, rnd) {
    var p = player(g, seat);
    if (p.role === "預言家") return rnd() < 0.7;
    if (p.faction === "wolf") return rnd() < 0.4;
    return rnd() < 0.3;
  }
  // raiseMap: seat->bool（阿傑嗰格由玩家決定，其餘 bot 自動）
  // votes: voterSeat->candidateSeat（0=棄票），只限非候選人投票
  function sheriffElection(g, raiseMap, votes) {
    var cands = Object.keys(raiseMap).map(Number).filter(function (s) { return raiseMap[s] && player(g, s).alive; });
    var tally = {};
    cands.forEach(function (s) { tally[s] = 0; });
    Object.keys(votes).forEach(function (v) {
      var t = votes[v];
      if (t && tally[t] !== undefined) tally[t] += 1;
    });
    var ranked = cands.slice().sort(function (a, b) { return tally[b] - tally[a] || a - b; });
    var winner = 0;
    if (ranked.length === 1) winner = ranked[0];
    else if (ranked.length > 1 && tally[ranked[0]] > tally[ranked[1]]) winner = ranked[0];
    // 平票 → 無警長
    g.election = { candidates: cands, tally: tally, ranked: ranked, winner: winner };
    g.sheriffSeat = winner;
    return g.election;
  }
  // 警長出局 → 傳畀選舉得票第二高、仍然存活嘅候選人；無人就警徽消失
  function passSheriff(g) {
    if (!g.election) { g.sheriffSeat = 0; return 0; }
    for (var i = 0; i < g.election.ranked.length; i++) {
      var s = g.election.ranked[i];
      if (s !== g.sheriffSeat && player(g, s).alive) { g.sheriffSeat = s; return s; }
    }
    g.sheriffSeat = 0; return 0;
  }
  function onSheriffDeath(g) { if (g.sheriffSeat) return passSheriff(g); return 0; }

  // ---- 白天投票 ----
  function botVoteTarget(g, voterSeat, rnd) {
    var voter = player(g, voterSeat);
    var alive = aliveSeats(g).filter(function (s) { return s !== voterSeat; });
    if (!alive.length) return 0;
    if (voter.faction === "wolf") {
      // 狼隊 60% 集中投同一個好人（最低座位號存活好人），40% 各自隨機投好人
      var goods = alive.filter(function (s) { return player(g, s).faction !== "wolf"; });
      if (!goods.length) return alive[0];
      return rnd() < 0.4 ? goods[0] : pick(goods, rnd);
    }
    // 好人：呢個 bot 係預言家而且有查殺 → 投查殺
    if (voter.role === "預言家") {
      var k = Object.keys(g.seerKnown).filter(function (s) { return g.seerKnown[s] === "查殺" && player(g, +s).alive; });
      if (k.length) return +k[0];
    }
    // 好人：有存活預言家跳出嚟報查殺 → 50% 跟票投查殺（模擬白天預言家報身份）
    var liveSeer = alivePlayers(g).find(function (pp) { return pp.role === "預言家"; });
    if (liveSeer) {
      var kc = Object.keys(g.seerKnown).filter(function (s) { return g.seerKnown[s] === "查殺" && player(g, +s).alive; });
      if (kc.length && rnd() < 0.7) return +kc[0];
    }
    // 其他好人：60% 跟當日共同懷疑目標（g.daySuspect，白天投票前隨機定），40% 隨機
    if (g.daySuspect && player(g, g.daySuspect).alive && rnd() < 0.6) return g.daySuspect;
    return pick(alive, rnd);
  }
  // votes: voterSeat -> targetSeat (0 = 棄票）。警長 1.5 票。
  function exileTally(g, votes) {
    var tally = {}, voters = {};
    Object.keys(votes).forEach(function (v) {
      var vs = +v, t = votes[v];
      if (!t) { (voters[0] = voters[0] || []).push(vs); return; }
      var w = (vs === g.sheriffSeat) ? 1.5 : 1;
      tally[t] = (tally[t] || 0) + w;
      (voters[t] = voters[t] || []).push(vs);
    });
    var ranked = Object.keys(tally).map(Number).sort(function (a, b) { return tally[b] - tally[a] || a - b; });
    var exiled = 0;
    if (ranked.length === 1) exiled = ranked[0];
    else if (ranked.length > 1 && tally[ranked[0]] > tally[ranked[1]]) exiled = ranked[0];
    // 平票 → 平安日，無人出局
    var idiotSaved = false;
    if (exiled) {
      var p = player(g, exiled);
      if (p.role === "白癡" && !p.idiotFlipped) { p.idiotFlipped = true; idiotSaved = true; exiled = 0; }
    }
    g.lastTally = { tally: tally, voters: voters, ranked: ranked, exiled: exiled, idiotSaved: idiotSaved,
      abstain: voters[0] || [] };
    return g.lastTally;
  }
  function applyExile(g, rnd) {
    var t = g.lastTally;
    if (!t || !t.exiled) return null;
    var seat = t.exiled;
    kill(g, seat, "放逐");
    var shot = afterDeath(g, seat, rnd);
    if (g.sheriffSeat === seat) onSheriffDeath(g);
    g.lastExile = { seat: seat, shot: shot };
    return seat;
  }
  // 騎士決鬥：目標係狼 → 狼死，騎士留低；目標係好人 → 騎士死
  function knightDuel(g, knightSeat, targetSeat, rnd) {
    rnd = rnd || Math.random;
    var t = player(g, targetSeat);
    g.knightUsed = true;
    if (t.faction === "wolf") {
      kill(g, targetSeat, "決鬥");
      afterDeath(g, targetSeat, rnd);
      if (g.sheriffSeat === targetSeat) onSheriffDeath(g);
      return { success: true, dead: targetSeat };
    }
    kill(g, knightSeat, "決鬥");
    if (g.sheriffSeat === knightSeat) onSheriffDeath(g);
    return { success: false, dead: knightSeat };
  }
  function botKnightDuel(g, rnd) {
    // bot 騎士規則：只喺目標真係狼＋25% 機率先出手（模擬有查驗資訊先敢決鬥）
    var k = alivePlayers(g).find(function (p) { return p.role === "騎士"; });
    if (!k || g.knightUsed) return null;
    var wolves = alivePlayers(g).filter(function (p) { return p.faction === "wolf"; });
    if (!wolves.length || rnd() >= 0.25) return null;
    return knightDuel(g, k.seat, pick(wolves, rnd).seat, rnd);
  }

  var SPEAK_LINES = [
    "我係好人，昨晚咩都冇發生，聽落大家發言先。",
    "我覺得要留意吓尋晚嘅票型，唔好亂跟票。",
    "我冇咩視角，過麥先，聽多兩個人講。",
    "呢輪我會跟大隊，唔想亂帶節奏。",
    "我昨晚瞓得好冧，咩都唔知，信大家判斷。",
    "我覺得發言最可疑嗰個未必係狼，冷靜啲先。",
    "我係好人，大家唔好投我，留返票投真狼。",
    "呢局節奏好快，我仲消化緊上一輪嘅發言。"
  ];
  function botSpeakLine(rnd) { return pick(SPEAK_LINES, rnd); }
  var MY_SPEAK_LINES = [
    "我係好人，尋晚冇咩視角，聽大家講先。",
    "我覺得要睇票型，唔好畀人帶風向。",
    "我跟警長，呢輪我會投最可疑嗰個。"
  ];

  function computeScores(g) {
    var winSide = g.winner; // "good" | "wolf"
    g.players.forEach(function (p) {
      var s = 0;
      var mySide = p.faction === "wolf" ? "wolf" : "good";
      if (mySide === winSide) s += 20;
      if (p.alive) s += 10;
      if (p.role === "預言家") s += g.seerChecks.filter(function (c) { return c.result === "查殺"; }).length * 5;
      if (p.isMe) s += 8; // 阿傑參與分（固定，唔係捏造對局內容）
      p.score = s;
      p.likes = p.isMe ? (s >= 30 ? 5 : 3) : (p.seat * 7) % 6;
    });
    var mvp = g.players.slice().sort(function (a, b) { return b.score - a.score || a.seat - b.seat; })[0];
    return mvp;
  }
  function buildResult(g) {
    var mvp = computeScores(g);
    var me = player(g, g.mySeat);
    var mySide = me.faction === "wolf" ? "wolf" : "good";
    return { room: g.room, board: g.board, boardName: g.boardName, winner: g.winner,
      myRole: g.myRole, mySeat: g.mySeat, myScore: me.score, myWin: mySide === g.winner,
      mvpSeat: mvp.seat, mvpName: mvp.name, mvpRole: mvp.role, mvpScore: mvp.score,
      days: g.day,
      players: g.players.map(function (p) { return { seat: p.seat, name: p.name, role: p.role,
        faction: p.faction, alive: p.alive, isMe: p.isMe, deathReason: p.deathReason,
        score: p.score, likes: p.likes, avatar: p.avatar }; }) };
  }

  // ---- 全 bot 模擬（Node 測試用；阿傑都當 bot 玩）----
  function simulateGame(boardId, seed) {
    var rnd = mulberry32(seed || 1);
    var g = createGame(boardId, "2408", null, { rnd: rnd });
    var guard = 0;
    while (guard++ < 30) {
      // 夜晚：全部 bot 選擇
      var ch = botNightChoices(g, rnd);
      // 阿傑係狼／預言家／女巫／守衛時，模擬都用 bot 選擇
      nightResolve(g, ch, rnd);
      var w = winCheck(g);
      if (w) { g.winner = w; break; }
      // 第 1 日警長
      if (g.day === 1 && g.sheriffOn && !g.election) {
        var raise = {};
        aliveSeats(g).forEach(function (s) { raise[s] = botRaise(g, s, rnd); });
        var cands = Object.keys(raise).map(Number).filter(function (s) { return raise[s]; });
        var votes = {};
        aliveSeats(g).forEach(function (s) {
          if (cands.indexOf(s) !== -1) return;
          votes[s] = cands.length ? pick(cands, rnd) : 0;
        });
        sheriffElection(g, raise, votes);
      }
      // 騎士決鬥（bot 規則）
      botKnightDuel(g, rnd);
      w = winCheck(g);
      if (w) { g.winner = w; break; }
      // 白天投票：當日共同懷疑目標（隨機一位存活玩家）
      g.daySuspect = pick(aliveSeats(g), rnd);
      var bv = {};
      aliveSeats(g).forEach(function (s) { bv[s] = rnd() < 0.08 ? 0 : botVoteTarget(g, s, rnd); });
      exileTally(g, bv);
      applyExile(g, rnd);
      w = winCheck(g);
      if (w) { g.winner = w; break; }
      g.day++;
      if (g.day > 30) break;
    }
    if (!g.winner) g.winner = winCheck(g) || "good";
    g.result = buildResult(g);
    return g;
  }

  var api = { WOLF: WOLF, THIRD: THIRD, DECKS: DECKS, BOARD_NAMES: BOARD_NAMES, BOT_NAMES: BOT_NAMES,
    BOT_AVATARS: BOT_AVATARS, NIGHT_ROLES: NIGHT_ROLES, SPEAK_LINES: SPEAK_LINES, MY_SPEAK_LINES: MY_SPEAK_LINES,
    isWolf: isWolf, isThird: isThird, factionOf: factionOf, hasNightAction: hasNightAction,
    sheriffEnabled: sheriffEnabled, roleArt: roleArt, createGame: createGame, alivePlayers: alivePlayers,
    aliveSeats: aliveSeats, player: player, wolfCount: wolfCount, goodCount: goodCount, winCheck: winCheck,
    kill: kill, afterDeath: afterDeath, botNightChoices: botNightChoices, nightResolve: nightResolve,
    botRaise: botRaise, sheriffElection: sheriffElection, passSheriff: passSheriff, onSheriffDeath: onSheriffDeath,
    botVoteTarget: botVoteTarget, exileTally: exileTally, applyExile: applyExile,
    knightDuel: knightDuel, botKnightDuel: botKnightDuel, botSpeakLine: botSpeakLine,
    computeScores: computeScores, buildResult: buildResult, simulateGame: simulateGame,
    shuffle: shuffle, mulberry32: mulberry32 };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.HKGame = api;
})(typeof window !== "undefined" ? window : globalThis);
