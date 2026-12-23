"use strict";
/* HK狼人殺 batch-6 directed tests: 雙機械狼/雙重幻影/真黑夜傳說/
   狼父狼女 (31 real boards) + 白天選擇通道 (王子發動/唔發動、
   狼女/聖徒方向帶走). Rules: assets/skills33-b2.js （大機/小機/
   覺醒機械狼/幻影侍衞）, assets/skills33-b4.js （狼父/狼女/聖僧/
   聖徒/夜魘/吸血鬼/神父）, assets/skills33.js b1 （王子 pendingPrince).
   100-game all-bot simulation per new board included. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { Game, DECKS, wolfTeammatesFor } = require("../src/game-engine");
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

const NEW_BOARDS = ["12-doublemech", "12-phantom", "12-darknight",
  "12-wolffamily"];

test("DECKS: 40 boards; /* ninefix63 wolf-spirit real */ batch-6 compositions match Bot game.js DECKS", () => {
  assert.strictEqual(Object.keys(DECKS).length, 40); /* ninefix63 */
  const src = fs.readFileSync(path.join(__dirname,
    "../../homepage-hotspots/assets/game.js"), "utf8");
  for (const board of NEW_BOARDS) {
    const m = src.match(new RegExp('"' + board + '": \\[([^\\]]*)\\]'));
    assert.ok(m, board + " in Bot DECKS");
    const botDeck = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    assert.deepStrictEqual(DECKS[board].slice().sort(), botDeck.slice().sort(), board);
  }
  // Batch-8 boards are in (39/39).
  for (const b of ["12-narnia", "12-supertrader", "12-qin", "12-oz",
      "12-bride", "12-shadow", "12-zombie", "10-cupids"])
    assert.ok(DECKS[b], b + " real");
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

/* ---- directed driver: all-human (optional bot seats), fixed seats ---- */
function fixedGame(board, roles, opts) {
  opts = opts || {};
  const botSeats = opts.botSeats || [];
  const players = roles.map((_, k) => ({
    seat: k + 1, name: "P" + (k + 1), isBot: botSeats.includes(k + 1),
    connected: true, ready: true, botTakeover: false,
  }));
  const events = [];
  const g = new Game(board, players, (ev, only) => events.push({ ev, only }),
    { phaseTimeoutMs: opts.phaseTimeoutMs !== undefined
        ? opts.phaseTimeoutMs : 0,
      rnd: mulberry32(opts.seed || 7),
      sheriff: opts.sheriff !== undefined ? opts.sheriff : false });
  g.dealRoles = () => roles.slice();
  g.start();
  const evs = (type) => events.filter((e) => e.ev.type === type);
  const otherAlive = (seat) =>
    players.find((p) => p.alive && p.seat !== seat).seat;
  function night(choices) {
    choices = choices || {};
    let guard = 0;
    while (g.phase === "night" && guard++ < 30) {
      const step = g.nightStep;
      for (const actor of g.actorsFor(step)) {
        if (g.pending[actor.seat]) continue;
        if (actor.isBot || actor.botTakeover) continue; // bot acted already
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
          else if (step === "gargoyle")
            action = { kind: "gargoyle_check", target: otherAlive(actor.seat) };
          else if (step === "mech2_learn") {
            const want = actor.role === "覺醒機械狼" ? 2 : 1;
            action = { kind: "mech2_learn", targets: players
              .filter((p) => p.alive && p.seat !== actor.seat)
              .map((p) => p.seat).slice(0, want) };
          } else if (step === "mech2_skill")
            action = { kind: "mech2_skill", identityIdx: 0, target: null };
          else if (step === "phantom")
            action = { kind: "phantom_form", form: "guard", target: actor.seat };
          else if (step === "wolf_father")
            action = g.fatherDevourNight === g.day
              ? { kind: "wolf_father_devour", target: otherAlive(actor.seat) }
              : { kind: "wolf_father_gaze", targets: players
                  .filter((p) => p.alive && p.seat !== actor.seat &&
                    p.seat !== g.familyMateFor(actor) &&
                    !g.gazeUsed.includes(p.seat))
                  .map((p) => p.seat).slice(0, 2) };
          else if (step === "wolf_daughter")
            action = { kind: "wolf_daughter_gaze", targets: players
              .filter((p) => p.alive && p.seat !== actor.seat &&
                !g.gazeUsed.includes(p.seat))
              .map((p) => p.seat).slice(0, 2) };
          else if (step === "saint")
            action = { kind: "saint_redeem",
              target: players.find((p) => p.alive && p.seat !== actor.seat &&
                p.seat !== g.saintLast).seat };
          else if (step === "monk")
            action = { kind: "monk",
              targets: g.day <= 2 ? players.filter((p) => p.alive)
                .map((p) => p.seat).slice(0, 2) : null,
              target: g.day >= 2 ? players.find((p) => p.alive &&
                p.seat !== actor.seat && p.seat !== g.monkSanctionLast).seat
                : null };
          else if (step === "priest")
            action = { kind: "priest_holy",
              target: players.find((p) => p.alive && p.seat !== actor.seat &&
                p.seat !== g.priestLast).seat };
          else if (step === "demon")
            action = { kind: "demon_possess",
              target: players.find((p) => p.alive &&
                !g.possessedUsed.includes(p.seat)).seat };
          else if (step === "wolf_lady")
            action = { kind: "wolf_lady_seal", target: otherAlive(actor.seat) };
          else action = { kind: "pass", target: null };
        }
        const r = g.submitNightAction(actor.seat, action, false);
        assert.ok(r.ok, step + " by " + actor.seat + ": " + JSON.stringify(r));
      }
      if (!g.actorsFor(step).length) g.maybeAdvanceStep();
    }
    assert.ok(guard < 30, "night terminates");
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
      if (p.isBot || p.botTakeover) continue; // bot voted at vote_begin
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
  function abstain() { voteAll({}); }
  return { g, players, events, evs, night, speechAll, voteAll, voteOut,
    abstain, drainLastWords };
}

const DM12 = DECKS["12-doublemech"]; // 1-2狼 3大機 4小機 5守 6女 7獵 8通靈 9-12民
const PH12 = DECKS["12-phantom"];    // 1-2狼 3覺醒 4石像 5幻影 6女 7獵 8通靈 9-12民
const DK12 = DECKS["12-darknight"];  // 1-2狼 3夜魘 4吸血 5預 6女 7守 8神父 9-12民
const WF12 = DECKS["12-wolffamily"]; // 1-2狼 3狼父 4狼女 5預 6女 7聖僧 8聖徒 9-12民
const WL12 = DECKS["12-wolflady"];   // 1-3狼 4狼妃 5預 6女 7守 8王子 9-12民

test("doublemech: hidden mechs, learn psychic/guard, private results", () => {
  const { g, players, evs, night, speechAll, abstain } =
    fixedGame("12-doublemech", DM12);
  assert.strictEqual(wolfTeammatesFor(players[2], players), null);
  assert.strictEqual(g.wolfTeammates(3), null, "大機 hidden");
  assert.strictEqual(g.wolfTeammates(4), null, "小機 hidden");
  assert.deepStrictEqual(g.wolfTeammates(1), [1, 2], "pack excludes mechs");
  assert.strictEqual(g.boomEligible(players[2]), false, "大機 cannot boom");
  assert.strictEqual(g.boomEligible(players[3]), false, "小機 cannot boom");
  assert.deepStrictEqual(g.knifeWolves().map((p) => p.seat), [1, 2]);
  // Night 1: 大機 learns psychic(8), 小機 learns guard(5).
  night({ mech2_learn: (seat) => ({ kind: "mech2_learn",
      targets: [seat === 3 ? 8 : 5] }),
    guard: { kind: "guard", target: 8 },
    wolves: { kind: "wolf_kill", target: 9 },
    psychic: { kind: "psychic_check", target: 3 } });
  assert.strictEqual(players[8].alive, false, "knife landed");
  const mr = evs("mech2_result");
  assert.strictEqual(mr.length, 2);
  assert.strictEqual(mr.find((e) => e.only === 3).ev.learned[0].role, "通靈師");
  assert.strictEqual(mr.find((e) => e.only === 4).ev.learned[0].role, "守衛");
  const pr = evs("psychic_result");
  assert.strictEqual(pr[0].ev.role, "通靈師", "psychic sees learned role");
  assert.strictEqual(pr[0].only, 8);
  speechAll(); abstain();
  // Night 2: 大機 checks guard(5); 小機 guards 10, knife 10 + witch
  // save -> hard protect blocks, save not spent.
  night({ guard: { kind: "guard", target: 6 },
    wolves: { kind: "wolf_kill", target: 10 },
    witch: { kind: "witch", save: true },
    psychic: { kind: "psychic_check", target: 1 },
    mech2_skill: (seat) => seat === 3
      ? { kind: "mech2_skill", target: 5 }
      : { kind: "mech2_skill", target: 10 } });
  assert.strictEqual(players[9].alive, true, "mech guard blocks knife");
  assert.strictEqual(g.witchSaveLeft, 1, "save not spent through protect");
  const cr = evs("mech2_check_result");
  assert.strictEqual(cr.length, 1);
  assert.strictEqual(cr[0].ev.role, "守衛");
  assert.strictEqual(cr[0].only, 3, "mech check private");
});

test("doublemech: both learn wolf -> 小機 joins pack, invincible knife", () => {
  const { g, players, evs, night, speechAll, abstain } =
    fixedGame("12-doublemech", DM12);
  night({ mech2_learn: (seat) => ({ kind: "mech2_learn",
      targets: [seat === 3 ? 1 : 2] }),
    guard: { kind: "guard", target: 8 },
    wolves: { kind: "wolf_kill", target: 9 },
    psychic: { kind: "psychic_check", target: 5 } });
  speechAll(); abstain();
  // Night 2: 小機 in pack + knife pool, 大機 still hidden.
  assert.deepStrictEqual(g.wolfTeammates(4), [1, 2, 4]);
  assert.strictEqual(g.wolfTeammates(3), null);
  assert.deepStrictEqual(g.knifeWolves().map((p) => p.seat), [1, 2, 4]);
  const joined = evs("wolf_team_joined");
  assert.ok(joined.length >= 1 && joined.every((e) => [1, 2, 4].includes(e.only)),
    "join announced to pack only");
  // Invincible knife: guard + witch save on 10, still dies.
  night({ guard: { kind: "guard", target: 10 },
    wolves: { kind: "wolf_kill", target: 10 },
    witch: { kind: "witch", save: true },
    psychic: { kind: "psychic_check", target: 6 } });
  assert.strictEqual(players[9].alive, false, "invincible knife bypasses guard+save");
});

test("doublemech: 大機 learned wolf double-knives after small wolves out", () => {
  const { g, players, night, speechAll, abstain, voteOut } =
    fixedGame("12-doublemech", DM12);
  night({ mech2_learn: (seat) => ({ kind: "mech2_learn",
      targets: [seat === 3 ? 1 : 8] }),
    guard: { kind: "guard", target: 8 },
    wolves: { kind: "wolf_kill", target: 9 },
    psychic: { kind: "psychic_check", target: 5 } });
  speechAll(); voteOut(1);
  night({ guard: { kind: "guard", target: 6 },
    wolves: { kind: "wolf_kill", target: 10 },
    psychic: { kind: "psychic_check", target: 2 },
    mech2_skill: { kind: "mech2_skill", target: 5 } });
  speechAll(); voteOut(2);
  // Small wolves out: 大機 knife+double, 小機 single knife.
  assert.deepStrictEqual(g.knifeWolves().map((p) => p.seat), [3, 4]);
  assert.strictEqual(g.mechs[3].doubleUnlocked, true);
  night({ guard: { kind: "guard", target: 5 },
    wolves: (seat) => seat === 3
      ? { kind: "wolf_kill", target: 11, targets: [11, 12] }
      : { kind: "wolf_kill", target: 11 },
    psychic: { kind: "psychic_check", target: 6 },
    mech2_skill: { kind: "mech2_skill", target: 7 } });
  assert.strictEqual(players[10].alive, false, "main knife landed");
  assert.strictEqual(players[11].alive, false, "double knife landed");
  void abstain;
});

test("phantom: awakened two identities, switch locks, phantom forms", () => {
  const { g, players, evs, night, speechAll, abstain } =
    fixedGame("12-phantom", PH12);
  assert.strictEqual(g.wolfTeammates(3), null, "覺醒 hidden");
  assert.deepStrictEqual(g.wolfTeammates(1), [1, 2], "pack excludes awakened/gargoyle");
  assert.strictEqual(g.boomEligible(players[2]), false);
  // Night 1: awakened learns psychic(8)+hunter(7); phantom guards 8,
  // knife 8 blocked; psychic checks awakened -> slot0 通靈師；
  // gargoyle checks phantom -> exact role, private.
  night({ mech2_learn: { kind: "mech2_learn", targets: [8, 7] },
    phantom: { kind: "phantom_form", form: "guard", target: 8 },
    wolves: { kind: "wolf_kill", target: 8 },
    gargoyle: { kind: "gargoyle_check", target: 5 },
    psychic: { kind: "psychic_check", target: 3 } });
  assert.strictEqual(players[7].alive, true, "phantom guard blocks knife");
  assert.strictEqual(evs("psychic_result")[0].ev.role, "通靈師");
  const gr = evs("gargoyle_result");
  assert.strictEqual(gr[0].ev.role, "幻影侍衞");
  assert.strictEqual(gr[0].only, 4);
  speechAll(); abstain();
  // Night 2: phantom hunter form hunts wolf 1 (witch poison on
  // phantom immune); awakened identity 0 checks gargoyle(4).
  night({ phantom: { kind: "phantom_form", form: "hunter", target: 1 },
    wolves: { kind: "wolf_kill", target: 9 },
    witch: { kind: "witch", poison: 5 },
    gargoyle: { kind: "gargoyle_check", target: 6 },
    mech2_skill: { kind: "mech2_skill", identityIdx: 0, target: 4 },
    psychic: { kind: "psychic_check", target: 2 } });
  assert.strictEqual(players[0].alive, false, "phantom hunt kills wolf");
  assert.strictEqual(players[4].alive, true, "hunter form poison immune");
  assert.strictEqual(g.witchPoisonLeft, 0, "poison spent");
  const cr = evs("mech2_check_result");
  assert.strictEqual(cr.length, 1);
  assert.strictEqual(cr[0].ev.role, "石像鬼");
  assert.strictEqual(cr[0].only, 3);
  speechAll(); abstain();
  // Night 3: awakened switches to hunter identity -> locked (no
  // check); phantom guard form again (guardLast reset by hunter night).
  night({ phantom: { kind: "phantom_form", form: "guard", target: 10 },
    wolves: { kind: "wolf_kill", target: 10 },
    gargoyle: { kind: "gargoyle_check", target: 7 },
    mech2_skill: { kind: "mech2_skill", identityIdx: 1, target: 2 },
    psychic: { kind: "psychic_check", target: 6 } });
  assert.strictEqual(players[9].alive, true, "phantom guard blocks again");
  assert.strictEqual(evs("mech2_check_result").length, 1,
    "switching identity locks active skill");
  assert.strictEqual(g.mechs[3].locked, true);
});

test("darknight: possess reflect, holy light, priest poison immune", () => {
  const { g, players, evs, night, speechAll, abstain } =
    fixedGame("12-darknight", DK12);
  assert.strictEqual(g.wolfTeammates(4), null, "吸血鬼 hidden");
  assert.deepStrictEqual(g.wolfTeammates(1), [1, 2, 3], "夜魘 in pack");
  assert.strictEqual(g.boomEligible(players[2]), false, "夜魘 cannot boom");
  assert.strictEqual(g.boomEligible(players[3]), false, "吸血鬼 cannot boom");
  // Night 1: demon knives with pack; witch poisons priest (immune).
  night({ guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 9 },
    witch: { kind: "witch", poison: 8 },
    seer: { kind: "seer_check", target: 4 } });
  assert.strictEqual(players[7].alive, true, "priest poison immune");
  assert.strictEqual(g.witchPoisonLeft, 0);
  assert.strictEqual(evs("seer_result")[0].ev.isWolf, true, "vampire reads wolf");
  speechAll(); abstain();
  // Night 2: demon possesses guard(7); guard guards 7 -> reflect
  // death; priest holy on demon(3) -> dies, priest loses light.
  assert.deepStrictEqual(g.knifeWolves().map((p) => p.seat), [1, 2],
    "demon no knife from night 2");
  night({ demon: { kind: "demon_possess", target: 7 },
    guard: { kind: "guard", target: 7 },
    priest: { kind: "priest_holy", target: 3 },
    wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 1 } });
  assert.strictEqual(players[6].alive, false, "guard reflect death");
  assert.strictEqual(players[2].alive, false, "holy light kills demon");
  assert.strictEqual(g.priestLost, true);
  const deaths = evs("day_announce").at(-1).ev.deaths;
  assert.ok(deaths.some((d) => d.seat === 7 && d.cause === "possess_reflect"));
  assert.ok(deaths.some((d) => d.seat === 3 && d.cause === "holy_light"));
  const pr = evs("priest_result");
  assert.strictEqual(pr[0].ev.result, "holy_kill");
  assert.strictEqual(pr[0].only, 8, "priest result private");
});

test("darknight: vampire two lives (knife + exile), holy ignores lives", () => {
  const f = fixedGame("12-darknight", DK12);
  f.night({ guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 4 },
    seer: { kind: "seer_check", target: 1 } });
  assert.strictEqual(f.players[3].alive, true, "first knife only loses a life");
  assert.strictEqual(f.g.vampireLives, 1);
  const vr = f.evs("vampire_result");
  assert.strictEqual(vr.length, 1);
  assert.strictEqual(vr[0].only, 4, "life loss private to vampire");
  assert.strictEqual(f.evs("day_announce")[0].ev.peaceful, true,
    "unannounced: peaceful night");
  f.speechAll(); f.voteOut(4);
  assert.strictEqual(f.players[3].alive, false, "second death is real");
  assert.strictEqual(f.g.phase, "night");

  // Exile first: survives, no last words, straight to night.
  const f2 = fixedGame("12-darknight", DK12);
  f2.night({ guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 1 } });
  f2.speechAll(); f2.voteOut(4);
  assert.strictEqual(f2.players[3].alive, true, "exiled vampire survives first life");
  assert.strictEqual(f2.g.phase, "night", "no last words for survivor");

  // Holy light kills through both lives.
  const f3 = fixedGame("12-darknight", DK12);
  f3.night({ guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 1 } });
  f3.speechAll(); f3.abstain();
  f3.night({ demon: { kind: "demon_possess", target: 5 },
    guard: { kind: "guard", target: 6 },
    priest: { kind: "priest_holy", target: 4 },
    wolves: { kind: "wolf_kill", target: 10 },
    seer: { kind: "seer_check", target: 2 } });
  assert.strictEqual(f3.players[3].alive, false, "holy light ignores two lives");
  assert.strictEqual(f3.g.vampireLives, 0);
});

test("wolffamily: gaze linked exile, sanction immunity, monk milk", () => {
  const { g, players, evs, night, speechAll, abstain, voteOut } =
    fixedGame("12-wolffamily", WF12);
  assert.strictEqual(g.wolfTeammates(3), null, "狼父 hidden");
  assert.deepStrictEqual(g.wolfTeammates(4), [1, 2, 4], "狼女 in pack");
  assert.strictEqual(g.familyMateFor(players[2]), 4);
  assert.strictEqual(g.familyMateFor(players[3]), 3);
  assert.strictEqual(g.boomEligible(players[2]), false);
  assert.strictEqual(g.boomEligible(players[3]), false);
  // Night 1: gaze [9,10]; saint redeems wolf 1 (safe); monk shield
  // [5,6,8] -> limit 2 (saint did not redeem monk).
  night({ wolf_father: { kind: "wolf_father_gaze", targets: [9, 10] },
    saint: { kind: "saint_redeem", target: 1 },
    monk: { kind: "monk", targets: [5, 6, 8], target: null },
    wolves: { kind: "wolf_kill", target: 11 },
    seer: { kind: "seer_check", target: 3 } });
  assert.strictEqual(g.saintShielded, false, "3rd shield seat is reserve only");
  const gz = evs("gaze_result");
  assert.strictEqual(gz.length, 1);
  assert.strictEqual(gz[0].only, 3, "gaze private to father");
  speechAll(); voteOut(9);
  assert.strictEqual(players[8].alive, false, "exiled gaze member dies");
  assert.strictEqual(players[9].alive, false, "linked gaze member exiled too");
  assert.strictEqual(evs("vote_result")[0].ev.linkedExile, 10);
  // Night 2: gaze [12,5]; monk shield [5,8] + sanction 1.
  night({ wolf_father: { kind: "wolf_father_gaze", targets: [12, 5] },
    saint: { kind: "saint_redeem", target: 2 },
    monk: { kind: "monk", targets: [5, 8], target: 1 },
    wolves: { kind: "wolf_kill", target: 6 },
    seer: { kind: "seer_check", target: 4 } });
  assert.strictEqual(g.saintShielded, true, "shield includes saint");
  speechAll(); voteOut(1); // sanctioned seat exiled -> voters immune
  assert.strictEqual(g.sanctionImmuneNight, 3);
  assert.ok(g.sanctionImmune.includes(5), "voter 5 sanction-immune");
  // Night 3: knife voter 5 -> sanction immunity blocks.
  night({ wolf_father: { kind: "wolf_father_gaze", targets: [2, 7] },
    saint: { kind: "saint_redeem", target: 3 },
    monk: { kind: "monk", targets: null, target: 2 },
    wolves: { kind: "wolf_kill", target: 5 },
    seer: { kind: "seer_check", target: 2 } });
  assert.strictEqual(players[4].alive, true, "sanction immunity blocks knife");
  void abstain;

  // Monk shield + witch save on same target: milk-through dies.
  const f2 = fixedGame("12-wolffamily", WF12);
  f2.night({ wolf_father: { kind: "wolf_father_gaze", targets: [10, 12] },
    saint: { kind: "saint_redeem", target: 1 },
    monk: { kind: "monk", targets: [9, 5], target: null },
    wolves: { kind: "wolf_kill", target: 9 },
    witch: { kind: "witch", save: true },
    seer: { kind: "seer_check", target: 1 } });
  assert.strictEqual(f2.players[8].alive, false, "shield+save milk-through");
  assert.strictEqual(f2.g.witchSaveLeft, 0, "save spent");
});

test("wolffamily: daughter direction choice, father devour joins pack", () => {
  const { g, players, evs, night, speechAll, voteOut } =
    fixedGame("12-wolffamily", WF12);
  night({ wolf_father: { kind: "wolf_father_gaze", targets: [9, 10] },
    saint: { kind: "saint_redeem", target: 1 },
    monk: { kind: "monk", targets: [5, 6], target: null },
    wolves: { kind: "wolf_kill", target: 11 },
    seer: { kind: "seer_check", target: 1 } });
  speechAll();
  // Exile 狼女 (4): direction choice pauses before last words.
  const map = {};
  for (const p of g.eligibleVoters()) if (p.seat !== 4) map[p.seat] = 4;
  for (const p of g.eligibleVoters()) g.submitVote(p.seat, map[p.seat] || 0, false);
  assert.ok(g.pendingDayChoice && g.pendingDayChoice.seat === 4,
    "direction choice pending");
  const prompt = evs("day_choice_prompt");
  assert.strictEqual(prompt.length, 1);
  assert.strictEqual(prompt[0].only, 4, "direction prompt private");
  // Reverse from 4: 3父 2狼 1狼 12民 -> 12 dies.
  assert.ok(g.submitDayChoice(4, { kind: "direction", direction: "reverse" }, false).ok);
  assert.strictEqual(players[11].alive, false, "nearest villager reverse dies");
  assert.strictEqual(evs("day_choice_result")[0].ev.target, 12);
  // Drain exile last words -> night 2: father devours and joins.
  let guard = 0;
  while (g.phase === "last_words" && guard++ < 10)
    g.speechDone(g.currentSpeaker(), false);
  assert.strictEqual(g.phase, "night");
  assert.strictEqual(g.fatherDevourNight, 2);
  assert.ok(g.isPackWolf(players[2]), "father pack from devour night");
  night({ wolf_father: { kind: "wolf_father_devour", target: 5 },
    saint: { kind: "saint_redeem", target: 2 },
    monk: { kind: "monk", targets: [6, 8], target: 1 },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 2 } });
  assert.strictEqual(players[4].alive, false, "devour kills seer");
  assert.strictEqual(g.fatherJoined, true);
  assert.deepStrictEqual(g.wolfTeammates(3), [1, 2, 3, 4],
    "pack list includes dead daughter (known teammate)");
  void voteOut;
});

test("wolffamily: saint redeem death + deferred direction; disconnect bot-fill", () => {
  const { g, players, evs, night } = fixedGame("12-wolffamily", WF12);
  // Saint redeems seer (good) -> saint dies, direction after announce.
  night({ wolf_father: { kind: "wolf_father_gaze", targets: [9, 10] },
    saint: { kind: "saint_redeem", target: 5 },
    monk: { kind: "monk", targets: [6, 7], target: null },
    wolves: { kind: "wolf_kill", target: 11 },
    seer: { kind: "seer_check", target: 1 } });
  assert.strictEqual(players[7].alive, false, "saint dies redeeming good");
  assert.ok(g.pendingDayChoice && g.pendingDayChoice.seat === 8,
    "deferred direction pending after announce");
  // Forward from 8: 9 villager dies.
  assert.ok(g.submitDayChoice(8, { kind: "direction", direction: "forward" }, false).ok);
  assert.strictEqual(players[8].alive, false, "nearest villager forward dies");
  // First-night last words for the night deaths, then speech.
  let guard2 = 0;
  while (g.phase === "last_words" && guard2++ < 10)
    g.speechDone(g.currentSpeaker(), false);
  assert.strictEqual(g.phase, "speech");
  void evs;

  // Disconnect during direction choice: bot direction applies.
  const f2 = fixedGame("12-wolffamily", WF12);
  f2.night({ wolf_father: { kind: "wolf_father_gaze", targets: [9, 10] },
    saint: { kind: "saint_redeem", target: 5 },
    monk: { kind: "monk", targets: [6, 7], target: null },
    wolves: { kind: "wolf_kill", target: 11 },
    seer: { kind: "seer_check", target: 1 } });
  assert.ok(f2.g.pendingDayChoice);
  f2.g.onDisconnect(8);
  // Bot saint takes the wolf side (reverse -> 狼女 4), whose own
  // direction choice then pends; bot-fill that too.
  if (f2.g.pendingDayChoice)
    f2.g.onDisconnect(f2.g.pendingDayChoice.seat);
  assert.strictEqual(f2.g.pendingDayChoice, null, "bot takeover resolves choice");
  let guard3 = 0;
  while (f2.g.phase === "last_words" && guard3++ < 10)
    f2.g.speechDone(f2.g.currentSpeaker(), false);
  assert.strictEqual(f2.g.phase, "speech");
});

test("prince day choice: decline exiles, activate revotes, bot auto", () => {
  // Decline.
  const f = fixedGame("12-wolflady", WL12);
  f.night({ wolf_lady: { kind: "wolf_lady_seal", target: 9 },
    guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 1 } });
  f.speechAll();
  const map = {};
  for (const p of f.g.eligibleVoters()) if (p.seat !== 8) map[p.seat] = 8;
  for (const p of f.g.eligibleVoters())
    f.g.submitVote(p.seat, map[p.seat] || 0, false);
  assert.strictEqual(f.g.phase, "prince_choice", "human prince chooses");
  const prompt = f.evs("day_choice_prompt");
  assert.strictEqual(prompt.length, 1);
  assert.strictEqual(prompt[0].only, 8, "prince prompt private");
  assert.strictEqual(prompt[0].ev.kind, "prince");
  assert.ok(f.g.submitDayChoice(8, { kind: "prince", activate: false }, false).ok);
  assert.strictEqual(f.players[7].alive, false, "declined prince exiled");
  assert.strictEqual(f.g.princeUsed, false, "skill unspent on decline");
  assert.strictEqual(f.evs("vote_result")[0].ev.princeDeclined, 8);
  f.drainLastWords();
  assert.strictEqual(f.g.phase, "night");

  // Activate -> revote -> immune same day.
  const f2 = fixedGame("12-wolflady", WL12);
  f2.night({ wolf_lady: { kind: "wolf_lady_seal", target: 9 },
    guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 1 } });
  f2.speechAll();
  const map2 = {};
  for (const p of f2.g.eligibleVoters()) if (p.seat !== 8) map2[p.seat] = 8;
  for (const p of f2.g.eligibleVoters())
    f2.g.submitVote(p.seat, map2[p.seat] || 0, false);
  assert.strictEqual(f2.g.phase, "prince_choice");
  assert.ok(f2.g.submitDayChoice(8, { kind: "prince", activate: true }, false).ok);
  assert.strictEqual(f2.g.phase, "vote", "revote after activation");
  assert.strictEqual(f2.players[7].alive, true);
  f2.voteOut(8);
  assert.strictEqual(f2.players[7].alive, true, "prince immune on revote");
  assert.strictEqual(f2.g.phase, "night");

  // Bot prince auto-activates (Bot behaviour, no pause).
  const f3 = fixedGame("12-wolflady", WL12, { botSeats: [8] });
  f3.night({ wolf_lady: { kind: "wolf_lady_seal", target: 9 },
    guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 1 } });
  f3.speechAll();
  f3.voteOut(8);
  assert.strictEqual(f3.g.phase, "vote", "bot prince auto-reverses into revote");
  assert.strictEqual(f3.players[7].alive, true);
});

test("prince day choice: timeout auto-activates (Bot behaviour)", async () => {
  const f = fixedGame("12-wolflady", WL12);
  f.night({ wolf_lady: { kind: "wolf_lady_seal", target: 9 },
    guard: { kind: "guard", target: 5 },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 1 } });
  f.speechAll();
  f.g.phaseTimeoutMs = 20; // only the prince-choice timer is short
  const map = {};
  for (const p of f.g.eligibleVoters()) if (p.seat !== 8) map[p.seat] = 8;
  for (const p of f.g.eligibleVoters())
    f.g.submitVote(p.seat, map[p.seat] || 0, false);
  assert.strictEqual(f.g.phase, "prince_choice");
  await new Promise((r) => setTimeout(r, 80));
  // Timeout auto-activated (revote then also timed out into night).
  assert.strictEqual(f.g.princeUsed, true, "timeout auto-activates");
  assert.strictEqual(f.evs("vote_result")[0].ev.princeReversed, 8);
  assert.strictEqual(f.players[7].alive, true);
  f.g.dispose();
});

test("rooms: batch-6 boards creatable, day_choice dispatch wired", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  for (const b of NEW_BOARDS) {
    const r = rm.createRoom(b, "房主", null, false, null);
    assert.ok(!r.error, b + " create_room");
    assert.strictEqual(r.room.size, 12);
  }
  assert.strictEqual(rm.createRoom("12-unknown", "x", null, false, null).error,
    "unsupported_board");
  rm.dispose();
});
