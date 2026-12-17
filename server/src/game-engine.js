"use strict";
/* HK狼人殺 — server-authoritative game engine (Group A, multiplayer).
   Deck definitions copied verbatim from homepage-hotspots/assets/game.js
   DECKS (39 boards there; 14 supported here). Unsupported boards are
   rejected honestly instead of being dealt as broken games.
   Supported: original 8 + 12-gargoyle （石像鬼守墓人）,
   12-nightmare-knight （惡靈騎士）, 12-crow （烏鴉）,
   12-wolfking-dreamer （狼王攝夢人）, 12-wolfbeauty （狼美人騎士）,
   12-white-wolf-king （白狼王騎士）. Role rules follow the Bot engine
   (assets/game.js nightResolve/resolveDeath/exileTally/sheriffElection/
   wolfBoom/knightDuel/whiteWolfBoom) + role-card text + Leung rulings.
   Night order: guard -> gargoyle check -> wolves (kill vote) ->
   wolf-beauty charm -> witch (save/poison) -> seer (check) -> dreamer
   -> crow -> resolve. Day 1 with sheriff: signup -> sheriff speech
   (withdraw/boom) -> sheriff vote -> PK speech/vote -> announce night
   deaths -> deferred hunter/狼王 shot -> first-night last words ->
   badge transfer (if elected sheriff died) -> speech (sheriff last,
   歸票位） -> exile vote (sheriff 1.5). First-night dead may signup /
   speak / vote before the announcement (Bot allowDead); their deaths
   stay masked in personalized state until day_announce.
   Wolf boom: plain/狼王 boom gets 30s last words then night; 白狼王
   boom may take one player (not during sheriff election) and gets no
   last words (role card). Election boom #1 does not swallow the badge:
   election resumes next day (withdraw speech -> vote); boom #2 during
   the resumed election swallows it (Bot/rules.html 雙爆吞警徽）.
   石像鬼/狼美人/惡靈騎士 can never boom (Bot NO_SHERIFF_BOOM).
   Knight duel: once, day speech phase only, only while a living
   sheriff holds the badge; wolf target dies + night, good target ->
   knight dies + speech continues (Bot knightDuel).
   Death chain: hunter/狼王 shot on wolf-kill/exile only; 攝夢人 death
   drags dream target; 狼美人 death by exile/poison/hunter-shot drags
   charm target (Bot resolveDeath reasons verbatim).
   白癡 (Leung 2026-12-17): flip on exile = OUT (alive=false, counts
   dead for 屠邊， no vote, not a night/day target) but still speaks
   in every later speech round.
   Win check: 屠邊 (wolves win when all gods OR all villagers are dead;
   good wins when all wolves are dead).
   Sheriff defaults (Bot sheriffEnabled + boards.html): 6p never;
   8p off (explicit on allowed); 10p on (boards "optional", Bot
   no-param >=10 on; explicit off allowed); 12p on (explicit off
   allowed, Bot "none/off" semantics). opts.sheriff: true/false/
   "on"/"off"/"optional"/"none"/undefined. */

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
  "12-wolfbeauty": ["狼人", "狼人", "狼人", "狼美人", "預言家", "女巫", "騎士", "守衛", "平民", "平民", "平民", "平民"],
  "12-white-wolf-king": ["狼人", "狼人", "狼人", "白狼王", "預言家", "女巫", "獵人", "騎士", "平民", "平民", "平民", "平民"],
};
const WOLF_ROLES = ["狼人", "狼王", "石像鬼", "惡靈騎士", "狼美人", "白狼王"];
const GOD_ROLES = ["預言家", "女巫", "獵人", "守衛", "白癡", "守墓人", "烏鴉", "攝夢人", "騎士"];
/* Bot NO_SHERIFF_BOOM subset present in supported decks: never boom. */
const NO_BOOM_ROLES = ["石像鬼", "狼美人", "惡靈騎士"];
const TURN_PHASES = ["speech", "sheriff_speech", "sheriff_pk_speech",
  "last_words", "boom_last_words"];
const BOOM_PHASES = ["sheriff_signup", "sheriff_speech", "sheriff_vote",
  "sheriff_pk_speech", "sheriff_pk_vote", "speech", "vote"];
/* Sheriff on/off resolution (see header). boardId or size accepted. */
function sheriffEnabledFor(boardIdOrSize, sheriffOpt) {
  const size = typeof boardIdOrSize === "number" ? boardIdOrSize
    : (DECKS[boardIdOrSize] ? DECKS[boardIdOrSize].length : 0);
  if (size <= 6) return false; // 6人無警長 (absolute)
  if (sheriffOpt === false || sheriffOpt === "off" || sheriffOpt === "none") return false;
  if (sheriffOpt === true || sheriffOpt === "on" || sheriffOpt === "optional") return true;
  return size >= 10; // 8 default off; 10/12 default on
}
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
    this.sheriffOpt = opts.sheriff;
    this.sheriffEnabled = sheriffEnabledFor(boardId, opts.sheriff);
    this.phase = "lobby"; // lobby|night|day|speech|vote|ended|sheriff_*|last_words|badge_transfer|boom_last_words
    this.day = 0;
    this.nightStep = null; // guard|gargoyle|wolves|wolf_beauty|witch|seer|dreamer|crow
    this.pending = {}; // seat -> action for current step
    this.night = null;
    this.witchSaveLeft = 1;
    this.witchPoisonLeft = 1;
    this.lastGuardTarget = null;
    this.speechOrder = [];
    this.speechIdx = 0;
    this._turnDone = null; // continuation after current turn phase
    this._turnSeconds = 120;
    this.votes = {}; // seat -> targetSeat (0 = abstain)
    this.winner = null; // wolf|good
    this.lastDeaths = [];
    this.timer = null;
    /* --- sheriff / boom / knight / beauty state (public unless noted) --- */
    this.sheriffSeat = 0;        // 0 = no sheriff
    this.badgeSwallowed = false;
    this.sheriffCandidates = []; // active candidates (signup minus withdrawn)
    this.sheriffWithdrawn = [];
    this.sheriffSignup = {};     // seat -> bool (current signup round)
    this.sheriffVotes = {};      // seat -> candidate seat (0 abstain)
    this.sheriffPkCandidates = [];
    this.electionDone = !this.sheriffEnabled;
    this.electionPending = false; // boom #1: resume next day
    this._electionPendingMode = null; // "signup" | "speech"
    this._electionEligible = []; // seats allowed in election (incl. unannounced dead)
    this.sheriffBoomCount = 0;   // booms during this election (2 = swallow)
    this.boomCountToday = 0;
    this.pendingBadgeTransfer = null; // {fromSeat, cause, next}
    this.knightUsed = false;
    this.whiteWolfUsed = false;
    this.charmTarget = null;     // 狼美人 latest charm (secret; own state only)
    this.lastCharmTarget = null;
    this.pendingShot = null; // {seat, role, cause} hunter/狼王 awaiting target
    this.deferredShots = []; // night shots held until after announce
    this._deathCtx = null;
    this.pendingNightDeaths = null; // deaths awaiting day_announce
    this.unannouncedDeathSeats = []; // masked as alive in public state
    this.firstNightLastWordsDone = false;
    this.reflectUsed = false; // 惡靈騎士 one-time reflect
    this.dreamTarget = null;
    this.lastDreamTarget = null;
    this.crowTarget = null;
    this.lastCrowTarget = null;
    this.gargoyleChecked = [];
    this.pendingGraveInfo = null;
    this.stats = {};
    this.log = [];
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
    this.boomCountToday = 0;
    this.phase = "night";
    this.night = { guardTarget: null, wolfVotes: {}, wolfTarget: null, witchSave: false,
      witchPoison: null, seerTarget: null, gargoyleTarget: null, dreamTarget: null,
      crowTarget: null, charmTarget: null };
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
    if (has("狼美人")) steps.push("wolf_beauty");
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
    if (step === "wolf_beauty") return this.alive().filter((p) => p.role === "狼美人");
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
    if (this.nightStep === "wolf_beauty") ev.lastCharmTarget = this.lastCharmTarget;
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
    if (this.nightStep === "wolf_beauty") {
      // Bot charm: non-wolf, not last charm, not tonight's knife target.
      const c = nonWolf.filter((q) => q.seat !== this.lastCharmTarget &&
        q.seat !== this.night.wolfTarget);
      return { kind: "wolf_beauty_charm", target: pickFrom(c.length ? c : nonWolf.filter((q) => q.seat !== this.lastCharmTarget)) };
    }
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
      // 惡靈騎士/狼美人 cannot self-knife (role cards); other wolves may.
      if (p.role === "惡靈騎士" && action.target === seat) return { error: "evil_knight_no_self_knife" };
      if (p.role === "狼美人" && action.target === seat) return { error: "wolf_beauty_no_self_knife" };
      this.night.wolfVotes[seat] = action.target;
      // Knife wolves see each other's kill votes (secret channel;
      // 石像鬼 is not in it — it does not know the pack).
      for (const w of this.knifeWolves()) {
        if (!w.isBot) this.emit({ type: "wolf_vote", fromSeat: seat, target: action.target }, w.seat);
      }
    } else if (this.nightStep === "wolf_beauty") {
      // 魅惑： may pass; cannot charm self or same seat two nights running
      // (role card). Target may be any other alive player (Bot bot-choice
      // restricts itself to non-wolves; human choice is not narrowed).
      if (!targetOk(action.target)) return { error: "bad_target" };
      if (action.target && action.target === seat) return { error: "bad_target" };
      if (action.target && action.target === this.lastCharmTarget) return { error: "charm_repeat" };
      this.night.charmTarget = action.target || null;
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
    // 狼美人魅惑 resets every night (Bot nightResolve): tonight's charm
    // is the one that drags if she is exiled/poisoned/shot afterwards.
    this.charmTarget = this.night.charmTarget || null;
    if (this.charmTarget) this.lastCharmTarget = this.charmTarget;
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
    /* Deaths apply internally now, but stay unannounced (masked in
       public state) until day_announce: sheriff election runs first
       on day 1 / resumed election day, first-night dead included.
       Hunter/狼王 shots are deferred until after the announcement. */
    this.startDeathChain(initial, (deaths) => {
      this.pendingNightDeaths = deaths;
      this.unannouncedDeathSeats = deaths.map((d) => d.seat);
      if (this.winnerNow()) { this.announceNightDeaths(); this.checkWin(); return; }
      if (this.sheriffEnabled && !this.electionDone && this.electionPending) {
        this.beginSheriffContinuation(); return;
      }
      if (this.sheriffEnabled && !this.electionDone && this.day === 1) {
        this.beginSheriffSignup(); return;
      }
      this.announceAndContinueDay();
    }, { deferShot: true, deferBadge: true });
  }
  announceNightDeaths() {
    const deaths = this.pendingNightDeaths || [];
    this.pendingNightDeaths = null;
    this.unannouncedDeathSeats = [];
    this.logEv("第" + this.day + "夜：" + (deaths.length
      ? deaths.map((d) => d.seat + "號出局").join("、") : "平安夜"));
    this.lastDeaths = deaths;
    this.phase = "day";
    this.emit({ type: "day_announce", day: this.day, deaths,
      peaceful: deaths.length === 0 });
    return deaths;
  }
  /* Announce -> deferred shots -> (day1 last words -> badge | badge)
     -> speech. Win checked after shots/badge steps that can end it. */
  announceAndContinueDay() {
    const deaths = this.announceNightDeaths();
    this.resumeDeferredShots(() => {
      if (this.checkWin()) return;
      const toSpeech = () => { if (!this.checkWin()) this.beginSpeech(); };
      if (this.day === 1 && !this.firstNightLastWordsDone) {
        this.runFirstNightLastWords(deaths, () =>
          this.badgeCheckThen(toSpeech));
      } else {
        this.badgeCheckThen(toSpeech);
      }
    });
  }
  runFirstNightLastWords(deaths, next) {
    this.firstNightLastWordsDone = true;
    const seats = (deaths || []).map((d) => d.seat);
    if (!seats.length) { next(); return; }
    const seconds = this.size >= 12 ? 120 : 60;
    this.beginTurnPhase("last_words", seats, seconds, next,
      (seat) => this.emit({ type: "last_words_begin", day: this.day, seat,
        seconds, kind: "first_night" }));
  }

  /* ---- death chain: dream-link + charm-link + hunter/狼王 shot ----
     Causes: wolf_kill|poison|reflect|dream_death|dream_link|exile|
     hunter_shot|wolfking_shot|boom|white_boom_take|duel|charm_link.
     Shot fires only on wolf_kill/exile (Bot resolveDeath), and not if
     the game is already decided. opts.deferShot holds night shots
     until after day_announce; badge handling is always deferred to
     badgeCheckThen() by the caller (announce/last-words ordering).
     A human shooter pauses the chain (shot_prompt, private). */
  startDeathChain(initial, onDone, opts) {
    opts = opts || {};
    this._deathCtx = { queue: initial.slice(), deaths: [], onDone,
      deferShot: !!opts.deferShot, sheriffDied: null };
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
      if (this.sheriffSeat === cur.seat) {
        ctx.sheriffDied = { seat: cur.seat, cause: cur.cause };
      }
      // 攝夢人 death drags the current dream target (any cause).
      if (p.role === "攝夢人" && this.dreamTarget) {
        const dt = this.bySeat(this.dreamTarget);
        if (dt && dt.alive) ctx.queue.push({ seat: dt.seat, cause: "dream_link" });
      }
      // 狼美人殉情： exile/poison/hunter-shot only (Bot reasons verbatim;
      // knife, wolfking-shot, duel, boom do NOT drag the charm target).
      if (p.role === "狼美人" && this.charmTarget &&
          ["exile", "poison", "hunter_shot"].includes(cur.cause)) {
        const ct = this.bySeat(this.charmTarget);
        if (ct && ct.alive) ctx.queue.push({ seat: ct.seat, cause: "charm_link" });
      }
      const canShoot = (p.role === "獵人" || p.role === "狼王") &&
        (cur.cause === "wolf_kill" || cur.cause === "exile") &&
        !this.winnerNow() && this.alive().length > 0;
      if (canShoot) {
        if (ctx.deferShot) {
          this.deferredShots.push({ seat: p.seat, role: p.role, cause: cur.cause });
        } else if (p.isBot || p.botTakeover) {
          this.applyShot(p, cur.cause, this.botShotTarget(p), ctx);
        } else {
          this.pendingShot = { seat: p.seat, role: p.role, cause: cur.cause };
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
  /* Fire shots deferred from the night, one shooter at a time. */
  resumeDeferredShots(next) {
    const shot = this.deferredShots.shift();
    if (!shot) { next(); return; }
    if (this.winnerNow() || !this.alive().length) {
      this.deferredShots = []; next(); return;
    }
    const shooter = this.bySeat(shot.seat);
    this._deathCtx = { queue: [], deaths: [], deferShot: false,
      sheriffDied: null, onDone: () => this.resumeDeferredShots(next) };
    if (shooter.isBot || shooter.botTakeover) {
      this.applyShot(shooter, shot.cause, this.botShotTarget(shooter), this._deathCtx);
      this.continueDeathChain();
    } else {
      this.pendingShot = shot;
      this.emit({ type: "shot_pending", day: this.day, seat: shot.seat });
      this.emit(this.shotPromptFor(shooter), shot.seat);
      this.armTimer(() => {
        if (this.pendingShot && this.pendingShot.seat === shot.seat) {
          this.submitShot(shot.seat, this.botShotTarget(shooter), true);
        }
      }, 25);
    }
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

  /* ---- badge transfer / tear ----
     Sheriff out (any cause except own boom): transfer to a living
     player or tear (0), 15s. Own boom: badge torn, no choice (Bot).
     Bot sheriff always transfers (wolf -> wolf teammate if any).
     Human timeout: torn. Disconnect: bot takeover transfers. */
  badgeCheckThen(next, causeHint) {
    const seat = this.sheriffSeat;
    if (!seat || this.badgeSwallowed || this.winnerNow()) { next(); return; }
    const holder = this.bySeat(seat);
    if (holder && holder.alive) { next(); return; }
    const cause = causeHint || "death";
    if (cause === "boom") {
      this.sheriffSeat = 0;
      this.logEv(seat + "號警長自爆，警徽撕毀");
      this.emit({ type: "badge_transferred", day: this.day, fromSeat: seat, toSeat: 0 });
      next(); return;
    }
    this.phase = "badge_transfer";
    this.pendingBadgeTransfer = { fromSeat: seat, cause, next };
    this.emit({ type: "badge_transfer_begin", day: this.day, fromSeat: seat, seconds: 15 });
    this.armTimer(() => {
      if (this.pendingBadgeTransfer && this.pendingBadgeTransfer.fromSeat === seat) {
        this.submitBadgeTransfer(seat, 0, true);
      }
    }, 15);
    if (holder && (holder.isBot || holder.botTakeover)) {
      this.submitBadgeTransfer(seat, this.botBadgeTarget(holder), true);
    }
  }
  botBadgeTarget(holder) {
    const others = this.alive().filter((q) => q.seat !== holder.seat);
    if (!others.length) return 0;
    const mates = isWolf(holder.role) ? others.filter((q) => isWolf(q.role)) : [];
    const pool = mates.length ? mates : others;
    return pool[Math.floor(this.rnd() * pool.length)].seat;
  }
  submitBadgeTransfer(seat, target, isBot) {
    const pend = this.pendingBadgeTransfer;
    if (!pend || pend.fromSeat !== seat) return { error: "no_badge_transfer" };
    if (target !== 0 && target !== null && target !== undefined &&
        (!Number.isInteger(target) || target === seat || !this.bySeat(target) ||
         !this.bySeat(target).alive)) {
      return { error: "bad_target" };
    }
    const toSeat = target || 0;
    this.pendingBadgeTransfer = null;
    this.clearTimer();
    this.sheriffSeat = toSeat;
    this.logEv(seat + "號警徽" + (toSeat ? "移交" + toSeat + "號" : "撕毀"));
    this.emit({ type: "badge_transferred", day: this.day, fromSeat: seat, toSeat });
    const next = pend.next;
    if (next) next();
    return { ok: true };
  }

  /* ---- turn phases: speech / sheriff speech / PK / last words ---- */
  beginTurnPhase(phase, order, seconds, onDone, onTurn) {
    this.phase = phase;
    this.speechOrder = order.slice();
    this.speechIdx = 0;
    this._turnSeconds = seconds;
    this._turnDone = onDone;
    this._onTurn = onTurn || null;
    this.announceSpeaker();
  }
  currentSpeaker() {
    return TURN_PHASES.includes(this.phase)
      ? (this.speechOrder[this.speechIdx] ?? null) : null;
  }
  /* A seat may take its turn if alive, flipped idiot (speech only),
     unannounced night-dead (election/last words), or last-words dead. */
  turnSeatOk(seat) {
    const p = this.bySeat(seat);
    if (!p) return false;
    if (this.phase === "sheriff_speech") return this.sheriffCandidates.includes(seat);
    if (this.phase === "sheriff_pk_speech") return this.sheriffPkCandidates.includes(seat);
    if (p.alive) return true;
    if (this.phase === "speech" && p.idiotFlipped) return true;
    if (this.phase === "last_words" || this.phase === "boom_last_words") return true;
    return false;
  }
  announceSpeaker() {
    let seat = this.currentSpeaker();
    while (seat !== null && !this.turnSeatOk(seat)) {
      this.speechIdx += 1;
      seat = this.currentSpeaker();
    }
    if (seat === null) {
      const done = this._turnDone;
      this._turnDone = null; this._onTurn = null;
      if (done) done();
      return;
    }
    const p = this.bySeat(seat);
    if (this.phase === "sheriff_speech") {
      this.emit({ type: "sheriff_speech_begin", day: this.day, seat, seconds: this._turnSeconds });
    } else if (this.phase === "sheriff_pk_speech") {
      this.emit({ type: "sheriff_speech_begin", day: this.day, seat,
        seconds: this._turnSeconds, pk: true });
    } else if (this.phase === "speech") {
      this.emit({ type: "speech_turn", day: this.day, seat, seconds: this._turnSeconds });
    }
    if (this._onTurn) this._onTurn(seat);
    const phaseAtArm = this.phase;
    this.armTimer(() => {
      if (this.phase === phaseAtArm && this.currentSpeaker() === seat) {
        this.speechDone(seat, true);
      }
    }, this._turnSeconds);
    if (p.isBot || p.botTakeover) this.botTurn(seat);
  }
  /* Bot turn: sheriff speech may boom/withdraw; day speech may boom
     (wolf) or duel (knight); last words just end. */
  botTurn(seat) {
    const p = this.bySeat(seat);
    if (!p) return;
    if (this.phase === "sheriff_speech" || this.phase === "sheriff_pk_speech") {
      if (this.botBoomCheck(p)) return;
      if (this.phase === "sheriff_speech" && this.botWithdrawCheck(p)) return;
      this.speechDone(seat, true);
      return;
    }
    if (this.phase === "speech") {
      if (this.botBoomCheck(p)) return;
      if (this.phase !== "speech") return;
      if (this.botDuelCheck(p)) return;
      if (this.phase !== "speech" || this.currentSpeaker() !== seat) return;
      this.speechDone(seat, true);
      return;
    }
    this.speechDone(seat, true); // last words: bot ends at once
  }
  speechDone(seat, forced) {
    if (!TURN_PHASES.includes(this.phase)) return { error: "not_speech" };
    if (this.currentSpeaker() !== seat && !forced) return { error: "not_your_turn" };
    if (this.currentSpeaker() === null) return { error: "not_speech" };
    this.clearTimer();
    this.speechIdx += 1;
    this.announceSpeaker();
    return { ok: true };
  }

  /* ---- sheriff election ---- */
  electionEligibleSeats() {
    // Everyone not publicly dead before the election: day-1 all seats;
    // resumed election excludes earlier public deaths + boom seats,
    // includes tonight's unannounced dead (Bot allowDead).
    return this.players
      .filter((p) => p.alive || this.unannouncedDeathSeats.includes(p.seat))
      .map((p) => p.seat).sort((a, b) => a - b);
  }
  beginSheriffSignup() {
    this.phase = "sheriff_signup";
    this._electionEligible = this.electionEligibleSeats();
    this.sheriffSignup = {};
    this.sheriffCandidates = [];
    this.sheriffWithdrawn = [];
    this.emit({ type: "sheriff_signup_begin", day: this.day, seconds: 15 });
    this.armTimer(() => this.forceSheriffSignup(), 15);
    for (const seat of this._electionEligible) {
      const p = this.bySeat(seat);
      if (p.isBot || p.botTakeover) {
        this.submitSheriffSignup(seat, this.botRaise(p), true);
      }
    }
    this.maybeFinishSignup();
  }
  botRaise(p) {
    if (p.role === "預言家") return this.rnd() < 0.9;
    if (isWolf(p.role)) return this.rnd() < 0.35;
    if (isGod(p.role)) return this.rnd() < 0.3;
    return this.rnd() < 0.15;
  }
  submitSheriffSignup(seat, run, isBot) {
    if (this.phase !== "sheriff_signup") return { error: "not_sheriff_signup" };
    if (!this._electionEligible.includes(seat)) return { error: "not_eligible" };
    if (this.sheriffSignup[seat] !== undefined) return { error: "already_signed" };
    this.sheriffSignup[seat] = !!run;
    if (!isBot) this.maybeFinishSignup();
    return { ok: true };
  }
  forceSheriffSignup() {
    if (this.phase !== "sheriff_signup") return;
    for (const seat of this._electionEligible) {
      if (this.sheriffSignup[seat] === undefined) {
        const p = this.bySeat(seat);
        this.submitSheriffSignup(seat, this.botRaise(p), true);
      }
    }
    this.maybeFinishSignup();
  }
  maybeFinishSignup() {
    if (this.phase !== "sheriff_signup") return;
    if (!this._electionEligible.every((s) => this.sheriffSignup[s] !== undefined)) return;
    this.clearTimer();
    this.sheriffCandidates = this._electionEligible
      .filter((s) => this.sheriffSignup[s]);
    this.emit({ type: "sheriff_candidates", day: this.day,
      seats: this.sheriffCandidates.slice() });
    if (!this.sheriffCandidates.length) {
      this.finishElection(0, {}, {}, "no_candidates");
      return;
    }
    this.beginSheriffSpeech();
  }
  beginSheriffSpeech() {
    const order = this.sheriffCandidates.slice().sort((a, b) => a - b);
    this.beginTurnPhase("sheriff_speech", order, 120, () => {
      if (!this.sheriffCandidates.length) {
        this.finishElection(0, {}, {}, "all_withdrawn");
      } else if (this.sheriffCandidates.length === 1) {
        this.finishElection(this.sheriffCandidates[0], {}, {});
      } else {
        this.beginSheriffVote(false);
      }
    });
  }
  beginSheriffContinuation() {
    // Boom #1 yesterday: resume today before tonight's announcement.
    this._electionEligible = this.electionEligibleSeats();
    if (this._electionPendingMode === "signup") {
      this.beginSheriffSignup();
      return;
    }
    this.sheriffCandidates = this.sheriffCandidates
      .filter((s) => this._electionEligible.includes(s) &&
        !this.sheriffWithdrawn.includes(s));
    this.emit({ type: "sheriff_candidates", day: this.day,
      seats: this.sheriffCandidates.slice(), resumed: true });
    if (!this.sheriffCandidates.length) {
      this.finishElection(0, {}, {}, "no_candidates");
      return;
    }
    this.beginSheriffSpeech();
  }
  botWithdrawCheck(p) {
    let prob;
    if (p.role === "預言家") prob = 0.04;
    else if (isWolf(p.role)) prob = 0.45;
    else if (isGod(p.role)) prob = 0.5;
    else prob = 0.65;
    if (this.sheriffCandidates.length <= 2) prob *= 0.5;
    if (this.rnd() >= prob) return false;
    const r = this.submitSheriffWithdraw(p.seat, true);
    return !!r.ok;
  }
  submitSheriffWithdraw(seat, isBot) {
    if (this.phase !== "sheriff_speech") return { error: "not_sheriff_speech" };
    if (!this.sheriffCandidates.includes(seat)) return { error: "not_candidate" };
    this.sheriffCandidates = this.sheriffCandidates.filter((s) => s !== seat);
    if (!this.sheriffWithdrawn.includes(seat)) this.sheriffWithdrawn.push(seat);
    this.emit({ type: "sheriff_withdraw", day: this.day, seat });
    if (!this.sheriffCandidates.length) {
      this.clearTimer();
      this._turnDone = null;
      this.finishElection(0, {}, {}, "all_withdrawn");
      return { ok: true };
    }
    if (this.sheriffCandidates.length === 1) {
      this.clearTimer();
      this._turnDone = null;
      this.finishElection(this.sheriffCandidates[0], {}, {});
      return { ok: true };
    }
    if (this.currentSpeaker() === seat) this.speechDone(seat, true);
    return { ok: true };
  }
  sheriffVoters(pk) {
    const excluded = pk ? this.sheriffPkCandidates : this.sheriffCandidates;
    return this._electionEligible.filter((s) => !excluded.includes(s));
  }
  beginSheriffVote(pk) {
    this.phase = pk ? "sheriff_pk_vote" : "sheriff_vote";
    this.sheriffVotes = {};
    const candidates = pk ? this.sheriffPkCandidates : this.sheriffCandidates;
    this.emit({ type: "sheriff_vote_begin", day: this.day,
      candidates: candidates.slice(), seconds: 15, pk: !!pk });
    this.armTimer(() => this.forceSheriffVote(), 15);
    for (const seat of this.sheriffVoters(pk)) {
      const p = this.bySeat(seat);
      if (p.isBot || p.botTakeover) {
        this.submitSheriffVote(seat, this.botSheriffVote(p, candidates), true);
      }
    }
    this.maybeResolveSheriffVote();
  }
  botSheriffVote(p, candidates) {
    if (!candidates.length) return 0;
    if (isWolf(p.role)) {
      const mates = candidates.filter((s) => isWolf(this.bySeat(s).role));
      if (mates.length) return mates[Math.floor(this.rnd() * mates.length)];
    }
    return candidates[Math.floor(this.rnd() * candidates.length)];
  }
  submitSheriffVote(seat, target, isBot) {
    const pk = this.phase === "sheriff_pk_vote";
    if (this.phase !== "sheriff_vote" && !pk) return { error: "not_sheriff_vote" };
    if (!this.sheriffVoters(pk).includes(seat)) return { error: "not_sheriff_voter" };
    if (this.sheriffVotes[seat] !== undefined) return { error: "already_voted" };
    const candidates = pk ? this.sheriffPkCandidates : this.sheriffCandidates;
    if (target !== 0 && !candidates.includes(target)) return { error: "bad_target" };
    this.sheriffVotes[seat] = target;
    this.emit({ type: "sheriff_vote_cast", day: this.day, seat,
      votedCount: Object.keys(this.sheriffVotes).length, pk });
    if (!isBot) this.maybeResolveSheriffVote();
    return { ok: true };
  }
  forceSheriffVote() {
    const pk = this.phase === "sheriff_pk_vote";
    if (this.phase !== "sheriff_vote" && !pk) return;
    const candidates = pk ? this.sheriffPkCandidates : this.sheriffCandidates;
    for (const seat of this.sheriffVoters(pk)) {
      if (this.sheriffVotes[seat] === undefined) {
        this.submitSheriffVote(seat, this.botSheriffVote(this.bySeat(seat), candidates), true);
      }
    }
    this.maybeResolveSheriffVote();
  }
  maybeResolveSheriffVote() {
    const pk = this.phase === "sheriff_pk_vote";
    if (this.phase !== "sheriff_vote" && !pk) return;
    if (!this.sheriffVoters(pk).every((s) => this.sheriffVotes[s] !== undefined)) return;
    this.clearTimer();
    const candidates = pk ? this.sheriffPkCandidates : this.sheriffCandidates;
    const tally = {};
    candidates.forEach((s) => { tally[s] = 0; });
    Object.values(this.sheriffVotes).forEach((t) => { if (t) tally[t] += 1; });
    const ranked = candidates.slice().sort((a, b) => tally[b] - tally[a] || a - b);
    const tied = ranked.filter((s) => tally[s] === tally[ranked[0]]);
    const votes = Object.assign({}, this.sheriffVotes);
    if (tied.length === 1) {
      this.finishElection(tied[0], votes, tally);
      return;
    }
    if (!pk) {
      // 平票 PK: tied candidates speak again, everyone else revotes.
      this.sheriffPkCandidates = tied.slice();
      this.emit({ type: "sheriff_pk_begin", day: this.day,
        candidates: tied.slice(), votes, tally });
      this.beginTurnPhase("sheriff_pk_speech", tied.slice().sort((a, b) => a - b),
        120, () => this.beginSheriffVote(true));
      return;
    }
    this.finishElection(0, votes, tally, "pk_tie");
  }
  finishElection(winnerSeat, votes, tally, noneReason) {
    this.electionDone = true;
    this.electionPending = false;
    this._electionPendingMode = null;
    this.sheriffSeat = winnerSeat || 0;
    if (winnerSeat) {
      this.logEv(winnerSeat + "號當選警長");
      this.emit({ type: "sheriff_elected", day: this.day, seat: winnerSeat,
        votes: votes || {}, tally: tally || {} });
    } else {
      this.logEv("無警長（" + (noneReason || "none") + "）");
      this.emit({ type: "sheriff_none", day: this.day,
        reason: noneReason || "none", votes: votes || {}, tally: tally || {} });
    }
    this.announceAndContinueDay();
  }

  /* ---- wolf boom / white-wolf boom ---- */
  boomEligible(p) {
    if (!p || !isWolf(p.role) || NO_BOOM_ROLES.includes(p.role)) return false;
    if (!BOOM_PHASES.includes(this.phase)) return false;
    if (p.alive) return true;
    // Unannounced night-dead wolf may still boom during the election.
    return this.phase.startsWith("sheriff_") &&
      this.unannouncedDeathSeats.includes(p.seat);
  }
  botBoomCheck(p) {
    if (!this.boomEligible(p)) return false;
    let prob = 0;
    if (this.phase.startsWith("sheriff_")) {
      prob = this.sheriffBoomCount === 1 ? 0.35 : 0.02; // Bot botWolfBoomSheriff
    } else if (p.role === "白狼王") {
      prob = this.day >= 2 ? 0.12 : 0.04;
    } else {
      prob = 0.01;
    }
    if (this.rnd() >= prob) return false;
    let target = 0;
    if (p.role === "白狼王" && !this.phase.startsWith("sheriff_")) {
      const goods = this.alive().filter((q) => q.seat !== p.seat && !isWolf(q.role));
      if (goods.length) target = goods[Math.floor(this.rnd() * goods.length)].seat;
    }
    const r = this.submitWolfBoom(p.seat, target, true);
    return !!r.ok;
  }
  submitWolfBoom(seat, target, isBot) {
    const p = this.bySeat(seat);
    if (!p || !isWolf(p.role)) return { error: "not_wolf" };
    if (NO_BOOM_ROLES.includes(p.role)) return { error: "cannot_boom" };
    if (!BOOM_PHASES.includes(this.phase)) return { error: "cannot_boom_now" };
    if (!this.boomEligible(p)) return { error: "not_alive" };
    const inElection = this.phase.startsWith("sheriff_");
    const isWhite = p.role === "白狼王";
    let takeSeat = 0;
    if (isWhite && target) {
      // 白狼王警上自爆唔帶人 (Bot wolfBoom); take only after election.
      if (inElection) return { error: "white_boom_no_take_in_election" };
      const t = this.bySeat(target);
      if (!Number.isInteger(target) || target === seat || !t || !t.alive) {
        return { error: "bad_target" };
      }
      takeSeat = target;
    }
    this.clearTimer();
    this._turnDone = null; this._onTurn = null;
    this.boomCountToday += 1;
    if (isWhite) this.whiteWolfUsed = true;
    let swallowedBadge = false;
    if (inElection && this.sheriffEnabled && !this.electionDone && !this.badgeSwallowed) {
      this.sheriffBoomCount += 1;
      if (this.sheriffBoomCount >= 2) {
        swallowedBadge = true;
        this.badgeSwallowed = true;
        this.sheriffSeat = 0;
        this.electionDone = true;
        this.electionPending = false;
        this._electionPendingMode = null;
      } else {
        this.electionPending = true;
        this._electionPendingMode = this.phase === "sheriff_signup" ? "signup" : "speech";
        // Boomer leaves the candidate list for the resumed election.
        this.sheriffCandidates = this.sheriffCandidates.filter((s) => s !== seat);
      }
    }
    this.logEv(seat + "號狼人自爆" + (takeSeat ? "帶走" + takeSeat + "號" : "") +
      (swallowedBadge ? "，雙爆吞警徽" : ""));
    this.emit({ type: "wolf_boom", day: this.day, seat, swallowedBadge,
      target: takeSeat, boomCountToday: this.boomCountToday,
      sheriffBoomCount: this.sheriffBoomCount });
    if (swallowedBadge) {
      this.emit({ type: "sheriff_none", day: this.day, reason: "badge_swallowed" });
    }
    const initial = [{ seat, cause: "boom" }];
    if (takeSeat) initial.push({ seat: takeSeat, cause: "white_boom_take" });
    this.phase = "day";
    this.startDeathChain(initial, () => {
      // Sheriff boomer tears badge; white-take sheriff transfers.
      const cause = this.sheriffSeat === seat ? "boom" : "death";
      this.badgeCheckThen(() => {
        if (!isWhite) {
          // Plain/狼王 boom: 30s last words, skippable. 白狼王: none.
          this.beginTurnPhase("boom_last_words", [seat], 30,
            () => this.afterBoom(),
            (s) => this.emit({ type: "last_words_begin", day: this.day, seat: s,
              seconds: 30, kind: "boom" }));
        } else {
          this.afterBoom();
        }
      }, cause);
    }, { deferShot: false });
    return { ok: true };
  }
  afterBoom() {
    if (this.pendingNightDeaths) {
      // Election boom: announce tonight's deaths, fire deferred shots,
      // first-night last words, then night (election resumes tomorrow
      // unless swallowed).
      const deaths = this.announceNightDeaths();
      this.resumeDeferredShots(() => {
        if (this.checkWin()) return;
        const toNight = () => { if (!this.checkWin()) this.beginNight(); };
        if (this.day === 1 && !this.firstNightLastWordsDone) {
          this.runFirstNightLastWords(deaths, () => this.badgeCheckThen(toNight));
        } else {
          this.badgeCheckThen(toNight);
        }
      });
      return;
    }
    if (this.checkWin()) return;
    this.beginNight();
  }

  /* ---- knight duel ---- */
  knightDuelEligible(p) {
    return !!(p && p.role === "騎士" && p.alive && !this.knightUsed &&
      this.phase === "speech" && this.sheriffSeat &&
      this.bySeat(this.sheriffSeat) && this.bySeat(this.sheriffSeat).alive);
  }
  botDuelCheck(p) {
    if (!this.knightDuelEligible(p) || this.day < 2) return false;
    if (this.rnd() >= 0.12) return false;
    const others = this.alive().filter((q) => q.seat !== p.seat);
    if (!others.length) return false;
    const target = others[Math.floor(this.rnd() * others.length)].seat;
    const r = this.submitKnightDuel(p.seat, target, true);
    return !!r.ok;
  }
  submitKnightDuel(seat, target, isBot) {
    const p = this.bySeat(seat);
    if (!p || p.role !== "騎士") return { error: "not_knight" };
    if (this.knightUsed) return { error: "knight_used" };
    if (this.phase !== "speech") return { error: "duel_speech_only" };
    if (!this.sheriffSeat || !this.bySeat(this.sheriffSeat) ||
        !this.bySeat(this.sheriffSeat).alive) {
      return { error: "duel_needs_sheriff" };
    }
    if (!p.alive) return { error: "not_alive" };
    const t = this.bySeat(target);
    if (!Number.isInteger(target) || target === seat || !t || !t.alive) {
      return { error: "bad_target" };
    }
    this.knightUsed = true;
    this.clearTimer();
    const speakerAtDuel = this.currentSpeaker();
    const success = isWolf(t.role);
    const deadSeat = success ? target : seat;
    this.logEv(seat + "號騎士決鬥" + target + "號：" +
      (success ? target + "號係狼，出局，入夜" : target + "號係好人，騎士出局"));
    this.phase = "day";
    this.startDeathChain([{ seat: deadSeat, cause: "duel" }], (deaths) => {
      this.emit({ type: "knight_duel", day: this.day, seat, target,
        success, deaths });
      this.badgeCheckThen(() => {
        if (this.checkWin()) return;
        if (success) { this.beginNight(); return; }
        // Knight died: speech continues. Advance only if the knight
        // was the current speaker; otherwise resume the same speaker.
        this.phase = "speech";
        if (speakerAtDuel === seat) this.speechIdx += 1;
        this.announceSpeaker();
      });
    }, { deferShot: false });
    return { ok: true };
  }

  /* ---- day speech + exile vote ---- */
  beginSpeech() {
    // Speakers: alive + flipped idiot (out but speaks, Leung ruling).
    // Sheriff speaks last （歸票位）; order wraps from sheriff+1.
    let order = this.players
      .filter((p) => p.alive || p.idiotFlipped)
      .map((p) => p.seat).sort((a, b) => a - b);
    if (this.sheriffSeat && order.includes(this.sheriffSeat)) {
      const i = order.indexOf(this.sheriffSeat);
      order = order.slice(i + 1).concat(order.slice(0, i + 1));
    }
    this.beginTurnPhase("speech", order, this.size >= 12 ? 120 : 60,
      () => this.beginVote());
  }
  eligibleVoters() { return this.alive().filter((p) => !p.idiotFlipped); }
  beginVote() {
    this.phase = "vote";
    this.votes = {};
    this.emit({ type: "vote_begin", day: this.day, seconds: 15,
      candidates: this.alive().map((p) => p.seat),
      sheriffSeat: this.sheriffSeat });
    this.armTimer(() => this.forceVote(), 15);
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
    if (p && p.idiotFlipped) return { error: "idiot_no_vote" };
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
    if (!this.eligibleVoters().every((p) => this.votes[p.seat] !== undefined)) return;
    this.clearTimer();
    const tally = {};
    Object.entries(this.votes).forEach(([seat, t]) => {
      if (t) tally[t] = (tally[t] || 0) + (Number(seat) === this.sheriffSeat ? 1.5 : 1);
    });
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
    const exiled = tie ? null : best;
    let idiotFlipped = null;
    if (exiled) {
      const ex = this.bySeat(exiled);
      Object.entries(this.votes).forEach(([seat, t]) => {
        if (t === exiled) this.addScore(Number(seat), isWolf(ex.role) ? 2 : -1);
      });
      if (this.players.some((q) => q.role === "守墓人")) {
        this.pendingGraveInfo = { day: this.day, target: exiled,
          faction: isWolf(ex.role) ? "wolf" : "good" };
      }
      if (ex.role === "白癡" && !ex.idiotFlipped) {
        idiotFlipped = exiled;
        this.logEv("第" + this.day + "日投票：" + exiled +
          "號白癡翻牌出局（無票，仍可發言）");
      } else {
        this.logEv("第" + this.day + "日投票：" + exiled + "號被放逐");
      }
    } else this.logEv("第" + this.day + "日投票：無人被放逐");
    this.crowTarget = null;
    this.emit({ type: "vote_result", day: this.day, votes: this.votes,
      tally, exiled, tie, idiotFlipped, crowBonus,
      sheriffSeat: this.sheriffSeat });
    if (!exiled) {
      if (this.checkWin()) return;
      this.beginNight();
      return;
    }
    if (idiotFlipped) {
      // Leung 2026-12-17: flipped idiot is OUT (dead for 屠邊, no vote,
      // not a target) but speaks in later speech rounds.
      const ex = this.bySeat(exiled);
      ex.idiotFlipped = true;
      ex.alive = false;
      this.phase = "day";
      if (this.checkWin()) return;
      this.badgeCheckThen(() => {
        if (!this.checkWin()) this.beginNight();
      }, "idiot_flip");
      return;
    }
    this.phase = "day";
    this.startDeathChain([{ seat: exiled, cause: "exile" }], () => {
      this.badgeCheckThen(() => {
        if (!this.checkWin()) this.beginNight();
      });
    }, { deferShot: false });
  }
  forceVote() {
    if (this.phase !== "vote") return;
    for (const p of this.eligibleVoters()) {
      if (this.votes[p.seat] === undefined) this.submitVote(p.seat, this.botVote(p), true);
    }
    this.maybeResolveVote();
  }
  /* Action flags for personalized state (button enablement, no secrets
     beyond the player's own role abilities). */
  actionFlagsFor(seat) {
    const p = this.bySeat(seat);
    if (!p) return {};
    return {
      isSheriff: this.sheriffSeat === seat,
      idiotFlipped: !!p.idiotFlipped,
      canSheriffSignup: this.phase === "sheriff_signup" &&
        this._electionEligible.includes(seat) && this.sheriffSignup[seat] === undefined,
      canSheriffWithdraw: this.phase === "sheriff_speech" &&
        this.sheriffCandidates.includes(seat),
      canSheriffVote: (this.phase === "sheriff_vote" || this.phase === "sheriff_pk_vote") &&
        this.sheriffVoters(this.phase === "sheriff_pk_vote").includes(seat) &&
        this.sheriffVotes[seat] === undefined,
      canBadgeTransfer: !!(this.pendingBadgeTransfer &&
        this.pendingBadgeTransfer.fromSeat === seat),
      canWolfBoom: this.boomEligible(p),
      canKnightDuel: this.knightDuelEligible(p),
      knightUsed: this.knightUsed,
      whiteWolfUsed: this.whiteWolfUsed,
    };
  }

  /* Disconnect mid-game: bot takes over pending obligations immediately. */
  onDisconnect(seat) {
    const p = this.bySeat(seat);
    if (!p) return;
    p.botTakeover = true;
    if (this.pendingShot && this.pendingShot.seat === seat) {
      this.submitShot(seat, this.botShotTarget(p), true);
    } else if (this.pendingBadgeTransfer && this.pendingBadgeTransfer.fromSeat === seat) {
      this.submitBadgeTransfer(seat, this.botBadgeTarget(p), true);
    } else if (this.phase === "night" && this.nightStep &&
        this.actorsFor(this.nightStep).some((q) => q.seat === seat) && !this.pending[seat]) {
      this.submitNightAction(seat, this.botNightAction(p), true);
      this.maybeAdvanceStep();
    } else if (this.phase === "sheriff_signup" &&
        this._electionEligible.includes(seat) && this.sheriffSignup[seat] === undefined) {
      this.submitSheriffSignup(seat, this.botRaise(p), true);
      this.maybeFinishSignup();
    } else if ((this.phase === "sheriff_vote" || this.phase === "sheriff_pk_vote") &&
        this.sheriffVoters(this.phase === "sheriff_pk_vote").includes(seat) &&
        this.sheriffVotes[seat] === undefined) {
      const pk = this.phase === "sheriff_pk_vote";
      this.submitSheriffVote(seat,
        this.botSheriffVote(p, pk ? this.sheriffPkCandidates : this.sheriffCandidates), true);
      this.maybeResolveSheriffVote();
    } else if (TURN_PHASES.includes(this.phase) && this.currentSpeaker() === seat) {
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
    if (this.pendingBadgeTransfer && this.pendingBadgeTransfer.fromSeat === seat) {
      return { type: "badge_transfer_begin", day: this.day, fromSeat: seat, seconds: 15 };
    }
    if (this.phase === "sheriff_signup") {
      return { type: "sheriff_signup_begin", day: this.day, seconds: 15 };
    }
    if (this.phase === "sheriff_vote" || this.phase === "sheriff_pk_vote") {
      const pk = this.phase === "sheriff_pk_vote";
      return { type: "sheriff_vote_begin", day: this.day, seconds: 15, pk,
        candidates: (pk ? this.sheriffPkCandidates : this.sheriffCandidates).slice() };
    }
    if (TURN_PHASES.includes(this.phase)) {
      const cur = this.currentSpeaker();
      if (this.phase === "sheriff_speech" || this.phase === "sheriff_pk_speech") {
        return { type: "sheriff_speech_begin", day: this.day, seat: cur,
          seconds: this._turnSeconds, pk: this.phase === "sheriff_pk_speech" };
      }
      if (this.phase === "last_words" || this.phase === "boom_last_words") {
        if (cur !== seat) return null;
        return { type: "last_words_begin", day: this.day, seat: cur,
          seconds: this._turnSeconds,
          kind: this.phase === "boom_last_words" ? "boom" : "first_night" };
      }
      return { type: "speech_turn", day: this.day, seat: cur, seconds: this._turnSeconds };
    }
    if (!p.alive) return null;
    if (this.phase === "night" && this.nightStep && !this.pending[seat] &&
        this.actorsFor(this.nightStep).some((q) => q.seat === seat)) {
      return this.nightPromptFor(p);
    }
    if (this.phase === "vote" && !p.idiotFlipped && this.votes[seat] === undefined)
      return { type: "vote_begin", day: this.day, seconds: 15,
        candidates: this.alive().map((q) => q.seat), sheriffSeat: this.sheriffSeat };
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

module.exports = { DECKS, WOLF_ROLES, GOD_ROLES, BOT_NAMES, NO_BOOM_ROLES,
  TURN_PHASES, BOOM_PHASES, sheriffEnabledFor, isWolf, isGod,
  isVillager, isKnifeWolfRole, wolfTeammatesFor, Game };
