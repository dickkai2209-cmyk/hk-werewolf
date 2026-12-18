#!/usr/bin/env node
/* HK狼人殺 Bot 平衡模擬 + 20 角色引擎自檢
   用法：
     node simulate-balance.js [局數=2000] [板子=12-standard] [起始seed=1]
     node simulate-balance.js --selftest        只跑引擎規則斷言
     node simulate-balance.js --all-boards 500  全部板子各跑 500 局
   目標：各板狼人勝率 45%–58%；第三方板睇三方分佈（無一方
   >58% 或 <10%，結構性例外喺報告寫明）。
   第八批 C 路（2026-12-18 Leung 定案 64 條）：Bot 判定跟定案
   （第三方勝負/計坑/逐板細節見 game.js、skills33*.js 檔頭），
   平衡只調 Bot 傾向。2000 局 seed=1 前後對比見完成報告；
   基線（改前）：納尼亞狼55.05/超級黑商56.2/尋秦49.05+獨立4.8/
   丘比特46.85第三方0/綠野64.55/鬼魅35.65第三方0/影子57.85第三方0/
   殭屍狼29.2好24.3殭屍46.5；守護：12標準53.95/狼王守衛52.35/
   6新手57.9/8標準46.8/10標準50.55。
   改後 2000 局 seed=1：納尼亞狼57.5/超級黑商54.95/尋秦狼48.75
   好46.7獨立4.55/丘比特狼56好36.1第三方7.9/綠野57.85/
   鬼魅狼52.65好28.75第三方18.6/影子狼53.05好46.55第三方0.4/
   殭屍狼49.35好18.2殭屍32.45；守護：12標準53.95/狼王守衛52.4/
   6新手57.9/8標準46.9/10標準50.8。39 板各 500 局全出勝負
   （19500 局，maxDay 10，無僵局）。
   第九批 B 路（2026-12-18）平衡 seed 穩定：只調 game.js Bot 傾向
   （納尼亞獅子禮物派可信池/白女巫留手、綠野桃樂斯查驗避可信池/
   壞女巫再留手、影子主人較常揀復仇者+共刀刀嫌疑位、殭屍感染
   接近最優+狼獵殭屍/女巫毒門檻50/預言家驗外置位、6新手悍跳率
   降、超級黑商/丘比特好人跟票+0.07），唔改組成/鎖定規則/64 條。
   3 seed（1/500001/1234567）×2000 局，狼勝率範圍改前→改後：
   納尼亞57.3–58.55→50.65–53.85、綠野57.05–57.75→53.25–54.5、
   超級黑商54.95–57→54.55–55.85、尋秦47.45–49.2（不變，第三方
   4.45–5.3）、丘比特53.75–56→52.1–55.15（第三方7–8）、
   鬼魅52.65–53.95（不變，第三方18.25–19.6）、
   影子51.1–54.3→47.55–49.4（第三方0.4–0.6→1.95–2.7）、
   殭屍狼49.35–50.75→46.45–48.3（好16.35–18.2→18.25–19.05、
   殭屍32.45–33.8→33.45–34.5，感染傾向強咗但三方入區）；
   守護：12標準52.15–53.95/狼王守衛50.8–52.4/8標準46.9–48.45/
   10標準50.05–51.1（全部不變）、6新手57.9–59.7→52.6–53.95。
   全部 13 板 3 seed 狼勝入 45–58%。
   第七批（2026-12-18）10標準/8標準小板微調後（2000 局）：
   10標準 seed=1 狼勝 50.55%、seed=500001 50.85%（改前 43.35%/43.85%）；
   8標準 seed=1 46.8%、seed=500001 46.95%（改前 35.3%/34.85%）。
   微調只限預女獵無保護神職嘅 8/10 人板（game.js smallSeerWitchHunter），
   12 人守護板同 6 新手唔受影響；唔改組成。
   必須載入 skills33 四批先準：夢魘恐懼/狼妃封鎖/熊/假面舞池/
   血月封神等技能經 HK33 hook 接入 game.js，唔載入嗰啲角色
   喺模擬入面只係白板，勝率會失真（2026-12-18 第六批確認，
   2000 局 seed=1 載入前後：假面 54.1%→38.6%、血月 54.0%→49.5%；
   夢魘/狼妃載入後 40.6%/43.3%，之前 500 局唔載係 36.4%/37.0%）。
*/
"use strict";
const G = require("./assets/game.js");
const HK33 = require("./assets/skills33.js");
require("./assets/skills33-b2.js");
require("./assets/skills33-b3.js");
require("./assets/skills33-b4.js");

function simulate(board, n, seed0) {
  let wolf = 0, good = 0, third = 0, days = 0;
  const winDay = {}, thirdKind = {};
  for (let i = 0; i < n; i++) {
    const g = G.simulateGame(board, seed0 + i * 7919);
    if (g.winner === "wolf") wolf++;
    else if (g.winner === "good") good++;
    else { third++; thirdKind[g.winner] = (thirdKind[g.winner] || 0) + 1; }
    days += g.day;
    winDay[g.day] = (winDay[g.day] || 0) + 1;
  }
  return { board, n, wolf, good, third,
    wolfPct: +(100 * wolf / n).toFixed(2),
    goodPct: +(100 * good / n).toFixed(2),
    thirdPct: +(100 * third / n).toFixed(2),
    avgDays: +(days / n).toFixed(2), winDay, thirdKind };
}

/* ---------- 引擎規則自檢（固定座位，逐條驗規格） ---------- */
function mkGame(rolesBySeat, board) {
  const deck = Object.keys(rolesBySeat).sort((a, b) => a - b).map(s => rolesBySeat[s]);
  const g = G.createGame(board || "12-standard", "2408", rolesBySeat[4],
    { rnd: G.mulberry32(42), deck });
  // createGame 會洗牌其餘座位；自檢要固定座位，逐個覆寫
  g.players.forEach(p => { p.role = rolesBySeat[p.seat]; p.faction = G.factionOf(p.role); p.alive = true; });
  g.myRole = rolesBySeat[g.mySeat];
  g._ensured = 0; G.ensureState(g, G.mulberry32(7));
  g.fakeSeerSeat = 0;
  return g;
}
const STD = { 1: "狼人", 2: "狼人", 3: "狼人", 4: "預言家", 5: "女巫", 6: "獵人",
  7: "白癡", 8: "平民", 9: "平民", 10: "平民", 11: "平民", 12: "狼人" };

function selftest() {
  let pass = 0, fail = 0;
  const chk = (name, cond) => { if (cond) { pass++; console.log("  PASS", name); }
    else { fail++; console.log("  FAIL", name); } };
  const rnd = G.mulberry32(99);

  // 同守同救奶穿
  let g = mkGame({ ...STD, 7: "守衛" });
  let r = G.nightResolve(g, { wolfVictim: 8, guardProtect: 8, witchSave: true }, rnd);
  chk("同守同救奶穿：8號死、解藥消耗", !G.player(g, 8).alive && g.witchSaveUsed && r.milkThrough);
  g = mkGame({ ...STD, 7: "守衛" });
  G.nightResolve(g, { wolfVictim: 8, guardProtect: 8 }, rnd);
  chk("守中無救：平安", G.player(g, 8).alive);
  g = mkGame(STD);
  G.nightResolve(g, { wolfVictim: 8, witchSave: true }, rnd);
  chk("女巫救：平安+解藥消耗", G.player(g, 8).alive && g.witchSaveUsed);
  g = mkGame(STD);
  G.nightResolve(g, { wolfVictim: 5, witchSave: true }, rnd);
  chk("首夜女巫唔自救", !G.player(g, 5).alive && !g.witchSaveUsed);
  // 毒無視守護
  g = mkGame({ ...STD, 7: "守衛" });
  G.nightResolve(g, { wolfVictim: 9, guardProtect: 8, witchPoison: 8 }, rnd);
  chk("毒無視守護", !G.player(g, 8).alive && !G.player(g, 9).alive);
  // 魔術師交換轉嫁刀/驗
  g = mkGame({ ...STD, 7: "魔術師" });
  r = G.nightResolve(g, { magicianSwap: [8, 1], wolfVictim: 8, seerTarget: 8 }, rnd);
  chk("魔術師交換：刀轉嫁1號、驗到1號查殺",
    !G.player(g, 1).alive && G.player(g, 8).alive && g.seerKnown[1] === "查殺");
  g.day = 2;
  G.nightResolve(g, { magicianSwap: [8, 9], wolfVictim: 10 }, rnd);
  chk("每人每局最多被換一次：8號第二次交換無效", g.magicianSwapped.filter(s => s === 8).length === 1);
  // 攝夢人：免疫、連夢死、殉情
  g = mkGame({ ...STD, 7: "攝夢人" });
  G.nightResolve(g, { wolfVictim: 8, dreamTarget: 8 }, rnd);
  chk("夢遊免疫狼刀", G.player(g, 8).alive);
  g.day = 2;
  G.nightResolve(g, { wolfVictim: 9, dreamTarget: 8 }, rnd);
  chk("連續兩晚夢同一人：夢死", !G.player(g, 8).alive && G.player(g, 8).deathReason === "夢死");
  g = mkGame({ ...STD, 7: "攝夢人" });
  G.nightResolve(g, { wolfVictim: 7, dreamTarget: 8 }, rnd);
  chk("攝夢人死：夢遊者殉情", !G.player(g, 7).alive && !G.player(g, 8).alive);
  // 惡靈騎士：免疫刀、反傷預言家一次、毒反傷女巫
  g = mkGame({ ...STD, 12: "惡靈騎士" });
  G.nightResolve(g, { wolfVictim: 12, seerTarget: 12 }, rnd);
  chk("惡靈騎士免疫狼刀+反傷預言家", G.player(g, 12).alive && !G.player(g, 4).alive && g.nightmareReflectUsed);
  g = mkGame({ ...STD, 12: "惡靈騎士" });
  G.nightResolve(g, { wolfVictim: 8, witchPoison: 12 }, rnd);
  chk("毒惡靈騎士：女巫反傷死", G.player(g, 12).alive && !G.player(g, 5).alive);
  // 獵人開槍條件
  g = mkGame(STD);
  r = G.nightResolve(g, { wolfVictim: 6 }, rnd);
  chk("獵人被刀開槍帶一人", r.deaths.length === 2 && r.deaths[0] === 6);
  g = mkGame(STD);
  r = G.nightResolve(g, { wolfVictim: 8, witchPoison: 6 }, rnd);
  chk("獵人被毒唔開槍", r.deaths.length === 2 && !G.player(g, 6).alive);
  // 狼王開槍條件
  g = mkGame({ ...STD, 12: "狼王" });
  G.exileTally(g, { 4: 12, 5: 12, 6: 12, 7: 12, 8: 12, 9: 12 });
  G.applyExile(g, rnd);
  chk("狼王被放逐開槍", !G.player(g, 12).alive && g.lastExile.deaths.length === 2);
  g = mkGame({ ...STD, 12: "狼王" });
  G.nightResolve(g, { wolfVictim: 8, witchPoison: 12 }, rnd);
  chk("狼王被毒唔開槍", !G.player(g, 12).alive && g.lastNight.deaths.length === 2);
  // 白癡翻牌定案（Leung 2026-12-17）：翻牌即出局、無投票權、
  // 之後每輪可發言、屠邊唔計存活神職（唔再免死）
  g = mkGame(STD);
  let t = G.exileTally(g, { 4: 7, 5: 7, 6: 7, 8: 7, 9: 7 });
  chk("白癡被投翻牌（唔免死）", !t.idiotSaved && t.idiotFlipped === 7 &&
    G.player(g, 7).idiotFlipped && t.exiled === 7);
  G.applyExile(g, rnd);
  chk("白癡翻牌後已出局", !G.player(g, 7).alive &&
    /翻牌/.test(G.player(g, 7).deathReason));
  chk("白癡翻牌後無投票權", G.botVoteTarget(g, 7, rnd) === 0);
  chk("白癡翻牌後仍可發言", G.canSpeak(g, 7) && G.speechSeats(g).includes(7) &&
    !G.aliveSeats(g).includes(7));
  g = mkGame(STD);
  [4, 5, 6].forEach(s => { G.player(g, s).alive = false; }); // 其餘神職全滅
  G.exileTally(g, { 8: 7, 9: 7, 10: 7, 11: 7 });
  G.applyExile(g, rnd);
  chk("白癡翻牌屠邊唔計存活神職（神邊全滅狼贏）", G.winCheck(g) === "wolf");
  // 騎士決鬥
  g = mkGame({ ...STD, 7: "騎士" });
  let d = G.knightDuel(g, 7, 1, rnd);
  chk("騎士決鬥中狼：狼死+立刻入夜", d.success && d.goNight && !G.player(g, 1).alive && G.player(g, 7).alive);
  g = mkGame({ ...STD, 7: "騎士" });
  d = G.knightDuel(g, 7, 8, rnd);
  chk("騎士決鬥中好人：騎士死", !d.success && !G.player(g, 7).alive && G.player(g, 8).alive);
  // 白狼王自爆帶人
  g = mkGame({ ...STD, 12: "白狼王" });
  let b = G.whiteWolfBoom(g, 12, 4, rnd);
  chk("白狼王自爆帶走預言家+入夜", b && b.goNight && !G.player(g, 12).alive && !G.player(g, 4).alive);
  // 狼美人魅惑殉情（放逐）
  g = mkGame({ ...STD, 12: "狼美人" });
  G.nightResolve(g, { wolfVictim: 9, wolfBeautyCharm: 8 }, rnd);
  G.exileTally(g, { 4: 12, 5: 12, 6: 12, 7: 12, 10: 12 });
  G.applyExile(g, rnd);
  chk("狼美人被放逐：被魅惑者殉情", !G.player(g, 12).alive && !G.player(g, 8).alive);
  // 石像鬼查驗+唔參與刀人（只剩石像鬼先繼承刀）
  g = mkGame({ ...STD, 12: "石像鬼" });
  G.nightResolve(g, { wolfVictim: 8, gargoyleTarget: 4 }, rnd);
  chk("石像鬼查驗具體身份", g.gargoyleChecks[0].role === "預言家" && g.wolfKnownGods[4] === "預言家");
  // 通靈師查驗具體身份
  g = mkGame({ ...STD, 4: "通靈師", 7: "守衛" });
  G.nightResolve(g, { wolfVictim: 8, psychicTarget: 1 }, rnd);
  chk("通靈師查驗具體身份", g.psychicKnown[1] === "狼人");
  // 守墓人資訊
  g = mkGame({ ...STD, 7: "守墓人" });
  G.exileTally(g, { 4: 1, 5: 1, 6: 1, 8: 1, 9: 1 });
  G.applyExile(g, rnd);
  chk("守墓人得知放逐者陣營", g.gravekeeperInfo[0].seat === 1 && g.gravekeeperInfo[0].faction === "wolf");
  // 烏鴉 +1 票
  g = mkGame({ ...STD, 7: "烏鴉" });
  G.nightResolve(g, { wolfVictim: 9, crowTarget: 1 }, rnd);
  t = G.exileTally(g, { 4: 1, 5: 1, 6: 8, 8: 8, 10: 8 });
  chk("烏鴉誹謗額外+1票（1號3票>8號3票平票→改驗tally）", t.tally[1] === 3 && t.tally[8] === 3);
  // 黑市商人：贈好人得道具、贈狼商人死
  g = mkGame({ ...STD, 7: "黑市商人" });
  G.nightResolve(g, { wolfVictim: 9, blackMarketTarget: 8, blackMarketItem: "免放逐" }, rnd);
  chk("黑市商人贈道具畀好人", g.blackMarketGift && g.blackMarketGift.seat === 8);
  t = G.exileTally(g, { 4: 8, 5: 8, 6: 8, 10: 8 });
  chk("幸運兒免放逐道具生效", t.giftSaved && G.player(g, 8).alive);
  g = mkGame({ ...STD, 7: "黑市商人" });
  G.nightResolve(g, { wolfVictim: 9, blackMarketTarget: 1, blackMarketItem: "查驗" }, rnd);
  chk("黑市商人贈狼：商人出局", !G.player(g, 7).alive && !g.blackMarketGift);
  // 邱比特情侶殉情 + 人狼戀第三方
  g = mkGame({ ...STD, 7: "丘比特" });
  G.nightResolve(g, { wolfVictim: 8, cupidLovers: [8, 9] }, rnd);
  chk("情侶殉情", !G.player(g, 8).alive && !G.player(g, 9).alive && !g.loverThird);
  g = mkGame({ ...STD, 7: "丘比特" });
  G.nightResolve(g, { wolfVictim: 9, cupidLovers: [1, 8] }, rnd);
  chk("人狼戀轉第三方", g.loverThird === true);
  // 混子跟榜樣
  g = mkGame({ ...STD, 7: "混子" });
  G.nightResolve(g, { wolfVictim: 9, hybridModel: 1 }, rnd);
  chk("混子榜樣係狼→有效陣營狼", G.effectiveFaction(g, G.player(g, 7)) === "wolf");
  // 機械狼學習獵人→死後開槍；學習預言家→查驗
  g = mkGame({ ...STD, 12: "機械狼" });
  G.nightResolve(g, { wolfVictim: 9, mechLearnTarget: 6 }, rnd);
  chk("機械狼學習獵人", g.mechLearnedRole === "獵人");
  G.exileTally(g, { 4: 12, 5: 12, 7: 12, 8: 12, 10: 12 });
  G.applyExile(g, rnd);
  chk("機械狼（學獵人）被放逐開槍", g.lastExile.deaths.length === 2);
  // 懷疑度：單跳預言家信任鎖定
  g = mkGame(STD);
  G.nightResolve(g, { wolfVictim: 9, seerTarget: 1 }, rnd);
  g.fakeSeerSeat = 0;
  G.dayStartClaims(g, () => 0.1);
  chk("單跳：預言家信任+60、查殺懷疑+85",
    g.trustScore[4] >= 60 && g.suspicionScore[1] >= 85);
  // 悍跳：雙跳分配
  g = mkGame(STD);
  g.fakeSeerSeat = 2;
  G.nightResolve(g, { wolfVictim: 9, seerTarget: 1 }, rnd);
  G.dayStartClaims(g, G.mulberry32(3));
  chk("雙跳：兩位跳預言家", G.claimedSeers(g).length === 2);
  // 守衛 bot：首夜空守
  g = mkGame({ ...STD, 7: "守衛" });
  let bc = G.botNightChoices(g, rnd);
  chk("守衛 bot 首夜空守", !bc.guardProtect);
  // 女巫 bot 首夜救率（統計）
  let saves = 0; const N = 400;
  for (let i = 0; i < N; i++) {
    const gg = mkGame(STD);
    gg.trustScore[8] = 100; // 固定刀口喺8號，唔好刀中女巫自己拉低救率
    const cc = G.botNightChoices(gg, G.mulberry32(i + 1));
    if (cc.witchSave) saves++;
  }
  chk("女巫 bot 首夜救率≈90%（實測 " + (100 * saves / N).toFixed(0) + "%）", saves / N > 0.8 && saves / N < 0.98);
  // 第八批定案：第三方阻擋好人勝（C2/B1/Z4）+ 計坑
  g = mkGame({ 1: "狼人", 2: "狼人", 3: "狼人", 4: "預言家", 5: "女巫",
    6: "獵人", 7: "丘比特", 8: "平民", 9: "平民", 10: "平民" }, "10-cupids");
  g.lovers = [1, 8]; g.loverThird = true;
  [1, 2, 3].forEach(x => { G.player(g, x).alive = x === 1; });
  chk("C2 人狼戀在場狼未清好人唔贏", G.winCheck(g) === "");
  G.player(g, 1).alive = false; G.player(g, 8).alive = false; g.cupidSolo = true;
  chk("C3 情侶死丘比特單獨屠城阻擋好人勝", G.winCheck(g) === "");
  G.player(g, 7).alive = false;
  chk("C2 第三方清晒好人贏", G.winCheck(g) === "good");
  g = mkGame({ ...STD, 7: "守衛", 12: "殭屍" }, "12-zombie");
  [1, 2, 3].forEach(x => { G.player(g, x).alive = false; });
  chk("Z4 狼死晒殭屍生還好人唔贏", G.winCheck(g) === "");
  G.player(g, 12).alive = false;
  chk("Z4 殭屍死好人贏", G.winCheck(g) === "good");
  chk("Z6 殭屍計民坑", HK33.pitOf(g, G.player(g, 12)) === "vill");
  g = mkGame({ ...STD, 7: "超級黑商" }, "12-supertrader");
  chk("S1 黑商計神坑", HK33.pitOf(g, G.player(g, 7)) === "god");
  g = mkGame({ 1: "狼人", 2: "狼人", 3: "壞女巫", 4: "預言家", 5: "女巫",
    6: "桃樂斯", 7: "平民", 8: "平民", 9: "平民", 10: "白牌", 11: "白牌",
    12: "白牌" }, "12-oz");
  HK33.ensure(g);
  chk("O8 白牌未轉化計民坑", HK33.pitOf(g, G.player(g, 10)) === "vill");
  g = mkGame({ 1: "狼人", 2: "狼人", 3: "狼人", 4: "預言家", 5: "女巫",
    6: "守衛", 7: "平民", 8: "平民", 9: "平民", 10: "影子", 11: "復仇者",
    12: "混子" }, "12-shadow");
  HK33.ensure(g);
  chk("H3 影子未變身唔計坑", HK33.pitOf(g, G.player(g, 10)) === null);
  g.s33.b4.revengeFaction = "wolf";
  chk("H1 復仇者幫狼唔佔坑", HK33.pitOf(g, G.player(g, 11)) === null);
  g.s33.b4.revengeFaction = "good";
  chk("H2 復仇者幫好人計神坑", HK33.pitOf(g, G.player(g, 11)) === "god");
  // Q2b 焚狼唔投票 + 投票前死
  g = mkGame({ 1: "狼人", 2: "狼人", 3: "夢魘", 4: "秦始皇", 5: "預言家",
    6: "女巫", 7: "攝夢人", 8: "項少龍", 9: "平民", 10: "平民", 11: "平民",
    12: "平民" }, "12-qin");
  HK33.ensure(g);
  g.s33.b3.qin.burnWolfDeath = { seat: 1, day: g.day };
  chk("Q2b 焚狼唔投票", G.botVoteTarget(g, 1, rnd) === 0);
  G.exileTally(g, { 5: 2, 6: 2, 8: 2, 9: 2 });
  chk("Q2 焚狼投票前白天死", !G.player(g, 1).alive);
  // N4 白貓自爆唔延遲 / N5 王子逆轉取消刺客
  g = mkGame({ ...STD, 7: "熊貓" }, "12-narnia");
  HK33.ensure(g);
  g.s33.b3.gifts.holders[1] = [{ gift: "白貓", from: "白女巫", day: 1, used: false }];
  G.resolveDeath(g, 1, "自爆", rnd);
  chk("N4 白貓自爆唔延遲", !G.player(g, 1).alive);
  g.s33.b3.gifts.holders[8] = [{ gift: "王子", from: "獅子", day: 1, used: false }];
  g.s33.b3.princePrompt = { seat: 8, day: g.day };
  g.s33.b3.assassinMarks = [{ holder: 2, target: 8, day: g.day,
    dueNight: g.day + 1, source: "刺客" }];
  HK33.b3Day.usePrince(g);
  chk("N5 王子逆轉取消刺客標記", g.s33.b3.assassinMarks.length === 0);

  // 全部板子可開局+模擬完成
  let allOk = true;
  Object.keys(G.DECKS).forEach(board => {
    for (let i = 0; i < 30; i++) {
      const gg = G.simulateGame(board, 1000 + i);
      if (!gg.winner || gg.players.length !== G.DECKS[board].length) allOk = false;
      // 白牌技能會轉化做平民/狼人（skills33），派牌核對容許呢個轉化
      const count = arr => arr.reduce((m, r) => (m[r] = (m[r] || 0) + 1, m), {});
      const rc = count(gg.players.map(p => p.role)), dc = count(G.DECKS[board]);
      Object.keys(dc).forEach(r => {
        if (r === "白牌") { if ((rc[r] || 0) > dc[r]) allOk = false; }
        else if (r === "平民" || r === "狼人") { if ((rc[r] || 0) < dc[r]) allOk = false; }
        else if (rc[r] !== dc[r]) allOk = false;
      });
    }
  });
  chk("全部 " + Object.keys(G.DECKS).length + " 板派牌正確+模擬完成", allOk);

  console.log("\n自檢：" + pass + " PASS / " + fail + " FAIL");
  return fail;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.includes("--selftest")) process.exit(selftest() ? 1 : 0);
  if (args.includes("--all-boards")) {
    const n = parseInt(args.find(a => /^\d+$/.test(a)) || "500", 10);
    Object.keys(G.DECKS).forEach(board => {
      const s = simulate(board, n, 1);
      console.log(board.padEnd(24), "狼勝 " + s.wolfPct.toFixed(1) + "%",
        "好人 " + s.goodPct.toFixed(1) + "%",
        (s.third ? "第三方 " + s.thirdPct.toFixed(1) + "% " : ""),
        "平均 " + s.avgDays + " 日");
    });
  } else {
    const n = parseInt(args[0] || "2000", 10);
    const board = args[1] || "12-standard";
    const seed = parseInt(args[2] || "1", 10);
    const s = simulate(board, n, seed);
    console.log(JSON.stringify(s, null, 2));
    console.log(board + "：" + n + " 局，狼勝 " + s.wolfPct + "%（目標 45–58%），" +
      "好人 " + s.goodPct + "%，第三方 " + s.thirdPct + "%，平均 " + s.avgDays + " 日");
  }
}
module.exports = { simulate, selftest };
