"use strict";
/* HK狼人殺 batch-84 C server deep sweep: WS day_choice dispatch
   dropped msg.target, so a human 復仇者 (revenge, 12-shadow) could
   never assassinate the seat they picked — the engine received
   target 0 （放棄）, consumed the skill, and nobody died. Engine
   tests called submitDayChoice directly with {target}, so the
   dispatch-layer drop was invisible to the suite. */
const test = require("node:test");
const assert = require("node:assert");
const { RoomManager } = require("../src/rooms");
const { Game } = require("../src/game-engine");

function dispatchDayChoice(game, seat, msg) {
  const rm = new RoomManager({ phaseTimeoutMs: 0 });
  const sent = [];
  const conn = { send: (o) => sent.push(o) };
  const room = { started: true, board: "12-shadow",
    players: game.players || [], game };
  const me = { seat, spectator: false };
  rm.dispatch(Object.assign({ type: "day_choice" }, msg),
    { conn, room, me, err: (code) => sent.push({ type: "error", code }) });
  rm.dispose();
  return sent;
}

test("84C: day_choice dispatch forwards the revenge target seat", () => {
  let captured = null;
  const game = { phase: "vote", players: [],
    submitDayChoice(seat, payload) {
      captured = { seat, payload }; return { ok: true };
    } };
  const sent = dispatchDayChoice(game, 11,
    { kind: "revenge", target: 8 });
  assert.deepStrictEqual(captured,
    { seat: 11, payload: { kind: "revenge", activate: undefined,
      direction: undefined, target: 8 } });
  assert.deepStrictEqual(sent, [{ type: "action_ok", kind: "day_choice" }]);
});

test("84C: human revenge assassination through dispatch kills the pick", () => {
  const roles = ["狼人", "狼人", "狼人", "預言家", "女巫", "守衛",
    "平民", "平民", "平民", "影子", "復仇者", "混子"];
  const players = roles.map((_, k) => ({ seat: k + 1,
    name: "P" + (k + 1), isBot: false, connected: true,
    ready: true, botTakeover: false }));
  const events = [];
  const g = new Game("12-shadow", players,
    (ev, only) => events.push({ ev, only }),
    { phaseTimeoutMs: 0, sheriff: false });
  g.dealRoles = () => roles.slice();
  g.start();
  /* Directed state exactly as the death chain leaves it when the
     human 復仇者 (seat 11, helping wolves) dies and the choice
     pauses: pending revenge + open death ctx. Seat 8 is a good
     villager, so the assassination must kill them. */
  g.revengeFaction = "wolf";
  players[10].alive = false;
  g.pendingDayChoice = { kind: "revenge", seat: 11, role: "復仇者" };
  g._deathCtx = { queue: [], deaths: [], deferShot: false,
    sheriffDied: null, onDone: () => {} };
  const sent = dispatchDayChoice(g, 11, { kind: "revenge", target: 8 });
  assert.deepStrictEqual(sent, [{ type: "action_ok", kind: "day_choice" }]);
  assert.strictEqual(g.revengeUsed, true);
  assert.strictEqual(players[7].alive, false,
    "picked seat 8 assassinated (was: target dropped, 放棄， alive)");
  const result = events.filter((e) => e.ev.type === "day_choice_result");
  assert.strictEqual(result.length, 1);
  assert.strictEqual(result[0].ev.target, 8);
  assert.strictEqual(result[0].ev.died, 8);
  g.dispose();
});

test("84C: forwarded bad targets are still rejected by the engine", () => {
  const roles = ["狼人", "狼人", "狼人", "預言家", "女巫", "守衛",
    "平民", "平民", "平民", "影子", "復仇者", "混子"];
  const players = roles.map((_, k) => ({ seat: k + 1,
    name: "P" + (k + 1), isBot: false, connected: true,
    ready: true, botTakeover: false }));
  const g = new Game("12-shadow", players, () => {},
    { phaseTimeoutMs: 0, sheriff: false });
  g.dealRoles = () => roles.slice();
  g.start();
  g.revengeFaction = "wolf";
  players[10].alive = false;
  players[7].alive = false; // seat 8 already dead
  g.pendingDayChoice = { kind: "revenge", seat: 11, role: "復仇者" };
  g._deathCtx = { queue: [], deaths: [], deferShot: false,
    sheriffDied: null, onDone: () => {} };
  for (const target of [11, 8, "7", 99, 1.5]) {
    const sent = dispatchDayChoice(g, 11, { kind: "revenge", target });
    assert.deepStrictEqual(sent,
      [{ type: "error", code: "bad_target" }], "target " + target);
    assert.ok(g.pendingDayChoice, "choice still pending");
    assert.strictEqual(g.revengeUsed, false, "skill not consumed");
  }
  g.dispose();
});

test("84C: other day_choice kinds keep their fields unchanged", () => {
  const seen = [];
  const game = { phase: "vote", players: [],
    submitDayChoice(seat, payload) {
      seen.push(payload); return { ok: true };
    } };
  dispatchDayChoice(game, 5, { kind: "prince", activate: false });
  dispatchDayChoice(game, 5, { kind: "robot", activate: true });
  dispatchDayChoice(game, 5, { kind: "direction", direction: "reverse" });
  assert.strictEqual(seen[0].activate, false);
  assert.strictEqual(seen[1].activate, true);
  assert.strictEqual(seen[2].direction, "reverse");
});
