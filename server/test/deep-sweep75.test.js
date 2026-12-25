"use strict";
/* ninefix75-C deep sweep: match-record won flags. onGameOver used
   (winner==="wolf")===isEffectiveWolf, so a third/zombie/solo win
   recorded every non-wolf seat as won, and a good win recorded
   dead third-party seats as won (probe: zombie solo win = 8
   recorded winners). Won now comes from the engine winnerSeats. */
const test = require("node:test");
const assert = require("node:assert");
const { createServer } = require("../src/index");

function makeApp(captured) {
  const db = {
    backend: "probe",
    getUserById: (id) => ({ id, provider: "email", name: id }),
    recordMatch: (m) => {
      captured.push(m);
      return { recorded: m.players.length };
    },
    listQueueEntries: () => [], listRoomInvites: () => [],
    pruneQueueEntries: () => {}, pruneRoomInvites: () => {},
    getGuildMembership: () => null,
  };
  return createServer({ db, config: { staticDir: null, port: 0,
    jwtSecret: "probe-secret", phaseTimeoutMs: 0 } });
}
function seatRoom(app, board) {
  const r = app.rooms.createRoom(board, "H", null, true, null, null, "u1");
  const room = r.room;
  for (let i = 2; i <= room.size; i++) {
    app.rooms.addHuman(room, "P" + i, false, null, "u" + i);
  }
  room.players.forEach((p) => { p.connected = true; p.ready = true; });
  assert.ok(!app.rooms.startGame(room, 1).error, "game starts");
  return room;
}
const wonSeats = (m) => m.players.filter((p) => p.won)
  .map((p) => p.seat).sort((a, b) => a - b);

test("75C zombie solo win records only the zombie as won", () => {
  const captured = [];
  const app = makeApp(captured);
  try {
    const room = seatRoom(app, "12-zombie");
    const g = room.game;
    const zombie = room.players.find((p) => p.role === "殭屍");
    room.players.forEach((p) => {
      if (p.seat !== zombie.seat) g.infected[p.seat] = 1;
    });
    assert.ok(g.checkWin());
    assert.strictEqual(captured.length, 1);
    assert.strictEqual(captured[0].winner, "zombie");
    assert.deepStrictEqual(wonSeats(captured[0]), [zombie.seat]);
  } finally { app.rooms.dispose(); }
});

test("75C good win does not record dead third-party seats as won", () => {
  const captured = [];
  const app = makeApp(captured);
  try {
    const room = seatRoom(app, "10-cupids");
    const g = room.game;
    const cupid = room.players.find((p) => p.role === "丘比特");
    const goods = room.players.filter((p) =>
      !["狼人", "丘比特"].includes(p.role));
    g.cupidFaction = "third";
    g.lovers = [goods[0].seat, goods[1].seat];
    room.players.forEach((p) => {
      if (p.role === "狼人" || p.seat === cupid.seat ||
          g.lovers.includes(p.seat)) p.alive = false;
    });
    assert.ok(g.checkWin());
    assert.strictEqual(captured[0].winner, "good");
    const expect = room.players
      .filter((p) => g.effectiveFaction(p) === "good")
      .map((p) => p.seat).sort((a, b) => a - b);
    assert.deepStrictEqual(wonSeats(captured[0]), expect);
    assert.ok(!wonSeats(captured[0]).includes(cupid.seat));
  } finally { app.rooms.dispose(); }
});

test("75C third win records only the trio; wolf win unchanged", () => {
  const captured = [];
  const app = makeApp(captured);
  try {
    const room = seatRoom(app, "10-cupids");
    const g = room.game;
    const cupid = room.players.find((p) => p.role === "丘比特");
    const goods = room.players.filter((p) =>
      !["狼人", "丘比特"].includes(p.role));
    g.cupidFaction = "third";
    g.lovers = [goods[0].seat, goods[1].seat];
    room.players.forEach((p) => {
      if (![cupid.seat, ...g.lovers].includes(p.seat)) p.alive = false;
    });
    assert.ok(g.checkWin());
    assert.strictEqual(captured[0].winner, "third");
    assert.deepStrictEqual(wonSeats(captured[0]),
      [cupid.seat, ...g.lovers].sort((a, b) => a - b));
  } finally { app.rooms.dispose(); }

  const captured2 = [];
  const app2 = makeApp(captured2);
  try {
    const room = seatRoom(app2, "6-rookie");
    const g = room.game;
    room.players.forEach((p) => {
      if (["預言家", "獵人"].includes(p.role)) p.alive = false;
    });
    assert.ok(g.checkWin());
    assert.strictEqual(captured2[0].winner, "wolf");
    const expect = room.players
      .filter((p) => g.effectiveFaction(p) === "wolf")
      .map((p) => p.seat).sort((a, b) => a - b);
    assert.deepStrictEqual(wonSeats(captured2[0]), expect);
  } finally { app2.rooms.dispose(); }
});
