"use strict";
/* HK狼人殺 ninefix64 B路：狼靈幻境真人12人 WS 全流程模擬測試。
   真 HTTP + RFC6455 WS（server/src/ws.js）+ RoomManager，12 個真人
   client（無 Bot 補位）+ 觀戰 client，全部行動經 WS 訊息送出；
   白箱只用嚟編排（知角色/附身先可以寫劇本）同核對 server 狀態，
   斷言以 client 實際收到嘅 event / room_state 為準。
   附身神用 deterministic seed 揀（mulberry32，deal+附身同序）：
     seed3 附身毒師 / seed9 附身預言家 / seed4 附身攝夢人 /
     seed2 附身騎士 / seed1 附身白癡。
   Run: node --test test/wolf-spirit-ws.test.js (from server/) */
const test = require("node:test");
const assert = require("node:assert");
const net = require("net");
const crypto = require("crypto");
const http = require("http");
const { RoomManager } = require("../src/rooms");
const { attachWebSocket } = require("../src/ws");

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, timeoutMs) {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > (timeoutMs || 4000))
      throw new Error("timeout waiting: " + what);
    await sleep(10);
  }
}

/* Raw RFC6455 client (masked frames, no deps) — same shape as rooms.test.js */
class RawWs {
  constructor(port) {
    this.port = port; this.messages = []; this.buffer = Buffer.alloc(0);
    this.closed = false;
  }
  connect() {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString("base64");
      this.socket = net.connect(this.port, "127.0.0.1", () => {
        this.socket.write("GET /ws HTTP/1.1\r\nHost: 127.0.0.1\r\n" +
          "Upgrade: websocket\r\nConnection: Upgrade\r\n" +
          "Sec-WebSocket-Key: " + key + "\r\nSec-WebSocket-Version: 13\r\n\r\n");
      });
      let handshaken = false;
      this.socket.on("data", (chunk) => {
        if (!handshaken) {
          const idx = chunk.indexOf("\r\n\r\n");
          assert.ok(chunk.slice(0, idx).toString().includes("101"), "upgrade 101");
          handshaken = true; chunk = chunk.slice(idx + 4); resolve();
          if (!chunk.length) return;
        }
        this.buffer = Buffer.concat([this.buffer, chunk]); this.drain();
      });
      this.socket.on("error", reject);
      this.socket.on("close", () => { this.closed = true; });
    });
  }
  drain() {
    for (;;) {
      const buf = this.buffer;
      if (buf.length < 2) return;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (buf.length < off + len) return;
      const opcode = buf[0] & 0x0f;
      const payload = buf.slice(off, off + len);
      this.buffer = buf.slice(off + len);
      if (opcode === 0x9) { this.sendFrame(0xA, payload); continue; }
      if (opcode !== 0x1) continue;
      this.messages.push(JSON.parse(payload.toString("utf8")));
    }
  }
  sendFrame(opcode, payload) {
    const mask = crypto.randomBytes(4);
    const len = payload.length;
    let header;
    if (len < 126) { header = Buffer.alloc(2); header[1] = 0x80 | len; }
    else if (len < 65536) { header = Buffer.alloc(4); header[1] = 0x80 | 126; header.writeUInt16BE(len, 2); }
    else { header = Buffer.alloc(10); header[1] = 0x80 | 127; header.writeBigUInt64BE(BigInt(len), 2); }
    header[0] = 0x80 | opcode;
    const masked = Buffer.from(payload);
    for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
    this.socket.write(Buffer.concat([header, mask, masked]));
  }
  send(obj) { this.sendFrame(0x1, Buffer.from(JSON.stringify(obj), "utf8")); }
  close() {
    try { this.sendFrame(0x8, Buffer.from([0x03, 0xe8])); } catch (e) {}
    try { this.socket.end(); } catch (e) {}
    const sock = this.socket;
    setTimeout(() => { try { sock.destroy(); } catch (e) {} }, 100).unref();
    this.closed = true;
  }
  find(pred) { return this.messages.find(pred); }
  filter(pred) { return this.messages.filter(pred); }
  lastState() {
    const s = this.filter((m) => m.type === "room_state");
    return s[s.length - 1] || null;
  }
  async waitMsg(pred, what) {
    return until(() => this.find(pred), what || "message");
  }
}

/* One 12-human wolf-spirit table over real WS. */
class Table {
  constructor(seed, opts) {
    opts = opts || {};
    this.seed = seed; this.sheriffOpt = opts.sheriff;
    this.rooms = new RoomManager({
      phaseTimeoutMs: 0, rnd: mulberry32(seed),
      takeoverGraceMs: opts.takeoverGraceMs == null ? 60000 : opts.takeoverGraceMs,
    });
    this.server = http.createServer();
    this.serverConns = new Set();
    attachWebSocket(this.server, "/ws", (conn, req) => {
      conn.clientIp = req.socket.remoteAddress;
      this.serverConns.add(conn);
      conn.on("close", () => this.serverConns.delete(conn));
      this.rooms.handleConnection(conn, []);
    });
    this.clients = {}; // seat -> RawWs
    this.spectators = [];
  }
  async open() {
    await new Promise((r) => this.server.listen(0, "127.0.0.1", r));
    this.port = this.server.address().port;
    const host = new RawWs(this.port); await host.connect();
    await host.waitMsg((m) => m.type === "welcome", "welcome");
    const welcome = host.find((m) => m.type === "welcome");
    assert.ok(welcome.boards.includes("12-wolf-spirit"), "welcome 40板含狼靈");
    assert.strictEqual(welcome.boards.length, 40, "welcome boards=40");
    assert.strictEqual(welcome.sheriffDefaults["12-wolf-spirit"], false,
      "狼靈預設無警長");
    host.send({ type: "create_room", board: "12-wolf-spirit", name: "P1",
      sheriff: this.sheriffOpt });
    const joined = await host.waitMsg((m) => m.type === "room_joined", "host joined");
    this.code = joined.code; this.clients[joined.seat] = host;
    this.tokens = { [joined.seat]: joined.token };
    for (let i = 2; i <= 12; i++) {
      const c = new RawWs(this.port); await c.connect();
      c.send({ type: "join_room", code: this.code, name: "P" + i });
      const j = await c.waitMsg((m) => m.type === "room_joined", "join P" + i);
      this.clients[j.seat] = c; this.tokens[j.seat] = j.token;
      c.send({ type: "ready", ready: true });
    }
    await sleep(30);
    host.send({ type: "start" });
    await until(() => this.game() && this.game().phase === "night", "night1");
    await sleep(30);
    // every human got exactly own role; wolves got teammates
    for (let seat = 1; seat <= 12; seat++) {
      const yr = this.clients[seat].find((m) => m.type === "your_role");
      assert.ok(yr, "your_role seat " + seat);
      assert.strictEqual(yr.role, this.bySeat(seat).role, "own role seat " + seat);
      const isWolfSeat = ["冰狼王", "火狼王", "狼人"].includes(yr.role);
      if (isWolfSeat) assert.strictEqual(yr.wolfTeammates.length, 4, "wolf mates");
      else assert.ok(!yr.wolfTeammates, "good no wolf mates seat " + seat);
    }
    return this;
  }
  async addSpectator() {
    const c = new RawWs(this.port); await c.connect();
    c.send({ type: "spectate_room", code: this.code, name: "觀眾" });
    await c.waitMsg((m) => m.type === "room_joined" && m.spectator, "spectator joined");
    await sleep(20);
    this.spectators.push(c);
    return c;
  }
  room() { return this.rooms.rooms.get(this.code); }
  game() { return this.room() && this.room().game; }
  bySeat(seat) { return this.game().bySeat(seat); }
  seatOf(role) {
    const p = this.game().players.find((q) => q.role === role);
    assert.ok(p, "role " + role); return p.seat;
  }
  seatsOf(role) {
    return this.game().players.filter((q) => q.role === role).map((q) => q.seat);
  }
  possessedSeat() { return this.game().wolfSpirit.possessedSeat; }
  client(seat) { return this.clients[seat]; }
  allClients() {
    return Object.values(this.clients).concat(this.spectators);
  }
  /* Send one WS message and wait for its ack/error (count-based). */
  async sendAck(seat, msg, ackType) {
    const c = this.client(seat);
    const before = c.messages.length;
    c.send(msg);
    const m = await until(() => c.messages.slice(before)
      .find((x) => x.type === (ackType || "action_ok") || x.type === "error"),
      "ack " + msg.type + " seat " + seat);
    await sleep(3);
    return m;
  }
  async nightAction(seat, action) {
    return this.sendAck(seat, { type: "night_action", action }, "action_ok");
  }
  /* Drive a whole night. plan(step, player, game) -> action (required
     for every actor; return undefined to fail loudly). */
  async night(plan) {
    const g = this.game();
    assert.strictEqual(g.phase, "night", "night phase, got " + g.phase);
    let guard = 0;
    while (g.phase === "night" && guard++ < 12) {
      const step = g.nightStep;
      const actors = g.actorsFor(step).filter((p) => !g.pending[p.seat]);
      assert.ok(actors.length, "actors for " + step);
      for (const p of actors) {
        if (g.phase !== "night" || g.nightStep !== step) break;
        if (g.pending[p.seat]) continue;
        const act = plan(step, p, g);
        assert.ok(act, "plan for " + step + " seat " + p.seat + " " + p.role);
        const r = await this.nightAction(p.seat, act);
        assert.strictEqual(r.type, "action_ok",
          step + " seat " + p.seat + " " + JSON.stringify(act) +
          " -> " + JSON.stringify(r));
      }
    }
    assert.notStrictEqual(g.phase, "night", "night finished");
    await sleep(30);
  }
  /* Speech / last-words turns until phase leaves turn phases. */
  async turns(stopAt) {
    const g = this.game();
    let guard = 0;
    while (["speech", "last_words", "boom_last_words", "speech_direction",
      "sheriff_speech", "sheriff_pk_speech"].includes(g.phase) &&
      !(stopAt && stopAt.includes(g.phase)) && guard++ < 40) {
      if (g.phase === "speech_direction") {
        this.client(g.sheriffSeat).send(
          { type: "speech_direction", direction: "forward" });
        await sleep(20); continue;
      }
      const cur = g.currentSpeaker();
      assert.ok(cur !== null, "speaker in " + g.phase);
      this.client(cur).send({ type: "speech_done" });
      await sleep(6);
    }
    await sleep(10);
  }
  async voteExile(seat) {
    const g = this.game();
    assert.strictEqual(g.phase, "vote", "vote phase, got " + g.phase);
    for (const p of g.eligibleVoters()) {
      const r = await this.sendAck(p.seat,
        { type: "vote", target: p.seat === seat ? 0 : seat }, "vote_ok");
      assert.strictEqual(r.type, "vote_ok", "vote seat " + p.seat);
    }
    await sleep(30);
  }
  async sheriffElection(electSeat) {
    const g = this.game();
    assert.strictEqual(g.phase, "sheriff_signup",
      "sheriff signup, got " + g.phase);
    for (const seat of g._electionEligible.slice()) {
      const r = await this.sendAck(seat,
        { type: "sheriff_signup", run: seat === electSeat }, "action_ok");
      assert.strictEqual(r.type, "action_ok", "signup " + seat);
    }
    await this.turns(["sheriff_vote", "sheriff_pk_vote", "speech",
      "speech_direction", "vote"]); // sheriff speech only
    if (g.phase === "sheriff_vote" || g.phase === "sheriff_pk_vote") {
      for (const seat of g.sheriffVoters(g.phase === "sheriff_pk_vote")) {
        const r = await this.sendAck(seat,
          { type: "sheriff_vote", target: seat === electSeat ? 0 : electSeat },
          "action_ok");
        assert.strictEqual(r.type, "action_ok", "sheriff vote " + seat);
      }
    }
    await sleep(30);
  }
  announce(day) {
    return this.client(1).filter((m) => m.type === "day_announce" && m.day === day)[0];
  }
  assertNoPossessedLeak() {
    for (const c of this.allClients()) {
      for (const m of c.messages) {
        if (m.type === "game_over") continue;
        const s = JSON.stringify(m);
        assert.ok(!s.includes("possessedSeat"),
          "possessedSeat leak in " + m.type);
        assert.ok(!s.includes("狼靈附身"), "附身 leak in " + m.type);
      }
    }
  }
  async close() {
    for (const c of this.allClients()) c.close();
    for (const conn of this.serverConns) {
      try { conn.terminate(); } catch (e) {}
    }
    this.rooms.dispose();
    if (this.server.closeAllConnections) this.server.closeAllConnections();
    await Promise.race([
      new Promise((r) => this.server.close(r)), sleep(500)]);
  }
}

/* Default night plan builder from a spec object:
   {dream, knife, second, poison, seer} seats or null. */
function planOf(t, spec) {
  return (step, p, g) => {
    if (step === "dreamer") return { kind: "dream", target: spec.dream };
    if (step === "wolves") {
      if (g.day === 1) return { kind: "wolf_kill", target: null };
      const act = { kind: "wolf_kill", target: spec.knife };
      if (g.wolfSpiritFireExtraTonight())
        act.secondTarget = spec.second == null ? null : spec.second;
      return act;
    }
    if (step === "poisoner")
      return { kind: "poisoner_poison", target: spec.poison == null ? null : spec.poison };
    if (step === "seer")
      return { kind: "seer_check", target: spec.seer == null ? null : spec.seer };
    return undefined;
  };
}

test("A 主流程：附身毒師→毒失效暗示→冰封→火兩刀→攝夢連守→完局揭曉（12真人+觀戰）", async () => {
  // seed3: 1毒師（附身）2民3攝夢4火5民6狼7狼8騎士9民10預言11冰12白癡
  const t = await new Table(3).open();
  try {
    assert.strictEqual(t.possessedSeat(), 1);
    const spec = await t.addSpectator();
    // spectator state: no role secrets
    const sState = spec.lastState();
    assert.ok(!sState.you || !sState.you.role, "spectator no role");
    assert.ok(!sState.roles, "spectator no roles pre-end");

    /* N1: dream 2; wolf tries knife (must error), then pass;
       possessed poisoner poisons ice 11; seer checks wolf 6 */
    const g = t.game();
    assert.strictEqual(g.nightStep, "dreamer", "夜序攝夢先");
    let r = await t.nightAction(3, { kind: "dream", target: 2 });
    assert.strictEqual(r.type, "action_ok");
    assert.strictEqual(g.nightStep, "wolves");
    const wolfPrompt = t.client(6).find((m) => m.type === "night_prompt" && m.step === "wolves");
    assert.strictEqual(wolfPrompt.firstNightNoKnife, true, "首夜 prompt 唔刀");
    r = await t.nightAction(6, { kind: "wolf_kill", target: 2 });
    assert.strictEqual(r.type, "error");
    assert.strictEqual(r.code, "wolf_spirit_first_night_no_knife", "首夜刀被拒");
    for (const seat of [4, 6, 7, 11]) {
      r = await t.nightAction(seat, { kind: "wolf_kill", target: null });
      assert.strictEqual(r.type, "action_ok", "首夜 pass " + seat);
    }
    assert.strictEqual(g.nightStep, "poisoner", "夜序毒師");
    const poisonPrompt = t.client(1).find((m) => m.type === "night_prompt" && m.step === "poisoner");
    assert.strictEqual(poisonPrompt.poisonLeft, 1);
    assert.ok(!poisonPrompt.sealed);
    r = await t.nightAction(1, { kind: "poisoner_poison", target: 11 });
    assert.strictEqual(r.type, "action_ok");
    // poisoner_result private to poisoner only
    assert.ok(t.client(1).find((m) => m.type === "poisoner_result"));
    for (const seat of [2, 6, 10])
      assert.ok(!t.client(seat).find((m) => m.type === "poisoner_result"),
        "poisoner_result 唔洩漏 seat " + seat);
    assert.ok(!spec.find((m) => m.type === "poisoner_result"), "觀戰無毒師結果");
    assert.strictEqual(g.nightStep, "seer", "夜序預言最後");
    r = await t.nightAction(10, { kind: "seer_check", target: 6 });
    assert.strictEqual(r.type, "action_ok");
    const seerRes = t.client(10).find((m) => m.type === "seer_result");
    assert.strictEqual(seerRes.isWolf, true, "正常預言查狼");
    assert.ok(!t.client(6).find((m) => m.type === "seer_result"), "查驗唔洩漏");
    await sleep(30);

    /* D1: poison hint, peaceful, exile ice 11 -> flip ice_seal */
    const ann1 = t.announce(1);
    assert.ok(ann1, "day1 announce");
    assert.deepStrictEqual(ann1.deaths, [], "首夜平安（附身毒失效）");
    assert.strictEqual(ann1.poisonHint, true, "毒失效暗示");
    assert.ok(spec.find((m) => m.type === "day_announce" && m.poisonHint),
      "觀戰收到毒失效暗示");
    assert.strictEqual(g.poisonerPoisonLeft, 0, "附身毒照消耗");
    assert.ok(t.bySeat(11).alive, "冰狼王毒唔死");
    t.assertNoPossessedLeak();
    await t.turns();
    await t.voteExile(11);
    for (const c of t.allClients()) {
      const flip = c.find((m) => m.type === "wolf_spirit_flip");
      assert.ok(flip, "flip broadcast to all incl spectator");
      assert.strictEqual(flip.effect, "ice_seal");
      assert.strictEqual(flip.seat, 11);
    }
    // public wolf-spirit state must reach spectator too (flip is public)
    const specStateAfterFlip = spec.lastState();
    assert.ok(specStateAfterFlip.wolfSpirit &&
      specStateAfterFlip.wolfSpirit.iceSealNight === 2,
      "觀戰 room_state 有公開狼靈狀態 iceSealNight=2, got " +
      JSON.stringify(specStateAfterFlip.wolfSpirit));
    assert.strictEqual(t.client(2).lastState().you.wolfSpirit.iceSealNight, 2);
    await t.turns(); // ice last words

    /* N2 ice seal: dream 9, knife knight 8, poisoner empty+sealed,
       seer sealed pass -> unknown */
    assert.strictEqual(g.phase, "night"); assert.strictEqual(g.day, 2);
    r = await t.nightAction(3, { kind: "dream", target: 9 });
    assert.strictEqual(r.type, "action_ok");
    for (const seat of [4, 6, 7]) {
      r = await t.nightAction(seat, { kind: "wolf_kill", target: 8 });
      assert.strictEqual(r.type, "action_ok");
    }
    const pp2 = t.client(1).filter((m) => m.type === "night_prompt" && m.step === "poisoner").pop();
    assert.strictEqual(pp2.sealed, true, "冰封毒師 prompt sealed");
    assert.strictEqual(pp2.poisonLeft, 0);
    r = await t.nightAction(1, { kind: "poisoner_poison", target: 6 });
    assert.strictEqual(r.code, "no_poison_left", "無毒再毒被拒");
    r = await t.nightAction(1, { kind: "poisoner_poison", target: null });
    assert.strictEqual(r.type, "action_ok", "毒師 pass 過步");
    const sp2 = t.client(10).filter((m) => m.type === "night_prompt" && m.step === "seer").pop();
    assert.strictEqual(sp2.sealed, true, "冰封預言 prompt sealed");
    r = await t.nightAction(10, { kind: "seer_check", target: null });
    assert.strictEqual(r.type, "action_ok", "冰封預言可 pass");
    const seerRes2 = t.client(10).filter((m) => m.type === "seer_result").pop();
    assert.strictEqual(seerRes2.unknown, true);
    assert.strictEqual(seerRes2.isWolf, null, "查唔到唔當好人");
    assert.strictEqual(seerRes2.sealed, true);
    await sleep(30);

    /* D2: knight dead, boom banned, exile fire 4 -> stays */
    const ann2 = t.announce(2);
    assert.deepStrictEqual(ann2.deaths.map((d) => d.seat), [8], "騎士被刀");
    assert.ok(!ann2.poisonHint, "冰封夜無毒失效暗示");
    assert.strictEqual(t.client(6).lastState().you.canWolfBoom, false,
      "效果日 canWolfBoom=false");
    // boom attempt during speech
    assert.strictEqual(g.phase, "speech");
    r = await t.sendAck(6, { type: "wolf_boom" }, "action_ok");
    assert.strictEqual(r.code, "wolf_spirit_boom_banned", "禁自爆");
    await t.turns();
    await t.voteExile(4);
    const flip2 = t.client(2).filter((m) => m.type === "wolf_spirit_flip").pop();
    assert.strictEqual(flip2.effect, "fire_extra_knife");
    assert.ok(t.bySeat(4).alive, "火狼王留場");
    assert.strictEqual(t.client(2).lastState().players
      .find((p) => p.seat === 4).alive, true, "火狼王 state 存活");
    assert.strictEqual(spec.lastState().wolfSpirit.firePendingSeat, 4,
      "觀戰 state 有 firePendingSeat");
    await t.turns(); // fire last words

    /* N3 fire two knives: dream 2, first knife seer 10,
       second knife villager 9 (majority), poisoner pass, seer checks 6 */
    assert.strictEqual(g.day, 3);
    r = await t.nightAction(3, { kind: "dream", target: 2 });
    assert.strictEqual(r.type, "action_ok");
    const wp3 = t.client(4).filter((m) => m.type === "night_prompt" && m.step === "wolves").pop();
    assert.strictEqual(wp3.fireExtraKnife, true, "火夜 prompt 兩刀");
    assert.ok(!wp3.firstNightNoKnife);
    for (const [seat, second] of [[4, 9], [6, 9], [7, 5]]) {
      r = await t.nightAction(seat,
        { kind: "wolf_kill", target: 10, secondTarget: second });
      assert.strictEqual(r.type, "action_ok", "兩刀投票 " + seat);
    }
    // wolf_vote carries secondTarget to pack only
    const wv = t.client(6).filter((m) => m.type === "wolf_vote" && m.fromSeat === 4).pop();
    assert.strictEqual(wv.secondTarget, 9, "狼隊見第二刀投票");
    assert.ok(!t.client(2).find((m) => m.type === "wolf_vote"), "好人無 wolf_vote");
    r = await t.nightAction(1, { kind: "poisoner_poison", target: null });
    assert.strictEqual(r.type, "action_ok");
    r = await t.nightAction(10, { kind: "seer_check", target: 6 });
    assert.strictEqual(r.type, "action_ok");
    await sleep(30);

    /* D3: seer + second-knife villager + fire exit; boom banned; exile 6 */
    const ann3 = t.announce(3);
    const dead3 = ann3.deaths.map((d) => d.seat).sort((a, b) => a - b);
    assert.deepStrictEqual(dead3, [4, 9, 10], "兩刀+火退出死訊");
    assert.strictEqual(ann3.deaths.find((d) => d.seat === 4).cause,
      "wolf_spirit_fire_exit", "火退出 cause");
    assert.ok(!t.bySeat(4).alive);
    assert.strictEqual(g.wolfSpirit.firePendingSeat, 0, "firePending 清除");
    r = await t.sendAck(7, { type: "wolf_boom" }, "action_ok");
    assert.strictEqual(r.code, "wolf_spirit_boom_banned", "火效果日禁爆");
    await t.turns();
    await t.voteExile(6);
    await t.turns();

    /* N4: dreamer 連守 2 (N3 dream 2) -> dream death; knife idiot 12 */
    await t.night(planOf(t, { dream: 2, knife: 12, poison: null, seer: null }));
    const ann4 = t.announce(4);
    const d2 = ann4.deaths.find((d) => d.seat === 2);
    assert.ok(d2 && d2.cause === "dream_death", "連守第二晚夢死");
    assert.ok(ann4.deaths.some((d) => d.seat === 12), "白癡被刀");
    t.assertNoPossessedLeak();

    /* D4: exile last wolf 7 -> good win, possessed reveal to all */
    await t.turns();
    await t.voteExile(7);
    await sleep(50);
    assert.strictEqual(g.phase, "ended");
    assert.strictEqual(g.winner, "good");
    for (const c of t.allClients()) {
      const over = c.find((m) => m.type === "game_over");
      assert.ok(over, "game_over to all incl spectator");
      assert.strictEqual(over.wolfSpiritPossessedSeat, 1, "附身揭曉座位");
      assert.strictEqual(over.wolfSpiritPossessedRole, "毒師", "附身揭曉角色");
    }
    // reconnect after game over: state must still carry the reveal
    const re = new RawWs(t.port); await re.connect();
    re.send({ type: "reconnect", code: t.code, token: t.tokens[1] });
    await re.waitMsg((m) => m.type === "room_joined", "reconnect joined");
    await sleep(30);
    const reState = re.lastState();
    assert.strictEqual(reState.phase, "ended");
    assert.strictEqual(reState.wolfSpiritPossessedSeat, 1,
      "完局重連 state 有附身揭曉");
    assert.strictEqual(reState.wolfSpiritPossessedRole, "毒師");
    re.close();
    // spectator joining after end also sees reveal in state
    const spec2 = await t.addSpectator();
    assert.strictEqual(spec2.lastState().wolfSpiritPossessedSeat, 1,
      "完局後觀戰 state 有附身揭曉");
  } finally { await t.close(); }
});

test("B 附身預言家查唔到（非冰封）+ 毒師正常毒火狼王無翻牌 + 騎士決鬥殺冰無翻牌", async () => {
  // seed9: 1狼2民3白癡4冰5騎士6民7預言（附身）8毒師9攝夢10火11民12狼
  const t = await new Table(9).open();
  try {
    assert.strictEqual(t.possessedSeat(), 7);
    // N1 dream self 9 （可守自己）, pass, poison fire 10, seer check 1
    await t.night(planOf(t, { dream: 9, poison: 10, seer: 1 }));
    const sr = t.client(7).find((m) => m.type === "seer_result");
    assert.strictEqual(sr.unknown, true, "附身預言查唔到");
    assert.strictEqual(sr.isWolf, null);
    assert.ok(!sr.sealed, "非冰封查唔到唔標 sealed（唔洩漏附身）");
    const ann1 = t.announce(1);
    assert.deepStrictEqual(ann1.deaths.map((d) => d.seat), [10], "毒師毒死火狼王");
    assert.strictEqual(ann1.deaths[0].cause, "poison");
    assert.ok(!ann1.poisonHint, "毒成功無暗示");
    assert.ok(!t.client(2).find((m) => m.type === "wolf_spirit_flip"),
      "夜死火狼王無翻牌（假設4）");
    t.assertNoPossessedLeak();
    // D1: first-night last words (fire 10), then speech knight duel
    assert.strictEqual(t.game().phase, "last_words", "首夜死者遺言先");
    await t.turns(["speech"]);
    assert.strictEqual(t.game().phase, "speech");
    const r = await t.sendAck(5, { type: "knight_duel", target: 4 }, "action_ok");
    assert.strictEqual(r.type, "action_ok");
    await sleep(30);
    assert.ok(!t.bySeat(4).alive, "決鬥殺冰狼王");
    assert.ok(!t.client(2).find((m) => m.type === "wolf_spirit_flip"),
      "決鬥殺冰無翻牌（假設11）");
    assert.strictEqual(t.game().phase, "night", "決鬥成功入夜");
    assert.strictEqual(t.game().day, 2);
    // N2 not sealed: prompts carry no sealed flag
    await t.nightAction(9, { kind: "dream", target: 2 });
    for (const seat of [1, 12])
      await t.nightAction(seat, { kind: "wolf_kill", target: 11 });
    const pp = t.client(8).filter((m) => m.type === "night_prompt" && m.step === "poisoner").pop();
    assert.ok(!pp.sealed, "決鬥殺冰無冰封夜");
    await t.nightAction(8, { kind: "poisoner_poison", target: null });
    const sp = t.client(7).filter((m) => m.type === "night_prompt" && m.step === "seer").pop();
    assert.ok(!sp.sealed);
    await t.nightAction(7, { kind: "seer_check", target: 12 });
    const sr2 = t.client(7).filter((m) => m.type === "seer_result").pop();
    assert.strictEqual(sr2.unknown, true, "附身預言每晚查唔到");
    await sleep(30);
    assert.deepStrictEqual(t.announce(2).deaths.map((d) => d.seat), [11]);
    t.assertNoPossessedLeak();
  } finally { await t.close(); }
});

test("C 附身攝夢人：連守無夢死/死唔拖人 + 冰封毒唔消耗之後可用", async () => {
  // seed4: 1毒師2攝夢（附身）3騎士4民5預言6白癡7民8火9冰10狼11狼12民
  const t = await new Table(4).open();
  try {
    assert.strictEqual(t.possessedSeat(), 2);
    // N1 dream 6, pass, poison pass, seer 10
    await t.night(planOf(t, { dream: 6, poison: null, seer: 10 }));
    assert.strictEqual(t.client(5).find((m) => m.type === "seer_result").isWolf, true);
    await t.turns();
    await t.voteExile(9); // ice -> seal N2
    assert.strictEqual(t.client(4).find((m) => m.type === "wolf_spirit_flip").effect, "ice_seal");
    await t.turns();
    // N2 sealed: dream 6 again （連守）, knife 7, poisoner sealed tries 10
    const g = t.game();
    await t.nightAction(2, { kind: "dream", target: 6 });
    for (const seat of [8, 10, 11])
      await t.nightAction(seat, { kind: "wolf_kill", target: 7 });
    const r = await t.nightAction(1, { kind: "poisoner_poison", target: 10 });
    assert.strictEqual(r.type, "action_ok", "冰封毒師揀人照收");
    const pres = t.client(1).filter((m) => m.type === "poisoner_result").pop();
    assert.strictEqual(pres.sealed, true);
    await t.nightAction(5, { kind: "seer_check", target: null });
    await sleep(30);
    const ann2 = t.announce(2);
    assert.deepStrictEqual(ann2.deaths.map((d) => d.seat), [7],
      "附身攝夢連守 6 無夢死");
    assert.ok(t.bySeat(6).alive);
    assert.ok(!ann2.poisonHint, "冰封毒無暗示");
    assert.strictEqual(g.poisonerPoisonLeft, 1, "冰封毒唔消耗");
    assert.ok(t.bySeat(10).alive, "冰封毒唔生效");
    // D2 exile possessed dreamer 2 -> drags nobody (6 stays alive)
    await t.turns();
    await t.voteExile(2);
    await sleep(30);
    assert.ok(t.bySeat(6).alive, "附身攝夢死唔拖人");
    await t.turns();
    // N3 no dreamer step; poisoner bottle still usable -> poison wolf 10
    assert.strictEqual(g.nightStep, "wolves", "攝夢死後無 dreamer step");
    await t.night(planOf(t, { knife: 4, poison: 10, seer: 11 }));
    const ann3 = t.announce(3);
    assert.deepStrictEqual(ann3.deaths.map((d) => d.seat).sort((a, b) => a - b),
      [4, 10], "冰封後毒藥可用毒死狼");
    assert.strictEqual(g.poisonerPoisonLeft, 0);
    t.assertNoPossessedLeak();
  } finally { await t.close(); }
});

test("C2 附身攝夢守唔到：夢遊者照被毒死、無暗示", async () => {
  const t = await new Table(4).open();
  try {
    // N1 dream 12, pass, poison 12, seer 10
    await t.night(planOf(t, { dream: 12, poison: 12, seer: 10 }));
    const ann1 = t.announce(1);
    assert.deepStrictEqual(ann1.deaths.map((d) => d.seat), [12],
      "附身攝夢守護無效，夢遊者被毒死");
    assert.ok(!ann1.poisonHint, "守護無效所以無毒失效暗示");
  } finally { await t.close(); }
});

test("D 附身騎士 + sheriff=on：警長流程開、決鬥撞狼自己死無假認證、冰封照行", async () => {
  // seed2: 1毒師2騎士（附身）3冰4民5火6民7民8攝夢9預言10狼11狼12白癡
  const t = await new Table(2, { sheriff: "on" }).open();
  try {
    assert.strictEqual(t.possessedSeat(), 2);
    assert.strictEqual(t.client(4).lastState().sheriffEnabled, true,
      "sheriff=on 狼靈開警長（假設2）");
    await t.night(planOf(t, { dream: 4, poison: null, seer: 10 }));
    await t.sheriffElection(9);
    assert.deepStrictEqual(t.announce(1).deaths, [], "首夜平安（警長選完先公佈）");
    assert.strictEqual(t.game().sheriffSeat, 9, "預言家當選警長");
    await t.turns(["speech"]); // sheriff speech direction
    assert.strictEqual(t.game().phase, "speech");
    // possessed knight duels ice 3 -> knight dies, speech continues
    const r = await t.sendAck(2, { type: "knight_duel", target: 3 }, "action_ok");
    assert.strictEqual(r.type, "action_ok");
    await sleep(30);
    assert.ok(!t.bySeat(2).alive, "附身騎士撞狼自己死");
    assert.ok(t.bySeat(3).alive, "冰狼王無事");
    assert.strictEqual(t.game().phase, "speech", "騎士死發言繼續");
    const log = t.client(4).lastState().log.join("\n");
    assert.ok(!log.includes("3號係好人"), "log 無假認證");
    await t.turns();
    await t.voteExile(3); // ice exiled -> seal
    assert.strictEqual(t.client(4).find((m) => m.type === "wolf_spirit_flip").effect, "ice_seal");
    await t.turns();
    // N2 sealed prompts
    await t.nightAction(8, { kind: "dream", target: 6 });
    for (const seat of [5, 10, 11])
      await t.nightAction(seat, { kind: "wolf_kill", target: 7 });
    const pp = t.client(1).filter((m) => m.type === "night_prompt" && m.step === "poisoner").pop();
    assert.strictEqual(pp.sealed, true, "警長局冰封照行");
    await t.nightAction(1, { kind: "poisoner_poison", target: null });
    await t.nightAction(9, { kind: "seer_check", target: null });
    await sleep(30);
    assert.deepStrictEqual(t.announce(2).deaths.map((d) => d.seat), [7]);
    t.assertNoPossessedLeak();
  } finally { await t.close(); }
});

test("E 附身白癡 + 火狼王警長：附身白癡放逐唔翻牌；火警長留場→退出→警徽轉移", async () => {
  // seed1: 1預言2民3狼4騎士5民6狼7火8民9白癡（附身）10毒師11冰12攝夢
  const t = await new Table(1, { sheriff: "on" }).open();
  try {
    assert.strictEqual(t.possessedSeat(), 9);
    await t.night(planOf(t, { dream: 2, poison: null, seer: 3 }));
    await t.sheriffElection(7); // fire wolf sheriff
    assert.strictEqual(t.game().sheriffSeat, 7);
    await t.turns();
    await t.voteExile(7); // fire sheriff exiled, stays, badge stays
    const flip = t.client(2).find((m) => m.type === "wolf_spirit_flip");
    assert.strictEqual(flip.effect, "fire_extra_knife");
    assert.ok(t.bySeat(7).alive, "火警長留場");
    assert.strictEqual(t.game().sheriffSeat, 7, "火留場警徽未轉");
    await t.turns();
    // N2 two knives: first seer 1, second villager 2; dream 8
    await t.night(planOf(t, { dream: 8, knife: 1, second: 2, poison: null, seer: 3 }));
    const ann2 = t.announce(2);
    assert.deepStrictEqual(ann2.deaths.map((d) => d.seat).sort((a, b) => a - b),
      [1, 2, 7], "兩刀+火警長退出");
    // badge transfer phase: fire client prompted, transfers to knight 4
    await until(() => t.game().phase === "badge_transfer", "badge transfer");
    assert.ok(t.client(7).find((m) => m.type === "badge_transfer_begin"),
      "火警長收到警徽轉移 prompt");
    const r = await t.sendAck(7, { type: "badge_transfer", target: 4 }, "action_ok");
    assert.strictEqual(r.type, "action_ok");
    await sleep(30);
    assert.strictEqual(t.game().sheriffSeat, 4, "警徽轉俾騎士");
    // boom banned today
    const rb = await t.sendAck(3, { type: "wolf_boom" }, "action_ok");
    assert.strictEqual(rb.code, "wolf_spirit_boom_banned");
    await t.turns();
    // exile possessed idiot 9 -> no flip, direct out with last words
    await t.voteExile(9);
    await sleep(30);
    const vr = t.client(2).filter((m) => m.type === "vote_result").pop();
    assert.strictEqual(vr.exiled, 9);
    assert.ok(!vr.idiotFlipped, "附身白癡唔翻牌");
    assert.ok(!t.bySeat(9).alive, "附身白癡直接出局");
    assert.strictEqual(t.game().phase, "last_words", "附身白癡有遺言");
    await t.turns();
    t.assertNoPossessedLeak();
  } finally { await t.close(); }
});

test("F 第二刀刀神靜默失效 + 同目標第二刀被拒唔留票", async () => {
  // seed3 rush to fire night; second knife at dreamer 3 (god)
  const t = await new Table(3).open();
  try {
    await t.night(planOf(t, { dream: 2, poison: null, seer: 6 }));
    await t.turns(); await t.voteExile(11); await t.turns();
    await t.night(planOf(t, { dream: 9, knife: 8, poison: null, seer: null }));
    await t.turns(); await t.voteExile(4); await t.turns();
    const g = t.game();
    await t.nightAction(3, { kind: "dream", target: 5 });
    // invalid: second == first
    let r = await t.nightAction(6, { kind: "wolf_kill", target: 10, secondTarget: 10 });
    assert.strictEqual(r.code, "bad_target", "第二刀同目標被拒");
    assert.ok(!(6 in g.night.wolfVotes),
      "被拒嘅第一刀唔應該已記錄 wolfVotes（重投前唔留票）");
    assert.ok(!(6 in g.night.wolfSecondVotes), "被拒第二刀唔留票");
    for (const seat of [4, 6, 7]) {
      r = await t.nightAction(seat, { kind: "wolf_kill", target: 10, secondTarget: 3 });
      assert.strictEqual(r.type, "action_ok");
    }
    await t.nightAction(1, { kind: "poisoner_poison", target: null });
    await t.nightAction(10, { kind: "seer_check", target: 6 });
    await sleep(30);
    const ann3 = t.announce(3);
    assert.deepStrictEqual(ann3.deaths.map((d) => d.seat).sort((a, b) => a - b),
      [4, 10], "第二刀刀神靜默失效，攝夢人無事");
    assert.ok(t.bySeat(3).alive);
  } finally { await t.close(); }
});

test("G 第二刀被攝夢守擋 + 第二刀 pass", async () => {
  const t = await new Table(3).open();
  try {
    await t.night(planOf(t, { dream: 2, poison: null, seer: 6 }));
    await t.turns(); await t.voteExile(11); await t.turns();
    await t.night(planOf(t, { dream: 2, knife: 8, poison: null, seer: null }));
    // N2 dream 2 連守 -> 2 夢死（唔影響第二刀守擋驗證）
    await t.turns(); await t.voteExile(4); await t.turns();
    // N3 dream guards second-knife target 9
    await t.night(planOf(t, { dream: 9, knife: 10, second: 9, poison: null, seer: 6 }));
    const ann3 = t.announce(3);
    assert.ok(t.bySeat(9).alive, "第二刀被攝夢守擋（假設6）");
    assert.ok(ann3.deaths.some((d) => d.seat === 10), "第一刀照死");
    assert.ok(ann3.deaths.some((d) => d.seat === 4), "火退出");
  } finally { await t.close(); }
});

test("H 毒目標刀死唔消耗唔暗示 + 毒師毒自己", async () => {
  // seed9 possessed seer; exile wolf 1 day1 (no ice seal interference)
  const t = await new Table(9).open();
  try {
    await t.night(planOf(t, { dream: 2, poison: null, seer: 1 }));
    await t.turns(); await t.voteExile(1); await t.turns();
    // N2: dream 6, wolves knife 6, poisoner poisons 6 (knife-dead)
    await t.night(planOf(t, { dream: 11, knife: 6, poison: 6, seer: 12 }));
    const ann2 = t.announce(2);
    assert.deepStrictEqual(ann2.deaths.map((d) => d.seat), [6]);
    assert.ok(!ann2.poisonHint, "刀死目標毒唔消耗、無暗示（假設7）");
    assert.strictEqual(t.game().poisonerPoisonLeft, 1, "毒藥保留");
    assert.strictEqual(t.client(8).lastState().you.wolfSpirit.poisonLeft, 1,
      "毒師 state poisonLeft=1");
    await t.turns(); await t.voteExile(12); await t.turns();
    // N3: dream 11, knife 11? dream guards; knife 3 idiot, poison self 8
    await t.night(planOf(t, { dream: 2, knife: 3, poison: 8, seer: 4 }));
    const ann3 = t.announce(3);
    assert.ok(ann3.deaths.some((d) => d.seat === 8 && d.cause === "poison"),
      "毒師可毒自己（假設7）");
    assert.strictEqual(t.game().poisonerPoisonLeft, 0);
  } finally { await t.close(); }
});

test("I 正常白癡翻牌（對照）+ 攝夢守自己連守夢死", async () => {
  // seed3 possessed poisoner; idiot 12 normal
  const t = await new Table(3).open();
  try {
    await t.night(planOf(t, { dream: 3, poison: null, seer: 6 })); // dream self
    await t.turns(); await t.voteExile(12); // normal idiot flips
    await sleep(30);
    const vr = t.client(2).filter((m) => m.type === "vote_result").pop();
    assert.strictEqual(vr.idiotFlipped, 12, "正常白癡翻牌");
    assert.ok(!t.bySeat(12).alive && t.bySeat(12).idiotFlipped);
    // N2 dream self again -> dream death; knife 2
    await t.night(planOf(t, { dream: 3, knife: 2, poison: null, seer: 7 }));
    const ann2 = t.announce(2);
    const d3 = ann2.deaths.find((d) => d.seat === 3);
    assert.ok(d3 && d3.cause === "dream_death", "守自己連守夢死（假設8）");
    assert.ok(ann2.deaths.some((d) => d.seat === 2));
    // D2 speech includes flipped idiot, vote excludes him
    assert.ok(t.game().speechSeats().includes(12), "翻牌白癡可發言");
    await t.turns();
    assert.strictEqual(t.game().phase, "vote");
    assert.ok(!t.game().eligibleVoters().some((p) => p.seat === 12),
      "翻牌白癡無票");
    const r = await t.sendAck(12, { type: "vote", target: 6 }, "vote_ok");
    assert.strictEqual(r.type, "error", "翻牌白癡投票被拒");
  } finally { await t.close(); }
});

test("J 斷線重連 prompt 重送 + 狼斷線 Bot 接管首夜 pass", async () => {
  const t = await new Table(3, { takeoverGraceMs: 400 }).open();
  try {
    const g = t.game();
    await t.nightAction(3, { kind: "dream", target: 2 });
    // wolf 6 disconnects during wolves step; takeover bot passes
    t.client(6).close();
    await until(() => g.pending[6] && t.bySeat(6).botTakeover,
      "斷線狼 Bot 接管已行動", 3000);
    for (const seat of [4, 7, 11])
      await t.nightAction(seat, { kind: "wolf_kill", target: null });
    assert.strictEqual(g.nightStep, "poisoner");
    // poisoner disconnects, reconnects: prompt resent
    t.client(1).close();
    await sleep(50);
    const re1 = new RawWs(t.port); await re1.connect();
    re1.send({ type: "reconnect", code: t.code, token: t.tokens[1] });
    const prompt = await re1.waitMsg(
      (m) => m.type === "night_prompt" && m.step === "poisoner",
      "poisoner prompt resent");
    assert.strictEqual(prompt.poisonLeft, 1);
    t.clients[1] = re1;
    let r = await t.nightAction(1, { kind: "poisoner_poison", target: null });
    assert.strictEqual(r.type, "action_ok");
    // seer acts, disconnects, reconnects same night after step done:
    // result must be recoverable from state (you.seerResult)
    r = await t.nightAction(10, { kind: "seer_check", target: 6 });
    assert.strictEqual(r.type, "action_ok");
    await sleep(30);
    t.client(10).close();
    await sleep(50);
    const re10 = new RawWs(t.port); await re10.connect();
    re10.send({ type: "reconnect", code: t.code, token: t.tokens[10] });
    await re10.waitMsg((m) => m.type === "room_joined", "seer reconnect");
    await sleep(30);
    const st = re10.lastState();
    assert.ok(st.you.seerResult && st.you.seerResult.target === 6 &&
      st.you.seerResult.isWolf === true,
      "預言家重連 state 有查驗結果, got " + JSON.stringify(st.you.seerResult));
    t.clients[10] = re10;
    // wolf 6 reconnects, role restored
    const re6 = new RawWs(t.port); await re6.connect();
    re6.send({ type: "reconnect", code: t.code, token: t.tokens[6] });
    await re6.waitMsg((m) => m.type === "room_joined", "wolf reconnect");
    await sleep(30);
    assert.strictEqual(re6.lastState().you.role, "狼人");
    assert.strictEqual(re6.lastState().you.wolfTeammates.length, 4);
    t.clients[6] = re6;
    t.assertNoPossessedLeak();
  } finally { await t.close(); }
});

test("K 最後一狼火狼王被投：翻牌 effect null、即完局揭曉", async () => {
  const t = await new Table(3).open();
  try {
    // D1 exile wolf 6; N2 knife 2; D2 exile wolf 7; N3 knife 5;
    // D3 exile ice 11 (fire remains -> seal); N4 seal knife 9;
    // D4 exile fire 4 = last wolf -> flip null + good win
    await t.night(planOf(t, { dream: 2, poison: null, seer: 6 }));
    await t.turns(); await t.voteExile(6); await t.turns();
    await t.night(planOf(t, { dream: 8, knife: 2, poison: null, seer: 7 }));
    await t.turns(); await t.voteExile(7); await t.turns();
    await t.night(planOf(t, { dream: 3, knife: 5, poison: null, seer: 11 }));
    await t.turns(); await t.voteExile(11); await t.turns();
    const flipIce = t.client(8).filter((m) => m.type === "wolf_spirit_flip").pop();
    assert.strictEqual(flipIce.effect, "ice_seal", "仲有火狼王，冰封觸發");
    await t.night(planOf(t, { dream: 8, knife: 12, poison: null, seer: null }));
    await t.turns(); await t.voteExile(4);
    await sleep(50);
    const flipFire = t.client(8).filter((m) => m.type === "wolf_spirit_flip").pop();
    assert.strictEqual(flipFire.seat, 4);
    assert.strictEqual(flipFire.effect, null, "最後一狼無效果");
    assert.strictEqual(t.game().phase, "ended");
    assert.strictEqual(t.game().winner, "good");
    const over = t.client(8).find((m) => m.type === "game_over");
    assert.strictEqual(over.wolfSpiritPossessedSeat, 1);
  } finally { await t.close(); }
});

test("L 冰狼王日間自爆：無翻牌無冰封，入夜正常刀", async () => {
  const t = await new Table(3).open();
  try {
    await t.night(planOf(t, { dream: 2, poison: null, seer: 6 }));
    assert.strictEqual(t.game().phase, "speech");
    const r = await t.sendAck(11, { type: "wolf_boom" }, "action_ok");
    assert.strictEqual(r.type, "action_ok", "非禁爆日可自爆");
    await sleep(30);
    assert.ok(!t.bySeat(11).alive);
    assert.ok(!t.client(2).find((m) => m.type === "wolf_spirit_flip"),
      "自爆冰狼王無翻牌（假設4）");
    await t.turns(); // boom last words -> night
    assert.strictEqual(t.game().phase, "night");
    assert.strictEqual(t.game().day, 2);
    await t.night(planOf(t, { dream: 9, knife: 8, poison: null, seer: 7 }));
    const sp = t.client(10).filter((m) => m.type === "night_prompt" && m.step === "seer").pop();
    assert.ok(!sp.sealed, "自爆無冰封夜");
    assert.strictEqual(t.client(10).filter((m) => m.type === "seer_result").pop().isWolf, true);
    assert.deepStrictEqual(t.announce(2).deaths.map((d) => d.seat), [8]);
  } finally { await t.close(); }
});

test("M 火狼王效果夜被毒死：死因 poison、pending 清除、兩刀照行", async () => {
  // seed9 possessed seer, poisoner 8 normal with bottle
  const t = await new Table(9).open();
  try {
    await t.night(planOf(t, { dream: 2, poison: null, seer: 1 }));
    await t.turns(); await t.voteExile(10); await t.turns(); // fire exiled D1
    const flip = t.client(2).find((m) => m.type === "wolf_spirit_flip");
    assert.strictEqual(flip.effect, "fire_extra_knife");
    // N2: dream 6, first knife 11, second knife 2, poison fire 10
    await t.night(planOf(t, { dream: 6, knife: 11, second: 2, poison: 10, seer: 4 }));
    const ann2 = t.announce(2);
    const fireDeath = ann2.deaths.find((d) => d.seat === 10);
    assert.ok(fireDeath, "火狼王退出死訊");
    assert.strictEqual(fireDeath.cause, "poison",
      "效果夜被毒死因 poison（假設5），唔重複退出");
    assert.strictEqual(ann2.deaths.filter((d) => d.seat === 10).length, 1);
    assert.ok(ann2.deaths.some((d) => d.seat === 11), "第一刀照死");
    assert.ok(ann2.deaths.some((d) => d.seat === 2), "第二刀照死");
    assert.strictEqual(t.game().wolfSpirit.firePendingSeat, 0);
    assert.ok(!t.client(3).lastState().you.wolfSpirit.firePendingSeat,
      "state firePendingSeat 已清");
  } finally { await t.close(); }
});

test("N 第二刀可 pass + 第二刀平票取最低座位", async () => {
  const t = await new Table(3).open();
  try {
    await t.night(planOf(t, { dream: 2, poison: null, seer: 6 }));
    await t.turns(); await t.voteExile(11); await t.turns();
    await t.night(planOf(t, { dream: 9, knife: 8, poison: null, seer: null }));
    await t.turns(); await t.voteExile(4); await t.turns();
    // N3: dream 2, first knife 10; second votes 9 / pass / 5 -> tie -> 5
    await t.nightAction(3, { kind: "dream", target: 2 });
    let r = await t.nightAction(4, { kind: "wolf_kill", target: 10, secondTarget: 9 });
    assert.strictEqual(r.type, "action_ok");
    r = await t.nightAction(6, { kind: "wolf_kill", target: 10, secondTarget: null });
    assert.strictEqual(r.type, "action_ok", "第二刀可 pass（假設6）");
    r = await t.nightAction(7, { kind: "wolf_kill", target: 10, secondTarget: 5 });
    assert.strictEqual(r.type, "action_ok");
    await t.nightAction(1, { kind: "poisoner_poison", target: null });
    await t.nightAction(10, { kind: "seer_check", target: 6 });
    await sleep(30);
    const ann3 = t.announce(3);
    assert.ok(ann3.deaths.some((d) => d.seat === 5), "第二刀平票最低座位 5 死");
    assert.ok(t.bySeat(9).alive, "平票另一目標 9 無事");
    assert.ok(ann3.deaths.some((d) => d.seat === 10), "第一刀照死");
    assert.ok(ann3.deaths.some((d) => d.seat === 4), "火退出");
  } finally { await t.close(); }
});

test("O 正常攝夢擋毒出暗示+照消耗；攝夢被放逐拖夢遊者", async () => {
  // seed9: 9攝夢正常（附身預言家）, 8毒師, 6民
  const t = await new Table(9).open();
  try {
    await t.night(planOf(t, { dream: 6, poison: 6, seer: 1 }));
    const ann1 = t.announce(1);
    assert.deepStrictEqual(ann1.deaths, [], "夢遊者毒唔死");
    assert.strictEqual(ann1.poisonHint, true, "攝夢擋毒同樣出毒失效暗示");
    assert.strictEqual(t.game().poisonerPoisonLeft, 0, "擋毒照消耗");
    await t.turns(); await t.voteExile(9); // exile dreamer -> drag 6
    await sleep(30);
    assert.ok(!t.bySeat(9).alive);
    assert.ok(!t.bySeat(6).alive, "正常攝夢死拖夢遊者");
    await t.turns();
  } finally { await t.close(); }
});
