"use strict";
/* HK狼人殺 server engine boards test.
   Run: node --test test/engine-boards.test.js (from server/)
   Covers: 39 supported boards (original 8 + 石像鬼守墓人/惡靈騎士/烏鴉/
   狼王攝夢人/狼美人騎士/白狼王騎士 + 黑市商人/魔術師/騎士攝夢人/
   混子x3/熊 + 夢魘/血月/機械狼/狼妃/詭術師/假面 + 雙機械狼/雙重幻影/
   真黑夜傳說/狼父狼女）, full bot simulation 100 games per
   board (sheriff on by default for 10/12p), directed skill cases
   (hunter/狼王 shot, 白癡 flip-out, gargoyle secrecy+check+knife unlock,
   gravekeeper info, evil-knight reflect/immunity, crow +1, dreamer
   chain), secrecy of private events, REAL_BOARDS <-> DECKS cross-check.
   Sheriff/boom/duel directed cases: test/sheriff-boards.test.js. */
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

const EXPECTED_DECKS = {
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
  "12-bloodmoon": ["狼人", "狼人", "狼人", "血月使徒", "預言家", "女巫", "獵魔人", "白癡", "平民", "平民", "平民", "平民"],
  "12-nightmare": ["狼人", "狼人", "狼人", "夢魘", "預言家", "女巫", "獵人", "攝夢人", "平民", "平民", "平民", "平民"],
  "12-mechwolf": ["狼人", "狼人", "狼人", "機械狼", "守衛", "女巫", "獵人", "通靈師", "平民", "平民", "平民", "平民"],
  "12-wolflady": ["狼人", "狼人", "狼人", "狼妃", "預言家", "女巫", "守衛", "王子", "平民", "平民", "平民", "平民"],
  "12-trickster": ["狼人", "狼人", "狼人", "詭術師", "預言家", "女巫", "魔術師", "王子", "平民", "平民", "平民", "平民"],
  "12-masquerade": ["狼人", "狼人", "狼人", "假面", "預言家", "女巫", "白癡", "舞者", "平民", "平民", "平民", "平民"],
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
  "12-wolf-spirit": ["冰狼王", "火狼王", "狼人", "狼人", "預言家", "毒師", "騎士", "攝夢人", "白癡", "平民", "平民", "平民"], /* ninefix63 第40板真人 */
};
const NEW_BOARDS = ["12-gargoyle", "12-nightmare-knight", "12-crow",
  "12-wolfking-dreamer", "12-wolfbeauty", "12-white-wolf-king",
  "8-fool", "10-knight-dreamer", "10-fool", "12-fool", "12-bearking",
  "12-black-market", "12-magician",
  "12-doublemech", "12-phantom", "12-darknight", "12-wolffamily"];
/* REAL_BOARDS is filled in the same batch; server must not be ahead. */
const SERVER_AHEAD_BOARDS = [];

test("DECKS: 40 boards, exact compositions (40-board table verbatim) /* ninefix63 */", () => {
  assert.deepStrictEqual(Object.keys(DECKS).sort(), Object.keys(EXPECTED_DECKS).sort());
  for (const [board, deck] of Object.entries(EXPECTED_DECKS)) {
    assert.deepStrictEqual(DECKS[board].slice().sort(), deck.slice().sort(), board);
  }
  // Locked 6p rookie: 預獵+2民, no witch.
  assert.ok(!DECKS["6-rookie"].includes("女巫"));
});

test("frontend REAL_BOARDS (BASE+EXTRA) matches server DECKS", () => {
  const src = fs.readFileSync(path.join(__dirname,
    "../../homepage-hotspots/assets/local-room.js"), "utf8");
  const parseList = (name) => {
    const m = src.match(new RegExp("var " + name + " = \\[([^\\]]*)\\]"));
    assert.ok(m, name + " found in local-room.js");
    return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  };
  let ids;
  if (src.includes("REAL_BOARDS_BASE")) {
    const base = parseList("REAL_BOARDS_BASE");
    const extra = parseList("REAL_BOARDS_EXTRA");
    assert.ok(/REAL_BOARDS = REAL_BOARDS_BASE\.concat\(REAL_BOARDS_EXTRA/.test(src),
      "REAL_BOARDS = BASE.concat(EXTRA...)");
    ids = base.concat(extra.filter((b) => !base.includes(b)));
  } else {
    ids = parseList("REAL_BOARDS");
  }
  assert.strictEqual(new Set(ids).size, ids.length, "no duplicate REAL_BOARDS");
  // Every frontend-real board must be server-supported.
  for (const b of ids) assert.ok(DECKS[b], b + " in server DECKS");
  // Server may be ahead only by the sheriff-batch boards awaiting the
  // coordinator's REAL_BOARDS_EXTRA fill; after that fill this is exact.
  const lag = Object.keys(DECKS).filter((b) => !ids.includes(b)).sort();
  assert.ok(lag.every((b) => SERVER_AHEAD_BOARDS.includes(b)),
    "REAL_BOARDS lag only sheriff-batch boards, got " + lag.join(","));
  for (const b of NEW_BOARDS.filter((x) => !SERVER_AHEAD_BOARDS.includes(x))) {
    assert.ok(ids.includes(b), b + " marked real");
  }
  // Batch-8 boards marked real (39/39).
  for (const b of ["12-bride", "12-supertrader", "10-cupids", "12-shadow",
      "12-narnia", "12-qin", "12-oz", "12-zombie"]) {
    assert.ok(ids.includes(b), b + " marked real");
  }
  assert.strictEqual(ids.length, 40); /* ninefix63 */
});

test("rooms: new boards creatable, unsupported boards still rejected", () => {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  for (const b of NEW_BOARDS) {
    const r = rm.createRoom(b, "房主", null, false, null);
    assert.ok(!r.error, b + " create_room");
    assert.strictEqual(r.room.size, DECKS[b].length);
  }
  assert.strictEqual(rm.createRoom("12-unknown", "x", null, false, null).error,
    "unsupported_board");
  rm.dispose();
});

/* ---- full bot simulation: every board, 100 games, must terminate ---- */
for (const board of Object.keys(EXPECTED_DECKS)) {
  test("simulate 100 bot games to settlement: " + board, () => {
    let wolf = 0, good = 0;
    for (let i = 0; i < 100; i++) {
      const n = DECKS[board].length;
      const players = Array.from({ length: n }, (_, k) => ({
        seat: k + 1, name: "B" + (k + 1), isBot: true, connected: true,
        ready: true, botTakeover: false,
      }));
      const events = [];
      const g = new Game(board, players, (ev, only) => events.push({ ev, only }),
        { phaseTimeoutMs: 0, rnd: mulberry32(1000 + i * 7919) });
      g.start();
      assert.strictEqual(g.phase, "ended", board + " game " + i + " ended (day " + g.day + ")");
      assert.ok(["wolf","good","third","zombie","qin","xiang","revenge"].includes(g.winner), g.winner);
      assert.ok(g.day <= 30, "day bound");
      assert.deepStrictEqual(players.map((p) => p.role).sort(),
        DECKS[board].slice().sort(), "dealt deck");
      const over = events.filter((e) => e.ev.type === "game_over");
      assert.strictEqual(over.length, 1, "one game_over");
      assert.strictEqual(over[0].ev.winner, g.winner);
      if (g.winner === "wolf") wolf++; else good++;
    }
    assert.strictEqual(wolf + good, 100);
  });
}

/* ---- directed driver: all-human game, fixed seats ---- */
function fixedGame(board, roles, seed, opts) {
  opts = opts || {};
  const players = roles.map((_, k) => ({
    seat: k + 1, name: "P" + (k + 1), isBot: false, connected: true,
    ready: true, botTakeover: false,
  }));
  const events = [];
  const g = new Game(board, players, (ev, only) => events.push({ ev, only }),
    { phaseTimeoutMs: 0, rnd: mulberry32(seed || 7),
      // Directed legacy cases run sheriff-off unless opts.sheriff set;
      // sheriff flow itself is covered in sheriff-boards.test.js and
      // by the 100-game bot simulations above (default on for 10/12p).
      sheriff: opts.sheriff !== undefined ? opts.sheriff : false });
  g.dealRoles = () => roles.slice();
  g.start();
  const seatOf = (role, nth) => {
    const hits = players.filter((p) => p.role === role);
    return hits[nth || 0].seat;
  };
  const otherAlive = (seat) => players.find((p) => p.alive && p.seat !== seat).seat;
  /* choices: {step: action | (seat, game) => action}; defaults pass-ish. */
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
          else if (step === "wolves") action = { kind: "wolf_kill", target: seatOf("平民") };
          else if (step === "witch") action = { kind: "witch" };
          else if (step === "seer") action = { kind: "seer_check", target: otherAlive(actor.seat) };
          else if (step === "gargoyle") action = { kind: "gargoyle_check", target: otherAlive(actor.seat) };
          else if (step === "dreamer") action = { kind: "dream", target: otherAlive(actor.seat) };
          else if (step === "crow") action = { kind: "crow_slander", target: null };
          else if (step === "wolf_beauty") action = { kind: "wolf_beauty_charm", target: null };
          else if (step === "hybrid") action = { kind: "hybrid_model", target: otherAlive(actor.seat) };
          else if (step === "magician") action = { kind: "magician_swap", targets: null };
          else if (step === "black_market") action = { kind: "black_market_gift", target: null };
          else if (step === "gift_use") action = { kind: "gift_use", target: null };
        }
        const r = g.submitNightAction(actor.seat, action, false);
        assert.ok(r.ok, step + " action by " + actor.seat + ": " + JSON.stringify(r));
      }
    }
    assert.ok(guard < 20, "night terminates");
  }
  function drainLastWords() {
    let guard = 0;
    while ((g.phase === "last_words" || g.phase === "boom_last_words") && guard++ < 30) {
      g.speechDone(g.currentSpeaker(), false);
    }
  }
  function speechAll() {
    let guard = 0;
    // Day prelude: first-night last words / badge transfer / direction.
    drainLastWords();
    if (g.phase === "badge_transfer" && g.pendingBadgeTransfer) {
      g.submitBadgeTransfer(g.pendingBadgeTransfer.fromSeat, 0, false);
    }
    if (g.phase === "speech_direction") {
      g.submitSpeechDirection(g.sheriffSeat, "forward", false);
    }
    while (g.phase === "speech" && guard++ < 60) {
      const cur = g.currentSpeaker();
      const p = g.bySeat(cur);
      assert.ok(cur !== null && (p.alive || p.idiotFlipped),
        "only alive or flipped-idiot speak, got seat " + cur);
      g.speechDone(cur, false);
    }
  }
  function voteAll(map) {
    map = map || {};
    for (const p of g.eligibleVoters()) {
      const r = g.submitVote(p.seat, map[p.seat] !== undefined ? map[p.seat] : 0, false);
      assert.ok(r.ok, "vote by " + p.seat + ": " + JSON.stringify(r));
    }
  }
  function voteOut(target) {
    const map = {};
    for (const p of g.eligibleVoters()) if (p.seat !== target) map[p.seat] = target;
    voteAll(map);
    drainLastWords(); // exile last words (batch-4) before night
  }
  const evs = (type) => events.filter((e) => e.ev.type === type);
  return { g, players, events, seatOf, night, speechAll, voteAll, voteOut, evs,
    drainLastWords };
}

const STD12 = EXPECTED_DECKS["12-standard"]; // 1-4狼 5預 6女 7獵 8白 9-12民

test("hunter wolf-killed: pending shot, shoots a wolf, then speech", () => {
  const d = fixedGame("12-standard", STD12);
  d.night({ wolves: { kind: "wolf_kill", target: 7 } }); // kill hunter
  assert.strictEqual(d.g.bySeat(7).alive, false);
  assert.ok(d.g.pendingShot && d.g.pendingShot.seat === 7, "shot pending");
  const prompt = d.evs("shot_prompt");
  assert.strictEqual(prompt.length, 1);
  assert.strictEqual(prompt[0].only, 7, "shot prompt private");
  assert.strictEqual(d.evs("day_announce")[0].ev.deaths[0].seat, 7);
  assert.ok(d.g.submitShot(7, 1, false).ok);
  assert.strictEqual(d.g.bySeat(1).alive, false, "shot wolf dead");
  // First-night last words (hunter) before day speech.
  assert.strictEqual(d.g.phase, "last_words");
  assert.strictEqual(d.g.currentSpeaker(), 7);
  d.g.speechDone(7, false);
  assert.strictEqual(d.g.phase, "speech");
  d.speechAll();
  assert.strictEqual(d.g.phase, "vote");
});

test("hunter poisoned: no shot (locked rule)", () => {
  const d = fixedGame("12-standard", STD12);
  d.night({
    wolves: { kind: "wolf_kill", target: 9 },
    witch: { kind: "witch", poison: 7 },
  });
  assert.strictEqual(d.g.bySeat(7).alive, false);
  assert.strictEqual(d.g.pendingShot, null);
  assert.strictEqual(d.evs("shot_prompt").length, 0);
  assert.strictEqual(d.g.phase, "last_words"); // first-night dead speak first
  d.speechAll();
  assert.strictEqual(d.g.phase, "vote");
});

test("hunter exiled: shot fires; shot target hunter-class gets no return shot", () => {
  const d = fixedGame("12-wolfking-guard", EXPECTED_DECKS["12-wolfking-guard"]);
  // seats: 1-3狼 4狼王 5預 6女 7獵 8守 9-12民
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  d.speechAll();
  d.voteOut(7); // exile hunter
  assert.ok(d.g.pendingShot && d.g.pendingShot.seat === 7);
  assert.ok(d.g.submitShot(7, 4, false).ok); // shoot wolfking
  assert.strictEqual(d.g.bySeat(4).alive, false);
  assert.strictEqual(d.g.pendingShot, null, "wolfking shot by hunter: no return shot");
  assert.strictEqual(d.g.phase, "last_words", "exile last words after shot");
  d.drainLastWords();
  assert.strictEqual(d.g.phase, "night");
});

test("wolfking exiled: shot fires; wolfking poisoned: no shot", () => {
  let d = fixedGame("12-wolfking-guard", EXPECTED_DECKS["12-wolfking-guard"]);
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  d.speechAll();
  d.voteOut(4);
  assert.ok(d.g.pendingShot && d.g.pendingShot.seat === 4);
  assert.ok(d.g.submitShot(4, 5, false).ok); // shoot seer
  assert.strictEqual(d.g.bySeat(5).alive, false);

  d = fixedGame("12-wolfking-guard", EXPECTED_DECKS["12-wolfking-guard"]);
  d.night({
    wolves: { kind: "wolf_kill", target: 9 },
    witch: { kind: "witch", poison: 4 },
  });
  assert.strictEqual(d.g.bySeat(4).alive, false);
  assert.strictEqual(d.g.pendingShot, null);
});

test("shot pass （壓槍） and bad targets rejected", () => {
  const d = fixedGame("12-standard", STD12);
  d.night({ wolves: { kind: "wolf_kill", target: 7 } });
  assert.strictEqual(d.g.submitShot(7, 7, false).error, "bad_target");
  assert.strictEqual(d.g.submitShot(9, 1, false).error, "no_pending_shot");
  assert.ok(d.g.submitShot(7, 0, false).ok);
  assert.strictEqual(d.g.phase, "last_words");
  d.g.speechDone(7, false);
  assert.strictEqual(d.g.phase, "speech");
  assert.ok(d.players.filter((p) => p.alive).length === 11);
});

test("idiot flip (Leung 2026-12-17): OUT, no vote/target, still speaks, counts dead for 屠邊", () => {
  const d = fixedGame("12-standard", STD12);
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  d.speechAll();
  d.voteOut(8); // idiot
  const vr = d.evs("vote_result")[0].ev;
  assert.strictEqual(vr.exiled, 8, "flipped idiot is exiled/out");
  assert.strictEqual(vr.idiotFlipped, 8);
  assert.strictEqual(d.g.bySeat(8).alive, false, "out = dead for win counting");
  assert.ok(d.g.bySeat(8).idiotFlipped);
  assert.strictEqual(d.g.phase, "night");
  // Night: idiot is not a valid target for any night skill.
  let guard = 0;
  while (d.g.nightStep !== "wolves" && guard++ < 10) {
    for (const a of d.g.actorsFor(d.g.nightStep)) {
      d.g.submitNightAction(a.seat, { kind: "guard", target: null }, false);
    }
  }
  assert.strictEqual(
    d.g.submitNightAction(1, { kind: "wolf_kill", target: 8 }, false).error,
    "bad_target", "wolves cannot knife flipped idiot");
  d.night({ wolves: { kind: "wolf_kill", target: 10 } });
  // Idiot still speaks every speech round, but cannot vote or be voted.
  const speakers = [];
  while (d.g.phase === "speech") {
    speakers.push(d.g.currentSpeaker());
    d.g.speechDone(d.g.currentSpeaker(), false);
  }
  assert.ok(speakers.includes(8), "flipped idiot speaks");
  assert.strictEqual(d.g.submitVote(8, 1, false).error, "idiot_no_vote");
  assert.strictEqual(d.g.submitVote(1, 8, false).error, "bad_target",
    "flipped idiot cannot be exile target");
  d.voteAll({});
  assert.strictEqual(d.g.phase, "night");
});

test("idiot flip as last god: wolves win immediately （屠邊 counts idiot dead)", () => {
  // 8-idiot-fun seats: 1-2狼 3預 4女 5白 6-8民 (sheriff off by default)
  const deck = EXPECTED_DECKS["8-idiot-fun"];
  const d = fixedGame("8-idiot-fun", deck);
  d.night({ wolves: { kind: "wolf_kill", target: 6 },
            witch: { kind: "witch", poison: 3 } }); // seer poisoned
  d.speechAll();
  d.voteOut(4); // witch exiled; only idiot god remains
  assert.strictEqual(d.g.phase, "night");
  d.night({ wolves: { kind: "wolf_kill", target: 7 } });
  d.speechAll();
  d.voteOut(5); // idiot flips = last god out
  assert.strictEqual(d.g.phase, "ended");
  assert.strictEqual(d.g.winner, "wolf");
});

test("gargoyle: secrecy, exact check private, no knife until sole wolf", () => {
  const deck = EXPECTED_DECKS["12-gargoyle"]; // 1-3狼 4石像鬼 5預 6女 7獵 8守墓 9-12民
  const d = fixedGame("12-gargoyle", deck);
  const roles = d.evs("your_role");
  const gargRole = roles.find((e) => e.ev.seat === 4);
  assert.strictEqual(gargRole.ev.wolfTeammates, undefined, "gargoyle sees no pack");
  for (const e of roles.filter((x) => [1, 2, 3].includes(x.ev.seat))) {
    assert.deepStrictEqual(e.ev.wolfTeammates, [1, 2, 3], "pack excludes gargoyle");
  }
  assert.strictEqual(wolfTeammatesFor(d.g.bySeat(4), d.players), null);
  d.night({
    gargoyle: { kind: "gargoyle_check", target: 5 },
    wolves: { kind: "wolf_kill", target: 9 },
  });
  const gr = d.evs("gargoyle_result");
  assert.strictEqual(gr.length, 1);
  assert.strictEqual(gr[0].only, 4, "check result private to gargoyle");
  assert.strictEqual(gr[0].ev.role, "預言家", "exact role");
  assert.strictEqual(d.g.bySeat(9).alive, false);
  // gargoyle is not a wolves-step actor while pack lives
  d.speechAll(); d.voteAll({});
  assert.strictEqual(d.g.phase, "night");
  // advance to wolves step
  while (d.g.nightStep !== "wolves") {
    for (const a of d.g.actorsFor(d.g.nightStep)) {
      d.g.submitNightAction(a.seat, { kind: "gargoyle_check", target: 6 }, false);
    }
  }
  assert.strictEqual(
    d.g.submitNightAction(4, { kind: "wolf_kill", target: 10 }, false).error,
    "not_your_step");
});

test("gargoyle sole wolf inherits knife after check", () => {
  const deck = EXPECTED_DECKS["12-gargoyle"];
  const d = fixedGame("12-gargoyle", deck);
  // Kill pack over days: night kill villager, exile wolves 1,2,3.
  for (const wolfSeat of [1, 2, 3]) {
    d.night({ wolves: (seat) => ({ kind: "wolf_kill", target: 9 + (d.g.day - 1) }) });
    if (d.g.pendingShot) d.g.submitShot(d.g.pendingShot.seat, 0, false);
    d.speechAll();
    d.voteOut(wolfSeat);
    if (d.g.phase === "ended") break;
  }
  assert.ok(d.g.bySeat(4).alive, "gargoyle alive");
  assert.strictEqual(d.g.phase, "night");
  // Night: gargoyle checks first, then holds the knife alone.
  assert.strictEqual(d.g.nightStep, "gargoyle");
  assert.ok(d.g.submitNightAction(4, { kind: "gargoyle_check", target: 5 }, false).ok);
  assert.strictEqual(d.g.nightStep, "wolves");
  assert.deepStrictEqual(d.g.actorsFor("wolves").map((p) => p.seat), [4]);
  const victim = d.players.find((p) => p.alive && p.role === "平民").seat;
  assert.ok(d.g.submitNightAction(4, { kind: "wolf_kill", target: victim }, false).ok);
  // finish night (witch/seer pass/check)
  d.night({});
  assert.strictEqual(d.g.bySeat(victim).alive, false, "gargoyle knife kills");
});

test("gravekeeper: no info night 1, exiled faction next night, private", () => {
  const deck = EXPECTED_DECKS["12-gargoyle"]; // 8守墓
  const d = fixedGame("12-gargoyle", deck);
  assert.strictEqual(d.evs("gravekeeper_result").length, 0);
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  assert.strictEqual(d.evs("gravekeeper_result").length, 0, "none on night 1");
  d.speechAll();
  d.voteOut(1); // exile a wolf
  assert.strictEqual(d.g.phase, "night");
  const gr = d.evs("gravekeeper_result");
  assert.strictEqual(gr.length, 1);
  assert.strictEqual(gr[0].only, 8, "private to gravekeeper");
  assert.strictEqual(gr[0].ev.target, 1);
  assert.strictEqual(gr[0].ev.faction, "wolf");
});

test("evil knight: knife immune, witch save wasted, cannot self-knife", () => {
  const deck = EXPECTED_DECKS["12-nightmare-knight"]; // 1-3狼 4惡靈 5預 6女 7獵 8守 9-12民
  const d = fixedGame("12-nightmare-knight", deck);
  // advance: guard pass, then wolves step; evil knight self-knife rejected
  assert.strictEqual(d.g.nightStep, "guard");
  d.g.submitNightAction(8, { kind: "guard", target: null }, false);
  assert.strictEqual(d.g.submitNightAction(4, { kind: "wolf_kill", target: 4 }, false).error,
    "evil_knight_no_self_knife");
  d.night({
    // pack knives evil knight (evil knight itself votes elsewhere)
    wolves: (seat) => ({ kind: "wolf_kill", target: seat === 4 ? 9 : 4 }),
    witch: { kind: "witch", save: true },
  });
  assert.ok(d.g.bySeat(4).alive, "knife immune");
  assert.strictEqual(d.g.witchSaveLeft, 0, "save consumed (Bot)");
  assert.strictEqual(d.evs("day_announce")[0].ev.peaceful, true);
});

test("evil knight reflect: poison kills witch once; seer then safe same night", () => {
  const deck = EXPECTED_DECKS["12-nightmare-knight"];
  const d = fixedGame("12-nightmare-knight", deck);
  d.night({
    wolves: { kind: "wolf_kill", target: 9 },
    witch: { kind: "witch", poison: 4 },
    seer: { kind: "seer_check", target: 4 },
  });
  assert.ok(d.g.bySeat(4).alive, "evil knight never dies at night");
  assert.strictEqual(d.g.bySeat(6).alive, false, "witch reflected");
  assert.ok(d.g.bySeat(5).alive, "reflect already spent, seer safe");
  assert.strictEqual(d.g.reflectUsed, true);
  const deaths = d.evs("day_announce")[0].ev.deaths;
  assert.ok(deaths.some((x) => x.seat === 6 && x.cause === "reflect"));
});

test("evil knight reflect: seer check kills seer; guard does not reflect", () => {
  const deck = EXPECTED_DECKS["12-nightmare-knight"];
  let d = fixedGame("12-nightmare-knight", deck);
  d.night({
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 4 },
  });
  assert.strictEqual(d.g.bySeat(5).alive, false, "seer reflected");
  assert.ok(d.g.bySeat(4).alive);
  const sr = d.evs("seer_result")[0];
  assert.strictEqual(sr.only, 5);
  assert.strictEqual(sr.ev.isWolf, true);

  d = fixedGame("12-nightmare-knight", deck);
  d.night({
    guard: { kind: "guard", target: 4 },
    wolves: { kind: "wolf_kill", target: 9 },
    seer: { kind: "seer_check", target: 1 },
  });
  assert.ok(d.g.bySeat(8).alive, "guard on evil knight: no reflect");
  assert.strictEqual(d.g.reflectUsed, false);
});

test("evil knight: hunter night shot immune, exile shot kills", () => {
  const deck = EXPECTED_DECKS["12-nightmare-knight"]; // 7獵
  let d = fixedGame("12-nightmare-knight", deck);
  d.night({ wolves: { kind: "wolf_kill", target: 7 } });
  assert.ok(d.g.pendingShot && d.g.pendingShot.seat === 7);
  assert.ok(d.g.submitShot(7, 4, false).ok);
  assert.ok(d.g.bySeat(4).alive, "night shot cannot take evil knight");
  assert.strictEqual(d.evs("shot_result")[0].ev.died, null);

  d = fixedGame("12-nightmare-knight", deck);
  d.night({ wolves: { kind: "wolf_kill", target: 9 } });
  d.speechAll();
  d.voteOut(7); // exile hunter
  assert.ok(d.g.submitShot(7, 4, false).ok);
  assert.strictEqual(d.g.bySeat(4).alive, false, "day shot kills evil knight");
});

test("crow: slander +1 vote, no repeat, pass allowed", () => {
  const deck = EXPECTED_DECKS["12-crow"]; // 1-4狼 5預 6女 7獵 8烏鴉 9-12民
  const d = fixedGame("12-crow", deck);
  d.night({
    wolves: { kind: "wolf_kill", target: 9 },
    crow: { kind: "crow_slander", target: 1 },
  });
  d.speechAll();
  // 2 votes on 1, 3 votes on 10: crow +1 makes 3-3 tie, nobody exiled.
  const map = {};
  const voters = d.g.eligibleVoters().map((p) => p.seat);
  map[voters[0]] = 1; map[voters[1]] = 1;
  map[voters[2]] = 10; map[voters[3]] = 10; map[voters[4]] = 10;
  d.voteAll(map);
  const vr = d.evs("vote_result")[0].ev;
  assert.strictEqual(vr.tally[1], 3, "crow +1 in tally");
  assert.strictEqual(vr.tally[10], 3);
  assert.strictEqual(vr.crowBonus, 1);
  assert.strictEqual(vr.exiled, null, "tie");
  // Next night: repeat slander rejected, pass ok.
  assert.strictEqual(d.g.phase, "night");
  let guard = 0;
  while (d.g.nightStep !== "crow" && guard++ < 10) {
    const step = d.g.nightStep;
    for (const a of d.g.actorsFor(step)) {
      const act = step === "wolves" ? { kind: "wolf_kill", target: 11 }
        : step === "witch" ? { kind: "witch" }
        : { kind: "seer_check", target: 2 };
      d.g.submitNightAction(a.seat, act, false);
    }
  }
  assert.strictEqual(d.g.submitNightAction(8, { kind: "crow_slander", target: 1 }, false).error,
    "crow_repeat");
  assert.ok(d.g.submitNightAction(8, { kind: "crow_slander", target: null }, false).ok);
});

test("dreamer: dream target knife-immune; poison still kills (Bot rule)", () => {
  const deck = EXPECTED_DECKS["12-wolfking-dreamer"]; // 1-3狼 4狼王 5預 6女 7獵 8攝夢 9-12民
  let d = fixedGame("12-wolfking-dreamer", deck);
  d.night({
    wolves: { kind: "wolf_kill", target: 9 },
    dreamer: { kind: "dream", target: 9 },
  });
  assert.ok(d.g.bySeat(9).alive, "dream immune to knife");
  assert.strictEqual(d.evs("day_announce")[0].ev.peaceful, true);

  d = fixedGame("12-wolfking-dreamer", deck);
  d.night({
    wolves: { kind: "wolf_kill", target: 10 },
    witch: { kind: "witch", poison: 9 },
    dreamer: { kind: "dream", target: 9 },
  });
  assert.strictEqual(d.g.bySeat(9).alive, false, "poison ignores dream (Bot nightResolve)");
});

test("dreamer: consecutive dream kills without shot; dreamer death drags target", () => {
  const deck = EXPECTED_DECKS["12-wolfking-dreamer"]; // 7獵 8攝夢
  let d = fixedGame("12-wolfking-dreamer", deck);
  d.night({ wolves: { kind: "wolf_kill", target: 9 }, dreamer: { kind: "dream", target: 7 } });
  d.speechAll(); d.voteAll({});
  d.night({ wolves: { kind: "wolf_kill", target: 10 }, dreamer: { kind: "dream", target: 7 } });
  assert.strictEqual(d.g.bySeat(7).alive, false, "consecutive dream death");
  assert.strictEqual(d.g.pendingShot, null, "dream death: hunter cannot shoot");
  const deaths = d.evs("day_announce").pop().ev.deaths;
  assert.ok(deaths.some((x) => x.seat === 7 && x.cause === "dream_death"));

  d = fixedGame("12-wolfking-dreamer", deck);
  d.night({ wolves: { kind: "wolf_kill", target: 8 }, dreamer: { kind: "dream", target: 9 } });
  assert.strictEqual(d.g.bySeat(8).alive, false);
  assert.strictEqual(d.g.bySeat(9).alive, false, "dream target dragged (dream_link)");
  const dd = d.evs("day_announce")[0].ev.deaths;
  assert.ok(dd.some((x) => x.seat === 9 && x.cause === "dream_link"));

  // Exiled dreamer also drags last night's dream target (Bot resolveDeath).
  d = fixedGame("12-wolfking-dreamer", deck);
  d.night({ wolves: { kind: "wolf_kill", target: 10 }, dreamer: { kind: "dream", target: 9 } });
  d.speechAll();
  d.voteOut(8);
  assert.strictEqual(d.g.bySeat(9).alive, false, "exiled dreamer drags dream target");
});

test("dreamer must choose, cannot dream self", () => {
  const deck = EXPECTED_DECKS["12-wolfking-dreamer"];
  const d = fixedGame("12-wolfking-dreamer", deck);
  let guard = 0;
  while (d.g.nightStep !== "dreamer" && guard++ < 10) {
    const step = d.g.nightStep;
    for (const a of d.g.actorsFor(step)) {
      const act = step === "wolves" ? { kind: "wolf_kill", target: 9 }
        : step === "witch" ? { kind: "witch" }
        : { kind: "seer_check", target: 1 };
      d.g.submitNightAction(a.seat, act, false);
    }
  }
  assert.strictEqual(d.g.submitNightAction(8, { kind: "dream", target: null }, false).error, "bad_target");
  assert.strictEqual(d.g.submitNightAction(8, { kind: "dream", target: 8 }, false).error, "bad_target");
  assert.ok(d.g.submitNightAction(8, { kind: "dream", target: 10 }, false).ok);
});

test("regressions: milk-through, guard repeat, witch night-1 self-save kept", () => {
  const deck = EXPECTED_DECKS["12-wolfking-guard"]; // 6女 8守
  let d = fixedGame("12-wolfking-guard", deck);
  d.night({
    guard: { kind: "guard", target: 9 },
    wolves: { kind: "wolf_kill", target: 9 },
    witch: { kind: "witch", save: true },
  });
  assert.strictEqual(d.g.bySeat(9).alive, false, "同守同救奶穿");

  d = fixedGame("12-wolfking-guard", deck);
  d.night({ guard: { kind: "guard", target: 9 }, wolves: { kind: "wolf_kill", target: 10 } });
  assert.ok(d.g.bySeat(9).alive);
  d.speechAll(); d.voteAll({});
  assert.strictEqual(d.g.nightStep, "guard");
  assert.strictEqual(d.g.submitNightAction(8, { kind: "guard", target: 9 }, false).error,
    "guard_repeat");

  d = fixedGame("12-standard", STD12); // 6女
  d.night({
    wolves: { kind: "wolf_kill", target: 6 },
    witch: { kind: "witch", save: true },
  });
  assert.strictEqual(d.g.bySeat(6).alive, false, "night-1 witch cannot self-save (Bot)");
  assert.strictEqual(d.g.witchSaveLeft, 1, "potion kept");
});

test("win check 屠邊： last wolf shot -> good; all villagers dead -> wolf, no shot after decision", () => {
  // Hunter exiled shoots last wolf.
  const deck = ["狼人", "預言家", "女巫", "獵人", "平民", "平民", "平民", "平民"];
  const d = fixedGame("8-standard", deck);
  d.night({ wolves: { kind: "wolf_kill", target: 5 } });
  d.speechAll();
  d.voteOut(4); // hunter
  assert.ok(d.g.pendingShot);
  assert.ok(d.g.submitShot(4, 1, false).ok);
  assert.strictEqual(d.g.phase, "ended");
  assert.strictEqual(d.g.winner, "good");

  // Wolfking is last god-side... wolves kill last villager: wolf wins.
  const d2 = fixedGame("6-rookie", ["狼人", "狼人", "預言家", "獵人", "平民", "平民"]);
  d2.night({ wolves: { kind: "wolf_kill", target: 5 } });
  d2.speechAll(); d2.voteAll({});
  d2.night({ wolves: { kind: "wolf_kill", target: 6 } });
  assert.strictEqual(d2.g.phase, "ended");
  assert.strictEqual(d2.g.winner, "wolf", "all villagers dead: 屠邊");
});

test("disconnect during pending shot: bot takeover fires; promptFor resyncs shot", () => {
  const d = fixedGame("12-standard", STD12);
  d.night({ wolves: { kind: "wolf_kill", target: 7 } });
  assert.ok(d.g.pendingShot);
  const prompt = d.g.promptFor(7);
  assert.strictEqual(prompt.type, "shot_prompt");
  assert.strictEqual(prompt.seat, 7);
  d.g.onDisconnect(7);
  assert.strictEqual(d.g.pendingShot, null, "bot takeover shot");
  assert.strictEqual(d.g.phase, "speech");
});

test("private events never broadcast: seer/gargoyle/gravekeeper/shot/your_role", () => {
  const deck = EXPECTED_DECKS["12-gargoyle"];
  const d = fixedGame("12-gargoyle", deck);
  d.night({
    gargoyle: { kind: "gargoyle_check", target: 5 },
    wolves: { kind: "wolf_kill", target: 7 }, // hunter -> shot prompt
    seer: { kind: "seer_check", target: 1 },
  });
  if (d.g.pendingShot) d.g.submitShot(7, 0, false);
  d.speechAll(); d.voteOut(1);
  for (const { ev, only } of d.events) {
    if (["your_role", "seer_result", "gargoyle_result", "gravekeeper_result",
         "night_prompt", "shot_prompt", "wolf_vote"].includes(ev.type)) {
      assert.ok(Number.isInteger(only), ev.type + " seat-private");
    }
    if (ev.type === "wolf_vote") assert.ok([1, 2, 3].includes(only), "wolf_vote only pack");
  }
});

test("RoomManager integration: each new board plays to settlement with 1 human + bot fill", () => {
  for (const board of NEW_BOARDS) {
    const rm = new RoomManager({ phaseTimeoutMs: 0, rnd: mulberry32(4242) });
    const { room, player: host } = rm.createRoom(board, "房主", null, false, null);
    assert.ok(rm.startGame(room, host.seat).ok, board + " start");
    const g = room.game;
    let guard = 0;
    while (g.phase !== "ended" && guard++ < 900) {
      if (g.phase === "sheriff_signup" && g.sheriffSignup[host.seat] === undefined &&
          g._electionEligible.includes(host.seat)) {
        assert.ok(g.submitSheriffSignup(host.seat, false, false).ok, board + " host signup");
      } else if ((g.phase === "sheriff_vote" || g.phase === "sheriff_pk_vote") &&
                 g.sheriffVoters(g.phase === "sheriff_pk_vote").includes(host.seat) &&
                 g.sheriffVotes[host.seat] === undefined) {
        const cands = g.phase === "sheriff_pk_vote" ? g.sheriffPkCandidates : g.sheriffCandidates;
        assert.ok(g.submitSheriffVote(host.seat, cands[0] || 0, false).ok, board + " host sheriff vote");
      } else if (g.pendingBadgeTransfer && g.pendingBadgeTransfer.fromSeat === host.seat) {
        assert.ok(g.submitBadgeTransfer(host.seat, 0, false).ok, board + " host badge tear");
      } else if (g.phase === "speech_direction" && g.sheriffSeat === host.seat) {
        assert.ok(g.submitSpeechDirection(host.seat, "forward", false).ok,
          board + " host direction");
      } else if (g.pendingShot && g.pendingShot.seat === host.seat) {
        assert.ok(g.submitShot(host.seat, 0, false).ok, board + " host shot pass");
      } else if (g.phase === "night" && g.nightStep &&
                 g.actorsFor(g.nightStep).some((p) => p.seat === host.seat) &&
                 !g.pending[host.seat]) {
        const other = g.alive().find((p) => p.seat !== host.seat).seat;
        const act = { guard: { kind: "guard", target: host.seat },
          gargoyle: { kind: "gargoyle_check", target: other },
          wolves: { kind: "wolf_kill", target: other },
          witch: { kind: "witch" },
          seer: { kind: "seer_check", target: other },
          dreamer: { kind: "dream", target: other },
          crow: { kind: "crow_slander", target: null },
          wolf_beauty: { kind: "wolf_beauty_charm", target: other },
          hybrid: { kind: "hybrid_model", target: other },
          magician: { kind: "magician_swap", targets: null },
          black_market: { kind: "black_market_gift", target: null },
          gift_use: { kind: "gift_use", target: null } }[g.nightStep];
        const r = g.submitNightAction(host.seat, act, false);
        assert.ok(r.ok, board + " host night " + g.nightStep + " " + JSON.stringify(r));
      } else if (["speech", "sheriff_speech", "sheriff_pk_speech",
                   "last_words", "boom_last_words"].includes(g.phase) &&
                 g.currentSpeaker() === host.seat) {
        g.speechDone(host.seat, false);
      } else if (g.phase === "vote" && host.alive && !host.idiotFlipped &&
                 g.votes[host.seat] === undefined) {
        const other = g.alive().find((p) => p.seat !== host.seat);
        g.submitVote(host.seat, other ? other.seat : 0, false);
      } else if (g.phase !== "ended") {
        // Bots should have advanced everything else synchronously; if we
        // land here with no host obligation, something is stuck.
        assert.fail(board + " stuck: phase=" + g.phase + " step=" + g.nightStep +
          " speaker=" + g.currentSpeaker() + " pendingShot=" + JSON.stringify(g.pendingShot));
      }
    }
    assert.strictEqual(g.phase, "ended", board + " ended");
    assert.ok(["wolf","good","third","zombie","qin","xiang","revenge"].includes(g.winner), g.winner);
    const st = rm.stateFor(room, host.seat);
    assert.ok(st.players.every((p) => !("role" in p)), board + " public players no role");
    assert.strictEqual(st.you.role, host.role);
    assert.ok(Array.isArray(st.roles), board + " roles revealed after end");
    rm.dispose();
  }
});
