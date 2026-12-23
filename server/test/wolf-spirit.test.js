"use strict";
/* HK狼人殺 ninefix63 狼靈幻境 server 真人引擎測試。
   Run: node --test test/wolf-spirit.test.js (from server/)
   規則：wolf-spirit-illusion-rules.md 平衡版。附身座位係白箱設定
   （start 後、任何夜晚行動前改 wolfSpirit.possessedSeat），
   生產路徑無 test hook。 */
const test = require("node:test");
const assert = require("node:assert");
const { Game, DECKS, WOLF_SPIRIT_BOARD, sheriffEnabledFor } =
  require("../src/game-engine");

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeGame(seed, possessedRole, board) {
  const events = [];
  const players = Array.from({ length: 12 }, (_, i) => ({
    seat: i + 1, name: "P" + (i + 1), isBot: false, connected: true,
    ready: true, botTakeover: false,
  }));
  const g = new Game(board || "12-wolf-spirit", players,
    (ev, onlySeat) => events.push({ ev, onlySeat: onlySeat || null }),
    { phaseTimeoutMs: 0, rnd: mulberry32(seed || 63) });
  g.start();
  if (possessedRole && g.wolfSpirit) {
    const p = g.players.find((q) => q.role === possessedRole);
    assert.ok(p, "possessed role exists " + possessedRole);
    g.wolfSpirit.possessedSeat = p.seat;
  }
  const seatOf = (role) => {
    const p = g.players.find((q) => q.role === role);
    assert.ok(p, "role exists " + role);
    return p.seat;
  };
  const seatsOf = (role) =>
    g.players.filter((q) => q.role === role).map((q) => q.seat);
  const aliveSeatOf = (role) => {
    const p = g.players.find((q) => q.role === role && q.alive);
    return p ? p.seat : null;
  };
  return { g, events, seatOf, seatsOf, aliveSeatOf };
}

function defaultNightAction(g, step, p) {
  const villagers = g.players.filter((q) => q.alive && q.role === "平民");
  if (step === "dreamer")
    return { kind: "dream", target: (villagers[0] || {}).seat };
  if (step === "wolves") {
    if (g.isWolfSpirit() && g.day === 1)
      return { kind: "wolf_kill", target: null };
    const act = { kind: "wolf_kill", target: (villagers[0] || {}).seat };
    if (g.wolfSpiritFireExtraTonight())
      act.secondTarget = (villagers[1] || {}).seat || null;
    return act;
  }
  if (step === "poisoner") return { kind: "poisoner_poison", target: null };
  if (step === "seer") {
    const wolf = g.players.find((q) => q.alive &&
      ["冰狼王", "火狼王", "狼人"].includes(q.role));
    return { kind: "seer_check", target: wolf.seat };
  }
  return { kind: "pass", target: null };
}

/* plan(step, player, game) may return an action or undefined=default. */
function driveNight(g, plan) {
  let guard = 0;
  while (g.phase === "night" && guard++ < 30) {
    const step = g.nightStep;
    const actors = g.actorsFor(step).filter((p) => !g.pending[p.seat]);
    assert.ok(actors.length, "night actors for " + step);
    for (const p of actors) {
      if (g.phase !== "night" || g.nightStep !== step) break;
      if (g.pending[p.seat]) continue;
      const act = (plan && plan(step, p, g)) ||
        defaultNightAction(g, step, p);
      const r = g.submitNightAction(p.seat, act, false);
      assert.ok(r.ok, step + " seat " + p.seat + " " + JSON.stringify(r) +
        " act=" + JSON.stringify(act));
    }
  }
  assert.notStrictEqual(g.phase, "night", "night finished");
}

function driveTurns(g) {
  let guard = 0;
  while (["speech", "last_words", "boom_last_words"].includes(g.phase) &&
      guard++ < 40) {
    const cur = g.currentSpeaker();
    if (cur === null) break;
    const r = g.speechDone(cur, false);
    assert.ok(r.ok, "speechDone " + cur + " " + JSON.stringify(r));
  }
}

/* Speech (incl. first-night last words) -> vote exileSeat -> last words. */
function driveDayExile(g, exileSeat) {
  driveTurns(g); // last_words then speech, both end at vote
  assert.strictEqual(g.phase, "vote", "vote phase, got " + g.phase);
  for (const p of g.eligibleVoters()) {
    const r = g.submitVote(p.seat, p.seat === exileSeat ? 0 : exileSeat,
      false);
    assert.ok(r.ok, "vote " + p.seat + " " + JSON.stringify(r));
  }
  driveTurns(g); // exile last words
}

test("deck: 40 boards, wolf-spirit composition, no sheriff by default", () => {
  assert.strictEqual(Object.keys(DECKS).length, 40);
  assert.deepStrictEqual(DECKS["12-wolf-spirit"].slice().sort(),
    WOLF_SPIRIT_BOARD.deck.slice().sort());
  assert.strictEqual(WOLF_SPIRIT_BOARD.serverPlayable, true);
  assert.strictEqual(sheriffEnabledFor("12-wolf-spirit"), false);
  const { g, seatOf } = makeGame(1, "預言家");
  assert.strictEqual(g.sheriffEnabled, false);
  assert.strictEqual(g.pitOf(g.bySeat(seatOf("預言家"))), "god",
    "possessed god still counts god pit");
  assert.strictEqual(g.pitOf(g.bySeat(seatOf("毒師"))), "god");
  assert.strictEqual(g.effectiveFaction(g.bySeat(seatOf("冰狼王"))), "wolf");
  assert.strictEqual(g.effectiveFaction(g.bySeat(seatOf("火狼王"))), "wolf");
  // Pack knowledge: all 4 wolves see each other, gods see no teammates.
  const mates = g.wolfTeammates(seatOf("冰狼王"));
  assert.strictEqual(mates.length, 4);
  assert.strictEqual(g.wolfTeammates(seatOf("預言家")), null);
});

test("night order dreamer->wolves->poisoner->seer; first night no knife", () => {
  const { g, events, seatOf } = makeGame(2, "騎士");
  const steps = events.filter((e) => e.ev.type === "night_step")
    .map((e) => e.ev.step);
  assert.deepStrictEqual(steps, ["dreamer"]);
  // Dreamer acts, then wolves: knife attempt rejected, pass accepted.
  driveNight(g, (step, p) => {
    if (step !== "wolves") return undefined;
    const bad = g.submitNightAction(p.seat,
      { kind: "wolf_kill", target: seatOf("平民") }, false);
    assert.strictEqual(bad.error, "wolf_spirit_first_night_no_knife");
    return { kind: "wolf_kill", target: null };
  });
  const allSteps = events.filter((e) => e.ev.type === "night_step")
    .map((e) => e.ev.step);
  assert.deepStrictEqual(allSteps,
    ["dreamer", "wolves", "poisoner", "seer"]);
  const announce = events.find((e) => e.ev.type === "day_announce");
  assert.deepStrictEqual(announce.ev.deaths, [], "first night peaceful");
  assert.strictEqual(g.players.every((p) => p.alive), true);
});

test("possessed seer gets 查唔到, normal seer gets faction", () => {
  let h = makeGame(3, "預言家");
  driveNight(h.g);
  let res = h.events.filter((e) => e.ev.type === "seer_result");
  assert.strictEqual(res.length, 1);
  assert.strictEqual(res[0].ev.isWolf, null);
  assert.strictEqual(res[0].ev.unknown, true);
  assert.strictEqual(res[0].ev.text, "查唔到");
  assert.strictEqual(res[0].onlySeat, h.seatOf("預言家"));

  h = makeGame(3, "騎士");
  driveNight(h.g);
  res = h.events.filter((e) => e.ev.type === "seer_result");
  assert.strictEqual(res[0].ev.isWolf, true, "checked a wolf night 1");
});

test("possessed poisoner: no death, bottle spent, dawn hint", () => {
  const { g, events, seatsOf } = makeGame(4, "毒師");
  const victim = seatsOf("平民")[0];
  driveNight(g, (step) => step === "poisoner"
    ? { kind: "poisoner_poison", target: victim } : undefined);
  assert.strictEqual(g.bySeat(victim).alive, true);
  assert.strictEqual(g.poisonerPoisonLeft, 0);
  const announce = events.find((e) => e.ev.type === "day_announce");
  assert.strictEqual(announce.ev.poisonHint, true);
  assert.strictEqual(announce.ev.poisonHintText,
    "昨晚有人中毒，但毒藥似乎失效了。");
});

test("normal poisoner kills; dream guard blocks poison with same hint", () => {
  let h = makeGame(5, "騎士");
  let victim = h.seatsOf("平民")[1]; // dreamer default dreams villagers[0]
  driveNight(h.g, (step) => step === "poisoner"
    ? { kind: "poisoner_poison", target: victim } : undefined);
  assert.strictEqual(h.g.bySeat(victim).alive, false, "poison kills");
  assert.strictEqual(h.g.poisonerPoisonLeft, 0);
  assert.ok(!h.events.find((e) => e.ev.type === "day_announce")
    .ev.poisonHint);

  h = makeGame(5, "騎士");
  victim = h.seatsOf("平民")[0]; // dreamer default dreams this seat
  driveNight(h.g, (step) => step === "poisoner"
    ? { kind: "poisoner_poison", target: victim } : undefined);
  assert.strictEqual(h.g.bySeat(victim).alive, true,
    "dream guard blocks poison (rules Q)");
  assert.strictEqual(h.events.find((e) => e.ev.type === "day_announce")
    .ev.poisonHint, true, "same hint, does not prove possession");
});

test("poison bottle is once per game", () => {
  const { g, seatOf, seatsOf } = makeGame(6, "騎士");
  driveNight(g, (step) => step === "poisoner"
    ? { kind: "poisoner_poison", target: seatsOf("平民")[1] } : undefined);
  driveDayExile(g, seatsOf("平民")[2]);
  assert.strictEqual(g.phase, "night");
  // Advance to poisoner step manually: dreamer, wolves default.
  let guard = 0;
  while (g.nightStep !== "poisoner" && guard++ < 10) {
    const step = g.nightStep;
    for (const p of g.actorsFor(step)) {
      if (!g.pending[p.seat])
        assert.ok(g.submitNightAction(p.seat,
          defaultNightAction(g, step, p), false).ok);
    }
  }
  const r = g.submitNightAction(seatOf("毒師"),
    { kind: "poisoner_poison", target: seatOf("冰狼王") }, false);
  assert.strictEqual(r.error, "no_poison_left");
});

test("possessed dreamer cannot protect; normal + self-dream protect", () => {
  function scenario(possessedRole, dreamSelf) {
    const h = makeGame(7, possessedRole);
    const { g, seatOf, seatsOf } = h;
    driveNight(g, (step) => step === "dreamer"
      ? { kind: "dream", target: seatOf("騎士") } : undefined);
    driveDayExile(g, seatsOf("平民")[2]); // day 1 exile a villager
    const knifeTarget = dreamSelf ? seatOf("攝夢人") : seatsOf("平民")[0];
    driveNight(g, (step) => {
      if (step === "dreamer")
        return { kind: "dream", target: knifeTarget };
      if (step === "wolves")
        return { kind: "wolf_kill", target: knifeTarget };
      return undefined;
    });
    return { g, knifeTarget };
  }
  let s = scenario("攝夢人", false);
  assert.strictEqual(s.g.bySeat(s.knifeTarget).alive, false,
    "possessed dreamer guard is void");
  s = scenario("騎士", false);
  assert.strictEqual(s.g.bySeat(s.knifeTarget).alive, true,
    "normal dreamer protects from knife");
  s = scenario("騎士", true);
  assert.strictEqual(s.g.bySeat(s.knifeTarget).alive, true,
    "dreamer may dream self on this board");
});

test("possessed knight dies duelling a wolf; normal knight kills wolf", () => {
  let h = makeGame(8, "騎士");
  driveNight(h.g);
  assert.strictEqual(h.g.phase, "speech");
  let r = h.g.submitKnightDuel(h.seatOf("騎士"), h.seatOf("冰狼王"), false);
  assert.ok(r.ok);
  assert.strictEqual(h.g.bySeat(h.seatOf("騎士")).alive, false);
  assert.strictEqual(h.g.bySeat(h.seatOf("冰狼王")).alive, true);
  assert.strictEqual(h.g.phase, "speech", "speech continues");
  assert.ok(!h.g.log.some((l) => l.text.includes("目標係好人") ||
    l.text.includes("號係好人")), "no false good certification in log");

  h = makeGame(8, "預言家");
  driveNight(h.g);
  r = h.g.submitKnightDuel(h.seatOf("騎士"), h.seatOf("冰狼王"), false);
  assert.ok(r.ok);
  assert.strictEqual(h.g.bySeat(h.seatOf("冰狼王")).alive, false);
  assert.strictEqual(h.g.phase, "night", "duel win goes to night");
  assert.strictEqual(h.g.wolfSpirit.iceSealNight, 0,
    "duel death does not trigger ice seal (exile only)");
});

test("possessed idiot does not flip; normal idiot flips out but speaks", () => {
  let h = makeGame(9, "白癡");
  driveNight(h.g);
  driveDayExile(h.g, h.seatOf("白癡"));
  assert.strictEqual(h.g.bySeat(h.seatOf("白癡")).alive, false);
  assert.strictEqual(h.g.bySeat(h.seatOf("白癡")).idiotFlipped, false);
  assert.strictEqual(h.g.phase, "night");

  h = makeGame(9, "騎士");
  driveNight(h.g);
  driveDayExile(h.g, h.seatOf("白癡"));
  const idiot = h.g.bySeat(h.seatOf("白癡"));
  assert.strictEqual(idiot.idiotFlipped, true);
  assert.strictEqual(idiot.alive, false, "flipped idiot counts out");
  driveNight(h.g); // night 2 default knife a villager
  assert.ok(h.g.speechSeats().includes(idiot.seat),
    "flipped idiot still speaks");
  assert.ok(!h.g.eligibleVoters().some((p) => p.seat === idiot.seat),
    "flipped idiot has no vote");
});

test("ice king exiled: seal seer+poisoner next night, dreamer works, boom banned", () => {
  const { g, events, seatOf, seatsOf } = makeGame(10, "騎士");
  driveNight(g, (step) => step === "dreamer"
    ? { kind: "dream", target: seatOf("騎士") } : undefined);
  driveDayExile(g, seatOf("冰狼王"));
  const flip = events.find((e) => e.ev.type === "wolf_spirit_flip");
  assert.strictEqual(flip.ev.role, "冰狼王");
  assert.strictEqual(flip.ev.effect, "ice_seal");
  assert.strictEqual(g.bySeat(seatOf("冰狼王")).alive, false,
    "ice king exits immediately");
  assert.strictEqual(g.phase, "night");
  assert.strictEqual(g.wolfSpiritSealedTonight(), true);
  const knifeTarget = seatsOf("平民")[0];
  driveNight(g, (step, p) => {
    if (step === "dreamer") return { kind: "dream", target: knifeTarget };
    if (step === "wolves") return { kind: "wolf_kill", target: knifeTarget };
    if (step === "poisoner")
      return { kind: "poisoner_poison", target: seatOf("火狼王") };
    return undefined; // seer checks a wolf but is sealed
  });
  assert.strictEqual(g.bySeat(knifeTarget).alive, true,
    "dreamer not sealed (balanced: only seer+poisoner)");
  assert.strictEqual(g.bySeat(seatOf("火狼王")).alive, true,
    "sealed poison does not kill");
  assert.strictEqual(g.poisonerPoisonLeft, 1, "sealed poison not spent");
  const seerRes = events.filter((e) => e.ev.type === "seer_result").pop();
  assert.strictEqual(seerRes.ev.isWolf, null);
  assert.strictEqual(seerRes.ev.sealed, true);
  assert.ok(!events.some((e) => e.ev.type === "day_announce" &&
    e.ev.poisonHint), "seal causes no poison hint");
  // Boom banned on the day after the seal night.
  assert.strictEqual(g.phase, "speech");
  const wolf = g.players.find((p) => p.alive && p.role === "狼人");
  assert.strictEqual(g.actionFlagsFor(wolf.seat).canWolfBoom, false);
  assert.strictEqual(g.submitWolfBoom(wolf.seat, 0, false).error,
    "wolf_spirit_boom_banned");
});

test("fire king exiled: stays, two knives, then exits; boom banned", () => {
  const { g, events, seatOf, seatsOf } = makeGame(11, "騎士");
  driveNight(g);
  driveDayExile(g, seatOf("火狼王"));
  const flip = events.find((e) => e.ev.type === "wolf_spirit_flip");
  assert.strictEqual(flip.ev.effect, "fire_extra_knife");
  assert.strictEqual(g.bySeat(seatOf("火狼王")).alive, true,
    "fire king stays one more night");
  assert.strictEqual(g.phase, "night");
  const second = seatsOf("平民")[1];
  driveNight(g, (step) => {
    if (step === "dreamer")
      return { kind: "dream", target: seatsOf("平民")[2] };
    if (step === "wolves")
      return { kind: "wolf_kill", target: seatOf("預言家"),
        secondTarget: second };
    return undefined;
  });
  assert.strictEqual(g.bySeat(seatOf("預言家")).alive, false,
    "first knife may kill a god");
  assert.strictEqual(g.bySeat(second).alive, false,
    "second knife kills a villager");
  assert.strictEqual(g.bySeat(seatOf("火狼王")).alive, false,
    "fire king exits after the knives");
  const announce = events.filter((e) => e.ev.type === "day_announce").pop();
  assert.ok(announce.ev.deaths.some((d) =>
    d.seat === seatOf("火狼王") && d.cause === "wolf_spirit_fire_exit"));
  const wolf = g.players.find((p) => p.alive && p.role === "狼人");
  assert.strictEqual(g.submitWolfBoom(wolf.seat, 0, false).error,
    "wolf_spirit_boom_banned");
});

test("fire second knife on a god silently fails (no identity leak)", () => {
  const { g, seatOf, seatsOf } = makeGame(12, "騎士");
  driveNight(g);
  driveDayExile(g, seatOf("火狼王"));
  driveNight(g, (step) => {
    if (step === "dreamer")
      return { kind: "dream", target: seatsOf("平民")[2] };
    if (step === "wolves")
      return { kind: "wolf_kill", target: seatsOf("平民")[0],
        secondTarget: seatOf("預言家") }; // accepted, must not error
    return undefined;
  });
  assert.strictEqual(g.bySeat(seatsOf("平民")[0]).alive, false);
  assert.strictEqual(g.bySeat(seatOf("預言家")).alive, true,
    "second knife cannot kill a god (balanced)");
});

test("fire second knife is blocked by dream guard", () => {
  const { g, seatOf, seatsOf } = makeGame(13, "騎士");
  driveNight(g);
  driveDayExile(g, seatOf("火狼王"));
  const second = seatsOf("平民")[1];
  driveNight(g, (step) => {
    if (step === "dreamer") return { kind: "dream", target: second };
    if (step === "wolves")
      return { kind: "wolf_kill", target: seatsOf("平民")[0],
        secondTarget: second };
    return undefined;
  });
  assert.strictEqual(g.bySeat(second).alive, true);
});

test("last wolf king exiled: no effect, good wins", () => {
  const { g, events, seatOf } = makeGame(14, "騎士");
  driveNight(g);
  // White-box: other wolves already out, ice king is the last wolf.
  for (const p of g.players)
    if (["火狼王", "狼人"].includes(p.role)) p.alive = false;
  driveDayExile(g, seatOf("冰狼王"));
  const flip = events.find((e) => e.ev.type === "wolf_spirit_flip");
  assert.strictEqual(flip.ev.effect, null);
  assert.strictEqual(g.wolfSpirit.iceSealNight, 0);
  assert.strictEqual(g.phase, "ended");
  assert.strictEqual(g.winner, "good");
});

test("ice seal + fire extra knife stack on the same night", () => {
  const { g, events, seatOf, seatsOf } = makeGame(15, "騎士");
  driveNight(g);
  driveDayExile(g, seatsOf("平民")[2]);
  // White-box stacking state (doc: settle ice first, then fire, both apply).
  g.wolfSpirit.iceSealNight = g.day;
  g.wolfSpirit.fireExtraNight = g.day;
  g.wolfSpirit.boomBanDay = g.day;
  driveNight(g, (step) => {
    if (step === "dreamer")
      return { kind: "dream", target: seatOf("騎士") };
    if (step === "wolves")
      return { kind: "wolf_kill", target: seatsOf("平民")[0],
        secondTarget: seatsOf("平民")[1] };
    if (step === "poisoner")
      return { kind: "poisoner_poison", target: seatOf("冰狼王") };
    return undefined;
  });
  assert.strictEqual(g.bySeat(seatsOf("平民")[0]).alive, false);
  assert.strictEqual(g.bySeat(seatsOf("平民")[1]).alive, false,
    "fire second knife still works under ice seal");
  assert.strictEqual(g.poisonerPoisonLeft, 1, "sealed poison unspent");
  const seerRes = events.filter((e) => e.ev.type === "seer_result").pop();
  assert.strictEqual(seerRes.ev.isWolf, null, "sealed seer unknown");
});

test("possession secrecy: no event/flag/log leak before game_over", () => {
  const { g, events, seatOf, seatsOf } = makeGame(16, "毒師");
  driveNight(g, (step) => step === "poisoner"
    ? { kind: "poisoner_poison", target: seatsOf("平民")[0] } : undefined);
  driveDayExile(g, seatOf("冰狼王"));
  driveNight(g);
  for (const { ev } of events) {
    assert.ok(!("wolfSpiritPossessedSeat" in ev) ||
      ev.type === "game_over", "no possessed seat in " + ev.type);
    assert.ok(!JSON.stringify(ev).includes("possessedSeat"),
      "no possessedSeat key in " + ev.type);
  }
  for (const p of g.players) {
    const flags = JSON.stringify(g.actionFlagsFor(p.seat));
    assert.ok(!flags.includes("possessed"), "flags leak seat " + p.seat);
    const prompt = g.promptFor(p.seat);
    if (prompt) assert.ok(!JSON.stringify(prompt).includes("possessed"));
  }
  assert.ok(!g.log.some((l) => l.text.includes("附身")),
    "public log never mentions possession");
});

test("屠邊: possessed god is the last god, wolves have not won yet", () => {
  const { g, seatOf } = makeGame(17, "預言家");
  driveNight(g);
  for (const p of g.players)
    if (["毒師", "騎士", "攝夢人", "白癡"].includes(p.role)) p.alive = false;
  assert.strictEqual(g.winnerNow(), null,
    "possessed seer still counts as god pit");
  g.bySeat(seatOf("預言家")).alive = false;
  assert.strictEqual(g.winnerNow(), "wolf");
});

function botGame(board, seed) {
  const events = [];
  const size = DECKS[board].length;
  const players = Array.from({ length: size }, (_, i) => ({
    seat: i + 1, name: "B" + (i + 1), isBot: true, connected: true,
    ready: true, botTakeover: false,
  }));
  const g = new Game(board, players,
    (ev, onlySeat) => events.push({ ev, onlySeat: onlySeat || null }),
    { phaseTimeoutMs: 0, rnd: mulberry32(seed) });
  g.start();
  return { g, events };
}

test("full bot games complete: 300 wolf-spirit games", () => {
  let wolf = 0, good = 0;
  const possessed = {};
  for (let i = 0; i < 300; i++) {
    const { g, events } = botGame("12-wolf-spirit", 63000 + i * 7919);
    assert.strictEqual(g.phase, "ended", "game " + i + " ended");
    assert.ok(["wolf", "good"].includes(g.winner), "winner " + g.winner);
    if (g.winner === "wolf") wolf++; else good++;
    const over = events.find((e) => e.ev.type === "game_over");
    assert.ok(over.ev.wolfSpiritPossessedSeat >= 1, "reveal at game_over");
    possessed[over.ev.wolfSpiritPossessedRole] =
      (possessed[over.ev.wolfSpiritPossessedRole] || 0) + 1;
    const d1 = events.find((e) => e.ev.type === "day_announce" &&
      e.ev.day === 1);
    assert.ok(d1, "day1 announce");
    assert.ok(!d1.ev.deaths.some((d) => d.cause === "wolf_kill"),
      "no first-night wolf kill");
    for (const { ev } of events)
      if (ev.type !== "game_over")
        assert.ok(!JSON.stringify(ev).includes("possessedSeat"));
  }
  console.log("wolf-spirit bot 300: wolf", wolf, "good", good,
    "possessed", possessed);
});

test("regression: other boards still complete; dreamer self still banned there", () => {
  for (let i = 0; i < 50; i++) {
    const { g } = botGame("12-standard", 99000 + i * 104729);
    assert.strictEqual(g.phase, "ended");
  }
  const { g, seatOf } = makeGame(18, null, "12-wolfking-dreamer");
  // Advance until dreamer step with default-ish actions.
  let guard = 0;
  while (g.phase === "night" && g.nightStep !== "dreamer" && guard++ < 20) {
    const step = g.nightStep;
    for (const p of g.actorsFor(step)) {
      if (g.pending[p.seat]) continue;
      const others = g.players.filter((q) => q.alive && q.seat !== p.seat);
      const act = step === "wolves"
        ? { kind: "wolf_kill", target: others[0].seat }
        : step === "witch" ? { kind: "witch", save: false, poison: null }
        : step === "seer" ? { kind: "seer_check", target: others[0].seat }
        : { kind: "pass", target: others[0].seat };
      assert.ok(g.submitNightAction(p.seat, act, false).ok, step);
    }
  }
  assert.strictEqual(g.nightStep, "dreamer");
  const r = g.submitNightAction(seatOf("攝夢人"),
    { kind: "dream", target: seatOf("攝夢人") }, false);
  assert.strictEqual(r.error, "bad_target",
    "self-dream allowance is wolf-spirit only");
});
