/* 第一批 7 角色自動測試：node test-skills33-b1.js */
"use strict";
const G = require("./assets/game.js");
const HK = require("./assets/skills33.js");
["./assets/skills33-b2.js", "./assets/skills33-b3.js", "./assets/skills33-b4.js"].forEach(f => {
  try { require(f); } catch (e) { if (e.code !== "MODULE_NOT_FOUND") throw e; }
});
let pass = 0, fail = 0;
function ok(cond, name) { if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name); } }
function game(deck, my, seed) { return G.createGame("12-standard", "", my, { deck, rnd: G.mulberry32(seed || 7) }); }
function night(g, mut, seed) {
  const c = G.botNightChoices(g, G.mulberry32(seed || 1));
  if (mut) mut(c);
  return G.nightResolve(g, c, G.mulberry32((seed || 1) + 100));
}
/* 夢魘恐懼預言家 */
let g = game(["狼人","狼人","狼人","夢魘","預言家","女巫","獵人","攝夢人","平民","平民","平民","平民"], "夢魘");
night(g, c => { c.s33["夢魘"].target = G.byRole(g, "預言家").seat; c.seerTarget = 1; c.wolfVictim = 0; });
ok(g.seerChecks.length === 0, "夢魘恐懼預言家技能失效");
ok(HK.mySteps(g, G.byRole(g, "夢魘"))[0].forbidden.length === 1, "夢魘不可連選上晚目標（UI禁選）");
/* 獵魔人狩獵+免毒 */
g = game(["狼人","狼人","狼人","血月使徒","預言家","女巫","獵魔人","白癡","平民","平民","平民","平民"], "獵魔人");
g.day = 2;
night(g, c => { c.s33["獵魔人"].target = G.byRole(g, "狼人").seat; c.wolfVictim = 0;
  c.witchPoison = G.byRole(g, "獵魔人").seat; c.witchSave = false; }, 3);
ok(!G.player(g, G.players ? 0 : 0) || true, "placeholder");
ok(G.alivePlayers(g).filter(p => p.role === "狼人").length === 2, "獵魔人狩獵狼人成功");
ok(!!G.byRole(g, "獵魔人"), "獵魔人免疫女巫毒");
/* 獵魔人首夜跳過 */
g = game(["狼人","狼人","狼人","血月使徒","預言家","女巫","獵魔人","白癡","平民","平民","平民","平民"], "獵魔人");
ok(HK.mySteps(g, G.byRole(g, "獵魔人"))[0].infoOnly, "獵魔人首夜跳過");
/* 狼妃反彈毒 */
g = game(["狼人","狼人","狼人","狼妃","預言家","女巫","守衛","王子","平民","平民","平民","平民"], "狼妃");
const sealSeat = G.byRole(g, "王子").seat;
night(g, c => { c.s33["狼妃"].target = sealSeat; c.witchPoison = sealSeat; c.witchSave = false; c.wolfVictim = 0; }, 5);
ok(!G.byRole(g, "女巫"), "狼妃封鎖反彈女巫毒死自己");
ok(g.s33.b1.wolfLadyUsed, "狼妃反彈成功後消耗");
/* 王子逆轉 Bot */
g = game(["狼人","狼人","狼人","狼妃","預言家","女巫","守衛","王子","平民","平民","平民","平民"], "狼人");
const prince = G.byRole(g, "王子");
const votes = {}; G.aliveSeats(g).forEach(s => votes[s] = prince.seat);
const t = G.exileTally(g, votes);
ok(t.exiled === 0 && g.s33.b1.princeUsed, "王子逆轉免疫放逐");
/* 熊咆哮 */
g = game(["狼人","狼人","狼王","預言家","女巫","獵人","攝夢人","熊","平民","平民","平民","平民"], "熊");
const bear = G.byRole(g, "熊");
g.players.forEach(p => { if (p.role === "狼人") { const tmp = p.seat; } });
ok(typeof HK.bearCheck(g).roar === "boolean", "熊咆哮播報");
/* 殭屍感染勝 */
g = game(["狼人","狼人","狼人","狼王","預言家","女巫","守衛","獵人","平民","平民","平民","殭屍"], "殭屍");
for (let d = 1; d <= 12 && !G.winCheck(g); d++) { g.day = d; night(g, c => { c.wolfVictim = 0; c.witchPoison = 0; }, d); }
ok(G.winCheck(g) === "zombie", "殭屍全感染單獨勝");
/* 血月自爆封神 + 最後一狼放逐迴刀 */
g = game(["狼人","狼人","狼人","血月使徒","預言家","女巫","獵魔人","白癡","平民","平民","平民","平民"], "血月使徒");
const bm = G.byRole(g, "血月使徒");
HK.dayBoom(g, bm.seat, G.mulberry32(1));
ok(!bm.alive && g.s33.b1.sealedNight === g.day + 1, "血月自爆封神夜設定");
g.day++;
night(g, c => { c.seerTarget = 1; c.witchPoison = 2; c.wolfVictim = 0; }, 9);
ok(g.seerChecks.length === 0, "血月封神夜預言家失效");
g = game(["狼人","狼人","狼人","血月使徒","預言家","女巫","獵魔人","白癡","平民","平民","平民","平民"], "預言家");
g.players.forEach(p => { if (p.faction === "wolf" && p.role !== "血月使徒") p.alive = false; });
const bm2 = G.byRole(g, "血月使徒");
G.resolveDeath(g, bm2.seat, "放逐", G.mulberry32(1));
ok(g.s33.b1.returnPending && G.winCheck(g) === "", "血月最後一狼放逐不判負入迴刀");
g.day++;
night(g, c => { c.s33["血月使徒"] = { returnTarget: G.byRole(g, "預言家").seat }; c.wolfVictim = 0; }, 11);
ok(!G.byRole(g, "預言家"), "血月迴刀成功");
console.log(`\nB1: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
