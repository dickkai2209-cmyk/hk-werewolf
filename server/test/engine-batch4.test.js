"use strict";
/* HK狼人殺 batch-4 directed tests: 黑市商人 / 魔術師 / 騎士攝夢人 /
   混子 (8/10/12) / 熊 boards, sheriff speech direction, exile last
   words. Bot rules: assets/game.js (nightResolve/exileTally/
   effectiveFaction), assets/skills33.js bearCheck, game-timing.js
   lastWords. 100-game bot simulations per board live in
   engine-boards.test.js. */
const test = require("node:test");
const assert = require("node:assert");
const { Game, DECKS } = require("../src/game-engine");
const { RoomManager } = require("../src/rooms");

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fixedGame(board, roles, opts) {
  opts = opts || {};
  const players = roles.map((_, k) => ({
    seat: k + 1, name: "P" + (k + 1), isBot: false, connected: true,
    ready: true, botTakeover: false,
  }));
  const events = [];
  const g = new Game(board, players, (ev, only) => events.push({ ev, only }),
    { phaseTimeoutMs: opts.phaseTimeoutMs !== undefined ? opts.phaseTimeoutMs : 0,
      rnd: mulberry32(opts.seed || 7),
      sheriff: opts.sheriff !== undefined ? opts.sheriff : false });
  g.dealRoles = () => roles.slice();
  g.start();
  const evs = (type) => events.filter((e) => e.ev.type === type);
  const otherAlive = (seat) => players.find((p) => p.alive && p.seat !== seat).seat;
  function night(choices) {
    choices = choices || {};
    let guard = 0;
    while (g.phase === "night" && guard++ < 20) {
      const step = g.nightStep;
      for (const actor of g.actorsFor(step)) {
        if (g.pending[actor.seat]) continue;
        let action = choices[step];
        if (typeof action === "function") action = action(actor.seat, g);
        if (!action) {
          if (step === "guard") action = { kind: "guard", target: null };
          else if (step === "wolves") action = { kind: "wolf_kill", target: otherAlive(actor.seat) };
          else if (step === "witch") action = { kind: "witch" };
          else if (step === "seer") action = { kind: "seer_check", target: otherAlive(actor.seat) };
          else if (step === "dreamer") action = { kind: "dream", target: otherAlive(actor.seat) };
          else if (step === "hybrid") action = { kind: "hybrid_model", target: otherAlive(actor.seat) };
          else if (step === "magician") action = { kind: "magician_swap", targets: null };
          else if (step === "black_market") action = { kind: "black_market_gift", target: null };
          else if (step === "gift_use") action = { kind: "gift_use", target: null };
          else action = { kind: "pass", target: null };
        }
        const r = g.submitNightAction(actor.seat, action, false);
        assert.ok(r.ok, step + " by " + actor.seat + ": " + JSON.stringify(r));
      }
      if (!g.actorsFor(step).length) g.maybeAdvanceStep();
    }
    assert.ok(guard < 20, "night terminates");
  }
  function drainLastWords() {
    let guard = 0;
    while ((g.phase === "last_words" || g.phase === "boom_last_words") && guard++ < 20) {
      assert.ok(g.speechDone(g.currentSpeaker(), false).ok);
    }
  }
  function speechAll() {
    drainLastWords();
    if (g.phase === "badge_transfer") {
      g.submitBadgeTransfer(g.pendingBadgeTransfer.fromSeat, 0, false);
    }
    if (g.phase === "speech_direction") {
      assert.ok(g.submitSpeechDirection(g.sheriffSeat, "forward", false).ok);
    }
    let guard = 0;
    while (g.phase === "speech" && guard++ < 40) {
      assert.ok(g.speechDone(g.currentSpeaker(), false).ok);
    }
  }
  function voteAll(map) {
    map = map || {};
    assert.strictEqual(g.phase, "vote");
    for (const p of g.eligibleVoters()) {
      const r = g.submitVote(p.seat, map[p.seat] !== undefined ? map[p.seat] : 0, false);
      assert.ok(r.ok, "vote " + p.seat + ": " + JSON.stringify(r));
    }
  }
  function voteOutRaw(target) {
    const map = {};
    for (const p of g.eligibleVoters()) if (p.seat !== target) map[p.seat] = target;
    voteAll(map);
  }
  function voteOut(target) { voteOutRaw(target); drainLastWords(); }
  function signup(runSeats) {
    assert.strictEqual(g.phase, "sheriff_signup");
    for (const seat of g._electionEligible.slice()) {
      assert.ok(g.submitSheriffSignup(seat, runSeats.includes(seat), false).ok);
    }
  }
  function sheriffSpeechAll() {
    let guard = 0;
    while ((g.phase === "sheriff_speech" || g.phase === "sheriff_pk_speech") && guard++ < 20) {
      assert.ok(g.speechDone(g.currentSpeaker(), false).ok);
    }
  }
  return { g, players, events, evs, night, speechAll, voteAll, voteOut,
    voteOutRaw, drainLastWords, signup, sheriffSpeechAll };
}

const BM12 = DECKS["12-black-market"]; // 1-4狼 5預 6女 7獵 8黑市 9-12民
const MAG12 = DECKS["12-magician"];    // 1-3狼 4狼王 5預 6女 7魔 8守 9-12民
const FOOL8 = DECKS["8-fool"];         // 1-2狼 3預 4女 5獵 6-7民 8混
const BEAR12 = DECKS["12-bearking"];   // 1-2狼 3狼王 4預 5女 6獵 7攝 8熊 9-12民
const KD10 = DECKS["10-knight-dreamer"]; // 1-2狼 3狼王 4預 5女 6騎 7攝 8-10民
const STD12 = DECKS["12-standard"];    // 1-4狼 5預 6女 7獵 8白 9-12民

test("black market: gift 查驗, holder uses next night, private events", () => {
  const d = fixedGame("12-black-market", BM12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 },
    black_market: { kind: "black_market_gift", target: 10, item: "查驗" } });
  assert.deepStrictEqual(d.g.blackMarketGift,
    { seat: 10, item: "查驗", used: false, day: 1 });
  const recv = d.evs("gift_received");
  assert.strictEqual(recv.length, 1);
  assert.strictEqual(recv[0].only, 10, "gift_received private to holder");
  assert.strictEqual(d.evs("black_market_result")[0].only, 8);
  assert.strictEqual(d.evs("black_market_result")[0].ev.success, true);
  d.speechAll(); d.voteAll({});
  // Night 2: no merchant step (gift given), holder gift_use step instead.
  const steps = [];
  let guard = 0;
  while (d.g.phase === "night" && guard++ < 20) {
    steps.push(d.g.nightStep);
    d.night({ wolves: { kind: "wolf_kill", target: 11 },
      gift_use: { kind: "gift_use", target: 1 } });
    break;
  }
  assert.ok(!steps.includes("black_market"));
  const res = d.evs("gift_result");
  assert.strictEqual(res.length, 1);
  assert.strictEqual(res[0].only, 10);
  assert.strictEqual(res[0].ev.target, 1);
  assert.strictEqual(res[0].ev.isWolf, true);
  assert.strictEqual(d.g.blackMarketGift.used, true);
});

test("black market: gift 毒藥 can be kept, then poisons; 免放逐 auto-saves once", () => {
  let d = fixedGame("12-black-market", BM12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 },
    black_market: { kind: "black_market_gift", target: 10, item: "毒藥" } });
  d.speechAll(); d.voteAll({});
  d.night({ wolves: { kind: "wolf_kill", target: 11 },
    gift_use: { kind: "gift_use", target: null } });
  assert.strictEqual(d.g.blackMarketGift.used, false, "kept when passing");
  d.speechAll(); d.voteAll({});
  d.night({ wolves: { kind: "wolf_kill", target: 12 },
    gift_use: { kind: "gift_use", target: 1 } });
  assert.strictEqual(d.g.bySeat(1).alive, false, "gift poison kills wolf");
  assert.strictEqual(d.g.blackMarketGift.used, true);

  d = fixedGame("12-black-market", BM12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 },
    black_market: { kind: "black_market_gift", target: 10, item: "免放逐" } });
  d.speechAll();
  d.voteOutRaw(10);
  const vr = d.evs("vote_result").pop().ev;
  assert.strictEqual(vr.giftSaved, 10);
  assert.strictEqual(vr.exiled, null);
  assert.strictEqual(d.g.bySeat(10).alive, true);
  assert.strictEqual(d.g.phase, "night", "no exile, no last words");
  assert.strictEqual(d.evs("last_words_begin")
    .filter((e) => e.ev.kind === "exile").length, 0);
  d.night({ wolves: { kind: "wolf_kill", target: 11 } });
  d.speechAll();
  d.voteOutRaw(10); // gift spent: exiled for real now
  assert.strictEqual(d.g.bySeat(10).alive, false);
  assert.strictEqual(d.g.phase, "last_words");
  assert.strictEqual(d.evs("last_words_begin").pop().ev.kind, "exile");
});

test("black market: gifting a wolf kills merchant; pass/dead target can retry", () => {
  let d = fixedGame("12-black-market", BM12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 },
    black_market: { kind: "black_market_gift", target: 1, item: "查驗" } });
  assert.strictEqual(d.g.bySeat(8).alive, false, "merchant backlash death");
  assert.strictEqual(d.g.blackMarketGift, null);
  const deaths = d.evs("day_announce")[0].ev.deaths;
  assert.ok(deaths.some((x) => x.seat === 8 && x.cause === "black_market_backlash"));
  assert.strictEqual(d.evs("black_market_result")[0].ev.reason, "gifted_wolf");
  assert.strictEqual(d.evs("black_market_result")[0].only, 8);

  d = fixedGame("12-black-market", BM12);
  // Bad item / self gift rejected at submit.
  let guard = 0;
  while (d.g.nightStep !== "black_market" && guard++ < 10) {
    for (const a of d.g.actorsFor(d.g.nightStep)) {
      const act = d.g.nightStep === "wolves"
        ? { kind: "wolf_kill", target: 11 } : { kind: "witch" };
      if (d.g.nightStep === "seer") act.kind = "seer_check", act.target = 1;
      d.g.submitNightAction(a.seat, act, false);
    }
  }
  assert.strictEqual(d.g.submitNightAction(8,
    { kind: "black_market_gift", target: 10, item: "金幣" }, false).error,
    "bad_gift_item");
  assert.strictEqual(d.g.submitNightAction(8,
    { kind: "black_market_gift", target: 8, item: "查驗" }, false).error,
    "bad_target");
  assert.ok(d.g.submitNightAction(8,
    { kind: "black_market_gift", target: null }, false).ok, "pass night 1");
  d.speechAll(); d.voteAll({});
  d.night({ wolves: { kind: "wolf_kill", target: 9 },
    black_market: { kind: "black_market_gift", target: 9, item: "查驗" } });
  assert.strictEqual(d.g.blackMarketGift, null, "dead target: no gift");
  assert.strictEqual(d.g.bySeat(8).alive, true, "merchant may retry");
  assert.strictEqual(d.evs("black_market_result").pop().ev.reason, "target_dead");
  d.speechAll(); d.voteAll({});
  d.night({ wolves: { kind: "wolf_kill", target: 12 },
    black_market: { kind: "black_market_gift", target: 10, item: "查驗" } });
  assert.deepStrictEqual(d.g.blackMarketGift,
    { seat: 10, item: "查驗", used: false, day: 3 });
});

test("magician: swap redirects knife + seer check; each seat swapped once", () => {
  const d = fixedGame("12-magician", MAG12);
  d.night({ magician: { kind: "magician_swap", targets: [9, 1] },
    guard: { kind: "guard", target: 10 },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 9 } });
  assert.strictEqual(d.g.bySeat(1).alive, false, "knife redirected 9->1");
  assert.strictEqual(d.g.bySeat(9).alive, true);
  const sr = d.evs("seer_result");
  assert.strictEqual(sr.length, 1);
  assert.strictEqual(sr[0].only, 5);
  assert.strictEqual(sr[0].ev.target, 1, "seer result is redirected seat");
  assert.strictEqual(sr[0].ev.isWolf, true);
  assert.deepStrictEqual(d.g.magicianSwapped.slice().sort((a, b) => a - b), [1, 9]);
  assert.strictEqual(d.evs("magician_result")[0].only, 7, "swap private");
  d.speechAll(); d.voteAll({});
  // Night 2: re-swapping 9 is rejected; pass is allowed.
  let guard = 0;
  while (d.g.nightStep !== "magician" && guard++ < 10) {
    for (const a of d.g.actorsFor(d.g.nightStep)) {
      d.g.submitNightAction(a.seat, { kind: "hybrid_model", target: null }, false);
    }
  }
  assert.strictEqual(d.g.nightStep, "magician");
  assert.strictEqual(d.g.submitNightAction(7,
    { kind: "magician_swap", targets: [9, 10] }, false).error,
    "magician_swap_repeat");
  assert.strictEqual(d.g.submitNightAction(7,
    { kind: "magician_swap", targets: [10, 10] }, false).error, "bad_target");
  assert.ok(d.g.submitNightAction(7,
    { kind: "magician_swap", targets: null }, false).ok);
});

test("magician: swap redirects guard + witch poison", () => {
  const d = fixedGame("12-magician", MAG12);
  d.night({ magician: { kind: "magician_swap", targets: [9, 10] },
    guard: { kind: "guard", target: 9 },
    wolves: { kind: "wolf_kill", target: 9 },
    witch: { kind: "witch", poison: 9 },
    seer: { kind: "seer_check", target: 12 } });
  // Knife 9->10 guarded (guard 9->10) but poison 9->10 ignores guard.
  assert.strictEqual(d.g.bySeat(9).alive, true);
  assert.strictEqual(d.g.bySeat(10).alive, false, "poison redirected to 10");
  assert.strictEqual(d.g.lastGuardTarget, 10, "guard record is redirected seat");
});

test("hybrid: wolf model counts wolf side; good/unrecognised counts villager", () => {
  let d = fixedGame("8-fool", FOOL8);
  d.night({ hybrid: { kind: "hybrid_model", target: 1 },
    wolves: { kind: "wolf_kill", target: 4 },
    seer: { kind: "seer_check", target: 8 } });
  assert.strictEqual(d.evs("seer_result")[0].ev.isWolf, true,
    "seer sees hybrid effective faction");
  assert.strictEqual(d.evs("hybrid_result")[0].only, 8);
  d.speechAll(); d.voteOut(1);
  d.night({ wolves: { kind: "wolf_kill", target: 3 } });
  d.speechAll(); d.voteOut(2);
  assert.notStrictEqual(d.g.phase, "ended",
    "role wolves dead but wolf-model hybrid alive: game continues");
  assert.strictEqual(d.g.winner, null);
  d.night({}); // hybrid holds no knife: peaceful night
  d.speechAll();
  d.voteOutRaw(8);
  assert.strictEqual(d.g.phase, "ended");
  assert.strictEqual(d.g.winner, "good");
  assert.strictEqual(d.evs("last_words_begin")
    .filter((e) => e.ev.kind === "exile" && e.ev.seat === 8).length, 0,
    "decided game: no exile last words");

  d = fixedGame("8-fool", FOOL8);
  d.night({ hybrid: { kind: "hybrid_model", target: null },
    wolves: { kind: "wolf_kill", target: 6 } });
  d.speechAll(); d.voteAll({});
  d.night({ wolves: { kind: "wolf_kill", target: 7 } });
  assert.notStrictEqual(d.g.phase, "ended",
    "unrecognised hybrid still on villager side");
  assert.strictEqual(d.g.hybridModel, null);

  d = fixedGame("8-fool", FOOL8);
  d.night({ hybrid: { kind: "hybrid_model", target: 6 },
    wolves: { kind: "wolf_kill", target: 7 },
    seer: { kind: "seer_check", target: 8 } });
  assert.strictEqual(d.evs("seer_result")[0].ev.isWolf, false,
    "good model: hybrid checks good");
  assert.strictEqual(d.g.nightSteps().includes("hybrid"), false,
    "hybrid step night 1 only");
});

test("bear: roar iff alive bear with alive wolf neighbour (wrap, dead cases)", () => {
  // Default layout: bear 8, neighbours 7攝夢人/9民 -> no roar.
  let d = fixedGame("12-bearking", BEAR12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 },
    dreamer: { kind: "dream", target: 10 } });
  assert.strictEqual(d.evs("bear_roar").length, 1);
  assert.strictEqual(d.evs("bear_roar")[0].ev.roar, false);
  assert.strictEqual(d.evs("day_announce")[0].ev.bearRoar, false);

  // Bear between wolves -> roar, broadcast before death announcement.
  const between = ["狼人", "熊", "狼人", "狼王", "預言家", "女巫", "獵人",
    "攝夢人", "平民", "平民", "平民", "平民"];
  d = fixedGame("12-bearking", between, { sheriff: true });
  d.night({ wolves: { kind: "wolf_kill", target: 9 },
    dreamer: { kind: "dream", target: 10 } });
  const types = d.events.map((e) => e.ev.type);
  assert.strictEqual(d.evs("bear_roar")[0].ev.roar, true);
  assert.ok(types.indexOf("bear_roar") < types.indexOf("sheriff_signup_begin"),
    "roar before sheriff signup");
  assert.strictEqual(d.g.phase, "sheriff_signup");

  // Only wolf neighbour poisoned dead -> no roar.
  const oneSide = ["狼人", "熊", "平民", "狼人", "狼王", "預言家", "女巫",
    "獵人", "攝夢人", "平民", "平民", "平民"];
  d = fixedGame("12-bearking", oneSide);
  d.night({ wolves: { kind: "wolf_kill", target: 10 },
    witch: { kind: "witch", poison: 1 },
    dreamer: { kind: "dream", target: 11 } });
  assert.strictEqual(d.evs("bear_roar")[0].ev.roar, false,
    "dead wolf neighbour does not roar");

  // Bear killed at night -> broadcasts no roar.
  d = fixedGame("12-bearking", BEAR12);
  d.night({ wolves: { kind: "wolf_kill", target: 8 },
    dreamer: { kind: "dream", target: 10 } });
  assert.strictEqual(d.g.bySeat(8).alive, false);
  assert.strictEqual(d.evs("bear_roar")[0].ev.roar, false);

  // Wrap neighbour: bear 12, wolf 1.
  const wrap = ["狼人", "平民", "狼人", "狼王", "預言家", "女巫", "獵人",
    "攝夢人", "平民", "平民", "平民", "熊"];
  d = fixedGame("12-bearking", wrap);
  d.night({ wolves: { kind: "wolf_kill", target: 9 },
    dreamer: { kind: "dream", target: 10 } });
  assert.strictEqual(d.evs("bear_roar")[0].ev.roar, true, "seat 12/1 wrap");
});

test("knight-dreamer 10p: dream immunity + knight duel with sheriff", () => {
  const d = fixedGame("10-knight-dreamer", KD10, { sheriff: true });
  d.night({ wolves: { kind: "wolf_kill", target: 8 },
    dreamer: { kind: "dream", target: 8 } });
  assert.strictEqual(d.g.bySeat(8).alive, true, "dream target knife-immune");
  d.signup([6]);
  d.sheriffSpeechAll();
  d.drainLastWords();
  assert.strictEqual(d.g.sheriffSeat, 6);
  assert.strictEqual(d.g.phase, "speech_direction");
  assert.ok(d.g.submitSpeechDirection(6, "forward", false).ok);
  assert.strictEqual(d.g.phase, "speech");
  assert.ok(d.g.submitKnightDuel(6, 1, false).ok);
  assert.strictEqual(d.g.bySeat(1).alive, false);
  assert.strictEqual(d.g.phase, "night", "duel wolf: straight to night");
});

test("speech direction: forward/reverse order, sheriff last, guards", () => {
  function electSheriff5() {
    const d = fixedGame("12-standard", STD12, { sheriff: true });
    d.night({ wolves: { kind: "wolf_kill", target: 9 } });
    d.signup([5]);
    d.sheriffSpeechAll();
    d.drainLastWords();
    assert.strictEqual(d.g.phase, "speech_direction");
    return d;
  }
  let d = electSheriff5();
  assert.strictEqual(d.evs("speech_direction_begin")[0].ev.seconds, 15);
  assert.strictEqual(d.g.submitSpeechDirection(6, "forward", false).error,
    "not_sheriff");
  assert.strictEqual(d.g.submitSpeechDirection(5, "sideways", false).error,
    "bad_direction");
  assert.strictEqual(d.g.promptFor(5).type, "speech_direction_begin",
    "reconnect resync");
  assert.ok(d.g.submitSpeechDirection(5, "forward", false).ok);
  assert.deepStrictEqual(d.g.speechOrder, [6, 7, 8, 10, 11, 12, 1, 2, 3, 4, 5]);
  assert.strictEqual(d.evs("speech_direction")[0].ev.direction, "forward");

  d = electSheriff5();
  assert.ok(d.g.submitSpeechDirection(5, "reverse", false).ok);
  assert.deepStrictEqual(d.g.speechOrder, [4, 3, 2, 1, 12, 11, 10, 8, 7, 6, 5]);

  // Sheriff disconnect: bot takeover picks a direction immediately.
  d = electSheriff5();
  d.g.onDisconnect(5);
  assert.strictEqual(d.g.phase, "speech");
  assert.ok(["forward", "reverse"].includes(d.g.speechDirection));
  assert.strictEqual(d.g.speechOrder[d.g.speechOrder.length - 1], 5);
});

test("speech direction: timeout defaults to forward", async () => {
  const d = fixedGame("12-standard", STD12,
    { sheriff: true, phaseTimeoutMs: 20 });
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  d.signup([5]);
  d.sheriffSpeechAll();
  d.drainLastWords();
  assert.strictEqual(d.g.phase, "speech_direction");
  await new Promise((r) => setTimeout(r, 50));
  assert.strictEqual(d.g.phase, "speech");
  assert.strictEqual(d.g.speechDirection, "forward");
  d.g.dispose();
});

test("exile last words: seconds by size, skippable, idiot gets none, badge after", () => {
  let d = fixedGame("12-standard", STD12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  d.speechAll();
  d.voteOutRaw(10);
  assert.strictEqual(d.g.phase, "last_words");
  assert.strictEqual(d.g.currentSpeaker(), 10);
  const lw = d.evs("last_words_begin").pop().ev;
  assert.strictEqual(lw.kind, "exile");
  assert.strictEqual(lw.seconds, 120, "12p Bot lastWords");
  assert.ok(d.g.speechDone(10, false).ok, "skippable");
  assert.strictEqual(d.g.phase, "night");

  d = fixedGame("8-standard", DECKS["8-standard"]);
  d.night({ wolves: { kind: "wolf_kill", target: 6 } });
  d.speechAll();
  d.voteOutRaw(7);
  assert.strictEqual(d.evs("last_words_begin").pop().ev.seconds, 60,
    "8p Bot lastWords");
  d.drainLastWords();
  assert.strictEqual(d.g.phase, "night");

  // Flipped idiot: no exile last words (speaks in speech rounds instead).
  d = fixedGame("12-standard", STD12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  d.speechAll();
  d.voteOutRaw(8);
  assert.strictEqual(d.g.phase, "night");
  assert.strictEqual(d.evs("last_words_begin")
    .filter((e) => e.ev.kind === "exile").length, 0);

  // Sheriff exiled: last words first, then badge transfer, then night.
  d = fixedGame("12-standard", STD12, { sheriff: true });
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  d.signup([5]);
  d.sheriffSpeechAll();
  d.drainLastWords();
  assert.ok(d.g.submitSpeechDirection(5, "forward", false).ok);
  d.speechAll();
  d.voteOutRaw(5);
  assert.strictEqual(d.g.phase, "last_words");
  assert.strictEqual(d.g.currentSpeaker(), 5);
  d.drainLastWords();
  assert.strictEqual(d.g.phase, "badge_transfer");
  assert.ok(d.g.submitBadgeTransfer(5, 6, false).ok);
  assert.strictEqual(d.g.sheriffSeat, 6);
  assert.strictEqual(d.g.phase, "night");
});

test("disconnect takeover + prompt resync on new night steps", () => {
  const d = fixedGame("12-magician", MAG12);
  assert.strictEqual(d.g.nightStep, "magician");
  assert.strictEqual(d.g.promptFor(7).type, "night_prompt");
  assert.deepStrictEqual(d.g.promptFor(7).swappedSeats, []);
  d.g.onDisconnect(7);
  assert.notStrictEqual(d.g.nightStep, "magician",
    "bot takeover swaps/passes and step advances");

  const h = fixedGame("8-fool", FOOL8);
  assert.strictEqual(h.g.nightStep, "hybrid");
  h.g.onDisconnect(8);
  assert.ok(h.g.hybridModel, "bot hybrid recognises a model");
  assert.notStrictEqual(h.g.nightStep, "hybrid");
});

test("rooms state: batch-4 private fields owner-only, public flow fields", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0, rnd: mulberry32(11) });
  const { room, player: host } = rm.createRoom("12-black-market", "房主", null, false, null);
  const joined = rm.joinRoom(room.code, "客人", null, null);
  assert.ok(!joined.error, JSON.stringify(joined));
  joined.player.ready = true;
  assert.ok(rm.startGame(room, host.seat).ok);
  const g = room.game;
  g.dispose();
  host.role = "混子";
  joined.player.role = "平民";
  g.hybridModel = 3;
  g.blackMarketGift = { seat: host.seat, item: "免放逐", used: false, day: 1 };
  g.bearRoar = { day: 1, roar: true };
  g.speechDirection = "reverse";
  g._lastWordsKind = "exile";
  const mine = rm.stateFor(room, host.seat);
  const theirs = rm.stateFor(room, joined.player.seat);
  assert.strictEqual(mine.you.hybridModel, 3);
  assert.strictEqual(mine.you.blackMarketGift.item, "免放逐");
  assert.strictEqual(theirs.you.hybridModel, undefined);
  assert.strictEqual(theirs.you.blackMarketGift, undefined,
    "gift not leaked to non-holder non-merchant");
  assert.deepStrictEqual(mine.bearRoar, { day: 1, roar: true });
  assert.strictEqual(mine.speechDirection, "reverse");
  assert.strictEqual(mine.lastWordsKind, "exile");
  rm.dispose();
});
