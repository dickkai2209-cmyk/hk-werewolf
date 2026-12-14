"use strict";
/* HK狼人殺 — server-authoritative game engine (Group A, multiplayer v1).
   Deck definitions copied/adapted from homepage-hotspots/assets/game.js DECKS
   (standard boards 6/8/10/12 + wolfking-guard variants). Other boards in
   game.js rely on role skills this v1 engine does not resolve yet, so they
   are rejected honestly instead of being dealt as broken games.
   Night order (v1): guard -> wolves (kill vote) -> witch (save/poison)
   -> seer (check) -> resolve -> day announce -> speech turns -> exile vote.
   Win check: 屠邊 (wolves win when all gods OR all villagers are dead;
   good wins when all wolves are dead). Sheriff election: skipped in v1.
   Hunter/狼王 death shots, knight duel, idiot flip: not in v1 (documented). */

const DECKS = {
  "6-rookie": ["狼人", "狼人", "預言家", "獵人", "平民", "平民"],
  "8-standard": ["狼人", "狼人", "預言家", "女巫", "獵人", "平民", "平民", "平民"],
  "8-wolfking-guard": ["狼人", "狼王", "預言家", "獵人", "守衛", "平民", "平民", "平民"],
  "8-idiot-fun": ["狼人", "狼人", "預言家", "女巫", "白癡", "平民", "平民", "平民"],
  "10-standard": ["狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "白癡", "平民", "平民", "平民"],
  "10-wolfking-guard": ["狼人", "狼人", "狼王", "預言家", "女巫", "獵人", "守衛", "平民", "平民", "平民"],
  "12-standard": ["狼人", "狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "白癡", "平民", "平民", "平民", "平民"],
  "12-wolfking-guard": ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫", "獵人", "守衛", "平民", "平民", "平民", "平民"],
};
const WOLF_ROLES = ["狼人", "狼王"];
const GOD_ROLES = ["預言家", "女巫", "獵人", "守衛", "白癡"];
const BOT_NAMES = ["小琳", "阿軒", "Kiki", "大雄", "Shadow", "小夜", "夜神K", "小希", "阿明", "悠悠", "阿誠", "阿海", "小風", "菜菜", "月影", "阿飛"];

const isWolf = (r) => WOLF_ROLES.includes(r);
const isGod = (r) => GOD_ROLES.includes(r);
const isVillager = (r) => r === "平民";

function shuffle(arr, rnd) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class Game {
  /* players: [{seat,name,isBot,connected,ready,botTakeover}] (mutated in place,
     role/alive added here). emit(event, onlySeat|null) supplied by rooms.js;
     event objects are plain JSON. Personalized state is built by rooms. */
  constructor(boardId, players, emit, opts) {
    opts = opts || {};
    if (!DECKS[boardId]) throw new Error("unsupported_board");
    this.boardId = boardId;
    this.size = DECKS[boardId].length;
    this.players = players;
    this.emit = emit;
    this.rnd = opts.rnd || Math.random;
    /* 網殺標準時間：undefined=逐階段標準秒數；0=停用（測試）；>0=統一覆寫 */
    this.phaseTimeoutMs = opts.phaseTimeoutMs;
    this.phase = "lobby"; // lobby|night|day|speech|vote|ended
    this.day = 0;
    this.nightStep = null; // guard|wolves|witch|seer
    this.pending = {}; // seat -> action for current step
    this.night = null; // {guardTarget, wolfVotes, wolfTarget, witchSave, witchPoison, seerTarget}
    this.witchSaveLeft = 1;
    this.witchPoisonLeft = 1;
    this.lastGuardTarget = null;
    this.speechOrder = [];
    this.speechIdx = 0;
    this.votes = {}; // seat -> targetSeat (0 = abstain)
    this.winner = null; // wolf|good
    this.lastDeaths = [];
    this.timer = null;
    this.sheriffEnabled = false; // v1: sheriff election skipped
    this.stats = {}; // seat -> score (MVP)
    this.log = [];   // public replay timeline （覆盤）
    this.mvp = null;
  }

  bySeat(seat) { return this.players.find((p) => p.seat === seat) || null; }
  addScore(seat, n) { this.stats[seat] = (this.stats[seat] || 0) + n; }
  logEv(text) { this.log.push({ day: this.day, phase: this.phase, text }); }
  alive() { return this.players.filter((p) => p.alive); }
  aliveWolves() { return this.alive().filter((p) => isWolf(p.role)); }

  start() {
    const roles = shuffle(DECKS[this.boardId], this.rnd);
    this.players.slice().sort((a, b) => a.seat - b.seat)
      .forEach((p, i) => { p.role = roles[i]; p.alive = true; });
    this.logEv("遊戲開始 · " + this.size + "人局");
    this.emit({ type: "game_started", board: this.boardId, size: this.size });
    // Secrets: each player learns only their own role; wolves also teammates.
    for (const p of this.players) {
      if (p.isBot) continue;
      const ev = { type: "your_role", seat: p.seat, role: p.role };
      if (isWolf(p.role)) ev.wolfTeammates = this.players.filter((q) => isWolf(q.role)).map((q) => q.seat);
      this.emit(ev, p.seat);
    }
    this.beginNight();
  }

  /* ---- night ---- */
  beginNight() {
    this.day += 1;
    this.phase = "night";
    this.night = { guardTarget: null, wolfVotes: {}, wolfTarget: null, witchSave: false, witchPoison: null, seerTarget: null };
    this.emit({ type: "night_begin", day: this.day });
    this.nextNightStep();
  }
  nightSteps() {
    const steps = [];
    if (this.alive().some((p) => p.role === "守衛")) steps.push("guard");
    steps.push("wolves");
    if (this.alive().some((p) => p.role === "女巫")) steps.push("witch");
    if (this.alive().some((p) => p.role === "預言家")) steps.push("seer");
    return steps;
  }
  actorsFor(step) {
    if (step === "guard") return this.alive().filter((p) => p.role === "守衛");
    if (step === "wolves") return this.aliveWolves();
    if (step === "witch") return this.alive().filter((p) => p.role === "女巫");
    if (step === "seer") return this.alive().filter((p) => p.role === "預言家");
    return [];
  }
  nextNightStep() {
    const steps = this.nightSteps();
    const idx = this.nightStep === null ? 0 : steps.indexOf(this.nightStep) + 1;
    if (idx >= steps.length) { this.nightStep = null; this.resolveNight(); return; }
    this.nightStep = steps[idx];
    this.pending = {};
    const actors = this.actorsFor(this.nightStep);
    // Prompt entitled humans only; prompt content is secret per step.
    for (const p of actors) {
      if (p.isBot || p.botTakeover) continue;
      const ev = { type: "night_prompt", day: this.day, step: this.nightStep, role: p.role };
      if (this.nightStep === "witch") {
        ev.wolfTarget = this.night.wolfTarget;
        ev.saveLeft = this.witchSaveLeft;
        ev.poisonLeft = this.witchPoisonLeft;
      }
      if (this.nightStep === "guard") ev.lastGuardTarget = this.lastGuardTarget;
      this.emit(ev, p.seat);
    }
    this.emit({ type: "night_step", day: this.day, step: this.nightStep });
    this.armTimer(() => this.forceStep(), this.nightStep === "wolves" ? 30 : 25); /* 狼30秒／守女預25秒 */
    // Bots (and disconnected humans under bot takeover) act immediately.
    for (const p of actors) {
      if (p.isBot || p.botTakeover) this.submitNightAction(p.seat, this.botNightAction(p), true);
    }
    this.maybeAdvanceStep();
  }
  botNightAction(p) {
    const others = this.alive().filter((q) => q.seat !== p.seat);
    const nonWolf = others.filter((q) => !isWolf(q.role));
    const pickFrom = (list) => list.length ? list[Math.floor(this.rnd() * list.length)].seat : null;
    if (this.nightStep === "guard") {
      const c = this.alive().filter((q) => q.seat !== this.lastGuardTarget);
      return { kind: "guard", target: pickFrom(c) };
    }
    if (this.nightStep === "wolves") return { kind: "wolf_kill", target: pickFrom(nonWolf) };
    if (this.nightStep === "witch") {
      const save = this.night.wolfTarget && this.witchSaveLeft > 0 &&
        (this.day === 1 ? this.rnd() < 0.9 : this.rnd() < 0.5);
      return { kind: "witch", save: !!save, poison: null };
    }
    if (this.nightStep === "seer") return { kind: "seer_check", target: pickFrom(others) };
    return { kind: "pass" };
  }
  /* Returns {ok} or {error}. action: {kind, target?, save?, poison?} */
  submitNightAction(seat, action, isBot) {
    if (this.phase !== "night" || !this.nightStep) return { error: "not_night" };
    const p = this.bySeat(seat);
    if (!p || !p.alive) return { error: "not_alive" };
    if (!this.actorsFor(this.nightStep).some((q) => q.seat === seat)) return { error: "not_your_step" };
    if (this.pending[seat]) return { error: "already_acted" };
    action = action || {};
    const targetOk = (t) => t === null || t === undefined ||
      (Number.isInteger(t) && this.bySeat(t) && this.bySeat(t).alive);
    if (this.nightStep === "guard") {
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && action.target === this.lastGuardTarget) return { error: "guard_repeat" };
      this.night.guardTarget = action.target || null;
    } else if (this.nightStep === "wolves") {
      if (!targetOk(action.target) || !action.target) return { error: "bad_target" };
      this.night.wolfVotes[seat] = action.target;
      // Wolves see each other's kill votes (secret channel).
      for (const w of this.aliveWolves()) {
        if (!w.isBot) this.emit({ type: "wolf_vote", fromSeat: seat, target: action.target }, w.seat);
      }
    } else if (this.nightStep === "witch") {
      if (action.save && this.witchSaveLeft <= 0) return { error: "no_save_left" };
      if (action.poison && this.witchPoisonLeft <= 0) return { error: "no_poison_left" };
      if (action.save && action.poison) return { error: "save_and_poison" };
      if (!targetOk(action.poison)) return { error: "bad_target" };
      this.night.witchSave = !!action.save;
      this.night.witchPoison = action.poison || null;
    } else if (this.nightStep === "seer") {
      if (!targetOk(action.target) || !action.target || action.target === seat) return { error: "bad_target" };
      this.night.seerTarget = action.target;
      const t = this.bySeat(action.target);
      if (isWolf(t.role)) this.addScore(seat, 2);
      if (!p.isBot) {
        this.emit({ type: "seer_result", day: this.day, target: action.target,
          isWolf: isWolf(t.role) }, seat);
      }
    }
    this.pending[seat] = true;
    if (!isBot) this.maybeAdvanceStep();
    return { ok: true };
  }
  maybeAdvanceStep() {
    if (this.phase !== "night" || !this.nightStep) return;
    const actors = this.actorsFor(this.nightStep);
    if (!actors.every((p) => this.pending[p.seat])) return;
    if (this.nightStep === "wolves") {
      // Majority of wolf kill votes; tie -> lowest seat target (deterministic).
      const tally = {};
      Object.values(this.night.wolfVotes).forEach((t) => { tally[t] = (tally[t] || 0) + 1; });
      let best = null, bestN = -1;
      Object.keys(tally).map(Number).sort((a, b) => a - b).forEach((t) => {
        if (tally[t] > bestN) { bestN = tally[t]; best = t; }
      });
      this.night.wolfTarget = best;
    }
    this.clearTimer();
    this.nextNightStep();
  }
  forceStep() { // phase timeout: missing actors pass / bot-fill
    if (this.phase !== "night" || !this.nightStep) return;
    for (const p of this.actorsFor(this.nightStep)) {
      if (!this.pending[p.seat]) this.submitNightAction(p.seat, this.botNightAction(p), true);
    }
    this.maybeAdvanceStep();
  }
  resolveNight() {
    const deaths = [];
    const wt = this.night.wolfTarget;
    if (wt) {
      const guarded = this.night.guardTarget === wt;
      const saved = this.night.witchSave;
      if (saved) this.witchSaveLeft -= 1;
      // 同守同救奶穿: guard+save together still dies (matches local engine).
      if (!(guarded || saved) || (guarded && saved)) deaths.push({ seat: wt, cause: "wolf_kill" });
    } else if (this.night.witchSave) {
      this.witchSaveLeft -= 1;
    }
    if (this.night.witchPoison) {
      this.witchPoisonLeft -= 1;
      if (!deaths.some((d) => d.seat === this.night.witchPoison)) {
        deaths.push({ seat: this.night.witchPoison, cause: "poison" }); // poison ignores guard
      }
    }
    this.lastGuardTarget = this.night.guardTarget;
    // MVP scoring: witch/guard/wolves
    if (this.night.witchSave && wt) {
      const w = this.players.find((q) => q.role === "女巫");
      if (w) this.addScore(w.seat, 2);
    }
    if (this.night.witchPoison) {
      const w = this.players.find((q) => q.role === "女巫");
      const t = this.bySeat(this.night.witchPoison);
      if (w && t) this.addScore(w.seat, isWolf(t.role) ? 3 : -2);
    }
    if (wt && this.night.guardTarget === wt && !this.night.witchSave) {
      const gd = this.players.find((q) => q.role === "守衛");
      if (gd) this.addScore(gd.seat, 2);
    }
    if (deaths.some((d) => d.cause === "wolf_kill")) {
      this.aliveWolves().forEach((w) => this.addScore(w.seat, 1));
    }
    deaths.forEach((d) => { const p = this.bySeat(d.seat); if (p) p.alive = false; });
    this.logEv("第" + this.day + "夜：" + (deaths.length
      ? deaths.map((d) => d.seat + "號出局").join("、") : "平安夜"));
    this.lastDeaths = deaths;
    this.phase = "day";
    this.emit({ type: "day_announce", day: this.day, deaths,
      peaceful: deaths.length === 0 });
    if (this.checkWin()) return;
    this.beginSpeech();
  }

  /* ---- day: speech then vote ---- */
  beginSpeech() {
    this.phase = "speech";
    this.speechOrder = this.alive().map((p) => p.seat).sort((a, b) => a - b);
    this.speechIdx = 0;
    this.announceSpeaker();
  }
  currentSpeaker() {
    return this.phase === "speech" ? (this.speechOrder[this.speechIdx] ?? null) : null;
  }
  announceSpeaker() {
    const seat = this.currentSpeaker();
    if (seat === null) { this.beginVote(); return; }
    const p = this.bySeat(seat);
    this.emit({ type: "speech_turn", day: this.day, seat });
    this.armTimer(() => this.speechDone(seat, true), this.size >= 12 ? 120 : 60); /* 發言12人120秒／6,8,10人60秒（v1無警長） */
    if (p.isBot || p.botTakeover || !p.alive) this.speechDone(seat, true);
  }
  speechDone(seat, forced) {
    if (this.phase !== "speech") return { error: "not_speech" };
    if (this.currentSpeaker() !== seat && !forced) return { error: "not_your_turn" };
    this.clearTimer();
    this.speechIdx += 1;
    // Skip seats that died mid-speech (none in v1, but stay safe).
    while (this.speechIdx < this.speechOrder.length &&
           !this.bySeat(this.speechOrder[this.speechIdx]).alive) this.speechIdx += 1;
    this.announceSpeaker();
    return { ok: true };
  }
  beginVote() {
    this.phase = "vote";
    this.votes = {};
    this.emit({ type: "vote_begin", day: this.day,
      candidates: this.alive().map((p) => p.seat) });
    this.armTimer(() => this.forceVote(), 15); /* 投票15秒，全員投晒即結算 */
    for (const p of this.alive()) {
      if (p.isBot || p.botTakeover) this.submitVote(p.seat, this.botVote(p), true);
    }
    this.maybeResolveVote();
  }
  botVote(p) {
    const others = this.alive().filter((q) => q.seat !== p.seat);
    const pool = isWolf(p.role) ? others.filter((q) => !isWolf(q.role)) : others;
    const list = pool.length ? pool : others;
    return list.length ? list[Math.floor(this.rnd() * list.length)].seat : 0;
  }
  submitVote(seat, target, isBot) {
    if (this.phase !== "vote") return { error: "not_vote" };
    const p = this.bySeat(seat);
    if (!p || !p.alive) return { error: "not_alive" };
    if (this.votes[seat] !== undefined) return { error: "already_voted" };
    if (target !== 0 && (!Number.isInteger(target) || !this.bySeat(target) || !this.bySeat(target).alive)) {
      return { error: "bad_target" };
    }
    this.votes[seat] = target;
    this.emit({ type: "vote_cast", day: this.day, seat, votedCount: Object.keys(this.votes).length });
    if (!isBot) this.maybeResolveVote();
    return { ok: true };
  }
  maybeResolveVote() {
    if (this.phase !== "vote") return;
    if (!this.alive().every((p) => this.votes[p.seat] !== undefined)) return;
    this.clearTimer();
    const tally = {};
    Object.values(this.votes).forEach((t) => { if (t) tally[t] = (tally[t] || 0) + 1; });
    let best = null, bestN = 0, tie = false;
    Object.keys(tally).map(Number).forEach((t) => {
      if (tally[t] > bestN) { bestN = tally[t]; best = t; tie = false; }
      else if (tally[t] === bestN) tie = true;
    });
    const exiled = tie ? null : best;
    if (exiled) {
      const ex = this.bySeat(exiled);
      Object.entries(this.votes).forEach(([seat, t]) => {
        if (t === exiled) this.addScore(Number(seat), isWolf(ex.role) ? 2 : -1);
      });
      ex.alive = false;
      this.logEv("第" + this.day + "日投票：" + exiled + "號被放逐");
    } else this.logEv("第" + this.day + "日投票：無人被放逐");
    this.emit({ type: "vote_result", day: this.day, votes: this.votes,
      tally, exiled, tie });
    if (this.checkWin()) return;
    this.beginNight();
  }
  forceVote() {
    if (this.phase !== "vote") return;
    for (const p of this.alive()) {
      if (this.votes[p.seat] === undefined) this.submitVote(p.seat, this.botVote(p), true);
    }
    this.maybeResolveVote();
  }

  /* Disconnect mid-game: bot takes over pending obligations immediately. */
  onDisconnect(seat) {
    const p = this.bySeat(seat);
    if (!p) return;
    p.botTakeover = true;
    if (this.phase === "night" && this.nightStep &&
        this.actorsFor(this.nightStep).some((q) => q.seat === seat) && !this.pending[seat]) {
      this.submitNightAction(seat, this.botNightAction(p), true);
      this.maybeAdvanceStep();
    } else if (this.phase === "speech" && this.currentSpeaker() === seat) {
      this.speechDone(seat, true);
    } else if (this.phase === "vote" && p.alive && this.votes[seat] === undefined) {
      this.submitVote(seat, this.botVote(p), true);
      this.maybeResolveVote();
    }
  }
  /* Reconnect resync: current private prompt / public turn for one seat. */
  promptFor(seat) {
    const p = this.bySeat(seat);
    if (!p || !p.alive) return null;
    if (this.phase === "night" && this.nightStep && !this.pending[seat] &&
        this.actorsFor(this.nightStep).some((q) => q.seat === seat)) {
      const ev = { type: "night_prompt", day: this.day, step: this.nightStep, role: p.role };
      if (this.nightStep === "witch") {
        ev.wolfTarget = this.night.wolfTarget;
        ev.saveLeft = this.witchSaveLeft;
        ev.poisonLeft = this.witchPoisonLeft;
      }
      if (this.nightStep === "guard") ev.lastGuardTarget = this.lastGuardTarget;
      return ev;
    }
    if (this.phase === "speech")
      return { type: "speech_turn", day: this.day, seat: this.currentSpeaker() };
    if (this.phase === "vote" && this.votes[seat] === undefined)
      return { type: "vote_begin", day: this.day,
        candidates: this.alive().map((q) => q.seat) };
    return null;
  }
  onReconnect(seat) {
    const p = this.bySeat(seat);
    if (p) p.botTakeover = false;
  }

  checkWin() {
    const wolves = this.aliveWolves().length;
    const gods = this.alive().filter((p) => isGod(p.role)).length;
    const villagers = this.alive().filter((p) => isVillager(p.role)).length;
    let winner = null;
    if (wolves === 0) winner = "good";
    else if (gods === 0 || villagers === 0) winner = "wolf"; // 屠邊
    if (!winner) return false;
    this.phase = "ended";
    this.winner = winner;
    this.clearTimer();
    this.players.forEach((p) => {
      if (p.alive) this.addScore(p.seat, 1);
      if ((winner === "wolf") === isWolf(p.role)) this.addScore(p.seat, 2);
    });
    const ranked = this.players.map((p) => ({ seat: p.seat, name: p.name,
      role: p.role, score: this.stats[p.seat] || 0 }))
      .sort((a, b) => b.score - a.score || a.seat - b.seat);
    this.mvp = ranked[0] || null;
    this.logEv("遊戲結束：" + (winner === "wolf" ? "狼人勝" : "好人勝") +
      (this.mvp ? " · MVP " + this.mvp.seat + "號 " + this.mvp.name : ""));
    this.emit({ type: "game_over", winner, day: this.day, mvp: this.mvp,
      scores: ranked, log: this.log,
      roles: this.players.map((p) => ({ seat: p.seat, name: p.name, role: p.role, alive: p.alive })) });
    return true;
  }

  armTimer(fn, standardSecs) {
    this.clearTimer();
    /* phaseTimeoutMs: undefined=網殺標準秒數；0=停用；>0=統一覆寫（ms） */
    const ms = this.phaseTimeoutMs === undefined ? standardSecs * 1000 : this.phaseTimeoutMs;
    if (ms > 0) {
      this.timer = setTimeout(fn, ms);
      if (this.timer.unref) this.timer.unref();
    }
  }
  clearTimer() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } }
  dispose() { this.clearTimer(); }
}

module.exports = { DECKS, WOLF_ROLES, GOD_ROLES, BOT_NAMES, isWolf, isGod, isVillager, Game };
