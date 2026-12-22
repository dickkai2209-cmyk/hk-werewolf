/* HK狼人殺 — 33 個特殊角色技能引擎（assets/skills33.js）
   核心 registry + 第一批（血月使徒/獵魔人/夢魘/狼妃/王子/熊/殭屍）。
   第二至四批喺 skills33-b2.js / b3.js / b4.js 以 HK33.register 接入。
   game.js 喺 botNightChoices / nightResolve / kill / resolveDeath /
   winCheck / effectiveFaction / exileTally 設 hook 呼叫本模組。
   純邏輯唔依賴 DOM，Node 可 require 做測試。
   第八批 C 路（2026-12-18 Leung 定案 64 條：59A 跟原文＋
   S4B/Q2bB/O6C/B3B/G1C）：第三方勝負／計坑集中喺本檔 win()，
   先達成先贏（G1C，首次達成即鎖定）；各板細節喺 b3/b4。 */
(function (root) {
  "use strict";
  var G = root.HKGame || (typeof require !== "undefined" ? require("./game.js") : null);
  var handlers = [];
  var TUNING_ZOMBIE_FULL = 0.8; /* 第2夜起感染滿2人概率；首夜0.15（Bot傾向） */ /* 殭屍 Bot 感染滿 2 人概率（平衡） */
  var HIDDEN_WOLVES = ["大機", "小機", "覺醒機械狼", "白女巫", "壞女巫", "秦始皇",
    "吸血鬼", "假面", "狼父", "詭術師", "超級黑商"];
  /* 註：詭術師每晚先行動再會合狼隊（可刀）；壞女巫帶刀順序最後；
     兩者預設隱藏，條件達成由各批 set knifeUnlocked。 */
  function ensure(g, rnd) {
    /* ninefix56-B: s33 深層錯型（字串/陣列、notes/knifeUnlocked/b2/b3/b4 錯型）
       正規化，唔喺每個技能入口 throw；正常局唔受影響 */
    var _o56 = function (v) { return v && typeof v === "object" && !Array.isArray(v); };
    if (!_o56(g.s33)) g.s33 = { notes: [], knifeUnlocked: {}, pendingChoice: null, pendingGun: null };
    if (!Array.isArray(g.s33.notes)) g.s33.notes = [];
    g.s33.notes = g.s33.notes.filter(function (x) { return _o56(x); });
    if (!_o56(g.s33.knifeUnlocked)) g.s33.knifeUnlocked = {};
    ["b2", "b3", "b4"].forEach(function (k) {
      if (g.s33[k] !== undefined && !_o56(g.s33[k])) { delete g.s33[k]; g.s33._initedFor = -1; }
    });
    if (g.s33._ensuring) return g.s33;
    if (g.s33._initedFor === handlers.length) return g.s33;
    g.s33._ensuring = true;
    try { handlers.forEach(function (h) { if (h.init) h.init(g, rnd || Math.random); }); }
    finally { g.s33._ensuring = false; g.s33._initedFor = handlers.length; }
    return g.s33;
  }
  var H = {
    alive: function (g) { return G.alivePlayers(g); },
    aliveSeats: function (g) { return G.aliveSeats(g); },
    player: function (g, s) { return G.player(g, s); },
    byRole: function (g, r) { return G.byRole(g, r); },
    anyByRole: function (g, r) { return g.players.find(function (p) { return p.role === r; }) || null; },
    eff: function (g, p) { return G.effectiveFaction(g, p); },
    isWolfRole: function (r) { return G.isWolf(r); },
    die: function (g, seat, reason, rnd) {
      if (!seat || !G.player(g, seat) || !G.player(g, seat).alive) return [];
      return G.resolveDeath(g, seat, reason, rnd || Math.random, {});
    },
    note: function (g, text) { ensure(g); g.s33.notes.push({ day: g.day, text: text }); },
    pick: function (arr, rnd) { return arr[Math.floor((rnd || Math.random)() * arr.length)]; },
    shuffle: function (arr, rnd) { return G.shuffle(arr, rnd || Math.random); },
    randSeat: function (g, rnd, filter) {
      var pool = G.aliveSeats(g).filter(function (s) { return !filter || filter(s, G.player(g, s)); });
      return pool.length ? H.pick(pool, rnd) : 0;
    },
    /* Bot 揀目標：狼揀高信任好人、好人揀最高懷疑、第三方隨機 */
    botTarget: function (g, actorSeat, rnd, filter) {
      var actor = G.player(g, actorSeat);
      var pool = G.aliveSeats(g).filter(function (s) {
        return s !== actorSeat && (!filter || filter(s, G.player(g, s)));
      });
      if (!pool.length) return 0;
      var f = H.eff(g, actor);
      if (f === "wolf") {
        var goods = pool.filter(function (s) { return H.eff(g, G.player(g, s)) !== "wolf"; });
        var use = goods.length ? goods : pool;
        use.sort(function (a, b) { return (g.trustScore[b] || 0) - (g.trustScore[a] || 0); });
        return use[0];
      }
      if (f === "good") {
        pool.sort(function (a, b) { return (g.suspicionScore[b] || 0) - (g.suspicionScore[a] || 0); });
        return pool[0];
      }
      return H.pick(pool, rnd);
    }
  };
  function register(name, handler) { handler._name = name; handlers.push(handler); }
  function isHiddenWolf(g, p) {
    ensure(g);
    if (H.eff(g, p) !== "wolf") return false;
    if (g.s33.knifeUnlocked[p.seat]) return false;
    if (p.role === "詭術師") return false; /* 每晚會合狼隊 */
    if (p.role === "超級黑商") return !(g.s33.b3 && g.s33.b3.traderFaction === "wolf");
    return HIDDEN_WOLVES.indexOf(p.role) !== -1;
  }
  /* 綠野帶刀順序 O7A：2 小狼 ＞ 無技能白牌小狼＋壞女巫 ＞ 有技能白牌狼。
     刀池只開最高優先級嗰層；壞女巫帶刀後可自爆（boomEligible 例外）。 */
  function ozKnifeTier(g, p) {
    var b3 = g.s33 && g.s33.b3;
    var w = b3 && b3.white && b3.white[p.seat];
    if (p.role === "壞女巫") return 2;
    if (w && w.faction === "wolf") return w.auto ? 2 : 3;
    return 1;
  }
  function knifeWolves(g) {
    var pool = H.alive(g).filter(function (p) {
      return H.eff(g, p) === "wolf" && p.role !== "石像鬼" && !isHiddenWolf(g, p);
    });
    var isOz = g.players.some(function (p) { return p.role === "壞女巫"; });
    if (isOz && pool.length) {
      var best = Math.min.apply(null, pool.map(function (p) { return ozKnifeTier(g, p); }));
      pool = pool.filter(function (p) { return ozKnifeTier(g, p) === best; });
    }
    return pool;
  }
  function faction(g, p) {
    ensure(g);
    for (var i = 0; i < handlers.length; i++) {
      if (handlers[i].faction) {
        var f = handlers[i].faction(g, p);
        if (f) return f;
      }
    }
    return null;
  }
  /* ---- 第八批定案：計坑 pitOf / 第三方阻擋 goodBlockers / 勝負 ---- */
  function cupidOf(g) { return H.anyByRole(g, "丘比特"); }
  function loversFaction(g) {
    if (!g.lovers || g.lovers.length !== 2) return "";
    var a = H.player(g, g.lovers[0]), b = H.player(g, g.lovers[1]);
    if (!a || !b) return "";
    var fa = a.faction === "wolf", fb = b.faction === "wolf";
    return fa && fb ? "wolf" : (!fa && !fb ? "good" : "third");
  }
  function trioSeatsCore(g) {
    var b4 = g.s33 && g.s33.b4, bride = H.anyByRole(g, "鬼魅新娘");
    if (!bride || !b4 || !b4.bride || !b4.bride.groom) return [];
    var out = [bride.seat, b4.bride.groom];
    if (b4.bride.witness) out.push(b4.bride.witness);
    return out;
  }
  function shadowPairCore(g) {
    var b4 = g.s33 && g.s33.b4, sh = H.anyByRole(g, "影子"), rv = H.anyByRole(g, "復仇者");
    return !!(sh && rv && b4 && b4.shadow && b4.shadow.master === rv.seat);
  }
  /* 計邊個坑：god / vill / null（唔計坑）。
     S1 黑商永遠神坑（入狼隊都係）；O8 白牌未轉化民邊、轉神神坑；
     C4 丘比特跟情侶（雙狼狼坑＝null 但 eff wolf、雙好神坑、人狼戀/單獨 null）；
     H1 復仇者幫狼唔佔坑、H2 幫好人神坑；H3 影子未變身唔計坑，
     繼承後跟主人坑（混子主人唔佔坑 H8）；B 鬼魅三人組唔計坑；
     Z6 殭屍民邊（屠民要殺埋、屠神唔使）。 */
  function pitOf(g, p) {
    var b3 = g.s33 && g.s33.b3, b4 = g.s33 && g.s33.b4;
    if (p.role === "殭屍") return "vill";
    if (p.role === "超級黑商") return "god";
    if (trioSeatsCore(g).indexOf(p.seat) !== -1 || p.role === "鬼魅新娘") return null;
    if (p.role === "白牌" || (b3 && b3.white && b3.white[p.seat])) {
      var w = b3 && b3.white && b3.white[p.seat];
      if (w && w.faction === "wolf") return null;
      if (w && w.faction === "good") return w.auto ? "vill" : "god";
      return "vill"; /* 未轉化 */
    }
    if (p.role === "丘比特") {
      if (g.cupidSolo) return null;
      var lf = loversFaction(g);
      if (lf === "third" || lf === "wolf") return null;
      return "god";
    }
    if (cupidOf(g) && g.lovers && g.lovers.indexOf(p.seat) !== -1 &&
        loversFaction(g) === "third") return null;
    if (p.role === "復仇者") {
      if (shadowPairCore(g)) return null;
      if (b4 && b4.revengeFaction === "wolf") return null;
      if (b4 && b4.revengeFaction === "third") return null;
      return "god"; /* 幫好人（未定陣營前先計神坑，首夜後即定） */
    }
    if (p.role === "影子") {
      if (shadowPairCore(g)) return null;
      if (!b4 || !b4.shadow || !b4.shadow.inherited) return null;
      var mr = b4.shadow.masterRole;
      if (mr === "混子" || mr === "復仇者") return null;
      if (H.isWolfRole(mr)) return null;
      return G.isGod(mr) ? "god" : "vill";
    }
    if (p.role === "混子") {
      var sh = H.anyByRole(g, "影子");
      if (sh && g.hybridModel === sh.seat && b4 && b4.shadow &&
          b4.shadow.master === p.seat) return null; /* 互選唔佔坑 H8 */
      if (H.eff(g, p) === "wolf") return null;
      return "vill";
    }
    if (H.eff(g, p) !== "good") return null;
    return G.isGod(p.role) ? "god" : "vill";
  }
  /* 好人贏之前要淘汰嘅第三方（C2/B1/Z4）：人狼戀情侶＋單獨丘比特、
     鬼魅三人組、影子復仇者共刀組、殭屍。狼屠邊唔受阻（B2A）。 */
  function goodBlockers(g) {
    var out = [];
    var zom = H.byRole(g, "殭屍"); if (zom) out.push(zom.seat);
    trioSeatsCore(g).forEach(function (s) {
      if (H.player(g, s).alive) out.push(s); });
    if (shadowPairCore(g)) {
      [H.anyByRole(g, "影子"), H.anyByRole(g, "復仇者")].forEach(function (p) {
        if (p && p.alive) out.push(p.seat); });
    }
    if (cupidOf(g) && loversFaction(g) === "third") {
      (g.lovers || []).forEach(function (s) {
        if (H.player(g, s).alive) out.push(s); });
      var cup = cupidOf(g);
      if (g.cupidSolo && cup.alive) out.push(cup.seat);
    }
    return out;
  }
  function winCompute(g) {
    for (var i = 0; i < handlers.length; i++) {
      if (handlers[i].win) { var w = handlers[i].win(g); if (w) return w; }
    }
    /* 血月迴刀未結算：唔判好人勝 */
    if (g.s33.b1 && g.s33.b1.returnPending) return "";
    if (g.loverThird && g.lovers.length === 2 && !cupidOf(g)) {
      var la = g.lovers.filter(function (s) { return G.player(g, s).alive; }).length;
      var oa = H.alive(g).filter(function (p) { return g.lovers.indexOf(p.seat) === -1; }).length;
      if (la > 0 && oa === 0) return "third";
    }
    /* 丘比特第三方屠城 C1/C3/C7：情侶（＋丘比特）以外全滅；
       情侶死後丘比特單獨屠城，剩佢一個先贏。 */
    if (cupidOf(g) && loversFaction(g) === "third") {
      var team = (g.lovers || []).concat([cupidOf(g).seat]);
      var teamAlive = team.some(function (s) { return H.player(g, s).alive; });
      var othersAlive = H.alive(g).some(function (p) { return team.indexOf(p.seat) === -1; });
      if (teamAlive && !othersAlive) return "third";
    }
    var wolves = H.alive(g).filter(function (p) { return H.eff(g, p) === "wolf"; }).length;
    var godsA = 0, villsA = 0, godsT = 0, villsT = 0;
    g.players.forEach(function (p) {
      var pit = pitOf(g, p);
      if (pit === "god") { godsT++; if (p.alive) godsA++; }
      else if (pit === "vill") { villsT++; if (p.alive) villsA++; }
    });
    /* 狼屠邊先判（B2A：三人組生還狼照贏）；好人要狼死晒＋第三方清晒。
       狼死晒之後第三方殺到屠邊唔會判狼贏（G1C 先達成：狼隊已滅，
       之後係好人 vs 第三方）——唔係第三方永遠贏唔到。 */
    if (wolves > 0 && ((godsT && godsA === 0) || (villsT && villsA === 0)))
      return "wolf";
    if (wolves === 0 && !goodBlockers(g).length) return "good";
    return "";
  }
  function win(g) {
    ensure(g);
    /* G1C 先達成先贏：首次達成即鎖定，之後死亡連鎖唔改判。
       例外：血月迴刀 pending 期間唔鎖（winCompute 回 ""）。 */
    if (g._winLocked) return g._winLocked;
    var w = winCompute(g);
    if (w) g._winLocked = w;
    return w;
  }
  function bot(g, c, rnd) {
    ensure(g, rnd);
    c.s33 = c.s33 || {};
    handlers.forEach(function (h) { if (h.bot) h.bot(g, c, rnd); });
    /* 隱狼唔入刀池：無可刀狼就空刀（除非各批已 unlock） */
    if (!knifeWolves(g).length) c.wolfVictim = 0;
    /* 狼刀唔刀自己隊友（eff wolf） */
    if (c.wolfVictim && H.eff(g, G.player(g, c.wolfVictim)) === "wolf" &&
        G.player(g, c.wolfVictim).role !== "狼人") {
      var alt = H.aliveSeats(g).filter(function (s) { return H.eff(g, G.player(g, s)) !== "wolf"; });
      c.wolfVictim = alt.length ? H.pick(alt, rnd) : 0;
    }
    return c;
  }
  function pre(g, ch, rnd) {
    ensure(g, rnd);
    ch.s33 = ch.s33 || {};
    if (ch.s33Mine) Object.keys(ch.s33Mine).forEach(function (k) { ch.s33[k] = ch.s33Mine[k]; });
    var ctx = { protect: [], poisonImmune: [], extraKills: [], notes: [] };
    g.s33._ctx = ctx;
    handlers.forEach(function (h) { if (h.pre) h.pre(g, ch, rnd, ctx); });
    if (ch.wolfVictim && ctx.protect.indexOf(ch.wolfVictim) !== -1) {
      ctx.notes.push(ch.wolfVictim + "號受保護，狼刀無效");
      ctx.knifeBlocked = ch.wolfVictim;
      ch.wolfVictim = 0; ch.witchSave = false;
    }
    if (ch.witchPoison && ctx.poisonImmune.indexOf(ch.witchPoison) !== -1) {
      ctx.notes.push(ch.witchPoison + "號免疫毒藥");
      g.witchPoisonUsed = true;
      ch.witchPoison = 0;
    }
    return ctx;
  }
  function post(g, ch, res, rnd) {
    ensure(g, rnd);
    var ctx = g.s33._ctx || { protect: [], poisonImmune: [], extraKills: [], notes: [] };
    handlers.forEach(function (h) { if (h.post) h.post(g, ch, res, rnd, ctx); });
    (ctx.extraKills || []).forEach(function (k) {
      /* B5A 鬼魅三人組刀係普通夜刀：守衛守到、女巫救到；
         影子共刀 bypassProtect/ignoreSave 照舊無視救守 H7A。 */
      if (k.guardable && !k.bypassProtect) {
        var guarded = (ch.guardProtect === k.seat) ||
          (ctx.protect && ctx.protect.indexOf(k.seat) !== -1);
        if (guarded) { ctx.notes.push(k.seat + "號被守護，新娘刀無效"); return; }
        var witch = H.byRole(g, "女巫");
        if (witch && !g.witchSaveUsed && !ch.wolfVictim &&
            !(g.day === 1 && k.seat === witch.seat) && rnd() < 0.85) {
          g.witchSaveUsed = true;
          if (g.silverWater && g.silverWater.indexOf(k.seat) === -1)
            g.silverWater.push(k.seat);
          ctx.notes.push("女巫救起 " + k.seat + "號（新娘刀）");
          return;
        }
      }
      H.die(g, k.seat, k.reason, rnd).forEach(function (s) {
        if (res.deaths.indexOf(s) === -1) res.deaths.push(s);
      });
    });
    if (ctx.notes.length) {
      res.notes = (res.notes || []).concat(ctx.notes);
      if (g.lastNight) g.lastNight.notes = res.notes;
      ctx.notes.forEach(function (n) { H.note(g, n); });
    }
    if (g.lastNight) g.lastNight.deaths = res.deaths;
    g.s33._ctx = null;
    return res;
  }
  function killHook(g, seat, reason) {
    ensure(g);
    for (var i = 0; i < handlers.length; i++) {
      if (handlers[i].kill && handlers[i].kill(g, seat, reason, g.s33._ctx) === false) return false;
    }
    return true;
  }
  function afterDeath(g, seat, reason, queue, rnd) {
    ensure(g, rnd);
    handlers.forEach(function (h) { if (h.afterDeath) h.afterDeath(g, seat, reason, queue, rnd, g.s33._ctx); });
  }
  function exile(g, votes, rnd) {
    ensure(g, rnd);
    handlers.forEach(function (h) { if (h.exile) h.exile(g, votes, rnd); });
  }
  function exileResult(g, tallyObj, rnd) {
    ensure(g, rnd);
    handlers.forEach(function (h) {
      if (h.exileResult) {
        var r = h.exileResult(g, tallyObj, rnd);
        if (typeof r === "number") tallyObj.exiled = r;
      }
    });
    return tallyObj.exiled;
  }
  function mySteps(g, me) {
    ensure(g);
    for (var i = 0; i < handlers.length; i++) {
      if (handlers[i].mySteps) {
        var s = handlers[i].mySteps(g, me);
        if (s && s.length) return s;
      }
    }
    return null;
  }
  /* 熊咆哮：天亮上警/死訊前播報，一日一次 */
  function bearCheck(g) {
    ensure(g);
    var bear = H.anyByRole(g, "熊");
    if (!bear) return null;
    if (g.s33.bearDay === g.day) return g.s33.bearResult;
    var n = g.players.length;
    var left = G.player(g, ((bear.seat - 2 + n) % n) + 1);
    var right = G.player(g, (bear.seat % n) + 1);
    var roar = bear.alive && [left, right].some(function (p) {
      return p.alive && H.eff(g, p) === "wolf";
    });
    g.s33.bearDay = g.day;
    g.s33.bearResult = { roar: roar, text: roar ? "熊咆哮了！" : "熊沒有咆哮。" };
    H.note(g, g.s33.bearResult.text);
    return g.s33.bearResult;
  }
  /* 自爆資格單一名單：跟 game.js NO_SHERIFF_BOOM（機械狼/惡靈騎士全程不可自爆），
     唔再兩套名單；fallback 同步含機械狼/惡靈騎士。 */
  var NO_BOOM = (G && G.NO_SHERIFF_BOOM) || ["大機", "小機", "覺醒機械狼", "機械狼",
    "白女巫", "狼父", "狼女", "夜魘", "吸血鬼", "假面", "秦始皇", "石像鬼",
    "狼美人", "惡靈騎士"];
  function boomEligible(g, p) {
    if (!p || !p.alive || H.eff(g, p) !== "wolf") return false;
    if (p.role === "壞女巫")
      return !!(g.s33.knifeUnlocked && g.s33.knifeUnlocked[p.seat]); /* O7 帶刀後可自爆 */
    return NO_BOOM.indexOf(p.role) === -1;
  }
  /* 白天自爆（血月/狼妃/普通狼等）：封神/入夜由 day.html 處理流程 */
  function dayBoom(g, seat, rnd) {
    ensure(g, rnd);
    var p = G.player(g, seat);
    if (!boomEligible(g, p)) return null;
    if (p.role === "血月使徒") {
      g.s33.b1 = g.s33.b1 || {};
      g.s33.b1.sealedNight = g.day + 1; /* 自爆當晚（下一夜）封神 */
      H.note(g, "血月使徒自爆，今晚神職技能被封印");
    }
    var deaths = H.die(g, seat, "自爆", rnd);
    g.timeline.push({ kind: "wolf-boom", day: g.day, seat: seat });
    return { seat: seat, deaths: deaths, goNight: true };
  }

  /* ================= 第一批 ================= */
  function b1State(g) {
    ensure(g);
    if (!g.s33.b1) g.s33.b1 = { fearLast: 0, wolfLadyUsed: false, princeUsed: false,
      princeImmuneDay: 0, infected: {}, sealedNight: 0, returnPending: false, returnDone: false };
    return g.s33.b1;
  }
  var b1 = {
    init: function (g) { b1State(g); },
    bot: function (g, c, rnd) {
      var st = b1State(g);
      var hunt = H.byRole(g, "獵魔人");
      if (hunt && g.day >= 2) c.s33["獵魔人"] = { target: H.botTarget(g, hunt.seat, rnd) };
      var nm = H.byRole(g, "夢魘");
      if (nm) c.s33["夢魘"] = { target: H.botTarget(g, nm.seat, rnd, function (s) { return s !== st.fearLast; }) };
      var lady = H.byRole(g, "狼妃");
      if (lady && !st.wolfLadyUsed) c.s33["狼妃"] = { target: H.botTarget(g, lady.seat, rnd) };
      var zom = H.byRole(g, "殭屍");
      if (zom) {
        /* Z1A 每晚 0–2 自由揀。Bot 傾向（平衡調校）：多數感染
           低懷疑、易生存嘅位（感染高懷疑位好易被放逐浪費），
           但唔係晚晚 infect 滿 2 人——滿感染最優玩法殭屍勝率
           46.5%（2000 局基線），傾向率見 TUNING_ZOMBIE_FULL。 */
        var pool = H.aliveSeats(g).filter(function (s) { return s !== zom.seat && !st.infected[s]; });
        G.shuffle(pool, rnd);
        var _r = rnd();
        var fullP = g.day >= 2 ? TUNING_ZOMBIE_FULL : 0.15;
        var nInf = _r < fullP ? 2 : (_r < fullP + 0.1 ? 0 : 1);
        c.s33["殭屍"] = { targets: pool.slice(0, Math.min(nInf, pool.length)) };
      }
      if (st.returnPending) {
        var bm = H.anyByRole(g, "血月使徒");
        c.s33["血月使徒"] = { returnTarget: H.botTarget(g, bm ? bm.seat : 0, rnd,
          function (s) { return H.eff(g, G.player(g, s)) !== "wolf"; }) };
      }
    },
    pre: function (g, ch, rnd, ctx) {
      var st = b1State(g);
      var s33 = ch.s33 || {};
      /* 血月封神夜：神職主動技能灰化/失效 */
      if (st.sealedNight === g.day) {
        ch.seerTarget = 0; ch.psychicTarget = 0; ch.witchPoison = 0;
        ch.guardProtect = 0; ch.dreamTarget = 0; ch.crowTarget = 0;
        if (s33["獵魔人"]) s33["獵魔人"].target = 0;
        ctx.notes.push("血月封印：今晚神職技能失效");
        g.s33.sealedTonight = true;
      } else g.s33.sealedTonight = false;
      /* 夢魘恐懼 */
      var fear = s33["夢魘"] && s33["夢魘"].target;
      if (fear && H.byRole(g, "夢魘") && fear !== st.fearLast) {
        st.fearLast = fear; st.fearedSeat = fear; st.fearedDay = g.day;
        var fp = G.player(g, fear);
        var roleKey = { "預言家": "seerTarget", "通靈師": "psychicTarget", "守衛": "guardProtect",
          "攝夢人": "dreamTarget", "烏鴉": "crowTarget", "石像鬼": "gargoyleTarget",
          "狼美人": "wolfBeautyCharm", "魔術師": "magicianSwap" }[fp.role];
        if (roleKey) ch[roleKey] = roleKey === "magicianSwap" ? null : 0;
        if (fp.role === "女巫") { ch.witchSave = false; ch.witchPoison = 0; }
        if (s33[fp.role]) s33[fp.role] = {}; /* 被恐懼者 s33 技能失效 */
        ctx.notes.push(fear + "號被夢魘恐懼，技能失效");
      }
      /* 狼妃封鎖反彈 */
      var seal = s33["狼妃"] && s33["狼妃"].target;
      if (seal && H.byRole(g, "狼妃") && !st.wolfLadyUsed) {
        var reflected = false;
        var seer = H.byRole(g, "預言家"), psy = H.byRole(g, "通靈師"),
            witch = H.byRole(g, "女巫"), guard = H.byRole(g, "守衛");
        if (seer && ch.seerTarget === seal) { ch.seerTarget = seer.seat; reflected = true; }
        if (psy && ch.psychicTarget === seal) { ch.psychicTarget = psy.seat; reflected = true; }
        if (witch && ch.witchPoison === seal) { ch.witchPoison = witch.seat; reflected = true; }
        if (guard && ch.guardProtect === seal) { ch.guardProtect = guard.seat; reflected = true; }
        if (reflected) { st.wolfLadyUsed = true; ctx.notes.push("狼妃封鎖反彈成功，技能已消耗"); }
        st.sealedSeat = seal;
      }
      /* 獵魔人免毒 */
      var hunt = H.byRole(g, "獵魔人");
      if (hunt) ctx.poisonImmune.push(hunt.seat);
    },
    post: function (g, ch, res, rnd, ctx) {
      var st = b1State(g);
      var s33 = ch.s33 || {};
      /* 獵魔人狩獵 */
      var hunt = H.byRole(g, "獵魔人");
      var ht = s33["獵魔人"] && s33["獵魔人"].target;
      if (hunt && ht && g.day >= 2 && G.player(g, ht).alive) {
        if (H.eff(g, G.player(g, ht)) === "wolf") {
          H.die(g, ht, "狩獵", rnd).forEach(function (s) { if (res.deaths.indexOf(s) === -1) res.deaths.push(s); });
          ctx.notes.push("獵魔人狩獵 " + ht + "號成功");
        } else {
          H.die(g, hunt.seat, "狩獵反噬", rnd).forEach(function (s) { if (res.deaths.indexOf(s) === -1) res.deaths.push(s); });
          ctx.notes.push("獵魔人狩獵好人，反噬出局");
        }
      }
      /* 殭屍感染 */
      var zom = H.byRole(g, "殭屍");
      var zt = (s33["殭屍"] && s33["殭屍"].targets) || [];
      if (zom) zt.slice(0, 2).forEach(function (s) {
        if (s !== zom.seat && G.player(g, s).alive) st.infected[s] = g.day;
      });
      /* 血月迴刀 */
      if (st.returnPending) {
        var rt = s33["血月使徒"] && s33["血月使徒"].returnTarget;
        st.returnPending = false; st.returnDone = true;
        if (rt && G.player(g, rt).alive) {
          H.die(g, rt, "血月迴刀", rnd).forEach(function (s) { if (res.deaths.indexOf(s) === -1) res.deaths.push(s); });
          ctx.notes.push("血月迴刀 " + rt + "號");
        }
      }
    },
    win: function (g) {
      var st = b1State(g);
      var zom = H.byRole(g, "殭屍");
      if (zom) {
        var others = H.alive(g).filter(function (p) { return p.seat !== zom.seat; });
        if (others.length && others.every(function (p) { return st.infected[p.seat]; })) return "zombie";
        if (!others.length) return "zombie";
      }
      if (st.returnDone) {
        /* 迴刀後：神/民任一邊全滅狼勝，否則好人勝 */
        var gods = H.alive(g).filter(function (p) { return H.eff(g, p) === "good" && G.isGod(p.role); }).length;
        var vills = H.alive(g).filter(function (p) {
          return (H.eff(g, p) === "good" && !G.isGod(p.role)) || p.role === "殭屍";
        }).length;
        return (gods === 0 || vills === 0) ? "wolf" : "good";
      }
      return null;
    },
    afterDeath: function (g, seat, reason, queue, rnd) {
      var st = b1State(g);
      var p = G.player(g, seat);
      /* 血月最後一狼被放逐：不判負，入迴刀夜 */
      if (p.role === "血月使徒" && reason === "放逐" && !st.returnDone) {
        var wolvesLeft = H.alive(g).filter(function (x) { return H.eff(g, x) === "wolf"; }).length;
        if (wolvesLeft === 0) { st.returnPending = true; H.note(g, "血月使徒最後一狼被放逐，進入血月迴刀夜"); }
      }
    },
    exileResult: function (g, tally, rnd) {
      var st = b1State(g);
      var ex = tally.exiled;
      if (!ex) return ex;
      var p = G.player(g, ex);
      /* 王子逆轉：Bot 自動發動；玩家由 day.html 彈掣（pendingPrince） */
      if (p.role === "王子" && !st.princeUsed) {
        if (p.isMe) { g.s33.pendingPrince = { seat: ex, day: g.day }; return ex; }
        st.princeUsed = true; st.princeImmuneDay = g.day; st.revote = true;
        H.note(g, "王子逆轉時空，重新投票");
        return 0;
      }
      if (st.princeImmuneDay === g.day && p.role === "王子") return 0;
      return ex;
    },
    mySteps: function (g, me) {
      var st = b1State(g);
      if (!me.alive && !(me.role === "血月使徒" && st.returnPending)) return null;
      if (st.sealedNight === g.day && G.isGod(me.role)) {
        return [{ key: "_sealed", infoOnly: true, title: me.role + " · 被封印",
          prompt: "血月封印：今晚神職技能失效（按鈕已灰化），請等待天亮。" }];
      }
      if (st.fearedSeat === me.seat && st.fearedDay === g.day - 0 && g.s33._fearedShownDay !== g.day) {
        /* 恐懼喺 pre 先知，UI 步驟時未結算；呢度唔預先洩露 */
      }
      switch (me.role) {
        case "獵魔人":
          if (g.day < 2) return [{ key: "_wait", infoOnly: true, title: "獵魔人 · 首夜",
            prompt: "首夜跳過狩獵；第 2 晚起可狩獵（中狼目標死，中好人你死）。被動免疫女巫毒。" }];
          return [{ key: "target", title: "獵魔人 · 狩獵", optional: true, count: 1, min: 0,
            prompt: "撳一位玩家狩獵（狼人死／好人你死），或跳過。" }];
        case "夢魘":
          return [{ key: "target", title: "夢魘 · 恐懼", count: 1, forbidden: st.fearLast ? [st.fearLast] : [],
            prompt: "先獨自睜眼恐懼一位玩家（不可連選上晚目標），其後與狼隊共同刀人。" }];
        case "狼妃":
          if (st.wolfLadyUsed) return [{ key: "_used", infoOnly: true, title: "狼妃 · 封鎖已消耗",
            prompt: "封鎖已成功反彈一次，技能已消耗。" }];
          return [{ key: "target", title: "狼妃 · 封鎖", count: 1,
            prompt: "最先睜眼封鎖一位玩家：好人神職驗/毒/守落佢身上會反彈施放者。成功一次後消耗。" }];
        case "殭屍": {
          var infected = Object.keys(st.infected).map(Number);
          return [{ key: "targets", title: "殭屍 · 感染", count: 2, min: 0, optional: true,
            forbidden: infected.concat([me.seat]),
            info: infected.length ? "已感染：" + infected.join("、") + "號（綠色標記，唔可重選）" : "未感染任何人",
            prompt: "撳 0–2 名存活玩家感染（不可選自己/已感染）。全場存活者皆感染且你存活即單獨勝。" }];
        }
        case "血月使徒":
          if (st.returnPending) return [{ key: "returnTarget", title: "血月迴刀", count: 1,
            prompt: "你係最後一狼被放逐，迴刀一位玩家：刀中最後一民或最後一神狼隊勝。" }];
          return null; /* 隨狼隊刀人；自爆喺白天 */
        case "王子":
          return [{ key: "_prince", infoOnly: true, title: "王子 · 逆轉時空",
            prompt: st.princeUsed ? "逆轉時空已使用。" : "白天首次放逐投票公布後可發動逆轉（限 1 次），免疫該次放逐並重新投票。" }];
        case "熊":
          return [{ key: "_bear", infoOnly: true, title: "熊 · 咆哮",
            prompt: "被動：每日天亮（上警與死訊前）法官播報熊咆哮/沒有咆哮。" }];
      }
      return null;
    }
  };
  register("b1", b1);

  /* 技能掣標籤更新 */
  if (G.SKILL_LABELS) {
    Object.assign(G.SKILL_LABELS, {
      "血月使徒": ["狼隊", "自爆"], "獵魔人": ["狩獵", "狩獵"], "夢魘": ["恐懼", "狼隊"],
      "狼妃": ["封鎖", "自爆"], "王子": ["逆轉", "逆轉"], "熊": ["咆哮", "咆哮"],
      "殭屍": ["感染", "感染"], "大機": ["模仿", "模仿"], "小機": ["模仿", "模仿"],
      "覺醒機械狼": ["學習", "學習"], "幻影侍衞": ["形態", "形態"], "獅子": ["送禮", "送禮"],
      "白女巫": ["送禮", "送禮"], "熊貓": ["禮物", "禮物"], "桃樂斯": ["查白牌", "查白牌"],
      "壞女巫": ["查白牌", "查白牌"], "白牌": ["變身", "變身"], "秦始皇": ["焚書", "狼槍"],
      "項少龍": ["穿越", "獵槍"], "超級黑商": ["派禮", "派禮"], "狼父": ["凝視", "凝視"],
      "狼女": ["狼隊", "狼隊"], "聖僧": ["聖盾", "聖裁"], "聖徒": ["救贖", "救贖"],
      "夜魘": ["附身", "附身"], "吸血鬼": ["兩條命", "兩條命"], "神父": ["聖光", "聖光"],
      "假面": ["面具", "面具"], "舞者": ["共舞", "共舞"], "詭術師": ["交換", "交換"],
      "鬼魅新娘": ["婚約", "婚約"], "影子": ["主人", "主人"], "復仇者": ["刺殺", "刺殺"]
    });
  }
  var api = { register: register, handlers: handlers, H: H, ensure: ensure, bot: bot, pre: pre,
    post: post, kill: killHook, afterDeath: afterDeath, win: win, faction: faction,
    exile: exile, exileResult: exileResult, mySteps: mySteps, bearCheck: bearCheck,
    pitOf: pitOf, goodBlockers: goodBlockers, loversFaction: loversFaction,
    boomEligible: boomEligible, dayBoom: dayBoom, isHiddenWolf: isHiddenWolf,
    knifeWolves: knifeWolves, NO_BOOM: NO_BOOM };
  root.HK33 = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
