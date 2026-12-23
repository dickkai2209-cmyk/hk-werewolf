"use strict";
/* HK狼人殺 server sheriff/boom/knight/beauty/white-wolf directed tests.
   Covers Leung day-1 flow （上警->警上發言退水->警下投票->PK->公布死訊->
   首夜遺言）, 1.5 sheriff vote, badge transfer/tear, single-boom resume
   vs double-boom swallow, 6/8/10/12 sheriff defaults, knight duel
   (ninefix62: no sheriff needed, daytime speech before vote, once/game),
   wolf-beauty charm drag, white-wolf boom take,
   idiot-flip badge, and the rooms action protocol + state fields.
   Bot simulations (100/board incl. new boards) live in
   engine-boards.test.js. */
const test = require("node:test");
const assert = require("node:assert");
const { Game, DECKS, sheriffEnabledFor } = require("../src/game-engine");
const { RoomManager } = require("../src/rooms");

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = Math.imul(t ^ (t >>> 7), 61 | t) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STD12 = DECKS["12-standard"];        // 1-4狼 5預 6女 7獵 8白 9-12民
const BEAUTY12 = DECKS["12-wolfbeauty"];   // 1-3狼 4狼美 5預 6女 7騎 8守 9-12民
const WHITE12 = DECKS["12-white-wolf-king"]; // 1-3狼 4白狼王 5預 6女 7獵 8騎 9-12民

function fixedGame(board, roles, opts) {
  opts = opts || {};
  const players = roles.map((_, k) => ({
    seat: k + 1, name: "P" + (k + 1), isBot: false, connected: true,
    ready: true, botTakeover: false,
  }));
  const events = [];
  const g = new Game(board, players, (ev, only) => events.push({ ev, only }),
    { phaseTimeoutMs: 0, rnd: mulberry32(opts.seed || 7), sheriff: opts.sheriff });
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
          else if (step === "wolf_beauty") action = { kind: "wolf_beauty_charm", target: null };
          else if (step === "witch") action = { kind: "witch" };
          else if (step === "seer") action = { kind: "seer_check", target: otherAlive(actor.seat) };
          else if (step === "gargoyle") action = { kind: "gargoyle_check", target: otherAlive(actor.seat) };
          else if (step === "dreamer") action = { kind: "dream", target: otherAlive(actor.seat) };
          else if (step === "crow") action = { kind: "crow_slander", target: null };
          else if (step === "hybrid") action = { kind: "hybrid_model", target: otherAlive(actor.seat) };
          else if (step === "magician") action = { kind: "magician_swap", targets: null };
          else if (step === "black_market") action = { kind: "black_market_gift", target: null };
          else if (step === "gift_use") action = { kind: "gift_use", target: null };
        }
        const r = g.submitNightAction(actor.seat, action, false);
        assert.ok(r.ok, step + " by " + actor.seat + ": " + JSON.stringify(r));
      }
    }
    assert.ok(guard < 20, "night terminates");
  }
  function signup(runSeats) {
    assert.strictEqual(g.phase, "sheriff_signup");
    for (const seat of g._electionEligible.slice()) {
      const r = g.submitSheriffSignup(seat, runSeats.includes(seat), false);
      assert.ok(r.ok, "signup " + seat + ": " + JSON.stringify(r));
    }
  }
  /* actions: {seat: "withdraw" | "boom" | (seat)=>void}; default end. */
  function sheriffSpeech(actions) {
    actions = actions || {};
    let guard = 0;
    while ((g.phase === "sheriff_speech" || g.phase === "sheriff_pk_speech") && guard++ < 30) {
      const cur = g.currentSpeaker();
      const act = actions[cur];
      if (act === "withdraw") assert.ok(g.submitSheriffWithdraw(cur, false).ok);
      else if (act === "boom") assert.ok(g.submitWolfBoom(cur, 0, false).ok);
      else if (typeof act === "function") act(cur);
      else assert.ok(g.speechDone(cur, false).ok, "sheriff speech end " + cur);
    }
  }
  function sheriffVote(map) {
    map = map || {};
    const pk = g.phase === "sheriff_pk_vote";
    assert.ok(g.phase === "sheriff_vote" || pk, "sheriff vote phase, got " + g.phase);
    for (const seat of g.sheriffVoters(pk)) {
      const r = g.submitSheriffVote(seat, map[seat] !== undefined ? map[seat] : 0, false);
      assert.ok(r.ok, "sheriff vote " + seat + ": " + JSON.stringify(r));
    }
  }
  function lastWordsAll() {
    let guard = 0;
    while ((g.phase === "last_words" || g.phase === "boom_last_words") && guard++ < 20) {
      assert.ok(g.speechDone(g.currentSpeaker(), false).ok);
    }
  }
  function badge(target) {
    assert.strictEqual(g.phase, "badge_transfer");
    const from = g.pendingBadgeTransfer.fromSeat;
    assert.ok(g.submitBadgeTransfer(from, target, false).ok);
    return from;
  }
  function direction(dir) {
    if (g.phase === "speech_direction") {
      assert.ok(g.submitSpeechDirection(g.sheriffSeat, dir || "forward", false).ok);
    }
  }
  function speechAll() {
    lastWordsAll();
    if (g.phase === "badge_transfer") badge(0);
    direction();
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
  function voteOut(target) {
    const map = {};
    for (const p of g.eligibleVoters()) if (p.seat !== target) map[p.seat] = target;
    voteAll(map);
    lastWordsAll(); // exile last words (batch-4) before badge/night
  }
  /* Night kill -> sole-candidate sheriff elected -> speech phase. */
  function electSoleSheriff(sheriffSeat, nightChoices) {
    night(nightChoices || { wolves: { kind: "wolf_kill", target: 9 } });
    signup([sheriffSeat]);
    sheriffSpeech();
    lastWordsAll();
    if (g.phase === "badge_transfer") badge(0);
    assert.strictEqual(g.sheriffSeat, sheriffSeat);
    direction();
    assert.strictEqual(g.phase, "speech");
  }
  return { g, players, events, evs, night, signup, sheriffSpeech,
    sheriffVote, lastWordsAll, badge, speechAll, voteAll, voteOut,
    electSoleSheriff, direction };
}

test("sheriff defaults: 6 never, 8 off, 10 on/optional, 12 on; explicit overrides", () => {
  assert.strictEqual(sheriffEnabledFor("6-rookie"), false);
  assert.strictEqual(sheriffEnabledFor("6-rookie", true), false, "6人無警長 absolute");
  assert.strictEqual(sheriffEnabledFor("8-standard"), false);
  assert.strictEqual(sheriffEnabledFor("8-standard", "none"), false);
  assert.strictEqual(sheriffEnabledFor("8-standard", true), true, "8 explicit on");
  assert.strictEqual(sheriffEnabledFor("10-standard"), true, "10 default on (Bot >=10)");
  assert.strictEqual(sheriffEnabledFor("10-standard", "optional"), true, "boards optional = on");
  assert.strictEqual(sheriffEnabledFor("10-standard", false), false, "10 explicit off");
  assert.strictEqual(sheriffEnabledFor("12-standard"), true);
  assert.strictEqual(sheriffEnabledFor("12-standard", "off"), false);
  // Flow: 8p default goes straight to last words/speech, no signup.
  const d8 = fixedGame("8-standard", DECKS["8-standard"]);
  assert.strictEqual(d8.g.sheriffEnabled, false);
  d8.night({ wolves: { kind: "wolf_kill", target: 6 } });
  assert.strictEqual(d8.g.phase, "last_words");
  d8.speechAll();
  assert.strictEqual(d8.g.phase, "vote");
  // 10p default opens signup.
  const d10 = fixedGame("10-standard", DECKS["10-standard"]);
  assert.strictEqual(d10.g.sheriffEnabled, true);
  d10.night({ wolves: { kind: "wolf_kill", target: 8 } });
  assert.strictEqual(d10.g.phase, "sheriff_signup");
});

test("day1 flow: signup, withdraw, sheriff vote, announce after, last words, sheriff last", () => {
  const d = fixedGame("12-standard", STD12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  assert.strictEqual(d.g.phase, "sheriff_signup");
  assert.strictEqual(d.evs("sheriff_signup_begin")[0].ev.seconds, 15);
  assert.strictEqual(d.evs("day_announce").length, 0, "deaths unannounced during election");
  d.signup([1, 5, 10]);
  assert.deepStrictEqual(d.evs("sheriff_candidates")[0].ev.seats, [1, 5, 10]);
  assert.strictEqual(d.g.phase, "sheriff_speech");
  assert.strictEqual(d.evs("sheriff_speech_begin")[0].ev.seconds, 120);
  d.sheriffSpeech({ 1: "withdraw" });
  assert.deepStrictEqual(d.g.sheriffCandidates, [5, 10]);
  assert.strictEqual(d.evs("sheriff_withdraw")[0].ev.seat, 1);
  assert.strictEqual(d.g.phase, "sheriff_vote");
  assert.strictEqual(d.evs("sheriff_vote_begin")[0].ev.seconds, 15);
  // Candidates have no sheriff vote; withdrawn + unannounced-dead do.
  assert.strictEqual(d.g.submitSheriffVote(5, 5, false).error, "not_sheriff_voter");
  const map = {};
  for (const s of d.g.sheriffVoters(false)) map[s] = 5;
  assert.ok(d.g.sheriffVoters(false).includes(9), "first-night dead votes 警下");
  assert.ok(d.g.sheriffVoters(false).includes(1), "withdrawn votes 警下");
  d.sheriffVote(map);
  assert.strictEqual(d.g.sheriffSeat, 5);
  assert.strictEqual(d.evs("sheriff_elected")[0].ev.seat, 5);
  const announce = d.evs("day_announce")[0].ev;
  assert.deepStrictEqual(announce.deaths.map((x) => x.seat), [9]);
  assert.strictEqual(d.g.phase, "last_words");
  const lw = d.evs("last_words_begin")[0].ev;
  assert.strictEqual(lw.seat, 9);
  assert.strictEqual(lw.seconds, 120);
  assert.strictEqual(lw.kind, "first_night");
  d.lastWordsAll();
  d.direction(); assert.strictEqual(d.g.phase, "speech");
  assert.strictEqual(d.g.speechOrder[d.g.speechOrder.length - 1], 5,
    "sheriff speaks last （歸票）");
  assert.ok(!d.g.speechOrder.includes(9), "announced dead does not speak");
});

test("PK tie: pk speech + revote elects; pk tie again = no sheriff", () => {
  let d = fixedGame("12-standard", STD12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  d.signup([5, 10]);
  d.sheriffSpeech();
  const voters = d.g.sheriffVoters(false);
  const map = {};
  voters.forEach((s, i) => { map[s] = i < voters.length / 2 ? 5 : 10; });
  d.sheriffVote(map);
  assert.strictEqual(d.g.phase, "sheriff_pk_speech");
  assert.deepStrictEqual(d.g.sheriffPkCandidates.slice().sort((a, b) => a - b), [5, 10]);
  d.sheriffSpeech();
  assert.strictEqual(d.g.phase, "sheriff_pk_vote");
  const pkMap = {};
  for (const s of d.g.sheriffVoters(true)) pkMap[s] = 10;
  d.sheriffVote(pkMap);
  assert.strictEqual(d.g.sheriffSeat, 10);
  d.lastWordsAll();
  d.direction(); assert.strictEqual(d.g.phase, "speech");

  d = fixedGame("12-standard", STD12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  d.signup([5, 10]);
  d.sheriffSpeech();
  const v2 = d.g.sheriffVoters(false);
  const m2 = {};
  v2.forEach((s, i) => { m2[s] = i < v2.length / 2 ? 5 : 10; });
  d.sheriffVote(m2);
  d.sheriffSpeech();
  const pv = d.g.sheriffVoters(true);
  const pm = {};
  pv.forEach((s, i) => { pm[s] = i < pv.length / 2 ? 5 : 10; });
  d.sheriffVote(pm);
  assert.strictEqual(d.g.sheriffSeat, 0);
  assert.strictEqual(d.evs("sheriff_none")[0].ev.reason, "pk_tie");
  d.lastWordsAll();
  d.direction(); assert.strictEqual(d.g.phase, "speech");
});

test("no candidates / sole candidate withdraws: sheriff_none, day continues", () => {
  let d = fixedGame("12-standard", STD12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  d.signup([]);
  assert.strictEqual(d.evs("sheriff_none")[0].ev.reason, "no_candidates");
  d.lastWordsAll();
  d.direction(); assert.strictEqual(d.g.phase, "speech");

  d = fixedGame("12-standard", STD12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  d.signup([5]);
  d.sheriffSpeech({ 5: "withdraw" });
  assert.strictEqual(d.evs("sheriff_none")[0].ev.reason, "all_withdrawn");
  d.lastWordsAll();
  d.direction(); assert.strictEqual(d.g.phase, "speech");
});

test("sheriff vote weight 1.5 in exile tally", () => {
  const d = fixedGame("12-standard", STD12);
  d.electSoleSheriff(5);
  d.speechAll();
  // Sheriff 5 + seat 6 vote 1 (=2.5); seats 7,8 vote 10 (=2); rest abstain.
  d.voteAll({ 5: 1, 6: 1, 7: 10, 8: 10 });
  const vr = d.evs("vote_result")[0].ev;
  assert.strictEqual(vr.tally[1], 2.5);
  assert.strictEqual(vr.tally[10], 2);
  assert.strictEqual(vr.exiled, 1);
});

test("badge transfer and tear on sheriff exile", () => {
  let d = fixedGame("12-standard", STD12);
  d.electSoleSheriff(5);
  d.speechAll();
  d.voteOut(5);
  assert.strictEqual(d.g.phase, "badge_transfer");
  assert.strictEqual(d.evs("badge_transfer_begin")[0].ev.fromSeat, 5);
  assert.strictEqual(d.evs("badge_transfer_begin")[0].ev.seconds, 15);
  assert.strictEqual(d.g.submitBadgeTransfer(5, 5, false).error, "bad_target");
  assert.strictEqual(d.g.submitBadgeTransfer(5, 9, false).error, "bad_target",
    "cannot transfer to dead");
  d.badge(6);
  assert.strictEqual(d.g.sheriffSeat, 6);
  assert.deepStrictEqual(
    (({ fromSeat, toSeat }) => ({ fromSeat, toSeat }))(d.evs("badge_transferred")[0].ev),
    { fromSeat: 5, toSeat: 6 });
  assert.strictEqual(d.g.phase, "night");

  d = fixedGame("12-standard", STD12);
  d.electSoleSheriff(5);
  d.speechAll();
  d.voteOut(5);
  d.badge(0); // tear
  assert.strictEqual(d.g.sheriffSeat, 0);
  assert.strictEqual(d.evs("badge_transferred")[0].ev.toSeat, 0);
  assert.strictEqual(d.g.phase, "night");
});

test("badge: sheriff night-killed transfers before speech; elected-dead sheriff after last words", () => {
  let d = fixedGame("12-standard", STD12);
  d.electSoleSheriff(5);
  d.speechAll();
  d.voteAll({});
  d.night({ wolves: { kind: "wolf_kill", target: 5 } });
  assert.strictEqual(d.g.phase, "badge_transfer");
  d.badge(6);
  assert.strictEqual(d.g.sheriffSeat, 6);
  d.direction(); assert.strictEqual(d.g.phase, "speech");

  d = fixedGame("12-standard", STD12);
  d.night({ wolves: { kind: "wolf_kill", target: 5 } }); // seer dies night 1
  d.signup([5]);
  d.sheriffSpeech(); // unannounced-dead candidate speaks
  assert.strictEqual(d.g.sheriffSeat, 5, "first-night dead can be elected");
  assert.strictEqual(d.g.phase, "last_words");
  d.lastWordsAll();
  assert.strictEqual(d.g.phase, "badge_transfer");
  d.badge(6);
  assert.strictEqual(d.g.sheriffSeat, 6);
  d.direction(); assert.strictEqual(d.g.phase, "speech");
});

test("single election boom: no swallow, election resumes next day and elects", () => {
  const d = fixedGame("12-standard", STD12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  d.signup([1, 5, 10]);
  d.sheriffSpeech({ 1: "boom" }); // wolf 1 booms on sheriff speech
  const boom = d.evs("wolf_boom")[0].ev;
  assert.strictEqual(boom.seat, 1);
  assert.strictEqual(boom.swallowedBadge, false);
  assert.strictEqual(d.g.badgeSwallowed, false);
  assert.strictEqual(d.g.electionPending, true);
  assert.strictEqual(d.g.phase, "boom_last_words");
  const lw = d.evs("last_words_begin").find((e) => e.ev.kind === "boom").ev;
  assert.strictEqual(lw.seconds, 30);
  d.lastWordsAll(); // boom words, then first-night words
  assert.strictEqual(d.g.phase, "night");
  assert.deepStrictEqual(d.evs("day_announce")[0].ev.deaths.map((x) => x.seat), [9]);
  d.night({ wolves: { kind: "wolf_kill", target: 11 } });
  assert.strictEqual(d.g.phase, "sheriff_speech", "resumed election before announce");
  assert.strictEqual(d.evs("day_announce").length, 1, "night-2 deaths still unannounced");
  d.sheriffSpeech();
  assert.strictEqual(d.g.phase, "sheriff_vote");
  const map = {};
  for (const s of d.g.sheriffVoters(false)) map[s] = 5;
  d.sheriffVote(map);
  assert.strictEqual(d.g.sheriffSeat, 5);
  assert.strictEqual(d.g.badgeSwallowed, false);
  assert.deepStrictEqual(d.evs("day_announce")[1].ev.deaths.map((x) => x.seat), [11]);
  d.direction(); assert.strictEqual(d.g.phase, "speech");
});

test("double boom swallows badge: second boom in resumed election, no sheriff", () => {
  const d = fixedGame("12-standard", STD12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  d.signup([1, 5, 10]);
  d.sheriffSpeech({ 1: "boom" });
  d.lastWordsAll();
  assert.strictEqual(d.g.phase, "night");
  d.night({ wolves: { kind: "wolf_kill", target: 11 } });
  assert.strictEqual(d.g.phase, "sheriff_speech");
  assert.ok(d.g.submitWolfBoom(2, 0, false).ok, "wolf 2 second boom");
  const booms = d.evs("wolf_boom");
  assert.strictEqual(booms[1].ev.swallowedBadge, true);
  assert.strictEqual(d.g.badgeSwallowed, true);
  assert.strictEqual(d.g.sheriffSeat, 0);
  assert.strictEqual(d.evs("sheriff_none")[0].ev.reason, "badge_swallowed");
  d.lastWordsAll();
  assert.strictEqual(d.g.phase, "night");
  d.night({ wolves: { kind: "wolf_kill", target: 12 } });
  d.direction(); assert.strictEqual(d.g.phase, "speech", "no further election after swallow");
  assert.strictEqual(d.g.sheriffSeat, 0);
});

test("day boom: plain wolf boom in speech/vote, 30s words, night, sheriff stays", () => {
  let d = fixedGame("12-standard", STD12);
  d.electSoleSheriff(5);
  assert.ok(d.g.submitWolfBoom(1, 0, false).ok);
  assert.strictEqual(d.g.phase, "boom_last_words");
  d.lastWordsAll();
  assert.strictEqual(d.g.phase, "night");
  assert.strictEqual(d.g.sheriffSeat, 5);
  assert.strictEqual(d.g.boomCountToday, 0, "reset on new night/day cycle");

  d = fixedGame("12-standard", STD12);
  d.electSoleSheriff(5);
  d.speechAll();
  assert.strictEqual(d.g.phase, "vote");
  assert.ok(d.g.submitWolfBoom(2, 0, false).ok, "boom during exile vote");
  d.lastWordsAll();
  assert.strictEqual(d.g.phase, "night");

  // Sheriff wolf booming tears the badge.
  d = fixedGame("12-standard", STD12);
  d.electSoleSheriff(1); // wolf sheriff
  assert.ok(d.g.submitWolfBoom(1, 0, false).ok);
  assert.strictEqual(d.g.sheriffSeat, 0);
  assert.strictEqual(d.evs("badge_transferred")[0].ev.toSeat, 0);
  d.lastWordsAll();
  assert.strictEqual(d.g.phase, "night");
});

test("no-boom roles: 狼美人/石像鬼/惡靈騎士 cannot boom", () => {
  const d = fixedGame("12-wolfbeauty", BEAUTY12);
  d.electSoleSheriff(5, { wolves: { kind: "wolf_kill", target: 9 },
    wolf_beauty: { kind: "wolf_beauty_charm", target: 10 } });
  assert.strictEqual(d.g.submitWolfBoom(4, 0, false).error, "cannot_boom");
  assert.strictEqual(d.g.submitWolfBoom(5, 0, false).error, "not_wolf");

  for (const [board, seat] of [["12-gargoyle", 4], ["12-nightmare-knight", 4]]) {
    const dd = fixedGame(board, DECKS[board], { sheriff: false });
    dd.night({ wolves: { kind: "wolf_kill", target: 9 } });
    dd.lastWordsAll();
    dd.direction(); assert.strictEqual(dd.g.phase, "speech");
    assert.strictEqual(dd.g.submitWolfBoom(seat, 0, false).error, "cannot_boom", board);
  }
});

test("knight duel: wolf dies + night; good target knight dies + speech continues; once only", () => {
  let d = fixedGame("12-wolfbeauty", BEAUTY12);
  d.electSoleSheriff(5, { wolves: { kind: "wolf_kill", target: 9 },
    wolf_beauty: { kind: "wolf_beauty_charm", target: 10 } });
  assert.ok(d.g.submitKnightDuel(7, 1, false).ok);
  const duel = d.evs("knight_duel")[0].ev;
  assert.strictEqual(duel.success, true);
  assert.strictEqual(d.g.bySeat(1).alive, false);
  assert.strictEqual(d.g.phase, "night");
  assert.strictEqual(d.g.knightUsed, true);

  d = fixedGame("12-wolfbeauty", BEAUTY12);
  d.electSoleSheriff(5, { wolves: { kind: "wolf_kill", target: 9 },
    wolf_beauty: { kind: "wolf_beauty_charm", target: 10 } });
  const speakerBefore = d.g.currentSpeaker();
  assert.ok(d.g.submitKnightDuel(7, 10, false).ok);
  assert.strictEqual(d.evs("knight_duel")[0].ev.success, false);
  assert.strictEqual(d.g.bySeat(7).alive, false, "knight dies");
  assert.ok(d.g.bySeat(10).alive);
  d.direction(); assert.strictEqual(d.g.phase, "speech", "speech continues");
  assert.notStrictEqual(d.g.currentSpeaker(), null);
  assert.strictEqual(d.g.submitKnightDuel(7, 1, false).error, "knight_used");
  d.speechAll();
  assert.strictEqual(d.g.phase, "vote");
  assert.ok(speakerBefore !== null);
});

test("knight duel gating: ninefix62 no sheriff needed, speech phase only", () => {
  // No sheriff (explicit off): duel is open in daytime speech (ninefix62-D
  // Leung拍板：無警長日間發言、投票前可決鬥一次/局，唔理警徽）.
  let d = fixedGame("12-wolfbeauty", BEAUTY12, { sheriff: false });
  d.night({ wolves: { kind: "wolf_kill", target: 9 },
    wolf_beauty: { kind: "wolf_beauty_charm", target: 10 } });
  d.lastWordsAll();
  d.direction(); assert.strictEqual(d.g.phase, "speech");
  assert.strictEqual(d.g.sheriffSeat, 0, "no sheriff in this game");
  assert.strictEqual(d.g.actionFlagsFor(7).canKnightDuel, true);
  assert.ok(d.g.submitKnightDuel(7, 1, false).ok, "duel without sheriff");
  assert.strictEqual(d.evs("knight_duel")[0].ev.success, true);
  assert.strictEqual(d.g.bySeat(1).alive, false);
  assert.strictEqual(d.g.phase, "night");
  assert.strictEqual(d.g.submitKnightDuel(7, 2, false).error, "knight_used");

  // During sheriff election: still forbidden (speech phase only).
  d = fixedGame("12-wolfbeauty", BEAUTY12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 },
    wolf_beauty: { kind: "wolf_beauty_charm", target: 10 } });
  d.signup([5]);
  assert.strictEqual(d.g.phase, "sheriff_speech");
  assert.strictEqual(d.g.actionFlagsFor(7).canKnightDuel, false);
  assert.strictEqual(d.g.submitKnightDuel(7, 1, false).error, "duel_speech_only");

  // Sheriff badge torn: duel still open afterwards (badge irrelevant).
  d = fixedGame("12-wolfbeauty", BEAUTY12);
  d.electSoleSheriff(5, { wolves: { kind: "wolf_kill", target: 9 },
    wolf_beauty: { kind: "wolf_beauty_charm", target: 10 } });
  d.speechAll();
  d.voteOut(5);
  d.badge(0);
  d.night({ wolves: { kind: "wolf_kill", target: 11 },
    wolf_beauty: { kind: "wolf_beauty_charm", target: 12 } });
  d.direction(); assert.strictEqual(d.g.phase, "speech");
  assert.strictEqual(d.g.sheriffSeat, 0, "badge torn");
  assert.strictEqual(d.g.actionFlagsFor(7).canKnightDuel, true);
  assert.ok(d.g.submitKnightDuel(7, 1, false).ok, "duel after badge torn");
  assert.strictEqual(d.evs("knight_duel")[0].ev.success, true);
  assert.strictEqual(d.g.phase, "night");
});

test("wolf beauty charm: exile/poison drag charm, knife death does not", () => {
  let d = fixedGame("12-wolfbeauty", BEAUTY12);
  d.electSoleSheriff(5, { wolves: { kind: "wolf_kill", target: 9 },
    wolf_beauty: { kind: "wolf_beauty_charm", target: 10 } });
  d.speechAll();
  d.voteOut(4); // exile beauty
  assert.strictEqual(d.g.bySeat(4).alive, false);
  assert.strictEqual(d.g.bySeat(10).alive, false, "charm target dragged");
  assert.strictEqual(d.g.phase, "night");

  d = fixedGame("12-wolfbeauty", BEAUTY12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 },
    wolf_beauty: { kind: "wolf_beauty_charm", target: 10 },
    witch: { kind: "witch", poison: 4 } });
  d.signup([]);
  const deaths = d.evs("day_announce")[0].ev.deaths;
  assert.ok(deaths.some((x) => x.seat === 10 && x.cause === "charm_link"),
    "poisoned beauty drags charm");

  d = fixedGame("12-wolfbeauty", BEAUTY12);
  d.night({ wolves: (seat) => ({ kind: "wolf_kill", target: seat === 4 ? 9 : 4 }),
    wolf_beauty: { kind: "wolf_beauty_charm", target: 10 } });
  d.signup([]);
  assert.strictEqual(d.g.bySeat(4).alive, false, "beauty knife-killed");
  assert.ok(d.g.bySeat(10).alive, "knife death: no charm drag (Bot)");
});

test("wolf beauty restrictions: no self-knife, no self/repeat charm", () => {
  const d = fixedGame("12-wolfbeauty", BEAUTY12);
  // guard pass, then wolves step
  assert.strictEqual(d.g.nightStep, "guard");
  d.g.submitNightAction(8, { kind: "guard", target: null }, false);
  assert.strictEqual(d.g.submitNightAction(4, { kind: "wolf_kill", target: 4 }, false).error,
    "wolf_beauty_no_self_knife");
  d.night({ wolves: { kind: "wolf_kill", target: 9 },
    wolf_beauty: { kind: "wolf_beauty_charm", target: 10 } });
  d.signup([]);
  d.speechAll();
  d.voteAll({});
  // Night 2: charm repeat rejected at wolf_beauty step.
  let guard = 0;
  while (d.g.nightStep !== "wolf_beauty" && guard++ < 10) {
    const step = d.g.nightStep;
    for (const a of d.g.actorsFor(step)) {
      const act = step === "guard" ? { kind: "guard", target: null }
        : step === "wolves" ? { kind: "wolf_kill", target: 11 }
        : { kind: "witch" };
      d.g.submitNightAction(a.seat, act, false);
    }
  }
  assert.strictEqual(d.g.nightStep, "wolf_beauty");
  assert.strictEqual(
    d.g.submitNightAction(4, { kind: "wolf_beauty_charm", target: 10 }, false).error,
    "charm_repeat");
  assert.strictEqual(
    d.g.submitNightAction(4, { kind: "wolf_beauty_charm", target: 4 }, false).error,
    "bad_target");
  assert.ok(d.g.submitNightAction(4, { kind: "wolf_beauty_charm", target: 12 }, false).ok);
});

test("white wolf boom take: sheriff target transfers badge, night, no last words", () => {
  const d = fixedGame("12-white-wolf-king", WHITE12);
  d.electSoleSheriff(5);
  assert.ok(d.g.submitWolfBoom(4, 5, false).ok);
  assert.strictEqual(d.g.bySeat(4).alive, false);
  assert.strictEqual(d.g.bySeat(5).alive, false, "taken player dies");
  assert.strictEqual(d.evs("wolf_boom")[0].ev.target, 5);
  assert.strictEqual(d.g.phase, "badge_transfer", "dead sheriff transfers");
  d.badge(6);
  assert.strictEqual(d.g.sheriffSeat, 6);
  assert.strictEqual(d.g.phase, "night");
  assert.strictEqual(d.evs("last_words_begin").filter((e) => e.ev.kind === "boom").length, 0,
    "white wolf boom: no last words (role card)");
});

test("white wolf election boom: no take allowed, counts toward double-boom", () => {
  const d = fixedGame("12-white-wolf-king", WHITE12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  d.signup([4, 5]);
  assert.strictEqual(d.g.submitWolfBoom(4, 5, false).error,
    "white_boom_no_take_in_election");
  d.sheriffSpeech({ 4: "boom" });
  assert.strictEqual(d.evs("wolf_boom")[0].ev.swallowedBadge, false);
  assert.strictEqual(d.g.electionPending, true);
  // No boom last words for white wolf; first-night dead (9) still speaks.
  assert.strictEqual(d.g.phase, "last_words");
  assert.strictEqual(d.g.currentSpeaker(), 9);
  d.lastWordsAll();
  assert.strictEqual(d.g.phase, "night");
});

test("idiot sheriff flips out: badge transfers, idiot speaks next day, no vote", () => {
  const d = fixedGame("12-standard", STD12);
  d.electSoleSheriff(8); // idiot sheriff
  d.speechAll();
  d.voteOut(8);
  assert.strictEqual(d.g.bySeat(8).alive, false);
  assert.strictEqual(d.g.phase, "badge_transfer");
  d.badge(5);
  assert.strictEqual(d.g.sheriffSeat, 5);
  assert.strictEqual(d.g.phase, "night");
  d.night({ wolves: { kind: "wolf_kill", target: 10 } });
  d.direction(); assert.strictEqual(d.g.phase, "speech");
  assert.ok(d.g.speechOrder.includes(8), "flipped idiot in speech order");
  d.speechAll();
  assert.strictEqual(d.g.submitVote(8, 1, false).error, "idiot_no_vote");
  d.voteAll({});
  assert.strictEqual(d.g.phase, "night");
});

/* ---- rooms protocol ---- */
class FakeConn {
  constructor() { this.messages = []; this.handler = null; }
  send(obj) { this.messages.push(obj); }
  on(ev, fn) { if (ev === "message") this.handler = fn; }
  close() {}
  sendMsg(obj) { this.handler(JSON.stringify(obj)); }
}

test("rooms: sheriff state fields, action channel, unannounced masking, full game", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0, rnd: mulberry32(99),
    takeoverGraceMs: 0 });
  const conn = new FakeConn();
  rm.handleConnection(conn, []);
  const welcome = conn.messages.find((m) => m.type === "welcome");
  assert.strictEqual(welcome.sheriffEnabled, true);
  assert.strictEqual(welcome.sheriffDefaults["12-wolfbeauty"], true);
  assert.strictEqual(welcome.sheriffDefaults["6-rookie"], false);
  assert.strictEqual(welcome.sheriffDefaults["8-standard"], false);
  assert.strictEqual(welcome.sheriffDefaults["10-standard"], true);
  assert.ok(welcome.boards.includes("12-wolfbeauty"));
  assert.ok(welcome.boards.includes("12-white-wolf-king"));

  conn.sendMsg({ type: "create_room", board: "12-wolfbeauty", name: "房主" });
  const joined = conn.messages.find((m) => m.type === "room_joined");
  assert.ok(joined && joined.host);
  const room = rm.rooms.get(joined.code);
  let st = rm.stateFor(room, joined.seat);
  assert.strictEqual(st.sheriffEnabled, true, "12p sheriff default on in state");
  assert.strictEqual(st.sheriffSeat, 0);
  assert.strictEqual(st.badgeSwallowed, false);
  assert.deepStrictEqual(st.sheriffCandidates, []);
  assert.strictEqual(st.boomCountToday, 0);

  conn.sendMsg({ type: "start" });
  const g = room.game;
  const hostSeat = joined.seat;
  let guard = 0;
  let sawSignup = false;
  while (g.phase !== "ended" && guard++ < 900) {
    const host = g.bySeat(hostSeat);
    if (g.phase === "sheriff_signup") {
      sawSignup = true;
      // Unannounced night deaths are masked as alive in public state.
      st = rm.stateFor(room, hostSeat);
      for (const seat of g.unannouncedDeathSeats) {
        assert.strictEqual(st.players.find((p) => p.seat === seat).alive, true,
          "unannounced death masked seat " + seat);
      }
      assert.ok(st.players.every((p) => !("role" in p)), "no role leak");
      if (g.sheriffSignup[hostSeat] === undefined &&
          g._electionEligible.includes(hostSeat)) {
        conn.sendMsg({ type: "action", action: "sheriff_signup", run: false });
      } else break;
    } else if (g.phase === "sheriff_vote" || g.phase === "sheriff_pk_vote") {
      const pk = g.phase === "sheriff_pk_vote";
      if (g.sheriffVoters(pk).includes(hostSeat) && g.sheriffVotes[hostSeat] === undefined) {
        const cands = pk ? g.sheriffPkCandidates : g.sheriffCandidates;
        conn.sendMsg({ type: "sheriff_vote", target: cands[0] || 0 });
      } else break;
    } else if (g.pendingBadgeTransfer && g.pendingBadgeTransfer.fromSeat === hostSeat) {
      conn.sendMsg({ type: "action", action: "badge_transfer", target: 0 });
    } else if (g.pendingShot && g.pendingShot.seat === hostSeat) {
      conn.sendMsg({ type: "shot_action", target: 0 });
    } else if (g.phase === "night" && g.nightStep &&
               g.actorsFor(g.nightStep).some((p) => p.seat === hostSeat) &&
               !g.pending[hostSeat]) {
      const other = g.alive().find((p) => p.seat !== hostSeat).seat;
      const act = { guard: { kind: "guard", target: hostSeat },
        gargoyle: { kind: "gargoyle_check", target: other },
        wolves: { kind: "wolf_kill", target: other },
        wolf_beauty: { kind: "wolf_beauty_charm", target: other },
        witch: { kind: "witch" },
        seer: { kind: "seer_check", target: other },
        dreamer: { kind: "dream", target: other },
        crow: { kind: "crow_slander", target: null } }[g.nightStep];
      conn.sendMsg({ type: "night_action", action: act });
    } else if (["speech", "sheriff_speech", "sheriff_pk_speech",
                 "last_words", "boom_last_words"].includes(g.phase) &&
               g.currentSpeaker() === hostSeat) {
      conn.sendMsg({ type: "action", action: "end_speech" });
    } else if (g.phase === "vote" && host.alive && !host.idiotFlipped &&
               g.votes[hostSeat] === undefined) {
      const other = g.alive().find((p) => p.seat !== hostSeat);
      conn.sendMsg({ type: "vote", target: other ? other.seat : 0 });
    } else {
      assert.fail("stuck phase=" + g.phase + " step=" + g.nightStep +
        " speaker=" + g.currentSpeaker());
    }
  }
  assert.strictEqual(g.phase, "ended");
  assert.ok(sawSignup, "sheriff signup happened in 12p room");
  assert.ok(conn.messages.some((m) => m.type === "sheriff_signup_begin"));
  st = rm.stateFor(room, hostSeat);
  assert.ok("sheriffSeat" in st && "badgeSwallowed" in st && "boomCountToday" in st);
  assert.ok(Array.isArray(st.roles), "roles revealed after end");
  rm.dispose();
});

test("rooms: sheriff opt plumbing (10 off, 6 forced on still off, 8 on)", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  let r = rm.createRoom("10-standard", "a", null, false, null, false);
  assert.strictEqual(rm.stateFor(r.room, r.player.seat).sheriffEnabled, false);
  r = rm.createRoom("10-standard", "a", null, false, null, "optional");
  assert.strictEqual(rm.stateFor(r.room, r.player.seat).sheriffEnabled, true);
  r = rm.createRoom("6-rookie", "a", null, false, null, true);
  assert.strictEqual(rm.stateFor(r.room, r.player.seat).sheriffEnabled, false);
  r = rm.createRoom("8-standard", "a", null, false, null, true);
  assert.strictEqual(rm.stateFor(r.room, r.player.seat).sheriffEnabled, true);
  rm.dispose();
});

test("edge: withdrawn candidate skipped; duel by non-speaker resumes same speaker", () => {
  let d = fixedGame("12-standard", STD12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  d.signup([5, 10, 11]);
  // Seat 11 withdraws before its turn (5 speaking first).
  assert.strictEqual(d.g.currentSpeaker(), 5);
  assert.ok(d.g.submitSheriffWithdraw(11, false).ok);
  const speakers = [];
  while (d.g.phase === "sheriff_speech") {
    speakers.push(d.g.currentSpeaker());
    d.g.speechDone(d.g.currentSpeaker(), false);
  }
  assert.deepStrictEqual(speakers, [5, 10], "withdrawn 11 never speaks");
  assert.strictEqual(d.g.phase, "sheriff_vote");

  d = fixedGame("12-wolfbeauty", BEAUTY12);
  d.electSoleSheriff(5, { wolves: { kind: "wolf_kill", target: 9 },
    wolf_beauty: { kind: "wolf_beauty_charm", target: 10 } });
  const cur = d.g.currentSpeaker();
  assert.notStrictEqual(cur, 7, "knight is not current speaker in this setup");
  assert.ok(d.g.submitKnightDuel(7, 10, false).ok); // knight dies
  d.direction(); assert.strictEqual(d.g.phase, "speech");
  assert.strictEqual(d.g.currentSpeaker(), cur, "same speaker resumes");
});

test("edge: duel sheriff/beauty, hunter-shot beauty drag, unannounced-dead wolf boom", () => {
  // Duel the wolf sheriff: badge transfers, then night.
  let d = fixedGame("12-wolfbeauty", BEAUTY12);
  d.electSoleSheriff(1, { wolves: { kind: "wolf_kill", target: 9 },
    wolf_beauty: { kind: "wolf_beauty_charm", target: 10 } });
  assert.ok(d.g.submitKnightDuel(7, 1, false).ok);
  assert.strictEqual(d.g.phase, "badge_transfer");
  d.badge(5);
  assert.strictEqual(d.g.sheriffSeat, 5);
  assert.strictEqual(d.g.phase, "night");

  // Duel wolf beauty: charm skill does not fire on duel death.
  d = fixedGame("12-wolfbeauty", BEAUTY12);
  d.electSoleSheriff(5, { wolves: { kind: "wolf_kill", target: 9 },
    wolf_beauty: { kind: "wolf_beauty_charm", target: 10 } });
  assert.ok(d.g.submitKnightDuel(7, 4, false).ok);
  assert.strictEqual(d.g.bySeat(4).alive, false);
  assert.ok(d.g.bySeat(10).alive, "duel death: no charm drag");

  // Hunter shot kills beauty: charm drags (Bot 獵人槍殺）. Custom seats:
  // beauty board with hunter at 8 instead of guard.
  const custom = BEAUTY12.slice();
  custom[7] = "獵人";
  d = fixedGame("12-wolfbeauty", custom);
  d.night({ wolves: { kind: "wolf_kill", target: 8 },
    wolf_beauty: { kind: "wolf_beauty_charm", target: 10 } });
  d.signup([]);
  assert.ok(d.g.pendingShot && d.g.pendingShot.seat === 8);
  assert.ok(d.g.submitShot(8, 4, false).ok);
  assert.strictEqual(d.g.bySeat(4).alive, false);
  assert.strictEqual(d.g.bySeat(10).alive, false, "hunter-shot beauty drags charm");

  // Unannounced night-dead wolf candidate may boom during election.
  d = fixedGame("12-standard", STD12);
  d.night({ wolves: (seat) => ({ kind: "wolf_kill", target: seat === 1 ? 9 : 1 }) });
  assert.strictEqual(d.g.bySeat(1).alive, false);
  d.signup([1, 5]);
  d.sheriffSpeech({ 1: "boom" });
  assert.strictEqual(d.evs("wolf_boom")[0].ev.swallowedBadge, false);
  assert.strictEqual(d.g.electionPending, true);
  d.lastWordsAll();
  assert.strictEqual(d.g.phase, "night");
});

test("timers: phaseTimeoutMs>0 overrides all phases (badge timeout tears)", async () => {
  const players = STD12.map((_, k) => ({
    seat: k + 1, name: "P" + (k + 1), isBot: false, connected: true,
    ready: true, botTakeover: false,
  }));
  const events = [];
  const g = new Game("12-standard", players, (ev, only) => events.push({ ev, only }),
    { phaseTimeoutMs: 25, rnd: mulberry32(3) });
  g.dealRoles = () => STD12.slice();
  g.start();
  // Drive night + election synchronously before timers fire.
  let guard = 0;
  while (g.phase === "night" && guard++ < 20) {
    for (const a of g.actorsFor(g.nightStep)) {
      if (g.pending[a.seat]) continue;
      const act = g.nightStep === "wolves" ? { kind: "wolf_kill", target: 9 }
        : g.nightStep === "witch" ? { kind: "witch" }
        : { kind: "seer_check", target: 1 };
      g.submitNightAction(a.seat, act, false);
    }
  }
  assert.strictEqual(g.phase, "sheriff_signup");
  for (const s of g._electionEligible.slice()) g.submitSheriffSignup(s, s === 5, false);
  assert.strictEqual(g.phase, "sheriff_speech");
  g.speechDone(5, false);
  assert.strictEqual(g.phase, "last_words");
  g.speechDone(g.currentSpeaker(), false);
  assert.strictEqual(g.phase, "speech_direction");
  assert.ok(g.submitSpeechDirection(5, "forward", false).ok);
  assert.strictEqual(g.phase, "speech");
  assert.strictEqual(g.sheriffSeat, 5);
  // Exile sheriff synchronously: exile last words, then badge timer.
  while (g.phase === "speech") g.speechDone(g.currentSpeaker(), false);
  for (const p of g.eligibleVoters()) g.submitVote(p.seat, p.seat === 5 ? 0 : 5, false);
  assert.strictEqual(g.phase, "last_words");
  assert.strictEqual(g._lastWordsKind, "exile");
  g.speechDone(g.currentSpeaker(), false);
  assert.strictEqual(g.phase, "badge_transfer");
  await new Promise((r) => setTimeout(r, 40));
  assert.strictEqual(g.sheriffSeat, 0, "badge timeout tears");
  assert.strictEqual(g.phase, "night");
  g.dispose();
});
