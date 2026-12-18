/* Node test: batch 3 skills (assets/skills33-b3.js)
   Run: node test-skills33-b3.js   (from homepage-hotspots/)
   Stubs HK33 core: register capture + H helpers; H.die emulates core
   death pipeline (handler.kill block -> resolveDeath -> afterDeath queue). */
"use strict";
const assert = require("assert");
const HKGame = require("./assets/game.js");
global.HKGame = HKGame;

let handler = null;
global.HK33 = {
  register(name, h) { assert.strictEqual(name, "b3"); handler = h; },
  H: {
    alive: g => g.players.filter(p => p.alive),
    aliveSeats: g => g.players.filter(p => p.alive).map(p => p.seat),
    player: (g, seat) => g.players[seat - 1] || null,
    byRole: (g, role) => g.players.find(p => p.alive && p.role === role) || null,
    anyByRole: (g, role) => g.players.find(p => p.role === role) || null,
    eff: (g, p) => (handler && handler.faction(g, p)) || p.faction,
    isWolfRole: r => HKGame.isWolf(r),
    pick: (arr, rnd) => arr[Math.floor(rnd() * arr.length)],
    shuffle: (arr, rnd) => HKGame.shuffle(arr, rnd),
    randSeat: (g, rnd, fn) => {
      const pool = g.players.filter(p => p.alive).map(p => p.seat)
        .filter(fn || (() => true));
      return pool.length ? pool[Math.floor(rnd() * pool.length)] : 0;
    },
    note: (g, text) => { g.log.push(text); },
    die: (g, seat, reason, rnd) => die(g, seat, reason, rnd || Math.random),
  },
};
function die(g, seat, reason, rnd) {
  const p = g.players[seat - 1];
  if (!p || !p.alive) return [];
  if (handler.kill(g, seat, reason, {}) === false) return [];
  const deaths = HKGame.resolveDeath(g, seat, reason, rnd, {});
  const queue = [];
  deaths.forEach(s => handler.afterDeath(g, s, reason, queue, rnd, {}));
  queue.forEach(q => {
    die(g, q.seat, q.reason, rnd).forEach(s => {
      if (!deaths.includes(s)) deaths.push(s);
    });
  });
  return deaths;
}
require("./assets/skills33-b3.js");
assert(handler, "handler registered");
assert(global.HK33.b3Day && global.HK33.b3Day.shoot, "b3Day exposed");

function makeGame(roles, mySeat) {
  const g = {
    day: 1, phase: "night", board: "test", room: "t",
    mySeat: mySeat || roles.length, sheriffSeat: 0,
    players: roles.map((role, i) => ({
      seat: i + 1, name: "P" + (i + 1), role,
      faction: HKGame.factionOf(role), alive: true,
      isMe: (i + 1) === (mySeat || roles.length),
      deathReason: "", idiotFlipped: false, likes: 0, score: 0,
    })),
    log: [], timeline: [], events: [], claims: [], lovers: [],
    seerChecks: [], seerKnown: {}, psychicChecks: [], psychicKnown: {},
    gargoyleChecks: [], mechChecks: [], gravekeeperInfo: [], godClaims: {},
    reportedChecks: {}, magicianSwapped: [], wolfKnownGods: {},
    suspicionScore: {}, trustScore: {},
  };
  g.myRole = roles[g.mySeat - 1];
  HKGame.ensureState(g, HKGame.mulberry32(7));
  return g;
}
function ctx() { return { protect: [], poisonImmune: [], extraKills: [], notes: [] }; }
function night(g, ch, rnd) {
  const c = ctx();
  handler.pre(g, ch, rnd, c);
  const deaths = handler.post(g, ch, {}, rnd, c);
  return { ctx: c, deaths };
}
const seatOf = (g, role) => g.players.find(p => p.role === role).seat;
let passed = 0;
function ok(name, fn) { fn(); passed++; console.log("ok -", name); }

/* ---------- 1. 禮物分配 3/3/1 ---------- */
ok("gifts distribution 3 lion / 3 white witch / 1 panda", () => {
  const roles = ["狼人", "狼人", "狼人", "白女巫", "預言家", "女巫",
                 "獅子", "熊貓", "平民", "平民", "平民", "平民"];
  const g = makeGame(roles, 12);
  const rnd = HKGame.mulberry32(42);
  handler.init(g, rnd);
  const b = g.s33.b3;
  assert.strictEqual(b.gifts.lion.length, 3);
  assert.strictEqual(b.gifts.whiteWitch.length, 3);
  assert(b.gifts.panda);
  const all = [...b.gifts.lion, ...b.gifts.whiteWitch, b.gifts.panda];
  assert.strictEqual(new Set(all).size, 7, "7 unique gifts");
  const panda = seatOf(g, "熊貓");
  assert.strictEqual(b.gifts.holders[panda][0].gift, b.gifts.panda);
  assert.deepStrictEqual(b.whiteWitchKnownWolves, [1, 2, 3]);
  assert.strictEqual(g.s33.knifeUnlocked[seatOf(g, "白女巫")], false);
  assert.strictEqual(handler.faction(g, g.players[3]), "wolf");
  assert.strictEqual(handler.faction(g, g.players[6]), "good");
  const steps = handler.mySteps(g, g.players[6]);
  assert(steps.some(s => s.key === "gift" && s.options.length === 3));
});

/* ---------- 2. 派錯陣營禮物消耗、收唔到 ---------- */
ok("opposing-faction gift consumed, recipient gets nothing", () => {
  const roles = ["狼人", "狼人", "狼人", "白女巫", "預言家", "女巫",
                 "獅子", "熊貓", "平民", "平民", "平民", "平民"];
  const g = makeGame(roles, 12);
  const rnd = HKGame.mulberry32(42);
  handler.init(g, rnd);
  const b = g.s33.b3;
  const lionGift = b.gifts.lion[0], wwGift = b.gifts.whiteWitch[0];
  const ch = { s33: {
    "獅子": { gift: lionGift, target: 1 },        // 獅子派狼 -> 消失
    "白女巫": { gift: wwGift, target: 9 },        // 白女巫派好人 -> 消失
  } };
  night(g, ch, rnd);
  assert.strictEqual(b.gifts.lion.length, 2);
  assert.strictEqual(b.gifts.whiteWitch.length, 2);
  assert(!b.gifts.holders[1], "wolf did not receive lion gift");
  assert(!b.gifts.holders[9], "good did not receive white-witch gift");
  // 正確陣營收到
  const ch2 = { s33: {
    "獅子": { gift: b.gifts.lion[0], target: 10 },
    "白女巫": { gift: b.gifts.whiteWitch[0], target: 2 },
  } };
  g.day = 2;
  night(g, ch2, rnd);
  assert(b.gifts.holders[10] && b.gifts.holders[10].length === 1);
  assert(b.gifts.holders[2] && b.gifts.holders[2].length === 1);
  // 唔可以重複派同一人 / 獅子唔派自己
  const before = b.gifts.lion.length;
  night(g, { s33: { "獅子": { gift: b.gifts.lion[0], target: 10 } } }, rnd);
  assert.strictEqual(b.gifts.lion.length, before);
});

/* ---------- 3. 禮物道具：盾 / 白貓 / 王子 / 刺客 / 炸彈 ---------- */
ok("shield blocks night kill, white cat delays, prince prompt, assassin mark, bomb chain", () => {
  const roles = ["狼人", "狼人", "狼人", "白女巫", "預言家", "女巫",
                 "獅子", "熊貓", "平民", "平民", "平民", "平民"];
  const g = makeGame(roles, 12);
  const rnd = HKGame.mulberry32(3);
  handler.init(g, rnd);
  const b = g.s33.b3;
  // 手動派指定禮物方便測試
  b.gifts.lion = ["無敵盾", "白貓", "王子"];
  b.gifts.whiteWitch = ["刺客", "炸彈", "毒藥"];
  b.gifts.holders = {}; b.bomb = null;
  night(g, { s33: {
    "獅子": { gift: "無敵盾", target: 9 },
    "白女巫": { gift: "刺客", target: 1 },
  } }, rnd);
  assert(b.gifts.holders[9] && b.gifts.holders[9][0].gift === "無敵盾");
  // 刺客持有人 1 號單票投 5 號 -> 標記翌晚
  handler.exile(g, { 1: 5, 2: 6, 3: 6, 4: 6 }, rnd);
  assert.strictEqual(b.assassinMarks.length, 1);
  assert.strictEqual(b.assassinMarks[0].target, 5);
  assert.strictEqual(b.assassinMarks[0].dueNight, 2);
  // 第 2 夜：盾生效擋刀（kill hook），刺客標記殺 5 號
  g.day = 2;
  const c2 = ctx();
  handler.pre(g, { s33: {
    "獅子": { gift: "白貓", target: 10 },
    "白女巫": { gift: "炸彈", target: 2 },
  } }, rnd, c2);
  assert(c2.protect.includes(9) && c2.poisonImmune.includes(9), "shield auto-active");
  assert.strictEqual(handler.kill(g, 9, "夜殺", c2), false, "shield blocks knife");
  handler.post(g, { s33: {} }, {}, rnd, c2);
  assert.strictEqual(g.players[4].alive, false, "assassin target died night 2");
  assert(b.bomb && b.bomb.stage === 1, "N2A bomb passes next night, not same night");
  // 白貓：10 號夜死被延遲，放逐投票後先死
  assert.strictEqual(handler.kill(g, 10, "夜殺", {}), false);
  assert(g.players[9].alive);
  handler.exileResult(g, { tally: { 6: 3 }, voters: { 6: [1, 2, 3] }, exiled: 6 }, rnd);
  assert.strictEqual(g.players[9].alive, false, "white cat death after exile vote");
  // 王子：派畀 11 號，被放逐出 prompt（玩家持有唔自動）
  g.mySeat = 11; g.players[10].isMe = true;
  g.day = 3;
  night(g, { s33: { "獅子": { gift: "王子", target: 11 } } }, rnd);
  assert.strictEqual(b.giftPrinceSeat, 11);
  handler.exileResult(g, { tally: { 11: 5 }, voters: { 11: [1, 2, 3, 4, 6] }, exiled: 11 }, rnd);
  assert(global.HK33.b3Day.princePrompt(g), "prince prompt set");
  const revote = global.HK33.b3Day.usePrince(g);
  assert.strictEqual(revote.seat, 11);
  assert.strictEqual(handler.kill(g, 11, "放逐", {}), false, "prince immune that day");
});

/* ---------- 4. 桃樂斯轉化 + 形態 / 壞女巫轉化 / 雙轉化衝突 ---------- */
ok("Dorothy convert + scarecrow guard; bad witch convert wolf lion hunt", () => {
  const roles = ["狼人", "狼人", "壞女巫", "預言家", "女巫", "桃樂斯",
                 "平民", "平民", "平民", "白牌", "白牌", "白牌"];
  const g = makeGame(roles, 7);
  const rnd = HKGame.mulberry32(11);
  handler.init(g, rnd);
  const b = g.s33.b3;
  assert.strictEqual(handler.faction(g, g.players[9]), "third");
  const ch = { s33: {
    "桃樂斯": { check: [10, 11, 12], convert: 10 },
    "壞女巫": { check: [10, 11, 12], convert: 11 },
    seat10: { form: "稻草人", guard: [10, 4] },
    seat11: { form: "獅子", hunt: 7 },
  } };
  const { ctx: c } = night(g, ch, rnd);
  assert.strictEqual(b.white[10].faction, "good");
  assert.strictEqual(b.white[10].form, "稻草人");
  assert.strictEqual(g.players[9].faction, "good");
  assert(c.protect.includes(10) && c.protect.includes(4), "scarecrow guards 2 same faction");
  assert.strictEqual(b.white[11].faction, "wolf");
  assert.strictEqual(b.white[11].form, "獅子");
  assert.strictEqual(g.s33.knifeUnlocked[11], false, "converted wolf knife locked");
  assert.strictEqual(g.players[6].alive, false, "wolf lion hunted different faction");
  assert(b.dorothy.used && b.badWitch.used);
  assert((b.private[6] || []).some(m => /白牌/.test(m.text)), "Dorothy check result private");
});
ok("both convert same white card -> white dies", () => {
  const roles = ["狼人", "狼人", "壞女巫", "預言家", "女巫", "桃樂斯",
                 "平民", "平民", "平民", "白牌", "白牌", "白牌"];
  const g = makeGame(roles, 7);
  const rnd = HKGame.mulberry32(11);
  handler.init(g, rnd);
  night(g, { s33: {
    "桃樂斯": { check: [10], convert: 10 },
    "壞女巫": { check: [10], convert: 10 },
  } }, rnd);
  assert.strictEqual(g.players[9].alive, false);
});

/* ---------- 5. 白牌自動轉化規則 ---------- */
function ozGame() {
  const roles = ["狼人", "狼人", "壞女巫", "預言家", "女巫", "桃樂斯",
                 "平民", "平民", "平民", "白牌", "白牌", "白牌"];
  const g = makeGame(roles, 7);
  handler.init(g, HKGame.mulberry32(5));
  return g;
}
ok("white auto: 1 converted -> other two = small wolf + villager", () => {
  const g = ozGame(); const rnd = HKGame.mulberry32(5);
  night(g, { s33: { "桃樂斯": { check: [10], convert: 10 },
                    seat10: { form: "機械人" } } }, rnd);
  g.day = 2; night(g, { s33: {} }, rnd);
  const rest = [g.players[10], g.players[11]];
  assert.deepStrictEqual(rest.map(p => p.role).sort(), ["平民", "狼人"]);
  assert.strictEqual(g.s33.b3.robotSeat, 10);
});
ok("white auto: 0 converted -> all three die after night 2", () => {
  const g = ozGame(); const rnd = HKGame.mulberry32(5);
  night(g, { s33: {} }, rnd);
  g.day = 2; night(g, { s33: {} }, rnd);
  assert([9, 10, 11].every(i => !g.players[i].alive));
});
ok("white auto: 2 converted -> last becomes villager", () => {
  const g = ozGame(); const rnd = HKGame.mulberry32(5);
  night(g, { s33: {
    "桃樂斯": { check: [10], convert: 10 },
    "壞女巫": { check: [11], convert: 11 },
    seat10: { form: "稻草人", guard: [10, 4] },
    seat11: { form: "稻草人", guard: [11, 1] },
  } }, rnd);
  g.day = 2; night(g, { s33: {} }, rnd);
  assert.strictEqual(g.players[11].role, "平民");
  assert.strictEqual(g.players[11].faction, "good");
  assert(g.players[11].alive);
});
ok("robot bombs different-faction voters", () => {
  const g = ozGame(); const rnd = HKGame.mulberry32(5);
  night(g, { s33: { "桃樂斯": { check: [10], convert: 10 },
                    seat10: { form: "機械人" } } }, rnd);
  handler.exile(g, { 1: 10, 2: 10, 4: 1 }, rnd);
  handler.exileResult(g, { tally: { 10: 2, 1: 1 },
    voters: { 10: [1, 2], 1: [4] }, exiled: 10 }, rnd);
  // bot robot auto-bombs when exiled: wolves 1,2 die, robot dies
  assert(!g.players[0].alive && !g.players[1].alive && !g.players[9].alive);
});

/* ---------- 6. 秦始皇 / 項少龍 ---------- */
function qinGame(mySeat) {
  const roles = ["狼人", "狼人", "夢魘", "秦始皇", "預言家", "女巫",
                 "攝夢人", "項少龍", "平民", "平民", "平民", "平民"];
  const g = makeGame(roles, mySeat || 12);
  handler.init(g, HKGame.mulberry32(9));
  return g;
}
ok("Qin burn saved by Xiang travel; burn on Xiang ineffective; poison/dream immune", () => {
  const g = qinGame(); const rnd = HKGame.mulberry32(9);
  assert.strictEqual(g.s33.knifeUnlocked[4], false, "Qin knife locked at start");
  assert.strictEqual(handler.kill(g, 4, "毒殺", {}), false);
  assert.strictEqual(handler.kill(g, 8, "夢死", {}), false);
  // 夜1：秦燒 5 號，項穿越救 5 號
  night(g, { wolfVictim: 9, s33: {
    "秦始皇": { action: "burn", target: 5 },
    "項少龍": { action: "travel", target: 5 },
  } }, rnd);
  assert(g.players[4].alive, "Xiang travel saved burn target");
  assert(g.s33.b3.qin.burnUsed && g.s33.b3.xiang.travelUsed);
  assert(g.s33.b3.xiang.predicted.includes(5));
  // 另一局：秦燒項少龍無效
  const g2 = qinGame();
  night(g2, { s33: { "秦始皇": { action: "burn", target: 8 } } }, rnd);
  assert(g2.players[7].alive);
  assert((g2.s33.b3.private[4] || []).some(m => /無效/.test(m.text)));
  // 兵馬俑守狼隊友 -> 翌日免放逐
  const g3 = qinGame();
  night(g3, { s33: { "秦始皇": { action: "terracotta", target: 1 } } }, rnd);
  g3.day = 2;
  assert.strictEqual(handler.kill(g3, 1, "放逐", {}), false);
  // 項更改史書：查真身份 + swap
  const g4 = qinGame();
  const ch4 = { wolfVictim: 5, s33: {
    "項少龍": { action: "history", target: 4, swap: [5, 1] } } };
  handler.pre(g4, ch4, rnd, ctx());
  assert.deepStrictEqual(ch4.magicianSwap, [5, 1]);
  assert.strictEqual(g4.s33.b3.xiang.checks[0].role, "秦始皇");
});
ok("Qin death gun shoots Xiang -> qin win; Xiang shoots Qin -> xiang win", () => {
  const rnd = HKGame.mulberry32(9);
  // 玩家秦始皇：pendingGun -> b3Day.shoot
  const g = qinGame(4);
  die(g, 4, "放逐", rnd);
  assert(g.s33.pendingGun && g.s33.pendingGun.seat === 4);
  global.HK33.b3Day.shoot(g, 4, 8, rnd);
  assert(!g.players[7].alive);
  assert.strictEqual(handler.win(g), "qin");
  // 玩家項少龍槍殺秦
  const g2 = qinGame(8);
  die(g2, 8, "夜殺", rnd);
  assert(g2.s33.pendingGun && g2.s33.pendingGun.seat === 8);
  global.HK33.b3Day.shoot(g2, 8, 4, rnd);
  assert(!g2.players[3].alive);
  assert.strictEqual(handler.win(g2), "xiang");
  // 秦係最後一狼：唔開槍
  const g3 = qinGame(4);
  [1, 2, 3].forEach(s => { g3.players[s - 1].alive = false; });
  handler.refreshKnife && handler.refreshKnife(g3);
  die(g3, 4, "放逐", rnd);
  assert(!g3.s33.pendingGun, "last-wolf Qin does not shoot");
});

/* ---------- 7. 超級黑商 ---------- */
function traderGame() {
  const roles = ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫",
                 "守衛", "超級黑商", "平民", "平民", "平民", "平民"];
  const g = makeGame(roles, 12);
  handler.init(g, HKGame.mulberry32(13));
  return g;
}
ok("supertrader: all-good recipients -> joins wolf night 2", () => {
  const g = traderGame(); const rnd = HKGame.mulberry32(13);
  assert.strictEqual(handler.faction(g, g.players[7]), "good", "good before night 2");
  night(g, { s33: { "超級黑商": { check: 5, poison: 6, gun: 9 } } }, rnd);
  g.day = 2;
  night(g, { s33: { seat5: { traderCheck: 1 } } }, rnd);
  assert.strictEqual(g.s33.b3.trader.faction, "wolf");
  assert.strictEqual(handler.faction(g, g.players[7]), "wolf");
  assert.strictEqual(g.s33.knifeUnlocked[8], true);
  assert((g.s33.b3.private[5] || []).some(m => /狼人/.test(m.text)), "psychic check result");
});
ok("supertrader: wolf recipient -> stays good; wolf king gun alien vote", () => {
  const g = traderGame(); const rnd = HKGame.mulberry32(13);
  night(g, { s33: { "超級黑商": { check: 5, poison: 6, gun: 4 } } }, rnd);
  assert.strictEqual(g.s33.b3.trader.alienVoteUnlocked, true, "wolf king got gun");
  g.day = 2;
  night(g, { s33: {} }, rnd);
  assert.strictEqual(g.s33.b3.trader.faction, "good");
  // 異形票：狼王 4 號單票投 5 號
  handler.exile(g, { 4: 5, 1: 9, 2: 9, 3: 9 }, rnd);
  assert(g.s33.b3.assassinMarks.some(m => m.source === "異形票" && m.target === 5));
  // 黑商毒第 2 夜可用
  const g2 = traderGame();
  night(g2, { s33: { "超級黑商": { check: 5, poison: 9, gun: 10 } } }, rnd);
  g2.day = 2;
  night(g2, { s33: { seat9: { traderPoison: 1 } } }, rnd);
  assert(!g2.players[0].alive, "trader poison killed wolf");
});

/* ---------- 8. bot 冒煙：四塊板 bot+pre+post 唔爆 ---------- */
ok("bot smoke across narnia/oz/qin/supertrader decks", () => {
  const decks = [HKGame.DECKS["12-narnia"], HKGame.DECKS["12-oz"],
                 HKGame.DECKS["12-qin"], HKGame.DECKS["12-supertrader"]];
  decks.forEach((deck, di) => {
    const g = makeGame(deck.slice(), 12);
    const rnd = HKGame.mulberry32(100 + di);
    handler.init(g, rnd);
    for (let d = 1; d <= 3; d++) {
      g.day = d;
      const c = HKGame.botNightChoices(g, rnd);
      handler.bot(g, c, rnd);
      const cx = ctx();
      handler.pre(g, c, rnd, cx);
      handler.post(g, c, {}, rnd, cx);
      const votes = {};
      HKGame.aliveSeats(g).forEach(s => { votes[s] = HKGame.botVoteTarget(g, s, rnd); });
      handler.exile(g, votes, rnd);
      const tally = HKGame.exileTally(g, votes);
      handler.exileResult(g, tally, rnd);
      if (tally.exiled) die(g, tally.exiled, "放逐", rnd);
    }
  });
});

console.log("\n" + passed + " tests passed");
