"use strict";
/* HK狼人殺 batch-86 C server deep sweep: the night-step sequence
   was broadcast to every player + spectator (engine night_step
   event with no onlySeat, plus room_state.nightStep for all
   seats). nightSteps() only includes steps whose role is alive /
   skill not lost / conditional state armed, so the sequence told
   the whole room which gods survived an unannounced death (witch
   step gone = witch dead) and private states (alien_kill,
   bride_knife, gift_use, bomb_pass…). Actors already get a
   private night_prompt; no frontend reads night_step/nightStep. */
const test = require("node:test");
const assert = require("node:assert");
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

/* 12 humans, 12-standard (wolves -> witch -> seer), one spectator.
   Every actor is human, so the night pauses at each step. */
function makeRoom() {
  const rm = new RoomManager({ phaseTimeoutMs: 0, rnd: mulberry32(86) });
  const r = rm.createRoom("12-standard", "P1", null, false, null,
    false, null, null);
  assert.ok(!r.error, JSON.stringify(r));
  const room = r.room;
  const players = [r.player];
  for (let i = 2; i <= 12; i++) {
    const j = rm.joinRoom(room.code, "P" + i, null, null, null, null);
    assert.ok(!j.error, JSON.stringify(j));
    players.push(j.player);
  }
  const inboxes = new Map();
  for (const p of players) {
    const inbox = [];
    inboxes.set(p.seat, inbox);
    p.conn = { send: (o) => inbox.push(JSON.parse(JSON.stringify(o))),
      close: () => {} };
    p.connected = true;
    p.ready = true;
  }
  const specInbox = [];
  room.spectators.push({ name: "Spec",
    conn: { send: (o) => specInbox.push(JSON.parse(JSON.stringify(o))),
      close: () => {} } });
  const started = rm.startGame(room, players[0].seat);
  assert.ok(started.ok, JSON.stringify(started));
  return { rm, room, players, inboxes, specInbox };
}

function seatOfRole(players, role) {
  const p = players.find((q) => q.role === role);
  assert.ok(p, "role dealt: " + role);
  return p.seat;
}

test("86C: night_step sequence is not broadcast to players/spectators", () => {
  const { rm, room, players, inboxes, specInbox } = makeRoom();
  try {
    assert.strictEqual(room.game.phase, "night");
    assert.strictEqual(room.game.nightStep, "wolves");
    for (const p of players) {
      const inbox = inboxes.get(p.seat);
      assert.deepStrictEqual(
        inbox.filter((m) => m.type === "night_step"), [],
        "seat " + p.seat + " (" + p.role + ") got no night_step");
      assert.ok(inbox.some((m) => m.type === "night_begin"),
        "seat " + p.seat + " still gets public night_begin");
    }
    assert.deepStrictEqual(
      specInbox.filter((m) => m.type === "night_step"), [],
      "spectator got no night_step");
    // Actors still get their private prompt; non-actors get none.
    const wolfSeats = players.filter((p) => p.role === "狼人")
      .map((p) => p.seat);
    assert.strictEqual(wolfSeats.length, 4);
    for (const p of players) {
      const prompts = inboxes.get(p.seat)
        .filter((m) => m.type === "night_prompt");
      if (wolfSeats.includes(p.seat)) {
        assert.deepStrictEqual(prompts.map((m) => m.step), ["wolves"],
          "wolf seat " + p.seat + " prompted");
      } else {
        assert.deepStrictEqual(prompts, [],
          "non-actor seat " + p.seat + " (" + p.role + ") not prompted");
      }
    }
    assert.deepStrictEqual(
      specInbox.filter((m) => m.type === "night_prompt"), []);
  } finally {
    if (room.game) room.game.dispose();
    rm.dispose();
  }
});

test("86C: room_state nightStep is visible to actors only", () => {
  const { rm, room, players } = makeRoom();
  try {
    const g = room.game;
    assert.strictEqual(g.nightStep, "wolves");
    for (const p of players) {
      const st = rm.stateFor(room, p.seat);
      if (p.role === "狼人") {
        assert.strictEqual(st.nightStep, "wolves",
          "actor seat " + p.seat + " sees own step");
      } else {
        assert.strictEqual(st.nightStep, null,
          "non-actor seat " + p.seat + " (" + p.role + ") sees null");
      }
    }
    assert.strictEqual(rm.stateFor(room, 0).nightStep, null,
      "spectator state sees null");
  } finally {
    if (room.game) room.game.dispose();
    rm.dispose();
  }
});

test("86C: step advance stays private (witch prompted, others blind)", () => {
  const { rm, room, players, inboxes, specInbox } = makeRoom();
  try {
    const g = room.game;
    const witchSeat = seatOfRole(players, "女巫");
    const seerSeat = seatOfRole(players, "預言家");
    const villager = players.find((p) => p.role === "平民");
    // All four wolves knife a villager; night advances to witch.
    for (const p of players.filter((q) => q.role === "狼人")) {
      const r = g.submitNightAction(p.seat,
        { kind: "wolf_kill", target: villager.seat }, false);
      assert.ok(r.ok, JSON.stringify(r));
    }
    assert.strictEqual(g.nightStep, "witch");
    for (const p of players) {
      assert.deepStrictEqual(
        inboxes.get(p.seat).filter((m) => m.type === "night_step"), [],
        "seat " + p.seat + " still no night_step after advance");
    }
    assert.deepStrictEqual(
      specInbox.filter((m) => m.type === "night_step"), []);
    const witchPrompts = inboxes.get(witchSeat)
      .filter((m) => m.type === "night_prompt").map((m) => m.step);
    assert.deepStrictEqual(witchPrompts, ["witch"],
      "witch privately prompted");
    assert.strictEqual(rm.stateFor(room, witchSeat).nightStep, "witch");
    assert.strictEqual(rm.stateFor(room, seerSeat).nightStep, null,
      "seer does not learn the witch is alive/acting");
    assert.strictEqual(rm.stateFor(room, villager.seat).nightStep, null);
    assert.strictEqual(rm.stateFor(room, 0).nightStep, null);
  } finally {
    if (room.game) room.game.dispose();
    rm.dispose();
  }
});

test("86C: dead god's missing step is no longer observable", () => {
  const { rm, room, players, inboxes, specInbox } = makeRoom();
  try {
    const g = room.game;
    const witchSeat = seatOfRole(players, "女巫");
    const seerSeat = seatOfRole(players, "預言家");
    // Witch died unannounced (role not revealed): her step is
    // absent from tonight's sequence — exactly what the old
    // broadcast leaked. Drive wolves -> (no witch) -> seer.
    players[witchSeat - 1].alive = false;
    const victim = players.find((p) => p.role === "平民");
    for (const p of players.filter((q) => q.role === "狼人")) {
      const r = g.submitNightAction(p.seat,
        { kind: "wolf_kill", target: victim.seat }, false);
      assert.ok(r.ok, JSON.stringify(r));
    }
    assert.strictEqual(g.nightStep, "seer",
      "engine skips dead witch (internal tracking unchanged)");
    for (const p of players) {
      assert.deepStrictEqual(
        inboxes.get(p.seat).filter((m) => m.type === "night_step"), [],
        "seat " + p.seat + " cannot observe the missing witch step");
      if (p.seat !== seerSeat) {
        assert.strictEqual(rm.stateFor(room, p.seat).nightStep, null,
          "seat " + p.seat + " state does not reveal seer step");
      }
    }
    assert.deepStrictEqual(
      specInbox.filter((m) => m.type === "night_step"), []);
    assert.strictEqual(rm.stateFor(room, seerSeat).nightStep, "seer",
      "seer actor still sees own step");
    const seerPrompts = inboxes.get(seerSeat)
      .filter((m) => m.type === "night_prompt").map((m) => m.step);
    assert.deepStrictEqual(seerPrompts, ["seer"]);
  } finally {
    if (room.game) room.game.dispose();
    rm.dispose();
  }
});
