/* HK狼人殺 — 33 技能 batch 4（assets/skills33-b4.js）
   狼父/狼女、聖僧/聖徒、夜魔（夜魘 No.87）/吸血鬼/神父、假面/舞者、
   詭術師、鬼魅新娘、影子/復仇者。
   Core: assets/skills33.js 提供 window.HK33 / HK33.register / HK33.H。
   本檔只註冊 handler，狀態放 g.s33.b4；玩家死亡選擇放
   g.s33.pendingChoice，經 HK33.b4Day.resolveChoice(g,target,rnd) 落實。
   第八批定案：B1A 好人要淘汰三人組先贏、B2A 狼屠邊照贏（core win）、
   B3B 新娘首晚揀新郎+證婚人並通知三人、B4A 神技保留狼刀失、
   B5A 三人組刀可守可救、B6A 查三人金水；H1A 復仇者幫狼唔佔坑
   金水殺三狼好人贏、H2A 幫好人神坑、H3A 影子未變身唔計坑
   （計坑 core pitOf）、H4A 下一晚繼承、H5A 全繼承、H6A 刺殺跟原文、
   H7A 共刀無視救守失原技、H8A 混子特殊規則全做。
   IIFE strict，瀏覽器 + Node 通用。 */
(function (root) {
  "use strict";

  var HK33 = root.HK33 || (root.HK33 = { _queue: [], register: function (n, h) { this._queue.push([n, h]); } });
  var H = HK33.H || {};

  var WOLF_ROLES = ["狼人", "狼王", "白狼王", "惡靈騎士", "石像鬼", "狼美人", "血月使徒",
    "夢魘", "機械狼", "狼妃", "白女巫", "壞女巫", "大機", "小機", "覺醒機械狼",
    "詭術師", "秦始皇", "夜魘", "夜魔", "吸血鬼", "假面", "狼父", "狼女"];
  var POISON_IMMUNE_ROLES = ["神父", "假面", "舞者"];

  /* ---------- 基礎 helpers（優先用 core H，缺就本地補） ---------- */
  function B(g) {
    if (!g.s33) g.s33 = {};
    if (!g.s33.knifeUnlocked) g.s33.knifeUnlocked = {};
    if (!g.s33.b4) g.s33.b4 = {};
    var b = g.s33.b4;
    if (!b.gaze) b.gaze = [];
    if (!b.gazeUsed) b.gazeUsed = {};
    if (!b.gazeHolder) b.gazeHolder = "狼父";
    if (b.fatherDevourNight === undefined) b.fatherDevourNight = 0;
    if (b.daughterGazeNight === undefined) b.daughterGazeNight = 0;
    if (b.fatherJoined === undefined) b.fatherJoined = false;
    if (!b.monkShield) b.monkShield = [];
    if (b.monkSanctionLast === undefined) b.monkSanctionLast = 0;
    if (b.sanctionTarget === undefined) b.sanctionTarget = 0;
    if (b.sanctionDay === undefined) b.sanctionDay = 0;
    if (!b.sanctionImmune) b.sanctionImmune = [];
    if (b.sanctionImmuneNight === undefined) b.sanctionImmuneNight = 0;
    if (b.saintLast === undefined) b.saintLast = 0;
    if (b.saintShielded === undefined) b.saintShielded = false;
    if (b.possessed === undefined) b.possessed = 0;
    if (!b.possessedUsed) b.possessedUsed = {};
    if (!b.possessReflect) b.possessReflect = [];
    if (b.vampireLives === undefined) b.vampireLives = 2;
    if (b.priestLast === undefined) b.priestLast = 0;
    if (b.priestLost === undefined) b.priestLost = false;
    if (!b.dancePool) b.dancePool = [];
    if (!b.danceUsed) b.danceUsed = {};
    if (b.maskCheckLast === undefined) b.maskCheckLast = 0;
    if (b.maskGiveLast === undefined) b.maskGiveLast = 0;
    if (b.maskTarget === undefined) b.maskTarget = 0;
    if (!b.trickUsed) b.trickUsed = {};
    if (b.trickSwap === undefined) b.trickSwap = null;
    if (b.trickSwapDay === undefined) b.trickSwapDay = 0;
    if (b.trickEmptyLast === undefined) b.trickEmptyLast = false;
    if (!b.bride) b.bride = { groom: 0, witness: 0 };
    if (!b.shadow) b.shadow = { master: 0, masterRole: "", masterFaction: "", inherited: false, inheritNight: 0 };
    if (b.revengeFaction === undefined) b.revengeFaction = "";
    if (b.revengeUsed === undefined) b.revengeUsed = false;
    if (b.revengeSoloWin === undefined) b.revengeSoloWin = false;
    if (!b.privateNotes) b.privateNotes = {};
    if (!b.notes) b.notes = [];
    return b;
  }
  function P(g, seat) { return seat ? (g.players[seat - 1] || null) : null; }
  function aliveP(g) { return g.players.filter(function (p) { return p.alive; }); }
  function aliveSeats(g) { return aliveP(g).map(function (p) { return p.seat; }); }
  function byRole(g, role) {
    if (H.byRole) { var r = H.byRole(g, role); if (r) return r; }
    return aliveP(g).filter(function (p) { return p.role === role; })[0] || null;
  }
  function anyByRole(g, role) {
    if (H.anyByRole) { var r = H.anyByRole(g, role); if (r) return r; }
    return g.players.filter(function (p) { return p.role === role; })[0] || null;
  }
  function demonP(g) { return byRole(g, "夜魔") || byRole(g, "夜魘"); }
  function anyDemon(g) { return anyByRole(g, "夜魔") || anyByRole(g, "夜魘"); }
  function shuffle(arr, rnd) {
    if (H.shuffle) return H.shuffle(arr.slice(), rnd);
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function pick(arr, rnd) {
    if (!arr.length) return 0;
    if (H.pick) return H.pick(arr, rnd);
    return arr[Math.floor(rnd() * arr.length)];
  }
  function trioSeats(g) {
    var b = B(g), bride = anyByRole(g, "鬼魅新娘");
    if (!bride || !b.bride.groom) return [];
    var out = [bride.seat, b.bride.groom];
    if (b.bride.witness) out.push(b.bride.witness);
    return out;
  }
  function shadowPair(g) {
    var b = B(g), sh = anyByRole(g, "影子"), rv = anyByRole(g, "復仇者");
    return !!(sh && rv && b.shadow.master === rv.seat);
  }
  /* 本 batch 覆寫陣營；null = 交返 core / p.faction */
  function overrideFaction(g, p) {
    if (!p) return null;
    var b = B(g);
    if (trioSeats(g).indexOf(p.seat) !== -1) return "third";
    if (p.role === "鬼魅新娘") return "third";
    if (p.role === "影子") {
      if (shadowPair(g)) return "third";
      if (b.shadow.inherited && b.shadow.masterFaction) return b.shadow.masterFaction;
      return "good"; /* 未變身預言家查金水 */
    }
    if (p.role === "復仇者") {
      if (shadowPair(g)) return "third";
      return b.revengeFaction || null;
    }
    if (WOLF_ROLES.indexOf(p.role) !== -1) return "wolf";
    if (["聖僧", "聖徒", "神父", "舞者"].indexOf(p.role) !== -1) return "good";
    return null;
  }
  function eff(g, p) {
    var o = overrideFaction(g, p);
    if (o) return o;
    if (H.eff) { var r = H.eff(g, p); if (r === "wolf" || r === "good" || r === "third") return r; }
    if (g.loverThird && g.lovers && g.lovers.indexOf(p.seat) !== -1) return "third";
    if (p.role === "混子" && g.hybridModel) {
      var m = P(g, g.hybridModel);
      if (m) return eff(g, m) === "wolf" ? "wolf" : "good";
    }
    return p.faction === "wolf" ? "wolf" : (p.faction === "third" ? "third" : "good");
  }
  function note(g, ctx, text) {
    if (ctx && ctx.notes) ctx.notes.push(text);
    B(g).notes.push(text);
  }
  function privateNote(g, seat, text) {
    var b = B(g);
    if (!b.privateNotes[seat]) b.privateNotes[seat] = [];
    b.privateNotes[seat].push(text);
  }
  function protect(ctx, seat) {
    if (ctx && seat && ctx.protect && ctx.protect.indexOf(seat) === -1) ctx.protect.push(seat);
  }
  function extraKill(ctx, seat, reason, opts) {
    if (!ctx || !seat) return;
    if (!ctx.extraKills) ctx.extraKills = [];
    var e = { seat: seat, reason: reason };
    if (opts) for (var k in opts) e[k] = opts[k];
    ctx.extraKills.push(e);
  }
  function die(g, seat, reason, rnd) {
    if (H.die) return H.die(g, seat, reason, rnd);
    var p = P(g, seat);
    if (p && p.alive) { p.alive = false; p.deathReason = reason; return [seat]; }
    return [];
  }
  function choice(ch, role, key) {
    if (!ch || !ch.s33) return undefined;
    var roles = role === "夜魔" || role === "夜魘" ? ["夜魔", "夜魘"] : [role];
    for (var i = 0; i < roles.length; i++) {
      if (ch.s33[roles[i]] && ch.s33[roles[i]][key] !== undefined) return ch.s33[roles[i]][key];
    }
    return undefined;
  }
  function asArray(v) {
    if (v === undefined || v === null || v === 0 || v === "empty") return [];
    return Array.isArray(v) ? v.slice() : [v];
  }
  function asSeat(v) { var a = asArray(v); return a.length ? +a[0] : 0; }
  function setChoice(c, role, key, value) {
    if (!c.s33) c.s33 = {};
    if (!c.s33[role]) c.s33[role] = {};
    c.s33[role][key] = value;
  }
  function validAlive(g, seats, exclude) {
    var seen = {}, out = [];
    (seats || []).forEach(function (s) {
      s = +s;
      if (s && !seen[s] && P(g, s) && P(g, s).alive && (!exclude || exclude.indexOf(s) === -1)) {
        seen[s] = 1; out.push(s);
      }
    });
    return out;
  }
  /* 補足 must-pick：先用已揀（未用過優先），唔夠就隨機未用過，再唔夠先重用 */
  function fillPick(g, chosen, count, usedMap, exclude, rnd) {
    var out = validAlive(g, chosen, exclude).filter(function (s) { return !usedMap[s]; });
    if (out.length > count) out = out.slice(0, count);
    if (out.length < count) {
      var pool = shuffle(aliveSeats(g).filter(function (s) {
        return out.indexOf(s) === -1 && !usedMap[s] && (!exclude || exclude.indexOf(s) === -1);
      }), rnd);
      while (out.length < count && pool.length) out.push(pool.shift());
    }
    if (out.length < count) {
      var pool2 = shuffle(aliveSeats(g).filter(function (s) {
        return out.indexOf(s) === -1 && (!exclude || exclude.indexOf(s) === -1);
      }), rnd);
      while (out.length < count && pool2.length) out.push(pool2.shift());
    }
    return out;
  }
  function nearest(g, fromSeat, dir, pred) {
    var n = g.players.length;
    for (var d = 1; d < n; d++) {
      var s = dir === "逆序" ? ((fromSeat - 1 - d) % n + n) % n + 1 : ((fromSeat - 1 + d) % n) + 1;
      var p = P(g, s);
      if (p && p.alive && pred(p)) return s;
    }
    return 0;
  }
  function isVillager(p) { return p.role === "平民"; }
  function step(key, title, prompt, count, extra) {
    var s = { key: key, title: title, prompt: prompt, count: count, min: count,
      allowSelf: false, forbidden: [], options: null, optional: false, info: "", infoOnly: false };
    if (extra) for (var k in extra) s[k] = extra[k];
    return s;
  }
  function infoStep(title, info) {
    return step("info", title, info, 0, { min: 0, optional: true, info: info, infoOnly: true });
  }
  function meSeat(me) { return typeof me === "number" ? me : (me && me.seat); }
  function syncKnife(g) {
    var b = B(g), ku = g.s33.knifeUnlocked;
    var daughter = anyByRole(g, "狼女"); if (daughter) ku[daughter.seat] = true;
    var trick = anyByRole(g, "詭術師"); if (trick) ku[trick.seat] = true;
    var demon = anyDemon(g);
    if (demon) ku[demon.seat] = g.day <= 1; /* 首夜跟小狼落刀，第二晚起附身 */
    var father = anyByRole(g, "狼父");
    if (father) {
      if (b.fatherDevourNight && g.day >= b.fatherDevourNight) { b.fatherJoined = true; ku[father.seat] = true; }
      else if (!b.fatherJoined) ku[father.seat] = false;
    }
    var vampire = anyByRole(g, "吸血鬼"); if (vampire) ku[vampire.seat] = false;
    var mask = anyByRole(g, "假面"); if (mask) ku[mask.seat] = false;
    var shadow = anyByRole(g, "影子");
    if (shadow && b.shadow.inherited && WOLF_ROLES.indexOf(b.shadow.masterRole) !== -1) ku[shadow.seat] = true;
  }
  function init(g) { B(g); syncKnife(g); }

  /* ---------- 死亡選擇（狼女 / 聖徒方向、復仇者刺殺） ---------- */
  function directionTarget(g, type, seat, dir) {
    var b = B(g);
    if (type === "daughter-direction") return nearest(g, seat, dir, isVillager);
    if (type === "saint-direction") {
      if (b.saintShielded) return nearest(g, seat, dir, function (p) { return eff(g, p) === "wolf"; });
      return nearest(g, seat, dir, function (p) { return eff(g, p) === "wolf" || isVillager(p); });
    }
    return 0;
  }
  function directionDeath(g, type, seat, reason, queue, rnd) {
    var p = P(g, seat);
    if (p && p.isMe) {
      var pc = { type: type, seat: seat,
        title: type === "daughter-direction" ? "狼女 · 帶走" : "聖徒 · 帶走",
        prompt: type === "daughter-direction" ? "揀正序或逆序，帶走最近嘅平民。"
          : "揀正序或逆序，帶走最近嘅狼人或平民。",
        options: [{ label: "正序", value: "正序" }, { label: "逆序", value: "逆序" }] };
      g.s33.pendingChoice = pc;
      B(g).pendingChoiceCopy = pc; /* day.html 會先清空 pendingChoice 先 call resolveChoice */
      return;
    }
    var dirs = shuffle(["正序", "逆序"], rnd || Math.random);
    /* 聖徒 bot：邊邊有狼揀邊邊；狼女隨機 */
    if (type === "saint-direction") {
      var wolfDir = dirs.filter(function (d) {
        var t = directionTarget(g, type, seat, d);
        return t && eff(g, P(g, t)) === "wolf";
      });
      if (wolfDir.length) dirs = wolfDir;
    }
    var target = directionTarget(g, type, seat, dirs[0]);
    if (target) queue.push({ seat: target, reason: reason, bypassProtect: true });
  }
  function resolveChoice(g, target, rnd) {
    rnd = rnd || Math.random;
    var b = B(g);
    var pc = g.s33.pendingChoice || b.pendingChoiceCopy;
    if (!pc) return null;
    g.s33.pendingChoice = null;
    b.pendingChoiceCopy = null;
    if (pc.type === "daughter-direction" || pc.type === "saint-direction") {
      var reason = pc.type === "daughter-direction" ? "狼女帶走" : "聖徒帶走";
      var seat = (target === "正序" || target === "逆序")
        ? directionTarget(g, pc.type, pc.seat, target) : +target;
      if (!seat || !P(g, seat) || !P(g, seat).alive) return { target: 0, deaths: [] };
      return { target: seat, deaths: die(g, seat, reason, rnd) || [seat] };
    }
    if (pc.type === "revenge-assassinate") {
      return revengeAssassinate(g, pc.seat, +target, rnd, null);
    }
    return null;
  }
  function revengeAssassinate(g, revengeSeat, target, rnd, queue) {
    var b = B(g);
    b.revengeUsed = true;
    if (!target || !P(g, target) || !P(g, target).alive) return { target: 0, deaths: [] };
    var tp = P(g, target);
    if (tp.role === "影子" && !b.shadow.inherited && !shadowPair(g)) {
      b.revengeSoloWin = true;
      g.winner = "revenge";
      return { target: target, deaths: [], winner: "revenge" };
    }
    var hit = shadowPair(g)
      ? [revengeSeat, anyByRole(g, "影子").seat].indexOf(target) === -1
      : eff(g, tp) !== b.revengeFaction && eff(g, tp) !== "third";
    if (!hit) { privateNote(g, revengeSeat, "刺殺落空：" + target + "號唔係對立陣營"); return { target: target, deaths: [] }; }
    if (queue) { queue.push({ seat: target, reason: "刺殺", bypassProtect: true }); return { target: target, deaths: [target] }; }
    return { target: target, deaths: die(g, target, "刺殺", rnd) || [target] };
  }

  /* ================= 21/22 狼父 / 狼女 ================= */
  var fatherHandler = {
    init: init,
    faction: function (g, p) { return p && p.role === "狼父" ? "wolf" : null; },
    bot: function (g, c, rnd) {
      var b = B(g); syncKnife(g);
      var father = byRole(g, "狼父"); if (!father) return;
      var daughter = anyByRole(g, "狼女");
      if (b.fatherDevourNight && g.day === b.fatherDevourNight) {
        var pool = aliveSeats(g).filter(function (s) { return s !== father.seat && eff(g, P(g, s)) !== "wolf"; });
        if (pool.length) setChoice(c, "狼父", "devour", pick(pool, rnd));
      } else if (!b.fatherJoined && daughter && daughter.alive) {
        setChoice(c, "狼父", "gaze",
          fillPick(g, [], 2, b.gazeUsed, [father.seat, daughter.seat], rnd));
      }
    },
    pre: function (g, ch, rnd, ctx) {
      var b = B(g); syncKnife(g);
      var father = byRole(g, "狼父"); if (!father) return;
      var daughter = anyByRole(g, "狼女");
      if (b.fatherDevourNight && g.day === b.fatherDevourNight) {
        var devour = asSeat(choice(ch, "狼父", "devour"));
        if (!devour || !P(g, devour) || !P(g, devour).alive || devour === father.seat) {
          var pool = aliveSeats(g).filter(function (s) { return s !== father.seat && eff(g, P(g, s)) !== "wolf"; });
          devour = pool.length ? pick(pool, rnd) : 0;
        }
        if (devour) { extraKill(ctx, devour, "噬殺"); note(g, ctx, "狼父噬殺 " + devour + "號，加入狼隊"); }
        return;
      }
      if (b.fatherJoined || !daughter || !daughter.alive) return;
      var gaze = fillPick(g, asArray(choice(ch, "狼父", "gaze")), 2, b.gazeUsed,
        [father.seat, daughter.seat], rnd);
      b.gaze = gaze; b.gazeDay = g.day; b.gazeHolder = "狼父";
      gaze.forEach(function (s) { b.gazeUsed[s] = true; });
      privateNote(g, father.seat, "凝視：" + gaze.join("、") + "號（狼女喺 " + daughter.seat + "號）");
    },
    exileResult: function (g, tally) {
      var b = B(g);
      if (tally && tally.exiled && b.gaze.indexOf(tally.exiled) !== -1) {
        var other = b.gaze[0] === tally.exiled ? b.gaze[1] : b.gaze[0];
        if (other && P(g, other) && P(g, other).alive) tally.linkedExile = other;
      }
    },
    afterDeath: function (g, seat, reason, queue, rnd) {
      var b = B(g);
      var daughter = anyByRole(g, "狼女"), father = anyByRole(g, "狼父");
      if (daughter && seat === daughter.seat && father && father.alive && !b.fatherDevourNight) {
        b.fatherDevourNight = g.day + 1;
      }
      if (reason === "放逐" && b.gaze.indexOf(seat) !== -1 && b.gazeLinkDay !== g.day) {
        var other = b.gaze[0] === seat ? b.gaze[1] : b.gaze[0];
        if (other && P(g, other) && P(g, other).alive) {
          b.gazeLinkDay = g.day;
          queue.push({ seat: other, reason: "放逐" });
        }
      }
    },
    mySteps: function (g, me) {
      var b = B(g); syncKnife(g);
      var father = byRole(g, "狼父");
      if (!father || meSeat(me) !== father.seat) return null;
      var daughter = anyByRole(g, "狼女");
      var steps = [infoStep("狼父", "你唔喺狼隊、唔可以自爆。狼女喺 " +
        (daughter ? daughter.seat + "號" : "？") + "。")];
      if (b.fatherDevourNight && g.day === b.fatherDevourNight) {
        steps.push(step("devour", "噬殺", "狼女已死，揀 1 人噬殺，之後加入狼隊", 1));
      } else if (!b.fatherJoined && daughter && daughter.alive) {
        steps.push(step("gaze", "凝視", "揀 2 個未凝視過嘅玩家；其中一人被放逐，另一人一齊被放逐", 2,
          { forbidden: Object.keys(b.gazeUsed).map(Number).concat([daughter.seat]) }));
      }
      return steps;
    }
  };
  var daughterHandler = {
    init: init,
    faction: function (g, p) { return p && p.role === "狼女" ? "wolf" : null; },
    bot: function (g, c, rnd) {
      var b = B(g); syncKnife(g);
      var daughter = byRole(g, "狼女"); if (!daughter) return;
      if (b.daughterGazeNight && g.day >= b.daughterGazeNight) {
        var father = anyByRole(g, "狼父");
        setChoice(c, "狼女", "gaze",
          fillPick(g, [], 2, b.gazeUsed, [daughter.seat, father ? father.seat : 0], rnd));
      }
    },
    pre: function (g, ch, rnd, ctx) {
      var b = B(g); syncKnife(g);
      var daughter = byRole(g, "狼女"); if (!daughter) return;
      if (!b.daughterGazeNight || g.day < b.daughterGazeNight) return;
      var father = anyByRole(g, "狼父");
      var gaze = fillPick(g, asArray(choice(ch, "狼女", "gaze")), 2, b.gazeUsed,
        [daughter.seat, father ? father.seat : 0], rnd);
      b.gaze = gaze; b.gazeDay = g.day; b.gazeHolder = "狼女";
      gaze.forEach(function (s) { b.gazeUsed[s] = true; });
      privateNote(g, daughter.seat, "繼承凝視：" + gaze.join("、") + "號");
    },
    afterDeath: function (g, seat, reason, queue, rnd) {
      var b = B(g);
      var father = anyByRole(g, "狼父"), daughter = anyByRole(g, "狼女");
      if (father && seat === father.seat && daughter && daughter.alive && !b.daughterGazeNight) {
        b.daughterGazeNight = g.day + 1;
        b.gazeUsed = {}; /* 繼承凝視重置 */
        b.gaze = [];
      }
      if (daughter && seat === daughter.seat && reason !== "毒殺") {
        directionDeath(g, "daughter-direction", seat, "狼女帶走", queue, rnd);
      }
    },
    mySteps: function (g, me) {
      var b = B(g); syncKnife(g);
      var daughter = byRole(g, "狼女");
      if (!daughter || meSeat(me) !== daughter.seat) return null;
      var father = anyByRole(g, "狼父");
      var steps = [infoStep("狼女", "你喺狼隊，唔可以自爆、唔可以自刀。狼父喺 " +
        (father ? father.seat + "號" : "？") + "。死亡（非毒殺）揀正/逆序帶走最近平民。")];
      if (b.daughterGazeNight && g.day >= b.daughterGazeNight) {
        steps.push(step("gaze", "凝視（繼承）", "揀 2 個未凝視過嘅玩家；一人被放逐另一人一齊被放逐", 2,
          { forbidden: Object.keys(b.gazeUsed).map(Number) }));
      }
      return steps;
    }
  };

  /* ================= 23/24 聖僧 / 聖徒 ================= */
  var monkHandler = {
    init: init,
    faction: function (g, p) { return p && p.role === "聖僧" ? "good" : null; },
    bot: function (g, c, rnd) {
      var b = B(g);
      var monk = byRole(g, "聖僧"); if (!monk) return;
      if (g.day <= 2) {
        var pool = shuffle(aliveSeats(g).filter(function (s) { return eff(g, P(g, s)) === "good"; }), rnd);
        if (pool.length < 3) pool = pool.concat(shuffle(aliveSeats(g).filter(function (s) { return pool.indexOf(s) === -1; }), rnd));
        setChoice(c, "聖僧", "shield", pool.slice(0, 3)); /* 第 3 個係聖徒救贖時擴充位 */
      }
      if (g.day >= 2) {
        var wolves = aliveSeats(g).filter(function (s) {
          return eff(g, P(g, s)) === "wolf" && s !== b.monkSanctionLast; });
        var anyPool = aliveSeats(g).filter(function (s) { return s !== monk.seat && s !== b.monkSanctionLast; });
        var t = wolves.length ? pick(wolves, rnd) : (anyPool.length ? pick(anyPool, rnd) : 0);
        if (t) setChoice(c, "聖僧", "sanction", t);
      }
    },
    pre: function (g, ch, rnd, ctx) {
      var b = B(g);
      var monk = byRole(g, "聖僧");
      /* 聖裁免疫：昨晚聖裁目標被放逐，投佢嘅人今晚免狼刀 */
      if (g.day === b.sanctionImmuneNight) {
        b.sanctionImmune.forEach(function (s) { if (P(g, s) && P(g, s).alive) protect(ctx, s); });
        if (b.sanctionImmune.length) note(g, ctx, "聖裁庇護：" + b.sanctionImmune.join("、") + "號今晚免狼刀");
      }
      if (!monk) return;
      if (g.day <= 2) {
        var saint = anyByRole(g, "聖徒");
        var redeem = asSeat(choice(ch, "聖徒", "redeem"));
        var limit = (saint && redeem === monk.seat) ? 3 : 2;
        var shield = validAlive(g, asArray(choice(ch, "聖僧", "shield"))).slice(0, limit);
        b.monkShield = shield;
        shield.forEach(function (s) { protect(ctx, s); });
        if (saint && shield.indexOf(saint.seat) !== -1) b.saintShielded = true;
        /* 奶穿：聖盾 + 女巫救同一刀口 → 保護失效，照死 */
        var victim = ch.wolfVictim || 0;
        if (ch.witchSave && victim && shield.indexOf(victim) !== -1) {
          ctx.protect = (ctx.protect || []).filter(function (s) { return s !== victim; });
          ch.witchSave = false;
          g.witchSaveUsed = true;
          if (!ctx.milkThrough) ctx.milkThrough = [];
          ctx.milkThrough.push(victim);
          note(g, ctx, "聖盾同女巫救藥撞埋，奶穿！" + victim + "號照死");
        }
      }
      if (g.day >= 2) {
        var sanction = asSeat(choice(ch, "聖僧", "sanction"));
        if (sanction && sanction !== b.monkSanctionLast && P(g, sanction) && P(g, sanction).alive) {
          b.sanctionTarget = sanction; b.sanctionDay = g.day; b.monkSanctionLast = sanction;
          privateNote(g, monk.seat, "聖裁：" + sanction + "號");
        } else { b.sanctionTarget = 0; }
      }
    },
    exileResult: function (g, tally) {
      var b = B(g);
      if (tally && tally.exiled && b.sanctionTarget && tally.exiled === b.sanctionTarget &&
          b.sanctionDay === g.day) {
        var voters = ((tally.voters && tally.voters[tally.exiled]) || [])
          .filter(function (v) { return typeof v === "number"; });
        b.sanctionImmune = voters;
        b.sanctionImmuneNight = g.day + 1;
      }
    },
    mySteps: function (g, me) {
      var b = B(g);
      var monk = byRole(g, "聖僧");
      if (!monk || meSeat(me) !== monk.seat) return null;
      var steps = [];
      if (g.day <= 2) steps.push(step("shield", "聖盾",
        "揀 2 人守護（可揀第 3 人做後備：聖徒今晚救贖你先擴充到 3 人）。同女巫救同一人會奶穿", 3,
        { min: 2, allowSelf: true }));
      if (g.day >= 2) steps.push(step("sanction", "聖裁",
        "揀 1 人（唔可以連續兩晚同一人）；佢今日被放逐，投佢嘅人明晚免狼刀", 1,
        { forbidden: b.monkSanctionLast ? [b.monkSanctionLast] : [] }));
      return steps.length ? steps : null;
    }
  };
  var saintHandler = {
    init: init,
    faction: function (g, p) { return p && p.role === "聖徒" ? "good" : null; },
    bot: function (g, c, rnd) {
      var b = B(g);
      var saint = byRole(g, "聖徒"); if (!saint) return;
      /* 救贖好人會代替死亡，bot 傾向揀狼保命 */
      var wolves = aliveSeats(g).filter(function (s) {
        return eff(g, P(g, s)) === "wolf" && s !== b.saintLast; });
      var pool = aliveSeats(g).filter(function (s) { return s !== saint.seat && s !== b.saintLast; });
      var t = wolves.length ? pick(wolves, rnd) : (pool.length ? pick(pool, rnd) : 0);
      if (t) setChoice(c, "聖徒", "redeem", t);
    },
    pre: function (g, ch, rnd, ctx) {
      var b = B(g);
      var saint = byRole(g, "聖徒"); if (!saint) return;
      var target = asSeat(choice(ch, "聖徒", "redeem"));
      if (!target || target === saint.seat || target === b.saintLast ||
          !P(g, target) || !P(g, target).alive) return;
      b.saintLast = target;
      privateNote(g, saint.seat, "救贖：" + target + "號");
      if (eff(g, P(g, target)) === "good") {
        extraKill(ctx, saint.seat, "救贖代替", { bypassProtect: true });
        note(g, ctx, "聖徒救贖好人，代替死亡");
      }
    },
    afterDeath: function (g, seat, reason, queue, rnd) {
      var saint = anyByRole(g, "聖徒");
      if (saint && seat === saint.seat) {
        directionDeath(g, "saint-direction", seat, "聖徒帶走", queue, rnd);
      }
    },
    mySteps: function (g, me) {
      var b = B(g);
      var saint = byRole(g, "聖徒");
      if (!saint || meSeat(me) !== saint.seat) return null;
      return [step("redeem", "救贖",
        "揀 1 人（唔可以連續兩晚同一人）。警告：目標係好人陣營，你會代替佢死亡", 1,
        { forbidden: b.saintLast ? [b.saintLast] : [] })];
    }
  };

  /* ================= 25/26/27 夜魔 / 吸血鬼 / 神父 ================= */
  var priestHandler = {
    init: init,
    faction: function (g, p) { return p && p.role === "神父" ? "good" : null; },
    bot: function (g, c, rnd) {
      var b = B(g);
      var priest = byRole(g, "神父"); if (!priest || g.day < 2 || b.priestLost) return;
      var dark = aliveP(g).filter(function (p) {
        return (p.role === "夜魔" || p.role === "夜魘" || p.role === "吸血鬼") && p.seat !== b.priestLast;
      }).map(function (p) { return p.seat; });
      var pool = aliveSeats(g).filter(function (s) { return s !== priest.seat && s !== b.priestLast; });
      var t = (dark.length && rnd() < 0.6) ? pick(dark, rnd) : (pool.length ? pick(pool, rnd) : 0);
      if (t) setChoice(c, "神父", "holy", t);
    },
    pre: function (g, ch, rnd, ctx) {
      var b = B(g);
      var priest = byRole(g, "神父");
      if (priest) {
        if (!ctx.poisonImmune) ctx.poisonImmune = [];
        if (ctx.poisonImmune.indexOf(priest.seat) === -1) ctx.poisonImmune.push(priest.seat);
      }
      if (!priest || g.day < 2 || b.priestLost) return;
      var target = asSeat(choice(ch, "神父", "holy"));
      if (!target || target === priest.seat || target === b.priestLast ||
          !P(g, target) || !P(g, target).alive) return;
      b.priestLast = target;
      var tp = P(g, target);
      if (tp.role === "夜魔" || tp.role === "夜魘" || tp.role === "吸血鬼") {
        extraKill(ctx, target, "聖光", { bypassProtect: true });
        b.priestLost = true;
        note(g, ctx, "神父聖光照殺 " + target + "號，之後失去聖光");
      } else if (eff(g, tp) === "good" || tp.role === "狼人") {
        if (b.possessed === target) {
          b.possessed = 0;
          note(g, ctx, "神父聖光解除 " + target + "號附身");
        }
        privateNote(g, priest.seat, "聖光：" + target + "號（好人/小狼）");
      }
    },
    kill: function (g, seat, reason) {
      var priest = anyByRole(g, "神父");
      if (priest && seat === priest.seat && reason === "毒殺") return false;
    },
    mySteps: function (g, me) {
      var b = B(g);
      var priest = byRole(g, "神父");
      if (!priest || meSeat(me) !== priest.seat) return null;
      var steps = [infoStep("神父", "你免疫毒藥。" + (b.priestLost ? "聖光已失去。" : ""))];
      if (g.day >= 2 && !b.priestLost) {
        steps.push(step("holy", "聖光",
          "揀 1 人（唔揀自己、唔連續同一人）：照中夜魔/吸血鬼即殺但失去聖光；照中好人/小狼解除附身", 1,
          { forbidden: b.priestLast ? [b.priestLast] : [] }));
      }
      return steps;
    }
  };
  /* 夜魘唔喺 core 隱狼名單：第二晚起如果只剩夜魔（+隱狼）有刀，空刀 */
  function clearDemonSoloKnife(g, ch) {
    var demon = demonP(g);
    if (!demon || g.day < 2 || !ch.wolfVictim) return;
    var hidden = ["狼父", "吸血鬼", "假面", "大機", "小機", "覺醒機械狼", "白女巫", "壞女巫", "秦始皇"];
    var others = aliveP(g).filter(function (p) {
      return p.seat !== demon.seat && eff(g, p) === "wolf" && p.role !== "石像鬼" &&
        (hidden.indexOf(p.role) === -1 || g.s33.knifeUnlocked[p.seat]);
    });
    if (!others.length) ch.wolfVictim = 0;
  }
  var demonHandler = {
    init: init,
    faction: function (g, p) { return p && (p.role === "夜魔" || p.role === "夜魘") ? "wolf" : null; },
    bot: function (g, c, rnd) {
      var b = B(g); syncKnife(g);
      var demon = demonP(g); if (!demon || g.day < 2) return;
      var pool = aliveSeats(g).filter(function (s) { return !b.possessedUsed[s]; });
      if (!pool.length) pool = aliveSeats(g);
      var gods = pool.filter(function (s) { return eff(g, P(g, s)) === "good" && P(g, s).role !== "平民"; });
      setChoice(c, demon.role, "possess", pick(gods.length ? gods : pool, rnd));
      clearDemonSoloKnife(g, c);
    },
    pre: function (g, ch, rnd, ctx) {
      var b = B(g); syncKnife(g);
      var demon = demonP(g);
      clearDemonSoloKnife(g, ch);
      b.possessReflect = [];
      if (!demon || g.day < 2) { b.possessed = 0; return; }
      var target = asSeat(choice(ch, demon.role, "possess"));
      if (!target || !P(g, target) || !P(g, target).alive || b.possessedUsed[target]) {
        var pool = aliveSeats(g).filter(function (s) { return !b.possessedUsed[s]; });
        target = pool.length ? pick(pool, rnd) : demon.seat;
      }
      b.possessed = target;
      b.possessedUsed[target] = true;
      privateNote(g, demon.seat, "附身：" + target + "號");
      /* 神父聖光照中附身者（好人/小狼）→ 附身解除，唔反噬 */
      var priest = byRole(g, "神父");
      var holy = priest && !b.priestLost ? asSeat(choice(ch, "神父", "holy")) : 0;
      if (holy === target && (eff(g, P(g, target)) === "good" || P(g, target).role === "狼人")) {
        b.possessed = 0;
        return;
      }
      var guard = byRole(g, "守衛");
      if (guard && ch.guardProtect === target) {
        ch.guardProtect = 0;
        b.possessReflect.push(guard.seat);
        note(g, ctx, "守衛守護附身者，技能失效");
      }
      var witch = byRole(g, "女巫");
      if (witch && ch.witchPoison === target) {
        ch.witchPoison = 0;
        g.witchPoisonUsed = true;
        b.possessReflect.push(witch.seat);
        note(g, ctx, "女巫毒附身者，技能失效");
      }
    },
    post: function (g, ch, res, rnd, ctx) {
      var b = B(g);
      var reflect = b.possessReflect.slice();
      b.possessReflect = [];
      reflect.forEach(function (seat) {
        if (P(g, seat) && P(g, seat).alive) {
          note(g, ctx, seat + "號技能落喺附身者身上，反噬死亡");
          die(g, seat, "附身反噬", rnd);
        }
      });
    },
    afterDeath: function (g, seat) {
      var b = B(g), demon = anyDemon(g);
      if (demon && seat === demon.seat) b.possessed = 0;
    },
    mySteps: function (g, me) {
      var b = B(g); syncKnife(g);
      var demon = demonP(g);
      if (!demon || meSeat(me) !== demon.seat) return null;
      if (g.day <= 1) return [infoStep("夜魔", "首夜跟小狼一齊落刀，唔可以自爆。第二晚起每晚附身 1 人。")];
      return [step("possess", "附身",
        "揀 1 個未附身過嘅玩家（包括自己）；守衛/女巫技能落喺佢身上會失效並死亡", 1,
        { allowSelf: true, forbidden: Object.keys(b.possessedUsed).map(Number) })];
    }
  };
  var vampireHandler = {
    init: init,
    faction: function (g, p) { return p && p.role === "吸血鬼" ? "wolf" : null; },
    bot: function (g) { B(g); syncKnife(g); },
    pre: function (g) { B(g); syncKnife(g); },
    kill: function (g, seat, reason) {
      var b = B(g);
      var vampire = anyByRole(g, "吸血鬼");
      if (!vampire || seat !== vampire.seat) return;
      if (reason === "聖光") { b.vampireLives = 0; return; } /* 聖光無視兩條命 */
      if (b.vampireLives > 1) {
        b.vampireLives -= 1;
        privateNote(g, seat, "吸血鬼失去一條命，剩 " + b.vampireLives + " 條（唔公布）");
        return false;
      }
      b.vampireLives = 0;
    },
    mySteps: function (g, me) {
      var b = B(g); syncKnife(g);
      var vampire = byRole(g, "吸血鬼");
      if (!vampire || meSeat(me) !== vampire.seat) return null;
      return [infoStep("吸血鬼", "你唔喺狼隊、唔可以自爆。你有 " + b.vampireLives +
        " 條命；第一次死亡只扣一條命唔公布，神父聖光可以直接殺死你。")];
    }
  };

  /* ================= 28/29 假面 / 舞者 ================= */
  var dancerHandler = {
    init: init,
    faction: function (g, p) { return p && p.role === "舞者" ? "good" : null; },
    bot: function (g, c, rnd) {
      var b = B(g);
      var dancer = byRole(g, "舞者"); if (!dancer || g.day < 2) return;
      var pool = aliveSeats(g).filter(function (s) { return !b.danceUsed[s]; });
      var wolves = shuffle(pool.filter(function (s) { return eff(g, P(g, s)) === "wolf"; }), rnd);
      var goods = shuffle(pool.filter(function (s) { return eff(g, P(g, s)) !== "wolf"; }), rnd);
      var chosen = [];
      if (rnd() < 0.4 && pool.indexOf(dancer.seat) !== -1) chosen.push(dancer.seat);
      while (chosen.length < 3 && wolves.length && chosen.length < 2) chosen.push(wolves.shift());
      while (chosen.length < 3 && goods.length) { var s = goods.shift(); if (chosen.indexOf(s) === -1) chosen.push(s); }
      setChoice(c, "舞者", "pool", fillPick(g, chosen, 3, b.danceUsed, [], rnd));
    },
    pre: function (g, ch, rnd, ctx) {
      var b = B(g);
      var dancer = byRole(g, "舞者");
      if (dancer) {
        if (!ctx.poisonImmune) ctx.poisonImmune = [];
        if (ctx.poisonImmune.indexOf(dancer.seat) === -1) ctx.poisonImmune.push(dancer.seat);
      }
      if (!dancer || g.day < 2) { b.dancePool = []; return; }
      var pool = fillPick(g, asArray(choice(ch, "舞者", "pool")), 3, b.danceUsed, [], rnd);
      b.dancePool = pool;
      pool.forEach(function (s) { b.danceUsed[s] = true; });
      if (pool.indexOf(dancer.seat) !== -1) {
        pool.forEach(function (s) { protect(ctx, s); });
        note(g, ctx, "舞者入舞池，全池今晚免狼刀");
      }
      /* 少數陣營死亡；假面目標喺池入面就翻轉佢嘅池內陣營 */
      var maskTarget = asSeat(choice(ch, "假面", "mask"));
      var counts = { wolf: 0, good: 0, third: 0 }, members = { wolf: [], good: [], third: [] };
      pool.forEach(function (s) {
        var f = eff(g, P(g, s));
        if (s === maskTarget && (f === "wolf" || f === "good")) f = f === "wolf" ? "good" : "wolf";
        counts[f]++; members[f].push(s);
      });
      var present = ["wolf", "good", "third"].filter(function (f) { return counts[f] > 0; });
      if (present.length > 1) {
        var min = Math.min.apply(null, present.map(function (f) { return counts[f]; }));
        var max = Math.max.apply(null, present.map(function (f) { return counts[f]; }));
        if (min < max) {
          present.filter(function (f) { return counts[f] === min; }).forEach(function (f) {
            members[f].forEach(function (s) {
              extraKill(ctx, s, "舞池少數", { bypassProtect: true });
              note(g, ctx, s + "號係舞池少數陣營，死亡");
            });
          });
        }
      }
    },
    kill: function (g, seat, reason) {
      var dancer = anyByRole(g, "舞者");
      if (dancer && seat === dancer.seat && reason === "毒殺") return false;
    },
    mySteps: function (g, me) {
      var b = B(g);
      var dancer = byRole(g, "舞者");
      if (!dancer || meSeat(me) !== dancer.seat || g.day < 2) return null;
      return [step("pool", "舞池",
        "揀 3 個未入過舞池嘅玩家（可揀自己：全池免狼刀）；池入面少數陣營死亡，平手無人死", 3,
        { allowSelf: true, forbidden: Object.keys(b.danceUsed).map(Number) })];
    }
  };
  var maskHandler = {
    init: init,
    faction: function (g, p) { return p && p.role === "假面" ? "wolf" : null; },
    bot: function (g, c, rnd) {
      var b = B(g); syncKnife(g);
      var mask = byRole(g, "假面"); if (!mask || g.day < 2) return;
      var checkPool = aliveSeats(g).filter(function (s) { return s !== b.maskCheckLast; });
      if (checkPool.length) setChoice(c, "假面", "check", pick(checkPool, rnd));
      var pool = asArray(choice(c, "舞者", "pool"));
      var givePool = aliveSeats(g).filter(function (s) { return s !== b.maskGiveLast; });
      var target = 0;
      if (pool.length === 3) {
        /* 翻轉一個好人令好人變少數死，或翻轉狼令狼變多數 */
        var goodInPool = pool.filter(function (s) {
          return eff(g, P(g, s)) === "good" && s !== b.maskGiveLast; });
        var wolfInPool = pool.filter(function (s) {
          return eff(g, P(g, s)) === "wolf" && s !== b.maskGiveLast; });
        if (goodInPool.length === 2 && wolfInPool.length === 1) target = pick(goodInPool, rnd);
        else if (wolfInPool.length === 2 && goodInPool.length === 1) target = pick(wolfInPool, rnd);
        else if (goodInPool.length) target = pick(goodInPool, rnd);
      }
      if (!target && givePool.length) target = pick(givePool, rnd);
      if (target) setChoice(c, "假面", "mask", target);
    },
    pre: function (g, ch, rnd, ctx) {
      var b = B(g); syncKnife(g);
      var mask = byRole(g, "假面");
      if (mask) {
        if (!ctx.poisonImmune) ctx.poisonImmune = [];
        if (ctx.poisonImmune.indexOf(mask.seat) === -1) ctx.poisonImmune.push(mask.seat);
      }
      if (!mask || g.day < 2) return;
      var check = asSeat(choice(ch, "假面", "check"));
      if (check && check !== b.maskCheckLast && P(g, check)) {
        b.maskCheckLast = check;
        b.maskCheckResult = b.dancePool.indexOf(check) !== -1;
        privateNote(g, mask.seat, "查探：" + check + "號" + (b.maskCheckResult ? "喺今晚舞池" : "唔喺今晚舞池"));
      }
      var give = asSeat(choice(ch, "假面", "mask"));
      if (give && give !== b.maskGiveLast && P(g, give) && P(g, give).alive) {
        b.maskGiveLast = give;
        b.maskTarget = give;
        privateNote(g, mask.seat, "俾假面：" + give + "號，翻轉佢今晚舞池陣營");
      } else b.maskTarget = 0;
    },
    kill: function (g, seat, reason) {
      var mask = anyByRole(g, "假面");
      if (mask && seat === mask.seat && reason === "毒殺") return false;
    },
    mySteps: function (g, me) {
      var b = B(g); syncKnife(g);
      var mask = byRole(g, "假面");
      if (!mask || meSeat(me) !== mask.seat || g.day < 2) return null;
      return [
        step("check", "查探舞池", "先揀 1 人查佢今晚係咪喺舞池（唔可以連續兩晚同一人）", 1,
          { allowSelf: true, forbidden: b.maskCheckLast ? [b.maskCheckLast] : [] }),
        step("mask", "俾假面", "再揀 1 人俾假面，翻轉佢今晚舞池陣營（唔可以連續兩晚同一人）", 1,
          { allowSelf: true, forbidden: b.maskGiveLast ? [b.maskGiveLast] : [] })
      ];
    }
  };

  /* ================= 30 詭術師 ================= */
  var tricksterHandler = {
    init: init,
    faction: function (g, p) { return p && p.role === "詭術師" ? "wolf" : null; },
    bot: function (g, c, rnd) {
      var b = B(g); syncKnife(g);
      var trick = byRole(g, "詭術師"); if (!trick) return;
      if (!b.trickEmptyLast && rnd() < 0.22) { setChoice(c, "詭術師", "swap", []); return; }
      var pool = aliveSeats(g).filter(function (s) { return !b.trickUsed[s]; });
      var wolves = shuffle(pool.filter(function (s) { return eff(g, P(g, s)) === "wolf" && s !== trick.seat; }), rnd);
      var goods = shuffle(pool.filter(function (s) { return eff(g, P(g, s)) !== "wolf"; }), rnd);
      var chosen = [];
      if (wolves.length) chosen.push(wolves[0]);
      if (goods.length) chosen.push(goods[0]);
      var pair = fillPick(g, chosen, 2, b.trickUsed, [], rnd);
      var mag = asArray(c.magicianSwap);
      if (mag.length === 2 && pair.length === 2 &&
          ((mag[0] === pair[0] && mag[1] === pair[1]) || (mag[0] === pair[1] && mag[1] === pair[0]))) {
        var alt = pool.filter(function (s) { return pair.indexOf(s) === -1; });
        if (alt.length) pair[1] = alt[0];
      }
      setChoice(c, "詭術師", "swap", pair);
    },
    pre: function (g, ch, rnd, ctx) {
      var b = B(g); syncKnife(g);
      var trick = byRole(g, "詭術師");
      b.trickSwap = null;
      if (!trick) return;
      var raw = choice(ch, "詭術師", "swap");
      var pair = validAlive(g, asArray(raw)).filter(function (s) { return !b.trickUsed[s]; });
      if (pair.length < 2) {
        if (raw !== undefined && asArray(raw).length === 0 && !b.trickEmptyLast) {
          b.trickEmptyLast = true;
          privateNote(g, trick.seat, "空換");
          return;
        }
        pair = fillPick(g, pair, 2, b.trickUsed, [], rnd);
      }
      pair = pair.slice(0, 2);
      b.trickEmptyLast = false;
      pair.forEach(function (s) { b.trickUsed[s] = true; });
      var mag = asArray(ch.magicianSwap);
      if (mag.length === 2 &&
          ((mag[0] === pair[0] && mag[1] === pair[1]) || (mag[0] === pair[1] && mag[1] === pair[0]))) {
        ch.magicianSwap = null;
        b.trickSwap = null;
        note(g, ctx, "詭術師同魔術師換同一對，兩邊取消");
        return;
      }
      b.trickSwap = pair;
      b.trickSwapDay = g.day;
      privateNote(g, trick.seat, "交換放逐死亡：" + pair[0] + "號 ↔ " + pair[1] + "號");
    },
    post: function (g, ch, res) {
      var b = B(g);
      if (!b.trickSwap) return;
      var deaths = (res && res.deaths) || [];
      var dead = b.trickSwap.some(function (s) {
        return deaths.indexOf(s) !== -1 || !P(g, s) || !P(g, s).alive;
      });
      if (dead) b.trickSwap = null; /* 夜死目標令交換失效 */
    },
    exileResult: function (g, tally, rnd) {
      var b = B(g);
      if (!tally || !tally.exiled || !b.trickSwap || b.trickSwapDay !== g.day) return;
      if (b.trickSwap.indexOf(tally.exiled) === -1) return;
      var other = b.trickSwap[0] === tally.exiled ? b.trickSwap[1] : b.trickSwap[0];
      if (!other || !P(g, other) || !P(g, other).alive) { b.trickSwap = null; return; }
      tally.trickSwappedFrom = tally.exiled;
      tally.exiled = other;
      b.notes.push("詭術師交換放逐死亡：" + tally.trickSwappedFrom + "號 → " + other + "號");
      b.trickSwap = null;
    },
    mySteps: function (g, me) {
      var b = B(g); syncKnife(g);
      var trick = byRole(g, "詭術師");
      if (!trick || meSeat(me) !== trick.seat) return null;
      return [step("swap", "交換放逐死亡",
        "揀 2 個未換過嘅玩家交換放逐死亡座位，或空換（唔可以連續兩晚空換）。之後加入狼隊落刀", 2,
        { min: b.trickEmptyLast ? 2 : 0, optional: !b.trickEmptyLast,
          forbidden: Object.keys(b.trickUsed).map(Number) })];
    }
  };

  /* ================= 31 鬼魅新娘 ================= */
  function brideKnifeUnlocked(g) {
    var b = B(g);
    if (!b.bride.groom) return false;
    var trio = trioSeats(g);
    return !aliveP(g).some(function (p) {
      return eff(g, p) === "wolf" && trio.indexOf(p.seat) === -1;
    });
  }
  function brideKnifeActor(g) {
    var b = B(g), bride = anyByRole(g, "鬼魅新娘");
    if (!bride || !b.bride.groom) return null;
    if (bride.alive) return bride;
    var groom = P(g, b.bride.groom);
    if (groom && groom.alive) return groom;
    var witness = b.bride.witness ? P(g, b.bride.witness) : null;
    return witness && witness.alive ? witness : null;
  }
  var brideHandler = {
    init: init,
    faction: function (g, p) {
      if (!p) return null;
      return trioSeats(g).indexOf(p.seat) !== -1 || p.role === "鬼魅新娘" ? "third" : null;
    },
    win: function (g) {
      var trio = trioSeats(g);
      if (!trio.length) return null;
      var trioAlive = trio.some(function (s) { return P(g, s) && P(g, s).alive; });
      var othersAlive = aliveP(g).some(function (p) { return trio.indexOf(p.seat) === -1; });
      return trioAlive && !othersAlive ? "third" : null;
    },
    bot: function (g, c, rnd) {
      var b = B(g);
      var bride = byRole(g, "鬼魅新娘");
      if (g.day === 1 && bride && !b.bride.groom) {
        var pool = shuffle(aliveSeats(g).filter(function (s) { return s !== bride.seat; }), rnd);
        if (pool.length >= 2) {
          /* Bot 揀人傾向（平衡）：新娘多數揀中非狼做新郎/證婚人，
             狼隊唔好成日被拆走一隻（真人無資訊，純 Bot 調校） */
          var nonWolf = pool.filter(function (x) { return eff(g, P(g, x)) !== "wolf"; });
          var groom = (nonWolf.length && rnd() < 0.78) ? nonWolf[0] : pool[0];
          var rest = pool.filter(function (x) { return x !== groom; });
          var restNonWolf = rest.filter(function (x) { return eff(g, P(g, x)) !== "wolf"; });
          var witness = (restNonWolf.length && rnd() < 0.65) ? restNonWolf[0] : rest[0];
          setChoice(c, "鬼魅新娘", "groom", groom);
          setChoice(c, "鬼魅新娘", "witness", witness);
        }
        return;
      }
      if (brideKnifeUnlocked(g) && rnd() < 0.82) { /* Bot 刀傾向（平衡） */
        var actor = brideKnifeActor(g);
        if (!actor) return;
        var trio = trioSeats(g);
        var targets = aliveSeats(g).filter(function (s) { return trio.indexOf(s) === -1; });
        if (targets.length) {
          /* 三人組協調刀高信任外人；避開跳預言家（多數被守/救） */
          var claimed = (g.claims || []).map(function (x) { return x.seat; });
          var pool = targets.filter(function (x) { return claimed.indexOf(x) === -1; });
          if (!pool.length) pool = targets;
          pool.sort(function (a, b) {
            return ((g.trustScore[b] || 0) + rnd() * 20) -
                   ((g.trustScore[a] || 0) + rnd() * 20); });
          setChoice(c, "鬼魅新娘", "knife", pool[0]);
        }
      }
    },
    pre: function (g, ch, rnd, ctx) {
      var b = B(g);
      var bride = anyByRole(g, "鬼魅新娘");
      if (!bride) return;
      if (g.day === 1 && bride.alive && !b.bride.groom) {
        var groom = asSeat(choice(ch, "鬼魅新娘", "groom"));
        var witness = asSeat(choice(ch, "鬼魅新娘", "witness"));
        var pool = shuffle(aliveSeats(g).filter(function (s) { return s !== bride.seat; }), rnd);
        if (!groom || groom === bride.seat || !P(g, groom) || !P(g, groom).alive) groom = pool[0];
        if (!witness || witness === bride.seat || witness === groom ||
            !P(g, witness) || !P(g, witness).alive) {
          witness = pool.filter(function (s) { return s !== groom; })[0] || 0;
        }
        b.bride.groom = groom; b.bride.witness = witness;
        g.lovers = [bride.seat, groom];
        g.loverThird = true;
        note(g, ctx, "鬼魅新娘婚約：" + bride.seat + "號 ♥ " + groom + "號，證婚人 " + witness + "號（三人第三方屠城）");
        /* B3B 首晚定晒＋通知：新郎知情、證婚人知情侶身份 */
        privateNote(g, bride.seat, "情侶夜聊：" + groom + "號；證婚人 " + witness + "號");
        privateNote(g, groom, "情侶夜聊：新娘 " + bride.seat + "號；證婚人 " + witness + "號；三人第三方屠城");
        if (witness) privateNote(g, witness,
          "你係證婚人：情侶 " + bride.seat + "號 ♥ " + groom + "號；三人第三方屠城");
        return;
      }
      if (brideKnifeUnlocked(g)) {
        var actor = brideKnifeActor(g);
        var target = asSeat(choice(ch, "鬼魅新娘", "knife"));
        if (!target && ch.s33) { /* 新郎/證婚人玩家嘅選擇掛喺自己角色名下 */
          Object.keys(ch.s33).forEach(function (r) {
            if (!target && ch.s33[r] && ch.s33[r].knife) target = asSeat(ch.s33[r].knife);
          });
        }
        var trio = trioSeats(g);
        if (actor && target && trio.indexOf(target) === -1 && P(g, target) && P(g, target).alive) {
          extraKill(ctx, target, "新娘刀", { guardable: true }); /* B5A 可守可救 */
          note(g, ctx, "新娘陣營夜刀 " + target + "號");
        }
      }
    },
    mySteps: function (g, me) {
      var b = B(g);
      var bride = anyByRole(g, "鬼魅新娘");
      if (!bride) return null;
      var ms = meSeat(me);
      if (g.day === 1 && bride.alive && ms === bride.seat && !b.bride.groom) {
        return [
          step("groom", "揀新郎", "揀 1 人做新郎，之後可以情侶夜聊；一人死另一人殉情", 1),
          step("witness", "揀證婚人", "你同新郎一齊揀 1 人做證婚人；三人第三方屠城，預言家查你金水", 1)
        ];
      }
      var actor = brideKnifeActor(g);
      if (actor && ms === actor.seat && brideKnifeUnlocked(g)) {
        return [step("knife", "夜刀", "單身狼已死晒，你哋可以夜刀 1 個非三人組玩家", 1,
          { optional: true, min: 0, forbidden: trioSeats(g) })];
      }
      if (ms === bride.seat || trioSeats(g).indexOf(ms) !== -1) {
        return [infoStep("鬼魅新娘", "三人組：" + trioSeats(g).join("、") +
          "號，第三方屠城。單身狼死晒後可以夜刀。")];
      }
      return null;
    }
  };

  /* ================= 32/33 影子 / 復仇者 ================= */
  function inheritStepConfig(g, shadow) {
    var b = B(g), role = b.shadow.masterRole;
    var title = "繼承技能（" + role + "）";
    if (role === "魔術師" || role === "丘比特") {
      return step("inheritTarget", title, "揀 2 人發動" + role + "技能", 2, { allowSelf: true });
    }
    if (["預言家", "通靈師", "守衛", "攝夢人", "烏鴉", "石像鬼", "黑市商人"].indexOf(role) !== -1) {
      return step("inheritTarget", title, "揀 1 人發動" + role + "技能", 1,
        { allowSelf: role === "守衛" });
    }
    if (role === "女巫") {
      return step("inheritTarget", title, "揀 1 人毒殺（可唔揀）；救藥未用會自動救刀口", 1,
        { optional: true, min: 0 });
    }
    return null;
  }
  function applyInherit(g, ch, target, ctx) {
    var b = B(g), role = b.shadow.masterRole, shadow = byRole(g, "影子");
    if (!shadow || !b.shadow.inherited) return;
    var t = asSeat(target), pair = validAlive(g, asArray(target));
    if (role === "預言家" && t) ch.seerTarget = t;
    else if (role === "通靈師" && t) ch.psychicTarget = t;
    else if (role === "守衛" && t) ch.guardProtect = t;
    else if (role === "攝夢人" && t) ch.dreamTarget = t;
    else if (role === "烏鴉" && t) ch.crowTarget = t;
    else if (role === "石像鬼" && t) ch.gargoyleTarget = t;
    else if (role === "魔術師" && pair.length === 2) ch.magicianSwap = pair;
    else if (role === "丘比特" && pair.length === 2 && !(g.lovers && g.lovers.length)) ch.cupidLovers = pair;
    else if (role === "黑市商人" && t) { ch.blackMarketTarget = t; ch.blackMarketItem = ch.blackMarketItem || "查驗"; }
    else if (role === "女巫") {
      if (t && !g.witchPoisonUsed) ch.witchPoison = t;
      else if (ch.wolfVictim && !g.witchSaveUsed) ch.witchSave = true;
    }
    if (t || pair.length) privateNote(g, shadow.seat, "繼承" + role + "技能目標：" + asArray(target).join("、") + "號");
  }
  var shadowHandler = {
    init: init,
    faction: function (g, p) { return p && p.role === "影子" ? overrideFaction(g, p) : null; },
    win: function (g) {
      if (!shadowPair(g)) return null;
      var sh = anyByRole(g, "影子"), rv = anyByRole(g, "復仇者");
      var pair = [sh.seat, rv.seat];
      var pairAlive = pair.some(function (s) { return P(g, s).alive; });
      var othersAlive = aliveP(g).some(function (p) { return pair.indexOf(p.seat) === -1; });
      return pairAlive && !othersAlive ? "third" : null;
    },
    bot: function (g, c, rnd) {
      var b = B(g); syncKnife(g);
      var shadow = byRole(g, "影子"); if (!shadow) return;
      if (g.day === 1 && !b.shadow.master) {
        var pool = aliveSeats(g).filter(function (s) { return s !== shadow.seat; });
        if (pool.length) setChoice(c, "影子", "master", pick(pool, rnd));
        return;
      }
      if (shadowPair(g)) {
        var rv = anyByRole(g, "復仇者");
        var targets = aliveSeats(g).filter(function (s) { return s !== shadow.seat && s !== rv.seat; });
        if (targets.length) {
          targets.sort(function (a, b2) {
            return ((g.trustScore[b2] || 0) + rnd() * 20) -
                   ((g.trustScore[a] || 0) + rnd() * 20); });
          setChoice(c, "影子", "coKnife", targets[0]);
        }
        return;
      }
      if (b.shadow.inherited) {
        var cfg = inheritStepConfig(g, shadow);
        if (cfg) {
          var pool2 = aliveSeats(g).filter(function (s) { return cfg.allowSelf || s !== shadow.seat; });
          var mr = b.shadow.masterRole;
          if (mr === "預言家" || mr === "通靈師" || mr === "烏鴉" || mr === "石像鬼")
            pool2.sort(function (a, b2) {
              return ((g.suspicionScore[b2] || 0) + rnd() * 20) -
                     ((g.suspicionScore[a] || 0) + rnd() * 20); });
          else if (mr === "守衛" || mr === "攝夢人")
            pool2.sort(function (a, b2) {
              return ((g.trustScore[b2] || 0) + rnd() * 20) -
                     ((g.trustScore[a] || 0) + rnd() * 20); });
          else pool2 = shuffle(pool2, rnd);
          var chosen = pool2.slice(0, cfg.count);
          if (mr === "女巫") {
            /* 繼承女巫：高懷疑先毒，否則留藥救刀口 */
            var topSusp = aliveSeats(g).filter(function (x) { return x !== shadow.seat; })
              .sort(function (a, b2) {
                return (g.suspicionScore[b2] || 0) - (g.suspicionScore[a] || 0); })[0];
            chosen = (topSusp && (g.suspicionScore[topSusp] || 0) >= 55)
              ? [topSusp] : [0];
          }
          setChoice(c, "影子", "inheritTarget", cfg.count === 1 ? chosen[0] : chosen);
          applyInherit(g, c, chosen, null);
        }
      }
    },
    pre: function (g, ch, rnd, ctx) {
      var b = B(g); syncKnife(g);
      var shadow = anyByRole(g, "影子");
      if (!shadow) return;
      if (g.day === 1 && shadow.alive && !b.shadow.master) {
        var master = asSeat(choice(ch, "影子", "master"));
        if (!master || master === shadow.seat || !P(g, master) || !P(g, master).alive) {
          var pool = aliveSeats(g).filter(function (s) { return s !== shadow.seat; });
          master = pool.length ? pick(pool, rnd) : 0;
        }
        if (master) {
          b.shadow.master = master;
          b.shadow.masterRole = P(g, master).role;
          b.shadow.masterFaction = eff(g, P(g, master));
          /* H8A 影子揀混子：繼承知榜樣、唔佔坑；互選兩人幫好人唔佔坑，
             復仇者幫狼（masterFaction=good 自動推導） */
          if (P(g, master).role === "混子") {
            var modelSeat = g.hybridModel || (ch && ch.hybridModel) || 0;
            b.shadow.hybridModel = modelSeat;
            if (modelSeat === shadow.seat) {
              b.shadow.mutualHybrid = true;
              b.shadow.masterFaction = "good";
              privateNote(g, shadow.seat, "你同混子互選：兩人幫好人、唔佔坑");
              privateNote(g, master, "你同影子互選：兩人幫好人、唔佔坑");
            } else if (modelSeat && P(g, modelSeat)) {
              b.shadow.masterFaction = eff(g, P(g, modelSeat)) === "wolf" ? "wolf" : "good";
              privateNote(g, shadow.seat, "主人係混子，榜樣係 " + modelSeat + "號");
            }
          }
          privateNote(g, shadow.seat, "主人：" + master + "號");
          if (P(g, master).role === "復仇者") {
            g.lovers = [shadow.seat, master];
            g.loverThird = true;
            b.revengeFaction = "third";
            note(g, ctx, "影子主人係復仇者，兩人同生共死第三方屠城");
          }
        }
      }
      /* 主人昨日死 → 今晚繼承 */
      if (b.shadow.master && !shadowPair(g) && !b.shadow.inherited &&
          b.shadow.inheritNight && g.day >= b.shadow.inheritNight && shadow.alive) {
        b.shadow.inherited = true;
        privateNote(g, shadow.seat, "主人係" + b.shadow.masterRole + "，繼承技能同陣營");
        note(g, ctx, "影子變身，繼承主人技能");
        syncKnife(g);
      }
      if (!shadow.alive) return;
      if (shadowPair(g)) {
        var rv = anyByRole(g, "復仇者");
        var target = asSeat(choice(ch, "影子", "coKnife"));
        if (target && target !== shadow.seat && target !== rv.seat &&
            P(g, target) && P(g, target).alive) {
          extraKill(ctx, target, "影子刀", { bypassProtect: true, ignoreSave: true });
          note(g, ctx, "影子復仇者共刀 " + target + "號（無視救守）");
        }
        return;
      }
      if (b.shadow.inherited) applyInherit(g, ch, choice(ch, "影子", "inheritTarget"), ctx);
    },
    afterDeath: function (g, seat, reason, queue, rnd) {
      var b = B(g);
      var shadow = anyByRole(g, "影子");
      if (shadow && b.shadow.master === seat && seat !== shadow.seat && !shadowPair(g) &&
          !b.shadow.inheritNight) {
        b.shadow.inheritNight = g.day + 1;
        b.shadow.masterRole = P(g, seat).role;
        if (!b.shadow.masterFaction) b.shadow.masterFaction = eff(g, P(g, seat));
      }
      /* 繼承獵人/狼王坑位：死亡開槍 */
      if (shadow && seat === shadow.seat && b.shadow.inherited &&
          (b.shadow.masterRole === "獵人" || b.shadow.masterRole === "狼王") &&
          (reason === "夜殺" || reason === "放逐")) {
        var pool = aliveSeats(g).filter(function (s) { return s !== seat; });
        if (pool.length) queue.push({ seat: pick(pool, rnd || Math.random),
          reason: b.shadow.masterRole === "獵人" ? "獵人槍殺" : "狼王槍殺" });
      }
    },
    mySteps: function (g, me) {
      var b = B(g); syncKnife(g);
      var shadow = byRole(g, "影子");
      if (!shadow || meSeat(me) !== shadow.seat) return null;
      if (g.day === 1 && !b.shadow.master) {
        return [step("master", "揀主人", "揀 1 人做主人；主人死後翌晚繼承佢技能、坑位同陣營。未變身預言家查你金水", 1)];
      }
      if (shadowPair(g)) {
        return [step("coKnife", "共刀", "主人係復仇者：同生共死，每晚共刀 1 人（無視救守），屠城勝利", 1,
          { forbidden: [anyByRole(g, "復仇者").seat] })];
      }
      if (b.shadow.inherited) {
        var cfg = inheritStepConfig(g, shadow);
        var steps = [infoStep("影子", "已繼承主人（" + b.shadow.masterRole + "）技能同陣營。")];
        if (cfg) steps.push(cfg);
        return steps;
      }
      return [infoStep("影子", "主人喺 " + (b.shadow.master || "？") + "號" +
        (b.shadow.inheritNight ? "，已死，明晚繼承佢身份技能" : "，未死") + "。")];
    }
  };
  var revengeHandler = {
    init: init,
    faction: function (g, p) { return p && p.role === "復仇者" ? overrideFaction(g, p) : null; },
    win: function (g) {
      var b = B(g);
      if (b.revengeSoloWin) return "revenge";
      return shadowHandler.win(g);
    },
    bot: function (g) { B(g); },
    pre: function (g, ch, rnd, ctx) {
      var b = B(g);
      var revenge = anyByRole(g, "復仇者");
      if (!revenge || b.revengeFaction) return;
      var shadow = anyByRole(g, "影子");
      if (!shadow || !b.shadow.master) return;
      if (shadowPair(g)) b.revengeFaction = "third";
      else {
        var mf = b.shadow.masterFaction || eff(g, P(g, b.shadow.master));
        b.revengeFaction = mf === "wolf" ? "good" : (mf === "good" ? "wolf" : "third");
      }
      privateNote(g, revenge.seat, "你嘅陣營：" + b.revengeFaction + "（同影子主人相反）");
    },
    afterDeath: function (g, seat, reason, queue, rnd) {
      var b = B(g);
      var revenge = anyByRole(g, "復仇者");
      if (!revenge || seat !== revenge.seat || b.revengeUsed) return;
      if (revenge.isMe) {
        var pc = { type: "revenge-assassinate", seat: seat, title: "復仇者 · 刺殺",
          prompt: "揀 1 人刺殺；刺中對立陣營佢死亡，刺中未變身影子你單獨勝利。",
          options: [] };
        g.s33.pendingChoice = pc;
        b.pendingChoiceCopy = pc;
        return;
      }
      /* Bot 傾向：幫狼復仇者有時唔刺殺（平衡影子板狼勝率） */
      if (b.revengeFaction === "wolf" && !shadowPair(g) && g.day >= 2 &&
          (rnd || Math.random)() < 0.55) { b.revengeUsed = true; return; }
      var shadow = anyByRole(g, "影子");
      var pool = aliveSeats(g).filter(function (s) {
        if (s === seat) return false;
        if (shadow && s === shadow.seat) return false; /* bot 唔隨機刺影子觸發單獨勝利 */
        if (shadowPair(g)) return true;
        return eff(g, P(g, s)) !== b.revengeFaction && eff(g, P(g, s)) !== "third";
      });
      if (!pool.length) pool = aliveSeats(g).filter(function (s) { return s !== seat; });
      if (pool.length) {
        /* Bot 刺殺傾向：幫狼刺高信任/跳神位，幫好人刺高懷疑狼位 */
        var rr = rnd || Math.random;
        var scores = {};
        pool.forEach(function (x) {
          scores[x] = (b.revengeFaction === "wolf"
            ? (g.trustScore[x] || 0) : (g.suspicionScore[x] || 0)) + rr() * 25;
        });
        pool.sort(function (a, b2) { return scores[b2] - scores[a]; });
        revengeAssassinate(g, seat, pool[0], rnd, queue);
      }
    },
    mySteps: function (g, me) {
      var b = B(g);
      var revenge = byRole(g, "復仇者");
      if (!revenge || meSeat(me) !== revenge.seat) return null;
      return [infoStep("復仇者", b.revengeFaction
        ? "你嘅陣營係 " + b.revengeFaction + "（同影子主人相反）。任何死亡可以刺殺 1 人；刺中未變身影子單獨勝利。"
        : "首夜最後會知自己陣營（同影子主人相反）。任何死亡可以刺殺 1 人。")];
    }
  };

  /* ---------- 註冊（次序影響 bot/pre/exileResult 協調） ---------- */
  var handlers = {
    "詭術師": tricksterHandler,
    "舞者": dancerHandler,
    "假面": maskHandler,
    "聖徒": saintHandler,
    "聖僧": monkHandler,
    "狼父": fatherHandler,
    "狼女": daughterHandler,
    "神父": priestHandler,
    "夜魔": demonHandler,
    "夜魘": demonHandler,
    "吸血鬼": vampireHandler,
    "鬼魅新娘": brideHandler,
    "影子": shadowHandler,
    "復仇者": revengeHandler
  };
  Object.keys(handlers).forEach(function (name) { HK33.register(name, handlers[name]); });
  HK33.b4Day = { resolveChoice: resolveChoice };

  var api = { handlers: handlers, resolveChoice: resolveChoice, ensureState: B,
    brideKnifeUnlocked: brideKnifeUnlocked };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.HK33B4 = api;
})(typeof window !== "undefined" ? window : globalThis);
