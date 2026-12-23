"use strict";
/* HK狼人殺 batch-8 directed tests: 12-narnia / 12-supertrader /
   12-qin / 10-cupids / 12-oz / 12-bride / 12-shadow / 12-zombie
   (39 real boards). Rules: Leung 2026-12-18 ruling on all 64
   checklist items (59x A + S4B/Q2bB/O6C/B3B/G1C), Bot reference
   skills33.js / skills33-b3.js / skills33-b4.js / game.js DECKS.
   100-game all-bot simulation per new board included. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { Game, DECKS } = require("../src/game-engine");

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NEW_BOARDS = ["12-narnia", "12-supertrader", "12-qin",
  "10-cupids", "12-oz", "12-bride", "12-shadow", "12-zombie"];

test("DECKS: 40 boards; /* ninefix63 wolf-spirit real */ batch-8 compositions match Bot game.js DECKS", () => {
  assert.strictEqual(Object.keys(DECKS).length, 40); /* ninefix63 */
  const src = fs.readFileSync(path.join(__dirname,
    "../../homepage-hotspots/assets/game.js"), "utf8");
  for (const board of NEW_BOARDS) {
    const m = src.match(new RegExp('"' + board + '": \\[([^\\]]*)\\]'));
    assert.ok(m, board + " in Bot DECKS");
    const botDeck = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    assert.deepStrictEqual(DECKS[board].slice().sort(),
      botDeck.slice().sort(), board);
  }
  // Frontend REAL_BOARDS cross-check: every frontend-real board is
  // server-supported; server may be ahead only by the batch-8
  // boards awaiting the frontend REAL_BOARDS fill (B路).
  const local = fs.readFileSync(path.join(__dirname,
    "../../homepage-hotspots/assets/local-room.js"), "utf8");
  const parseList = (name) => {
    const m = local.match(new RegExp("var " + name + " = \\[([^\\]]*)\\]"));
    assert.ok(m, name);
    return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  };
  const real = parseList("REAL_BOARDS_BASE")
    .concat(parseList("REAL_BOARDS_EXTRA"));
  for (const b of real) assert.ok(DECKS[b], b + " in server DECKS");
  const lag = Object.keys(DECKS).filter((b) => !real.includes(b));
  console.log("REAL_BOARDS lag (awaiting frontend fill):", lag.join(","));
  assert.ok(lag.every((b) => NEW_BOARDS.includes(b)),
    "lag only batch-8 boards, got " + lag.join(","));
});

for (const board of NEW_BOARDS) {
  test("simulate 100 bot games to settlement: " + board, () => {
    const counts = {};
    for (let i = 0; i < 100; i++) {
      const n = DECKS[board].length;
      const players = Array.from({ length: n }, (_, k) => ({
        seat: k + 1, name: "B" + (k + 1), isBot: true, connected: true,
        ready: true, botTakeover: false,
      }));
      const events = [];
      const g = new Game(board, players,
        (ev, only) => events.push({ ev, only }),
        { phaseTimeoutMs: 0, rnd: mulberry32(1000 + i * 7919) });
      g.start();
      assert.strictEqual(g.phase, "ended", board + " game " + i);
      assert.ok(["wolf", "good", "third", "zombie", "qin", "xiang",
        "revenge"].includes(g.winner), board + " winner " + g.winner);
      assert.ok(g.day <= 40, "day bound " + g.day);
      assert.deepStrictEqual(players.map((p) => p.role).sort(),
        DECKS[board].slice().sort(), "dealt deck");
      assert.strictEqual(
        events.filter((e) => e.ev.type === "game_over").length, 1);
      counts[g.winner] = (counts[g.winner] || 0) + 1;
    }
    assert.strictEqual(
      Object.values(counts).reduce((a, b) => a + b, 0), 100);
    console.log(board, counts);
  });
}

/* ---- directed driver: all-human, fixed seats, sheriff off ---- */
function fixedGame(board, roles, opts) {
  opts = opts || {};
  const players = roles.map((_, k) => ({
    seat: k + 1, name: "P" + (k + 1), isBot: false,
    connected: true, ready: true, botTakeover: false,
  }));
  const events = [];
  const g = new Game(board, players,
    (ev, only) => events.push({ ev, only }),
    { phaseTimeoutMs: 0, rnd: mulberry32(opts.seed || 7),
      sheriff: opts.sheriff !== undefined ? opts.sheriff : false });
  g.dealRoles = () => roles.slice();
  g.start();
  const evs = (type) => events.filter((e) => e.ev.type === type);
  const alive = (seat) => players[seat - 1].alive;
  const otherAlive = (seat) =>
    players.find((p) => p.alive && p.seat !== seat).seat;
  function defaultAction(step, actor) {
    const others = players.filter((p) => p.alive && p.seat !== actor.seat)
      .map((p) => p.seat);
    switch (step) {
      case "cupid": return { kind: "cupid_lovers",
        targets: [actor.seat, others[0]] };
      case "bride": return { kind: "bride_choose",
        groom: others[0], witness: others[1] };
      case "shadow_master": return { kind: "shadow_master",
        target: others[0] };
      case "hybrid": return { kind: "hybrid_model", target: others[0] };
      case "lion_gift": return { kind: "lion_gift",
        gift: g.giftStock.lion[0],
        target: others.find((s) => !g.giftGiven.lion[s]) };
      case "white_witch_gift": return { kind: "white_witch_gift",
        gift: g.giftStock.whiteWitch[0],
        target: [actor.seat, ...others]
          .find((x) => !g.giftGiven.whiteWitch[x]) };
      case "super_trader": return { kind: "super_trader_gifts",
        check: others[0], poison: others[1], gun: others[2] };
      case "oz_check": return { kind: "oz_check",
        targets: others.slice(0, 3) };
      case "oz_convert": return { kind: "oz_convert", target: null };
      case "white_form": return { kind: "white_form", form: "稻草人" };
      case "white_guard": return { kind: "white_guard",
        targets: [actor.seat] };
      case "white_hunt": return { kind: "white_hunt", target: null };
      case "qin": return { kind: "qin_action", action: null, target: null };
      case "xiang": return { kind: "xiang_action", action: null, target: null };
      case "guard": return { kind: "guard", target: null };
      case "wolves": return { kind: "wolf_kill", target: otherAlive(actor.seat) };
      case "witch": return { kind: "witch" };
      case "seer": return { kind: "seer_check", target: otherAlive(actor.seat) };
      case "dreamer": return { kind: "dream",
        target: others.find((s) => s !== g.lastDreamTarget) };
      case "nightmare": return { kind: "nightmare_fear",
        target: others.find((s) => s !== g.lastFearTarget) };
      case "bride_knife": return { kind: "bride_knife", target: null };
      case "cupid_knife": return { kind: "cupid_knife", target: null };
      case "shadow_knife": return { kind: "shadow_knife", target: null };
      case "alien_kill": return { kind: "alien_kill", activate: false };
      case "zombie_infect": return { kind: "zombie_infect", targets: [] };
      case "narnia_poison": return { kind: "narnia_poison", target: null };
      case "bomb_pass": return { kind: "bomb_pass", target: others[0] };
      case "trader_gift_use": return { kind: "trader_gift_use", target: null };
      case "shadow_inherit": {
        const kind = g.shadowInheritStepKind();
        if (kind === "seer") return { kind: "shadow_inherit",
          target: others[0] };
        if (kind === "guard") return { kind: "shadow_inherit",
          target: actor.seat };
        return { kind: "shadow_inherit", target: null };
      }
      default: return { kind: step, target: otherAlive(actor.seat) };
    }
  }
  function night(choices) {
    choices = choices || {};
    let guard = 0;
    while (g.phase === "night" && guard++ < 40) {
      const step = g.nightStep;
      for (const actor of g.actorsFor(step)) {
        if (g.pending[actor.seat]) continue;
        let action = choices[step];
        if (typeof action === "function") action = action(actor.seat, g);
        if (!action) action = defaultAction(step, actor);
        const r = g.submitNightAction(actor.seat, action, false);
        assert.ok(r.ok, step + " seat " + actor.seat + " " +
          JSON.stringify(action) + " -> " + JSON.stringify(r));
      }
    }
    assert.notStrictEqual(g.phase, "night", "night stuck at " + g.nightStep);
  }
  /* Drive day phases. opts: {votes:{seat:target}, shot, prince,
     robot, revenge, stopAtVote} */
  function drive(opts) {
    opts = opts || {};
    let guard = 0;
    while (guard++ < 300) {
      if (g.phase === "ended" || g.phase === "night") return;
      if (g.pendingShot) {
        const seat = g.pendingShot.seat;
        const target = opts.shot !== undefined ? opts.shot
          : otherAlive(seat);
        const r = g.submitShot(seat, target, false);
        assert.ok(r.ok, "shot " + JSON.stringify(r));
        continue;
      }
      if (g.pendingPrinceChoice) {
        g.submitPrinceChoice(g.pendingPrinceChoice.seat,
          { activate: opts.prince !== false }, false);
        continue;
      }
      if (g.pendingDayChoice) {
        const pend = g.pendingDayChoice;
        if (pend.kind === "robot") {
          g.submitDayChoice(pend.seat,
            { kind: "robot", activate: !!opts.robot }, false);
        } else if (pend.kind === "revenge") {
          g.submitDayChoice(pend.seat, { kind: "revenge",
            target: opts.revenge !== undefined ? opts.revenge
              : g.botRevengeTarget(players[pend.seat - 1]) }, false);
        } else {
          g.submitDayChoice(pend.seat,
            { kind: "direction", direction: "forward" }, false);
        }
        continue;
      }
      if (g.pendingBadgeTransfer) {
        g.submitBadgeTransfer(g.pendingBadgeTransfer.fromSeat, 0, false);
        continue;
      }
      if (g.phase === "speech_direction") {
        g.submitSpeechDirection(g.sheriffSeat, "forward", false);
        continue;
      }
      if (["speech", "sheriff_speech", "sheriff_pk_speech",
          "last_words", "boom_last_words"].includes(g.phase)) {
        const cur = g.currentSpeaker();
        if (cur === null) return;
        g.speechDone(cur, false);
        continue;
      }
      if (g.phase === "vote") {
        if (opts.stopAtVote) return;
        for (const voter of g.eligibleVoters()) {
          if (g.votes[voter.seat] !== undefined) continue;
          const target = opts.votes && opts.votes[voter.seat] !== undefined
            ? opts.votes[voter.seat] : 0;
          const r = g.submitVote(voter.seat, target, false);
          assert.ok(r.ok, "vote " + voter.seat + " " + JSON.stringify(r));
        }
        continue;
      }
      return;
    }
    assert.fail("drive loop stuck phase=" + g.phase);
  }
  function voteAll(target, extra) {
    const votes = {};
    for (const p of players) if (p.alive) votes[p.seat] = target;
    return drive(Object.assign({ votes }, extra || {}));
  }
  return { g, players, events, evs, alive, night, drive, voteAll };
}

/* ================= 納尼亞 ================= */
const NARNIA = ["狼人", "狼人", "狼人", "白女巫", "預言家", "女巫",
  "獅子", "熊貓", "平民", "平民", "平民", "平民"];

test("narnia: gift faction match, shield blocks knife, gift gun shoots", () => {
  const { g, evs, alive, night, drive, voteAll } =
    fixedGame("12-narnia", NARNIA);
  g.giftStock.lion = ["無敵盾", "白貓", "獵槍"];
  g.giftStock.whiteWitch = ["毒藥", "王子", "刺客"];
  g.giftHolders[8] = [{ gift: "王子", from: "熊貓", day: 0, used: false }];
  g.bomb = null;
  // Night 1: lion shields 9, white witch poisons wolf 1 (received),
  // wolves kill 10, seer checks white witch = wolf (private).
  night({
    lion_gift: { kind: "lion_gift", gift: "無敵盾", target: 9 },
    white_witch_gift: { kind: "white_witch_gift", gift: "毒藥", target: 1 },
    wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 4 },
  });
  assert.ok(!alive(10));
  const seerEv = evs("seer_result");
  assert.strictEqual(seerEv.length, 1);
  assert.strictEqual(seerEv[0].only, 5);
  assert.strictEqual(seerEv[0].ev.isWolf, true);
  assert.ok(g.giftItemOf(1, "毒藥"), "wolf received poison");
  // White witch knows wolves, wolves do not know her.
  assert.deepStrictEqual(g.actionFlagsFor(4).knownWolves, [1, 2, 3]);
  assert.strictEqual(g.wolfTeammates(1).includes(4), false);
  assert.strictEqual(g.wolfTeammates(4), null);
  drive({ stopAtVote: true });
  voteAll(11);
  assert.ok(!alive(11));
  // Night 2: shield active on 9, wolves knife 9 -> blocked.
  night({
    lion_gift: { kind: "lion_gift", gift: "白貓", target: 12 },
    white_witch_gift: { kind: "white_witch_gift", gift: "王子", target: 2 },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 1 },
    narnia_poison: (seat) => seat === 1
      ? { kind: "narnia_poison", target: 12 } : undefined,
  });
  assert.ok(alive(9), "shield blocked knife");
  // 12 got white cat from lion + poisoned by wolf 1: cat delays.
  assert.ok(alive(12), "white cat delayed poison death");
  drive({ stopAtVote: true });
  voteAll(0); // no exile; cat expires after the vote
  assert.ok(!alive(12), "cat death after exile vote");
  // Night 3: lion gives gun to witch 6 (9 already received shield),
  // wolves kill 6, deferred shot -> 1.
  night({
    lion_gift: { kind: "lion_gift", gift: "獵槍", target: 6 },
    white_witch_gift: { kind: "white_witch_gift", gift: "刺客", target: 3 },
    wolves: { kind: "wolf_kill", target: 6 },
    seer: { kind: "seer_check", target: 2 },
  });
  drive({ shot: 1, stopAtVote: true });
  assert.ok(!alive(6) && !alive(1), "gift gun shot wolf 1");
});

test("narnia: wrong-faction gift consumed silently, panda cat, boom kills", () => {
  const { g, alive, night, drive, voteAll } =
    fixedGame("12-narnia", NARNIA);
  g.giftStock.lion = ["獵槍", "白貓", "王子"];
  g.giftStock.whiteWitch = ["白貓", "毒藥", "刺客"];
  // Panda holds white cat from the start.
  g.giftHolders[8] = [{ gift: "白貓", from: "熊貓", day: 0, used: false }];
  g.bomb = null;
  night({
    // Lion gifts a wolf: consumed, wolf receives nothing.
    lion_gift: { kind: "lion_gift", gift: "獵槍", target: 1 },
    // White witch gives cat to wolf 2.
    white_witch_gift: { kind: "white_witch_gift", gift: "白貓", target: 2 },
    wolves: { kind: "wolf_kill", target: 8 },
    seer: { kind: "seer_check", target: 9 },
  });
  assert.strictEqual(g.giftItemOf(1, "獵槍"), null);
  assert.strictEqual(g.giftStock.lion.length, 2);
  assert.ok(alive(8), "panda cat delayed");
  drive({ stopAtVote: true });
  // Wolf 2 booms holding a cat: boom death is immediate (N4).
  const r = g.submitWolfBoom(2, 0, false);
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok(!alive(2), "boom not delayed by cat");
  drive({});
  night({
    wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 1 },
  });
  drive({ stopAtVote: true });
  voteAll(0);
  assert.ok(!alive(8), "panda cat expired after next exile vote");
});

test("narnia: prince gift reversal cancels assassin mark (N5/N6)", () => {
  const { g, alive, night, drive } = fixedGame("12-narnia", NARNIA);
  g.giftStock.lion = ["刺客", "白貓", "獵槍"];
  g.giftStock.whiteWitch = ["毒藥", "王子", "無敵盾"];
  g.giftHolders[8] = [{ gift: "王子", from: "熊貓", day: 0, used: false }];
  g.bomb = null;
  night({
    lion_gift: { kind: "lion_gift", gift: "刺客", target: 9 },
    white_witch_gift: { kind: "white_witch_gift", gift: "毒藥", target: 1 },
    wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 9 },
  });
  drive({ stopAtVote: true });
  // 9 uniquely votes 12; everyone else votes panda 8 (prince).
  const votes = {};
  for (const p of g.players) if (p.alive) votes[p.seat] = 8;
  votes[9] = 12;
  votes[8] = 0;
  drive({ votes, prince: true, stopAtVote: true });
  assert.strictEqual(g.phase, "vote", "revote after prince reversal");
  assert.ok(alive(8));
  assert.strictEqual(g.assassinMarks.length, 0, "assassin mark cancelled");
  assert.ok(g.giftItemOf(9, "刺客"), "assassin item restored/unused");
  const votes2 = {};
  for (const p of g.players) if (p.alive) votes2[p.seat] = 11;
  drive({ votes: votes2 });
  assert.ok(!alive(11));
});

test("narnia: bomb passes one hand per night, third hand detonates (N2)", () => {
  const { g, alive, night, drive, voteAll } =
    fixedGame("12-narnia", NARNIA);
  g.giftHolders[8] = [{ gift: "炸彈", from: "熊貓", day: 0, used: false }];
  g.bomb = { holder: 8, stage: 1, chain: [8], receivedDay: 0 };
  night({
    bomb_pass: { kind: "bomb_pass", target: 9 },
    wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 9 },
  });
  assert.strictEqual(g.bomb.holder, 9);
  assert.strictEqual(g.bomb.stage, 2);
  assert.ok(alive(9));
  drive({ stopAtVote: true });
  voteAll(11);
  night({
    bomb_pass: { kind: "bomb_pass", target: 12 },
    wolves: { kind: "wolf_kill", target: 5 },
    witch: { kind: "witch", save: true },
    seer: { kind: "seer_check", target: 1 },
  });
  assert.ok(!alive(12), "third hand detonated");
  assert.strictEqual(g.bomb, null);
});

/* ================= 超級黑商 ================= */
const TRADER = ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫", "守衛",
  "超級黑商", "平民", "平民", "平民", "平民"];
// seats: 1-3 wolf 4 wolfking 5 seer 6 witch 7 guard 8 trader 9-12 villager

test("supertrader: all-good recipients -> joins wolves (S3), god pit (S1)", () => {
  const { g, evs, alive, night, drive, voteAll } =
    fixedGame("12-supertrader", TRADER);
  night({
    super_trader: { kind: "super_trader_gifts", check: 5, poison: 6, gun: 9 },
    guard: { kind: "guard", target: 7 },
    wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 11 },
  });
  // Recipients notified privately, trader identity not revealed (S5).
  const recv = evs("trader_gift_received");
  assert.strictEqual(recv.length, 3);
  assert.ok(recv.every((e) => e.only !== 8 && !e.ev.fromSeat));
  assert.strictEqual(g.pitOf(g.bySeat(8)), "god", "god pit (S1/S2)");
  drive({ stopAtVote: true });
  voteAll(0);
  // Faction is decided when night 2 begins (S6).
  assert.strictEqual(g.traderFaction, "wolf", "all good -> joins wolves");
  assert.ok(g.wolfTeammates(8).includes(1), "trader sees pack");
  assert.ok(g.wolfTeammates(1).includes(8), "pack sees trader");
  assert.ok(g.knifeWolves().some((p) => p.seat === 8), "trader has knife");
  assert.strictEqual(g.pitOf(g.bySeat(8)), "god", "god pit even in wolf team");
  const res = evs("super_trader_result").filter((e) => e.ev.faction);
  assert.strictEqual(res.length, 1);
  assert.strictEqual(res[0].only, 8);
  assert.ok(!("recipients" in res[0].ev), "faction only, no who (S6)");
  // Night 2: check gift reveals trader's true role to seer only.
  night({
    guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 11 },
    seer: { kind: "seer_check", target: 1 },
    trader_gift_use: (seat) => seat === 5
      ? { kind: "trader_gift_use", target: 8 }
      : { kind: "trader_gift_use", target: null },
  });
  assert.ok(!alive(11));
  const chk = evs("trader_check_result");
  assert.strictEqual(chk.length, 1);
  assert.strictEqual(chk[0].only, 5);
  assert.strictEqual(chk[0].ev.role, "超級黑商");
});

test("supertrader: gun to wolfking -> stays good, alien kill choice (S4B)", () => {
  for (const activate of [true, false]) {
    const { g, alive, night, drive } = fixedGame("12-supertrader", TRADER);
    night({
      super_trader: { kind: "super_trader_gifts", check: 5, poison: 6, gun: 4 },
      guard: { kind: "guard", target: 7 },
      wolves: { kind: "wolf_kill", target: 9 },
      seer: { kind: "seer_check", target: 10 },
    });
    drive({ stopAtVote: true });
    // Wolfking uniquely votes 10; others exile 11.
    const votes = {};
    for (const p of g.players) if (p.alive) votes[p.seat] = 11;
    votes[4] = 10;
    drive({ votes });
    assert.ok(!alive(11));
    assert.strictEqual(g.assassinMarks.length, 1);
    assert.strictEqual(g.assassinMarks[0].source, "異形票");
    assert.strictEqual(g.assassinMarks[0].target, 10);
    assert.strictEqual(g.traderFaction, "good", "wolf recipient -> stays good");
    assert.strictEqual(g.effectiveFaction(g.bySeat(8)), "good");
    assert.strictEqual(g.wolfTeammates(8), null);
    night({
      guard: { kind: "guard", target: 5 },
      wolves: { kind: "wolf_kill", target: 12 },
      seer: { kind: "seer_check", target: 1 },
      alien_kill: { kind: "alien_kill", activate },
    });
    assert.strictEqual(alive(10), !activate,
      activate ? "alien kill fired by choice" : "declined, mark expired");
    assert.strictEqual(g.assassinMarks.length, 0);
  }
});

/* ================= 尋秦記 ================= */
const QIN = ["狼人", "狼人", "夢魘", "秦始皇", "預言家", "女巫",
  "攝夢人", "項少龍", "平民", "平民", "平民", "平民"];
// 1,2 wolf 3 nightmare 4 qin 5 seer 6 witch 7 dreamer 8 xiang 9-12 villager

test("qin: burn saved by xiang travel loses skill (Q1/Q7), history check+swap", () => {
  const { g, evs, alive, night, drive, voteAll } = fixedGame("12-qin", QIN);
  night({
    nightmare: { kind: "nightmare_fear", target: 9 },
    qin: { kind: "qin_action", action: "terracotta", target: 4 },
    wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 1 },
    dreamer: { kind: "dream", target: 11 },
    xiang: { kind: "xiang_action", action: "history", target: 4,
      targets: [11, 12] },
  });
  const xr = evs("xiang_result");
  assert.strictEqual(xr[0].only, 8);
  assert.strictEqual(xr[0].ev.role, "秦始皇");
  assert.ok(!alive(10));
  drive({ stopAtVote: true });
  voteAll(9);
  // Night 2: Qin burns seer 5; Xiang travel saves 5.
  let predicted = null;
  night({
    nightmare: { kind: "nightmare_fear", target: 12 },
    qin: { kind: "qin_action", action: "burn", target: 5 },
    wolves: { kind: "wolf_kill", target: 11 },
    seer: { kind: "seer_check", target: 2 },
    dreamer: { kind: "dream", target: 12 },
    xiang: (seat, gg) => {
      predicted = gg.xiangPredictedDeaths();
      return { kind: "xiang_action", action: "travel", target: 5 };
    },
  });
  assert.ok(predicted.includes(5) && predicted.includes(11),
    "predicted deaths " + predicted);
  assert.ok(alive(5), "xiang saved burn target");
  assert.ok(!alive(11));
  assert.strictEqual(g.skillLost[5], true, "seer skill lost (Q1)");
  drive({ stopAtVote: true });
  voteAll(0);
  // Night 3: no seer step anymore.
  assert.ok(!g.nightSteps().includes("seer"));
});

test("qin: burn wolf speaks but cannot vote, dies before vote (Q2/Q2b)", () => {
  const { g, alive, night, drive } = fixedGame("12-qin", QIN);
  night({
    nightmare: { kind: "nightmare_fear", target: 9 },
    qin: { kind: "qin_action", action: "burn", target: 1 },
    wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 4 },
    dreamer: { kind: "dream", target: 11 },
    xiang: { kind: "xiang_action", action: "history", target: 3,
      targets: [11, 12] },
  });
  assert.ok(alive(1), "burn wolf alive at dawn");
  // Seer checks Qin = wolf.
  const seerEv = g.log && null;
  void seerEv;
  drive({ stopAtVote: true });
  assert.strictEqual(g.phase, "vote");
  assert.ok(!alive(1), "burn wolf died before vote");
  assert.ok(!g.eligibleVoters().some((p) => p.seat === 1));
});

test("qin: terracotta self exile-immune (Q3), non-wolf target fails silently (Q4)", () => {
  const a = fixedGame("12-qin", QIN);
  a.night({
    nightmare: { kind: "nightmare_fear", target: 9 },
    qin: { kind: "qin_action", action: "terracotta", target: 4 },
    wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 1 },
    dreamer: { kind: "dream", target: 11 },
    xiang: { kind: "xiang_action", action: null, target: null },
  });
  a.drive({ stopAtVote: true });
  a.voteAll(4);
  assert.ok(a.alive(4), "terracotta exile immune");
  const vr = a.evs("vote_result").pop();
  assert.strictEqual(vr.ev.terracottaSaved, 4);

  const b = fixedGame("12-qin", QIN);
  b.night({
    nightmare: { kind: "nightmare_fear", target: 10 },
    qin: { kind: "qin_action", action: "terracotta", target: 9 },
    wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 1 },
    dreamer: { kind: "dream", target: 11 },
    xiang: { kind: "xiang_action", action: null, target: null },
  });
  assert.strictEqual(b.g.terracottaImmune, null);
  assert.strictEqual(b.evs("terracotta_result").length, 0);
  b.drive({ stopAtVote: true });
  b.voteAll(9);
  assert.ok(!b.alive(9), "non-wolf terracotta target not protected");
});

test("qin: xiang gun kills qin -> independent win (Q5/Q6); poison immune", () => {
  const { g, alive, night, drive } = fixedGame("12-qin", QIN);
  night({
    nightmare: { kind: "nightmare_fear", target: 9 },
    qin: { kind: "qin_action", action: "terracotta", target: 4 },
    wolves: { kind: "wolf_kill", target: 8 },
    witch: { kind: "witch", poison: 4 },
    seer: { kind: "seer_check", target: 1 },
    dreamer: { kind: "dream", target: 11 },
    xiang: { kind: "xiang_action", action: null, target: null },
  });
  assert.ok(alive(4), "qin poison immune");
  assert.ok(!alive(8), "xiang knifed");
  drive({ shot: 4 });
  assert.strictEqual(g.phase, "ended");
  assert.strictEqual(g.winner, "xiang");
  assert.deepStrictEqual(g.winnerSeats("xiang"), [8]);
});

/* ================= 丘比特 ================= */
const CUPID = ["狼人", "狼人", "狼人", "預言家", "女巫", "獵人",
  "丘比特", "平民", "平民", "平民"];
// 1-3 wolf 4 seer 5 witch 6 hunter 7 cupid 8-10 villager

test("cupid: mixed lovers third blocks good win,殉情, solo knife (C1-C3/C7)", () => {
  const { g, evs, alive, night, drive, voteAll } =
    fixedGame("10-cupids", CUPID);
  night({
    cupid: { kind: "cupid_lovers", targets: [1, 8] },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 1 },
  });
  assert.strictEqual(g.cupidFaction, "third");
  assert.strictEqual(g.pitOf(g.bySeat(7)), null);
  // Lovers notified each other only; cupid not revealed to them.
  const loverEv = evs("lover_result");
  assert.deepStrictEqual(loverEv.map((e) => e.only).sort(), [1, 8]);
  // Seer checks third lover = gold water.
  assert.strictEqual(evs("seer_result")[0].ev.isWolf, false);
  drive({ stopAtVote: true });
  voteAll(2);
  night({
    wolves: { kind: "wolf_kill", target: 6 },
    seer: { kind: "seer_check", target: 3 },
  });
  drive({ stopAtVote: true, shot: 0 });
  voteAll(3);
  // All pack wolves dead but third lovers alive: no good win.
  assert.notStrictEqual(g.phase, "ended");
  assert.strictEqual(g.winnerNow(), null);
  night({
    seer: { kind: "seer_check", target: 7 },
  });
  drive({ stopAtVote: true });
  voteAll(8); // exile good lover -> wolf lover殉情
  assert.ok(!alive(8) && !alive(1), "lover殉情");
  assert.notStrictEqual(g.phase, "ended", "cupid solo still blocks");
  // Cupid solo knife tonight.
  assert.ok(g.nightSteps().includes("cupid_knife"));
  night({
    cupid_knife: { kind: "cupid_knife", target: 4 },
    seer: { kind: "seer_check", target: 5 },
  });
  assert.ok(!alive(4), "cupid solo knife");
});

test("cupid: exiled hunter lover shoots before殉情 (C6)", () => {
  const { g, alive, night, drive, voteAll } =
    fixedGame("10-cupids", CUPID);
  night({
    cupid: { kind: "cupid_lovers", targets: [6, 8] },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 1 },
  });
  assert.strictEqual(g.cupidFaction, "good");
  drive({ stopAtVote: true });
  voteAll(6, { shot: 1 });
  assert.ok(!alive(6) && !alive(1) && !alive(8),
    "hunter shot wolf, partner殉情");
});

test("cupid: third party may run for sheriff (G3)", () => {
  const { g, night, drive } = fixedGame("10-cupids", CUPID,
    { sheriff: true });
  night({
    cupid: { kind: "cupid_lovers", targets: [1, 8] },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 2 },
  });
  assert.strictEqual(g.phase, "sheriff_signup");
  for (const seat of g._electionEligible) {
    g.submitSheriffSignup(seat, seat === 7, false);
  }
  drive({ stopAtVote: true });
  assert.strictEqual(g.sheriffSeat, 7);
});

/* ================= 綠野仙蹤 ================= */
const OZ = ["狼人", "狼人", "壞女巫", "預言家", "女巫", "桃樂斯",
  "平民", "平民", "平民", "白牌", "白牌", "白牌"];
// 1,2 wolf 3 badwitch 4 seer 5 witch 6 dorothy 7-9 villager 10-12 white

test("oz: check->convert same night, form same night, scarecrow/lion (O1/O5/O9)", () => {
  const { g, evs, alive, night, drive, voteAll } = fixedGame("12-oz", OZ);
  night({
    oz_check: (seat) => seat === 6
      ? { kind: "oz_check", targets: [10, 11, 1] }
      : { kind: "oz_check", targets: [12, 2, 4] },
    oz_convert: (seat) => seat === 6
      ? { kind: "oz_convert", target: 10 }
      : { kind: "oz_convert", target: 12 },
    white_form: (seat) => seat === 10
      ? { kind: "white_form", form: "稻草人" }
      : { kind: "white_form", form: "獅子" },
    white_guard: { kind: "white_guard", targets: [10, 4] },
    wolves: { kind: "wolf_kill", target: 4 },
    seer: { kind: "seer_check", target: 3 },
    white_hunt: { kind: "white_hunt", target: 7 },
  });
  assert.strictEqual(g.whiteCards[10].faction, "good");
  assert.strictEqual(g.pitOf(g.bySeat(10)), "god");
  assert.strictEqual(g.whiteCards[12].faction, "wolf");
  assert.ok(alive(4), "scarecrow guarded seer");
  assert.ok(!alive(7), "lion form hunted异阵营");
  const chk = evs("oz_check_result").find((e) => e.only === 6);
  assert.strictEqual(chk.ev.results[10], true);
  assert.strictEqual(chk.ev.results[1], false);
  // Knife tier: small wolves hold knife, bad witch does not (O7).
  assert.deepStrictEqual(g.knifeWolves().map((p) => p.seat), [1, 2]);
  assert.strictEqual(g.canBoom(g.bySeat(3)), false);
  drive({ stopAtVote: true });
  voteAll(1);
  night({
    white_guard: { kind: "white_guard", targets: [10] },
    wolves: { kind: "wolf_kill", target: 8 },
    seer: { kind: "seer_check", target: 2 },
    white_hunt: { kind: "white_hunt", target: null },
  });
  drive({ stopAtVote: true });
  voteAll(2);
  // Tier 2 now: bad witch holds knife and may boom.
  assert.ok(g.knifeWolves().some((p) => p.seat === 3));
  assert.strictEqual(g.canBoom(g.bySeat(3)), true);
});

test("oz: double-convert clash kills white, both skills spent (O3); auto rules (O4)", () => {
  const a = fixedGame("12-oz", OZ);
  a.night({
    oz_check: (seat) => seat === 6
      ? { kind: "oz_check", targets: [10, 11, 1] }
      : { kind: "oz_check", targets: [10, 2, 4] },
    oz_convert: () => ({ kind: "oz_convert", target: 10 }),
    wolves: { kind: "wolf_kill", target: 7 },
    seer: { kind: "seer_check", target: 1 },
  });
  assert.ok(!a.alive(10), "clash white died");
  assert.strictEqual(a.g.ozUsed.dorothy, true);
  assert.strictEqual(a.g.ozUsed.badWitch, true);
  a.drive({ stopAtVote: true });
  a.voteAll(8);
  a.night({
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 2 },
  });
  // 0 converted -> remaining whites die at auto-convert.
  assert.ok(!a.alive(11) && !a.alive(12), "auto: 0 chosen, whites die");

  const b = fixedGame("12-oz", OZ);
  b.night({
    oz_check: (seat) => seat === 6
      ? { kind: "oz_check", targets: [10, 11, 1] }
      : { kind: "oz_check", targets: [12, 2, 4] },
    oz_convert: (seat) => seat === 6
      ? { kind: "oz_convert", target: 10 }
      : { kind: "oz_convert", target: null },
    white_form: { kind: "white_form", form: "機械人" },
    wolves: { kind: "wolf_kill", target: 7 },
    seer: { kind: "seer_check", target: 1 },
  });
  b.drive({ stopAtVote: true });
  b.voteAll(8);
  b.night({
    oz_check: { kind: "oz_check", targets: [11, 12, 1] },
    oz_convert: { kind: "oz_convert", target: null },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 2 },
  });
  // 1 converted -> rest random one wolf, one villager.
  const factions = [b.g.whiteCards[11].faction,
    b.g.whiteCards[12].faction].sort();
  assert.deepStrictEqual(factions, ["good", "wolf"]);
  assert.strictEqual(b.g.whiteCards[11].auto, true);
});

test("oz: robot detonation is holder's choice, dies with voters (O6C)", () => {
  const { g, alive, night, drive } = fixedGame("12-oz", OZ);
  night({
    oz_check: (seat) => seat === 6
      ? { kind: "oz_check", targets: [10, 11, 1] }
      : { kind: "oz_check", targets: [12, 2, 4] },
    oz_convert: (seat) => seat === 6
      ? { kind: "oz_convert", target: 10 }
      : { kind: "oz_convert", target: null },
    white_form: { kind: "white_form", form: "機械人" },
    wolves: { kind: "wolf_kill", target: 7 },
    seer: { kind: "seer_check", target: 1 },
  });
  drive({ stopAtVote: true });
  const votes = {};
  for (const p of g.players) if (p.alive) votes[p.seat] = 8;
  votes[1] = 10;
  votes[2] = 10;
  drive({ votes, robot: true });
  assert.ok(!alive(8), "exiled villager");
  assert.ok(!alive(1) && !alive(2), "robot voters detonated");
  assert.ok(!alive(10), "robot dies too");
});

/* ================= 鬼魅新娘 ================= */
const BRIDE = ["狼人", "狼人", "狼王", "預言家", "女巫", "守衛",
  "獵人", "平民", "平民", "平民", "平民", "鬼魅新娘"];
// 1,2 wolf 3 wolfking 4 seer 5 witch 6 guard 7 hunter 8-11 villager 12 bride

test("bride: trio third, gold check, blocks good win, knife guardable (B1/B5/B6)", () => {
  const { g, evs, alive, night, drive, voteAll } =
    fixedGame("12-bride", BRIDE);
  // Groom = hunter 7, witness = villager 8 (trio leaves both pits).
  night({
    bride: { kind: "bride_choose", groom: 7, witness: 8 },
    guard: { kind: "guard", target: 4 },
    wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 12 },
  });
  assert.strictEqual(evs("seer_result")[0].ev.isWolf, false);
  // Trio all notified (B3B witness included).
  assert.deepStrictEqual(evs("bride_result").map((e) => e.only)
    .sort((a, b) => a - b), [7, 8, 12]);
  assert.strictEqual(g.pitOf(g.bySeat(7)), null);
  assert.strictEqual(g.pitOf(g.bySeat(8)), null);
  drive({ stopAtVote: true });
  voteAll(1);
  night({
    guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 11 },
    seer: { kind: "seer_check", target: 7 },
  });
  assert.strictEqual(evs("seer_result").pop().ev.isWolf, false,
    "groom gold water");
  drive({ stopAtVote: true });
  voteAll(2);
  night({
    guard: { kind: "guard", target: 6 },
    wolves: { kind: "wolf_kill", target: 4 },
    seer: { kind: "seer_check", target: 3 },
  });
  drive({ stopAtVote: true, shot: 0 });
  voteAll(3, { shot: 0 });
  // Wolves dead, trio alive: good has not won (B1).
  assert.notStrictEqual(g.phase, "ended");
  // Trio knife tonight, guard blocks it (B5).
  night({
    guard: { kind: "guard", target: 5 },
    bride_knife: { kind: "bride_knife", target: 5 },
  });
  assert.ok(alive(5), "guard blocked trio knife");
  drive({ stopAtVote: true });
  voteAll(7, { shot: 0 }); // exile groom -> bride殉情, witness remains
  assert.ok(!alive(7) && !alive(12) && alive(8));
  assert.notStrictEqual(g.phase, "ended");
  night({
    guard: { kind: "guard", target: 6 },
    bride_knife: { kind: "bride_knife", target: 5 },
  });
  assert.ok(!alive(5), "witness knife after couple殉情");
  drive({ stopAtVote: true });
  voteAll(8);
  assert.strictEqual(g.phase, "ended");
  assert.strictEqual(g.winner, "good");
});

test("bride: wolf屠邊 wins despite trio alive (B2)", () => {
  const { g, night, drive, voteAll } = fixedGame("12-bride", BRIDE);
  night({
    bride: { kind: "bride_choose", groom: 8, witness: 9 },
    guard: { kind: "guard", target: 4 },
    wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 1 },
  });
  drive({ stopAtVote: true });
  voteAll(11); // villagers left: none in pit (8,9 trio, 10,11 dead)
  assert.strictEqual(g.phase, "ended");
  assert.strictEqual(g.winner, "wolf");
});

/* ================= 影子復仇者 ================= */
const SHADOW = ["狼人", "狼人", "狼人", "預言家", "女巫", "守衛",
  "平民", "平民", "平民", "影子", "復仇者", "混子"];
// 1-3 wolf 4 seer 5 witch 6 guard 7-9 villager 10 shadow 11 revenge 12 hybrid

test("shadow: wolf master inherit knife+pack, revenge helps good god pit (H1-H5)", () => {
  const { g, evs, alive, night, drive, voteAll } =
    fixedGame("12-shadow", SHADOW);
  night({
    shadow_master: { kind: "shadow_master", target: 1 },
    hybrid: { kind: "hybrid_model", target: 4 },
    guard: { kind: "guard", target: 4 },
    wolves: { kind: "wolf_kill", target: 7 },
    seer: { kind: "seer_check", target: 10 },
  });
  assert.strictEqual(evs("seer_result")[0].ev.isWolf, false,
    "untransformed shadow gold");
  assert.strictEqual(g.revengeFaction, "good");
  assert.strictEqual(g.pitOf(g.bySeat(11)), "god");
  assert.strictEqual(g.pitOf(g.bySeat(10)), null, "H3 no pit");
  drive({ stopAtVote: true });
  voteAll(1);
  // Night 2: shadow inherited wolf, in pack and knife pool.
  assert.strictEqual(g.shadowInherited, true);
  assert.ok(g.wolfTeammates(10).includes(2));
  assert.ok(g.knifeWolves().some((p) => p.seat === 10));
  night({
    guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 8 },
    seer: { kind: "seer_check", target: 11 },
  });
  assert.strictEqual(evs("seer_result").pop().ev.isWolf, false,
    "revenge gold water");
  assert.ok(!alive(8));
});

test("shadow: revenge helps wolves, no pit, assassinate opposite (H1/H6)", () => {
  const { g, alive, night, drive, voteAll } =
    fixedGame("12-shadow", SHADOW);
  night({
    shadow_master: { kind: "shadow_master", target: 4 },
    hybrid: { kind: "hybrid_model", target: 7 },
    guard: { kind: "guard", target: 4 },
    wolves: { kind: "wolf_kill", target: 7 },
    seer: { kind: "seer_check", target: 11 },
  });
  assert.strictEqual(g.revengeFaction, "wolf");
  assert.strictEqual(g.pitOf(g.bySeat(11)), null);
  assert.strictEqual(g.countingWolf(g.bySeat(11)), false);
  drive({ stopAtVote: true });
  voteAll(11, { revenge: 8 });
  assert.ok(!alive(11) && !alive(8), "revenge assassinated good villager");
});

test("shadow: revenge刺中未變身影子 solo win (H6)", () => {
  const { g, night, drive, voteAll } = fixedGame("12-shadow", SHADOW);
  night({
    shadow_master: { kind: "shadow_master", target: 4 },
    hybrid: { kind: "hybrid_model", target: 7 },
    guard: { kind: "guard", target: 4 },
    wolves: { kind: "wolf_kill", target: 7 },
    seer: { kind: "seer_check", target: 1 },
  });
  drive({ stopAtVote: true });
  voteAll(11, { revenge: 10 });
  assert.strictEqual(g.phase, "ended");
  assert.strictEqual(g.winner, "revenge");
});

test("shadow: pair co-knife bypasses guard, third faction (H7)", () => {
  const { g, alive, night } = fixedGame("12-shadow", SHADOW);
  night({
    shadow_master: { kind: "shadow_master", target: 11 },
    hybrid: { kind: "hybrid_model", target: 7 },
    guard: { kind: "guard", target: 4 },
    wolves: { kind: "wolf_kill", target: 7 },
    seer: { kind: "seer_check", target: 10 },
    shadow_knife: { kind: "shadow_knife", target: 4 },
  });
  assert.strictEqual(g.effectiveFaction(g.bySeat(10)), "third");
  assert.strictEqual(g.effectiveFaction(g.bySeat(11)), "third");
  assert.ok(!alive(4), "co-knife bypassed guard");
  assert.ok(!alive(7));
});

test("shadow: hybrid mutual selection both good no pit, revenge helps wolf (H8)", () => {
  const { g, night } = fixedGame("12-shadow", SHADOW);
  night({
    shadow_master: { kind: "shadow_master", target: 12 },
    hybrid: { kind: "hybrid_model", target: 10 },
    guard: { kind: "guard", target: 4 },
    wolves: { kind: "wolf_kill", target: 7 },
    seer: { kind: "seer_check", target: 1 },
  });
  assert.strictEqual(g.effectiveFaction(g.bySeat(10)), "good");
  assert.strictEqual(g.effectiveFaction(g.bySeat(12)), "good");
  assert.strictEqual(g.pitOf(g.bySeat(10)), null);
  assert.strictEqual(g.pitOf(g.bySeat(12)), null);
  assert.strictEqual(g.revengeFaction, "wolf");
});

/* ================= 殭屍 ================= */
const ZOMBIE = ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫",
  "守衛", "獵人", "平民", "平民", "平民", "殭屍"];
// 1-3 wolf 4 wolfking 5 seer 6 witch 7 guard 8 hunter 9-11 villager 12 zombie

test("zombie: infection win immediate, gold check, villager pit (Z3/Z6)", () => {
  const { g, evs, night } = fixedGame("12-zombie", ZOMBIE);
  // Pre-infect everyone except 9 (directed state), infect 9 tonight.
  for (const p of g.players) {
    if (p.seat !== 12 && p.seat !== 9) g.infected[p.seat] = 0;
  }
  night({
    guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 12 },
    zombie_infect: { kind: "zombie_infect", targets: [9] },
  });
  assert.strictEqual(evs("seer_result")[0].ev.isWolf, false);
  assert.strictEqual(g.pitOf(g.bySeat(12)), "villager");
  assert.strictEqual(g.phase, "ended");
  assert.strictEqual(g.winner, "zombie");
  assert.deepStrictEqual(g.winnerSeats("zombie"), [12]);
});

test("zombie: knife屠邊 settles before infection same night (G1C)", () => {
  const { g, night, drive, voteAll } = fixedGame("12-zombie", ZOMBIE);
  // Only seer left in god pit; everyone infected except seer.
  for (const seat of [6, 7, 8]) g.bySeat(seat).alive = false;
  g.nextNightStep(); // guard seat was pre-killed for the directed state
  for (const p of g.players) {
    if (p.seat !== 12 && p.seat !== 5) g.infected[p.seat] = 0;
  }
  night({
    wolves: { kind: "wolf_kill", target: 5 },
    seer: { kind: "seer_check", target: 1 },
    zombie_infect: { kind: "zombie_infect", targets: [5] },
  });
  drive({ stopAtVote: true });
  assert.strictEqual(g.winner, "wolf",
    "knife death settled before infection completed");
  void voteAll;
});

test("zombie: wolves dead but zombie alive blocks good win (Z4)", () => {
  const { g, alive, night, drive, voteAll } =
    fixedGame("12-zombie", ZOMBIE);
  night({
    guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 1 },
    zombie_infect: { kind: "zombie_infect", targets: [10] },
  });
  drive({ stopAtVote: true });
  voteAll(1);
  night({
    guard: { kind: "guard", target: 6 },
    wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 2 },
    zombie_infect: { kind: "zombie_infect", targets: [5] },
  });
  drive({ stopAtVote: true });
  voteAll(2);
  night({
    guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 11 },
    seer: { kind: "seer_check", target: 3 },
    zombie_infect: { kind: "zombie_infect", targets: [7] },
  });
  drive({ stopAtVote: true });
  voteAll(3);
  night({
    guard: { kind: "guard", target: 6 },
    wolves: { kind: "wolf_kill", target: 5 },
    witch: { kind: "witch", save: true },
    zombie_infect: { kind: "zombie_infect", targets: [] },
  });
  drive({ stopAtVote: true });
  voteAll(4, { shot: 0 });
  assert.ok(alive(12));
  assert.notStrictEqual(g.phase, "ended",
    "zombie alive blocks good win");
  night({
    guard: { kind: "guard", target: 5 },
    zombie_infect: { kind: "zombie_infect", targets: [] },
  });
  drive({ stopAtVote: true });
  voteAll(12);
  assert.strictEqual(g.phase, "ended");
  assert.strictEqual(g.winner, "good");
});
