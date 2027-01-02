"use strict";
/* HK狼人殺 — server-authoritative game engine (Group A, multiplayer).
   Deck definitions copied verbatim from homepage-hotspots/assets/game.js
   DECKS (39 boards there; all 39 supported here since batch 8).
   Unsupported boards are
   rejected honestly instead of being dealt as broken games.
   Supported: original 8 + 12-gargoyle （石像鬼守墓人）,
   12-nightmare-knight （惡靈騎士）, 12-crow （烏鴉）,
   12-wolfking-dreamer （狼王攝夢人）, 12-wolfbeauty （狼美人騎士）,
   12-white-wolf-king （白狼王騎士）, 12-black-market （黑市商人）,
   12-magician （魔術師）, 10-knight-dreamer （騎士攝夢人）,
   8/10/12-fool （混子）, 12-bearking （熊； roar rule from
   assets/skills33.js bearCheck) + batch 5: 12-nightmare （夢魘攝夢）,
   12-bloodmoon （血月獵魔人）, 12-wolflady （狼妃王子）,
   12-mechwolf （單機械狼）, 12-masquerade （假面舞會）,
   12-trickster （詭術師） + batch 6: 12-doublemech （雙機械狼）,
   12-phantom （雙重幻影）, 12-darknight （真黑夜傳說）,
   12-wolffamily （狼父狼女） + batch 8: 12-narnia （納尼亞傳奇）,
   12-supertrader （超級黑商）, 12-qin （尋秦記）, 10-cupids （丘比特情侶）,
   12-oz （綠野仙蹤）, 12-bride （鬼魅新娘）, 12-shadow （影子復仇者）,
   12-zombie （殭屍）. Batch-8 rules follow Leung's 2026-12-18 ruling
   on all 64 checklist items (59x A + S4B/Q2bB/O6C/B3B/G1C) in
   homepage-hotspots/screenshots/ninefix7-2026-12-18/
   rules-decision-checklist.md; Bot reference skills33.js (zombie),
   skills33-b3.js （納尼亞/綠野/尋秦/超級黑商）, skills33-b4.js
   （鬼魅新娘/影子/復仇者）, game.js （丘比特）. Third parties block the
   good win until eliminated (C2/B1/Z4); wolf 屠邊 ignores them (B2);
   simultaneous wins lock in settlement order (G1C: night knife ->
   witch poison -> infection -> extra kills -> death-chain queue
   order, checked after every applied death); third/solo wins score
   like ordinary wins (G2); anyone may run for sheriff (G3).
   Batch-6 rules: skills33-b2.js
   （大機/小機/覺醒機械狼模仿學習、帶刀/雙刀解鎖、入狼隊無敵刀、
   幻影侍衞形態）, skills33-b4.js （狼父凝視/噬殺入隊、狼女繼承
   凝視/方向帶走、聖僧聖盾/聖裁、聖徒救贖/方向帶走、夜魘附身
   反噬、吸血鬼兩條命、神父聖光）. Day-choice channel
   (submitDayChoice): 王子首次放逐真人揀發動/唔發動 (15s, timeout
   = Bot auto-activate), 狼女/聖徒死亡揀正序/逆序帶走 (15s,
   timeout = Bot direction). Batch-5 rules: skills33.js b1 （夢魘恐懼/
   血月封神+迴刀/獵魔人/狼妃封鎖反彈/王子逆轉）, skills33-b4.js
   （假面/舞者舞池、詭術師交換放逐死亡）, game.js 機械狼學習+通靈師
   查驗 (learned guard/witch skills per role card No.17; mech is a
   hidden wolf: no pack, no boom, knife only as sole wolf).
   Role rules follow the Bot engine
   (assets/game.js nightResolve/resolveDeath/exileTally/sheriffElection/
   wolfBoom/knightDuel/whiteWolfBoom) + role-card text + Leung rulings.
   Night order (Bot NIGHT_ORDER): hybrid model (night 1) -> magician
   swap -> guard -> gargoyle check -> wolves (kill vote) -> wolf-beauty
   charm -> witch (save/poison) -> seer (check) -> dreamer -> crow ->
   black-market gift / gift use -> resolve. Magician swap redirects
   every later night target that night (Bot redir); each seat may be
   swapped at most once per game. Hybrid follows its model's faction
   (unrecognised = villager side, Bot effectiveFaction/winCheck).
   Black-market: gift 查驗/毒藥/免放逐 once; gifting a wolf-role seat
   kills the merchant （黑市反噬）; holder uses 查驗/毒藥 from the next
   night, 免放逐 auto-saves at the exile tally (Bot nightResolve/
   exileTally, idiot flip takes precedence and keeps the gift).
   Bear: at dawn, before sheriff signup / death announcement, public
   bear_roar iff the bear is alive and an immediate neighbour seat is
   an alive effective wolf (skills33 bearCheck verbatim). Day 1 with sheriff: signup -> sheriff speech
   (withdraw/boom) -> sheriff vote -> PK speech/vote -> announce night
   deaths -> deferred hunter/狼王 shot -> first-night last words ->
   badge transfer (if elected sheriff died) -> speech-direction choice
   (living sheriff, 15s, forward = from sheriff+1, reverse = from
   sheriff-1, sheriff speaks last 歸票； timeout = forward; no Bot
   direction rule exists, standard protocol per task) -> speech ->
   exile vote (sheriff 1.5) -> exile last words (Bot game-timing
   lastWords: 12p 120s, 6/8/10p 60s; skippable; flipped idiot gets
   none) -> badge transfer -> night. First-night dead may signup /
   speak / vote before the announcement (Bot allowDead); their deaths
   stay masked in personalized state until day_announce.
   Wolf boom: plain/狼王 boom gets 30s last words then night; 白狼王
   boom may take one player (not during sheriff election) and gets no
   last words (role card). Election boom #1 does not swallow the badge:
   election resumes next day (withdraw speech -> vote); boom #2 during
   the resumed election swallows it (Bot/rules.html 雙爆吞警徽）.
   石像鬼/狼美人/惡靈騎士 can never boom (Bot NO_SHERIFF_BOOM).
   Knight duel: once, day speech phase only, only while a living
   sheriff holds the badge; wolf target dies + night, good target ->
   knight dies + speech continues (Bot knightDuel).
   Death chain: hunter/狼王 shot on wolf-kill/exile only; 攝夢人 death
   drags dream target; 狼美人 death by exile/poison/hunter-shot drags
   charm target (Bot resolveDeath reasons verbatim).
   白癡 (Leung 2026-12-17): flip on exile = OUT (alive=false, counts
   dead for 屠邊， no vote, not a night/day target) but still speaks
   in every later speech round.
   Win check: 屠邊 (wolves win when all gods OR all villagers are dead;
   good wins when all wolves are dead).
   Sheriff defaults (Bot sheriffEnabled + boards.html): 6p never;
   8p off (explicit on allowed); 10p on (boards "optional", Bot
   no-param >=10 on; explicit off allowed); 12p on (explicit off
   allowed, Bot "none/off" semantics). opts.sheriff: true/false/
   "on"/"off"/"optional"/"none"/undefined. */

/* ninefix63 第40板：狼靈幻境平衡版 server 真人引擎（規則書
   wolf-spirit-illusion-rules.md 平衡版，同 Bot ninefix62-D 口徑對齊，
   文件無寫死位見 ninefix63 wolfspirit REPORT「唔清楚／假設」清單）。
   冰狼王/火狼王/狼人x2/預言家/毒師/騎士/攝夢人/白癡/平民x3；
   開局隨機1神附身（本人+狼隊都唔知，唔入 log/公開 state，game_over
   先揭曉）；首夜狼唔刀；夜序攝夢人->狼隊->毒師->預言家；附身預言家
   查唔到、毒師毒唔死+翌朝「毒藥似乎失效」暗示、騎士撞任何人自己死、
   攝夢人守護無效、白癡被放逐唔翻牌；冰狼王被投出即退出，下一晚封
   預言家+毒師；火狼王被投出翻牌留多一晚，下一晚狼隊兩刀（第二刀
   只刀平民，刀神靜默失效唔洩漏身份），點完刀先退出；冰/火效果嗰日
   （效果夜之後嘅白天）狼隊唔可以自爆；最後一狼被投出唔觸發效果；
   屠邊，被附身計神坑。預設無警長（同 Bot；房間明確 sheriff=on 仍開，
   文件無提警長，列未確認）。 */
const WOLF_SPIRIT_BOARD = { id: "12-wolf-spirit", name: "狼靈幻境", size: 12, serverPlayable: true,
  deck: ["冰狼王","火狼王","狼人","狼人","預言家","毒師","騎士","攝夢人","白癡","平民","平民","平民"] };
const DECKS = {
  "6-rookie": ["狼人", "狼人", "預言家", "獵人", "平民", "平民"],
  "8-standard": ["狼人", "狼人", "預言家", "女巫", "獵人", "平民", "平民", "平民"],
  "8-wolfking-guard": ["狼人", "狼王", "預言家", "獵人", "守衛", "平民", "平民", "平民"],
  "8-idiot-fun": ["狼人", "狼人", "預言家", "女巫", "白癡", "平民", "平民", "平民"],
  "10-standard": ["狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "白癡", "平民", "平民", "平民"],
  "10-wolfking-guard": ["狼人", "狼人", "狼王", "預言家", "女巫", "獵人", "守衛", "平民", "平民", "平民"],
  "12-standard": ["狼人", "狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "白癡", "平民", "平民", "平民", "平民"],
  "12-wolfking-guard": ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫", "獵人", "守衛", "平民", "平民", "平民", "平民"],
  "12-gargoyle": ["狼人", "狼人", "狼人", "石像鬼", "預言家", "女巫", "獵人", "守墓人", "平民", "平民", "平民", "平民"],
  "12-nightmare-knight": ["狼人", "狼人", "狼人", "惡靈騎士", "預言家", "女巫", "獵人", "守衛", "平民", "平民", "平民", "平民"],
  "12-crow": ["狼人", "狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "烏鴉", "平民", "平民", "平民", "平民"],
  "12-wolfking-dreamer": ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫", "獵人", "攝夢人", "平民", "平民", "平民", "平民"],
  "12-wolfbeauty": ["狼人", "狼人", "狼人", "狼美人", "預言家", "女巫", "騎士", "守衛", "平民", "平民", "平民", "平民"],
  "12-white-wolf-king": ["狼人", "狼人", "狼人", "白狼王", "預言家", "女巫", "獵人", "騎士", "平民", "平民", "平民", "平民"],
  "8-fool": ["狼人", "狼人", "預言家", "女巫", "獵人", "平民", "平民", "混子"],
  "10-knight-dreamer": ["狼人", "狼人", "狼王", "預言家", "女巫", "騎士", "攝夢人", "平民", "平民", "平民"],
  "10-fool": ["狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "平民", "平民", "平民", "混子"],
  "12-fool": ["狼人", "狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "白癡", "平民", "平民", "平民", "混子"],
  "12-bearking": ["狼人", "狼人", "狼王", "預言家", "女巫", "獵人", "攝夢人", "熊", "平民", "平民", "平民", "平民"],
  "12-black-market": ["狼人", "狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "黑市商人", "平民", "平民", "平民", "平民"],
  "12-magician": ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫", "魔術師", "守衛", "平民", "平民", "平民", "平民"],
  "12-nightmare": ["狼人", "狼人", "狼人", "夢魘", "預言家", "女巫", "獵人", "攝夢人", "平民", "平民", "平民", "平民"],
  "12-bloodmoon": ["狼人", "狼人", "狼人", "血月使徒", "預言家", "女巫", "獵魔人", "白癡", "平民", "平民", "平民", "平民"],
  "12-wolflady": ["狼人", "狼人", "狼人", "狼妃", "預言家", "女巫", "守衛", "王子", "平民", "平民", "平民", "平民"],
  "12-mechwolf": ["狼人", "狼人", "狼人", "機械狼", "守衛", "女巫", "獵人", "通靈師", "平民", "平民", "平民", "平民"],
  "12-masquerade": ["狼人", "狼人", "狼人", "假面", "預言家", "女巫", "白癡", "舞者", "平民", "平民", "平民", "平民"],
  "12-trickster": ["狼人", "狼人", "狼人", "詭術師", "預言家", "女巫", "魔術師", "王子", "平民", "平民", "平民", "平民"],
  "12-doublemech": ["狼人", "狼人", "大機", "小機", "守衛", "女巫", "獵人", "通靈師", "平民", "平民", "平民", "平民"],
  "12-phantom": ["狼人", "狼人", "覺醒機械狼", "石像鬼", "幻影侍衞", "女巫", "獵人", "通靈師", "平民", "平民", "平民", "平民"],
  "12-darknight": ["狼人", "狼人", "夜魘", "吸血鬼", "預言家", "女巫", "守衛", "神父", "平民", "平民", "平民", "平民"],
  "12-wolffamily": ["狼人", "狼人", "狼父", "狼女", "預言家", "女巫", "聖僧", "聖徒", "平民", "平民", "平民", "平民"],
  "12-narnia": ["狼人", "狼人", "狼人", "白女巫", "預言家", "女巫", "獅子", "熊貓", "平民", "平民", "平民", "平民"],
  "12-supertrader": ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫", "守衛", "超級黑商", "平民", "平民", "平民", "平民"],
  "12-qin": ["狼人", "狼人", "夢魘", "秦始皇", "預言家", "女巫", "攝夢人", "項少龍", "平民", "平民", "平民", "平民"],
  "10-cupids": ["狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "丘比特", "平民", "平民", "平民"],
  "12-oz": ["狼人", "狼人", "壞女巫", "預言家", "女巫", "桃樂斯", "平民", "平民", "平民", "白牌", "白牌", "白牌"],
  "12-bride": ["狼人", "狼人", "狼王", "預言家", "女巫", "守衛", "獵人", "平民", "平民", "平民", "平民", "鬼魅新娘"],
  "12-shadow": ["狼人", "狼人", "狼人", "預言家", "女巫", "守衛", "平民", "平民", "平民", "影子", "復仇者", "混子"],
  "12-zombie": ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫", "守衛", "獵人", "平民", "平民", "平民", "殭屍"],
  "12-wolf-spirit": ["冰狼王", "火狼王", "狼人", "狼人", "預言家", "毒師", "騎士", "攝夢人", "白癡", "平民", "平民", "平民"], // ninefix63
};
const NARNIA_GIFTS = ["毒藥", "無敵盾", "獵槍", "白貓", "刺客", "王子", "炸彈"];
const WHITE_FORMS = ["稻草人", "機械人", "獅子"];
const GIFT_ITEMS = ["查驗", "毒藥", "免放逐"];
const WOLF_ROLES = ["狼人", "狼王", "冰狼王", "火狼王", "石像鬼", "惡靈騎士", "狼美人", "白狼王", // ninefix63
  "血月使徒", "夢魘", "機械狼", "狼妃", "假面", "詭術師",
  "大機", "小機", "覺醒機械狼", "夜魘", "吸血鬼", "狼父", "狼女",
  "白女巫", "壞女巫", "秦始皇"];
const GOD_ROLES = ["預言家", "女巫", "獵人", "守衛", "白癡", "守墓人", "烏鴉", "攝夢人", "騎士",
  "魔術師", "黑市商人", "熊", "獵魔人", "通靈師", "王子", "舞者",
  "幻影侍衞", "神父", "聖僧", "聖徒", "獅子", "熊貓", "桃樂斯",
  "項少龍", "丘比特", "超級黑商", "毒師"]; // Bot GOD_ROLES subset + batch 8 + ninefix63 毒師計神坑
/* Bot NO_SHERIFF_BOOM subset present in supported decks: never boom
   (skills33 NO_BOOM: 大機/小機/覺醒機械狼/狼父/狼女/夜魘/吸血鬼 incl.). */
const NO_BOOM_ROLES = ["石像鬼", "狼美人", "惡靈騎士", "機械狼", "假面",
  "大機", "小機", "覺醒機械狼", "狼父", "狼女", "夜魘", "吸血鬼",
  "白女巫", "秦始皇"];
/* Hidden wolves: no pack knowledge either way, no knife while pack
   wolves live (skills33 HIDDEN_WOLVES + 石像鬼/機械狼 role cards).
   假面/吸血鬼 never knife at all (skills33-b4 syncKnife); 石像鬼/
   機械狼 inherit the knife as sole wolf; 大機/小機/覺醒機械狼 knife
   per skills33-b2 computeUnlock; 狼父 joins the pack on his devour
   night; 小機 joins when both mechs learned 狼人 (invincible knife
   that night). Dynamic pack membership: Game.isPackWolf. */
const HIDDEN_WOLF_ROLES = ["石像鬼", "機械狼", "假面",
  "大機", "小機", "覺醒機械狼", "吸血鬼", "狼父",
  "白女巫", "秦始皇", "壞女巫"]; // 壞女巫 pack handled in isPackWolf
const MECH2_ROLES = ["大機", "小機", "覺醒機械狼"];
const MECH2_RELEARN_ROLES = ["機械狼", "大機", "小機", "覺醒機械狼"];
const MECH2_CHECK_ROLES = ["通靈師", "預言家", "石像鬼"];
const TURN_PHASES = ["speech", "sheriff_speech", "sheriff_pk_speech",
  "last_words", "boom_last_words"];
const BOOM_PHASES = ["sheriff_signup", "sheriff_speech", "sheriff_vote",
  "sheriff_pk_speech", "sheriff_pk_vote", "speech", "vote",
  "speech_direction"];
/* ninefix63-D: own-property deck lookup — "constructor"/"__proto__"/
   "toString" must not resolve through Object.prototype as fake boards. */
function deckFor(boardId) {
  return typeof boardId === "string" &&
    Object.prototype.hasOwnProperty.call(DECKS, boardId)
    ? DECKS[boardId] : null;
}
/* Sheriff on/off resolution (see header). boardId or size accepted. */
function sheriffEnabledFor(boardIdOrSize, sheriffOpt) {
  const deck = typeof boardIdOrSize === "number" ? null : deckFor(boardIdOrSize);
  const size = typeof boardIdOrSize === "number" ? boardIdOrSize
    : (deck ? deck.length : 0);
  if (size <= 6) return false; // 6人無警長 (absolute)
  if (sheriffOpt === false || sheriffOpt === "off" || sheriffOpt === "none") return false;
  if (sheriffOpt === true || sheriffOpt === "on" || sheriffOpt === "optional") return true;
  if (boardIdOrSize === "12-wolf-spirit") return false; // ninefix63 狼靈預設無警長（同 Bot）
  return size >= 10; // 8 default off; 10/12 default on
}
const BOT_NAMES = ["小琳", "阿軒", "Kiki", "大雄", "Shadow", "小夜", "夜神K", "小希", "阿明", "悠悠", "阿誠", "阿海", "小風", "菜菜", "月影", "阿飛"];

const isWolf = (r) => WOLF_ROLES.includes(r);
/* Hidden wolves （石像鬼/機械狼/假面） do not meet the pack: they
   neither learn the wolf seats nor are revealed to them. */
const isKnifeWolfRole = (r) => isWolf(r) && !HIDDEN_WOLF_ROLES.includes(r);
function wolfTeammatesFor(player, players) {
  if (!player || !isKnifeWolfRole(player.role)) return null;
  return players.filter((q) => isKnifeWolfRole(q.role)).map((q) => q.seat);
}
const isGod = (r) => GOD_ROLES.includes(r);
const isVillager = (r) => r === "平民";

function shuffle(arr, rnd) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class Game {
  /* players: [{seat,name,isBot,connected,ready,botTakeover}] (mutated in place,
     role/alive added here). emit(event, onlySeat|null) supplied by rooms.js;
     event objects are plain JSON. Personalized state is built by rooms. */
  constructor(boardId, players, emit, opts) {
    opts = opts || {};
    if (!deckFor(boardId)) throw new Error("unsupported_board"); /* ninefix63-D */
    this.boardId = boardId;
    this.size = deckFor(boardId).length;
    this.players = players;
    this.emit = emit;
    this.rnd = opts.rnd || Math.random;
    /* 網殺標準時間：undefined=逐階段標準秒數；0=停用（測試）；>0=統一覆寫 */
    this.phaseTimeoutMs = opts.phaseTimeoutMs;
    this.sheriffOpt = opts.sheriff;
    this.sheriffEnabled = sheriffEnabledFor(boardId, opts.sheriff);
    this.phase = "lobby"; // lobby|night|day|speech|vote|ended|sheriff_*|last_words|badge_transfer|boom_last_words
    this.day = 0;
    this.nightStep = null; // hybrid|magician|guard|gargoyle|wolves|wolf_beauty|witch|seer|dreamer|crow|black_market|gift_use
    this.pending = {}; // seat -> action for current step
    this.night = null;
    this.witchSaveLeft = 1;
    this.witchPoisonLeft = 1;
    this.lastGuardTarget = null;
    this.speechOrder = [];
    this.speechIdx = 0;
    this._turnDone = null; // continuation after current turn phase
    this._turnSeconds = 120;
    this.votes = {}; // seat -> targetSeat (0 = abstain)
    this.winner = null; // wolf|good
    this.lastDeaths = [];
    this.timer = null;
    /* --- sheriff / boom / knight / beauty state (public unless noted) --- */
    this.sheriffSeat = 0;        // 0 = no sheriff
    this.badgeSwallowed = false;
    this.sheriffCandidates = []; // active candidates (signup minus withdrawn)
    this.sheriffWithdrawn = [];
    this.sheriffSignup = {};     // seat -> bool (current signup round)
    this.sheriffVotes = {};      // seat -> candidate seat (0 abstain)
    this.sheriffPkCandidates = [];
    this.electionDone = !this.sheriffEnabled;
    this.electionPending = false; // boom #1: resume next day
    this._electionPendingMode = null; // "signup" | "speech"
    this._electionEligible = []; // seats allowed in election (incl. unannounced dead)
    this.sheriffBoomCount = 0;   // booms during this election (2 = swallow)
    this.boomCountToday = 0;
    this.pendingBadgeTransfer = null; // {fromSeat, cause, next}
    this.knightUsed = false;
    this.whiteWolfUsed = false;
    this.charmTarget = null;     // 狼美人 latest charm (secret; own state only)
    this.lastCharmTarget = null;
    this.pendingShot = null; // {seat, role, cause} hunter/狼王 awaiting target
    this.deferredShots = []; // night shots held until after announce
    this._deathCtx = null;
    this.pendingNightDeaths = null; // deaths awaiting day_announce
    this.unannouncedDeathSeats = []; // masked as alive in public state
    this.firstNightLastWordsDone = false;
    this.reflectUsed = false; // 惡靈騎士 one-time reflect
    this.dreamTarget = null;
    this.lastDreamTarget = null;
    this.crowTarget = null;
    this.lastCrowTarget = null;
    this.gargoyleChecked = [];
    this.pendingGraveInfo = null;
    /* --- batch-4 roles / flow state --- */
    this.hybridModel = null;     // 混子榜樣 seat (secret; own state only)
    this.magicianSwapped = [];   // seats ever swapped (secret; magician only)
    this.blackMarketGift = null; // {seat,item,used,day} (merchant+holder only)
    this.bearRoar = null;        // {day, roar} public, latest dawn
    this.speechDirection = null; // "forward"|"reverse", latest choice
    /* --- batch-5 roles / flow state (secret unless noted) --- */
    this.lastFearTarget = null;  // 夢魘 cannot fear same seat twice running
    this.fearedSeat = null; this.fearedDay = 0; // tonight's feared seat
    this.wolfLadyUsed = false;   // 狼妃 seal consumed on first reflect
    this.princeUsed = false; this.princeImmuneDay = 0; // 王子逆轉 (public)
    this.sealedNight = 0;        // 血月 boom: gods sealed that night (public)
    this.returnPending = false;  // 血月 last wolf exiled: return-knife night
    this.returnDone = false;
    this.mechLearnedRole = ""; this.mechLearnedSeat = 0; // 機械狼模仿 (own only)
    this.mechPoisonLeft = 1; this.mechGuardPoisonUsed = false;
    this.lastMechGuardTarget = null;
    this.danceUsed = [];         // seats that have entered the 舞池
    this.lastMaskCheck = null; this.lastMaskGive = null;
    this.trickUsed = []; this.trickEmptyLast = false;
    this.trickSwap = null; this.trickSwapDay = 0; // tonight's exile swap pair
    /* --- batch-6 roles / flow state (secret unless noted) --- */
    this.mechs = {};             // seat -> 大機/小機/覺醒 entry (own only)
    this.mechJoinedNight = 0;    // 小機入狼隊嗰晚 (both learned 狼人）
    this.invincibleKnifeNight = 0;
    this._packNotified = {};     // seat -> joined night already announced to pack
    this.phantom = null;         // 幻影侍衞 {seat,form,formNight,guardLast,huntUsed}
    this.gaze = []; this.gazeUsed = []; this.gazeHolder = null;
    this.fatherDevourNight = 0; this.daughterGazeNight = 0;
    this.fatherJoined = false;
    this.monkShield = []; this.monkSanctionLast = null;
    this.sanctionTarget = null; this.sanctionDay = 0;
    this.sanctionImmune = []; this.sanctionImmuneNight = 0;
    this.saintLast = null; this.saintShielded = false;
    this.possessed = null; this.possessedUsed = [];
    this.vampireLives = 2;
    this.priestLast = null; this.priestLost = false;
    /* --- batch-8 state (secret unless noted) --- */
    this.lockedWinner = null;    // G1C: first achieved win locks
    this.lovers = [];            // 丘比特情侶 seats
    this.cupidFaction = null;    // good|wolf|third (cupid + lovers)
    this.brideTrio = null;       // {bride,groom,witness}
    this.giftStock = { lion: [], whiteWitch: [] };
    this.giftGiven = { lion: {}, whiteWitch: {} }; // seat -> gift
    this.giftHolders = {};       // seat -> [{gift,from,day,used}]
    this.shieldActive = {};      // seat -> night day shield is active
    this.whiteCatPending = [];   // {seat,cause,sinceDay,fromExile}
    this.giftPrinceUsed = false; this.giftPrinceImmuneDay = 0;
    this.assassinMarks = [];     // {holder,target,day,dueNight,source}
    this.bomb = null;            // {holder,stage,chain,receivedDay}
    this.traderGifts = null;     // {check,poison,gun} recipient seats
    this.traderUsed = {};        // check|poison|gun -> bool
    this.traderFaction = null;   // null until night 2, then good|wolf
    this.whiteCards = {};        // seat -> {faction,form,convertedBy,convertedNight,auto,formPending}
    this.ozUsed = { dorothy: false, badWitch: false };
    this.ozChecks = { dorothy: [], badWitch: [] }; // [{day,seats,results}]
    this.whiteAutoDone = false;
    this.whiteExiledDay1 = false;
    this.whiteMilkDeaths = 0;    // 白牌奶穿 deaths in first 2 nights
    this.robotUsed = false;
    this.qinUsed = { burn: false, terracotta: false };
    this.xiangUsed = { travel: false, history: false };
    this.skillLost = {};         // seat -> true （焚書救起失技 Q1)
    this.pendingBurnDeath = null; // {seat,day} 焚中狼翌日死 (Q2/Q2b)
    this.terracottaImmune = null; // {seat,day}
    this.shadowMaster = null;    // seat
    this.shadowMasterRole = null;
    this.shadowInherited = false;
    this.shadowInheritNight = 0;
    this.shadowWitch = { saveLeft: 1, poisonLeft: 1 };
    this.shadowGuardLast = null;
    this.revengeFaction = null;  // good|wolf(helping)|third(pair)
    this.revengeUsed = false;
    this.infected = {};          // seat -> night infected （殭屍 only)
    this.pendingDayChoice = null; // {kind:"direction",seat,role} paused chain
    this.pendingPrinceChoice = null; // {seat,tally,crowBonus} paused vote
    this.deferredActions = [];   // night direction choices, after announce
    this._lastWordsKind = null;  // first_night|boom|exile
    this.stats = {};
    this.log = [];
    this.mvp = null;
    /* ninefix63 狼靈幻境 state. wolfSpirit.possessedSeat is SECRET:
       never emitted/logged/action-flagged before game_over. The other
       fields become public only via the exile flip announcement. */
    this.wolfSpirit = null; // {possessedSeat, iceSealNight, fireExtraNight, boomBanDay, firePendingSeat}
    this.poisonerPoisonLeft = 1; // 毒師全程1瓶（規則書建議，Bot同）
    this.lastSeerResult = null; /* ninefix64 預言家自己查驗結果（重連 resync，只入本人 flags） */
    this._wolfSpiritPoisonHintDay = 0;
  }

  bySeat(seat) { return this.players.find((p) => p.seat === seat) || null; }
  /* ninefix63 狼靈 helpers (secret possessedSeat stays server-side) */
  isWolfSpirit() { return this.boardId === "12-wolf-spirit"; }
  wolfSpiritPossessedSeat() {
    return this.isWolfSpirit() && this.wolfSpirit
      ? this.wolfSpirit.possessedSeat : 0;
  }
  wolfSpiritSealedTonight() { // 冰封夜：只封預言家+毒師（平衡版，公開）
    return !!(this.isWolfSpirit() && this.wolfSpirit &&
      this.wolfSpirit.iceSealNight === this.day);
  }
  wolfSpiritFireExtraTonight() {
    return !!(this.isWolfSpirit() && this.wolfSpirit &&
      this.wolfSpirit.fireExtraNight === this.day);
  }
  /* ninefix64 狼靈公開狀態（翻牌後先有值；附身/毒藥數永遠唔入）。
     rooms.stateFor 頂層俾所有人+觀戰，actionFlags 再加毒師自己毒藥數。 */
  wolfSpiritPublicState() {
    if (!this.isWolfSpirit() || !this.wolfSpirit) return undefined;
    return {
      iceSealNight: this.wolfSpirit.iceSealNight || undefined,
      fireExtraNight: this.wolfSpirit.fireExtraNight || undefined,
      boomBanDay: this.wolfSpirit.boomBanDay || undefined,
      firePendingSeat: this.wolfSpirit.firePendingSeat || undefined,
    };
  }
  wolfSpiritBoomBannedToday() {
    return !!(this.isWolfSpirit() && this.wolfSpirit &&
      this.wolfSpirit.boomBanDay === this.day);
  }
  addScore(seat, n) { this.stats[seat] = (this.stats[seat] || 0) + n; }
  logEv(text) { this.log.push({ day: this.day, phase: this.phase, text }); }
  alive() { return this.players.filter((p) => p.alive); }
  /* Bot effectiveFaction: 混子 follows its model's faction once it has
     recognised one; unrecognised hybrid counts good/villager side.
     Knife/teammates/boom stay role-based (hybrid never knives, does
     not know the pack, and cannot boom in a real-player room). */
  /* Faction for win-group membership: wolf | good | third.
     Batch-8 overrides: cupid group follows the lovers (C1), bride
     trio is third, white cards follow conversion, trader follows
     his night-2 determination, shadow follows his master, revenge
     is opposite the shadow's master (helping wolf = "wolf" for
     scoring but see countingWolf H1), zombie is third. */
  effectiveFaction(p) {
    if (!p) return "good";
    if (this.brideTrio && this.brideTrioSeats().includes(p.seat))
      return "third";
    if (p.role === "鬼魅新娘") return "third";
    if (this.cupidFaction &&
        (p.role === "丘比特" || this.lovers.includes(p.seat)))
      return this.cupidFaction;
    if (p.role === "白牌") {
      const w = this.whiteCards[p.seat];
      return w && w.faction ? w.faction : "third";
    }
    if (p.role === "超級黑商") return this.traderFaction || "good";
    if (p.role === "殭屍") return "third";
    if (p.role === "影子") {
      if (this.shadowPair()) return "third";
      if (this.shadowMaster) return this.shadowMasterFaction();
      return "good";
    }
    if (p.role === "復仇者") {
      if (this.shadowPair()) return "third";
      return this.revengeFaction || "good";
    }
    if (p.role === "混子") {
      if (this.shadowHybridMutual()) return "good"; // H8 mutual
      if (this.hybridModel) {
        const m = this.bySeat(this.hybridModel);
        if (m) {
          if (m.role === "影子" && !this.shadowMaster) return "good";
          return this.effectiveFaction(m) === "wolf" ? "wolf" : "good";
        }
      }
      return "good";
    }
    return isWolf(p.role) ? "wolf" : "good";
  }
  isEffectiveWolf(p) { return this.effectiveFaction(p) === "wolf"; }
  brideTrioSeats() {
    if (!this.brideTrio) return [];
    return [this.brideTrio.bride, this.brideTrio.groom,
      this.brideTrio.witness].filter(Boolean);
  }
  shadowPair() {
    const sh = this.players.find((q) => q.role === "影子");
    const rv = this.players.find((q) => q.role === "復仇者");
    return !!(sh && rv && this.shadowMaster === rv.seat);
  }
  shadowHybridMutual() {
    const sh = this.players.find((q) => q.role === "影子");
    const hy = this.players.find((q) => q.role === "混子");
    return !!(sh && hy && this.shadowMaster === hy.seat &&
      this.hybridModel === sh.seat);
  }
  shadowMasterFaction() {
    if (!this.shadowMaster) return "good";
    if (this.shadowPair()) return "third";
    if (this.shadowHybridMutual()) return "good";
    const m = this.bySeat(this.shadowMaster);
    if (!m) return "good";
    if (m.role === "混子") {
      // Shadow inherits the hybrid: follows the hybrid's model (H8).
      if (!this.hybridModel) return "good";
      const model = this.bySeat(this.hybridModel);
      return model && isWolf(model.role) ? "wolf" : "good";
    }
    return isWolf(m.role) ? "wolf" : "good";
  }
  /* Pit （計坑）: "god" | "villager" | null. Wolf faction never pits
     except the trader (S1 god pit even after joining the wolves). */
  pitOf(p) {
    if (!p) return null;
    if (p.role === "超級黑商") return "god"; // S1/S2
    if (this.brideTrio && this.brideTrioSeats().includes(p.seat))
      return null;
    if (p.role === "鬼魅新娘" || p.role === "殭屍") {
      return p.role === "殭屍" ? "villager" : null; // Z6
    }
    if (this.cupidFaction &&
        (p.role === "丘比特" || this.lovers.includes(p.seat))) {
      if (this.cupidFaction !== "good") return null; // C4
      return isGod(p.role) ? "god" : "villager";
    }
    if (p.role === "白牌") {
      const w = this.whiteCards[p.seat];
      if (!w || !w.faction) return "villager"; // O8
      if (w.faction === "wolf") return null;
      return w.auto ? "villager" : "god"; // 神牌佔神坑
    }
    if (p.role === "影子") {
      if (!this.shadowInherited) return null; // H3
      const mr = this.shadowMasterRole;
      if (mr === "混子" || mr === "復仇者") return null; // H8/pair
      if (isWolf(mr)) return null;
      return isGod(mr) ? "god" : "villager";
    }
    if (p.role === "復仇者") {
      if (this.shadowPair()) return null;
      return this.revengeFaction === "good" ? "god" : null; // H1/H2
    }
    if (p.role === "混子" && this.shadowHybridMutual()) return null;
    if (this.effectiveFaction(p) === "wolf") return null;
    return isGod(p.role) ? "god" : "villager";
  }
  /* Counts toward "wolves not yet eliminated" for the good win.
     Revenge helping wolves does NOT count (H1: kill the 3 wolves
     and good wins); third parties block separately (C2/B1/Z4). */
  countingWolf(p) {
    if (!p || this.effectiveFaction(p) !== "wolf") return false;
    if (p.role === "復仇者") return false;
    return true;
  }
  /* Seer check result: third parties, untransformed shadow, revenge,
     zombie, unconverted white and bride trio all read gold water
     (B6/H1); 秦始皇 reads wolf (role card). */
  seerCheckWolf(p) {
    if (!p) return false;
    if (p.role === "影子" && !this.shadowInherited) return false;
    if (p.role === "復仇者") return false;
    return this.effectiveFaction(p) === "wolf";
  }
  /* Third-party groups still alive that block the good win. */
  thirdBlockersAlive() {
    const aliveSeat = (s) => {
      const q = this.bySeat(s); return q && q.alive;
    };
    if (this.cupidFaction === "third") {
      const cupid = this.players.find((q) => q.role === "丘比特");
      if ((cupid && cupid.alive) || this.lovers.some(aliveSeat))
        return true;
    }
    if (this.brideTrio && this.brideTrioSeats().some(aliveSeat))
      return true;
    if (this.shadowPair()) {
      const sh = this.players.find((q) => q.role === "影子");
      const rv = this.players.find((q) => q.role === "復仇者");
      if ((sh && sh.alive) || (rv && rv.alive)) return true;
    }
    const zom = this.players.find((q) => q.role === "殭屍");
    if (zom && zom.alive) return true;
    return false;
  }
  /* Seats in the winning group for a winner string (G2 scoring). */
  winnerSeats(winner) {
    if (winner === "zombie") {
      const z = this.players.find((q) => q.role === "殭屍");
      return z ? [z.seat] : [];
    }
    if (winner === "qin" || winner === "xiang" || winner === "revenge") {
      const role = winner === "qin" ? "秦始皇"
        : winner === "xiang" ? "項少龍" : "復仇者";
      const q = this.players.find((x) => x.role === role);
      return q ? [q.seat] : [];
    }
    if (winner === "third") {
      if (this.cupidFaction === "third") {
        const cupid = this.players.find((q) => q.role === "丘比特");
        return [cupid ? cupid.seat : 0].concat(this.lovers)
          .filter(Boolean);
      }
      if (this.brideTrio) return this.brideTrioSeats();
      if (this.shadowPair()) {
        return this.players
          .filter((q) => q.role === "影子" || q.role === "復仇者")
          .map((q) => q.seat);
      }
      return [];
    }
    return this.players
      .filter((q) => this.effectiveFaction(q) === winner)
      .map((q) => q.seat);
  }
  /* G1C: lock the first achieved win in settlement order. Called
     after every applied death and after infection/conversion. */
  lockWinnerIfDecided() {
    if (!this.lockedWinner) {
      const w = this.winnerNowRaw();
      if (w) this.lockedWinner = w;
    }
    return this.lockedWinner;
  }
  /* Identity as shown to 通靈師/機械狼查驗： a mech shows its learned
     role, or 機械狼 before learning (game.js psychicChecks). 大機/小機
     show slot 0; 覺醒機械狼 shows tonight's identity slot
     (skills33-b2 displayRoleForCheck). */
  displayRoleFor(p) {
    if (!p) return "";
    if (p.role === "機械狼" && this.mechLearnedRole) return this.mechLearnedRole;
    const e = this.mechs[p.seat];
    if (e && e.slots.length) {
      if (e.role === "覺醒機械狼" && e.identityIdx >= 0 &&
          e.slots[e.identityIdx]) return e.slots[e.identityIdx].role;
      return e.slots[0].role;
    }
    return p.role;
  }
  /* ---- batch-6 mech （大機/小機/覺醒機械狼） state (skills33-b2) ---- */
  mechEntryByRole(role) {
    return Object.values(this.mechs).find((e) => e.role === role) || null;
  }
  mechSlotRole(entry, idx) {
    const s = entry && entry.slots[idx || 0];
    return s ? s.role : "";
  }
  bothMechsLearnedWolf() {
    const big = this.mechEntryByRole("大機");
    const small = this.mechEntryByRole("小機");
    return !!(big && small && this.mechSlotRole(big, 0) === "狼人" &&
      this.mechSlotRole(small, 0) === "狼人");
  }
  /* Knife/double unlock (skills33-b2 computeUnlock verbatim logic):
     大機學小狼： 2 小狼出局後雙刀；小機學小狼： 2 小狼出局後單刀，
     大機再出局後雙刀；兩機都學小狼：小機學習翌晚入狼隊（無雙刀、
     當晚無敵刀），大機等所有其他狼出局後雙刀；冇學小狼： 2 小狼
     出局後單刀；覺醒：最後一狼先帶刀，身份係小狼且冇鎖定先雙刀。 */
  computeMechUnlock() {
    const smallWolves = this.players.filter((p) => p.role === "狼人");
    const deadSmall = smallWolves.filter((p) => !p.alive).length;
    const smallDone = smallWolves.length === 0 ||
      deadSmall >= Math.min(2, smallWolves.length);
    const both = this.bothMechsLearnedWolf();
    if (both && !this.mechJoinedNight) {
      const big = this.mechEntryByRole("大機");
      const small = this.mechEntryByRole("小機");
      this.mechJoinedNight = Math.max(big.slots[0].learnedNight,
        small.slots[0].learnedNight) + 1;
      this.invincibleKnifeNight = this.mechJoinedNight;
    }
    for (const e of Object.values(this.mechs)) {
      const me = this.bySeat(e.seat);
      const otherWolvesAlive = this.alive().filter((p) =>
        p.seat !== e.seat && this.isEffectiveWolf(p)).length;
      e.knifeUnlocked = false; e.doubleUnlocked = false;
      if (me && me.alive && e.slots.length) {
        if (e.role === "覺醒機械狼") {
          e.knifeUnlocked = otherWolvesAlive === 0;
          e.doubleUnlocked = e.knifeUnlocked && !e.locked &&
            e.identityNight === this.day &&
            this.mechSlotRole(e, e.identityIdx) === "狼人";
        } else if (both && e.role === "小機") {
          e.joinedWolfTeam = this.day >= this.mechJoinedNight;
          e.knifeUnlocked = e.joinedWolfTeam;
        } else if (both && e.role === "大機") {
          e.knifeUnlocked = otherWolvesAlive === 0;
          e.doubleUnlocked = e.knifeUnlocked;
        } else if (this.mechSlotRole(e, 0) === "狼人" && e.role === "大機") {
          e.knifeUnlocked = smallDone;
          e.doubleUnlocked = smallDone;
        } else if (this.mechSlotRole(e, 0) === "狼人" && e.role === "小機") {
          const big = this.mechEntryByRole("大機");
          const bigDead = !big || !this.bySeat(big.seat) ||
            !this.bySeat(big.seat).alive;
          e.knifeUnlocked = smallDone;
          e.doubleUnlocked = smallDone && bigDead;
        } else {
          e.knifeUnlocked = smallDone;
        }
      }
    }
  }
  /* Dynamic pack membership: knife wolves + 夜魘/狼女 always;
     小機 from his join night, 狼父 from his devour night. Hidden
     wolves （石像鬼/機械狼/假面/大機/覺醒/吸血鬼， unjoined 小機/狼父）
     neither see nor are seen by the pack. */
  isPackWolf(p) {
    if (!p) return false;
    // Batch-8 pack membership: trader after joining (S3), shadow
    // after inheriting a wolf master, converted white wolves and
    // the bad witch meet the pack; bride-trio / third-lover wolves
    // lose the pack (B4/C-third), white witch and Qin never meet it.
    if (p.role === "超級黑商") return this.traderFaction === "wolf";
    if (p.role === "影子")
      return this.shadowInherited && isWolf(this.shadowMasterRole);
    if (p.role === "白牌") {
      const w = this.whiteCards[p.seat];
      return !!(w && w.faction === "wolf");
    }
    if (p.role === "壞女巫") return true;
    if (!isWolf(p.role)) return false;
    if (this.brideTrio && this.brideTrioSeats().includes(p.seat))
      return false;
    if (this.cupidFaction === "third" && this.lovers.includes(p.seat))
      return false;
    if (p.role === "小機") {
      const e = this.mechs[p.seat];
      return !!(e && e.joinedWolfTeam);
    }
    if (p.role === "狼父") {
      return this.fatherJoined ||
        (this.fatherDevourNight > 0 && this.day >= this.fatherDevourNight);
    }
    return !HIDDEN_WOLF_ROLES.includes(p.role);
  }
  wolfTeammates(seat) {
    const me = this.bySeat(seat);
    if (!me || !this.isPackWolf(me)) return null;
    return this.players.filter((q) => this.isPackWolf(q)).map((q) => q.seat);
  }
  /* 狼父/狼女 know each other's seat (skills33-b4 mySteps info). */
  familyMateFor(p) {
    if (!p) return null;
    const other = p.role === "狼父" ? "狼女" : p.role === "狼女" ? "狼父" : null;
    if (!other) return null;
    const q = this.players.find((x) => x.role === other);
    return q ? q.seat : null;
  }
  /* Announce a hidden wolf joining the pack （小機/狼父） to pack
     members only, once, at the start of the join night. */
  notifyPackJoins() {
    const joins = [];
    const small = this.mechEntryByRole("小機");
    if (small && small.joinedWolfTeam && this.bySeat(small.seat) &&
        this.bySeat(small.seat).alive) joins.push(small.seat);
    const father = this.players.find((p) => p.role === "狼父");
    if (father && father.alive && this.isPackWolf(father)) joins.push(father.seat);
    const shadow = this.players.find((p) => p.role === "影子");
    if (shadow && shadow.alive && this.isPackWolf(shadow)) joins.push(shadow.seat);
    const trader = this.players.find((p) => p.role === "超級黑商");
    if (trader && trader.alive && this.isPackWolf(trader)) joins.push(trader.seat);
    for (const seat of joins) {
      if (this._packNotified[seat]) continue;
      this._packNotified[seat] = this.day;
      for (const w of this.players) {
        if (w.isBot || !this.isPackWolf(w)) continue;
        this.emit({ type: "wolf_team_joined", day: this.day, seat,
          wolfTeammates: this.wolfTeammates(w.seat) }, w.seat);
      }
    }
  }
  aliveWolves() {
    return this.alive().filter((p) => this.countingWolf(p));
  }
  /* Boom eligibility beyond role: bad witch only once her knife
     tier is reached (O7), converted white wolves / joined trader /
     wolf-inherited shadow may boom; third parties never do. */
  canBoom(p) {
    if (!p || NO_BOOM_ROLES.includes(p.role)) return false;
    if (p.role === "壞女巫") return this.ozKnifeTier(p) !== null &&
      this.knifeWolves().some((q) => q.seat === p.seat);
    if (p.role === "白牌") {
      const w = this.whiteCards[p.seat];
      return !!(w && w.faction === "wolf");
    }
    if (p.role === "超級黑商") return this.traderFaction === "wolf";
    if (p.role === "影子")
      return this.shadowInherited && isWolf(this.shadowMasterRole);
    if (!isWolf(p.role)) return false;
    if (this.brideTrio && this.brideTrioSeats().includes(p.seat))
      return false;
    if (this.cupidFaction === "third" && this.lovers.includes(p.seat))
      return false;
    return true;
  }
  /* Oz knife tier (O7): 1 small wolves, 2 auto white wolf + bad
     witch, 3 form white wolf. null = not a knife candidate. */
  ozKnifeTier(p) {
    if (!p) return null;
    if (p.role === "狼人" && this.boardId === "12-oz") return 1;
    if (p.role === "壞女巫") return 2;
    if (p.role === "白牌") {
      const w = this.whiteCards[p.seat];
      if (w && w.faction === "wolf") return w.auto ? 2 : 3;
    }
    return null;
  }
  qinKnifeUnlocked() {
    const qin = this.players.find((q) => q.role === "秦始皇");
    if (!qin) return false;
    const deadMates = this.players.filter((q) =>
      q.seat !== qin.seat && !q.alive && isWolf(q.role)).length;
    return deadMates >= 3;
  }
  giftItemOf(seat, gift) {
    return (this.giftHolders[seat] || [])
      .find((it) => it.gift === gift && !it.used) || null;
  }
  brideKnifeActor() {
    if (!this.brideTrio) return null;
    const singleWolves = this.alive()
      .some((q) => this.countingWolf(q));
    if (singleWolves) return null;
    for (const seat of this.brideTrioSeats()) {
      const q = this.bySeat(seat);
      if (q && q.alive) return q;
    }
    return null;
  }
  cupidSoloKnife() {
    if (this.cupidFaction !== "third") return null;
    const cupid = this.players.find((q) => q.role === "丘比特");
    if (!cupid || !cupid.alive) return null;
    const loversAlive = this.lovers.some((s) => {
      const q = this.bySeat(s); return q && q.alive;
    });
    return loversAlive ? null : cupid; // C3/C7
  }

  /* 發牌尊重身份迴避卡：每位真人可預先揀一個唔想抽中嘅身份（p.dodgeRole），
     回溯配牌保證唔派中；rooms dodge_role 已按牌堆容量把關唔會無解，
     隨機退回只係最後防線。板子組成不變，其他人照常可派中該身份。 */
  dealRoles() {
    const deck = DECKS[this.boardId];
    const players = this.players.slice().sort((a, b) => a.seat - b.seat);
    const avoid = players.map((p) => (!p.isBot && p.dodgeRole && deck.includes(p.dodgeRole)) ? p.dodgeRole : null);
    if (!avoid.some(Boolean)) return shuffle(deck, this.rnd);
    const order = shuffle(players.map((_, i) => i), this.rnd)
      .sort((a, b) => (avoid[b] ? 1 : 0) - (avoid[a] ? 1 : 0));
    const pool = deck.slice(), roles = new Array(players.length);
    const assign = (k) => {
      if (k >= order.length) return true;
      const i = order[k];
      const cand = shuffle(pool.map((r, j) => j).filter((j) => pool[j] !== avoid[i]), this.rnd);
      for (const j of cand) {
        const role = pool.splice(j, 1)[0];
        roles[i] = role;
        if (assign(k + 1)) return true;
        pool.splice(j, 0, role); roles[i] = undefined;
      }
      return false;
    };
    return assign(0) ? roles : shuffle(deck, this.rnd);
  }

  start() {
    const roles = this.dealRoles();
    this.players.slice().sort((a, b) => a.seat - b.seat)
      .forEach((p, i) => { p.role = roles[i]; p.alive = true; p.idiotFlipped = false; });
    // Batch-6 per-seat state (skills33-b2 S()).
    for (const p of this.players) {
      if (MECH2_ROLES.includes(p.role) && !this.mechs[p.seat]) {
        this.mechs[p.seat] = { seat: p.seat, role: p.role, slots: [],
          identityIdx: -1, identityNight: 0, prevIdentityIdx: -1,
          prevIdentityNight: 0, locked: false, knifeUnlocked: false,
          doubleUnlocked: false, joinedWolfTeam: false, shotFired: false };
      }
      if (p.role === "幻影侍衞" && !this.phantom) {
        this.phantom = { seat: p.seat, form: null, formNight: 0,
          guardTarget: null, guardLast: null, huntUsed: false,
          huntNight: 0, huntTarget: null };
      }
    }
    // Batch-8 setup: narnia gift draw 3/3/1 (panda holds from the
    // start, N3), white-card state.
    const lion = this.players.find((q) => q.role === "獅子");
    const whiteWitch = this.players.find((q) => q.role === "白女巫");
    const panda = this.players.find((q) => q.role === "熊貓");
    if (lion || whiteWitch || panda) {
      const deck = shuffle(NARNIA_GIFTS, this.rnd);
      this.giftStock.lion = deck.slice(0, 3);
      this.giftStock.whiteWitch = deck.slice(3, 6);
      if (panda) {
        this.giftHolders[panda.seat] = [{ gift: deck[6],
          from: "熊貓", day: 0, used: false }];
        if (deck[6] === "炸彈") {
          this.bomb = { holder: panda.seat, stage: 1,
            chain: [panda.seat], receivedDay: 0 };
        }
      }
    }
    for (const q of this.players) {
      if (q.role === "白牌" && !this.whiteCards[q.seat]) {
        this.whiteCards[q.seat] = { faction: null, form: null,
          convertedBy: null, convertedNight: 0, auto: false,
          formPending: false };
      }
    }
    /* ninefix63 狼靈附身：隨機1神（預/毒/騎/攝/白癡），本人+狼隊唔知。
       唔入 log、唔 emit、唔入 actionFlags；game_over 先揭曉。 */
    if (this.isWolfSpirit()) {
      const gods = this.players.filter((p) =>
        ["預言家", "毒師", "騎士", "攝夢人", "白癡"].includes(p.role));
      const picked = gods[Math.floor(this.rnd() * gods.length)];
      this.wolfSpirit = { possessedSeat: picked ? picked.seat : 0,
        iceSealNight: 0, fireExtraNight: 0, boomBanDay: 0,
        firePendingSeat: 0 };
      this.poisonerPoisonLeft = 1;
      this._wolfSpiritPoisonHintDay = 0;
    }
    this.logEv("遊戲開始 · " + this.size + "人局");
    this.emit({ type: "game_started", board: this.boardId, size: this.size });
    // Secrets: each player learns only their own role; wolves also teammates.
    for (const p of this.players) {
      if (p.isBot) continue;
      const ev = { type: "your_role", seat: p.seat, role: p.role };
      const mates = this.wolfTeammates(p.seat);
      if (mates) ev.wolfTeammates = mates; // 隱狼： no teammates revealed
      const fam = this.familyMateFor(p);
      if (fam) ev.familyMate = fam; // 狼父/狼女互知座位 (b4)
      // Batch-8 private setup info (own seat only).
      if (p.role === "白女巫") {
        ev.knownWolves = this.players
          .filter((q) => q.role === "狼人").map((q) => q.seat);
        ev.giftStock = this.giftStock.whiteWitch.slice();
      }
      if (p.role === "獅子") ev.giftStock = this.giftStock.lion.slice();
      if (p.role === "熊貓" && this.giftHolders[p.seat]) {
        ev.giftItems = this.giftHolders[p.seat].map((it) => it.gift);
      }
      this.emit(ev, p.seat);
    }
    this.beginNight();
  }

  /* ---- night ---- */
  beginNight() {
    this.day += 1;
    this.boomCountToday = 0;
    this.phase = "night";
    this.night = { guardTarget: null, wolfVotes: {}, wolfTarget: null, witchSave: false,
      witchPoison: null, seerTarget: null, gargoyleTarget: null, dreamTarget: null,
      crowTarget: null, charmTarget: null, hybridModel: null, magicianSwap: null,
      giftTarget: null, giftItem: null, giftUseTarget: null,
      fearTarget: null, sealTarget: null, huntTarget: null, psychicTarget: null,
      mechLearnTarget: null, mechSkillTarget: null, dancerPool: null,
      maskCheck: null, maskGive: null, trickSwapChoice: undefined,
      returnTarget: null, wolfSecondTarget: null,
      poisonerPoison: null, wolfSecondVotes: {}, // ninefix63
      mech2Actions: {}, phantomAction: null, fatherAction: null,
      daughterGaze: null, saintTarget: null, monkShield: null,
      monkSanction: null, priestTarget: null, demonTarget: null,
      // batch 8 choices
      ozChecks: {}, ozConverts: {}, whiteForms: {}, whiteGuard: {},
      whiteHunt: {}, qinAction: null, xiangAction: null,
      xiangSave: null, zombieTargets: null, brideKnife: null,
      cupidKnife: null, shadowKnife: null, alienActivate: null,
      narniaPoison: {}, bombPass: null, traderGiftUse: {},
      shadowInherit: null, seerResultDeferred: false };
    this.computeMechUnlock();
    // Shadow inherits the night after the master died (H4): private
    // notice of the master's role; wolf master joins the pack.
    const shadow = this.players.find((q) => q.role === "影子");
    if (shadow && shadow.alive && this.shadowMaster &&
        !this.shadowPair() && !this.shadowInherited &&
        this.shadowInheritNight && this.day >= this.shadowInheritNight) {
      this.shadowInherited = true;
      if (!shadow.isBot) {
        this.emit({ type: "shadow_result", day: this.day,
          masterSeat: this.shadowMaster,
          masterRole: this.shadowMasterRole,
          faction: this.effectiveFaction(shadow),
          hybridModel: this.shadowMasterRole === "混子"
            ? this.hybridModel : undefined }, shadow.seat);
      }
      if (this.isPackWolf(shadow)) this.notifyPackJoins();
    }
    // Super trader learns his faction on night 2 (S3/S6: result
    // only, not which recipient is a wolf); joining the wolves
    // gives pack knowledge + knife from tonight.
    const trader = this.players.find((q) => q.role === "超級黑商");
    if (trader && this.day >= 2 && this.traderGifts &&
        !this.traderFaction) {
      const recips = [this.traderGifts.check, this.traderGifts.poison,
        this.traderGifts.gun].map((seat) => this.bySeat(seat))
        .filter(Boolean);
      const anyWolf = recips.some((q) => isWolf(q.role));
      this.traderFaction = anyWolf ? "good" : "wolf";
      if (!trader.isBot) {
        this.emit({ type: "super_trader_result", day: this.day,
          faction: this.traderFaction,
          wolfTeammates: this.traderFaction === "wolf"
            ? this.wolfTeammates(trader.seat) : undefined },
          trader.seat);
      }
    }
    this.emit({ type: "night_begin", day: this.day });
    this.notifyPackJoins();
    /* 守墓人： second night on, learns previous day's exiled faction
       (role card). Private to the gravekeeper seat only. */
    if (this.pendingGraveInfo) {
      const gk = this.players.find((q) => q.role === "守墓人" && q.alive);
      if (gk && !gk.isBot) {
        this.emit(Object.assign({ type: "gravekeeper_result" }, this.pendingGraveInfo), gk.seat);
      }
      this.pendingGraveInfo = null;
    }
    this.nextNightStep();
  }
  nightSteps() {
    const steps = [];
    const has = (r) => this.alive()
      .some((p) => p.role === r && !this.skillLost[p.seat]);
    if (this.isWolfSpirit()) { // ninefix63 規則書夜序；騎士/白癡唔開眼
      if (has("攝夢人")) steps.push("dreamer");
      steps.push("wolves"); // 首夜只相認唔刀（submit 層擋）
      if (has("毒師")) steps.push("poisoner");
      if (has("預言家")) steps.push("seer");
      return steps;
    }
    // Bot NIGHT_ORDER: hybrid/mech-learn (night 1) -> 狼妃封鎖 (first) ->
    // 夢魘恐懼 (before wolves) -> 詭術師交換 -> magician -> guard ->
    // wolves (+gargoyle/beauty) -> witch -> seer/psychic -> dreamer ->
    // crow -> 獵魔人/舞者/假面/機械狼技能 -> merchant -> 血月迴刀 (post).
    // Batch 8 night-1 links first （丘比特/新娘/影子揀主人）, then
    // hybrid model, gift giving, oz check->convert->form (O1/O5),
    // Qin, scarecrow guard; extra knives/infection after the
    // standard steps. Xiang acts after dreamer so the travel
    // prediction can cover knife/poison/burn/dream (Q7).
    if (this.day === 1 && has("丘比特") && !this.lovers.length)
      steps.push("cupid");
    if (this.day === 1 && has("鬼魅新娘") && !this.brideTrio)
      steps.push("bride");
    if (this.day === 1 && has("影子") && !this.shadowMaster)
      steps.push("shadow_master");
    if (this.day === 1 && has("混子") && !this.hybridModel) steps.push("hybrid");
    if (has("獅子") && this.giftStock.lion.length &&
        this.alive().some((q) => q.role !== "獅子" &&
          !this.giftGiven.lion[q.seat])) steps.push("lion_gift");
    if (has("白女巫") && this.giftStock.whiteWitch.length &&
        this.alive().some((q) => !this.giftGiven.whiteWitch[q.seat]))
      steps.push("white_witch_gift");
    if (this.day === 1 && has("超級黑商") && !this.traderGifts)
      steps.push("super_trader");
    if (this.day <= 2 &&
        ((has("桃樂斯") && !this.ozUsed.dorothy) ||
         (has("壞女巫") && !this.ozUsed.badWitch))) {
      steps.push("oz_check");
      steps.push("oz_convert");
    }
    if (this.alive().some((q) => q.role === "白牌" &&
        this.whiteCards[q.seat] && this.whiteCards[q.seat].formPending))
      steps.push("white_form");
    if (has("秦始皇") && (!this.qinUsed.burn || !this.qinUsed.terracotta))
      steps.push("qin");
    if (this.shadowInheritStepKind() === "guard")
      steps.push("shadow_inherit");
    if (this.alive().some((q) => q.role === "白牌" &&
        this.whiteCards[q.seat] &&
        this.whiteCards[q.seat].form === "稻草人" &&
        this.whiteCards[q.seat].faction)) steps.push("white_guard");
    if (this.day === 1 && has("機械狼") && !this.mechLearnedRole) steps.push("mech_learn");
    if (this.day === 1 && this.alive().some((p) => MECH2_ROLES.includes(p.role) &&
        this.mechs[p.seat] &&
        this.mechs[p.seat].slots.length < (p.role === "覺醒機械狼" ? 2 : 1)))
      steps.push("mech2_learn");
    if (has("狼妃") && !this.wolfLadyUsed) steps.push("wolf_lady");
    if (has("夢魘")) steps.push("nightmare");
    if (has("詭術師")) steps.push("trickster");
    // Batch 6 (skills33-b4): 狼父凝視/噬殺、狼女繼承凝視、聖徒救贖、
    // 聖僧聖盾/聖裁、神父聖光、夜魘附身、幻影侍衞形態 — all resolve
    // at resolveNight; step order only sequences the private prompts.
    if (has("狼父") && (this.fatherDevourNight === this.day ||
        (!this.fatherJoined && has("狼女")))) steps.push("wolf_father");
    if (has("狼女") && this.daughterGazeNight &&
        this.day >= this.daughterGazeNight) steps.push("wolf_daughter");
    if (has("聖徒")) steps.push("saint");
    if (has("聖僧")) steps.push("monk");
    if (this.day >= 2 && has("神父") && !this.priestLost) steps.push("priest");
    if (this.day >= 2 && has("夜魘")) steps.push("demon");
    if (has("幻影侍衞")) steps.push("phantom");
    if (has("魔術師")) steps.push("magician");
    if (has("守衛")) steps.push("guard");
    if (has("石像鬼")) steps.push("gargoyle");
    steps.push("wolves");
    if (has("狼美人")) steps.push("wolf_beauty");
    if (has("女巫")) steps.push("witch");
    if (this.shadowInheritStepKind() === "witch")
      steps.push("shadow_inherit");
    // 覺醒 identity is chosen before seer/psychic so a check that
    // night displays tonight's identity (skills33-b2 pre order).
    if (this.day >= 2 && this.alive().some((p) =>
        MECH2_ROLES.includes(p.role) && this.mech2Actionable(p)))
      steps.push("mech2_skill");
    if (has("預言家")) steps.push("seer");
    if (this.shadowInheritStepKind() === "seer")
      steps.push("shadow_inherit");
    if (has("通靈師")) steps.push("psychic");
    if (has("攝夢人")) steps.push("dreamer");
    if (has("烏鴉")) steps.push("crow");
    if (has("項少龍") && (!this.xiangUsed.travel || !this.xiangUsed.history))
      steps.push("xiang");
    if (this.day >= 2 && has("獵魔人")) steps.push("hunter_demon");
    if (this.day >= 2 && has("舞者")) steps.push("dancer");
    if (this.day >= 2 && has("假面")) steps.push("mask");
    if (this.day >= 2 && has("機械狼") && this.mechSkillKind()) steps.push("mech_skill");
    if (has("黑市商人") && !this.blackMarketGift) steps.push("black_market");
    const gift = this.blackMarketGift;
    if (gift && !gift.used && gift.day < this.day && gift.item !== "免放逐") {
      const holder = this.bySeat(gift.seat);
      if (holder && holder.alive) steps.push("gift_use");
    }
    if (this.returnPending) steps.push("bloodmoon_return");
    // Batch-8 extra actions (choices collected here, applied in
    // resolveNight in the documented settlement order).
    if (this.alive().some((q) => q.role === "白牌" &&
        this.whiteCards[q.seat] &&
        this.whiteCards[q.seat].form === "獅子" &&
        this.whiteCards[q.seat].faction &&
        (this.day - this.whiteCards[q.seat].convertedNight) % 2 === 0))
      steps.push("white_hunt");
    if (this.brideKnifeActor()) steps.push("bride_knife");
    if (this.cupidSoloKnife()) steps.push("cupid_knife");
    if (this.shadowPair()) {
      const sh = this.players.find((q) => q.role === "影子");
      if (sh && sh.alive) steps.push("shadow_knife");
    }
    if (this.assassinMarks.some((m) => m.source === "異形票" &&
        m.dueNight === this.day && !m.decided)) {
      const wk = this.players.find((q) => q.role === "狼王");
      if (wk && wk.alive) steps.push("alien_kill");
    }
    if (has("殭屍")) steps.push("zombie_infect");
    if (this.day >= 2 && this.alive()
        .some((q) => this.giftItemOf(q.seat, "毒藥")))
      steps.push("narnia_poison");
    if (this.bomb && this.bomb.stage < 3 &&
        this.bomb.receivedDay < this.day) {
      const holder = this.bySeat(this.bomb.holder);
      if (holder && holder.alive) steps.push("bomb_pass");
    }
    if (this.day >= 2 && this.traderGifts &&
        ((this.bySeat(this.traderGifts.check) &&
          this.bySeat(this.traderGifts.check).alive &&
          !this.traderUsed.check) ||
         (this.bySeat(this.traderGifts.poison) &&
          this.bySeat(this.traderGifts.poison).alive &&
          !this.traderUsed.poison))) steps.push("trader_gift_use");
    return steps;
  }
  /* Knife holders: pack wolves (夜魘 only on night 1 — from night 2
     he possesses instead, skills33-b4 syncKnife) plus unlocked
     大機/小機/覺醒機械狼 (skills33-b2 computeUnlock). A sole
     surviving 石像鬼/機械狼 inherits the knife; 假面/吸血鬼 never
     knife. No knife holders = empty knife that night. */
  knifeWolves() {
    this.computeMechUnlock();
    if (this.boardId === "12-oz") {
      // O7 tier order: only the lowest living tier holds the knife.
      const tiers = this.alive()
        .map((p) => ({ p, tier: this.ozKnifeTier(p) }))
        .filter((x) => x.tier !== null);
      if (!tiers.length) return [];
      const min = Math.min(...tiers.map((x) => x.tier));
      return tiers.filter((x) => x.tier === min).map((x) => x.p);
    }
    const kw = this.alive().filter((p) =>
      (this.isPackWolf(p) && !(p.role === "夜魘" && this.day >= 2)) ||
      (MECH2_ROLES.includes(p.role) && this.mechs[p.seat] &&
        this.mechs[p.seat].knifeUnlocked) ||
      (p.role === "秦始皇" && this.qinKnifeUnlocked()));
    if (kw.length) return kw;
    const wolves = this.alive().filter((p) => isWolf(p.role));
    return wolves.length === 1 &&
      (wolves[0].role === "石像鬼" || wolves[0].role === "機械狼") ? wolves : [];
  }
  /* Learned active skill kind for a mech2 slot (skills33-b2
     slotActionStep): check/poison/guard/phantom/relearn, else null
     (passive: 獵人/狼王槍、狼人雙刀 via wolves step、平民等）. */
  mech2SlotKind(entry, slot) {
    if (!slot || this.day < slot.effectiveFrom) return null;
    if (MECH2_CHECK_ROLES.includes(slot.role)) {
      const unchecked = this.alive().some((p) => p.seat !== entry.seat &&
        !slot.checks.some((c) => c.seat === p.seat));
      return unchecked ? "check" : null;
    }
    if (slot.role === "女巫") return slot.poisonUsed ? null : "poison";
    if (slot.role === "守衛") return "guard";
    if (slot.role === "幻影侍衞") return "phantom";
    if (MECH2_RELEARN_ROLES.includes(slot.role))
      return slot.relearned ? null : "relearn";
    return null;
  }
  /* 覺醒 picks an identity every night from night 2 (even a passive
     one: display role + hunter shot follow the identity); 大機/小機
     act only when their slot has an active skill. */
  mech2Actionable(p) {
    const e = this.mechs[p.seat];
    if (!e || !e.slots.length) return false;
    if (e.role === "覺醒機械狼") return e.slots.length >= 2;
    return !!this.mech2SlotKind(e, e.slots[0]);
  }
  /* 機械狼 learned active skill kind from night 2 (role card No.17):
     check （通靈/預言） / poison （女巫， once) / guard （守衛）; learned
     獵人 shoots on death, learned 狼人 double-knives as sole wolf. */
  mechSkillKind() {
    if (this.mechLearnedRole === "通靈師" || this.mechLearnedRole === "預言家") return "check";
    if (this.mechLearnedRole === "女巫" && this.mechPoisonLeft > 0) return "poison";
    if (this.mechLearnedRole === "守衛") return "guard";
    return null;
  }
  /* Inherited shadow skill timing follows the master's own step:
     guard before the knife, witch after the knife, seer after. */
  shadowInheritStepKind() {
    const sh = this.players.find((q) => q.role === "影子");
    if (!sh || !sh.alive || !this.shadowInherited || this.shadowPair())
      return null;
    if (this.shadowMasterRole === "守衛") return "guard";
    if (this.shadowMasterRole === "女巫") {
      return (this.shadowWitch.saveLeft > 0 ||
        this.shadowWitch.poisonLeft > 0) ? "witch" : null;
    }
    if (this.shadowMasterRole === "預言家") return "seer";
    return null;
  }
  actorsFor(step) {
    if (step === "hybrid") return this.alive().filter((p) => p.role === "混子");
    if (step === "magician") return this.alive().filter((p) => p.role === "魔術師");
    if (step === "black_market") return this.alive().filter((p) => p.role === "黑市商人");
    if (step === "gift_use") {
      const holder = this.blackMarketGift ? this.bySeat(this.blackMarketGift.seat) : null;
      return holder && holder.alive ? [holder] : [];
    }
    if (step === "guard") return this.alive().filter((p) => p.role === "守衛");
    if (step === "gargoyle") return this.alive().filter((p) => p.role === "石像鬼");
    if (step === "wolves") return this.knifeWolves();
    if (step === "wolf_beauty") return this.alive().filter((p) => p.role === "狼美人");
    if (step === "witch") return this.alive().filter((p) => p.role === "女巫");
    if (step === "poisoner") return this.alive().filter((p) => p.role === "毒師"); // ninefix63
    if (step === "seer") return this.alive().filter((p) => p.role === "預言家");
    if (step === "dreamer") return this.alive().filter((p) => p.role === "攝夢人");
    if (step === "crow") return this.alive().filter((p) => p.role === "烏鴉");
    if (step === "mech_learn" || step === "mech_skill")
      return this.alive().filter((p) => p.role === "機械狼");
    if (step === "wolf_lady") return this.alive().filter((p) => p.role === "狼妃");
    if (step === "nightmare") return this.alive().filter((p) => p.role === "夢魘");
    if (step === "trickster") return this.alive().filter((p) => p.role === "詭術師");
    if (step === "psychic") return this.alive().filter((p) => p.role === "通靈師");
    if (step === "hunter_demon") return this.alive().filter((p) => p.role === "獵魔人");
    if (step === "dancer") return this.alive().filter((p) => p.role === "舞者");
    if (step === "mask") return this.alive().filter((p) => p.role === "假面");
    if (step === "bloodmoon_return")
      return this.players.filter((p) => p.role === "血月使徒");
    if (step === "mech2_learn")
      return this.alive().filter((p) => MECH2_ROLES.includes(p.role) &&
        this.mechs[p.seat] &&
        this.mechs[p.seat].slots.length < (p.role === "覺醒機械狼" ? 2 : 1));
    if (step === "mech2_skill")
      return this.alive().filter((p) => MECH2_ROLES.includes(p.role) &&
        this.mech2Actionable(p));
    if (step === "phantom") return this.alive().filter((p) => p.role === "幻影侍衞");
    if (step === "wolf_father") return this.alive().filter((p) => p.role === "狼父");
    if (step === "wolf_daughter") return this.alive().filter((p) => p.role === "狼女");
    if (step === "saint") return this.alive().filter((p) => p.role === "聖徒");
    if (step === "monk") return this.alive().filter((p) => p.role === "聖僧");
    if (step === "priest") return this.alive().filter((p) => p.role === "神父");
    if (step === "demon") return this.alive().filter((p) => p.role === "夜魘");
    // batch 8
    if (step === "cupid") return this.alive().filter((p) => p.role === "丘比特");
    if (step === "bride") return this.alive().filter((p) => p.role === "鬼魅新娘");
    if (step === "shadow_master" || step === "shadow_inherit" ||
        step === "shadow_knife")
      return this.alive().filter((p) => p.role === "影子");
    if (step === "lion_gift") return this.alive().filter((p) => p.role === "獅子");
    if (step === "white_witch_gift")
      return this.alive().filter((p) => p.role === "白女巫");
    if (step === "super_trader")
      return this.alive().filter((p) => p.role === "超級黑商");
    if (step === "oz_check" || step === "oz_convert") {
      return this.alive().filter((p) =>
        (p.role === "桃樂斯" && !this.ozUsed.dorothy) ||
        (p.role === "壞女巫" && !this.ozUsed.badWitch));
    }
    if (step === "white_form")
      return this.alive().filter((p) => p.role === "白牌" &&
        this.whiteCards[p.seat] && this.whiteCards[p.seat].formPending);
    if (step === "white_guard")
      return this.alive().filter((p) => p.role === "白牌" &&
        this.whiteCards[p.seat] &&
        this.whiteCards[p.seat].form === "稻草人" &&
        this.whiteCards[p.seat].faction);
    if (step === "white_hunt")
      return this.alive().filter((p) => p.role === "白牌" &&
        this.whiteCards[p.seat] &&
        this.whiteCards[p.seat].form === "獅子" &&
        this.whiteCards[p.seat].faction &&
        (this.day - this.whiteCards[p.seat].convertedNight) % 2 === 0);
    if (step === "qin") return this.alive().filter((p) => p.role === "秦始皇");
    if (step === "xiang") return this.alive().filter((p) => p.role === "項少龍");
    if (step === "bride_knife") {
      const a = this.brideKnifeActor();
      return a ? [a] : [];
    }
    if (step === "cupid_knife") {
      const a = this.cupidSoloKnife();
      return a ? [a] : [];
    }
    if (step === "alien_kill")
      return this.alive().filter((p) => p.role === "狼王");
    if (step === "zombie_infect")
      return this.alive().filter((p) => p.role === "殭屍");
    if (step === "narnia_poison")
      return this.alive().filter((p) => this.giftItemOf(p.seat, "毒藥"));
    if (step === "bomb_pass") {
      const holder = this.bomb ? this.bySeat(this.bomb.holder) : null;
      return holder && holder.alive ? [holder] : [];
    }
    if (step === "trader_gift_use") {
      if (!this.traderGifts) return [];
      return ["check", "poison"]
        .filter((k) => !this.traderUsed[k])
        .map((k) => this.bySeat(this.traderGifts[k]))
        .filter((q) => q && q.alive);
    }
    return [];
  }
  /* Own mech2 slot summary for the night prompt (owner only). */
  mech2PromptInfo(p) {
    const e = this.mechs[p.seat];
    if (!e) return null;
    return {
      slots: e.slots.map((slot, idx) => ({
        idx, role: slot.role, effective: this.day >= slot.effectiveFrom,
        skillKind: this.mech2SlotKind(e, slot),
        poisonLeft: slot.role === "女巫" && !slot.poisonUsed ? 1 : 0,
        antiPoison: slot.antiPoison, guardLast: slot.guardLast,
        huntUsed: !!slot.huntUsed,
        checkedSeats: slot.checks.map((c) => c.seat),
      })),
      identityIdx: e.identityIdx,
      prevIdentityIdx: (e.identityNight && e.identityNight < this.day)
        ? e.identityIdx : e.prevIdentityIdx,
      knifeUnlocked: !!e.knifeUnlocked,
      doubleUnlocked: !!e.doubleUnlocked,
    };
  }
  /* Xiang travel prediction (Q7): seats that would die tonight on
     the choices made so far (knife after guard/save, witch poison,
     burn on a non-wolf, consecutive dream), before his own save. */
  xiangPredictedDeaths() {
    const out = new Set();
    const wt = this.night ? this.night.wolfTarget : null;
    if (wt) {
      const guarded = this.night.guardTarget === wt;
      const saved = !!this.night.witchSave;
      if (!(guarded || saved) || (guarded && saved)) out.add(wt);
    }
    if (this.night && this.night.witchPoison) {
      const t = this.bySeat(this.night.witchPoison);
      if (t && t.role !== "秦始皇" && t.role !== "項少龍")
        out.add(t.seat);
    }
    const burn = this.night && this.night.qinAction &&
      this.night.qinAction.action === "burn"
      ? this.night.qinAction.target : null;
    if (burn) {
      const t = this.bySeat(burn);
      if (t && t.role !== "項少龍" && !isWolf(t.role)) out.add(burn);
    }
    if (this.night && this.night.dreamTarget &&
        this.night.dreamTarget === this.lastDreamTarget) {
      const t = this.bySeat(this.night.dreamTarget);
      if (t && t.role !== "秦始皇" && t.role !== "項少龍")
        out.add(t.seat);
    }
    return [...out].sort((a, b) => a - b);
  }
  nightPromptFor(p) {
    const ev = { type: "night_prompt", day: this.day, step: this.nightStep, role: p.role };
    if (this.nightStep === "witch") {
      ev.wolfTarget = this.night.wolfTarget;
      ev.saveLeft = this.witchSaveLeft;
      ev.poisonLeft = this.witchPoisonLeft;
    }
    if (this.nightStep === "guard") ev.lastGuardTarget = this.lastGuardTarget;
    if (this.nightStep === "wolf_beauty") ev.lastCharmTarget = this.lastCharmTarget;
    if (this.nightStep === "gargoyle") ev.checkedSeats = this.gargoyleChecked.slice();
    if (this.nightStep === "dreamer") ev.lastDreamTarget = this.lastDreamTarget;
    if (this.isWolfSpirit() && this.nightStep === "wolves") { // ninefix63
      ev.firstNightNoKnife = this.day === 1;
      ev.fireExtraKnife = this.wolfSpiritFireExtraTonight();
    }
    if (this.nightStep === "poisoner") { // ninefix63 own bottle + public seal
      ev.poisonLeft = this.poisonerPoisonLeft;
      ev.sealed = this.wolfSpiritSealedTonight();
    }
    if (this.isWolfSpirit() && this.nightStep === "seer")
      ev.sealed = this.wolfSpiritSealedTonight(); // ninefix63 公開冰封
    if (this.nightStep === "crow") ev.lastCrowTarget = this.lastCrowTarget;
    if (this.nightStep === "magician") ev.swappedSeats = this.magicianSwapped.slice();
    if (this.nightStep === "black_market") ev.giftItems = GIFT_ITEMS.slice();
    if (this.nightStep === "gift_use" && this.blackMarketGift) {
      ev.item = this.blackMarketGift.item;
      ev.giftDay = this.blackMarketGift.day;
    }
    if (this.nightStep === "nightmare") ev.lastFearTarget = this.lastFearTarget;
    if (this.nightStep === "mech_skill") {
      ev.learnedRole = this.mechLearnedRole;
      ev.skillKind = this.mechSkillKind();
      ev.mechPoisonLeft = this.mechPoisonLeft;
      ev.lastMechGuardTarget = this.lastMechGuardTarget;
    }
    if (this.nightStep === "dancer") ev.usedSeats = this.danceUsed.slice();
    if (this.nightStep === "mask") {
      ev.lastMaskCheck = this.lastMaskCheck;
      ev.lastMaskGive = this.lastMaskGive;
    }
    if (this.nightStep === "trickster") {
      ev.usedSeats = this.trickUsed.slice();
      ev.emptyLast = this.trickEmptyLast;
    }
    if (this.nightStep === "mech2_learn") {
      ev.learnCount = p.role === "覺醒機械狼" ? 2 : 1;
    }
    if (this.nightStep === "mech2_skill") ev.mech2 = this.mech2PromptInfo(p);
    if (this.nightStep === "phantom" && this.phantom) {
      ev.huntUsed = this.phantom.huntUsed;
      ev.guardLast = this.phantom.guardLast;
    }
    if (this.nightStep === "wolf_father") {
      ev.devour = this.fatherDevourNight === this.day;
      ev.familyMate = this.familyMateFor(p);
      ev.usedSeats = this.gazeUsed.slice();
    }
    if (this.nightStep === "wolf_daughter") {
      ev.familyMate = this.familyMateFor(p);
      ev.usedSeats = this.gazeUsed.slice();
    }
    if (this.nightStep === "saint") ev.lastTarget = this.saintLast;
    if (this.nightStep === "monk") {
      ev.shield = this.day <= 2;
      ev.sanction = this.day >= 2;
      ev.lastSanction = this.monkSanctionLast;
    }
    if (this.nightStep === "priest") ev.lastTarget = this.priestLast;
    if (this.nightStep === "demon") ev.usedSeats = this.possessedUsed.slice();
    // batch 8 prompts (own private info only)
    if (this.nightStep === "lion_gift") {
      ev.giftStock = this.giftStock.lion.slice();
      ev.givenSeats = Object.keys(this.giftGiven.lion).map(Number);
    }
    if (this.nightStep === "white_witch_gift") {
      ev.giftStock = this.giftStock.whiteWitch.slice();
      ev.givenSeats = Object.keys(this.giftGiven.whiteWitch).map(Number);
      ev.knownWolves = this.players
        .filter((q) => q.role === "狼人").map((q) => q.seat);
    }
    if (this.nightStep === "oz_check" || this.nightStep === "oz_convert") {
      const key = p.role === "桃樂斯" ? "dorothy" : "badWitch";
      ev.checks = this.ozChecks[key].map((c) => ({
        day: c.day, seats: c.seats.slice(),
        results: Object.assign({}, c.results) }));
      if (this.nightStep === "oz_convert" && this.night.ozChecks[p.seat]) {
        ev.tonightCheck = this.night.ozChecks[p.seat];
      }
    }
    if (this.nightStep === "white_form") {
      const w = this.whiteCards[p.seat];
      ev.faction = w ? w.faction : null;
      ev.forms = WHITE_FORMS.slice();
    }
    if (this.nightStep === "white_guard" ||
        this.nightStep === "white_hunt") {
      const w = this.whiteCards[p.seat];
      ev.faction = w ? w.faction : null;
      ev.form = w ? w.form : null;
    }
    if (this.nightStep === "qin") {
      ev.burnUsed = this.qinUsed.burn;
      ev.terracottaUsed = this.qinUsed.terracotta;
      ev.knifeUnlocked = this.qinKnifeUnlocked();
    }
    if (this.nightStep === "xiang") {
      ev.travelUsed = this.xiangUsed.travel;
      ev.historyUsed = this.xiangUsed.history;
      ev.predictedDeaths = this.xiangPredictedDeaths();
    }
    if (this.nightStep === "bride_knife") {
      ev.trio = this.brideTrioSeats();
    }
    if (this.nightStep === "shadow_knife") {
      const rv = this.players.find((q) => q.role === "復仇者");
      ev.partnerSeat = rv ? rv.seat : null;
    }
    if (this.nightStep === "alien_kill") {
      const m = this.assassinMarks.find((x) =>
        x.source === "異形票" && x.dueNight === this.day);
      ev.target = m ? m.target : null;
    }
    if (this.nightStep === "zombie_infect") {
      ev.infectedSeats = Object.keys(this.infected).map(Number);
    }
    if (this.nightStep === "bomb_pass" && this.bomb) {
      ev.stage = this.bomb.stage;
    }
    if (this.nightStep === "trader_gift_use" && this.traderGifts) {
      ev.item = this.traderGifts.check === p.seat ? "check" : "poison";
    }
    if (this.nightStep === "shadow_inherit") {
      ev.masterRole = this.shadowMasterRole;
      ev.skillKind = this.shadowInheritStepKind();
      if (ev.skillKind === "witch") {
        ev.wolfTarget = this.night.wolfTarget;
        ev.saveLeft = this.shadowWitch.saveLeft;
        ev.poisonLeft = this.shadowWitch.poisonLeft;
      }
      if (ev.skillKind === "guard") ev.lastGuardTarget = this.shadowGuardLast;
    }
    // 血月封神夜 is public (boom announced it); god prompts carry it.
    if (this.sealedNight === this.day && isGod(p.role)) ev.sealed = true;
    return ev;
  }
  nextNightStep() {
    const steps = this.nightSteps();
    const idx = this.nightStep === null ? 0 : steps.indexOf(this.nightStep) + 1;
    if (idx >= steps.length) { this.nightStep = null; this.resolveNight(); return; }
    this.nightStep = steps[idx];
    this.pending = {};
    const actors = this.actorsFor(this.nightStep);
    // Prompt entitled humans only; prompt content is secret per step.
    for (const p of actors) {
      if (p.isBot || p.botTakeover) continue;
      this.emit(this.nightPromptFor(p), p.seat);
    }
    this.emit({ type: "night_step", day: this.day, step: this.nightStep });
    this.armTimer(() => this.forceStep(), this.nightStep === "wolves" ? 30 : 25); /* 狼30秒／守女預25秒 */
    // Bots (and disconnected humans under bot takeover) act immediately.
    for (const p of actors) {
      if (p.isBot || p.botTakeover) this.submitNightAction(p.seat, this.botNightAction(p), true);
    }
    this.maybeAdvanceStep();
  }
  botNightAction(p) {
    const others = this.alive().filter((q) => q.seat !== p.seat);
    const nonWolf = others.filter((q) => !this.isEffectiveWolf(q));
    const pickFrom = (list) => list.length ? list[Math.floor(this.rnd() * list.length)].seat : null;
    if (this.nightStep === "hybrid") {
      // Bot hybrid picks a random other seat as its model on night 1.
      return { kind: "hybrid_model", target: pickFrom(others) };
    }
    if (this.nightStep === "magician") {
      // Bot magician swaps two never-swapped alive seats (may include self).
      const pool = this.alive().filter((q) => !this.magicianSwapped.includes(q.seat));
      if (pool.length < 2) return { kind: "magician_swap", targets: null };
      const a = pickFrom(pool);
      const b = pickFrom(pool.filter((q) => q.seat !== a));
      return { kind: "magician_swap", targets: [a, b] };
    }
    if (this.nightStep === "black_market") {
      // Bot merchant gifts a trusted good seat; server bots gift a
      // non-wolf-role seat a random item (gifting a wolf is a human risk).
      const pool = others.filter((q) => !isWolf(q.role));
      return { kind: "black_market_gift", target: pickFrom(pool.length ? pool : others),
        item: GIFT_ITEMS[Math.floor(this.rnd() * GIFT_ITEMS.length)] };
    }
    if (this.nightStep === "gift_use") {
      const item = this.blackMarketGift ? this.blackMarketGift.item : null;
      // Bot holder: 查驗 always; 毒藥 only on a strong read (here 50%).
      if (item === "毒藥" && this.rnd() >= 0.5) return { kind: "gift_use", target: null };
      return { kind: "gift_use", target: pickFrom(others) };
    }
    if (this.nightStep === "guard") {
      const c = this.alive().filter((q) =>
        this.redirNight(q.seat) !== this.lastGuardTarget);
      return { kind: "guard", target: pickFrom(c) };
    }
    if (this.nightStep === "wolves") {
      if (this.isWolfSpirit() && this.day === 1)
        return { kind: "wolf_kill", target: null }; // ninefix63 首夜唔刀
      const target = pickFrom(nonWolf);
      if (this.wolfSpiritFireExtraTonight()) { // ninefix63 第二刀只刀平民
        const civs = others.filter((q) => q.role === "平民" && q.seat !== target);
        const second = pickFrom(civs.length ? civs
          : nonWolf.filter((q) => q.seat !== target));
        return { kind: "wolf_kill", target, secondTarget: second };
      }
      // 機械狼模仿狼人： double knife on its knife night (role card).
      if (p.role === "機械狼" && this.mechLearnedRole === "狼人") {
        const second = pickFrom(nonWolf.filter((q) => q.seat !== target));
        if (second) return { kind: "wolf_kill", target, targets: [target, second] };
      }
      // 大機/小機/覺醒雙刀解鎖： second knife rides along (b2).
      const me2 = this.mechs[p.seat];
      if (me2 && me2.doubleUnlocked) {
        const second = pickFrom(nonWolf.filter((q) => q.seat !== target));
        if (second) return { kind: "wolf_kill", target, targets: [target, second] };
      }
      return { kind: "wolf_kill", target };
    }
    if (this.nightStep === "wolf_beauty") {
      // Bot charm: non-wolf, not last charm, not tonight's knife target.
      const c = nonWolf.filter((q) => this.redirNight(q.seat) !== this.lastCharmTarget &&
        q.seat !== this.night.wolfTarget);
      return { kind: "wolf_beauty_charm", target: pickFrom(c.length ? c : nonWolf.filter((q) => this.redirNight(q.seat) !== this.lastCharmTarget)) };
    }
    if (this.nightStep === "witch") {
      const save = this.night.wolfTarget && this.witchSaveLeft > 0 &&
        (this.day === 1 ? this.rnd() < 0.9 : this.rnd() < 0.5);
      return { kind: "witch", save: !!save, poison: null };
    }
    if (this.nightStep === "poisoner") { // ninefix63 Bot毒師：有毒先考慮，唔毒狼隊已知位以外亂毒
      if (this.poisonerPoisonLeft <= 0 || this.wolfSpiritSealedTonight())
        return { kind: "poisoner_poison", target: null };
      return { kind: "poisoner_poison",
        target: this.rnd() < 0.5 ? pickFrom(others) : null };
    }
    if (this.nightStep === "seer") return { kind: "seer_check", target: pickFrom(others) };
    if (this.nightStep === "gargoyle") {
      const fresh = others.filter((q) => !this.gargoyleChecked.includes(q.seat));
      return { kind: "gargoyle_check", target: pickFrom(fresh.length ? fresh : others) };
    }
    if (this.nightStep === "dreamer") {
      // Bot dreamer avoids consecutive dream (would dream-kill the target)
      const c = others.filter((q) => q.seat !== this.lastDreamTarget);
      return { kind: "dream", target: pickFrom(c.length ? c : others) };
    }
    if (this.nightStep === "crow") {
      const c = others.filter((q) => this.redirNight(q.seat) !== this.lastCrowTarget);
      return { kind: "crow_slander", target: pickFrom(c) };
    }
    if (this.nightStep === "nightmare") {
      const c = nonWolf.filter((q) => q.seat !== this.lastFearTarget);
      return { kind: "nightmare_fear", target: pickFrom(c.length ? c : others) };
    }
    if (this.nightStep === "wolf_lady") {
      return { kind: "wolf_lady_seal", target: pickFrom(nonWolf.length ? nonWolf : others) };
    }
    if (this.nightStep === "hunter_demon") {
      const wolves = others.filter((q) => this.isEffectiveWolf(q));
      const pool = wolves.length && this.rnd() < 0.5 ? wolves : others;
      return { kind: "hunter_demon_hunt", target: pickFrom(pool) };
    }
    if (this.nightStep === "psychic") {
      return { kind: "psychic_check", target: pickFrom(others) };
    }
    if (this.nightStep === "mech_learn") {
      // Bot learn pool: non-wolf seats (game.js botNightChoices).
      return { kind: "mech_learn", target: pickFrom(nonWolf.length ? nonWolf : others) };
    }
    if (this.nightStep === "mech_skill") {
      const kind = this.mechSkillKind();
      if (kind === "poison" && this.rnd() >= 0.5)
        return { kind: "mech_skill", target: null };
      if (kind === "guard") {
        const c = this.alive().filter((q) => q.seat !== this.lastMechGuardTarget);
        return { kind: "mech_skill", target: pickFrom(c) };
      }
      return { kind: "mech_skill",
        target: pickFrom(kind === "poison" && nonWolf.length ? nonWolf : others) };
    }
    if (this.nightStep === "dancer") {
      const unused = this.alive().filter((q) => !this.danceUsed.includes(q.seat));
      const pool = shuffle((unused.length >= 3 ? unused : this.alive())
        .map((q) => q.seat), this.rnd);
      return { kind: "dancer_pool", targets: pool.slice(0, Math.min(3, pool.length)) };
    }
    if (this.nightStep === "mask") {
      const checkPool = this.alive().filter((q) => q.seat !== this.lastMaskCheck);
      const pool = this.night.dancerPool || [];
      const inPool = (f) => pool.filter((s) => s !== this.lastMaskGive &&
        this.isEffectiveWolf(this.bySeat(s)) === f);
      const goods = inPool(false), wolves = inPool(true);
      let give = null;
      if (goods.length === 2 && wolves.length === 1) give = pickFrom(goods.map((s) => ({ seat: s })));
      else if (wolves.length === 2 && goods.length === 1) give = pickFrom(wolves.map((s) => ({ seat: s })));
      if (!give) {
        const c = this.alive().filter((q) => q.seat !== this.lastMaskGive);
        give = pickFrom(c);
      }
      return { kind: "mask_action", check: pickFrom(checkPool), target: give };
    }
    if (this.nightStep === "trickster") {
      if (!this.trickEmptyLast && this.rnd() < 0.2)
        return { kind: "trickster_swap", targets: [] };
      const unused = this.alive().filter((q) => !this.trickUsed.includes(q.seat));
      const pool = shuffle((unused.length >= 2 ? unused : this.alive())
        .map((q) => q.seat), this.rnd);
      return { kind: "trickster_swap", targets: pool.slice(0, 2) };
    }
    if (this.nightStep === "bloodmoon_return") {
      return { kind: "bloodmoon_return", target: pickFrom(this.alive()) };
    }
    if (this.nightStep === "mech2_learn") {
      const want = p.role === "覺醒機械狼" ? 2 : 1;
      return { kind: "mech2_learn",
        targets: shuffle(others.map((q) => q.seat), this.rnd).slice(0, want) };
    }
    if (this.nightStep === "mech2_skill") {
      const e = this.mechs[p.seat];
      let idx = 0;
      if (e.role === "覺醒機械狼") {
        const prev = (e.identityNight && e.identityNight < this.day)
          ? e.identityIdx : e.prevIdentityIdx;
        // Keep last night's identity unless its skill is spent (b2 bot).
        idx = (prev === 0 || prev === 1) &&
          this.mech2SlotKind(e, e.slots[prev]) ? prev
          : (this.mech2SlotKind(e, e.slots[1]) ? 1 : 0);
        if (prev === 0 || prev === 1) {
          const prevSlot = e.slots[prev];
          if (prevSlot && (prevSlot.role === "獵人" || prevSlot.role === "狼人"))
            idx = prev; // passive identity: switching only locks skills
        }
      }
      const slot = e.slots[idx];
      const kind = this.mech2SlotKind(e, slot);
      const act = { kind: "mech2_skill", identityIdx: idx, target: null };
      if (!kind) return act;
      if (kind === "check") {
        const fresh = others.filter((q) =>
          !slot.checks.some((c) => c.seat === q.seat));
        act.target = pickFrom(fresh.length ? fresh : others);
      } else if (kind === "poison") {
        act.target = this.rnd() < 0.6 ? pickFrom(nonWolf.length ? nonWolf : others) : null;
      } else if (kind === "guard") {
        act.target = slot.guardLast !== p.seat ? p.seat
          : pickFrom(this.alive().filter((q) => q.seat !== slot.guardLast));
      } else if (kind === "phantom") {
        act.form = "guard";
        act.target = slot.guardLast !== p.seat ? p.seat
          : pickFrom(this.alive().filter((q) => q.seat !== slot.guardLast));
      } else if (kind === "relearn") {
        act.target = pickFrom(others.filter((q) => q.seat !== slot.targetSeat));
      }
      return act;
    }
    if (this.nightStep === "phantom") {
      const ph = this.phantom;
      if (ph && !ph.huntUsed && this.day >= 2 && this.rnd() < 0.35)
        return { kind: "phantom_form", form: "hunter", target: pickFrom(others) };
      const guardPool = this.alive().filter((q) =>
        !ph || q.seat !== ph.guardLast);
      return { kind: "phantom_form", form: "guard",
        target: ph && ph.guardLast !== p.seat ? p.seat : pickFrom(guardPool) };
    }
    if (this.nightStep === "wolf_father") {
      if (this.fatherDevourNight === this.day)
        return { kind: "wolf_father_devour",
          target: pickFrom(nonWolf.length ? nonWolf : others) };
      const mate = this.familyMateFor(p);
      const pool = this.alive().filter((q) => q.seat !== p.seat &&
        q.seat !== mate && !this.gazeUsed.includes(q.seat));
      const fallback = this.alive().filter((q) => q.seat !== p.seat && q.seat !== mate);
      return { kind: "wolf_father_gaze",
        targets: shuffle((pool.length >= 2 ? pool : fallback)
          .map((q) => q.seat), this.rnd).slice(0, 2) };
    }
    if (this.nightStep === "wolf_daughter") {
      const mate = this.familyMateFor(p);
      const pool = this.alive().filter((q) => q.seat !== p.seat &&
        q.seat !== mate && !this.gazeUsed.includes(q.seat));
      const fallback = this.alive().filter((q) => q.seat !== p.seat && q.seat !== mate);
      return { kind: "wolf_daughter_gaze",
        targets: shuffle((pool.length >= 2 ? pool : fallback)
          .map((q) => q.seat), this.rnd).slice(0, 2) };
    }
    if (this.nightStep === "saint") {
      const wolves = others.filter((q) => this.isEffectiveWolf(q) &&
        q.seat !== this.saintLast);
      const pool = others.filter((q) => q.seat !== this.saintLast);
      // Bot saint prefers a wolf (redeeming good kills the saint, b4).
      return { kind: "saint_redeem",
        target: wolves.length && this.rnd() < 0.8 ? pickFrom(wolves)
          : pickFrom(pool.length ? pool : others) };
    }
    if (this.nightStep === "monk") {
      const act = { kind: "monk", targets: null, target: null };
      if (this.day <= 2) {
        const goods = shuffle(this.alive()
          .filter((q) => !this.isEffectiveWolf(q)).map((q) => q.seat), this.rnd);
        const any = shuffle(this.alive().map((q) => q.seat), this.rnd);
        act.targets = (goods.length >= 3 ? goods : any).slice(0, 3);
      }
      if (this.day >= 2) {
        const wolves = others.filter((q) => this.isEffectiveWolf(q) &&
          q.seat !== this.monkSanctionLast);
        const pool = others.filter((q) => q.seat !== this.monkSanctionLast);
        act.target = pickFrom(wolves.length ? wolves : pool);
      }
      return act;
    }
    if (this.nightStep === "priest") {
      const dark = others.filter((q) =>
        (q.role === "夜魘" || q.role === "吸血鬼") && q.seat !== this.priestLast);
      const pool = others.filter((q) => q.seat !== this.priestLast);
      return { kind: "priest_holy",
        target: dark.length && this.rnd() < 0.6 ? pickFrom(dark) : pickFrom(pool) };
    }
    if (this.nightStep === "demon") {
      const pool = this.alive().filter((q) => !this.possessedUsed.includes(q.seat));
      const gods = pool.filter((q) => !this.isEffectiveWolf(q) && isGod(q.role));
      return { kind: "demon_possess",
        target: pickFrom(gods.length ? gods : (pool.length ? pool : this.alive())) };
    }
    // ---- batch 8 bot actions ----
    if (this.nightStep === "cupid") {
      const pool = shuffle(this.alive().map((q) => q.seat), this.rnd);
      return { kind: "cupid_lovers", targets: pool.slice(0, 2) };
    }
    if (this.nightStep === "bride") {
      const pool = shuffle(others.map((q) => q.seat), this.rnd);
      return { kind: "bride_choose", groom: pool[0], witness: pool[1] };
    }
    if (this.nightStep === "shadow_master") {
      return { kind: "shadow_master", target: pickFrom(others) };
    }
    if (this.nightStep === "lion_gift") {
      const pool = others.filter((q) => !this.giftGiven.lion[q.seat]);
      const goods = pool.filter((q) => this.effectiveFaction(q) === "good");
      return { kind: "lion_gift",
        gift: this.giftStock.lion[Math.floor(this.rnd() *
          this.giftStock.lion.length)],
        target: pickFrom(goods.length ? goods : pool) };
    }
    if (this.nightStep === "white_witch_gift") {
      const wolves = this.alive().filter((q) =>
        (q.role === "狼人" || q.seat === p.seat) &&
        !this.giftGiven.whiteWitch[q.seat]);
      const pool = this.alive()
        .filter((q) => !this.giftGiven.whiteWitch[q.seat]);
      return { kind: "white_witch_gift",
        gift: this.giftStock.whiteWitch[Math.floor(this.rnd() *
          this.giftStock.whiteWitch.length)],
        target: pickFrom(wolves.length ? wolves : pool) };
    }
    if (this.nightStep === "super_trader") {
      const pool = shuffle(others.map((q) => q.seat), this.rnd);
      return { kind: "super_trader_gifts",
        check: pool[0], poison: pool[1], gun: pool[2] };
    }
    if (this.nightStep === "oz_check") {
      const key = p.role === "桃樂斯" ? "dorothy" : "badWitch";
      const checked = new Set();
      this.ozChecks[key].forEach((c) => c.seats.forEach((x) => checked.add(x)));
      const pool = others.filter((q) => !checked.has(q.seat));
      return { kind: "oz_check",
        targets: shuffle((pool.length ? pool : others)
          .map((q) => q.seat), this.rnd).slice(0, 3) };
    }
    if (this.nightStep === "oz_convert") {
      const tonight = this.night.ozChecks[p.seat];
      const hit = tonight ? tonight.seats.find((seat) => {
        const q = this.bySeat(seat);
        return q && q.alive && q.role === "白牌" &&
          !(this.whiteCards[seat] && this.whiteCards[seat].faction);
      }) : null;
      return { kind: "oz_convert", target: hit || null };
    }
    if (this.nightStep === "white_form") {
      return { kind: "white_form",
        form: WHITE_FORMS[Math.floor(this.rnd() * WHITE_FORMS.length)] };
    }
    if (this.nightStep === "white_guard") {
      const w = this.whiteCards[p.seat];
      const same = this.alive().filter((q) =>
        this.effectiveFaction(q) === (w && w.faction));
      const pool = shuffle((same.length ? same : this.alive())
        .map((q) => q.seat), this.rnd);
      const targets = pool.slice(0, 2);
      if (!targets.includes(p.seat) && targets.length) targets[0] = p.seat;
      return { kind: "white_guard", targets };
    }
    if (this.nightStep === "white_hunt") {
      const w = this.whiteCards[p.seat];
      const diff = others.filter((q) =>
        this.effectiveFaction(q) !== (w && w.faction));
      return { kind: "white_hunt",
        target: pickFrom(diff.length ? diff : others) };
    }
    if (this.nightStep === "qin") {
      const goods = others.filter((q) => !isWolf(q.role));
      if (!this.qinUsed.burn && this.day >= 2 && goods.length &&
          this.rnd() < 0.75) {
        return { kind: "qin_action", action: "burn",
          target: pickFrom(goods) };
      }
      if (!this.qinUsed.terracotta) {
        const mates = others.filter((q) => isWolf(q.role));
        return { kind: "qin_action", action: "terracotta",
          target: mates.length && this.rnd() < 0.7
            ? pickFrom(mates) : p.seat };
      }
      if (!this.qinUsed.burn && goods.length) {
        return { kind: "qin_action", action: "burn",
          target: pickFrom(goods) };
      }
      return { kind: "qin_action", action: null, target: null };
    }
    if (this.nightStep === "xiang") {
      const predicted = this.xiangPredictedDeaths();
      if (!this.xiangUsed.travel && predicted.length &&
          (predicted.includes(p.seat) || this.day >= 2)) {
        return { kind: "xiang_action", action: "travel",
          target: predicted.includes(p.seat) ? p.seat : predicted[0] };
      }
      if (!this.xiangUsed.history) {
        const pool = shuffle(this.alive().map((q) => q.seat), this.rnd);
        return { kind: "xiang_action", action: "history",
          target: pickFrom(others), targets: pool.slice(0, 2) };
      }
      if (!this.xiangUsed.travel) {
        return { kind: "xiang_action", action: "travel",
          target: pickFrom(this.alive()) };
      }
      return { kind: "xiang_action", action: null, target: null };
    }
    if (this.nightStep === "bride_knife") {
      const trio = this.brideTrioSeats();
      return { kind: "bride_knife",
        target: pickFrom(others.filter((q) => !trio.includes(q.seat))) };
    }
    if (this.nightStep === "cupid_knife") {
      return { kind: "cupid_knife", target: pickFrom(others) };
    }
    if (this.nightStep === "shadow_knife") {
      const rv = this.players.find((q) => q.role === "復仇者");
      return { kind: "shadow_knife",
        target: pickFrom(others.filter((q) => !rv || q.seat !== rv.seat)) };
    }
    if (this.nightStep === "alien_kill") {
      return { kind: "alien_kill", activate: true };
    }
    if (this.nightStep === "zombie_infect") {
      const pool = others.filter((q) => !this.infected[q.seat]);
      return { kind: "zombie_infect",
        targets: shuffle(pool.map((q) => q.seat), this.rnd).slice(0, 2) };
    }
    if (this.nightStep === "narnia_poison") {
      return { kind: "narnia_poison",
        target: this.rnd() < 0.6 ? pickFrom(others) : null };
    }
    if (this.nightStep === "bomb_pass") {
      const diff = others.filter((q) =>
        this.effectiveFaction(q) !== this.effectiveFaction(p));
      return { kind: "bomb_pass",
        target: pickFrom(diff.length ? diff : others) };
    }
    if (this.nightStep === "trader_gift_use") {
      const item = this.traderGifts && this.traderGifts.check === p.seat
        ? "check" : "poison";
      if (item === "poison" && this.rnd() >= 0.5) {
        return { kind: "trader_gift_use", target: null };
      }
      return { kind: "trader_gift_use", target: pickFrom(others) };
    }
    if (this.nightStep === "shadow_inherit") {
      const kind = this.shadowInheritStepKind();
      if (kind === "seer") {
        return { kind: "shadow_inherit", target: pickFrom(others) };
      }
      if (kind === "guard") {
        const pool = this.alive()
          .filter((q) => q.seat !== this.shadowGuardLast);
        return { kind: "shadow_inherit",
          target: this.shadowGuardLast !== p.seat ? p.seat : pickFrom(pool) };
      }
      if (kind === "witch") {
        const save = this.night.wolfTarget &&
          this.shadowWitch.saveLeft > 0 && this.rnd() < 0.7;
        return { kind: "shadow_inherit", save: !!save,
          target: !save && this.shadowWitch.poisonLeft > 0 &&
            this.rnd() < 0.5 ? pickFrom(others) : null };
      }
      return { kind: "shadow_inherit", target: null };
    }
    return { kind: "pass" };
  }
  /* Magician swap redirection (Bot redir): tonight's swap pair, if any. */
  redirNight(seat) {
    const swap = this.night && this.night.magicianSwap;
    if (!seat || !swap) return seat || null;
    if (seat === swap[0]) return swap[1];
    if (seat === swap[1]) return swap[0];
    return seat;
  }
  /* Returns {ok} or {error}. action: {kind, target?, targets?, item?,
     save?, poison?} */
  submitNightAction(seat, action, isBot) {
    if (this.phase !== "night" || !this.nightStep) return { error: "not_night" };
    const p = this.bySeat(seat);
    // 血月迴刀 actor is the exiled （dead) bloodmoon seat itself.
    if (!p || (!p.alive && this.nightStep !== "bloodmoon_return"))
      return { error: "not_alive" };
    if (!this.actorsFor(this.nightStep).some((q) => q.seat === seat)) return { error: "not_your_step" };
    if (this.pending[seat]) return { error: "already_acted" };
    action = action || {};
    const targetOk = (t) => t === null || t === undefined ||
      (Number.isInteger(t) && this.bySeat(t) && this.bySeat(t).alive);
    if (this.nightStep === "hybrid") {
      // 首夜認榜樣： may pass (unrecognised = villager side, Bot).
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && action.target === seat) return { error: "bad_target" };
      this.night.hybridModel = action.target || null;
      if (action.target) this.hybridModel = action.target;
      this.maybeSetRevengeFaction();
      if (!p.isBot) {
        this.emit({ type: "hybrid_result", day: this.day,
          modelSeat: action.target || null }, seat);
      }
    } else if (this.nightStep === "magician") {
      // 交換兩人 (may pass; may include self); each seat swapped at
      // most once per game (Bot magicianSwapped).
      const targets = action.targets ||
        (action.target && action.target2 ? [action.target, action.target2] : null);
      if (!targets) {
        this.night.magicianSwap = null;
      } else {
        if (!Array.isArray(targets) || targets.length !== 2 ||
            targets[0] === targets[1] ||
            !targetOk(targets[0]) || !targets[0] ||
            !targetOk(targets[1]) || !targets[1]) {
          return { error: "bad_target" };
        }
        if (this.magicianSwapped.includes(targets[0]) ||
            this.magicianSwapped.includes(targets[1])) {
          return { error: "magician_swap_repeat" };
        }
        this.night.magicianSwap = [targets[0], targets[1]];
        if (!p.isBot) {
          this.emit({ type: "magician_result", day: this.day,
            targets: this.night.magicianSwap.slice() }, seat);
        }
      }
    } else if (this.nightStep === "black_market") {
      // 贈道具： may pass and retry a later night; item is merchant's pick.
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && action.target === seat) return { error: "bad_target" };
      if (action.target && !GIFT_ITEMS.includes(action.item)) {
        return { error: "bad_gift_item" };
      }
      this.night.giftTarget = action.target || null;
      this.night.giftItem = action.target ? action.item : null;
    } else if (this.nightStep === "gift_use") {
      // 幸運兒用道具 （查驗/毒藥）: may pass and keep the item.
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && action.target === seat) return { error: "bad_target" };
      this.night.giftUseTarget = action.target || null;
    } else if (this.nightStep === "guard") {
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && this.redirNight(action.target) === this.lastGuardTarget) return { error: "guard_repeat" };
      this.night.guardTarget = action.target || null;
    } else if (this.nightStep === "wolves") {
      /* ninefix63 狼靈首夜：狼隊只相認，唔可以刀人（公開規則，拒絕唔洩漏）。
         火狼王效果夜：每隻狼另投第二刀 secondTarget（或 targets[1]）；
         第二刀目標唔做身份驗證——刀神喺結算靜默失效，error 拒絕會洩漏神職。 */
      if (this.isWolfSpirit() && this.day === 1) {
        if (action.target || action.secondTarget ||
            (Array.isArray(action.targets) && action.targets.some(Boolean)))
          return { error: "wolf_spirit_first_night_no_knife" };
        for (const w of this.knifeWolves()) {
          if (!w.isBot) this.emit({ type: "wolf_vote", fromSeat: seat,
            target: null, firstNightNoKnife: true }, w.seat);
        }
      } else {
      if (!targetOk(action.target) || !action.target) return { error: "bad_target" };
      // 惡靈騎士/狼美人 cannot self-knife (role cards); other wolves may.
      if (p.role === "惡靈騎士" && action.target === seat) return { error: "evil_knight_no_self_knife" };
      if (p.role === "狼美人" && action.target === seat) return { error: "wolf_beauty_no_self_knife" };
      if (p.role === "狼女" && action.target === seat) return { error: "wolf_daughter_no_self_knife" };
      /* ninefix64 第二刀先驗證後記錄：被拒嘅提交唔留 wolfVotes，
         否則重投/逾時前票箱有幽靈第一刀。 */
      let wsSecond = null;
      if (this.wolfSpiritFireExtraTonight()) {
        wsSecond = action.secondTarget ||
          (Array.isArray(action.targets)
            ? action.targets.find((t) => t && t !== action.target) : null) || null;
        if (wsSecond && (!targetOk(wsSecond) || wsSecond === action.target))
          return { error: "bad_target" };
      /* ninefix64-merge: B/D 同修第二刀先驗後記，保留 B 版，D 版重複段已移除。 */
      }
      this.night.wolfVotes[seat] = action.target;
      if (wsSecond) this.night.wolfSecondVotes[seat] = wsSecond;
      // 機械狼模仿狼人 double knife: second target rides along.
      if (p.role === "機械狼" && this.mechLearnedRole === "狼人" &&
          Array.isArray(action.targets) && action.targets.length >= 2) {
        const second = action.targets.find((t) => t !== action.target);
        if (second && targetOk(second)) this.night.wolfSecondTarget = second;
      }
      // 大機/小機/覺醒雙刀 (b2 doubleUnlocked): second knife rides along.
      const me2 = this.mechs[seat];
      if (me2 && me2.doubleUnlocked &&
          Array.isArray(action.targets) && action.targets.length >= 2) {
        const second = action.targets.find((t) => t !== action.target);
        if (second && targetOk(second)) this.night.wolfSecondTarget = second;
      }
      // Knife wolves see each other's kill votes (secret channel;
      // 石像鬼 is not in it — it does not know the pack).
      for (const w of this.knifeWolves()) {
        if (!w.isBot) this.emit({ type: "wolf_vote", fromSeat: seat, target: action.target,
          secondTarget: this.night.wolfSecondVotes[seat] || null }, w.seat);
      }
      }
    } else if (this.nightStep === "wolf_beauty") {
      // 魅惑： may pass; cannot charm self or same seat two nights running
      // (role card). Target may be any other alive player (Bot bot-choice
      // restricts itself to non-wolves; human choice is not narrowed).
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && action.target === seat) return { error: "bad_target" };
      if (action.target && this.redirNight(action.target) === this.lastCharmTarget) return { error: "charm_repeat" };
      this.night.charmTarget = action.target || null;
    } else if (this.nightStep === "witch") {
      if (action.save && this.witchSaveLeft <= 0) return { error: "no_save_left" };
      if (action.poison && this.witchPoisonLeft <= 0) return { error: "no_poison_left" };
      if (action.save && action.poison) return { error: "save_and_poison" };
      if (!targetOk(action.poison)) return { error: "bad_target" };
      this.night.witchSave = !!action.save;
      /* Bot rule: witch cannot self-save on night 1 — save is cancelled
         and the potion is kept (nightResolve witchSave check). */
      if (this.night.witchSave && this.day === 1 &&
          this.redirNight(this.night.wolfTarget) === seat) {
        this.night.witchSave = false;
      }
      this.night.witchPoison = action.poison || null;
    } else if (this.nightStep === "seer") {
      /* ninefix63 冰封夜預言家可 pass；附身/冰封查唔到，唔畀相反資訊。
         附身同冰封回覆格式一致，唔可以由回覆分辨邊種。 */
      const wsSealed = this.wolfSpiritSealedTonight();
      if (wsSealed && !action.target) {
        this.night.seerTarget = null;
        this.lastSeerResult = { type: "seer_result", day: this.day,
          target: null, isWolf: null, unknown: true, sealed: true,
          text: "查唔到" }; /* ninefix64 */
        if (!p.isBot) this.emit(this.lastSeerResult, seat);
      } else {
      if (!targetOk(action.target) || !action.target || action.target === seat) return { error: "bad_target" };
      this.night.seerTarget = action.target;
      if (this.isWolfSpirit() &&
          (wsSealed || this.wolfSpiritPossessedSeat() === seat)) {
        this.lastSeerResult = { type: "seer_result", day: this.day,
          target: action.target, isWolf: null, unknown: true,
          sealed: wsSealed || undefined, text: "查唔到" }; /* ninefix64 */
        if (!p.isBot) this.emit(this.lastSeerResult, seat);
      } else {
      /* Swap-redirected check: result is for the actual (redirected)
         seat and is deferred to resolveNight (Bot seerKnown[redir]);
         unredirected checks keep the immediate result. Faction is
         effective (hybrid follows its model, Bot). */
      // Immediate result only when nothing can nullify/reflect it:
      // swap-redirect, 狼妃 seal reflect, 夢魘 fear, 血月 seal all
      // defer/suppress to resolveNight (skills33 b1 pre).
      const xiangMaySwap = this.players.some((q) =>
        q.role === "項少龍" && q.alive && !this.xiangUsed.history);
      if (xiangMaySwap) this.night.seerResultDeferred = true;
      if (!xiangMaySwap &&
          this.redirNight(action.target) === action.target &&
          action.target !== this.night.sealTarget &&
          seat !== this.night.fearTarget && this.sealedNight !== this.day) {
        const t = this.bySeat(action.target);
        if (this.seerCheckWolf(t)) this.addScore(seat, 2);
        this.lastSeerResult = { type: "seer_result", day: this.day,
          target: action.target, isWolf: this.seerCheckWolf(t) }; /* ninefix64 */
        if (!p.isBot) this.emit(this.lastSeerResult, seat);
      }
      }
      }
    } else if (this.nightStep === "gargoyle") {
      if (!targetOk(action.target) || !action.target || action.target === seat) return { error: "bad_target" };
      this.night.gargoyleTarget = action.target;
      if (this.redirNight(action.target) === action.target &&
          seat !== this.night.fearTarget) {
        if (!this.gargoyleChecked.includes(action.target)) this.gargoyleChecked.push(action.target);
        const t = this.bySeat(action.target);
        if (isGod(t.role)) this.addScore(seat, 2);
        // Exact role, private to the gargoyle only (never shared with wolves).
        if (!p.isBot) {
          this.emit({ type: "gargoyle_result", day: this.day, target: action.target,
            role: t.role }, seat);
        }
      }
    } else if (this.nightStep === "dreamer") {
      // 攝夢人 must choose every night; cannot dream self (Bot pool),
      // except 狼靈幻境規則書明寫可守自己（ninefix63，只限呢板）。
      if (!targetOk(action.target) || !action.target ||
          (action.target === seat && !this.isWolfSpirit()))
        return { error: "bad_target" };
      this.night.dreamTarget = action.target;
    } else if (this.nightStep === "poisoner") {
      /* ninefix63 毒師：得毒冇解藥，全程1瓶，可唔用。冰封夜揀咗都
         唔消耗、唔生效（公開封印）；附身照收選擇，結算先失效+暗示，
         唔可以喺呢度拒絕/提示，否則洩漏附身。 */
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && this.poisonerPoisonLeft <= 0)
        return { error: "no_poison_left" };
      this.night.poisonerPoison =
        (action.target && !this.wolfSpiritSealedTonight())
          ? action.target : null;
      if (!p.isBot) this.emit({ type: "poisoner_result", day: this.day,
        target: action.target || null,
        sealed: this.wolfSpiritSealedTonight() || undefined,
        poisonLeft: this.poisonerPoisonLeft }, seat);
    } else if (this.nightStep === "crow") {
      // 烏鴉 may pass; cannot slander self or the same seat two nights running.
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && action.target === seat) return { error: "bad_target" };
      if (action.target && this.redirNight(action.target) === this.lastCrowTarget) return { error: "crow_repeat" };
      this.night.crowTarget = action.target || null;
    } else if (this.nightStep === "nightmare") {
      // 夢魘恐懼： mandatory, not self, not last night's target (b1).
      if (!targetOk(action.target) || !action.target || action.target === seat)
        return { error: "bad_target" };
      if (action.target === this.lastFearTarget) return { error: "fear_repeat" };
      this.night.fearTarget = action.target;
    } else if (this.nightStep === "wolf_lady") {
      // 狼妃封鎖： mandatory until a reflect consumes it (b1).
      if (!targetOk(action.target) || !action.target || action.target === seat)
        return { error: "bad_target" };
      this.night.sealTarget = action.target;
    } else if (this.nightStep === "hunter_demon") {
      // 獵魔人狩獵： optional from night 2 (b1).
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && action.target === seat) return { error: "bad_target" };
      this.night.huntTarget = action.target || null;
    } else if (this.nightStep === "psychic") {
      // 通靈師查驗真實身份；驗機械狼顯示模仿身份 (game.js).
      if (!targetOk(action.target) || !action.target || action.target === seat)
        return { error: "bad_target" };
      this.night.psychicTarget = action.target;
      if (this.redirNight(action.target) === action.target &&
          action.target !== this.night.sealTarget &&
          seat !== this.night.fearTarget && this.sealedNight !== this.day) {
        const t = this.bySeat(action.target);
        if (!p.isBot) {
          this.emit({ type: "psychic_result", day: this.day,
            target: action.target, role: this.displayRoleFor(t) }, seat);
        }
      }
    } else if (this.nightStep === "mech_learn") {
      // 機械狼首夜模仿一位玩家，獲得其技能 (role card No.17).
      if (!targetOk(action.target) || !action.target || action.target === seat)
        return { error: "bad_target" };
      const t = this.bySeat(action.target);
      this.night.mechLearnTarget = action.target;
      this.mechLearnedRole = t.role;
      this.mechLearnedSeat = t.seat;
      if (!p.isBot) {
        this.emit({ type: "mech_result", day: this.day,
          target: action.target, role: t.role }, seat);
      }
    } else if (this.nightStep === "mech_skill") {
      const kind = this.mechSkillKind();
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (kind === "check" &&
          (!action.target || action.target === seat))
        return { error: "bad_target" };
      if (kind === "poison" && action.target && action.target === seat)
        return { error: "bad_target" };
      if (kind === "guard" && action.target &&
          action.target === this.lastMechGuardTarget)
        return { error: "mech_guard_repeat" };
      this.night.mechSkillTarget = action.target || null;
      if (kind === "check" && action.target &&
          this.redirNight(action.target) === action.target &&
          seat !== this.night.fearTarget && !p.isBot) {
        const t = this.bySeat(action.target);
        this.emit({ type: "mech_check_result", day: this.day,
          target: action.target, role: this.displayRoleFor(t) }, seat);
      }
    } else if (this.nightStep === "dancer") {
      // 舞者舞池： 3 never-pooled seats (may include self); reuse only
      // when fewer than 3 unused alive seats remain (b4 fillPick).
      const targets = action.targets ||
        (action.target ? [action.target] : null);
      const need = Math.min(3, this.alive().length);
      if (!Array.isArray(targets) || targets.length !== need ||
          new Set(targets).size !== targets.length ||
          targets.some((t) => !targetOk(t) || !t)) {
        return { error: "bad_target" };
      }
      const unusedAlive = this.alive()
        .filter((q) => !this.danceUsed.includes(q.seat)).length;
      if (unusedAlive >= need &&
          targets.some((t) => this.danceUsed.includes(t))) {
        return { error: "dance_repeat" };
      }
      this.night.dancerPool = targets.slice();
    } else if (this.nightStep === "mask") {
      // 假面： check in-pool + give mask (flip pool faction), neither
      // may repeat last night's seat (b4). Either may pass.
      const check = action.check || null;
      const give = action.target || null;
      if (!targetOk(check) || !targetOk(give)) return { error: "bad_target" };
      if (check && check === this.lastMaskCheck) return { error: "mask_check_repeat" };
      if (give && give === this.lastMaskGive) return { error: "mask_give_repeat" };
      this.night.maskCheck = check;
      this.night.maskGive = give;
      if (seat !== this.night.fearTarget) {
        if (check) {
          this.lastMaskCheck = check;
          if (!p.isBot) {
            this.emit({ type: "mask_result", day: this.day, target: check,
              inPool: (this.night.dancerPool || []).includes(check) }, seat);
          }
        }
        if (give) this.lastMaskGive = give;
      }
    } else if (this.nightStep === "trickster") {
      // 詭術師交換放逐死亡： pair of never-swapped seats, or empty
      // swap (not two nights running) (b4).
      const targets = action.targets;
      if (!Array.isArray(targets)) return { error: "bad_target" };
      if (targets.length === 0) {
        if (this.trickEmptyLast) return { error: "trick_empty_repeat" };
        this.night.trickSwapChoice = [];
      } else {
        if (targets.length !== 2 || targets[0] === targets[1] ||
            targets.some((t) => !targetOk(t) || !t)) {
          return { error: "bad_target" };
        }
        const unusedAlive = this.alive()
          .filter((q) => !this.trickUsed.includes(q.seat)).length;
        if (unusedAlive >= 2 &&
            targets.some((t) => this.trickUsed.includes(t))) {
          return { error: "trick_repeat" };
        }
        this.night.trickSwapChoice = targets.slice();
      }
    } else if (this.nightStep === "bloodmoon_return") {
      // 血月迴刀： one living target (b1 post).
      if (!targetOk(action.target) || !action.target)
        return { error: "bad_target" };
      this.night.returnTarget = action.target;
    } else if (this.nightStep === "mech2_learn") {
      // 大機/小機首晚模仿 1 人，覺醒必須學 2 個技能 (b2 applyLearn).
      const e = this.mechs[seat];
      const want = p.role === "覺醒機械狼" ? 2 : 1;
      const targets = Array.isArray(action.targets) ? action.targets
        : (action.target ? [action.target] : []);
      if (targets.length !== want || new Set(targets).size !== targets.length ||
          targets.some((t) => !targetOk(t) || !t || t === seat)) {
        return { error: "bad_target" };
      }
      const learned = targets.map((t) => {
        const tp = this.bySeat(t);
        e.slots.push({ targetSeat: t, role: tp.role, learnedNight: this.day,
          effectiveFrom: this.day + 1, poisonUsed: false, antiPoison: 1,
          guardLast: null, checks: [], relearned: false, huntUsed: false,
          form: null, formNight: 0 });
        return { target: t, role: tp.role };
      });
      this.computeMechUnlock();
      if (!p.isBot) {
        this.emit({ type: "mech2_result", day: this.day, learned }, seat);
      }
    } else if (this.nightStep === "mech2_skill") {
      /* ninefix64-D: reject a malformed target before the identity
         switch below mutates e.identityIdx/locked on an error path. */
      if (!targetOk(action.target)) return { error: "bad_target" };
      const e = this.mechs[seat];
      let idx = 0;
      if (e.role === "覺醒機械狼") {
        idx = action.identityIdx;
        if (idx !== 0 && idx !== 1) return { error: "bad_identity" };
        const prevIdx = (e.identityNight && e.identityNight < this.day)
          ? e.identityIdx : e.prevIdentityIdx;
        const prevNight = (e.identityNight && e.identityNight < this.day)
          ? e.identityNight : e.prevIdentityNight;
        e.prevIdentityIdx = prevIdx;
        e.prevIdentityNight = prevNight;
        e.identityIdx = idx;
        e.identityNight = this.day;
        // Switching identity locks tonight's active skill (b2 pre).
        e.locked = (prevIdx === 0 || prevIdx === 1) &&
          prevNight === this.day - 1 && idx !== prevIdx;
      }
      const slot = e.slots[idx];
      const kind = e.locked ? null : this.mech2SlotKind(e, slot);
      const rec = { slotIdx: idx, kind, target: null, form: null };
      if (kind) {
        if (!targetOk(action.target)) return { error: "bad_target" };
        if (kind === "check") {
          if (!action.target || action.target === seat)
            return { error: "bad_target" };
          if (slot.checks.some((c) => c.seat === action.target))
            return { error: "mech_check_repeat" };
          rec.target = action.target;
          if (this.redirNight(action.target) === action.target &&
              seat !== this.night.fearTarget && !p.isBot) {
            const t = this.bySeat(action.target);
            slot.checks.push({ day: this.day, seat: action.target });
            this.emit({ type: "mech2_check_result", day: this.day,
              target: action.target,
              role: slot.role === "預言家"
                ? (this.isEffectiveWolf(t) ? "狼人" : "好人")
                : this.displayRoleFor(t) }, seat);
            rec.checkDone = true;
          }
        } else if (kind === "poison") {
          if (action.target && action.target === seat)
            return { error: "bad_target" };
          rec.target = action.target || null;
          if (rec.target) slot.poisonUsed = true; // chosen = spent (b2)
        } else if (kind === "guard") {
          if (action.target && action.target === slot.guardLast)
            return { error: "mech_guard_repeat" };
          rec.target = action.target || null;
        } else if (kind === "phantom") {
          rec.form = action.form === "hunter" ? "hunter" : "guard";
          if (rec.form === "guard" && action.target &&
              action.target === slot.guardLast)
            return { error: "phantom_guard_repeat" };
          if (rec.form === "hunter" && action.target &&
              action.target === seat)
            return { error: "bad_target" };
          rec.target = action.target || null;
          if (rec.form === "hunter" && rec.target && !slot.huntUsed)
            slot.huntUsed = true;
          else if (rec.form === "hunter" && slot.huntUsed) rec.target = null;
        } else if (kind === "relearn") {
          if (action.target && action.target === seat)
            return { error: "bad_target" };
          if (action.target) {
            const t = this.bySeat(action.target);
            e.slots[idx] = { targetSeat: action.target, role: t.role,
              learnedNight: this.day, effectiveFrom: this.day + 1,
              poisonUsed: false, antiPoison: 1, guardLast: null,
              checks: [], relearned: true, huntUsed: false,
              form: null, formNight: 0 };
            rec.relearned = { target: action.target, role: t.role };
            if (!p.isBot) {
              this.emit({ type: "mech2_result", day: this.day,
                learned: [rec.relearned], relearn: true }, seat);
            }
          }
        }
      }
      this.night.mech2Actions[seat] = rec;
      this.computeMechUnlock();
    } else if (this.nightStep === "phantom") {
      // 幻影侍衞每晚揀形態 (b2 applyPhantomForm).
      const form = action.form === "hunter" ? "hunter" : "guard";
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (form === "guard" && action.target &&
          this.phantom && action.target === this.phantom.guardLast)
        return { error: "phantom_guard_repeat" };
      if (form === "hunter" && action.target && action.target === seat)
        return { error: "bad_target" };
      this.night.phantomAction = { form, target: action.target || null };
    } else if (this.nightStep === "wolf_father") {
      if (this.fatherDevourNight === this.day) {
        // 噬殺： one living target, then joins the pack (b4).
        if (!targetOk(action.target) || !action.target ||
            action.target === seat) return { error: "bad_target" };
        this.night.fatherAction = { devour: action.target };
      } else {
        const targets = action.targets;
        const mate = this.familyMateFor(p);
        if (!Array.isArray(targets) || targets.length !== 2 ||
            targets[0] === targets[1] ||
            targets.some((t) => !targetOk(t) || !t || t === seat || t === mate))
          return { error: "bad_target" };
        const unusedAlive = this.alive().filter((q) => q.seat !== seat &&
          q.seat !== mate && !this.gazeUsed.includes(q.seat)).length;
        if (unusedAlive >= 2 &&
            targets.some((t) => this.gazeUsed.includes(t)))
          return { error: "gaze_repeat" };
        this.night.fatherAction = { gaze: targets.slice() };
      }
    } else if (this.nightStep === "wolf_daughter") {
      const targets = action.targets;
      const mate = this.familyMateFor(p);
      if (!Array.isArray(targets) || targets.length !== 2 ||
          targets[0] === targets[1] ||
          targets.some((t) => !targetOk(t) || !t || t === seat || t === mate))
        return { error: "bad_target" };
      const unusedAlive = this.alive().filter((q) => q.seat !== seat &&
        q.seat !== mate && !this.gazeUsed.includes(q.seat)).length;
      if (unusedAlive >= 2 &&
          targets.some((t) => this.gazeUsed.includes(t)))
        return { error: "gaze_repeat" };
      this.night.daughterGaze = targets.slice();
    } else if (this.nightStep === "saint") {
      // 救贖： mandatory, not self, not last night's target (b4).
      if (!targetOk(action.target) || !action.target ||
          action.target === seat) return { error: "bad_target" };
      if (action.target === this.saintLast) return { error: "saint_repeat" };
      this.night.saintTarget = action.target;
      this.saintLast = action.target;
    } else if (this.nightStep === "monk") {
      // 聖盾 (nights 1-2): 2 targets + optional 3rd reserve (only
      // counts if the saint redeems the monk tonight, b4).
      // 聖裁 (night 2+): one target, not last night's.
      /* ninefix64-D: validate both halves before mutating either. */
      let monkShield = null;
      if (this.day <= 2) {
        const targets = action.targets;
        if (!Array.isArray(targets) || targets.length < 2 ||
            targets.length > 3 || new Set(targets).size !== targets.length ||
            targets.some((t) => !targetOk(t) || !t))
          return { error: "bad_target" };
        monkShield = targets.slice();
      }
      if (this.day >= 2) {
        if (!targetOk(action.target) || !action.target ||
            action.target === seat) return { error: "bad_target" };
        if (action.target === this.monkSanctionLast)
          return { error: "sanction_repeat" };
        this.night.monkSanction = action.target;
      }
      if (monkShield) this.night.monkShield = monkShield;
    } else if (this.nightStep === "priest") {
      // 聖光： not self, not last night's target (b4).
      if (!targetOk(action.target) || !action.target ||
          action.target === seat) return { error: "bad_target" };
      if (action.target === this.priestLast) return { error: "priest_repeat" };
      this.night.priestTarget = action.target;
      this.priestLast = action.target;
    } else if (this.nightStep === "demon") {
      // 附身： one never-possessed player, may include self (b4).
      if (!targetOk(action.target) || !action.target)
        return { error: "bad_target" };
      const unusedAlive = this.alive()
        .filter((q) => !this.possessedUsed.includes(q.seat)).length;
      if (unusedAlive > 0 && this.possessedUsed.includes(action.target))
        return { error: "possess_repeat" };
      this.night.demonTarget = action.target;
    } else if (this.nightStep === "cupid") {
      const targets = action.targets;
      if (!Array.isArray(targets) || targets.length !== 2 ||
          targets[0] === targets[1] ||
          targets.some((t) => !targetOk(t) || !t)) {
        return { error: "bad_target" };
      }
      this.lovers = targets.slice();
      const cupid = p;
      const base = (q) => q.seat === cupid.seat ? "good"
        : isWolf(q.role) ? "wolf" : "good";
      const f0 = base(this.bySeat(targets[0]));
      const f1 = base(this.bySeat(targets[1]));
      this.cupidFaction = f0 === f1 ? f0 : "third";
      // Lovers learn each other, not the cupid (C5).
      for (const s2 of targets) {
        const q = this.bySeat(s2);
        if (q && !q.isBot) {
          this.emit({ type: "lover_result", day: this.day,
            partnerSeat: targets[0] === s2 ? targets[1] : targets[0] },
            s2);
        }
      }
      if (!p.isBot) {
        this.emit({ type: "cupid_result", day: this.day,
          lovers: targets.slice() }, seat);
      }
    } else if (this.nightStep === "bride") {
      const groom = action.groom ||
        (Array.isArray(action.targets) ? action.targets[0] : null);
      const witness = action.witness ||
        (Array.isArray(action.targets) ? action.targets[1] : null);
      if (!targetOk(groom) || !groom || groom === seat ||
          !targetOk(witness) || !witness || witness === seat ||
          witness === groom) return { error: "bad_target" };
      this.brideTrio = { bride: seat, groom, witness }; // B3B
      for (const s2 of this.brideTrioSeats()) {
        const q = this.bySeat(s2);
        if (q && !q.isBot) {
          this.emit({ type: "bride_result", day: this.day,
            bride: seat, groom, witness }, s2);
        }
      }
    } else if (this.nightStep === "shadow_master") {
      if (!targetOk(action.target) || !action.target ||
          action.target === seat) return { error: "bad_target" };
      this.shadowMaster = action.target;
      this.shadowMasterRole = this.bySeat(action.target).role;
      if (!p.isBot) {
        this.emit({ type: "shadow_result", day: this.day,
          masterSeat: action.target }, seat);
      }
      this.maybeSetRevengeFaction();
    } else if (this.nightStep === "lion_gift" ||
        this.nightStep === "white_witch_gift") {
      const isLion = this.nightStep === "lion_gift";
      const stock = isLion ? this.giftStock.lion
        : this.giftStock.whiteWitch;
      const given = isLion ? this.giftGiven.lion
        : this.giftGiven.whiteWitch;
      if (!NARNIA_GIFTS.includes(action.gift) ||
          !stock.includes(action.gift)) return { error: "bad_gift_item" };
      if (!targetOk(action.target) || !action.target)
        return { error: "bad_target" };
      if (isLion && action.target === seat) return { error: "bad_target" };
      if (given[action.target]) return { error: "gift_repeat" };
      stock.splice(stock.indexOf(action.gift), 1);
      given[action.target] = action.gift;
      const t = this.bySeat(action.target);
      const want = isLion ? "good" : "wolf";
      // Wrong faction: gift is consumed, recipient gets nothing,
      // giver is not told the outcome.
      if (this.effectiveFaction(t) === want) {
        if (!this.giftHolders[t.seat]) this.giftHolders[t.seat] = [];
        this.giftHolders[t.seat].push({ gift: action.gift,
          from: p.role, day: this.day, used: false });
        if (action.gift === "炸彈") {
          this.bomb = { holder: t.seat, stage: 1,
            chain: [t.seat], receivedDay: this.day };
        }
        if (!t.isBot) {
          this.emit({ type: "gift_received", day: this.day,
            gift: action.gift }, t.seat);
        }
      }
      if (!p.isBot) {
        this.emit({ type: "gift_given_result", day: this.day,
          gift: action.gift, target: action.target,
          stockLeft: stock.slice() }, seat);
      }
    } else if (this.nightStep === "super_trader") {
      const check = action.check, poison = action.poison,
        gun = action.gun;
      const seats = [check, poison, gun];
      if (seats.some((t) => !targetOk(t) || !t || t === seat) ||
          new Set(seats).size !== 3) return { error: "bad_target" };
      this.traderGifts = { check, poison, gun };
      // Recipients learn the item only, not the trader (S5).
      for (const [item, s2] of [["check", check],
          ["poison", poison], ["gun", gun]]) {
        const q = this.bySeat(s2);
        if (q && !q.isBot) {
          this.emit({ type: "trader_gift_received", day: this.day,
            item }, s2);
        }
      }
      if (!p.isBot) {
        this.emit({ type: "super_trader_result", day: this.day,
          gifts: { check, poison, gun } }, seat);
      }
    } else if (this.nightStep === "oz_check") {
      const targets = action.targets || [];
      if (!Array.isArray(targets) || targets.length > 3 ||
          new Set(targets).size !== targets.length ||
          targets.some((t) => !targetOk(t) || !t || t === seat)) {
        return { error: "bad_target" };
      }
      const key = p.role === "桃樂斯" ? "dorothy" : "badWitch";
      const results = {};
      for (const t of targets) {
        const q = this.bySeat(t);
        results[t] = q.role === "白牌" &&
          !(this.whiteCards[t] && this.whiteCards[t].faction);
      }
      const rec = { day: this.day, seats: targets.slice(), results };
      this.ozChecks[key].push(rec);
      this.night.ozChecks[seat] = rec;
      if (!p.isBot) {
        this.emit({ type: "oz_check_result", day: this.day,
          seats: targets.slice(), results }, seat);
      }
    } else if (this.nightStep === "oz_convert") {
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && action.target === seat)
        return { error: "bad_target" };
      this.night.ozConverts[seat] = action.target || null;
    } else if (this.nightStep === "white_form") {
      if (!WHITE_FORMS.includes(action.form))
        return { error: "bad_form" };
      const w = this.whiteCards[seat];
      w.form = action.form;
      w.formPending = false;
      if (!p.isBot) {
        this.emit({ type: "white_result", day: this.day,
          faction: w.faction, form: w.form }, seat);
      }
    } else if (this.nightStep === "white_guard") {
      const targets = action.targets || [];
      if (!Array.isArray(targets) || targets.length > 2 ||
          new Set(targets).size !== targets.length ||
          targets.some((t) => !targetOk(t) || !t)) {
        return { error: "bad_target" };
      }
      this.night.whiteGuard[seat] = targets.slice();
    } else if (this.nightStep === "white_hunt") {
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && action.target === seat)
        return { error: "bad_target" };
      this.night.whiteHunt[seat] = action.target || null;
    } else if (this.nightStep === "qin") {
      const act = action.action || null;
      if (act !== null && act !== "burn" && act !== "terracotta")
        return { error: "bad_action" };
      if (act === "burn" && this.qinUsed.burn)
        return { error: "skill_used" };
      if (act === "terracotta" && this.qinUsed.terracotta)
        return { error: "skill_used" };
      if (act && (!targetOk(action.target) || !action.target))
        return { error: "bad_target" };
      if (act === "burn" && action.target === seat)
        return { error: "bad_target" };
      this.night.qinAction = act
        ? { action: act, target: action.target } : null;
    } else if (this.nightStep === "xiang") {
      const act = action.action || null;
      if (act !== null && act !== "travel" && act !== "history")
        return { error: "bad_action" };
      if (act === "travel" && this.xiangUsed.travel)
        return { error: "skill_used" };
      if (act === "history" && this.xiangUsed.history)
        return { error: "skill_used" };
      if (act && (!targetOk(action.target) || !action.target))
        return { error: "bad_target" };
      if (act === "history") {
        const swap = action.targets || action.swap || null;
        if (swap !== null &&
            (!Array.isArray(swap) || swap.length !== 2 ||
             swap[0] === swap[1] ||
             swap.some((t) => !targetOk(t) || !t))) {
          return { error: "bad_target" };
        }
        this.xiangUsed.history = true;
        const t = this.bySeat(action.target);
        if (!p.isBot) {
          this.emit({ type: "xiang_result", day: this.day,
            action: "history", target: action.target,
            role: t.role }, seat);
        }
        if (swap) this.night.magicianSwap = swap.slice();
        this.night.xiangAction = { action: act,
          target: action.target, targets: swap };
      } else if (act === "travel") {
        this.xiangUsed.travel = true;
        this.night.xiangSave = action.target;
        this.night.xiangAction = { action: act, target: action.target };
        if (!p.isBot) {
          this.emit({ type: "xiang_result", day: this.day,
            action: "travel",
            predictedDeaths: this.xiangPredictedDeaths(),
            saveTarget: action.target }, seat);
        }
      } else {
        this.night.xiangAction = null;
      }
    } else if (this.nightStep === "bride_knife") {
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target &&
          this.brideTrioSeats().includes(action.target)) {
        return { error: "bad_target" };
      }
      this.night.brideKnife = action.target || null;
    } else if (this.nightStep === "cupid_knife") {
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && action.target === seat)
        return { error: "bad_target" };
      this.night.cupidKnife = action.target || null;
    } else if (this.nightStep === "shadow_knife") {
      const rv = this.players.find((q) => q.role === "復仇者");
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && (action.target === seat ||
          (rv && action.target === rv.seat))) {
        return { error: "bad_target" };
      }
      this.night.shadowKnife = action.target || null;
    } else if (this.nightStep === "alien_kill") {
      this.night.alienActivate = action.activate !== false;
    } else if (this.nightStep === "zombie_infect") {
      const targets = action.targets || [];
      if (!Array.isArray(targets) || targets.length > 2 ||
          new Set(targets).size !== targets.length ||
          targets.some((t) => !targetOk(t) || !t || t === seat)) {
        return { error: "bad_target" };
      }
      this.night.zombieTargets = targets.slice();
    } else if (this.nightStep === "narnia_poison") {
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && action.target === seat)
        return { error: "bad_target" };
      this.night.narniaPoison[seat] = action.target || null;
    } else if (this.nightStep === "bomb_pass") {
      if (!targetOk(action.target) || !action.target ||
          action.target === seat) return { error: "bad_target" };
      this.night.bombPass = action.target;
    } else if (this.nightStep === "trader_gift_use") {
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && action.target === seat)
        return { error: "bad_target" };
      const item = this.traderGifts.check === seat ? "check" : "poison";
      this.night.traderGiftUse[seat] = action.target || null;
      if (item === "check" && action.target) {
        this.traderUsed.check = true;
        const t = this.bySeat(action.target);
        if (!p.isBot) {
          this.emit({ type: "trader_check_result", day: this.day,
            target: action.target, role: this.displayRoleFor(t) }, seat);
        }
      }
    } else if (this.nightStep === "shadow_inherit") {
      const kind = this.shadowInheritStepKind();
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (kind === "seer" &&
          (!action.target || action.target === seat)) {
        return { error: "bad_target" };
      }
      if (kind === "guard" && action.target &&
          action.target === this.shadowGuardLast) {
        return { error: "guard_repeat" };
      }
      if (kind === "witch") {
        if (action.save && this.shadowWitch.saveLeft <= 0)
          return { error: "no_save_left" };
        if (action.target && this.shadowWitch.poisonLeft <= 0)
          return { error: "no_poison_left" };
        if (action.save && action.target)
          return { error: "save_and_poison" };
        if (action.target && action.target === seat)
          return { error: "bad_target" };
      }
      this.night.shadowInherit = { kind,
        target: action.target || null, save: !!action.save };
      if (kind === "seer" && action.target && !p.isBot) {
        const t = this.bySeat(action.target);
        this.emit({ type: "seer_result", day: this.day,
          target: action.target, isWolf: this.seerCheckWolf(t),
          inherited: true }, seat);
      }
    }
    this.pending[seat] = true;
    if (!isBot) this.maybeAdvanceStep();
    return { ok: true };
  }
  /* Revenge faction is set once the shadow's master (and hybrid
     model, for the mutual case) is known on night 1; he learns it
     privately that night. Opposite the master (H1/H2/H8). */
  maybeSetRevengeFaction() {
    if (this.revengeFaction || !this.shadowMaster) return;
    const rv = this.players.find((q) => q.role === "復仇者");
    if (!rv) return;
    if (this.shadowPair()) this.revengeFaction = "third";
    else if (this.shadowHybridMutual()) this.revengeFaction = "wolf";
    else {
      const mf = this.shadowMasterFaction();
      this.revengeFaction = mf === "wolf" ? "good" : "wolf";
    }
    if (!rv.isBot) {
      this.emit({ type: "revenge_result", day: this.day,
        faction: this.revengeFaction }, rv.seat);
    }
  }
  /* Oz conversions apply when both actors have chosen (O1-O3):
     collision on one white card kills it and spends both skills;
     a miss spends nothing. Converted whites pick a form in the
     following white_form step, usable the same night (O5). */
  applyOzConversions() {
    const dorothy = this.players.find((q) => q.role === "桃樂斯");
    const badWitch = this.players.find((q) => q.role === "壞女巫");
    const convs = [];
    if (dorothy && this.night.ozConverts[dorothy.seat]) {
      convs.push({ actor: dorothy, faction: "good",
        target: this.night.ozConverts[dorothy.seat] });
    }
    if (badWitch && this.night.ozConverts[badWitch.seat]) {
      convs.push({ actor: badWitch, faction: "wolf",
        target: this.night.ozConverts[badWitch.seat] });
    }
    if (convs.length === 2 && convs[0].target === convs[1].target) {
      const t = this.bySeat(convs[0].target);
      if (t && t.role === "白牌" &&
          !(this.whiteCards[t.seat] && this.whiteCards[t.seat].faction)) {
        this.ozUsed.dorothy = true;
        this.ozUsed.badWitch = true;
        this.night.ozClashDeath = t.seat;
        for (const c of convs) {
          if (!c.actor.isBot) {
            this.emit({ type: "oz_convert_result", day: this.day,
              target: t.seat, success: false, clash: true },
              c.actor.seat);
          }
        }
        return;
      }
    }
    for (const c of convs) {
      const t = this.bySeat(c.target);
      const key = c.actor.role === "桃樂斯" ? "dorothy" : "badWitch";
      if (t && t.alive && t.role === "白牌" &&
          !(this.whiteCards[t.seat] && this.whiteCards[t.seat].faction)) {
        const w = this.whiteCards[t.seat];
        w.faction = c.faction;
        w.convertedBy = c.actor.role;
        w.convertedNight = this.day;
        w.formPending = true;
        this.ozUsed[key] = true;
        if (!c.actor.isBot) {
          this.emit({ type: "oz_convert_result", day: this.day,
            target: t.seat, success: true, faction: c.faction },
            c.actor.seat);
        }
        if (!t.isBot) {
          this.emit({ type: "white_result", day: this.day,
            faction: c.faction, formPending: true }, t.seat);
        }
      } else if (!c.actor.isBot) {
        this.emit({ type: "oz_convert_result", day: this.day,
          target: c.target, success: false }, c.actor.seat);
      }
    }
  }
  maybeAdvanceStep() {
    if (this.phase !== "night" || !this.nightStep) return;
    const actors = this.actorsFor(this.nightStep);
    if (!actors.every((p) => this.pending[p.seat])) return;
    if (this.nightStep === "wolves") {
      // Majority of wolf kill votes; tie -> lowest seat target (deterministic).
      const tally = {};
      Object.values(this.night.wolfVotes).forEach((t) => { tally[t] = (tally[t] || 0) + 1; });
      let best = null, bestN = -1;
      Object.keys(tally).map(Number).sort((a, b) => a - b).forEach((t) => {
        if (tally[t] > bestN) { bestN = tally[t]; best = t; }
      });
      this.night.wolfTarget = best;
      if (this.wolfSpiritFireExtraTonight()) { // ninefix63 第二刀多數票
        const tally2 = {};
        Object.values(this.night.wolfSecondVotes || {})
          .forEach((t) => { tally2[t] = (tally2[t] || 0) + 1; });
        let best2 = null, best2N = -1;
        Object.keys(tally2).map(Number).sort((a, b) => a - b).forEach((t) => {
          if (tally2[t] > best2N) { best2N = tally2[t]; best2 = t; }
        });
        this.night.wolfSecondTarget = best2;
      }
    }
    if (this.nightStep === "oz_convert") this.applyOzConversions();
    this.clearTimer();
    this.nextNightStep();
  }
  forceStep() { // phase timeout: missing actors pass / bot-fill
    if (this.phase !== "night" || !this.nightStep) return;
    for (const p of this.actorsFor(this.nightStep)) {
      if (!this.pending[p.seat]) this.submitNightAction(p.seat, this.botNightAction(p), true);
    }
    this.maybeAdvanceStep();
  }
  /* Night resolution, Bot nightResolve order: magician swap redirects
     every target first; then wolf knife （惡靈騎士/夢遊 immune, guard,
     milk-through) -> witch poison (ignores guard/dream; 惡靈騎士
     reflect once) -> black-market gift (gifting a wolf-role seat kills
     the merchant) -> gift use （查驗/毒藥） -> consecutive dream death
     -> seer-check reflect （惡靈騎士， once). Deaths then run the chain.
     Deferred seer/gargoyle results (swap-redirected) emit here with
     the actual seat. Bear roar broadcasts at dawn after the chain,
     before sheriff signup / death announcement (skills33 bearCheck). */
  resolveNight() {
    const initial = [];
    const dead = new Set();
    const addDeath = (seat, cause) => {
      if (seat && !dead.has(seat) && this.bySeat(seat) && this.bySeat(seat).alive) {
        dead.add(seat); initial.push({ seat, cause });
      }
    };
    /* Batch-5 pre-resolution (skills33 b1/b4 pre): 夢魘 fear and 血月
       seal nullify tonight's god skills; 狼妃 seal reflects seer/
       psychic/witch-poison/guard aimed at the sealed seat back onto
       the caster (consumed on first reflect); 詭術師+魔術師 swapping
       the same pair cancels both. Fear/seal never stop the wolf
       knife, witch save (seal only), merchant gift, or hybrid. */
    const roleSeat = (r) => {
      const q = this.players.find((x) => x.role === r);
      return q ? q.seat : null;
    };
    const fearedSeat = this.night.fearTarget || null;
    this.fearedSeat = fearedSeat; this.fearedDay = this.day;
    if (fearedSeat) this.lastFearTarget = fearedSeat;
    const sealed = this.sealedNight === this.day;
    const nullified = (role) => {
      const s = roleSeat(role);
      return (s && s === fearedSeat) || (sealed && isGod(role));
    };
    let trickPair = Array.isArray(this.night.trickSwapChoice) &&
      this.night.trickSwapChoice.length === 2
      ? this.night.trickSwapChoice.slice() : null;
    if (roleSeat("詭術師") && roleSeat("詭術師") === fearedSeat) trickPair = null;
    if (trickPair) {
      for (const s of trickPair)
        if (!this.trickUsed.includes(s)) this.trickUsed.push(s);
      this.trickEmptyLast = false;
    } else if (Array.isArray(this.night.trickSwapChoice) &&
        this.night.trickSwapChoice.length === 0) {
      this.trickEmptyLast = true;
    }
    if (this.night.magicianSwap &&
        roleSeat("魔術師") && roleSeat("魔術師") === fearedSeat) {
      this.night.magicianSwap = null; // feared magician: swap nullified
    }
    if (trickPair && this.night.magicianSwap &&
        trickPair.slice().sort().join() ===
          this.night.magicianSwap.slice().sort().join()) {
      trickPair = null;
      this.night.magicianSwap = null; // same pair: both cancelled (b4)
    }
    const redir = (seat) => this.redirNight(seat);
    if (this.night.magicianSwap) {
      for (const seat of this.night.magicianSwap) {
        if (!this.magicianSwapped.includes(seat)) this.magicianSwapped.push(seat);
      }
    }
    const sealT = this.night.sealTarget || null;
    let reflected = false;
    let guardT = nullified("守衛") ? null : redir(this.night.guardTarget);
    if (guardT && guardT === this.lastGuardTarget && this.day > 1) guardT = null;
    if (sealT && guardT === sealT) { guardT = roleSeat("守衛"); reflected = true; }
    let wt = redir(this.night.wolfTarget);
    let wt2 = redir(this.night.wolfSecondTarget);
    if (this.isWolfSpirit() && this.day === 1) { wt = null; wt2 = null; } // ninefix63 首夜唔刀兜底
    /* ninefix63 火狼王第二刀只可以刀平民（平衡版）：刀神/狼靜默失效，
       唔出公開提示，否則等於公開目標身份。 */
    if (this.wolfSpiritFireExtraTonight() && wt2) {
      const t2 = this.bySeat(wt2);
      if (!t2 || t2.role !== "平民") wt2 = null;
    }
    let witchSave = !!this.night.witchSave;
    if (roleSeat("女巫") && roleSeat("女巫") === fearedSeat) witchSave = false;
    // Feared witch: save+poison nullified. Sealed witch: poison only.
    let poisonT = (sealed || (roleSeat("女巫") &&
        roleSeat("女巫") === fearedSeat))
      ? null : redir(this.night.witchPoison);
    if (sealT && poisonT === sealT) { poisonT = roleSeat("女巫"); reflected = true; }
    let seerT = nullified("預言家") ? null : redir(this.night.seerTarget);
    if (this.isWolfSpirit() && (this.wolfSpiritSealedTonight() ||
        this.wolfSpiritPossessedSeat() === roleSeat("預言家")))
      seerT = null; // ninefix63 附身/冰封查唔到（submit 已回覆）
    if (sealT && seerT === sealT) { seerT = roleSeat("預言家"); reflected = true; }
    let psychicT = nullified("通靈師") ? null : redir(this.night.psychicTarget);
    if (sealT && psychicT === sealT) { psychicT = roleSeat("通靈師"); reflected = true; }
    const gargoyleT = (roleSeat("石像鬼") &&
        roleSeat("石像鬼") === fearedSeat)
      ? null : redir(this.night.gargoyleTarget);
    let dreamT = nullified("攝夢人") ? null : redir(this.night.dreamTarget);
    if (this.isWolfSpirit() &&
        this.wolfSpiritPossessedSeat() === roleSeat("攝夢人"))
      dreamT = null; // ninefix63 附身攝夢守唔到/無連死/死唔拖人
    let charmT = (roleSeat("狼美人") && roleSeat("狼美人") === fearedSeat)
      ? null : redir(this.night.charmTarget);
    if (charmT && charmT === this.lastCharmTarget) charmT = null;
    let crowT = nullified("烏鴉") ? null : redir(this.night.crowTarget);
    if (crowT && crowT === this.lastCrowTarget) crowT = null;
    const giftT = redir(this.night.giftTarget);
    const giftUseT = redir(this.night.giftUseTarget);
    const huntT = nullified("獵魔人") ? null : redir(this.night.huntTarget);
    let dancerPool = nullified("舞者") ? null : this.night.dancerPool;
    if (dancerPool) {
      dancerPool = dancerPool.map((s) => redir(s));
      for (const s of this.night.dancerPool)
        if (!this.danceUsed.includes(s)) this.danceUsed.push(s);
    }
    const maskGiveT = (roleSeat("假面") && roleSeat("假面") === fearedSeat)
      ? null : redir(this.night.maskGive);
    const mechKind = this.mechSkillKind();
    let mechSkillT = (roleSeat("機械狼") &&
        roleSeat("機械狼") === fearedSeat)
      ? null : redir(this.night.mechSkillTarget);
    if (reflected) this.wolfLadyUsed = true;
    const mechGuardT = mechKind === "guard" ? mechSkillT : null;
    const poolProtects = (seat) => !!(dancerPool && seat &&
      dancerPool.includes(seat) &&
      dancerPool.includes(roleSeat("舞者")));
    /* ---- batch-6 pre-resolution (skills33-b2/b4 pre) ---- */
    // 夜魘附身： guard/witch-poison aimed at the possessed seat are
    // nullified and reflect-kill the caster (b4 demon pre/post);
    // 神父聖光 on the possessed seat (good/小狼） clears the possess.
    const priestT = redir(this.night.priestTarget);
    let possessedT = redir(this.night.demonTarget);
    if (possessedT) {
      if (!this.possessedUsed.includes(possessedT))
        this.possessedUsed.push(possessedT);
      const pt0 = this.bySeat(possessedT);
      if (priestT === possessedT && pt0 &&
          (!this.isEffectiveWolf(pt0) || pt0.role === "狼人")) {
        possessedT = null;
      }
    }
    this.possessed = possessedT;
    const possessReflect = [];
    if (possessedT && guardT === possessedT) {
      guardT = null;
      possessReflect.push(roleSeat("守衛"));
    }
    if (possessedT && poisonT === possessedT) {
      poisonT = null;
      this.witchPoisonLeft -= 1; // poison spent on the possessed (b4)
      possessReflect.push(roleSeat("女巫"));
    }
    // 幻影侍衞形態： guard form blocks all night damage on its
    // target; hunter form is poison-immune and hunts once (b2).
    let phantomGuardT = null, phantomHuntT = null, phantomHunterSeat = null;
    if (this.phantom && this.night.phantomAction) {
      const pa = this.night.phantomAction;
      this.phantom.form = pa.form;
      this.phantom.formNight = this.day;
      if (pa.form === "guard") {
        phantomGuardT = redir(pa.target);
        this.phantom.guardTarget = phantomGuardT;
        this.phantom.guardLast = phantomGuardT;
      } else {
        phantomHunterSeat = this.phantom.seat;
        this.phantom.guardTarget = null;
        this.phantom.guardLast = null;
        if (pa.target && !this.phantom.huntUsed) {
          phantomHuntT = redir(pa.target);
          this.phantom.huntUsed = true;
          this.phantom.huntNight = this.day;
          this.phantom.huntTarget = phantomHuntT;
        }
      }
    }
    // 大機/小機/覺醒 slot actions: guard/phantom protects, poison,
    // hunt, deferred check results (b2 pre/post).
    const mech2Guard = [];   // {seat, slot, target}
    const mech2Poisons = []; // {seat, target}
    const mech2Hunts = [];   // {seat, target}
    const mech2Checks = [];  // {seat, slot, target}
    let mech2PhantomGuardT = null;
    const mech2HunterSeats = [];
    for (const [seatStr, rec] of Object.entries(this.night.mech2Actions || {})) {
      const seat = Number(seatStr);
      const e = this.mechs[seat];
      if (!e) continue;
      const slot = e.slots[rec.slotIdx];
      if (!slot) continue;
      // Tonight's guardLast bookkeeping (b2 post): using guard/phantom
      // guard sets it; any other night clears the repeat restriction.
      if (rec.kind === "guard") {
        const gt = redir(rec.target);
        slot.guardLast = gt;
        if (gt) mech2Guard.push({ seat, slot, target: gt });
      } else if (rec.kind === "phantom") {
        slot.form = rec.form;
        slot.formNight = this.day;
        if (rec.form === "guard") {
          const gt = redir(rec.target);
          slot.guardLast = gt;
          mech2PhantomGuardT = gt;
        } else {
          slot.guardLast = null;
          mech2HunterSeats.push(seat);
          if (rec.target) mech2Hunts.push({ seat, target: redir(rec.target) });
        }
      } else {
        if (slot.role === "守衛" || slot.role === "幻影侍衞")
          slot.guardLast = null;
        if (rec.kind === "poison" && rec.target)
          mech2Poisons.push({ seat, target: redir(rec.target) });
        if (rec.kind === "check" && rec.target && !rec.checkDone)
          mech2Checks.push({ seat, slot, target: redir(rec.target) });
      }
    }
    // 聖僧聖盾 (nights 1-2; 3rd seat only if saint redeems the monk)
    // + 聖裁庇護 (voters of yesterday's sanctioned exile, knife only).
    const saintT = redir(this.night.saintTarget);
    let monkShield = [];
    if (this.night.monkShield) {
      const limit = (saintT && saintT === roleSeat("聖僧")) ? 3 : 2;
      monkShield = this.night.monkShield.map((s) => redir(s)).slice(0, limit);
      this.monkShield = monkShield;
      if (monkShield.includes(roleSeat("聖徒"))) this.saintShielded = true;
    }
    const sanctionImmune = this.sanctionImmuneNight === this.day
      ? this.sanctionImmune.slice() : [];
    if (this.night.monkSanction) {
      this.sanctionTarget = redir(this.night.monkSanction);
      this.sanctionDay = this.day;
      this.monkSanctionLast = this.sanctionTarget;
    }
    // 狼父/狼女凝視 pair (private to the holder; linked exile today).
    const gazeChoice = (this.night.fatherAction && this.night.fatherAction.gaze) ||
      this.night.daughterGaze || null;
    if (gazeChoice) {
      this.gaze = gazeChoice.map((s) => redir(s));
      this.gazeHolder = this.night.daughterGaze ? "狼女" : "狼父";
      for (const s of this.gaze)
        if (!this.gazeUsed.includes(s)) this.gazeUsed.push(s);
      const holderSeat = roleSeat(this.gazeHolder);
      const holder = holderSeat ? this.bySeat(holderSeat) : null;
      if (holder && !holder.isBot) {
        this.emit({ type: "gaze_result", day: this.day,
          gaze: this.gaze.slice(), familyMate: this.familyMateFor(holder) },
          holderSeat);
      }
    }
    const devourT = this.night.fatherAction && this.night.fatherAction.devour
      ? redir(this.night.fatherAction.devour) : null;
    const invincibleKnife = this.invincibleKnifeNight === this.day &&
      this.bothMechsLearnedWolf() &&
      this.mechEntryByRole("小機") &&
      this.bySeat(this.mechEntryByRole("小機").seat) &&
      this.bySeat(this.mechEntryByRole("小機").seat).alive;
    /* ---- batch-8 pre-resolution ---- */
    // Revenge faction fallback (shadow master known, hybrid passed).
    this.maybeSetRevengeFaction();
    // 無敵盾： active the first night after receipt (N1), all night
    // damage blocked that night.
    const shieldSeats = [];
    for (const q of this.alive()) {
      const item = this.giftItemOf(q.seat, "無敵盾");
      if (item && item.day < this.day) {
        item.used = true;
        this.shieldActive[q.seat] = this.day;
        shieldSeats.push(q.seat);
        if (!q.isBot) {
          this.emit({ type: "gift_result", day: this.day,
            gift: "無敵盾", active: true }, q.seat);
        }
      }
    }
    // 稻草人 guard 2: same-faction targets only (O9 incl. poison).
    const scarecrowTargets = [];
    for (const [seatStr, targets] of
        Object.entries(this.night.whiteGuard || {})) {
      const holder = this.bySeat(Number(seatStr));
      if (!holder || !holder.alive) continue;
      for (const t of targets) {
        const rt = redir(t);
        const q = this.bySeat(rt);
        if (q && q.alive &&
            this.effectiveFaction(q) === this.effectiveFaction(holder) &&
            !scarecrowTargets.includes(rt)) {
          scarecrowTargets.push(rt);
        }
      }
    }
    // Shadow inherited guard/witch.
    let shadowGuardT = null, shadowPoisonT = null;
    let shadowSave = false;
    if (this.night.shadowInherit) {
      const si = this.night.shadowInherit;
      if (si.kind === "guard") shadowGuardT = redir(si.target);
      if (si.kind === "witch") {
        shadowSave = !!si.save;
        shadowPoisonT = redir(si.target);
      }
    }
    // Qin / Xiang choices (feared actor: skill nullified, unspent).
    const qinP = this.players.find((q) => q.role === "秦始皇");
    let qinAction = this.night.qinAction;
    if (qinAction && qinP && qinP.seat === fearedSeat) qinAction = null;
    const xiangP = this.players.find((q) => q.role === "項少龍");
    let xiangSaveT = redir(this.night.xiangSave);
    if (xiangP && xiangP.seat === fearedSeat && this.night.xiangAction &&
        this.night.xiangAction.action === "travel") {
      xiangSaveT = null;
      this.xiangUsed.travel = false;
    }
    // 兵馬俑 (Q3/Q4): effective only on self or a wolf teammate;
    // otherwise the skill is spent silently and Qin is not told.
    let terracottaProtectT = null;
    if (qinAction && qinAction.action === "terracotta") {
      this.qinUsed.terracotta = true;
      const t = this.bySeat(redir(qinAction.target));
      if (t && t.alive && (t.seat === qinP.seat || isWolf(t.role))) {
        terracottaProtectT = t.seat;
        this.terracottaImmune = { seat: t.seat, day: this.day };
        if (!t.isBot) {
          this.emit({ type: "terracotta_result", day: this.day,
            seat: t.seat }, t.seat);
        }
      }
    }
    const batch8Protects = (seat) => seat &&
      (shieldSeats.includes(seat) || scarecrowTargets.includes(seat) ||
       xiangSaveT === seat || terracottaProtectT === seat);
    const hardProtects = (seat) => seat &&
      (mechGuardT === seat || poolProtects(seat) ||
       phantomGuardT === seat || mech2PhantomGuardT === seat ||
       mech2Guard.some((g) => g.target === seat) ||
       sanctionImmune.includes(seat) || batch8Protects(seat));
    const knifeOnce = (target, canSave, invincible) => {
      if (!target) return;
      const victim = this.bySeat(target);
      if (!victim || !victim.alive || dead.has(target)) return;
      // 機械狼守護 / 舞者入池 / 幻影守護 / 聖裁庇護 (skills33 protect):
      // knife cancelled and the witch save is not spent. 無敵刀
      // (小機入隊夜） bypasses protect and save alike (b2 post).
      if (!invincible && hardProtects(target)) return;
      const guarded = guardT === target || monkShield.includes(target) ||
        shadowGuardT === target;
      const saved = canSave && (witchSave || shadowSave);
      if (canSave && witchSave) this.witchSaveLeft -= 1; // consumed even if immune/milk (Bot)
      if (canSave && shadowSave) this.shadowWitch.saveLeft -= 1;
      // 同守同救奶穿: guard+save together still dies (matches local engine).
      const immune = victim.role === "惡靈騎士" || dreamT === target;
      if (invincible) { addDeath(target, "wolf_kill"); return; }
      if (!immune && (!(guarded || saved) || (guarded && saved))) {
        if (guarded && saved && victim.role === "白牌" && this.day <= 2) {
          this.whiteMilkDeaths += 1; // O4 奶穿 tracking
        }
        addDeath(target, "wolf_kill");
      }
    };
    if (wt) knifeOnce(wt, true, invincibleKnife);
    else {
      if (witchSave) this.witchSaveLeft -= 1;
      if (shadowSave) this.shadowWitch.saveLeft -= 1;
    }
    if (wt2 && wt2 !== wt) knifeOnce(wt2, false); // 雙刀 second knife
    if (poisonT) {
      const pt = this.bySeat(poisonT);
      // Poison is only consumed if the target is still alive at this
      // point (Bot: poisoned && player.alive); knife-dead target keeps it.
      if (pt && pt.alive && !dead.has(pt.seat)) {
        this.witchPoisonLeft -= 1;
        const mech2GuardHit = mech2Guard.find((g) => g.target === pt.seat &&
          g.slot.antiPoison > 0);
        if (mech2GuardHit) mech2GuardHit.slot.antiPoison -= 1;
        if (mechGuardT === pt.seat && !this.mechGuardPoisonUsed) {
          // 機械狼守護抵擋女巫毒一次 (skills33-b2 mech guard rule).
          this.mechGuardPoisonUsed = true;
        } else if (mech2GuardHit || phantomGuardT === pt.seat ||
            mech2PhantomGuardT === pt.seat ||
            phantomHunterSeat === pt.seat ||
            mech2HunterSeats.includes(pt.seat)) {
          // 機械守衛抵毒一次 / 幻影守護擋所有夜傷 / 獵魔形態免疫毒 (b2).
        } else if (["獵魔人", "假面", "舞者", "神父", "秦始皇",
            "項少龍"].includes(pt.role) || shieldSeats.includes(pt.seat) ||
            scarecrowTargets.includes(pt.seat) ||
            xiangSaveT === pt.seat) {
          // Poison-immune: b1/b4 roles, Qin/Xiang, shield,
          // scarecrow (O9), xiang travel save. Spent.
        } else if (pt.role === "惡靈騎士" && !this.reflectUsed) {
          this.reflectUsed = true;
          const witch = this.players.find((q) => q.role === "女巫");
          if (witch) addDeath(witch.seat, "reflect");
        } else {
          addDeath(pt.seat, "poison"); // poison ignores guard and dream
        }
      }
    }
    /* ninefix63 毒師毒藥結算：刀死目標唔消耗（同女巫口徑）；附身或
       被攝夢守中都毒唔死、照消耗、翌朝公開暗示「毒藥似乎失效」。
       冰封夜 submit 已清走選擇，唔消耗、唔暗示。 */
    if (this.isWolfSpirit() && this.night.poisonerPoison) {
      const pt = this.bySeat(redir(this.night.poisonerPoison));
      const poisoner = this.players.find((q) => q.role === "毒師");
      if (pt && pt.alive && !dead.has(pt.seat) &&
          this.poisonerPoisonLeft > 0) {
        this.poisonerPoisonLeft -= 1;
        const possessedPoisoner = poisoner &&
          this.wolfSpiritPossessedSeat() === poisoner.seat;
        if (possessedPoisoner || dreamT === pt.seat) {
          this._wolfSpiritPoisonHintDay = this.day;
        } else {
          if (poisoner) this.addScore(poisoner.seat,
            isWolf(pt.role) ? 3 : -2);
          addDeath(pt.seat, "poison");
        }
      }
    }
    // 黑市商人贈道具 (Bot): merchant must still be alive and the
    // (redirected) target alive; gifting a wolf-role seat kills the
    // merchant instead and no gift is created. A dead target means no
    // gift tonight and the merchant may retry a later night.
    const merchant = this.players.find((q) => q.role === "黑市商人");
    if (merchant && giftT && !this.blackMarketGift) {
      if (!merchant.alive || dead.has(merchant.seat)) {
        if (!merchant.isBot) {
          this.emit({ type: "black_market_result", day: this.day,
            success: false, reason: "merchant_dead" }, merchant.seat);
        }
      } else if (!this.bySeat(giftT).alive || dead.has(giftT)) {
        if (!merchant.isBot) {
          this.emit({ type: "black_market_result", day: this.day,
            success: false, reason: "target_dead", target: giftT }, merchant.seat);
        }
      } else if (isWolf(this.bySeat(giftT).role)) {
        addDeath(merchant.seat, "black_market_backlash");
        if (!merchant.isBot) {
          this.emit({ type: "black_market_result", day: this.day,
            success: false, reason: "gifted_wolf", target: giftT }, merchant.seat);
        }
      } else {
        this.blackMarketGift = { seat: giftT, item: this.night.giftItem || "查驗",
          used: false, day: this.day };
        const holder = this.bySeat(giftT);
        if (!holder.isBot) {
          this.emit({ type: "gift_received", day: this.day,
            item: this.blackMarketGift.item }, giftT);
        }
        if (!merchant.isBot) {
          this.emit({ type: "black_market_result", day: this.day,
            success: true, target: giftT, item: this.blackMarketGift.item },
            merchant.seat);
        }
      }
    }
    // 幸運兒用道具 (Bot: from the night after the gift; holder must be
    // alive at resolve; 免放逐 is spent at the exile tally instead).
    const gift = this.blackMarketGift;
    if (gift && !gift.used && gift.day < this.day && giftUseT &&
        gift.item !== "免放逐") {
      const holder = this.bySeat(gift.seat);
      if (holder && holder.alive && !dead.has(holder.seat)) {
        const t = this.bySeat(giftUseT);
        if (gift.item === "查驗") {
          gift.used = true;
          if (this.isEffectiveWolf(t)) this.addScore(holder.seat, 2);
          if (!holder.isBot) {
            this.emit({ type: "gift_result", day: this.day, item: gift.item,
              target: giftUseT, isWolf: this.isEffectiveWolf(t) }, holder.seat);
          }
        } else if (gift.item === "毒藥" && t.alive && !dead.has(t.seat)) {
          // Mirror witch poison: not consumed on an already-dead target.
          gift.used = true;
          this.addScore(holder.seat, this.isEffectiveWolf(t) ? 3 : -2);
          addDeath(t.seat, "poison");
          if (!holder.isBot) {
            this.emit({ type: "gift_result", day: this.day, item: gift.item,
              target: giftUseT }, holder.seat);
          }
        }
      }
    }
    // Consecutive dream: dream death, no skill can fire (Bot 夢死).
    // Qin/Xiang never dream-die; xiang travel save also blocks it.
    if (dreamT && dreamT === this.lastDreamTarget) {
      const dt = this.bySeat(dreamT);
      if (dt && dt.role !== "秦始皇" && dt.role !== "項少龍" &&
          xiangSaveT !== dreamT) addDeath(dreamT, "dream_death");
    }
    // Shadow inherited witch poison (once).
    if (shadowPoisonT) {
      const t = this.bySeat(shadowPoisonT);
      if (t && t.alive && !dead.has(t.seat)) {
        this.shadowWitch.poisonLeft -= 1;
        if (!["獵魔人", "假面", "舞者", "神父", "秦始皇", "項少龍"]
            .includes(t.role) && !shieldSeats.includes(t.seat) &&
            !scarecrowTargets.includes(t.seat) &&
            xiangSaveT !== t.seat) {
          addDeath(t.seat, "poison");
        }
      }
    }
    /* Zombie infection applies after knife/poison deaths (G1C
       settlement order); completing infection locks the win
       before later extra kills are even queued. */
    const zombie = this.players.find((q) => q.role === "殭屍");
    if (zombie && zombie.alive && !dead.has(zombie.seat) &&
        Array.isArray(this.night.zombieTargets)) {
      for (const t of this.night.zombieTargets) {
        const q = this.bySeat(t);
        if (q && q.alive && !dead.has(t) && t !== zombie.seat) {
          this.infected[t] = this.day;
        }
      }
      const othersAlive = this.alive()
        .filter((q) => q.seat !== zombie.seat && !dead.has(q.seat));
      if (othersAlive.every((q) => this.infected[q.seat] != null)) {
        // Lock only if no earlier win was already achieved tonight:
        // evaluate the pre-infection state via death queue order in
        // the chain; here we record the candidate and the chain
        // locks whichever condition is met first. If knife/poison
        // already wiped a pit, that death precedes infection.
        const godsLeft = this.alive().filter((q) =>
          !dead.has(q.seat) && this.pitOf(q) === "god").length;
        const villsLeft = this.alive().filter((q) =>
          !dead.has(q.seat) && this.pitOf(q) === "villager").length;
        const wolvesLeft = this.alive().filter((q) =>
          !dead.has(q.seat) && this.countingWolf(q)).length;
        if (wolvesLeft > 0 && godsLeft > 0 && villsLeft > 0) {
          this.lockedWinner = this.lockedWinner || "zombie";
        } else {
          this._zombieWinPending = true;
        }
      }
    }
    // 機械狼模仿女巫毒藥 (once, from night 2; not spent on dead target).
    if (mechKind === "poison" && mechSkillT) {
      const t = this.bySeat(mechSkillT);
      if (t && t.alive && !dead.has(t.seat)) {
        this.mechPoisonLeft -= 1;
        if (!["獵魔人", "假面", "舞者", "神父"].includes(t.role) &&
            phantomGuardT !== t.seat && phantomHunterSeat !== t.seat)
          addDeath(t.seat, "poison");
      }
    }
    /* ---- batch-6 extra kills (skills33-b2/b4 post) ---- */
    // 大機/小機/覺醒模仿女巫毒 (spent on choice, b2): same immunities.
    for (const mp of mech2Poisons) {
      const t = this.bySeat(mp.target);
      if (!t || !t.alive || dead.has(t.seat)) continue;
      const guardHit = mech2Guard.find((g) => g.target === t.seat &&
        g.slot.antiPoison > 0);
      if (guardHit) { guardHit.slot.antiPoison -= 1; continue; }
      if (phantomGuardT === t.seat || mech2PhantomGuardT === t.seat ||
          phantomHunterSeat === t.seat || mech2HunterSeats.includes(t.seat))
        continue;
      if (["獵魔人", "假面", "舞者", "神父"].includes(t.role)) continue;
      addDeath(t.seat, "poison");
    }
    // 幻影狩獵 (own + learned): wolf dies, good backfires; a phantom
    // guard target is immune to the hunt (b2 kill NIGHT_DAMAGE).
    const resolvePhantomHunt = (holderSeat, target) => {
      const holder = this.bySeat(holderSeat);
      const t = this.bySeat(target);
      if (!holder || !holder.alive || dead.has(holderSeat)) return;
      if (!t || !t.alive || dead.has(t.seat)) return;
      if (phantomGuardT === t.seat || mech2PhantomGuardT === t.seat) return;
      if (this.isEffectiveWolf(t)) addDeath(t.seat, "hunt");
      else addDeath(holderSeat, "hunt_backlash");
    };
    if (phantomHuntT && this.phantom)
      resolvePhantomHunt(this.phantom.seat, phantomHuntT);
    for (const mh of mech2Hunts) resolvePhantomHunt(mh.seat, mh.target);
    // 狼父噬殺： bypasses protection, then he is pack (b4).
    if (devourT) {
      addDeath(devourT, "devour");
      this.fatherJoined = true;
    }
    // 聖徒救贖好人： saint dies instead (bypass, b4); wolf = nothing.
    if (saintT) {
      const saint = this.players.find((q) => q.role === "聖徒");
      const t = this.bySeat(saintT);
      if (saint && t && !this.isEffectiveWolf(t))
        addDeath(saint.seat, "saint_redeem");
    }
    // 神父聖光： 夜魘/吸血鬼 dies (bypass, vampire lives ignored) and
    // the priest loses the light; good/小狼 clears possess (above).
    if (priestT) {
      const priest = this.players.find((q) => q.role === "神父");
      const t = this.bySeat(priestT);
      let result = "none";
      if (t && (t.role === "夜魘" || t.role === "吸血鬼")) {
        addDeath(t.seat, "holy_light");
        this.priestLost = true;
        result = "holy_kill";
      } else if (t && (!this.isEffectiveWolf(t) || t.role === "狼人")) {
        result = "cleared";
      }
      if (priest && !priest.isBot) {
        this.emit({ type: "priest_result", day: this.day,
          target: priestT, result, priestLost: this.priestLost },
          priest.seat);
      }
    }
    // 附身反噬： guard/witch whose skill landed on the possessed die.
    for (const seat of possessReflect) if (seat) addDeath(seat, "possess_reflect");
    // Deferred mech2 check results (swap-redirected actual seat).
    for (const mc of mech2Checks) {
      const holder = this.bySeat(mc.seat);
      const t = this.bySeat(mc.target);
      if (!holder || !t) continue;
      if (!mc.slot.checks.some((c) => c.seat === mc.target))
        mc.slot.checks.push({ day: this.day, seat: mc.target });
      if (!holder.isBot) {
        this.emit({ type: "mech2_check_result", day: this.day,
          target: mc.target,
          role: mc.slot.role === "預言家"
            ? (this.isEffectiveWolf(t) ? "狼人" : "好人")
            : this.displayRoleFor(t) }, mc.seat);
      }
    }
    // 獵魔人狩獵 (b1 post): wolf target dies, good target backfires;
    // fizzles if either side already died tonight.
    if (huntT) {
      const hunt = this.players.find((q) => q.role === "獵魔人");
      const t = this.bySeat(huntT);
      if (hunt && hunt.alive && !dead.has(hunt.seat) &&
          t && t.alive && !dead.has(t.seat)) {
        if (this.isEffectiveWolf(t)) {
          this.addScore(hunt.seat, 3);
          addDeath(t.seat, "hunt");
        } else {
          addDeath(hunt.seat, "hunt_backlash");
        }
      }
    }
    // 舞池少數陣營死亡 (b4): counts as chosen tonight, 假面 flips its
    // target's pool faction; tie = nobody dies. Bypasses protection.
    if (dancerPool && dancerPool.length) {
      const counts = { wolf: 0, good: 0 };
      const members = { wolf: [], good: [] };
      for (const s of dancerPool) {
        const q = this.bySeat(s);
        if (!q) continue;
        let f = this.isEffectiveWolf(q) ? "wolf" : "good";
        if (s === maskGiveT) f = f === "wolf" ? "good" : "wolf";
        counts[f]++; members[f].push(s);
      }
      if (counts.wolf && counts.good && counts.wolf !== counts.good) {
        const minority = counts.wolf < counts.good ? "wolf" : "good";
        for (const s of members[minority]) addDeath(s, "dance_minority");
      }
    }
    // 詭術師交換 pair survives the night or the swap is void (b4 post).
    this.trickSwap = null; this.trickSwapDay = 0;
    if (trickPair && trickPair.every((s) => {
      const q = this.bySeat(s);
      return q && q.alive && !dead.has(s);
    })) {
      this.trickSwap = trickPair;
      this.trickSwapDay = this.day;
    }
    // 血月迴刀 (b1 post): bypasses guard/save; win is then forced.
    if (this.returnPending) {
      const rt = redir(this.night.returnTarget);
      this.returnPending = false;
      this.returnDone = true;
      if (rt) addDeath(rt, "bloodmoon_return");
    }
    /* ---- batch-8 extra kills (settlement order after infection):
       oz clash -> burn -> white hunt -> bride/cup/shadow knife ->
       gift/trader poison -> assassin/alien marks -> bomb ->
       white auto-convert deaths. ---- */
    const extraKill = (seat, cause, opts) => {
      opts = opts || {};
      const t = this.bySeat(seat);
      if (!t || !t.alive || dead.has(seat)) return false;
      if (!opts.bypassProtect && batch8Protects(seat)) return false;
      if (opts.poison && (["秦始皇", "項少龍"].includes(t.role) ||
          shieldSeats.includes(seat) ||
          scarecrowTargets.includes(seat) || xiangSaveT === seat)) {
        return false;
      }
      addDeath(seat, cause);
      return true;
    };
    if (this.night.ozClashDeath) {
      const t = this.bySeat(this.night.ozClashDeath);
      if (t && t.alive && !dead.has(t.seat)) {
        addDeath(t.seat, "conversion_clash"); // O3, bypasses protect
      }
      this.night.ozClashDeath = null;
    }
    // 秦焚書坑儒 (Q1/Q2/Q8)
    if (qinAction && qinAction.action === "burn") {
      this.qinUsed.burn = true;
      const t = this.bySeat(redir(qinAction.target));
      if (t && t.alive && !dead.has(t.seat)) {
        if (t.role === "項少龍") {
          if (qinP && !qinP.isBot) {
            this.emit({ type: "qin_result", day: this.day,
              action: "burn", target: t.seat, result: "xiang_immune" },
              qinP.seat);
          }
        } else if (isWolf(t.role)) {
          // 焚中狼： dies tomorrow daytime, may speak, cannot vote.
          this.pendingBurnDeath = { seat: t.seat, day: this.day };
          this.skillLost[t.seat] = true; // e.g. 夢魘失技 (Q8)
          if (qinP && !qinP.isBot) {
            this.emit({ type: "qin_result", day: this.day,
              action: "burn", target: t.seat, result: "delayed" },
              qinP.seat);
          }
        } else if (batch8Protects(t.seat) || guardT === t.seat ||
            dreamT === t.seat) {
          this.skillLost[t.seat] = true; // Q1: saved but skill lost
          if (qinP && !qinP.isBot) {
            this.emit({ type: "qin_result", day: this.day,
              action: "burn", target: t.seat, result: "saved_skill_lost" },
              qinP.seat);
          }
          if (!t.isBot) {
            this.emit({ type: "skill_lost", day: this.day,
              seat: t.seat }, t.seat);
          }
        } else {
          this.skillLost[t.seat] = true;
          addDeath(t.seat, "burn");
        }
      }
    }
    // 白牌獅子狩獵：异阵营 dies, same faction nothing.
    for (const [seatStr, target] of
        Object.entries(this.night.whiteHunt || {})) {
      const holder = this.bySeat(Number(seatStr));
      if (!holder || !holder.alive || dead.has(holder.seat) || !target) {
        continue;
      }
      const t = this.bySeat(redir(target));
      if (t && t.alive && !dead.has(t.seat) &&
          this.effectiveFaction(t) !== this.effectiveFaction(holder)) {
        extraKill(t.seat, "white_hunt");
      }
    }
    // Bride trio knife: ordinary knife, guard blocks, witch save
    // only covers the pack knife target (B5).
    if (this.night.brideKnife) {
      const t = this.bySeat(redir(this.night.brideKnife));
      if (t && t.alive && !dead.has(t.seat) &&
          !batch8Protects(t.seat)) {
        const guarded = guardT === t.seat || shadowGuardT === t.seat;
        const savedHere = witchSave && wt === t.seat;
        if (!(guarded && !savedHere)) addDeath(t.seat, "bride_knife");
      }
    }
    // Cupid solo knife (C7): guard blocks.
    if (this.night.cupidKnife) {
      const t = this.bySeat(redir(this.night.cupidKnife));
      if (t && t.alive && !dead.has(t.seat) &&
          !batch8Protects(t.seat) && guardT !== t.seat &&
          shadowGuardT !== t.seat) {
        addDeath(t.seat, "cupid_knife");
      }
    }
    // Shadow pair co-knife: bypasses guard/save/scarecrow (H7);
    // invincible shield still blocks.
    if (this.night.shadowKnife) {
      const t = this.bySeat(redir(this.night.shadowKnife));
      if (t && t.alive && !dead.has(t.seat) &&
          !shieldSeats.includes(t.seat)) {
        addDeath(t.seat, "shadow_knife");
      }
    }
    // Narnia gift poison (N2: usable the night received from
    // night 2 on; holder must survive to resolve).
    for (const [seatStr, target] of
        Object.entries(this.night.narniaPoison || {})) {
      const holder = this.bySeat(Number(seatStr));
      if (!holder || !holder.alive || dead.has(holder.seat) || !target) {
        continue;
      }
      const item = this.giftItemOf(holder.seat, "毒藥");
      const t = this.bySeat(redir(target));
      if (item && t && t.alive && !dead.has(t.seat)) {
        item.used = true;
        extraKill(t.seat, "poison", { poison: true,
          bypassProtect: true });
      }
    }
    // Super-trader poison gift.
    if (this.traderGifts && !this.traderUsed.poison) {
      const holder = this.bySeat(this.traderGifts.poison);
      const target = holder
        ? this.night.traderGiftUse[holder.seat] : null;
      if (holder && holder.alive && !dead.has(holder.seat) && target) {
        const t = this.bySeat(redir(target));
        if (t && t.alive && !dead.has(t.seat)) {
          this.traderUsed.poison = true;
          extraKill(t.seat, "poison", { poison: true,
            bypassProtect: true });
        }
      }
    }
    // Assassin / alien marks due tonight. Alien kill is the wolf
    // king's choice tonight (S4B); declining lets the mark expire.
    this.assassinMarks = this.assassinMarks.filter((m) => {
      if (m.dueNight > this.day) return true;
      if (m.source === "異形票" && !this.night.alienActivate) {
        return false;
      }
      const t = this.bySeat(redir(m.target));
      if (t && t.alive && !dead.has(t.seat)) {
        extraKill(t.seat, m.source === "異形票"
          ? "alien_kill" : "assassin_kill");
      }
      return false;
    });
    // Bomb pass / detonation (N2: one hand per night; third hand
    // detonates on receipt night, shield/scarecrow can block).
    if (this.bomb && this.night.bombPass) {
      const holder = this.bySeat(this.bomb.holder);
      const to = this.bySeat(this.night.bombPass);
      if (holder && holder.alive && !dead.has(holder.seat) &&
          to && to.alive && !dead.has(to.seat)) {
        this.bomb.chain.push(to.seat);
        this.bomb.holder = to.seat;
        this.bomb.stage += 1;
        this.bomb.receivedDay = this.day;
        if (!to.isBot) {
          this.emit({ type: "bomb_received", day: this.day,
            stage: this.bomb.stage }, to.seat);
        }
        if (this.bomb.stage >= 3) {
          const bt = to.seat;
          this.bomb = null;
          extraKill(bt, "bomb");
        }
      }
    }
    // White auto-convert after night 2 (O4 five rules, bot order).
    if (this.day === 2 && !this.whiteAutoDone &&
        this.players.some((q) => q.role === "白牌")) {
      this.whiteAutoDone = true;
      const whites = this.players.filter((q) => q.role === "白牌");
      const converted = whites.filter((q) =>
        this.whiteCards[q.seat].faction &&
        !this.whiteCards[q.seat].auto);
      const rest = whites.filter((q) => q.alive && !dead.has(q.seat) &&
        !this.whiteCards[q.seat].faction);
      const earlyDeaths = whites.filter((q) =>
        !q.alive || dead.has(q.seat)).length;
      const autoTo = (q, faction) => {
        const w = this.whiteCards[q.seat];
        w.faction = faction;
        w.auto = true;
        w.convertedNight = this.day;
        if (!q.isBot) {
          this.emit({ type: "white_result", day: this.day,
            faction, auto: true }, q.seat);
        }
      };
      if (rest.length) {
        if (earlyDeaths >= 2 && this.whiteMilkDeaths > 0) {
          for (const q of rest) addDeath(q.seat, "white_auto");
        } else if ((this.whiteExiledDay1 || this.whiteMilkDeaths > 0) &&
            converted.length === 1 && rest.length === 1) {
          autoTo(rest[0],
            this.whiteCards[converted[0].seat].faction === "good"
              ? "wolf" : "good");
        } else if (converted.length === 0) {
          for (const q of rest) addDeath(q.seat, "white_auto");
        } else if (converted.length === 1) {
          const shuffled = shuffle(rest, this.rnd);
          autoTo(shuffled[0], "wolf");
          for (const q of shuffled.slice(1)) autoTo(q, "good");
        } else {
          for (const q of rest) autoTo(q, "good");
        }
      }
      this.lockWinnerIfDecided();
    }
    // Deferred swap-redirected check results (actual seat).
    if (seerT && (seerT !== this.night.seerTarget ||
        this.night.seerResultDeferred)) {
      const seer = this.players.find((q) => q.role === "預言家");
      const t = this.bySeat(seerT);
      if (seer && t) {
        if (this.seerCheckWolf(t)) this.addScore(seer.seat, 2);
        this.lastSeerResult = { type: "seer_result", day: this.day,
          target: seerT, isWolf: this.seerCheckWolf(t) }; /* ninefix64 */
        if (!seer.isBot) this.emit(this.lastSeerResult, seer.seat);
      }
    }
    if (gargoyleT && gargoyleT !== this.night.gargoyleTarget) {
      const gargoyle = this.players.find((q) => q.role === "石像鬼");
      const t = this.bySeat(gargoyleT);
      if (gargoyle && t) {
        if (!this.gargoyleChecked.includes(gargoyleT)) {
          this.gargoyleChecked.push(gargoyleT);
        }
        if (isGod(t.role)) this.addScore(gargoyle.seat, 2);
        if (!gargoyle.isBot) {
          this.emit({ type: "gargoyle_result", day: this.day, target: gargoyleT,
            role: t.role }, gargoyle.seat);
        }
      }
    }
    if (psychicT && psychicT !== this.night.psychicTarget) {
      const psychic = this.players.find((q) => q.role === "通靈師");
      const t = this.bySeat(psychicT);
      if (psychic && t && !psychic.isBot) {
        this.emit({ type: "psychic_result", day: this.day,
          target: psychicT, role: this.displayRoleFor(t) }, psychic.seat);
      }
    }
    if (mechKind === "check" && mechSkillT &&
        mechSkillT !== this.night.mechSkillTarget) {
      const mech = this.players.find((q) => q.role === "機械狼");
      const t = this.bySeat(mechSkillT);
      if (mech && t && !mech.isBot) {
        this.emit({ type: "mech_check_result", day: this.day,
          target: mechSkillT, role: this.displayRoleFor(t) }, mech.seat);
      }
    }
    // Seer checked 惡靈騎士： reflect once (after witch in night order).
    if (seerT && !this.reflectUsed) {
      const st = this.bySeat(seerT);
      const seer = this.players.find((q) => q.role === "預言家");
      if (st && st.role === "惡靈騎士" && seer && seer.alive && !dead.has(seer.seat)) {
        this.reflectUsed = true;
        addDeath(seer.seat, "reflect");
      }
    }
    this.lastGuardTarget = guardT;
    if (this.night.shadowInherit &&
        this.night.shadowInherit.kind === "guard") {
      this.shadowGuardLast = shadowGuardT;
    }
    // 狼美人魅惑 resets every night (Bot nightResolve): tonight's charm
    // is the one that drags if she is exiled/poisoned/shot afterwards.
    this.charmTarget = charmT;
    if (this.charmTarget) this.lastCharmTarget = this.charmTarget;
    this.dreamTarget = dreamT;
    if (dreamT) this.lastDreamTarget = dreamT;
    this.crowTarget = crowT;
    if (this.crowTarget) this.lastCrowTarget = this.crowTarget;
    if (mechKind === "guard") this.lastMechGuardTarget = mechGuardT;
    // MVP scoring: witch/guard/wolves
    if (witchSave && wt) {
      const w = this.players.find((q) => q.role === "女巫");
      if (w) this.addScore(w.seat, 2);
    }
    if (poisonT && dead.has(poisonT)) {
      const w = this.players.find((q) => q.role === "女巫");
      const t = this.bySeat(poisonT);
      if (w && t) this.addScore(w.seat, isWolf(t.role) ? 3 : -2);
    }
    if (wt && guardT === wt && !witchSave) {
      const gd = this.players.find((q) => q.role === "守衛");
      if (gd) this.addScore(gd.seat, 2);
    }
    if (initial.some((d) => d.cause === "wolf_kill")) {
      this.aliveWolves().forEach((w) => this.addScore(w.seat, 1));
    }
    /* ninefix63 火狼王留多一晚：點完兩刀先退出。排喺今晚所有初始
       死亡之後，屠邊先按刀/毒結算順序鎖定；已死於刀/毒就唔重複。 */
    if (this.isWolfSpirit() && this.wolfSpirit &&
        this.wolfSpirit.firePendingSeat &&
        this.wolfSpirit.fireExtraNight === this.day) {
      addDeath(this.wolfSpirit.firePendingSeat, "wolf_spirit_fire_exit");
      this.wolfSpirit.firePendingSeat = 0;
    }
    /* Deaths apply internally now, but stay unannounced (masked in
       public state) until day_announce: sheriff election runs first
       on day 1 / resumed election day, first-night dead included.
       Hunter/狼王 shots are deferred until after the announcement. */
    this.startDeathChain(initial, (deaths) => {
      this.pendingNightDeaths = deaths;
      this.unannouncedDeathSeats = deaths.map((d) => d.seat);
      this.bearCheck();
      if (this.winnerNow()) { this.announceNightDeaths(); this.checkWin(); return; }
      if (this.sheriffEnabled && !this.electionDone && this.electionPending) {
        this.beginSheriffContinuation(); return;
      }
      if (this.sheriffEnabled && !this.electionDone && this.day === 1) {
        this.beginSheriffSignup(); return;
      }
      this.announceAndContinueDay();
    }, { deferShot: true, deferBadge: true });
  }
  /* 熊咆哮 (skills33 bearCheck verbatim): once per dawn, before sheriff
     signup / death announcement; roar iff the bear is alive and an
     immediate neighbour seat (wrapping) is an alive effective wolf.
     A dead bear broadcasts "no roar". No bear in deck: no event. */
  bearCheck() {
    const bear = this.players.find((q) => q.role === "熊");
    if (!bear) return null;
    if (this.bearRoar && this.bearRoar.day === this.day) return this.bearRoar;
    const n = this.size;
    const left = this.bySeat(((bear.seat - 2 + n) % n) + 1);
    const right = this.bySeat((bear.seat % n) + 1);
    const roar = !!(bear.alive && [left, right].some((q) =>
      q && q.alive && this.isEffectiveWolf(q)));
    this.bearRoar = { day: this.day, roar };
    this.logEv(roar ? "熊咆哮了！" : "熊沒有咆哮。");
    this.emit({ type: "bear_roar", day: this.day, roar,
      text: roar ? "熊咆哮了！" : "熊沒有咆哮。" });
    return this.bearRoar;
  }
  announceNightDeaths() {
    const deaths = this.pendingNightDeaths || [];
    this.pendingNightDeaths = null;
    this.unannouncedDeathSeats = [];
    this.logEv("第" + this.day + "夜：" + (deaths.length
      ? deaths.map((d) => d.seat + "號出局").join("、") : "平安夜"));
    /* ninefix63 毒藥失效暗示（平衡版）：只講失效，唔講邊個毒/邊個被毒 */
    const poisonHint = this.isWolfSpirit() &&
      this._wolfSpiritPoisonHintDay === this.day;
    if (poisonHint) {
      this._wolfSpiritPoisonHintDay = 0;
      this.logEv("昨晚有人中毒，但毒藥似乎失效了。");
    }
    this.lastDeaths = deaths;
    this.phase = "day";
    this.emit({ type: "day_announce", day: this.day, deaths,
      poisonHint: poisonHint || undefined,
      poisonHintText: poisonHint
        ? "昨晚有人中毒，但毒藥似乎失效了。" : undefined,
      peaceful: deaths.length === 0,
      bearRoar: this.bearRoar && this.bearRoar.day === this.day
        ? this.bearRoar.roar : null });
    if (this.pendingBurnDeath &&
        this.pendingBurnDeath.day === this.day) {
      const victim = this.bySeat(this.pendingBurnDeath.seat);
      if (victim && victim.alive && !victim.isBot) {
        this.emit({ type: "burn_result", day: this.day,
          seat: victim.seat, canSpeak: true, canVote: false },
          victim.seat);
      }
    }
    return deaths;
  }
  /* Announce -> deferred shots -> (day1 last words -> badge | badge)
     -> speech. Win checked after shots/badge steps that can end it. */
  announceAndContinueDay() {
    const deaths = this.announceNightDeaths();
    this.resumeDeferredShots(() => {
      if (this.checkWin()) return;
      const toSpeech = () => { if (!this.checkWin()) this.beginSpeech(); };
      if (this.day === 1 && !this.firstNightLastWordsDone) {
        this.runFirstNightLastWords(deaths, () =>
          this.badgeCheckThen(toSpeech));
      } else {
        this.badgeCheckThen(toSpeech);
      }
    });
  }
  /* Bot game-timing lastWords: 12p 120s, 6/8/10p 60s. */
  lastWordsSeconds() { return this.size >= 12 ? 120 : 60; }
  runFirstNightLastWords(deaths, next) {
    this.firstNightLastWordsDone = true;
    const seats = (deaths || []).map((d) => d.seat);
    if (!seats.length) { next(); return; }
    const seconds = this.lastWordsSeconds();
    this._lastWordsKind = "first_night";
    this.beginTurnPhase("last_words", seats, seconds, next,
      (seat) => this.emit({ type: "last_words_begin", day: this.day, seat,
        seconds, kind: "first_night" }));
  }
  /* 放逐遺言： exiled seat only, before badge transfer / night,
     skippable via speech_done; flipped idiot and gift-saved seats
     never reach here. Seconds follow Bot lastWords (see above). */
  runExileLastWords(seat, next) {
    const seconds = this.lastWordsSeconds();
    this._lastWordsKind = "exile";
    this.beginTurnPhase("last_words", [seat], seconds, next,
      (s) => this.emit({ type: "last_words_begin", day: this.day, seat: s,
        seconds, kind: "exile" }));
  }

  /* ---- death chain: dream-link + charm-link + hunter/狼王 shot ----
     Causes: wolf_kill|poison|reflect|dream_death|dream_link|exile|
     hunter_shot|wolfking_shot|boom|white_boom_take|duel|charm_link.
     Shot fires only on wolf_kill/exile (Bot resolveDeath), and not if
     the game is already decided. opts.deferShot holds night shots
     until after day_announce; badge handling is always deferred to
     badgeCheckThen() by the caller (announce/last-words ordering).
     A human shooter pauses the chain (shot_prompt, private). */
  startDeathChain(initial, onDone, opts) {
    opts = opts || {};
    this._deathCtx = { queue: initial.slice(), deaths: [], onDone,
      deferShot: !!opts.deferShot, sheriffDied: null };
    this.continueDeathChain();
  }
  continueDeathChain() {
    const ctx = this._deathCtx;
    if (!ctx) return;
    while (ctx.queue.length) {
      const cur = ctx.queue.shift();
      const p = this.bySeat(cur.seat);
      if (!p || !p.alive) continue;
      // 吸血鬼兩條命 (b4 kill hook): first death only loses a life,
      // unannounced (private note to the vampire); 聖光 ignores lives.
      if (p.role === "吸血鬼" && cur.cause !== "holy_light" &&
          this.vampireLives > 1) {
        this.vampireLives -= 1;
        if (!p.isBot) {
          this.emit({ type: "vampire_result", day: this.day,
            livesLeft: this.vampireLives }, p.seat);
        }
        continue;
      }
      if (p.role === "吸血鬼") this.vampireLives = 0;
      // Batch-8 death intercepts (night chain only for shield):
      // invincible shield blocks all night damage that night.
      if (ctx.deferShot && this.shieldActive[cur.seat] === this.day &&
          !["exile", "boom", "duel", "white_auto",
            "conversion_clash"].includes(cur.cause)) {
        continue;
      }
      // Qin/Xiang never die to poison or dream (role cards).
      if ((p.role === "秦始皇" || p.role === "項少龍") &&
          ["poison", "dream_death", "dream_link"].includes(cur.cause)) {
        continue;
      }
      // 白貓： death delayed until after the next exile vote,
      // except boom which kills immediately (N4).
      if (cur.cause !== "boom" && cur.cause !== "white_cat") {
        const cat = this.giftItemOf(cur.seat, "白貓");
        if (cat) {
          cat.used = true;
          this.whiteCatPending.push({ seat: cur.seat,
            cause: cur.cause, sinceDay: this.day,
            fromExile: cur.cause === "exile" });
          this.logEv(cur.seat + "號白貓延遲死亡");
          this.emit({ type: "white_cat_delayed", day: this.day,
            seat: cur.seat });
          continue;
        }
      }
      p.alive = false;
      ctx.deaths.push(cur);
      // Bloodmoon last-wolf exile: return-knife pending must be set
      // before the win lock, or "good" would lock prematurely.
      if (p.role === "血月使徒" && cur.cause === "exile" &&
          !this.returnDone && this.aliveWolves().length === 0) {
        this.returnPending = true;
      }
      this.lockWinnerIfDecided(); // G1C settlement order
      // Shadow master died: inherit from tomorrow night (H4).
      if (this.shadowMaster === cur.seat && !this.shadowPair() &&
          !this.shadowInheritNight) {
        this.shadowInheritNight = this.day + 1;
        this.shadowMasterRole = p.role;
      }
      // Bomb holder died before passing: bomb fizzles.
      if (this.bomb && this.bomb.holder === cur.seat) this.bomb = null;
      // 狼父/狼女繼承 (b4 afterDeath): daughter death -> father
      // devours next night; father death -> daughter inherits gaze
      // from next night (gaze history reset).
      if (p.role === "狼女") {
        const father = this.players.find((q) => q.role === "狼父");
        if (father && father.alive && !this.fatherDevourNight)
          this.fatherDevourNight = this.day + 1;
      }
      if (p.role === "狼父") {
        const daughter = this.players.find((q) => q.role === "狼女");
        if (daughter && daughter.alive && !this.daughterGazeNight) {
          this.daughterGazeNight = this.day + 1;
          this.gazeUsed = [];
          this.gaze = [];
        }
      }
      if (p.role === "夜魘") this.possessed = null;
      if (this.sheriffSeat === cur.seat) {
        ctx.sheriffDied = { seat: cur.seat, cause: cur.cause };
      }
      // 攝夢人 death drags the current dream target (any cause).
      if (p.role === "攝夢人" && this.dreamTarget) {
        const dt = this.bySeat(this.dreamTarget);
        if (dt && dt.alive) ctx.queue.push({ seat: dt.seat, cause: "dream_link" });
      }
      // 狼美人殉情： exile/poison/hunter-shot only (Bot reasons verbatim;
      // knife, wolfking-shot, duel, boom do NOT drag the charm target).
      if (p.role === "狼美人" && this.charmTarget &&
          ["exile", "poison", "hunter_shot"].includes(cur.cause)) {
        const ct = this.bySeat(this.charmTarget);
        if (ct && ct.alive) ctx.queue.push({ seat: ct.seat, cause: "charm_link" });
      }
      // Lover 殉情 partner (cupid lovers / bride couple / shadow
      // pair), queued AFTER any shot so an exiled hunter lover
      // shoots first (C6); the 殉情 partner never shoots.
      let loverPartner = null;
      if (this.lovers.length === 2 && this.lovers.includes(cur.seat)) {
        loverPartner = this.lovers[0] === cur.seat
          ? this.lovers[1] : this.lovers[0];
      } else if (this.brideTrio &&
          (cur.seat === this.brideTrio.bride ||
           cur.seat === this.brideTrio.groom)) {
        loverPartner = cur.seat === this.brideTrio.bride
          ? this.brideTrio.groom : this.brideTrio.bride;
      } else if (this.shadowPair() &&
          (p.role === "影子" || p.role === "復仇者")) {
        const other = this.players.find((q) =>
          q.seat !== cur.seat &&
          (q.role === "影子" || q.role === "復仇者"));
        loverPartner = other ? other.seat : null;
      }
      if (loverPartner) {
        const lp = this.bySeat(loverPartner);
        if (!lp || !lp.alive) loverPartner = null;
      }
      const mech2Entry = this.mechs[cur.seat];
      const mech2Slot = mech2Entry
        ? mech2Entry.slots[mech2Entry.role === "覺醒機械狼"
            ? mech2Entry.identityIdx : 0] : null;
      const mech2CanShoot = !!(mech2Entry && mech2Slot &&
        (mech2Slot.role === "獵人" || mech2Slot.role === "狼王") &&
        !mech2Entry.shotFired && this.day >= mech2Slot.effectiveFrom);
      const shotSources = [];
      const trioWolfKing = p.role === "狼王" && this.brideTrio &&
        this.brideTrioSeats().includes(cur.seat);
      const roleGun = (p.role === "獵人" ||
          (p.role === "狼王" && !trioWolfKing) ||
          (p.role === "機械狼" && this.mechLearnedRole === "獵人") ||
          mech2CanShoot ||
          (p.role === "影子" && this.shadowInherited &&
            (this.shadowMasterRole === "獵人" ||
             this.shadowMasterRole === "狼王"))) &&
        (cur.cause === "wolf_kill" || cur.cause === "exile");
      if (roleGun) shotSources.push(p.role);
      // Qin/Xiang guns: knife/exile only (Q5); Qin not as last wolf.
      if ((p.role === "秦始皇" || p.role === "項少龍") &&
          (cur.cause === "wolf_kill" || cur.cause === "exile")) {
        if (p.role !== "秦始皇" || this.aliveWolves().length > 0) {
          shotSources.push(p.role);
        }
      }
      // Gift/trader guns: any death except poison (N8).
      if (cur.cause !== "poison") {
        if (this.giftItemOf(cur.seat, "獵槍")) shotSources.push("獵槍");
        if (this.traderGifts && this.traderGifts.gun === cur.seat &&
            !this.traderUsed.gun) shotSources.push("獵人槍");
      }
      const canShoot = shotSources.length > 0 &&
        // Feared hunter/狼王 killed that night cannot shoot (game.js).
        !(cur.cause === "wolf_kill" && this.fearedSeat === cur.seat &&
          this.fearedDay === this.day) &&
        !this.winnerNow() && this.alive().length > 0;
      if (canShoot) {
        if (mech2CanShoot) mech2Entry.shotFired = true;
        for (const src of shotSources) {
          if (src === "獵槍") this.giftItemOf(cur.seat, "獵槍").used = true;
          if (src === "獵人槍") this.traderUsed.gun = true;
        }
        if (ctx.deferShot) {
          for (const src of shotSources) {
            this.deferredShots.push({ kind: "shot", seat: p.seat,
              role: src, cause: cur.cause });
          }
        } else if (p.isBot || p.botTakeover) {
          for (const src of shotSources) {
            this.applyShot(p, cur.cause, this.botShotTarget(p), ctx, src);
          }
        } else {
          this.pendingShot = { seat: p.seat, role: shotSources[0],
            cause: cur.cause, sourcesLeft: shotSources.slice(1) };
          this.emit({ type: "shot_pending", day: this.day, seat: p.seat });
          this.emit(this.shotPromptFor(p), p.seat);
          this.armTimer(() => {
            if (this.pendingShot && this.pendingShot.seat === p.seat) {
              this.submitShot(p.seat, this.botShotTarget(p), true);
            }
          }, 25);
          if (loverPartner) {
            ctx.queue.push({ seat: loverPartner, cause: "lover_link" });
          }
          return; // paused until submitShot
        }
      }
      if (loverPartner) {
        ctx.queue.push({ seat: loverPartner, cause: "lover_link" });
      }
      // Revenge assassinate on any death (H6), except in the
      // shadow pair where the original skill is lost (H7).
      if (p.role === "復仇者" && !this.shadowPair() &&
          !this.revengeUsed && !this.winnerNow() &&
          this.alive().length > 0) {
        if (ctx.deferShot) {
          this.deferredShots.push({ kind: "revenge", seat: p.seat,
            role: p.role, cause: cur.cause });
        } else if (p.isBot || p.botTakeover) {
          this.applyRevenge(p, this.botRevengeTarget(p), ctx);
        } else {
          this.pendingDayChoice = { kind: "revenge", seat: p.seat,
            role: p.role };
          this.emit({ type: "day_choice_pending", day: this.day,
            seat: p.seat, kind: "revenge", seconds: 15 });
          this.emit(this.dayChoicePromptFor(p), p.seat);
          this.armTimer(() => {
            if (this.pendingDayChoice &&
                this.pendingDayChoice.seat === p.seat) {
              this.submitDayChoice(p.seat,
                { kind: "revenge",
                  target: this.botRevengeTarget(p) }, true);
            }
          }, 15);
          return; // paused until submitDayChoice
        }
      }
      // 狼女 (non-poison death) / 聖徒 (any death) direction take
      // (skills33-b4 directionDeath): choose 正序/逆序， nearest
      // villager （狼女） or wolf/villager （聖徒； wolf-only once
      // shielded by the monk) dies, bypassing protection. Human
      // chooser pauses the chain (day-choice channel, 15s; timeout
      // = Bot direction); night deaths defer until after announce,
      // like hunter shots.
      const directionKind = p.role === "狼女" && cur.cause !== "poison"
        ? "daughter" : p.role === "聖徒" ? "saint" : null;
      if (directionKind && !this.winnerNow() && this.alive().length > 0 &&
          (this.directionTarget(directionKind, cur.seat, "forward") ||
           this.directionTarget(directionKind, cur.seat, "reverse"))) {
        if (ctx.deferShot) {
          this.deferredShots.push({ kind: "direction",
            directionKind, seat: p.seat, role: p.role, cause: cur.cause });
        } else if (p.isBot || p.botTakeover) {
          this.applyDirection(p, directionKind,
            this.botDirection(p, directionKind), ctx);
        } else {
          this.pendingDayChoice = { kind: "direction", directionKind,
            seat: p.seat, role: p.role };
          this.emit({ type: "day_choice_pending", day: this.day,
            seat: p.seat, kind: "direction", seconds: 15 });
          this.emit(this.dayChoicePromptFor(p), p.seat);
          this.armTimer(() => {
            if (this.pendingDayChoice &&
                this.pendingDayChoice.seat === p.seat) {
              this.submitDayChoice(p.seat,
                { kind: "direction",
                  direction: this.botDirection(p, directionKind) }, true);
            }
          }, 15);
          return; // paused until submitDayChoice
        }
      }
    }
    this._deathCtx = null;
    ctx.onDone(ctx.deaths);
  }
  /* Nearest alive seat in a direction matching the take rule (b4
     nearest/directionTarget). direction: "forward" （正序， seat+1…)
     | "reverse" （逆序， seat-1…). */
  directionTarget(kind, fromSeat, direction) {
    const n = this.size;
    for (let d = 1; d < n; d++) {
      const s = direction === "reverse"
        ? (((fromSeat - 1 - d) % n) + n) % n + 1
        : ((fromSeat - 1 + d) % n) + 1;
      const q = this.bySeat(s);
      if (!q || !q.alive) continue;
      if (kind === "daughter") { if (q.role === "平民") return s; }
      else if (this.saintShielded) { if (this.isEffectiveWolf(q)) return s; }
      else if (this.isEffectiveWolf(q) || q.role === "平民") return s;
    }
    return 0;
  }
  botDirection(p, kind) {
    // 聖徒 bot takes the side with a wolf if any; 狼女 random (b4).
    if (kind === "saint") {
      const wolfDirs = ["forward", "reverse"].filter((d) => {
        const t = this.directionTarget(kind, p.seat, d);
        return t && this.isEffectiveWolf(this.bySeat(t));
      });
      if (wolfDirs.length)
        return wolfDirs[Math.floor(this.rnd() * wolfDirs.length)];
    }
    return this.rnd() < 0.5 ? "forward" : "reverse";
  }
  applyDirection(p, kind, direction, ctx) {
    const target = this.directionTarget(kind, p.seat, direction);
    this.logEv(p.seat + "號" + (kind === "daughter" ? "狼女" : "聖徒") +
      "揀" + (direction === "reverse" ? "逆序" : "正序") +
      (target ? "帶走" + target + "號" : "，無目標"));
    this.emit({ type: "day_choice_result", day: this.day, seat: p.seat,
      kind: "direction", direction, target: target || 0 });
    if (target && ctx) {
      ctx.queue.push({ seat: target,
        cause: kind === "daughter" ? "daughter_take" : "saint_take" });
    }
    return target;
  }
  dayChoicePromptFor(p) {
    const pend = this.pendingDayChoice;
    if (pend && pend.kind === "robot") {
      return { type: "day_choice_prompt", day: this.day, seat: p.seat,
        kind: "robot", role: p.role, seconds: 15,
        options: ["activate", "decline"],
        voters: pend.voters.slice(),
        text: "異陣營玩家投咗你：引爆帶走佢哋，你自己一齊出局，" +
          "定唔引爆留命？逾時跟 Bot 判定。" };
    }
    if (pend && pend.kind === "revenge") {
      return { type: "day_choice_prompt", day: this.day, seat: p.seat,
        kind: "revenge", role: p.role, seconds: 15,
        candidates: this.alive().map((q) => q.seat),
        text: "揀 1 人刺殺：對立陣營倒牌，同陣營無事；" +
          "刺中未變身影子你單獨勝利。逾時自動揀目標。" };
    }
    return { type: "day_choice_prompt", day: this.day, seat: p.seat,
      kind: "direction", role: p.role, seconds: 15,
      options: ["forward", "reverse"],
      text: pend && pend.directionKind === "daughter"
        ? "揀正序或逆序，帶走最近嘅平民。逾時自動隨機方向。"
        : "揀正序或逆序，帶走最近嘅狼人或平民。逾時自動揀有狼嗰邊。" };
  }
  botRevengeTarget(p) {
    const shadow = this.players.find((q) => q.role === "影子");
    const pool = this.alive().filter((q) => q.seat !== p.seat &&
      (!shadow || q.seat !== shadow.seat) &&
      this.effectiveFaction(q) !== this.revengeFaction &&
      this.effectiveFaction(q) !== "third");
    const list = pool.length ? pool
      : this.alive().filter((q) => q.seat !== p.seat &&
          (!shadow || q.seat !== shadow.seat));
    return list.length
      ? list[Math.floor(this.rnd() * list.length)].seat : 0;
  }
  /* Revenge assassinate (H6): opposite faction dies bypassing
     protection; same/third faction nothing; untransformed shadow
     = solo win immediately. */
  applyRevenge(p, target, ctx) {
    this.revengeUsed = true;
    const t = target ? this.bySeat(target) : null;
    let died = null;
    if (t && t.alive && t.role === "影子" && !this.shadowInherited &&
        !this.shadowPair()) {
      this.lockedWinner = "revenge";
      this.logEv(p.seat + "號復仇者刺中未變身影子，單獨勝利");
      this.emit({ type: "day_choice_result", day: this.day,
        seat: p.seat, kind: "revenge", target, soloWin: true });
      return target;
    }
    if (t && t.alive &&
        this.effectiveFaction(t) !== this.revengeFaction &&
        this.effectiveFaction(t) !== "third") {
      died = target;
      if (ctx) ctx.queue.push({ seat: target, cause: "revenge_kill" });
    }
    this.logEv(p.seat + "號復仇者刺殺" +
      (target ? target + "號" + (died ? "，倒牌" : "，無效") : "（放棄）"));
    this.emit({ type: "day_choice_result", day: this.day,
      seat: p.seat, kind: "revenge", target: target || 0, died });
    return died;
  }
  /* Day-choice channel: direction take （狼女/聖徒） and prince
     reversal （王子首次放逐）. Payload: {kind:"direction",
     direction:"forward"|"reverse"|"正序"|"逆序"} |
     {kind:"prince", activate:true|false}. */
  submitDayChoice(seat, payload, isBot) {
    payload = payload || {};
    if (payload.kind === "prince" || payload.kind === "gift_prince") {
      return this.submitPrinceChoice(seat, payload, isBot);
    }
    const pend = this.pendingDayChoice;
    if (!pend || pend.seat !== seat) return { error: "no_day_choice" };
    if (pend.kind === "robot") {
      if (payload.kind !== "robot") return { error: "bad_kind" };
      this.pendingDayChoice = null;
      this.clearTimer();
      this.finishVoteWithRobot(pend.ctx, payload.activate !== false);
      return { ok: true };
    }
    if (pend.kind === "revenge") {
      if (payload.kind !== "revenge") return { error: "bad_kind" };
      const target = payload.target || 0;
      if (target && (!Number.isInteger(target) ||
          !this.bySeat(target) || !this.bySeat(target).alive ||
          target === seat)) return { error: "bad_target" };
      const ctx = this._deathCtx;
      if (!ctx) return { error: "no_day_choice" };
      this.pendingDayChoice = null;
      this.clearTimer();
      this.applyRevenge(this.bySeat(seat), target, ctx);
      this.continueDeathChain();
      return { ok: true };
    }
    const dir = payload.direction === "reverse" || payload.direction === "逆序"
      ? "reverse"
      : payload.direction === "forward" || payload.direction === "正序"
        ? "forward" : null;
    if (!dir) return { error: "bad_direction" };
    const ctx = this._deathCtx;
    if (!ctx) return { error: "no_day_choice" };
    this.pendingDayChoice = null;
    this.clearTimer();
    this.applyDirection(this.bySeat(seat), pend.directionKind, dir, ctx);
    this.continueDeathChain();
    return { ok: true };
  }
  /* Fire shots deferred from the night, one shooter at a time. */
  resumeDeferredShots(next) {
    const shot = this.deferredShots.shift();
    if (!shot) { next(); return; }
    if (this.winnerNow() || !this.alive().length) {
      this.deferredShots = []; next(); return;
    }
    const shooter = this.bySeat(shot.seat);
    this._deathCtx = { queue: [], deaths: [], deferShot: false,
      sheriffDied: null, onDone: () => this.resumeDeferredShots(next) };
    if (shot.kind === "revenge") {
      if (shooter.isBot || shooter.botTakeover) {
        this.applyRevenge(shooter, this.botRevengeTarget(shooter),
          this._deathCtx);
        this.continueDeathChain();
      } else {
        this.pendingDayChoice = { kind: "revenge", seat: shot.seat,
          role: shot.role };
        this.emit({ type: "day_choice_pending", day: this.day,
          seat: shot.seat, kind: "revenge", seconds: 15 });
        this.emit(this.dayChoicePromptFor(shooter), shot.seat);
        this.armTimer(() => {
          if (this.pendingDayChoice &&
              this.pendingDayChoice.seat === shot.seat) {
            this.submitDayChoice(shot.seat,
              { kind: "revenge",
                target: this.botRevengeTarget(shooter) }, true);
          }
        }, 15);
      }
      return;
    }
    if (shot.kind === "direction") {
      // Deferred 狼女/聖徒 direction take after the announcement.
      if (shooter.isBot || shooter.botTakeover) {
        this.applyDirection(shooter, shot.directionKind,
          this.botDirection(shooter, shot.directionKind), this._deathCtx);
        this.continueDeathChain();
      } else {
        this.pendingDayChoice = { kind: "direction",
          directionKind: shot.directionKind, seat: shot.seat,
          role: shot.role };
        this.emit({ type: "day_choice_pending", day: this.day,
          seat: shot.seat, kind: "direction", seconds: 15 });
        this.emit(this.dayChoicePromptFor(shooter), shot.seat);
        this.armTimer(() => {
          if (this.pendingDayChoice &&
              this.pendingDayChoice.seat === shot.seat) {
            this.submitDayChoice(shot.seat,
              { kind: "direction",
                direction: this.botDirection(shooter, shot.directionKind) },
              true);
          }
        }, 15);
      }
      return;
    }
    if (shooter.isBot || shooter.botTakeover) {
      this.applyShot(shooter, shot.cause, this.botShotTarget(shooter), this._deathCtx);
      this.continueDeathChain();
    } else {
      this.pendingShot = shot;
      this.emit({ type: "shot_pending", day: this.day, seat: shot.seat });
      this.emit(this.shotPromptFor(shooter), shot.seat);
      this.armTimer(() => {
        if (this.pendingShot && this.pendingShot.seat === shot.seat) {
          this.submitShot(shot.seat, this.botShotTarget(shooter), true);
        }
      }, 25);
    }
  }
  shotPromptFor(p) {
    return { type: "shot_prompt", day: this.day, seat: p.seat, role: p.role,
      cause: this.pendingShot ? this.pendingShot.cause : null,
      candidates: this.alive().map((q) => q.seat) };
  }
  botShotTarget(p) {
    const others = this.alive().filter((q) => q.seat !== p.seat);
    const pool = this.isEffectiveWolf(p)
      ? others.filter((q) => !this.isEffectiveWolf(q)) : others;
    const list = pool.length ? pool : others;
    return list.length ? list[Math.floor(this.rnd() * list.length)].seat : 0;
  }
  applyShot(shooter, cause, target, ctx, source) {
    let died = null;
    if (target) {
      const t = this.bySeat(target);
      const nightImmune = t && t.role === "惡靈騎士" && cause === "wolf_kill";
      if (t && t.alive && !nightImmune) {
        // 吸血鬼第一條命： shot lands but he survives (chain intercept).
        died = (t.role === "吸血鬼" && this.vampireLives > 1) ? null : target;
        ctx.queue.push({ seat: target,
          cause: shooter.role === "狼王" ? "wolfking_shot" : "hunter_shot" });
        this.addScore(shooter.seat,
          (shooter.role === "狼王") === isWolf(t.role) ? -1 : 2);
        // Qin/Xiang gunning each other: independent win, immediate
        // end (Q6); if the target was the last god/wolf the whole
        // team wins instead.
        if (died && shooter.role === "秦始皇" && t.role === "項少龍") {
          const otherGods = this.alive().filter((q) =>
            q.seat !== target && this.pitOf(q) === "god").length;
          this.lockedWinner = otherGods === 0 ? "wolf" : "qin";
        }
        if (died && shooter.role === "項少龍" && t.role === "秦始皇") {
          const otherWolves = this.alive().filter((q) =>
            q.seat !== target && this.countingWolf(q)).length;
          this.lockedWinner = otherWolves === 0 ? "good" : "xiang";
        }
      }
    }
    this.logEv(shooter.seat + "號開槍" + (target ? "帶走" + target + "號" : "（壓槍）") +
      (target && !died ? "，未生效" : ""));
    this.emit({ type: "shot_result", day: this.day, shooter: shooter.seat,
      target: target || 0, died, source: source || shooter.role });
    return died;
  }
  submitShot(seat, target, isBot) {
    if (!this.pendingShot || this.pendingShot.seat !== seat) return { error: "no_pending_shot" };
    const ctx = this._deathCtx;
    if (!ctx) return { error: "no_pending_shot" };
    if (target !== 0 && target !== null && target !== undefined &&
        (!Number.isInteger(target) || !this.bySeat(target) ||
         !this.bySeat(target).alive || target === seat)) {
      return { error: "bad_target" };
    }
    const shooter = this.bySeat(seat);
    const cause = this.pendingShot.cause;
    const source = this.pendingShot.role;
    const sourcesLeft = this.pendingShot.sourcesLeft || [];
    this.pendingShot = null;
    this.clearTimer();
    this.applyShot(shooter, cause, target || 0, ctx, source);
    if (sourcesLeft.length && !this.winnerNow() &&
        this.alive().length > 0) {
      this.pendingShot = { seat, role: sourcesLeft[0], cause,
        sourcesLeft: sourcesLeft.slice(1) };
      this.emit({ type: "shot_pending", day: this.day, seat });
      this.emit(this.shotPromptFor(shooter), seat);
      this.armTimer(() => {
        if (this.pendingShot && this.pendingShot.seat === seat) {
          this.submitShot(seat, this.botShotTarget(shooter), true);
        }
      }, 25);
      return { ok: true };
    }
    this.continueDeathChain();
    return { ok: true };
  }

  /* ---- badge transfer / tear ----
     Sheriff out (any cause except own boom): transfer to a living
     player or tear (0), 15s. Own boom: badge torn, no choice (Bot).
     Bot sheriff always transfers (wolf -> wolf teammate if any).
     Human timeout: torn. Disconnect: bot takeover transfers. */
  badgeCheckThen(next, causeHint) {
    const seat = this.sheriffSeat;
    if (!seat || this.badgeSwallowed || this.winnerNow()) { next(); return; }
    const holder = this.bySeat(seat);
    if (holder && holder.alive) { next(); return; }
    const cause = causeHint || "death";
    if (cause === "boom") {
      this.sheriffSeat = 0;
      this.logEv(seat + "號警長自爆，警徽撕毀");
      this.emit({ type: "badge_transferred", day: this.day, fromSeat: seat, toSeat: 0 });
      next(); return;
    }
    this.phase = "badge_transfer";
    this.pendingBadgeTransfer = { fromSeat: seat, cause, next };
    this.emit({ type: "badge_transfer_begin", day: this.day, fromSeat: seat, seconds: 15 });
    this.armTimer(() => {
      if (this.pendingBadgeTransfer && this.pendingBadgeTransfer.fromSeat === seat) {
        this.submitBadgeTransfer(seat, 0, true);
      }
    }, 15);
    if (holder && (holder.isBot || holder.botTakeover)) {
      this.submitBadgeTransfer(seat, this.botBadgeTarget(holder), true);
    }
  }
  botBadgeTarget(holder) {
    const others = this.alive().filter((q) => q.seat !== holder.seat);
    if (!others.length) return 0;
    const mates = this.isEffectiveWolf(holder)
      ? others.filter((q) => this.isEffectiveWolf(q)) : [];
    const pool = mates.length ? mates : others;
    return pool[Math.floor(this.rnd() * pool.length)].seat;
  }
  submitBadgeTransfer(seat, target, isBot) {
    const pend = this.pendingBadgeTransfer;
    if (!pend || pend.fromSeat !== seat) return { error: "no_badge_transfer" };
    if (target !== 0 && target !== null && target !== undefined &&
        (!Number.isInteger(target) || target === seat || !this.bySeat(target) ||
         !this.bySeat(target).alive)) {
      return { error: "bad_target" };
    }
    const toSeat = target || 0;
    this.pendingBadgeTransfer = null;
    this.clearTimer();
    this.sheriffSeat = toSeat;
    this.logEv(seat + "號警徽" + (toSeat ? "移交" + toSeat + "號" : "撕毀"));
    this.emit({ type: "badge_transferred", day: this.day, fromSeat: seat, toSeat });
    const next = pend.next;
    if (next) next();
    return { ok: true };
  }

  /* ---- turn phases: speech / sheriff speech / PK / last words ---- */
  beginTurnPhase(phase, order, seconds, onDone, onTurn) {
    this.phase = phase;
    this.speechOrder = order.slice();
    this.speechIdx = 0;
    this._turnSeconds = seconds;
    this._turnDone = onDone;
    this._onTurn = onTurn || null;
    this.announceSpeaker();
  }
  currentSpeaker() {
    return TURN_PHASES.includes(this.phase)
      ? (this.speechOrder[this.speechIdx] ?? null) : null;
  }
  /* A seat may take its turn if alive, flipped idiot (speech only),
     unannounced night-dead (election/last words), or last-words dead. */
  turnSeatOk(seat) {
    const p = this.bySeat(seat);
    if (!p) return false;
    if (this.phase === "sheriff_speech") return this.sheriffCandidates.includes(seat);
    if (this.phase === "sheriff_pk_speech") return this.sheriffPkCandidates.includes(seat);
    if (p.alive) return true;
    if (this.phase === "speech" && p.idiotFlipped) return true;
    if (this.phase === "last_words" || this.phase === "boom_last_words") return true;
    return false;
  }
  announceSpeaker() {
    let seat = this.currentSpeaker();
    while (seat !== null && !this.turnSeatOk(seat)) {
      this.speechIdx += 1;
      seat = this.currentSpeaker();
    }
    if (seat === null) {
      const done = this._turnDone;
      this._turnDone = null; this._onTurn = null;
      if (done) done();
      return;
    }
    const p = this.bySeat(seat);
    if (this.phase === "sheriff_speech") {
      this.emit({ type: "sheriff_speech_begin", day: this.day, seat, seconds: this._turnSeconds });
    } else if (this.phase === "sheriff_pk_speech") {
      this.emit({ type: "sheriff_speech_begin", day: this.day, seat,
        seconds: this._turnSeconds, pk: true });
    } else if (this.phase === "speech") {
      this.emit({ type: "speech_turn", day: this.day, seat, seconds: this._turnSeconds });
    }
    if (this._onTurn) this._onTurn(seat);
    const phaseAtArm = this.phase;
    this.armTimer(() => {
      if (this.phase === phaseAtArm && this.currentSpeaker() === seat) {
        this.speechDone(seat, true);
      }
    }, this._turnSeconds);
    if (p.isBot || p.botTakeover) this.botTurn(seat);
  }
  /* Bot turn: sheriff speech may boom/withdraw; day speech may boom
     (wolf) or duel (knight); last words just end. */
  botTurn(seat) {
    const p = this.bySeat(seat);
    if (!p) return;
    if (this.phase === "sheriff_speech" || this.phase === "sheriff_pk_speech") {
      if (this.botBoomCheck(p)) return;
      if (this.phase === "sheriff_speech" && this.botWithdrawCheck(p)) return;
      this.speechDone(seat, true);
      return;
    }
    if (this.phase === "speech") {
      if (this.botBoomCheck(p)) return;
      if (this.phase !== "speech") return;
      if (this.botDuelCheck(p)) return;
      if (this.phase !== "speech" || this.currentSpeaker() !== seat) return;
      this.speechDone(seat, true);
      return;
    }
    this.speechDone(seat, true); // last words: bot ends at once
  }
  speechDone(seat, forced) {
    if (!TURN_PHASES.includes(this.phase)) return { error: "not_speech" };
    if (this.currentSpeaker() !== seat && !forced) return { error: "not_your_turn" };
    if (this.currentSpeaker() === null) return { error: "not_speech" };
    this.clearTimer();
    this.speechIdx += 1;
    this.announceSpeaker();
    return { ok: true };
  }

  /* ---- sheriff election ---- */
  electionEligibleSeats() {
    // Everyone not publicly dead before the election: day-1 all seats;
    // resumed election excludes earlier public deaths + boom seats,
    // includes tonight's unannounced dead (Bot allowDead).
    return this.players
      .filter((p) => p.alive || this.unannouncedDeathSeats.includes(p.seat))
      .map((p) => p.seat).sort((a, b) => a - b);
  }
  beginSheriffSignup() {
    this.phase = "sheriff_signup";
    this._electionEligible = this.electionEligibleSeats();
    this.sheriffSignup = {};
    this.sheriffCandidates = [];
    this.sheriffWithdrawn = [];
    this.emit({ type: "sheriff_signup_begin", day: this.day, seconds: 15 });
    this.armTimer(() => this.forceSheriffSignup(), 15);
    for (const seat of this._electionEligible) {
      const p = this.bySeat(seat);
      if (p.isBot || p.botTakeover) {
        this.submitSheriffSignup(seat, this.botRaise(p), true);
      }
    }
    this.maybeFinishSignup();
  }
  botRaise(p) {
    if (p.role === "預言家" || p.role === "通靈師") return this.rnd() < 0.9;
    if (isWolf(p.role)) return this.rnd() < 0.35;
    if (isGod(p.role)) return this.rnd() < 0.3;
    return this.rnd() < 0.15;
  }
  submitSheriffSignup(seat, run, isBot) {
    if (this.phase !== "sheriff_signup") return { error: "not_sheriff_signup" };
    if (!this._electionEligible.includes(seat)) return { error: "not_eligible" };
    if (this.sheriffSignup[seat] !== undefined) return { error: "already_signed" };
    this.sheriffSignup[seat] = !!run;
    if (!isBot) this.maybeFinishSignup();
    return { ok: true };
  }
  forceSheriffSignup() {
    if (this.phase !== "sheriff_signup") return;
    for (const seat of this._electionEligible) {
      if (this.sheriffSignup[seat] === undefined) {
        const p = this.bySeat(seat);
        this.submitSheriffSignup(seat, this.botRaise(p), true);
      }
    }
    this.maybeFinishSignup();
  }
  maybeFinishSignup() {
    if (this.phase !== "sheriff_signup") return;
    if (!this._electionEligible.every((s) => this.sheriffSignup[s] !== undefined)) return;
    this.clearTimer();
    this.sheriffCandidates = this._electionEligible
      .filter((s) => this.sheriffSignup[s]);
    this.emit({ type: "sheriff_candidates", day: this.day,
      seats: this.sheriffCandidates.slice() });
    if (!this.sheriffCandidates.length) {
      this.finishElection(0, {}, {}, "no_candidates");
      return;
    }
    this.beginSheriffSpeech();
  }
  beginSheriffSpeech() {
    const order = this.sheriffCandidates.slice().sort((a, b) => a - b);
    this.beginTurnPhase("sheriff_speech", order, 120, () => {
      if (!this.sheriffCandidates.length) {
        this.finishElection(0, {}, {}, "all_withdrawn");
      } else if (this.sheriffCandidates.length === 1) {
        this.finishElection(this.sheriffCandidates[0], {}, {});
      } else {
        this.beginSheriffVote(false);
      }
    });
  }
  beginSheriffContinuation() {
    // Boom #1 yesterday: resume today before tonight's announcement.
    this._electionEligible = this.electionEligibleSeats();
    if (this._electionPendingMode === "signup") {
      this.beginSheriffSignup();
      return;
    }
    this.sheriffCandidates = this.sheriffCandidates
      .filter((s) => this._electionEligible.includes(s) &&
        !this.sheriffWithdrawn.includes(s));
    this.emit({ type: "sheriff_candidates", day: this.day,
      seats: this.sheriffCandidates.slice(), resumed: true });
    if (!this.sheriffCandidates.length) {
      this.finishElection(0, {}, {}, "no_candidates");
      return;
    }
    this.beginSheriffSpeech();
  }
  botWithdrawCheck(p) {
    let prob;
    if (p.role === "預言家") prob = 0.04;
    else if (isWolf(p.role)) prob = 0.45;
    else if (isGod(p.role)) prob = 0.5;
    else prob = 0.65;
    if (this.sheriffCandidates.length <= 2) prob *= 0.5;
    if (this.rnd() >= prob) return false;
    const r = this.submitSheriffWithdraw(p.seat, true);
    return !!r.ok;
  }
  submitSheriffWithdraw(seat, isBot) {
    if (this.phase !== "sheriff_speech") return { error: "not_sheriff_speech" };
    if (!this.sheriffCandidates.includes(seat)) return { error: "not_candidate" };
    this.sheriffCandidates = this.sheriffCandidates.filter((s) => s !== seat);
    if (!this.sheriffWithdrawn.includes(seat)) this.sheriffWithdrawn.push(seat);
    this.emit({ type: "sheriff_withdraw", day: this.day, seat });
    if (!this.sheriffCandidates.length) {
      this.clearTimer();
      this._turnDone = null;
      this.finishElection(0, {}, {}, "all_withdrawn");
      return { ok: true };
    }
    if (this.sheriffCandidates.length === 1) {
      this.clearTimer();
      this._turnDone = null;
      this.finishElection(this.sheriffCandidates[0], {}, {});
      return { ok: true };
    }
    if (this.currentSpeaker() === seat) this.speechDone(seat, true);
    return { ok: true };
  }
  sheriffVoters(pk) {
    const excluded = pk ? this.sheriffPkCandidates : this.sheriffCandidates;
    return this._electionEligible.filter((s) => !excluded.includes(s));
  }
  beginSheriffVote(pk) {
    this.phase = pk ? "sheriff_pk_vote" : "sheriff_vote";
    this.sheriffVotes = {};
    const candidates = pk ? this.sheriffPkCandidates : this.sheriffCandidates;
    this.emit({ type: "sheriff_vote_begin", day: this.day,
      candidates: candidates.slice(), seconds: 15, pk: !!pk });
    this.armTimer(() => this.forceSheriffVote(), 15);
    for (const seat of this.sheriffVoters(pk)) {
      const p = this.bySeat(seat);
      if (p.isBot || p.botTakeover) {
        this.submitSheriffVote(seat, this.botSheriffVote(p, candidates), true);
      }
    }
    this.maybeResolveSheriffVote();
  }
  botSheriffVote(p, candidates) {
    if (!candidates.length) return 0;
    if (this.isEffectiveWolf(p)) {
      const mates = candidates.filter((s) => this.isEffectiveWolf(this.bySeat(s)));
      if (mates.length) return mates[Math.floor(this.rnd() * mates.length)];
    }
    return candidates[Math.floor(this.rnd() * candidates.length)];
  }
  submitSheriffVote(seat, target, isBot) {
    const pk = this.phase === "sheriff_pk_vote";
    if (this.phase !== "sheriff_vote" && !pk) return { error: "not_sheriff_vote" };
    if (!this.sheriffVoters(pk).includes(seat)) return { error: "not_sheriff_voter" };
    if (this.sheriffVotes[seat] !== undefined) return { error: "already_voted" };
    const candidates = pk ? this.sheriffPkCandidates : this.sheriffCandidates;
    if (target !== 0 && !candidates.includes(target)) return { error: "bad_target" };
    this.sheriffVotes[seat] = target;
    this.emit({ type: "sheriff_vote_cast", day: this.day, seat,
      votedCount: Object.keys(this.sheriffVotes).length, pk });
    if (!isBot) this.maybeResolveSheriffVote();
    return { ok: true };
  }
  forceSheriffVote() {
    const pk = this.phase === "sheriff_pk_vote";
    if (this.phase !== "sheriff_vote" && !pk) return;
    const candidates = pk ? this.sheriffPkCandidates : this.sheriffCandidates;
    for (const seat of this.sheriffVoters(pk)) {
      if (this.sheriffVotes[seat] === undefined) {
        this.submitSheriffVote(seat, this.botSheriffVote(this.bySeat(seat), candidates), true);
      }
    }
    this.maybeResolveSheriffVote();
  }
  maybeResolveSheriffVote() {
    const pk = this.phase === "sheriff_pk_vote";
    if (this.phase !== "sheriff_vote" && !pk) return;
    if (!this.sheriffVoters(pk).every((s) => this.sheriffVotes[s] !== undefined)) return;
    this.clearTimer();
    const candidates = pk ? this.sheriffPkCandidates : this.sheriffCandidates;
    const tally = {};
    candidates.forEach((s) => { tally[s] = 0; });
    Object.values(this.sheriffVotes).forEach((t) => { if (t) tally[t] += 1; });
    const ranked = candidates.slice().sort((a, b) => tally[b] - tally[a] || a - b);
    const tied = ranked.filter((s) => tally[s] === tally[ranked[0]]);
    const votes = Object.assign({}, this.sheriffVotes);
    if (tied.length === 1) {
      this.finishElection(tied[0], votes, tally);
      return;
    }
    if (!pk) {
      // 平票 PK: tied candidates speak again, everyone else revotes.
      this.sheriffPkCandidates = tied.slice();
      this.emit({ type: "sheriff_pk_begin", day: this.day,
        candidates: tied.slice(), votes, tally });
      this.beginTurnPhase("sheriff_pk_speech", tied.slice().sort((a, b) => a - b),
        120, () => this.beginSheriffVote(true));
      return;
    }
    this.finishElection(0, votes, tally, "pk_tie");
  }
  finishElection(winnerSeat, votes, tally, noneReason) {
    this.electionDone = true;
    this.electionPending = false;
    this._electionPendingMode = null;
    this.sheriffSeat = winnerSeat || 0;
    if (winnerSeat) {
      this.logEv(winnerSeat + "號當選警長");
      this.emit({ type: "sheriff_elected", day: this.day, seat: winnerSeat,
        votes: votes || {}, tally: tally || {} });
    } else {
      this.logEv("無警長（" + (noneReason || "none") + "）");
      this.emit({ type: "sheriff_none", day: this.day,
        reason: noneReason || "none", votes: votes || {}, tally: tally || {} });
    }
    this.announceAndContinueDay();
  }

  /* ---- wolf boom / white-wolf boom ---- */
  boomEligible(p) {
    if (this.wolfSpiritBoomBannedToday()) return false; // ninefix63 冰/火效果日唔准自爆
    if (!p || !this.canBoom(p)) return false;
    if (!BOOM_PHASES.includes(this.phase)) return false;
    if (p.alive) return true;
    // Unannounced night-dead wolf may still boom during the election.
    return this.phase.startsWith("sheriff_") &&
      this.unannouncedDeathSeats.includes(p.seat);
  }
  botBoomCheck(p) {
    if (!this.boomEligible(p)) return false;
    let prob = 0;
    if (this.phase.startsWith("sheriff_")) {
      prob = this.sheriffBoomCount === 1 ? 0.35 : 0.02; // Bot botWolfBoomSheriff
    } else if (p.role === "白狼王") {
      prob = this.day >= 2 ? 0.12 : 0.04;
    } else {
      prob = 0.01;
    }
    if (this.rnd() >= prob) return false;
    let target = 0;
    if (p.role === "白狼王" && !this.phase.startsWith("sheriff_")) {
      const goods = this.alive().filter((q) => q.seat !== p.seat && !isWolf(q.role));
      if (goods.length) target = goods[Math.floor(this.rnd() * goods.length)].seat;
    }
    const r = this.submitWolfBoom(p.seat, target, true);
    return !!r.ok;
  }
  submitWolfBoom(seat, target, isBot) {
    const p = this.bySeat(seat);
    if (!p || this.effectiveFaction(p) !== "wolf") {
      return { error: "not_wolf" };
    }
    if (!this.canBoom(p)) return { error: "cannot_boom" };
    if (this.wolfSpiritBoomBannedToday())
      return { error: "wolf_spirit_boom_banned" }; // ninefix63
    if (!BOOM_PHASES.includes(this.phase)) return { error: "cannot_boom_now" };
    if (!this.boomEligible(p)) return { error: "not_alive" };
    const inElection = this.phase.startsWith("sheriff_");
    const isWhite = p.role === "白狼王";
    let takeSeat = 0;
    if (isWhite && target) {
      // 白狼王警上自爆唔帶人 (Bot wolfBoom); take only after election.
      if (inElection) return { error: "white_boom_no_take_in_election" };
      const t = this.bySeat(target);
      if (!Number.isInteger(target) || target === seat || !t || !t.alive) {
        return { error: "bad_target" };
      }
      takeSeat = target;
    }
    this.clearTimer();
    this._turnDone = null; this._onTurn = null;
    this.boomCountToday += 1;
    if (isWhite) this.whiteWolfUsed = true;
    // 血月使徒自爆： gods sealed tonight (skills33 dayBoom).
    if (p.role === "血月使徒") this.sealedNight = this.day + 1;
    let swallowedBadge = false;
    if (inElection && this.sheriffEnabled && !this.electionDone && !this.badgeSwallowed) {
      this.sheriffBoomCount += 1;
      if (this.sheriffBoomCount >= 2) {
        swallowedBadge = true;
        this.badgeSwallowed = true;
        this.sheriffSeat = 0;
        this.electionDone = true;
        this.electionPending = false;
        this._electionPendingMode = null;
      } else {
        this.electionPending = true;
        this._electionPendingMode = this.phase === "sheriff_signup" ? "signup" : "speech";
        // Boomer leaves the candidate list for the resumed election.
        this.sheriffCandidates = this.sheriffCandidates.filter((s) => s !== seat);
      }
    }
    this.logEv(seat + "號狼人自爆" + (takeSeat ? "帶走" + takeSeat + "號" : "") +
      (swallowedBadge ? "，雙爆吞警徽" : ""));
    this.emit({ type: "wolf_boom", day: this.day, seat, swallowedBadge,
      target: takeSeat, boomCountToday: this.boomCountToday,
      sheriffBoomCount: this.sheriffBoomCount,
      bloodmoonSeal: p.role === "血月使徒" });
    if (swallowedBadge) {
      this.emit({ type: "sheriff_none", day: this.day, reason: "badge_swallowed" });
    }
    const initial = [{ seat, cause: "boom" }];
    if (takeSeat) initial.push({ seat: takeSeat, cause: "white_boom_take" });
    this.phase = "day";
    this.startDeathChain(initial, () => {
      // Sheriff boomer tears badge; white-take sheriff transfers.
      const cause = this.sheriffSeat === seat ? "boom" : "death";
      this.badgeCheckThen(() => {
        if (!isWhite) {
          // Plain/狼王 boom: 30s last words, skippable. 白狼王: none.
          this._lastWordsKind = "boom";
          this.beginTurnPhase("boom_last_words", [seat], 30,
            () => this.afterBoom(),
            (s) => this.emit({ type: "last_words_begin", day: this.day, seat: s,
              seconds: 30, kind: "boom" }));
        } else {
          this.afterBoom();
        }
      }, cause);
    }, { deferShot: false });
    return { ok: true };
  }
  afterBoom() {
    if (this.pendingNightDeaths) {
      // Election boom: announce tonight's deaths, fire deferred shots,
      // first-night last words, then night (election resumes tomorrow
      // unless swallowed).
      const deaths = this.announceNightDeaths();
      this.resumeDeferredShots(() => {
        if (this.checkWin()) return;
        const toNight = () => { if (!this.checkWin()) this.beginNight(); };
        if (this.day === 1 && !this.firstNightLastWordsDone) {
          this.runFirstNightLastWords(deaths, () => this.badgeCheckThen(toNight));
        } else {
          this.badgeCheckThen(toNight);
        }
      });
      return;
    }
    if (this.checkWin()) return;
    this.beginNight();
  }

  /* ---- knight duel ---- */
  knightDuelEligible(p) {
    /* ninefix62-D Leung拍板：無警長日間發言、投票前可決鬥一次/局，唔理警徽 */
    return !!(p && p.role === "騎士" && p.alive && !this.knightUsed &&
      this.phase === "speech");
  }
  botDuelCheck(p) {
    if (!this.knightDuelEligible(p) || this.day < 2) return false;
    if (this.rnd() >= 0.12) return false;
    const others = this.alive().filter((q) => q.seat !== p.seat);
    if (!others.length) return false;
    const target = others[Math.floor(this.rnd() * others.length)].seat;
    const r = this.submitKnightDuel(p.seat, target, true);
    return !!r.ok;
  }
  submitKnightDuel(seat, target, isBot) {
    const p = this.bySeat(seat);
    if (!p || p.role !== "騎士") return { error: "not_knight" };
    if (this.knightUsed) return { error: "knight_used" };
    if (this.phase !== "speech") return { error: "duel_speech_only" };
    /* ninefix62-D: duel_needs_sheriff 已移除（舊client錯誤文案保留相容） */
    if (!p.alive) return { error: "not_alive" };
    const t = this.bySeat(target);
    if (!Number.isInteger(target) || target === seat || !t || !t.alive) {
      return { error: "bad_target" };
    }
    this.knightUsed = true;
    this.clearTimer();
    const speakerAtDuel = this.currentSpeaker();
    /* ninefix63 附身騎士撞任何人都死（包括狼）；公開 log 唔可以寫
       「目標係好人」認證，否則附身局會俾假認證/洩漏。 */
    const possessedKnight = this.isWolfSpirit() &&
      this.wolfSpiritPossessedSeat() === seat;
    const success = isWolf(t.role) && !possessedKnight;
    const deadSeat = success ? target : seat;
    this.logEv(seat + "號騎士決鬥" + target + "號：" +
      (success ? target + "號係狼，出局，入夜"
        : this.isWolfSpirit() ? "騎士出局"
        : target + "號係好人，騎士出局"));
    this.phase = "day";
    this.startDeathChain([{ seat: deadSeat, cause: "duel" }], (deaths) => {
      this.emit({ type: "knight_duel", day: this.day, seat, target,
        success, deaths });
      this.badgeCheckThen(() => {
        if (this.checkWin()) return;
        if (success) { this.beginNight(); return; }
        // Knight died: speech continues. Advance only if the knight
        // was the current speaker; otherwise resume the same speaker.
        this.phase = "speech";
        if (speakerAtDuel === seat) this.speechIdx += 1;
        this.announceSpeaker();
      });
    }, { deferShot: false });
    return { ok: true };
  }

  /* ---- day speech + exile vote ---- */
  speechSeats() {
    // Speakers: alive + flipped idiot (out but speaks, Leung ruling).
    return this.players
      .filter((p) => p.alive || p.idiotFlipped)
      .map((p) => p.seat).sort((a, b) => a - b);
  }
  /* Direction order: forward starts at sheriff+1 ascending, reverse
     starts at sheriff-1 descending (wrapping the seat circle, skipping
     non-speakers); the sheriff always speaks last （歸票位）. */
  speechOrderFor(direction) {
    const speakers = this.speechSeats();
    const sheriff = this.sheriffSeat;
    if (!sheriff || !speakers.includes(sheriff)) return speakers;
    const rest = speakers.filter((seat) => seat !== sheriff);
    let ordered;
    if (direction === "reverse") {
      ordered = rest.filter((seat) => seat < sheriff).sort((a, b) => b - a)
        .concat(rest.filter((seat) => seat > sheriff).sort((a, b) => b - a));
    } else {
      ordered = rest.filter((seat) => seat > sheriff)
        .concat(rest.filter((seat) => seat < sheriff));
    }
    return ordered.concat([sheriff]);
  }
  beginSpeech() {
    const speakers = this.speechSeats();
    const sheriff = this.sheriffSeat ? this.bySeat(this.sheriffSeat) : null;
    // Living sheriff picks the speech direction first (15s; timeout
    // defaults to forward). No sheriff: plain seat order, no choice.
    if (sheriff && sheriff.alive && speakers.includes(sheriff.seat) &&
        speakers.length > 1) {
      this.phase = "speech_direction";
      this.speechDirection = null;
      this.emit({ type: "speech_direction_begin", day: this.day,
        sheriffSeat: sheriff.seat, seconds: 15 });
      this.armTimer(() => {
        if (this.phase === "speech_direction") {
          this.submitSpeechDirection(sheriff.seat, "forward", true);
        }
      }, 15);
      if (sheriff.isBot || sheriff.botTakeover) {
        this.submitSpeechDirection(sheriff.seat,
          this.rnd() < 0.5 ? "forward" : "reverse", true);
      }
      return;
    }
    this.beginTurnPhase("speech", this.speechOrderFor("forward"),
      this.size >= 12 ? 120 : 60, () => this.beginVote());
  }
  submitSpeechDirection(seat, direction, isBot) {
    if (this.phase !== "speech_direction") return { error: "not_speech_direction" };
    if (seat !== this.sheriffSeat) return { error: "not_sheriff" };
    const dir = direction === "reverse" || direction === "逆序" || direction === "逆"
      ? "reverse"
      : direction === "forward" || direction === "順序" || direction === "順"
        ? "forward" : null;
    if (!dir) return { error: "bad_direction" };
    this.clearTimer();
    this.speechDirection = dir;
    const order = this.speechOrderFor(dir);
    this.logEv(seat + "號警長揀" + (dir === "reverse" ? "逆序" : "順序") + "發言");
    this.emit({ type: "speech_direction", day: this.day, sheriffSeat: seat,
      direction: dir, order: order.slice() });
    this.beginTurnPhase("speech", order, this.size >= 12 ? 120 : 60,
      () => this.beginVote());
    return { ok: true };
  }
  eligibleVoters() {
    return this.alive().filter((p) => !p.idiotFlipped &&
      !(this.pendingBurnDeath &&
        this.pendingBurnDeath.seat === p.seat &&
        this.pendingBurnDeath.day <= this.day));
  }
  beginVote() {
    // 焚中狼 (Q2b): spoke today, dies before the vote, no vote.
    if (this.pendingBurnDeath &&
        this.pendingBurnDeath.day <= this.day) {
      const burnSeat = this.pendingBurnDeath.seat;
      this.pendingBurnDeath = null;
      const victim = this.bySeat(burnSeat);
      if (victim && victim.alive) {
        this.phase = "day";
        this.logEv(burnSeat + "號焚書坑儒延遲死亡");
        this.emit({ type: "burn_death", day: this.day, seat: burnSeat });
        this.startDeathChain([{ seat: burnSeat, cause: "burn" }], () => {
          this.badgeCheckThen(() => {
            if (!this.checkWin()) this.beginVote();
          });
        }, { deferShot: false });
        return;
      }
    }
    this.phase = "vote";
    this.votes = {};
    this.emit({ type: "vote_begin", day: this.day, seconds: 15,
      candidates: this.alive().map((p) => p.seat),
      sheriffSeat: this.sheriffSeat });
    this.armTimer(() => this.forceVote(), 15);
    for (const p of this.eligibleVoters()) {
      if (p.isBot || p.botTakeover) this.submitVote(p.seat, this.botVote(p), true);
    }
    this.maybeResolveVote();
  }
  botVote(p) {
    const others = this.alive().filter((q) => q.seat !== p.seat);
    const pool = this.isEffectiveWolf(p)
      ? others.filter((q) => !this.isEffectiveWolf(q)) : others;
    const list = pool.length ? pool : others;
    return list.length ? list[Math.floor(this.rnd() * list.length)].seat : 0;
  }
  submitVote(seat, target, isBot) {
    if (this.phase !== "vote") return { error: "not_vote" };
    const p = this.bySeat(seat);
    if (p && p.idiotFlipped) return { error: "idiot_no_vote" };
    if (!p || !p.alive) return { error: "not_alive" };
    if (this.votes[seat] !== undefined) return { error: "already_voted" };
    if (target !== 0 && (!Number.isInteger(target) || !this.bySeat(target) || !this.bySeat(target).alive)) {
      return { error: "bad_target" };
    }
    this.votes[seat] = target;
    this.emit({ type: "vote_cast", day: this.day, seat, votedCount: Object.keys(this.votes).length });
    if (!isBot) this.maybeResolveVote();
    return { ok: true };
  }
  maybeResolveVote() {
    if (this.phase !== "vote") return;
    if (!this.eligibleVoters().every((p) => this.votes[p.seat] !== undefined)) return;
    this.clearTimer();
    const tally = {};
    Object.entries(this.votes).forEach(([seat, t]) => {
      if (t) tally[t] = (tally[t] || 0) + (Number(seat) === this.sheriffSeat ? 1.5 : 1);
    });
    let crowBonus = null;
    if (this.crowTarget && this.bySeat(this.crowTarget) && this.bySeat(this.crowTarget).alive) {
      crowBonus = this.crowTarget;
      tally[crowBonus] = (tally[crowBonus] || 0) + 1;
    }
    let best = null, bestN = 0, tie = false;
    Object.keys(tally).map(Number).forEach((t) => {
      if (tally[t] > bestN) { bestN = tally[t]; best = t; tie = false; }
      else if (tally[t] === bestN) tie = true;
    });
    const exiled0 = tie ? null : best;
    /* 王子逆轉 (b1 exileResult + day-choice channel): first exile of
       a human prince pauses the tally — he chooses 發動 (revote +
       immune today) or 唔發動 (exile stands). 15s; timeout follows
       the Bot behaviour (auto-activate). Bot/takeover prince also
       auto-activates. Revote exile the same day is immune, no choice. */
    if (exiled0 && this.bySeat(exiled0).role === "王子" && !this.princeUsed) {
      const prince = this.bySeat(exiled0);
      if (!prince.isBot && !prince.botTakeover) {
        this.phase = "prince_choice";
        this.pendingPrinceChoice = { seat: exiled0, tally, crowBonus,
          tie, kind: "prince" };
        this.emit({ type: "prince_choice_pending", day: this.day,
          seat: exiled0, seconds: 15 });
        this.emit({ type: "day_choice_prompt", day: this.day,
          seat: exiled0, kind: "prince", role: "王子", seconds: 15,
          options: ["activate", "decline"],
          text: "你被放逐：發動逆轉時空重新投票（今日免疫放逐），" +
            "定唔發動照被放逐？逾時自動發動。" }, exiled0);
        this.armTimer(() => {
          if (this.pendingPrinceChoice &&
              this.pendingPrinceChoice.seat === exiled0) {
            this.submitPrinceChoice(exiled0, { activate: true }, true);
          }
        }, 15);
        return;
      }
    }
    // 禮物王子 (N6): same pause channel as the prince role.
    if (exiled0 && !this.giftPrinceUsed &&
        this.giftItemOf(exiled0, "王子")) {
      const holder = this.bySeat(exiled0);
      if (!holder.isBot && !holder.botTakeover) {
        this.phase = "prince_choice";
        this.pendingPrinceChoice = { seat: exiled0, tally, crowBonus,
          tie, kind: "gift_prince" };
        this.emit({ type: "prince_choice_pending", day: this.day,
          seat: exiled0, seconds: 15, kind: "gift_prince" });
        this.emit({ type: "day_choice_prompt", day: this.day,
          seat: exiled0, kind: "gift_prince", role: holder.role,
          seconds: 15, options: ["activate", "decline"],
          text: "你被放逐：發動王子禮物逆轉重新投票（今日免疫放逐），" +
            "定唔發動照被放逐？逾時自動發動。" }, exiled0);
        this.armTimer(() => {
          if (this.pendingPrinceChoice &&
              this.pendingPrinceChoice.seat === exiled0) {
            this.submitPrinceChoice(exiled0, { activate: true }, true);
          }
        }, 15);
        return;
      }
    }
    this.finishResolveVote({ exiled: exiled0, tally, crowBonus, tie,
      princeDecision: null });
  }
  submitPrinceChoice(seat, payload, isBot) {
    const pend = this.pendingPrinceChoice;
    if (!pend || pend.seat !== seat) return { error: "no_prince_choice" };
    this.pendingPrinceChoice = null;
    this.clearTimer();
    this.phase = "vote";
    this.finishResolveVote({ exiled: pend.seat, tally: pend.tally,
      crowBonus: pend.crowBonus, tie: pend.tie,
      princeKind: pend.kind || "prince",
      princeDecision: payload && payload.activate === false
        ? "decline" : "activate" });
    return { ok: true };
  }
  finishResolveVote(ctx) {
    const tally = ctx.tally, crowBonus = ctx.crowBonus, tie = ctx.tie;
    let exiled = ctx.exiled;
    let idiotFlipped = null;
    let giftSaved = null;
    let princeReversed = null;
    let princeImmune = null;
    let princeDeclined = null;
    let trickSwappedFrom = null;
    let linkedExile = null;
    let giftPrinceReversed = null;
    let giftPrinceImmune = null;
    let giftPrinceDeclined = null;
    let terracottaSaved = null;
    if (exiled && this.giftItemOf(exiled, "王子")) {
      if (!this.giftPrinceUsed && ctx.princeDecision !== "decline") {
        this.giftPrinceUsed = true;
        this.giftItemOf(exiled, "王子").used = true;
        this.giftPrinceImmuneDay = this.day;
        giftPrinceReversed = exiled;
        exiled = null;
      } else if (!this.giftPrinceUsed &&
          ctx.princeDecision === "decline") {
        giftPrinceDeclined = exiled;
      }
    } else if (exiled && this.giftPrinceImmuneDay === this.day &&
        this.giftPrinceUsed &&
        (this.giftHolders[exiled] || [])
          .some((it) => it.gift === "王子")) {
      giftPrinceImmune = exiled;
      exiled = null;
    }
    // 兵馬俑免放逐 (Q3)
    if (exiled && this.terracottaImmune &&
        this.terracottaImmune.seat === exiled &&
        this.terracottaImmune.day === this.day) {
      terracottaSaved = exiled;
      exiled = null;
    }
    if (exiled && this.bySeat(exiled).role === "王子") {
      if (!this.princeUsed && ctx.princeDecision !== "decline") {
        this.princeUsed = true;
        this.princeImmuneDay = this.day;
        princeReversed = exiled;
        exiled = null;
      } else if (!this.princeUsed && ctx.princeDecision === "decline") {
        princeDeclined = exiled; // exile stands, skill unspent
      } else if (this.princeImmuneDay === this.day) {
        princeImmune = exiled;
        exiled = null;
      }
    }
    /* 詭術師交換放逐死亡 (b4 exileResult): exiled pair member swaps
       the exile onto the other member. */
    if (exiled && this.trickSwap && this.trickSwapDay === this.day &&
        this.trickSwap.includes(exiled)) {
      const other = this.trickSwap[0] === exiled
        ? this.trickSwap[1] : this.trickSwap[0];
      this.trickSwap = null;
      if (other && this.bySeat(other) && this.bySeat(other).alive) {
        trickSwappedFrom = exiled;
        exiled = other;
      }
    }
    /* 狼父/狼女凝視連帶放逐 (b4 exileResult/afterDeath): exiling one
       gaze member also exiles the other (if still alive). */
    if (exiled && this.gaze.length === 2 && this.gaze.includes(exiled)) {
      const other = this.gaze[0] === exiled ? this.gaze[1] : this.gaze[0];
      if (other && this.bySeat(other) && this.bySeat(other).alive)
        linkedExile = other;
    }
    /* 聖僧聖裁 (b4 exileResult): sanctioned seat exiled today ->
       everyone who voted him is knife-immune tomorrow night. */
    if (exiled && this.sanctionTarget && exiled === this.sanctionTarget &&
        this.sanctionDay === this.day) {
      this.sanctionImmune = Object.entries(this.votes)
        .filter(([, t]) => t === exiled).map(([s]) => Number(s));
      this.sanctionImmuneNight = this.day + 1;
    }
    if (exiled) {
      const ex = this.bySeat(exiled);
      const gift = this.blackMarketGift;
      if (ex.role === "白癡" && !ex.idiotFlipped &&
          !(this.isWolfSpirit() &&
            this.wolfSpiritPossessedSeat() === exiled)) { // ninefix63 附身白癡唔翻牌
        // Bot exileTally: idiot flip first, 免放逐 gift is NOT spent.
        idiotFlipped = exiled;
      } else if (gift && !gift.used && gift.item === "免放逐" &&
          gift.seat === exiled) {
        gift.used = true;
        giftSaved = exiled;
        exiled = null;
      }
      if (exiled) {
        Object.entries(this.votes).forEach(([seat, t]) => {
          if (t === exiled) {
            this.addScore(Number(seat),
              this.effectiveFaction(ex) === "wolf" ? 2 : -1);
          }
        });
        if (ex.role === "白牌" && this.day === 1) {
          this.whiteExiledDay1 = true;
        }
        if (this.players.some((q) => q.role === "守墓人")) {
          this.pendingGraveInfo = { day: this.day, target: exiled,
            faction: isWolf(ex.role) ? "wolf" : "good" };
        }
        this.logEv("第" + this.day + "日投票：" + exiled +
          (idiotFlipped ? "號白癡翻牌出局（無票，仍可發言）" : "號被放逐"));
      } else {
        this.logEv("第" + this.day + "日投票：" + giftSaved +
          "號用免放逐道具，無人被放逐");
      }
    } else if (princeReversed) {
      this.logEv("第" + this.day + "日投票：" + princeReversed +
        "號王子逆轉時空，重新投票");
    } else if (princeImmune) {
      this.logEv("第" + this.day + "日投票：" + princeImmune +
        "號王子今日免疫放逐，無人被放逐");
    } else this.logEv("第" + this.day + "日投票：無人被放逐");
    if (linkedExile) {
      this.logEv("凝視連帶：" + linkedExile + "號一齊被放逐");
    }
    if (princeDeclined) {
      this.logEv("第" + this.day + "日投票：" + princeDeclined +
        "號王子唔發動逆轉，照被放逐");
    }
    this.crowTarget = null;
    /* Assassin gift / alien vote marks: holder's target received
       only his vote -> target dies tomorrow night. A prince
       reversal this vote cancels the assassin mark (N5): the mark
       is simply never created and the item stays unused. */
    const voterCounts = {};
    Object.values(this.votes).forEach((t) => {
      if (t) voterCounts[t] = (voterCounts[t] || 0) + 1;
    });
    if (!princeReversed && !giftPrinceReversed) {
      for (const holder of this.alive()) {
        const item = this.giftItemOf(holder.seat, "刺客");
        const t = this.votes[holder.seat];
        if (item && t && voterCounts[t] === 1 &&
            this.bySeat(t) && this.bySeat(t).alive) {
          item.used = true;
          this.assassinMarks.push({ holder: holder.seat, target: t,
            day: this.day, dueNight: this.day + 1, source: "刺客" });
          if (!holder.isBot) {
            this.emit({ type: "assassin_mark", day: this.day,
              target: t, dueNight: this.day + 1 }, holder.seat);
          }
        }
      }
    }
    if (this.traderGifts && this.traderGifts.gun) {
      const wk = this.bySeat(this.traderGifts.gun);
      const t = wk ? this.votes[wk.seat] : null;
      if (wk && wk.role === "狼王" && wk.alive && t &&
          voterCounts[t] === 1 && this.bySeat(t) &&
          this.bySeat(t).alive &&
          !this.assassinMarks.some((m) => m.holder === wk.seat &&
            m.day === this.day)) {
        this.assassinMarks.push({ holder: wk.seat, target: t,
          day: this.day, dueNight: this.day + 1, source: "異形票" });
        if (!wk.isBot) {
          this.emit({ type: "alien_mark", day: this.day, target: t,
            dueNight: this.day + 1 }, wk.seat);
        }
      }
    }
    const voteCtx = { tally, exiled, tie, idiotFlipped, crowBonus,
      giftSaved, princeReversed, princeImmune, princeDeclined,
      giftPrinceReversed, giftPrinceImmune, giftPrinceDeclined,
      terracottaSaved, trickSwappedFrom, linkedExile };
    if (princeReversed || giftPrinceReversed) {
      this.emitVoteResult(voteCtx, null);
      this.beginVote();
      return;
    }
    // 機械人引爆 choice (O6C):异阵营 voters exist -> holder chooses.
    const robot = this.players.find((q) => q.role === "白牌" &&
      this.whiteCards[q.seat] &&
      this.whiteCards[q.seat].form === "機械人" && q.alive);
    if (robot && !this.robotUsed) {
      const voters = Object.entries(this.votes)
        .filter(([, t]) => t === robot.seat)
        .map(([seat]) => Number(seat))
        .filter((seat) => {
          const q = this.bySeat(seat);
          return q && q.alive &&
            this.effectiveFaction(q) !== this.effectiveFaction(robot);
        });
      if (voters.length) {
        voteCtx.robotSeat = robot.seat;
        voteCtx.robotVoters = voters;
        const botActivate = exiled === robot.seat || voters.length >= 2;
        if (robot.isBot || robot.botTakeover) {
          this.finishVoteWithRobot(voteCtx, botActivate);
          return;
        }
        this.phase = "robot_choice";
        this.pendingDayChoice = { kind: "robot", seat: robot.seat,
          role: robot.role, voters, ctx: voteCtx };
        this.emit({ type: "day_choice_pending", day: this.day,
          seat: robot.seat, kind: "robot", seconds: 15 });
        this.emit(this.dayChoicePromptFor(robot), robot.seat);
        this.armTimer(() => {
          if (this.pendingDayChoice &&
              this.pendingDayChoice.seat === robot.seat) {
            this.submitDayChoice(robot.seat,
              { kind: "robot", activate: botActivate }, true);
          }
        }, 15);
        return;
      }
    }
    this.finishVoteWithRobot(voteCtx, false);
  }
  emitVoteResult(voteCtx, robotInfo) {
    this.emit({ type: "vote_result", day: this.day, votes: this.votes,
      tally: voteCtx.tally, exiled: voteCtx.exiled, tie: voteCtx.tie,
      idiotFlipped: voteCtx.idiotFlipped,
      crowBonus: voteCtx.crowBonus, giftSaved: voteCtx.giftSaved,
      princeReversed: voteCtx.princeReversed,
      princeImmune: voteCtx.princeImmune,
      princeDeclined: voteCtx.princeDeclined,
      giftPrinceReversed: voteCtx.giftPrinceReversed,
      giftPrinceImmune: voteCtx.giftPrinceImmune,
      giftPrinceDeclined: voteCtx.giftPrinceDeclined,
      terracottaSaved: voteCtx.terracottaSaved,
      trickSwappedFrom: voteCtx.trickSwappedFrom,
      linkedExile: voteCtx.linkedExile,
      robotActivated: robotInfo ? robotInfo.activated : null,
      robotVoters: robotInfo ? robotInfo.voters : null,
      sheriffSeat: this.sheriffSeat });
  }
  /* 白貓 delayed deaths expire after an exile vote (N4). */
  processWhiteCatExpiry(next) {
    const due = this.whiteCatPending.filter((e) =>
      e.fromExile ? this.day > e.sinceDay : this.day >= e.sinceDay);
    this.whiteCatPending = this.whiteCatPending
      .filter((e) => !due.includes(e));
    const seats = due.map((e) => e.seat)
      .filter((seat) => this.bySeat(seat) && this.bySeat(seat).alive);
    if (!seats.length) { next(); return; }
    this.startDeathChain(
      seats.map((seat) => ({ seat, cause: "white_cat" })),
      () => next(), { deferShot: false });
  }
  finishVoteWithRobot(voteCtx, robotActivate) {
    const exiled = voteCtx.exiled;
    const idiotFlipped = voteCtx.idiotFlipped;
    const linkedExile = voteCtx.linkedExile;
    let robotInfo = null;
    const robotQueue = [];
    if (voteCtx.robotSeat && robotActivate) {
      this.robotUsed = true;
      robotInfo = { activated: true, voters: voteCtx.robotVoters };
      this.logEv(voteCtx.robotSeat + "號機械人引爆");
      this.emit({ type: "robot_detonate", day: this.day,
        seat: voteCtx.robotSeat, voters: voteCtx.robotVoters });
      if (exiled !== voteCtx.robotSeat) {
        robotQueue.push({ seat: voteCtx.robotSeat, cause: "robot" });
      }
      for (const v of voteCtx.robotVoters) {
        robotQueue.push({ seat: v, cause: "robot" });
      }
    } else if (voteCtx.robotSeat) {
      robotInfo = { activated: false, voters: voteCtx.robotVoters };
    }
    this.emitVoteResult(voteCtx, robotInfo);
    /* ninefix63 冰/火狼王被投出局觸發（只限放逐；自爆/決鬥/夜死唔觸發，
       文件只寫「日間被投出局」，其他死法列未確認）。最後一狼唔觸發。
       冰：即退出，下一晚封預+毒。火：翻牌留多一晚，下一晚兩刀，
       點完刀先退出（resolveNight 排退出死亡）。效果夜之後嗰日禁自爆。 */
    let wolfSpiritFireStay = false;
    if (this.isWolfSpirit() && exiled && this.wolfSpirit) {
      const exP = this.bySeat(exiled);
      if (exP && (exP.role === "冰狼王" || exP.role === "火狼王")) {
        const otherWolves = this.aliveWolves()
          .filter((q) => q.seat !== exiled).length;
        const effect = otherWolves > 0
          ? (exP.role === "冰狼王" ? "ice_seal" : "fire_extra_knife")
          : null;
        if (effect === "ice_seal") {
          this.wolfSpirit.iceSealNight = this.day + 1;
          this.wolfSpirit.boomBanDay = this.day + 1;
        } else if (effect === "fire_extra_knife") {
          this.wolfSpirit.fireExtraNight = this.day + 1;
          this.wolfSpirit.boomBanDay = this.day + 1;
          this.wolfSpirit.firePendingSeat = exiled;
          wolfSpiritFireStay = true;
        }
        this.logEv(exiled + "號翻牌為" + exP.role + (effect
          ? (effect === "ice_seal"
              ? "，下一晚預言家同毒師被封印，狼隊唔可以自爆"
              : "，留多一晚，下一晚狼隊有兩刀，狼隊唔可以自爆")
          : "，最後一狼，冇死後效果"));
        this.emit({ type: "wolf_spirit_flip", day: this.day,
          seat: exiled, role: exP.role, effect,
          effectNight: effect ? this.day + 1 : null,
          boomBanDay: effect ? this.day + 1 : null });
      }
    }
    if (!exiled && !robotQueue.length) {
      this.processWhiteCatExpiry(() => {
        if (this.checkWin()) return;
        this.badgeCheckThen(() => {
          if (!this.checkWin()) this.beginNight();
        });
      });
      return;
    }
    if (idiotFlipped) {
      // Leung 2026-12-17: flipped idiot is OUT (dead for 屠邊, no vote,
      // not a target) but speaks in later speech rounds.
      const ex = this.bySeat(exiled);
      ex.idiotFlipped = true;
      ex.alive = false;
      this.phase = "day";
      if (this.checkWin()) return;
      this.badgeCheckThen(() => {
        if (!this.checkWin()) this.beginNight();
      }, "idiot_flip");
      return;
    }
    this.phase = "day";
    const exileQueue = exiled && !wolfSpiritFireStay
      ? [{ seat: exiled, cause: "exile" }] : []; // ninefix63 火狼王留多一晚
    if (linkedExile) exileQueue.push({ seat: linkedExile, cause: "exile" });
    for (const q of robotQueue) exileQueue.push(q);
    this.startDeathChain(exileQueue, () => {
      this.processWhiteCatExpiry(() => {
      // 血月最後一狼被放逐： game does not end, return-knife night
      // follows (b1 afterDeath).
      if (exiled && this.bySeat(exiled).role === "血月使徒" && !this.returnDone &&
          this.aliveWolves().length === 0) {
        this.returnPending = true;
        this.logEv("血月使徒最後一狼被放逐，進入血月迴刀夜");
        this.emit({ type: "bloodmoon_return_pending", day: this.day,
          seat: exiled });
      }
      // Exile last words before badge transfer / night (mirrors the
      // first-night order); a decided game ends without them. A
      // vampire who lost only his first life survives: no last words.
      if (this.checkWin()) return;
      const lastWordsSeats = [exiled, linkedExile]
        .filter((s) => s && this.bySeat(s) &&
          (!this.bySeat(s).alive ||
            (wolfSpiritFireStay && s === exiled))); // ninefix63 火狼王放逐遺言
      const afterWords = () => this.badgeCheckThen(() => {
        if (!this.checkWin()) this.beginNight();
      });
      if (!lastWordsSeats.length) { afterWords(); return; }
      this._lastWordsKind = "exile";
      this.beginTurnPhase("last_words", lastWordsSeats,
        this.lastWordsSeconds(), afterWords,
        (s) => this.emit({ type: "last_words_begin", day: this.day,
          seat: s, seconds: this.lastWordsSeconds(), kind: "exile" }));
      });
    }, { deferShot: false });
  }
  forceVote() {
    if (this.phase !== "vote") return;
    for (const p of this.eligibleVoters()) {
      if (this.votes[p.seat] === undefined) this.submitVote(p.seat, this.botVote(p), true);
    }
    this.maybeResolveVote();
  }
  /* Action flags for personalized state (button enablement, no secrets
     beyond the player's own role abilities). */
  actionFlagsFor(seat) {
    const p = this.bySeat(seat);
    if (!p) return {};
    return {
      isSheriff: this.sheriffSeat === seat,
      idiotFlipped: !!p.idiotFlipped,
      canSheriffSignup: this.phase === "sheriff_signup" &&
        this._electionEligible.includes(seat) && this.sheriffSignup[seat] === undefined,
      canSheriffWithdraw: this.phase === "sheriff_speech" &&
        this.sheriffCandidates.includes(seat),
      canSheriffVote: (this.phase === "sheriff_vote" || this.phase === "sheriff_pk_vote") &&
        this.sheriffVoters(this.phase === "sheriff_pk_vote").includes(seat) &&
        this.sheriffVotes[seat] === undefined,
      canBadgeTransfer: !!(this.pendingBadgeTransfer &&
        this.pendingBadgeTransfer.fromSeat === seat),
      canWolfBoom: this.boomEligible(p),
      canKnightDuel: this.knightDuelEligible(p),
      canChooseSpeechDirection: this.phase === "speech_direction" &&
        this.sheriffSeat === seat,
      knightUsed: this.knightUsed,
      // ninefix63 狼靈公開狀態（翻牌後先有值）+ 毒師自己毒藥數；
      // 附身座位永遠唔入呢度。
      wolfSpirit: this.isWolfSpirit() && this.wolfSpirit
        ? Object.assign(this.wolfSpiritPublicState(), {
            poisonLeft: p.role === "毒師" ? this.poisonerPoisonLeft : undefined,
          }) : undefined,
      /* ninefix64 預言家自己最近查驗（重連/跳頁唔使靠 event；只俾本人） */
      seerResult: p.role === "預言家"
        ? (this.lastSeerResult || undefined) : undefined,
      whiteWolfUsed: this.whiteWolfUsed,
      princeUsed: this.princeUsed,
      bloodmoonReturnPending: this.returnPending,
      sealedTonight: this.sealedNight === this.day,
      canDayChoice: !!(this.pendingDayChoice &&
        this.pendingDayChoice.seat === seat),
      canPrinceChoice: !!(this.pendingPrinceChoice &&
        this.pendingPrinceChoice.seat === seat),
      // Own learned role only — never another seat's secret.
      mechLearnedRole: p.role === "機械狼" ? this.mechLearnedRole : undefined,
      mech2: MECH2_ROLES.includes(p.role) ? this.mech2PromptInfo(p) : undefined,
      phantomHuntUsed: p.role === "幻影侍衞" && this.phantom
        ? this.phantom.huntUsed : undefined,
      vampireLives: p.role === "吸血鬼" ? this.vampireLives : undefined,
      priestLost: p.role === "神父" ? this.priestLost : undefined,
      familyMate: this.familyMateFor(p) || undefined,
      wolfTeammates: this.wolfTeammates(seat) || undefined,
      // batch 8 own private state (reconnect resync; B路 frontend)
      knownWolves: p.role === "白女巫" ? this.players
        .filter((q) => q.role === "狼人").map((q) => q.seat) : undefined,
      giftStock: p.role === "獅子" ? this.giftStock.lion.slice()
        : p.role === "白女巫" ? this.giftStock.whiteWitch.slice()
        : undefined,
      giftGivenSeats: p.role === "獅子"
        ? Object.keys(this.giftGiven.lion).map(Number)
        : p.role === "白女巫"
          ? Object.keys(this.giftGiven.whiteWitch).map(Number)
          : undefined,
      giftItems: (this.giftHolders[seat] || [])
        .filter((it) => !it.used).map((it) => it.gift),
      bombStage: this.bomb && this.bomb.holder === seat
        ? this.bomb.stage : undefined,
      lovers: p.role === "丘比特" ? this.lovers.slice()
        : this.lovers.includes(seat)
          ? [this.lovers[0] === seat ? this.lovers[1] : this.lovers[0]]
          : undefined,
      brideTrio: this.brideTrio &&
          this.brideTrioSeats().includes(seat)
        ? Object.assign({}, this.brideTrio) : undefined,
      traderGifts: p.role === "超級黑商" && this.traderGifts
        ? Object.assign({}, this.traderGifts) : undefined,
      traderFaction: p.role === "超級黑商"
        ? this.traderFaction : undefined,
      traderItem: this.traderGifts
        ? (this.traderGifts.check === seat && !this.traderUsed.check
            ? "check"
            : this.traderGifts.poison === seat && !this.traderUsed.poison
              ? "poison"
              : this.traderGifts.gun === seat && !this.traderUsed.gun
                ? "gun" : undefined)
        : undefined,
      whiteCard: p.role === "白牌" && this.whiteCards[seat]
        ? Object.assign({}, this.whiteCards[seat]) : undefined,
      ozUsed: (p.role === "桃樂斯" || p.role === "壞女巫")
        ? this.ozUsed[p.role === "桃樂斯" ? "dorothy" : "badWitch"]
        : undefined,
      ozChecks: p.role === "桃樂斯" ? this.ozChecks.dorothy
        : p.role === "壞女巫" ? this.ozChecks.badWitch : undefined,
      qinUsed: p.role === "秦始皇"
        ? Object.assign({}, this.qinUsed) : undefined,
      xiangUsed: p.role === "項少龍"
        ? Object.assign({}, this.xiangUsed) : undefined,
      skillLost: !!this.skillLost[seat] || undefined,
      burnDoomed: !!(this.pendingBurnDeath &&
        this.pendingBurnDeath.seat === seat) || undefined,
      shadowMaster: p.role === "影子" ? this.shadowMaster : undefined,
      shadowMasterRole: p.role === "影子" && this.shadowInherited
        ? this.shadowMasterRole : undefined,
      shadowInherited: p.role === "影子"
        ? this.shadowInherited : undefined,
      revengeFaction: p.role === "復仇者"
        ? this.revengeFaction : undefined,
      infectedSeats: p.role === "殭屍"
        ? Object.keys(this.infected).map(Number) : undefined,
      alienMark: this.assassinMarks.find((m) =>
          m.source === "異形票" && m.holder === seat)
        ? this.assassinMarks.find((m) =>
            m.source === "異形票" && m.holder === seat).target
        : undefined,
      assassinMark: this.assassinMarks.find((m) =>
          m.source === "刺客" && m.holder === seat)
        ? this.assassinMarks.find((m) =>
            m.source === "刺客" && m.holder === seat).target
        : undefined,
    };
  }

  /* Disconnect mid-game: bot takes over pending obligations immediately. */
  onDisconnect(seat) {
    const p = this.bySeat(seat);
    if (!p) return;
    p.botTakeover = true;
    if (this.pendingPrinceChoice && this.pendingPrinceChoice.seat === seat) {
      // Disconnect: Bot auto-activates the prince reversal.
      this.submitPrinceChoice(seat, { activate: true }, true);
    } else if (this.pendingDayChoice && this.pendingDayChoice.seat === seat) {
      const pend = this.pendingDayChoice;
      if (pend.kind === "robot") {
        this.submitDayChoice(seat, { kind: "robot",
          activate: pend.ctx.exiled === seat ||
            pend.voters.length >= 2 }, true);
      } else if (pend.kind === "revenge") {
        this.submitDayChoice(seat, { kind: "revenge",
          target: this.botRevengeTarget(p) }, true);
      } else {
        this.submitDayChoice(seat, { kind: "direction",
          direction: this.botDirection(p, pend.directionKind) }, true);
      }
    } else if (this.pendingShot && this.pendingShot.seat === seat) {
      this.submitShot(seat, this.botShotTarget(p), true);
    } else if (this.pendingBadgeTransfer && this.pendingBadgeTransfer.fromSeat === seat) {
      this.submitBadgeTransfer(seat, this.botBadgeTarget(p), true);
    } else if (this.phase === "night" && this.nightStep &&
        this.actorsFor(this.nightStep).some((q) => q.seat === seat) && !this.pending[seat]) {
      this.submitNightAction(seat, this.botNightAction(p), true);
      this.maybeAdvanceStep();
    } else if (this.phase === "sheriff_signup" &&
        this._electionEligible.includes(seat) && this.sheriffSignup[seat] === undefined) {
      this.submitSheriffSignup(seat, this.botRaise(p), true);
      this.maybeFinishSignup();
    } else if ((this.phase === "sheriff_vote" || this.phase === "sheriff_pk_vote") &&
        this.sheriffVoters(this.phase === "sheriff_pk_vote").includes(seat) &&
        this.sheriffVotes[seat] === undefined) {
      const pk = this.phase === "sheriff_pk_vote";
      this.submitSheriffVote(seat,
        this.botSheriffVote(p, pk ? this.sheriffPkCandidates : this.sheriffCandidates), true);
      this.maybeResolveSheriffVote();
    } else if (this.phase === "speech_direction" && this.sheriffSeat === seat) {
      this.submitSpeechDirection(seat, this.rnd() < 0.5 ? "forward" : "reverse", true);
    } else if (TURN_PHASES.includes(this.phase) && this.currentSpeaker() === seat) {
      this.speechDone(seat, true);
    } else if (this.phase === "vote" && p.alive && !p.idiotFlipped && this.votes[seat] === undefined) {
      this.submitVote(seat, this.botVote(p), true);
      this.maybeResolveVote();
    }
  }
  /* Reconnect resync: current private prompt / public turn for one seat. */
  promptFor(seat) {
    const p = this.bySeat(seat);
    if (!p) return null;
    if (this.pendingPrinceChoice && this.pendingPrinceChoice.seat === seat) {
      const kind = this.pendingPrinceChoice.kind || "prince";
      return { type: "day_choice_prompt", day: this.day, seat,
        kind, role: p.role, seconds: 15,
        options: ["activate", "decline"],
        text: "你被放逐：發動逆轉重新投票（今日免疫放逐），" +
          "定唔發動照被放逐？逾時自動發動。" };
    }
    if (this.pendingDayChoice && this.pendingDayChoice.seat === seat)
      return this.dayChoicePromptFor(p);
    if (this.pendingShot && this.pendingShot.seat === seat) return this.shotPromptFor(p);
    if (this.pendingBadgeTransfer && this.pendingBadgeTransfer.fromSeat === seat) {
      return { type: "badge_transfer_begin", day: this.day, fromSeat: seat, seconds: 15 };
    }
    if (this.phase === "sheriff_signup") {
      return { type: "sheriff_signup_begin", day: this.day, seconds: 15 };
    }
    if (this.phase === "sheriff_vote" || this.phase === "sheriff_pk_vote") {
      const pk = this.phase === "sheriff_pk_vote";
      return { type: "sheriff_vote_begin", day: this.day, seconds: 15, pk,
        candidates: (pk ? this.sheriffPkCandidates : this.sheriffCandidates).slice() };
    }
    if (this.phase === "speech_direction") {
      return { type: "speech_direction_begin", day: this.day,
        sheriffSeat: this.sheriffSeat, seconds: 15 };
    }
    if (TURN_PHASES.includes(this.phase)) {
      const cur = this.currentSpeaker();
      if (this.phase === "sheriff_speech" || this.phase === "sheriff_pk_speech") {
        return { type: "sheriff_speech_begin", day: this.day, seat: cur,
          seconds: this._turnSeconds, pk: this.phase === "sheriff_pk_speech" };
      }
      if (this.phase === "last_words" || this.phase === "boom_last_words") {
        if (cur !== seat) return null;
        return { type: "last_words_begin", day: this.day, seat: cur,
          seconds: this._turnSeconds,
          kind: this.phase === "boom_last_words" ? "boom"
            : (this._lastWordsKind || "first_night") };
      }
      return { type: "speech_turn", day: this.day, seat: cur, seconds: this._turnSeconds };
    }
    if (this.phase === "night" && this.nightStep && !this.pending[seat] &&
        this.actorsFor(this.nightStep).some((q) => q.seat === seat)) {
      return this.nightPromptFor(p); // incl. dead 血月迴刀 actor
    }
    if (!p.alive) return null;
    if (this.phase === "vote" && !p.idiotFlipped && this.votes[seat] === undefined)
      return { type: "vote_begin", day: this.day, seconds: 15,
        candidates: this.alive().map((q) => q.seat), sheriffSeat: this.sheriffSeat };
    return null;
  }
  onReconnect(seat) {
    const p = this.bySeat(seat);
    if (p) p.botTakeover = false;
  }

  winnerNow() {
    if (this.lockedWinner) return this.lockedWinner;
    return this.winnerNowRaw();
  }
  winnerNowRaw() {
    const wolves = this.aliveWolves().length;
    const gods = this.alive().filter((p) => this.pitOf(p) === "god").length;
    const villagers = this.alive()
      .filter((p) => this.pitOf(p) === "villager").length;
    // 血月迴刀 pending: no good win yet; after the return knife the
    // game is forced — wolf iff a god/villager side is wiped (b1 win).
    if (this.returnPending) return null;
    if (this.returnDone)
      return (gods === 0 || villagers === 0) ? "wolf" : "good";
    // Wolf 屠邊 ignores third parties (B2) and is checked before
    // third/zombie wins in a snapshot: knife deaths settle before
    // infection in the same night (G1C order).
    if (wolves > 0 && (gods === 0 || villagers === 0)) return "wolf";
    // Zombie: all other living players infected (Z3).
    const zombie = this.players.find((q) => q.role === "殭屍");
    if (zombie && zombie.alive) {
      const others = this.alive().filter((q) => q.seat !== zombie.seat);
      if (others.every((q) => this.infected[q.seat] != null)) return "zombie";
    }
    // Third 屠城： only third-group members remain alive.
    if (this.thirdBlockersAlive()) {
      const group = new Set(this.winnerSeats("third"));
      if (group.size && this.alive().every((q) => group.has(q.seat))) {
        return "third";
      }
      if (wolves === 0) return null; // good must eliminate third first
    }
    if (wolves === 0) return "good";
    return null;
  }
  checkWin() {
    /* ninefix68-C: idempotent — a second call after game_over
       re-added alive/win scores and re-emitted game_over (rooms
       deduped the DB record, clients/MVP did not). */
    if (this.phase === "ended") return true;
    const winner = this.winnerNow();
    if (!winner) return false;
    this.phase = "ended";
    this.winner = winner;
    this.clearTimer();
    const winSeats = new Set(this.winnerSeats(winner));
    this.players.forEach((p) => {
      if (p.alive) this.addScore(p.seat, 1);
      if (winSeats.has(p.seat)) this.addScore(p.seat, 2); // G2
    });
    const ranked = this.players.map((p) => ({ seat: p.seat, name: p.name,
      role: p.role, score: this.stats[p.seat] || 0 }))
      .sort((a, b) => b.score - a.score || a.seat - b.seat);
    this.mvp = ranked[0] || null;
    const winnerLabel = { wolf: "狼人勝", good: "好人勝",
      third: "第三方勝", zombie: "殭屍勝", qin: "秦始皇獨立勝",
      xiang: "項少龍獨立勝", revenge: "復仇者單獨勝" }[winner] || winner;
    this.logEv("遊戲結束：" + winnerLabel +
      (this.mvp ? " · MVP " + this.mvp.seat + "號 " + this.mvp.name : ""));
    this.emit({ type: "game_over", winner,
      // ninefix63 附身揭曉只喺完局（之前任何 event/state 都冇）
      wolfSpiritPossessedSeat: this.isWolfSpirit()
        ? this.wolfSpiritPossessedSeat() : undefined,
      wolfSpiritPossessedRole: this.isWolfSpirit() &&
          this.wolfSpiritPossessedSeat()
        ? this.bySeat(this.wolfSpiritPossessedSeat()).role : undefined,
      winnerSeats: [...winSeats], day: this.day, mvp: this.mvp,
      scores: ranked, log: this.log,
      roles: this.players.map((p) => ({ seat: p.seat, name: p.name, role: p.role, alive: p.alive })) });
    return true;
  }

  armTimer(fn, standardSecs) {
    this.clearTimer();
    /* phaseTimeoutMs: undefined=網殺標準秒數；0=停用；>0=統一覆寫（ms） */
    const ms = this.phaseTimeoutMs === undefined ? standardSecs * 1000 : this.phaseTimeoutMs;
    if (ms > 0) {
      this.timer = setTimeout(fn, ms);
      if (this.timer.unref) this.timer.unref();
    }
  }
  clearTimer() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } }
  dispose() { this.clearTimer(); }
}

module.exports = { DECKS, WOLF_SPIRIT_BOARD, /* ninefix62-D */ WOLF_ROLES, GOD_ROLES, BOT_NAMES, NO_BOOM_ROLES,
  HIDDEN_WOLF_ROLES, MECH2_ROLES, NARNIA_GIFTS, WHITE_FORMS,
  GIFT_ITEMS, TURN_PHASES, BOOM_PHASES, sheriffEnabledFor, isWolf, isGod,
  isVillager, isKnifeWolfRole, wolfTeammatesFor, Game };
