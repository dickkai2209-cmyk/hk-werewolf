"use strict";
/* HK狼人殺 — server-authoritative game engine (Group A, multiplayer).
   Deck definitions copied verbatim from homepage-hotspots/assets/game.js
   DECKS (39 boards there; 12 supported here). Unsupported boards are
   rejected honestly instead of being dealt as broken games.
   Supported: original 8 + 12-gargoyle （石像鬼守墓人）,
   12-nightmare-knight （惡靈騎士）, 12-crow （烏鴉）,
   12-wolfking-dreamer （狼王攝夢人）. Role rules follow the Bot engine
   (assets/game.js nightResolve/resolveDeath/exileTally) + role-card text.
   Night order: guard -> gargoyle check -> wolves (kill vote) -> witch
   (save/poison) -> seer (check) -> dreamer -> crow -> resolve ->
   day announce -> speech turns -> exile vote.
   (Bot NIGHT_ORDER lists gargoyle after wolves; here check runs first so
   a knife-unlocked sole gargoyle can check then knife, per role card.
   The check result is private to the gargoyle either way.)
   Death chain: hunter/狼王 shot on wolf-kill/exile only (poison, dream
   death, dream-link, shot, reflect: no shot); 攝夢人 death drags that
   night's dream target; 白癡 flips once on exile (alive, speaks, no vote).
   Win check: 屠邊 (wolves win when all gods OR all villagers are dead;
   good wins when all wolves are dead).
   Sheriff election / wolf boom / knight duel: NOT in this engine for any
   board (sheriffEnabled=false). Knight boards （狼美人騎士/白狼王騎士）
   are therefore skipped: knight timing is defined relative to the
   sheriff election (rules.html), which does not exist here yet. */

const DECKS = {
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
};
const WOLF_ROLES = ["狼人", "狼王", "石像鬼", "惡靈騎士"];
const GOD_ROLES = ["預言家", "女巫", "獵人", "守衛", "白癡", "守墓人", "烏鴉", "攝夢人"];
const BOT_NAMES = ["小琳", "阿軒", "Kiki", "大雄", "Shadow", "小夜", "夜神K", "小希", "阿明", "悠悠", "阿誠", "阿海", "小風", "菜菜", "月影", "阿飛"];

const isWolf = (r) => WOLF_ROLES.includes(r);
/* 石像鬼不與狼隊相認 (role card): it neither learns the wolf seats nor
   is revealed to them, and it holds no knife until it is the sole wolf. */
const isKnifeWolfRole = (r) => isWolf(r) && r !== "石像鬼";
function wolfTeammatesFor(player, players) {
  if (!player || !isKnifeWolfRole(player.role)) return null;
  return players.filter((q) => isKnifeWolfRole(q.role)).map((q) => q.seat);
}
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
    this.sheriffEnabled = false; // no sheriff election in this engine (any board)
    this.pendingShot = null; // {seat, role, cause} hunter/狼王 awaiting target
    this._deathCtx = null;   // {queue, deaths, onDone, beforePause}
    this.reflectUsed = false; // 惡靈騎士 one-time reflect
    this.dreamTarget = null;  // 攝夢人 latest dream target (persists into day)
    this.lastDreamTarget = null;
    this.crowTarget = null;   // 烏鴉 slander target for today's vote
    this.lastCrowTarget = null;
    this.gargoyleChecked = []; // seats the gargoyle has checked
    this.pendingGraveInfo = null; // {day, target, faction} for 守墓人 next night
    this.stats = {}; // seat -> score (MVP)
    this.log = [];   // public replay timeline （覆盤）
    this.mvp = null;
  }

  bySeat(seat) { return this.players.find((p) => p.seat === seat) || null; }
  addScore(seat, n) { this.stats[seat] = (this.stats[seat] || 0) + n; }
  logEv(text) { this.log.push({ day: this.day, phase: this.phase, text }); }
  alive() { return this.players.filter((p) => p.alive); }
  aliveWolves() { return this.alive().filter((p) => isWolf(p.role)); }

  /* 發牌尊重身份迴避卡：每位真人可預先揀一個唔想抽中嘅身份（p.dodgeRole），
     回溯配牌保證唔派中；無解（例如全員迴避同一身份且牌堆只剩嗰張）就退回隨機。 */
  dealRoles() {
    const deck = DECKS[this.boardId];
    const players = this.players.slice().sort((a, b) => a.seat - b.seat);
    const avoid = players.map((p) => (!p.isBot && p.dodgeRole && deck.includes(p.dodgeRole)) ? p.dodgeRole : null);
    if (!avoid.some(Boolean)) return shuffle(deck, this.rnd);
    const order = shuffle(players.map((_, i) => i), this.rnd)
      .sort((a, b) => (avoid[b] ? 1 : 0) - (avoid[a] ? 1 : 0));
    const pool = deck.slice(), roles = new Array(players.length);
    const assign = (k) => {
      if (k >= order.length) return true;
      const i = order[k];
      const cand = shuffle(pool.map((r, j) => j).filter((j) => pool[j] !== avoid[i]), this.rnd);
      for (const j of cand) {
        const role = pool.splice(j, 1)[0];
        roles[i] = role;
        if (assign(k + 1)) return true;
        pool.splice(j, 0, role); roles[i] = undefined;
      }
      return false;
    };
    return assign(0) ? roles : shuffle(deck, this.rnd);
  }

  start() {
    const roles = this.dealRoles();
    this.players.slice().sort((a, b) => a.seat - b.seat)
      .forEach((p, i) => { p.role = roles[i]; p.alive = true; p.idiotFlipped = false; });
    this.logEv("遊戲開始 · " + this.size + "人局");
    this.emit({ type: "game_started", board: this.boardId, size: this.size });
    // Secrets: each player learns only their own role; wolves also teammates.
    for (const p of this.players) {
      if (p.isBot) continue;
      const ev = { type: "your_role", seat: p.seat, role: p.role };
      const mates = wolfTeammatesFor(p, this.players);
      if (mates) ev.wolfTeammates = mates; // 石像鬼： no teammates revealed
      this.emit(ev, p.seat);
    }
    this.beginNight();
  }

  /* ---- night ---- */
  beginNight() {
    this.day += 1;
    this.phase = "night";
    this.night = { guardTarget: null, wolfVotes: {}, wolfTarget: null, witchSave: false,
      witchPoison: null, seerTarget: null, gargoyleTarget: null, dreamTarget: null, crowTarget: null };
    this.emit({ type: "night_begin", day: this.day });
    /* 守墓人： second night on, learns previous day's exiled faction
       (role card). Private to the gravekeeper seat only. */
    if (this.pendingGraveInfo) {
      const gk = this.players.find((q) => q.role === "守墓人" && q.alive);
      if (gk && !gk.isBot) {
        this.emit(Object.assign({ type: "gravekeeper_result" }, this.pendingGraveInfo), gk.seat);
      }
      this.pendingGraveInfo = null;
    }
    this.nextNightStep();
  }
  nightSteps() {
    const steps = [];
    const has = (r) => this.alive().some((p) => p.role === r);
    if (has("守衛")) steps.push("guard");
    if (has("石像鬼")) steps.push("gargoyle");
    steps.push("wolves");
    if (has("女巫")) steps.push("witch");
    if (has("預言家")) steps.push("seer");
    if (has("攝夢人")) steps.push("dreamer");
    if (has("烏鴉")) steps.push("crow");
    return steps;
  }
  /* Knife holders: wolves except 石像鬼； a sole surviving gargoyle
     inherits the knife (role card / Bot knifeWolves). */
  knifeWolves() {
    const kw = this.alive().filter((p) => isKnifeWolfRole(p.role));
    return kw.length ? kw : this.alive().filter((p) => p.role === "石像鬼");
  }
  actorsFor(step) {
    if (step === "guard") return this.alive().filter((p) => p.role === "守衛");
    if (step === "gargoyle") return this.alive().filter((p) => p.role === "石像鬼");
    if (step === "wolves") return this.knifeWolves();
    if (step === "witch") return this.alive().filter((p) => p.role === "女巫");
    if (step === "seer") return this.alive().filter((p) => p.role === "預言家");
    if (step === "dreamer") return this.alive().filter((p) => p.role === "攝夢人");
    if (step === "crow") return this.alive().filter((p) => p.role === "烏鴉");
    return [];
  }
  nightPromptFor(p) {
    const ev = { type: "night_prompt", day: this.day, step: this.nightStep, role: p.role };
    if (this.nightStep === "witch") {
      ev.wolfTarget = this.night.wolfTarget;
      ev.saveLeft = this.witchSaveLeft;
      ev.poisonLeft = this.witchPoisonLeft;
    }
    if (this.nightStep === "guard") ev.lastGuardTarget = this.lastGuardTarget;
    if (this.nightStep === "gargoyle") ev.checkedSeats = this.gargoyleChecked.slice();
    if (this.nightStep === "dreamer") ev.lastDreamTarget = this.lastDreamTarget;
    if (this.nightStep === "crow") ev.lastCrowTarget = this.lastCrowTarget;
    return ev;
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
      this.emit(this.nightPromptFor(p), p.seat);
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
    if (this.nightStep === "gargoyle") {
      const fresh = others.filter((q) => !this.gargoyleChecked.includes(q.seat));
      return { kind: "gargoyle_check", target: pickFrom(fresh.length ? fresh : others) };
    }
    if (this.nightStep === "dreamer") {
      // Bot dreamer avoids consecutive dream (would dream-kill the target)
      const c = others.filter((q) => q.seat !== this.lastDreamTarget);
      return { kind: "dream", target: pickFrom(c.length ? c : others) };
    }
    if (this.nightStep === "crow") {
      const c = others.filter((q) => q.seat !== this.lastCrowTarget);
      return { kind: "crow_slander", target: pickFrom(c) };
    }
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
      // 惡靈騎士 cannot self-knife (role card); other wolves may self-knife.
      if (p.role === "惡靈騎士" && action.target === seat) return { error: "evil_knight_no_self_knife" };
      this.night.wolfVotes[seat] = action.target;
      // Knife wolves see each other's kill votes (secret channel;
      // 石像鬼 is not in it — it does not know the pack).
      for (const w of this.knifeWolves()) {
        if (!w.isBot) this.emit({ type: "wolf_vote", fromSeat: seat, target: action.target }, w.seat);
      }
    } else if (this.nightStep === "witch") {
      if (action.save && this.witchSaveLeft <= 0) return { error: "no_save_left" };
      if (action.poison && this.witchPoisonLeft <= 0) return { error: "no_poison_left" };
      if (action.save && action.poison) return { error: "save_and_poison" };
      if (!targetOk(action.poison)) return { error: "bad_target" };
      this.night.witchSave = !!action.save;
      /* Bot rule: witch cannot self-save on night 1 — save is cancelled
         and the potion is kept (nightResolve witchSave check). */
      if (this.night.witchSave && this.day === 1 && this.night.wolfTarget === seat) {
        this.night.witchSave = false;
      }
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
    } else if (this.nightStep === "gargoyle") {
      if (!targetOk(action.target) || !action.target || action.target === seat) return { error: "bad_target" };
      this.night.gargoyleTarget = action.target;
      if (!this.gargoyleChecked.includes(action.target)) this.gargoyleChecked.push(action.target);
      const t = this.bySeat(action.target);
      if (isGod(t.role)) this.addScore(seat, 2);
      // Exact role, private to the gargoyle only (never shared with wolves).
      if (!p.isBot) {
        this.emit({ type: "gargoyle_result", day: this.day, target: action.target,
          role: t.role }, seat);
      }
    } else if (this.nightStep === "dreamer") {
      // 攝夢人 must choose every night; cannot dream self (Bot pool).
      if (!targetOk(action.target) || !action.target || action.target === seat) return { error: "bad_target" };
      this.night.dreamTarget = action.target;
    } else if (this.nightStep === "crow") {
      // 烏鴉 may pass; cannot slander self or the same seat two nights running.
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && action.target === seat) return { error: "bad_target" };
      if (action.target && action.target === this.lastCrowTarget) return { error: "crow_repeat" };
      this.night.crowTarget = action.target || null;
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
  /* Night resolution, Bot nightResolve order:
     wolf knife (惡靈騎士/夢遊 immune, guard, milk-through) ->
     witch poison (ignores guard/dream; 惡靈騎士 reflect once) ->
     consecutive dream death -> seer-check reflect (惡靈騎士, once,
     witch before seer per role-card order). Deaths then run the chain. */
  resolveNight() {
    const initial = [];
    const dead = new Set();
    const addDeath = (seat, cause) => {
      if (seat && !dead.has(seat) && this.bySeat(seat) && this.bySeat(seat).alive) {
        dead.add(seat); initial.push({ seat, cause });
      }
    };
    const wt = this.night.wolfTarget;
    const dreamT = this.night.dreamTarget || null;
    if (wt) {
      const guarded = this.night.guardTarget === wt;
      const saved = this.night.witchSave;
      if (saved) this.witchSaveLeft -= 1; // consumed even if immune/milk (Bot)
      const victim = this.bySeat(wt);
      // 同守同救奶穿: guard+save together still dies (matches local engine).
      const immune = victim.role === "惡靈騎士" || dreamT === wt;
      if (!immune && (!(guarded || saved) || (guarded && saved))) {
        addDeath(wt, "wolf_kill");
      }
    } else if (this.night.witchSave) {
      this.witchSaveLeft -= 1;
    }
    if (this.night.witchPoison) {
      const pt = this.bySeat(this.night.witchPoison);
      // Poison is only consumed if the target is still alive at this
      // point (Bot: poisoned && player.alive); knife-dead target keeps it.
      if (pt && pt.alive && !dead.has(pt.seat)) {
        this.witchPoisonLeft -= 1;
        if (pt.role === "惡靈騎士" && !this.reflectUsed) {
          this.reflectUsed = true;
          const witch = this.players.find((q) => q.role === "女巫");
          if (witch) addDeath(witch.seat, "reflect");
        } else {
          addDeath(pt.seat, "poison"); // poison ignores guard and dream
        }
      }
    }
    // Consecutive dream: dream death, no skill can fire (Bot 夢死).
    if (dreamT && dreamT === this.lastDreamTarget) addDeath(dreamT, "dream_death");
    // Seer checked 惡靈騎士： reflect once (after witch in night order).
    if (this.night.seerTarget && !this.reflectUsed) {
      const st = this.bySeat(this.night.seerTarget);
      const seer = this.players.find((q) => q.role === "預言家");
      if (st && st.role === "惡靈騎士" && seer && seer.alive && !dead.has(seer.seat)) {
        this.reflectUsed = true;
        addDeath(seer.seat, "reflect");
      }
    }
    this.lastGuardTarget = this.night.guardTarget;
    this.dreamTarget = dreamT;
    if (dreamT) this.lastDreamTarget = dreamT;
    this.crowTarget = this.night.crowTarget || null;
    if (this.crowTarget) this.lastCrowTarget = this.crowTarget;
    // MVP scoring: witch/guard/wolves
    if (this.night.witchSave && wt) {
      const w = this.players.find((q) => q.role === "女巫");
      if (w) this.addScore(w.seat, 2);
    }
    if (this.night.witchPoison && dead.has(this.night.witchPoison)) {
      const w = this.players.find((q) => q.role === "女巫");
      const t = this.bySeat(this.night.witchPoison);
      if (w && t) this.addScore(w.seat, isWolf(t.role) ? 3 : -2);
    }
    if (wt && this.night.guardTarget === wt && !this.night.witchSave) {
      const gd = this.players.find((q) => q.role === "守衛");
      if (gd) this.addScore(gd.seat, 2);
    }
    if (initial.some((d) => d.cause === "wolf_kill")) {
      this.aliveWolves().forEach((w) => this.addScore(w.seat, 1));
    }
    let announced = false;
    const announce = (deaths) => {
      if (announced) return;
      announced = true;
      this.logEv("第" + this.day + "夜：" + (deaths.length
        ? deaths.map((d) => d.seat + "號出局").join("、") : "平安夜"));
      this.lastDeaths = deaths;
      this.phase = "day";
      this.emit({ type: "day_announce", day: this.day, deaths,
        peaceful: deaths.length === 0 });
    };
    this.startDeathChain(initial, (deaths) => {
      announce(deaths);
      this.lastDeaths = deaths;
      if (this.checkWin()) return;
      this.beginSpeech();
    }, announce);
  }

  /* ---- death chain: dream-link + hunter/狼王 pending shot ----
     Causes: wolf_kill|poison|reflect|dream_death|dream_link|exile|
     hunter_shot|wolfking_shot. Shot fires only on wolf_kill/exile
     (Bot resolveDeath), and not if the game is already decided.
     A human shooter pauses the chain (shot_prompt, private) until
     submitShot / timeout / disconnect bot takeover. */
  startDeathChain(initial, onDone, beforePause) {
    this._deathCtx = { queue: initial.slice(), deaths: [], onDone, beforePause };
    this.continueDeathChain();
  }
  continueDeathChain() {
    const ctx = this._deathCtx;
    if (!ctx) return;
    while (ctx.queue.length) {
      const cur = ctx.queue.shift();
      const p = this.bySeat(cur.seat);
      if (!p || !p.alive) continue;
      p.alive = false;
      ctx.deaths.push(cur);
      // 攝夢人 death drags the current dream target (Bot resolveDeath,
      // any death cause; dreamTarget persists from last night into day).
      if (p.role === "攝夢人" && this.dreamTarget) {
        const dt = this.bySeat(this.dreamTarget);
        if (dt && dt.alive) ctx.queue.push({ seat: dt.seat, cause: "dream_link" });
      }
      const canShoot = (p.role === "獵人" || p.role === "狼王") &&
        (cur.cause === "wolf_kill" || cur.cause === "exile") &&
        !this.winnerNow() && this.alive().length > 0;
      if (canShoot) {
        if (p.isBot || p.botTakeover) {
          this.applyShot(p, cur.cause, this.botShotTarget(p), ctx);
        } else {
          this.pendingShot = { seat: p.seat, role: p.role, cause: cur.cause };
          if (ctx.beforePause) ctx.beforePause(ctx.deaths.slice());
          // Public: a death skill is pending (seat already public dead);
          // the role/target choice stays private to the shooter.
          this.emit({ type: "shot_pending", day: this.day, seat: p.seat });
          this.emit(this.shotPromptFor(p), p.seat);
          this.armTimer(() => {
            if (this.pendingShot && this.pendingShot.seat === p.seat) {
              this.submitShot(p.seat, this.botShotTarget(p), true);
            }
          }, 25);
          return; // paused until submitShot
        }
      }
    }
    this._deathCtx = null;
    ctx.onDone(ctx.deaths);
  }
  shotPromptFor(p) {
    return { type: "shot_prompt", day: this.day, seat: p.seat, role: p.role,
      cause: this.pendingShot ? this.pendingShot.cause : null,
      candidates: this.alive().map((q) => q.seat) };
  }
  botShotTarget(p) {
    const others = this.alive().filter((q) => q.seat !== p.seat);
    const pool = p.role === "狼王" ? others.filter((q) => !isWolf(q.role)) : others;
    const list = pool.length ? pool : others;
    return list.length ? list[Math.floor(this.rnd() * list.length)].seat : 0;
  }
  /* Apply one shot inside a death chain. target 0/null = pass （壓槍）.
     惡靈騎士 never dies at night: a night-cause shot （獵人/狼王 killed
     by wolves) cannot take it; a day-cause shot (exile) can. */
  applyShot(shooter, cause, target, ctx) {
    let died = null;
    if (target) {
      const t = this.bySeat(target);
      const nightImmune = t && t.role === "惡靈騎士" && cause === "wolf_kill";
      if (t && t.alive && !nightImmune) {
        died = target;
        ctx.queue.push({ seat: target,
          cause: shooter.role === "狼王" ? "wolfking_shot" : "hunter_shot" });
        this.addScore(shooter.seat,
          (shooter.role === "狼王") === isWolf(t.role) ? -1 : 2);
      }
    }
    this.logEv(shooter.seat + "號開槍" + (target ? "帶走" + target + "號" : "（壓槍）") +
      (target && !died ? "，未生效" : ""));
    this.emit({ type: "shot_result", day: this.day, shooter: shooter.seat,
      target: target || 0, died });
    return died;
  }
  /* Client: {type:"shot_action", target} target seat, 0 = pass. */
  submitShot(seat, target, isBot) {
    if (!this.pendingShot || this.pendingShot.seat !== seat) return { error: "no_pending_shot" };
    const ctx = this._deathCtx;
    if (!ctx) return { error: "no_pending_shot" };
    if (target !== 0 && target !== null && target !== undefined &&
        (!Number.isInteger(target) || !this.bySeat(target) ||
         !this.bySeat(target).alive || target === seat)) {
      return { error: "bad_target" };
    }
    const shooter = this.bySeat(seat);
    const cause = this.pendingShot.cause;
    this.pendingShot = null;
    this.clearTimer();
    this.applyShot(shooter, cause, target || 0, ctx);
    this.continueDeathChain();
    return { ok: true };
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
  /* Eligible voters: alive and not a flipped idiot （白癡翻牌後無投票權）.
     Dead players never speak or vote. */
  eligibleVoters() { return this.alive().filter((p) => !p.idiotFlipped); }
  beginVote() {
    this.phase = "vote";
    this.votes = {};
    this.emit({ type: "vote_begin", day: this.day,
      candidates: this.alive().map((p) => p.seat) });
    this.armTimer(() => this.forceVote(), 15); /* 投票15秒，全員投晒即結算 */
    for (const p of this.eligibleVoters()) {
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
    if (p.idiotFlipped) return { error: "idiot_no_vote" };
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
    if (!this.eligibleVoters().every((p) => this.votes[p.seat] !== undefined)) return;
    this.clearTimer();
    const tally = {};
    Object.values(this.votes).forEach((t) => { if (t) tally[t] = (tally[t] || 0) + 1; });
    // 烏鴉誹謗： slandered seat gets +1 vote today if still alive (Bot).
    let crowBonus = null;
    if (this.crowTarget && this.bySeat(this.crowTarget) && this.bySeat(this.crowTarget).alive) {
      crowBonus = this.crowTarget;
      tally[crowBonus] = (tally[crowBonus] || 0) + 1;
    }
    let best = null, bestN = 0, tie = false;
    Object.keys(tally).map(Number).forEach((t) => {
      if (tally[t] > bestN) { bestN = tally[t]; best = t; tie = false; }
      else if (tally[t] === bestN) tie = true;
    });
    let exiled = tie ? null : best;
    let idiotFlipped = null;
    if (exiled) {
      const ex = this.bySeat(exiled);
      Object.entries(this.votes).forEach(([seat, t]) => {
        if (t === exiled) this.addScore(Number(seat), isWolf(ex.role) ? 2 : -1);
      });
      if (ex.role === "白癡" && !ex.idiotFlipped) {
        // 白癡翻牌： survives exile, keeps speaking, loses the vote.
        ex.idiotFlipped = true;
        idiotFlipped = exiled;
        exiled = null;
        this.logEv("第" + this.day + "日投票：" + idiotFlipped + "號白癡翻牌，免被放逐");
      } else {
        this.logEv("第" + this.day + "日投票：" + exiled + "號被放逐");
        // 守墓人 learns this exile's faction next night (private).
        if (this.players.some((q) => q.role === "守墓人")) {
          this.pendingGraveInfo = { day: this.day, target: exiled,
            faction: isWolf(ex.role) ? "wolf" : "good" };
        }
      }
    } else this.logEv("第" + this.day + "日投票：無人被放逐");
    this.crowTarget = null; // slander lasts one day vote
    this.emit({ type: "vote_result", day: this.day, votes: this.votes,
      tally, exiled, tie, idiotFlipped, crowBonus });
    if (!exiled) {
      if (this.checkWin()) return;
      this.beginNight();
      return;
    }
    // Exile death chain (hunter/狼王 shot, dream-link) before night.
    this.phase = "day";
    this.startDeathChain([{ seat: exiled, cause: "exile" }], () => {
      if (this.checkWin()) return;
      this.beginNight();
    });
  }
  forceVote() {
    if (this.phase !== "vote") return;
    for (const p of this.eligibleVoters()) {
      if (this.votes[p.seat] === undefined) this.submitVote(p.seat, this.botVote(p), true);
    }
    this.maybeResolveVote();
  }

  /* Disconnect mid-game: bot takes over pending obligations immediately. */
  onDisconnect(seat) {
    const p = this.bySeat(seat);
    if (!p) return;
    p.botTakeover = true;
    if (this.pendingShot && this.pendingShot.seat === seat) {
      this.submitShot(seat, this.botShotTarget(p), true);
    } else if (this.phase === "night" && this.nightStep &&
        this.actorsFor(this.nightStep).some((q) => q.seat === seat) && !this.pending[seat]) {
      this.submitNightAction(seat, this.botNightAction(p), true);
      this.maybeAdvanceStep();
    } else if (this.phase === "speech" && this.currentSpeaker() === seat) {
      this.speechDone(seat, true);
    } else if (this.phase === "vote" && p.alive && !p.idiotFlipped && this.votes[seat] === undefined) {
      this.submitVote(seat, this.botVote(p), true);
      this.maybeResolveVote();
    }
  }
  /* Reconnect resync: current private prompt / public turn for one seat. */
  promptFor(seat) {
    const p = this.bySeat(seat);
    if (!p) return null;
    if (this.pendingShot && this.pendingShot.seat === seat) return this.shotPromptFor(p);
    if (!p.alive) return null;
    if (this.phase === "night" && this.nightStep && !this.pending[seat] &&
        this.actorsFor(this.nightStep).some((q) => q.seat === seat)) {
      return this.nightPromptFor(p);
    }
    if (this.phase === "speech")
      return { type: "speech_turn", day: this.day, seat: this.currentSpeaker() };
    if (this.phase === "vote" && !p.idiotFlipped && this.votes[seat] === undefined)
      return { type: "vote_begin", day: this.day,
        candidates: this.alive().map((q) => q.seat) };
    return null;
  }
  onReconnect(seat) {
    const p = this.bySeat(seat);
    if (p) p.botTakeover = false;
  }

  winnerNow() {
    const wolves = this.aliveWolves().length;
    const gods = this.alive().filter((p) => isGod(p.role)).length;
    const villagers = this.alive().filter((p) => isVillager(p.role)).length;
    if (wolves === 0) return "good";
    if (gods === 0 || villagers === 0) return "wolf"; // 屠邊
    return null;
  }
  checkWin() {
    const winner = this.winnerNow();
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

module.exports = { DECKS, WOLF_ROLES, GOD_ROLES, BOT_NAMES, isWolf, isGod,
  isVillager, isKnifeWolfRole, wolfTeammatesFor, Game };
