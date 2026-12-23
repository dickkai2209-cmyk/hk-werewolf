"use strict";
/* HK狼人殺 batch-5 directed tests: 夢魘/血月獵魔/狼妃王子/單機械狼/
   假面舞會/詭術師 (27 real boards). Rules: assets/skills33.js b1,
   assets/skills33-b4.js （假面/舞者/詭術師）, assets/game.js
   （機械狼學習/通靈師）, role card No.17 （機械狼 learned skills).
   100-game all-bot simulation per new board included. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { Game, DECKS, wolfTeammatesFor } = require("../src/game-engine");

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NEW_BOARDS = ["12-nightmare", "12-bloodmoon", "12-wolflady",
  "12-mechwolf", "12-masquerade", "12-trickster"];

test("DECKS: 40 boards; /* ninefix63 wolf-spirit real */ batch-5 compositions match Bot game.js DECKS", () => {
  assert.strictEqual(Object.keys(DECKS).length, 40); /* ninefix63 */
  const src = fs.readFileSync(path.join(__dirname,
    "../../homepage-hotspots/assets/game.js"), "utf8");
  for (const board of NEW_BOARDS) {
    const m = src.match(new RegExp('"' + board + '": \\[([^\\]]*)\\]'));
    assert.ok(m, board + " in Bot DECKS");
    const botDeck = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    assert.deepStrictEqual(DECKS[board].slice().sort(), botDeck.slice().sort(), board);
  }
  // Frontend REAL_BOARDS (BASE+EXTRA) == server DECKS.
  const local = fs.readFileSync(path.join(__dirname,
    "../../homepage-hotspots/assets/local-room.js"), "utf8");
  const parseList = (name) => {
    const m = local.match(new RegExp("var " + name + " = \\[([^\\]]*)\\]"));
    assert.ok(m, name);
    return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  };
  const real = parseList("REAL_BOARDS_BASE").concat(parseList("REAL_BOARDS_EXTRA"));
  assert.deepStrictEqual(real.slice().sort(), Object.keys(DECKS).sort());
});

for (const board of NEW_BOARDS) {
  test("simulate 100 bot games to settlement: " + board, () => {
    let wolf = 0, good = 0;
    for (let i = 0; i < 100; i++) {
      const players = Array.from({ length: 12 }, (_, k) => ({
        seat: k + 1, name: "B" + (k + 1), isBot: true, connected: true,
        ready: true, botTakeover: false,
      }));
      const events = [];
      const g = new Game(board, players,
        (ev, only) => events.push({ ev, only }),
        { phaseTimeoutMs: 0, rnd: mulberry32(1000 + i * 7919) });
      g.start();
      assert.strictEqual(g.phase, "ended", board + " game " + i);
      assert.ok(g.winner === "wolf" || g.winner === "good");
      assert.ok(g.day <= 30, "day bound " + g.day);
      assert.deepStrictEqual(players.map((p) => p.role).sort(),
        DECKS[board].slice().sort(), "dealt deck");
      assert.strictEqual(
        events.filter((e) => e.ev.type === "game_over").length, 1);
      if (g.winner === "wolf") wolf++; else good++;
    }
    assert.strictEqual(wolf + good, 100);
    console.log(board, "wolf", wolf, "good", good);
  });
}

/* ---- directed driver: all-human, fixed seats, sheriff off ---- */
function fixedGame(board, roles, opts) {
  opts = opts || {};
  const players = roles.map((_, k) => ({
    seat: k + 1, name: "P" + (k + 1), isBot: false, connected: true,
    ready: true, botTakeover: false,
  }));
  const events = [];
  const g = new Game(board, players, (ev, only) => events.push({ ev, only }),
    { phaseTimeoutMs: 0, rnd: mulberry32(opts.seed || 7),
      sheriff: opts.sheriff !== undefined ? opts.sheriff : false });
  g.dealRoles = () => roles.slice();
  g.start();
  const evs = (type) => events.filter((e) => e.ev.type === type);
  const otherAlive = (seat) =>
    players.find((p) => p.alive && p.seat !== seat).seat;
  function night(choices) {
    choices = choices || {};
    let guard = 0;
    while (g.phase === "night" && guard++ < 25) {
      const step = g.nightStep;
      for (const actor of g.actorsFor(step)) {
        if (g.pending[actor.seat]) continue;
        let action = choices[step];
        if (typeof action === "function") action = action(actor.seat, g);
        if (!action) {
          if (step === "guard") action = { kind: "guard", target: null };
          else if (step === "wolves")
            action = { kind: "wolf_kill", target: otherAlive(actor.seat) };
          else if (step === "witch") action = { kind: "witch" };
          else if (step === "seer")
            action = { kind: "seer_check", target: otherAlive(actor.seat) };
          else if (step === "psychic")
            action = { kind: "psychic_check", target: otherAlive(actor.seat) };
          else if (step === "dreamer")
            action = { kind: "dream", target: otherAlive(actor.seat) };
          else if (step === "nightmare")
            action = { kind: "nightmare_fear", target: otherAlive(actor.seat) };
          else if (step === "wolf_lady")
            action = { kind: "wolf_lady_seal", target: otherAlive(actor.seat) };
          else if (step === "mech_learn")
            action = { kind: "mech_learn", target: otherAlive(actor.seat) };
          else if (step === "mech_skill")
            action = { kind: "mech_skill", target: null };
          else if (step === "hunter_demon")
            action = { kind: "hunter_demon_hunt", target: null };
          else if (step === "dancer") {
            const pool = players.filter((p) => p.alive &&
              !g.danceUsed.includes(p.seat)).map((p) => p.seat);
            action = { kind: "dancer_pool",
              targets: (pool.length >= 3 ? pool :
                players.filter((p) => p.alive).map((p) => p.seat)).slice(0, 3) };
          } else if (step === "mask")
            action = { kind: "mask_action", check: null, target: null };
          else if (step === "trickster")
            action = { kind: "trickster_swap",
              targets: g.trickEmptyLast
                ? players.filter((p) => p.alive &&
                    !g.trickUsed.includes(p.seat)).map((p) => p.seat).slice(0, 2)
                : [] };
          else if (step === "bloodmoon_return")
            action = { kind: "bloodmoon_return", target: otherAlive(actor.seat) };
          else if (step === "magician")
            action = { kind: "magician_swap", targets: null };
          else action = { kind: "pass", target: null };
        }
        const r = g.submitNightAction(actor.seat, action, false);
        assert.ok(r.ok, step + " by " + actor.seat + ": " + JSON.stringify(r));
      }
      if (!g.actorsFor(step).length) g.maybeAdvanceStep();
    }
    assert.ok(guard < 25, "night terminates");
  }
  function drainLastWords() {
    let guard = 0;
    while ((g.phase === "last_words" || g.phase === "boom_last_words") &&
        guard++ < 20) {
      assert.ok(g.speechDone(g.currentSpeaker(), false).ok);
    }
  }
  function speechAll() {
    drainLastWords();
    if (g.phase === "badge_transfer")
      g.submitBadgeTransfer(g.pendingBadgeTransfer.fromSeat, 0, false);
    if (g.phase === "speech_direction")
      assert.ok(g.submitSpeechDirection(g.sheriffSeat, "forward", false).ok);
    let guard = 0;
    while (g.phase === "speech" && guard++ < 40)
      assert.ok(g.speechDone(g.currentSpeaker(), false).ok);
  }
  function voteAll(map) {
    map = map || {};
    assert.strictEqual(g.phase, "vote");
    for (const p of g.eligibleVoters()) {
      const r = g.submitVote(p.seat,
        map[p.seat] !== undefined ? map[p.seat] : 0, false);
      assert.ok(r.ok, "vote " + p.seat + ": " + JSON.stringify(r));
    }
  }
  function voteOut(target) {
    const map = {};
    for (const p of g.eligibleVoters()) if (p.seat !== target) map[p.seat] = target;
    voteAll(map);
    drainLastWords();
  }
  return { g, players, events, evs, night, speechAll, voteAll, voteOut,
    drainLastWords };
}

const NM12 = DECKS["12-nightmare"];   // 1-3狼 4夢魘 5預 6女 7獵 8攝 9-12民
const BM12 = DECKS["12-bloodmoon"];   // 1-3狼 4血月 5預 6女 7獵魔 8白 9-12民
const WL12 = DECKS["12-wolflady"];    // 1-3狼 4狼妃 5預 6女 7守 8王子 9-12民
const MECH12 = DECKS["12-mechwolf"];  // 1-3狼 4機械 5守 6女 7獵 8通靈 9-12民
const MASK12 = DECKS["12-masquerade"];// 1-3狼 4假面 5預 6女 7白 8舞 9-12民
const TRICK12 = DECKS["12-trickster"];// 1-3狼 4詭術 5預 6女 7魔 8王子 9-12民

test("nightmare: fear nullifies seer, no repeat, feared hunter no shot", () => {
  const { g, players, evs, night, speechAll } = fixedGame("12-nightmare", NM12);
  // Night 1: fear seer(5); wolves kill villager 9; witch passes.
  night({ nightmare: { kind: "nightmare_fear", target: 5 },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 1 },
    dreamer: { kind: "dream", target: 10 } });
  assert.strictEqual(players[8].alive, false, "knife landed");
  assert.strictEqual(evs("seer_result").length, 0, "feared seer gets no result");
  speechAll();
  // Day vote: nobody out (abstain) via voteAll default in speechAll end.
  assert.strictEqual(g.phase, "vote");
  for (const p of g.eligibleVoters()) g.submitVote(p.seat, 0, false);
  assert.strictEqual(g.phase, "night");
  // Night 2: fear repeat rejected, then fear hunter(7), knife hunter.
  assert.strictEqual(g.nightStep, "nightmare");
  assert.strictEqual(
    g.submitNightAction(4, { kind: "nightmare_fear", target: 5 }, false).error,
    "fear_repeat");
  night({ nightmare: { kind: "nightmare_fear", target: 7 },
    wolves: { kind: "wolf_kill", target: 7 },
    seer: { kind: "seer_check", target: 1 },
    dreamer: { kind: "dream", target: 11 } });
  assert.strictEqual(players[6].alive, false, "hunter knifed");
  assert.strictEqual(evs("shot_pending").length, 0,
    "feared hunter cannot shoot that night");
  assert.strictEqual(evs("seer_result").length, 1, "seer works night 2");
  assert.strictEqual(evs("seer_result")[0].only, 5, "seer result private");
});

test("bloodmoon: boom seals gods next night, witch save still works", () => {
  const { g, players, evs, night, speechAll } = fixedGame("12-bloodmoon", BM12);
  night({ wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 1 } });
  assert.strictEqual(players[8].alive, false);
  speechAll();
  assert.strictEqual(g.phase, "vote");
  // Bloodmoon (4) booms during vote phase.
  assert.ok(g.submitWolfBoom(4, 0, false).ok);
  assert.strictEqual(evs("wolf_boom")[0].ev.bloodmoonSeal, true);
  // boom last words -> night 2 sealed.
  let guard = 0;
  while (g.phase === "boom_last_words" && guard++ < 5)
    g.speechDone(g.currentSpeaker(), false);
  assert.strictEqual(g.phase, "night");
  assert.strictEqual(g.sealedNight, 2);
  const seerResultsBefore = evs("seer_result").length;
  night({ wolves: { kind: "wolf_kill", target: 10 },
    witch: { kind: "witch", save: true },
    seer: { kind: "seer_check", target: 1 },
    hunter_demon: { kind: "hunter_demon_hunt", target: 1 } });
  assert.strictEqual(players[9].alive, true, "witch save works while sealed");
  assert.strictEqual(evs("seer_result").length, seerResultsBefore,
    "sealed seer gets no result");
  assert.strictEqual(players[0].alive, true, "sealed hunter-demon cannot hunt");
});

test("bloodmoon: hunter-demon poison immune, hunt wolf/good", () => {
  const { g, players, night, speechAll } = fixedGame("12-bloodmoon", BM12);
  night({ wolves: { kind: "wolf_kill", target: 9 },
    witch: { kind: "witch", poison: 7 },
    seer: { kind: "seer_check", target: 1 } });
  assert.strictEqual(players[6].alive, true, "hunter-demon immune to poison");
  assert.strictEqual(g.witchPoisonLeft, 0, "poison spent on immune target");
  speechAll();
  for (const p of g.eligibleVoters()) g.submitVote(p.seat, 0, false);
  // Night 2: hunt wolf 1.
  night({ wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 2 },
    hunter_demon: { kind: "hunter_demon_hunt", target: 1 } });
  assert.strictEqual(players[0].alive, false, "hunted wolf dies");
  speechAll();
  for (const p of g.eligibleVoters()) g.submitVote(p.seat, 0, false);
  // Night 3: hunt good 11 -> backlash.
  night({ wolves: { kind: "wolf_kill", target: 12 },
    seer: { kind: "seer_check", target: 2 },
    hunter_demon: { kind: "hunter_demon_hunt", target: 11 } });
  assert.strictEqual(players[6].alive, false, "hunting good backfires");
  assert.strictEqual(players[10].alive, true);
});

test("bloodmoon: last wolf exiled -> return knife decides", () => {
  const { g, players, evs, night, speechAll, voteOut } =
    fixedGame("12-bloodmoon", BM12);
  night({ wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 1 } });
  speechAll(); voteOut(1);
  night({ wolves: { kind: "wolf_kill", target: 5 },
    hunter_demon: { kind: "hunter_demon_hunt", target: null } });
  speechAll(); voteOut(2);
  night({ wolves: { kind: "wolf_kill", target: 6 },
    hunter_demon: { kind: "hunter_demon_hunt", target: null } });
  speechAll(); voteOut(3);
  // Only bloodmoon (4) left as wolf; gods 7/8 alive, villagers 10-12.
  night({ wolves: { kind: "wolf_kill", target: 7 },
    hunter_demon: { kind: "hunter_demon_hunt", target: null } });
  assert.strictEqual(players[6].alive, false);
  speechAll(); voteOut(4);
  assert.strictEqual(g.returnPending, true, "return pending, game not over");
  assert.notStrictEqual(g.phase, "ended");
  assert.strictEqual(evs("bloodmoon_return_pending").length, 1);
  // Return night: knife last god (8 idiot) -> god side wiped, wolf wins.
  night({ bloodmoon_return: { kind: "bloodmoon_return", target: 8 } });
  assert.strictEqual(players[7].alive, false, "return knife landed");
  assert.strictEqual(g.phase, "ended");
  assert.strictEqual(g.winner, "wolf", "god side wiped -> wolf");
});

test("wolflady: seal reflects seer and witch poison, consumed once", () => {
  const { g, players, evs, night, speechAll } = fixedGame("12-wolflady", WL12);
  // Night 1: seal villager 9; seer checks 9 -> reflected onto seer.
  night({ wolf_lady: { kind: "wolf_lady_seal", target: 9 },
    guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 9 } });
  assert.strictEqual(g.wolfLadyUsed, true, "reflect consumes seal");
  const sr = evs("seer_result");
  assert.strictEqual(sr.length, 1);
  assert.strictEqual(sr[0].ev.target, 5, "seer checked herself");
  assert.strictEqual(sr[0].ev.isWolf, false);
  assert.strictEqual(sr[0].only, 5);
  speechAll();
  for (const p of g.eligibleVoters()) g.submitVote(p.seat, 0, false);
  assert.strictEqual(g.nightStep, "guard", "no wolf_lady step after consumed");

  const f2 = fixedGame("12-wolflady", WL12);
  // Seal 9; witch poisons 9 -> poison reflects onto witch.
  f2.night({ wolf_lady: { kind: "wolf_lady_seal", target: 9 },
    guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 10 },
    witch: { kind: "witch", poison: 9 },
    seer: { kind: "seer_check", target: 1 } });
  assert.strictEqual(f2.players[5].alive, false, "witch poisoned herself");
  assert.strictEqual(f2.players[8].alive, true, "sealed target survives");
  assert.strictEqual(f2.g.wolfLadyUsed, true);
});

test("prince: exile auto-reverses into revote, immune that day", () => {
  const { g, players, evs, night, speechAll, voteAll, voteOut } =
    fixedGame("12-wolflady", WL12);
  night({ wolf_lady: { kind: "wolf_lady_seal", target: 9 },
    guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 1 } });
  speechAll();
  voteOut(8); // prince: daytime choice first (batch 6)
  assert.strictEqual(g.phase, "prince_choice", "prince choice pending");
  g.submitDayChoice(8, { kind: "prince", activate: true }, false);
  assert.strictEqual(g.phase, "vote", "revote after prince reversal");
  assert.strictEqual(players[7].alive, true);
  assert.strictEqual(evs("vote_result")[0].ev.princeReversed, 8);
  // Revote prince again -> immune, nobody exiled, night falls.
  voteOut(8);
  assert.strictEqual(players[7].alive, true, "prince immune on revote");
  assert.strictEqual(g.phase, "night");
  assert.strictEqual(evs("vote_result")[1].ev.princeImmune, 8);
  void voteAll;
});

test("mechwolf: hidden, learn psychic, psychic sees learned role", () => {
  const { g, players, evs, night, speechAll } = fixedGame("12-mechwolf", MECH12);
  // Secrecy: mech has no teammates, wolves do not list mech.
  assert.strictEqual(wolfTeammatesFor(players[3], players), null);
  assert.deepStrictEqual(wolfTeammatesFor(players[0], players), [1, 2, 3]);
  assert.strictEqual(g.knifeWolves().some((p) => p.seat === 4), false,
    "mech holds no knife while pack lives");
  assert.strictEqual(g.boomEligible(players[3]), false, "mech cannot boom");
  // Night 1: learn psychic (8); psychic checks mech -> shows 通靈師.
  night({ mech_learn: { kind: "mech_learn", target: 8 },
    guard: { kind: "guard", target: 8 },
    wolves: { kind: "wolf_kill", target: 9 },
    psychic: { kind: "psychic_check", target: 4 } });
  assert.strictEqual(g.mechLearnedRole, "通靈師");
  const mr = evs("mech_result");
  assert.strictEqual(mr.length, 1);
  assert.strictEqual(mr[0].only, 4, "learn result private to mech");
  const pr = evs("psychic_result");
  assert.strictEqual(pr.length, 1);
  assert.strictEqual(pr[0].ev.role, "通靈師", "psychic sees learned role");
  assert.strictEqual(pr[0].only, 8);
  speechAll();
  for (const p of g.eligibleVoters()) g.submitVote(p.seat, 0, false);
  // Night 2: mech checks guard (5) exactly.
  night({ guard: { kind: "guard", target: 6 },
    wolves: { kind: "wolf_kill", target: 10 },
    psychic: { kind: "psychic_check", target: 1 },
    mech_skill: { kind: "mech_skill", target: 5 } });
  const cr = evs("mech_check_result");
  assert.strictEqual(cr.length, 1);
  assert.strictEqual(cr[0].ev.role, "守衛");
  assert.strictEqual(cr[0].only, 4);
});

test("mechwolf: learned hunter shoots, learned guard blocks knife", () => {
  const f = fixedGame("12-mechwolf", MECH12);
  f.night({ mech_learn: { kind: "mech_learn", target: 7 },
    guard: { kind: "guard", target: 8 },
    wolves: { kind: "wolf_kill", target: 4 },
    psychic: { kind: "psychic_check", target: 1 } });
  // Mech knifed night 1: deferred shot after announce.
  assert.strictEqual(f.players[3].alive, false);
  assert.strictEqual(f.evs("shot_pending").length, 1,
    "learned hunter shot pending");
  assert.ok(f.g.submitShot(4, 8, false).ok);
  assert.strictEqual(f.players[7].alive, false, "shot landed on psychic");

  const f2 = fixedGame("12-mechwolf", MECH12);
  f2.night({ mech_learn: { kind: "mech_learn", target: 5 },
    guard: { kind: "guard", target: 8 },
    wolves: { kind: "wolf_kill", target: 9 },
    psychic: { kind: "psychic_check", target: 1 } });
  f2.speechAll();
  for (const p of f2.g.eligibleVoters()) f2.g.submitVote(p.seat, 0, false);
  // Night 2: mech guards 10, wolves knife 10, witch saves (not spent).
  f2.night({ guard: { kind: "guard", target: 6 },
    wolves: { kind: "wolf_kill", target: 10 },
    witch: { kind: "witch", save: true },
    psychic: { kind: "psychic_check", target: 2 },
    mech_skill: { kind: "mech_skill", target: 10 } });
  assert.strictEqual(f2.players[9].alive, true, "mech guard blocks knife");
  assert.strictEqual(f2.g.witchSaveLeft, 1, "save not spent through protect");
});

test("mechwolf: sole wolf inherits knife; learned witch poison once", () => {
  const f = fixedGame("12-mechwolf", MECH12);
  f.night({ mech_learn: { kind: "mech_learn", target: 6 },
    guard: { kind: "guard", target: 8 },
    wolves: { kind: "wolf_kill", target: 9 },
    psychic: { kind: "psychic_check", target: 1 } });
  f.speechAll(); f.voteOut(1);
  f.night({ guard: { kind: "guard", target: 7 },
    wolves: { kind: "wolf_kill", target: 5 },
    psychic: { kind: "psychic_check", target: 2 },
    mech_skill: { kind: "mech_skill", target: 11 } });
  assert.strictEqual(f.players[10].alive, false, "mech poison landed");
  assert.strictEqual(f.g.mechPoisonLeft, 0);
  f.speechAll(); f.voteOut(2);
  f.night({ guard: { kind: "guard", target: 8 },
    wolves: { kind: "wolf_kill", target: 12 },
    psychic: { kind: "psychic_check", target: 3 } });
  assert.strictEqual(f.g.phase, "speech", "no mech_skill after poison spent");
  f.speechAll(); f.voteOut(3);
  // Pack dead: mech is sole wolf and knives.
  assert.deepStrictEqual(f.g.knifeWolves().map((p) => p.seat), [4]);
  f.night({ guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 8 },
    psychic: { kind: "psychic_check", target: 4 } });
  assert.strictEqual(f.players[7].alive, false, "sole mech knife landed");
});

test("masquerade: dance minority, mask flip, pool protect, poison immune", () => {
  const { g, players, evs, night, speechAll } =
    fixedGame("12-masquerade", MASK12);
  assert.strictEqual(wolfTeammatesFor(players[3], players), null,
    "mask hidden from pack");
  assert.deepStrictEqual(wolfTeammatesFor(players[0], players), [1, 2, 3]);
  assert.strictEqual(g.boomEligible(players[3]), false, "mask cannot boom");
  night({ wolves: { kind: "wolf_kill", target: 9 },
    witch: { kind: "witch", poison: 4 },
    seer: { kind: "seer_check", target: 1 } });
  assert.strictEqual(players[3].alive, true, "mask immune to poison");
  assert.strictEqual(g.witchPoisonLeft, 0, "poison spent");
  speechAll();
  for (const p of g.eligibleVoters()) g.submitVote(p.seat, 0, false);
  // Night 2: pool [1 wolf, 5 seer, 8 dancer]; dancer in pool protects
  // pool from knife (knife 5 blocked); mask flips seer to wolf side ->
  // pool counts wolf 2 (1 + flipped 5) vs good 1 (8): dancer minority dies.
  night({ wolves: { kind: "wolf_kill", target: 5 },
    seer: { kind: "seer_check", target: 2 },
    dancer: { kind: "dancer_pool", targets: [1, 5, 8] },
    mask: { kind: "mask_action", check: 5, target: 5 } });
  assert.strictEqual(players[4].alive, true, "pool protect blocked knife");
  assert.strictEqual(players[7].alive, false, "dance minority (dancer) dies");
  assert.strictEqual(players[0].alive, true);
  const mr = evs("mask_result");
  assert.strictEqual(mr.length, 1);
  assert.strictEqual(mr[0].ev.inPool, true);
  assert.strictEqual(mr[0].only, 4, "mask check private");
  speechAll();
  for (const p of g.eligibleVoters()) g.submitVote(p.seat, 0, false);
  // Night 3: dancer dead, no dancer/mask steps.
  assert.strictEqual(g.nightStep, "wolves");
});

test("trickster: swap exile death, empty-swap repeat, magician cancel", () => {
  const { g, players, evs, night, speechAll, voteOut } =
    fixedGame("12-trickster", TRICK12);
  // Night 1: swap pair [9,10]; knife 11.
  night({ trickster: { kind: "trickster_swap", targets: [9, 10] },
    wolves: { kind: "wolf_kill", target: 11 },
    seer: { kind: "seer_check", target: 1 } });
  speechAll();
  voteOut(9); // exiled 9 swaps onto 10
  assert.strictEqual(players[8].alive, true, "swap saves exiled seat");
  assert.strictEqual(players[9].alive, false, "partner exiled instead");
  assert.strictEqual(evs("vote_result")[0].ev.trickSwappedFrom, 9);
  // Night 2: empty swap; night 3 empty again rejected.
  night({ trickster: { kind: "trickster_swap", targets: [] },
    wolves: { kind: "wolf_kill", target: 12 },
    seer: { kind: "seer_check", target: 2 } });
  speechAll();
  for (const p of g.eligibleVoters()) g.submitVote(p.seat, 0, false);
  assert.strictEqual(g.nightStep, "trickster");
  assert.strictEqual(
    g.submitNightAction(4, { kind: "trickster_swap", targets: [] }, false).error,
    "trick_empty_repeat");
  // Same pair as magician cancels both: trick [5,6], magician [6,5].
  night({ trickster: { kind: "trickster_swap", targets: [5, 6] },
    magician: { kind: "magician_swap", targets: [6, 5] },
    wolves: { kind: "wolf_kill", target: 8 },
    seer: { kind: "seer_check", target: 3 } });
  assert.strictEqual(g.trickSwap, null, "trick swap cancelled");
  assert.deepStrictEqual(g.magicianSwapped, [], "magician seats not consumed");
  assert.strictEqual(players[7].alive, false, "knife not redirected");
});
