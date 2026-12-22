/* HK狼人殺 — 33 技能 batch 3（assets/skills33-b3.js）
   角色：獅子 No.134 / 白女巫 No.136 / 熊貓 No.135（納尼亞禮物）、
         桃樂斯 No.103 / 壞女巫 No.104 / 白牌 No.105（綠野仙蹤轉化）、
         秦始皇 No.132 / 項少龍 No.133（尋秦記）、超級黑商 No.48。
   依賴 core assets/skills33.js 提供 window.HK33.register(name, handler)
   同 HK33.H helpers；core 未載入時自建最小 HK33（register 排隊 + H 後備實作），
   之後 core 載入若覆寫 HK33，須自行接管 HK33.handlers。
   狀態全部放 g.s33.b3；選擇放 ch.s33[角色名]（單人角色）或
   ch.s33['seat'+座位]（多持有人：禮物道具／白牌形態／黑商道具收受者）。
   白天整合資料：g.s33.b3.giftPrinceSeat / princeSeat / robotSeat /
   assassinMarks / princePrompt / robotPrompt / terracottaSaved；
   day.html 用 HK33.b3Day.{princePrompt,usePrince,robotPrompt,useRobot,shoot}。
   第八批定案（2026-12-18 Leung 64 條跟建議）：
   - N1A 無敵盾收到後第一晚自動生效；N2A 毒藥第 2 夜後收到可即用、
     炸彈逐晚傳（下一個人下晚先收到，唔同晚即傳）；N3A 熊貓首夜可用；
     N4A 白貓自爆唔延遲；N5A 王子逆轉取消刺客標記；N6A 王子本人
     被放逐先發動；N7A 派禮物者死未派禮物消失；N8A 禮物槍除毒死都開。
   - S1A/S2A 黑商神坑（core pitOf）；S3A 入狼隊見面有刀權；
     S4B 異形票狼王翌晚揀殺唔殺（Bot 傾向率 TUNING_ALIEN_KILL）；
     S5A/S6A/S7A/S8A 收受者唔知黑商、黑商只知陣營、唔派自己、可留用。
   - Q1A 焚書被救照永久失技；Q2A+Q2bB 焚狼翌日白天死、可發言唔投票；
     Q3A 兵馬俑守自己免放逐；Q4A 守非狼失效秦唔知；Q5A 秦/項只限
     被刀/放逐開槍；Q6A 獨立勝即刻完；Q7A 穿越告全部死亡號碼；
     Q8A 特殊互動跟原文。
   - O1A 查驗轉化同晚兩步；O2A 轉化失敗唔消耗；O3A 雙轉化白牌死
     雙方消耗；O4A 自動轉化 5 條；O5A 形態即揀當晚可用；
     O6C 機械人揀發動先一齊死；O7A 帶刀順序（core knifeWolves +
     refreshKnife）；O8A 白牌未轉化民邊（core pitOf）；O9A 稻草人守包毒。
   平衡只調 Bot 傾向（TUNING_* 常數），唔改組成/鎖定規則。
*/
(function (root) {
  "use strict";

  /* ---------- HK33 / helpers 後備 ---------- */
  var HK33 = root.HK33;
  if (!HK33) {
    HK33 = root.HK33 = { handlers: {}, _queue: [] };
    HK33.register = function (name, handler) {
      HK33.handlers[name] = handler; HK33._queue.push([name, handler]);
    };
  }
  function gameApi() { return root.HKGame || null; }
  var H = HK33.H || {};
  H.alive = H.alive || function (g) { return g.players.filter(function (p) { return p.alive; }); };
  H.aliveSeats = H.aliveSeats || function (g) { return H.alive(g).map(function (p) { return p.seat; }); };
  H.player = H.player || function (g, seat) { return g.players[seat - 1] || null; };
  H.byRole = H.byRole || function (g, role) {
    return H.alive(g).filter(function (p) { return p.role === role; })[0] || null;
  };
  H.anyByRole = H.anyByRole || function (g, role) {
    return g.players.filter(function (p) { return p.role === role; })[0] || null;
  };
  H.isWolfRole = H.isWolfRole || function (r) {
    var api = gameApi(); return api ? api.isWolf(r) : false;
  };
  H.eff = H.eff || function (g, p) { return p.faction === "wolf" ? "wolf" : (p.faction === "third" ? "third" : "good"); };
  H.pick = H.pick || function (arr, rnd) { return arr[Math.floor((rnd || Math.random)() * arr.length)]; };
  H.shuffle = H.shuffle || function (arr, rnd) {
    var a = arr.slice(); rnd = rnd || Math.random;
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  };
  H.randSeat = H.randSeat || function (g, rnd, filterFn) {
    var pool = H.aliveSeats(g).filter(filterFn || function () { return true; });
    return pool.length ? H.pick(pool, rnd) : 0;
  };
  H.note = H.note || function (g, text) {
    if (!g.log) g.log = []; g.log.push(text);
    if (!g.timeline) g.timeline = [];
    g.timeline.push({ kind: "s33-b3", day: g.day, text: text });
  };
  H.die = H.die || function (g, seat, reason, rnd) {
    var api = gameApi(), p = H.player(g, seat);
    if (!p || !p.alive) return [];
    if (api && api.resolveDeath) return api.resolveDeath(g, seat, reason, rnd || Math.random, {});
    p.alive = false; p.deathReason = reason || "";
    return [seat];
  };
  HK33.H = H;

  /* ---------- 常數 ---------- */
  var GIFTS = ["毒藥", "無敵盾", "獵槍", "白貓", "刺客", "王子", "炸彈"];
  var FORMS = ["稻草人", "機械人", "獅子"];
  /* Bot 平衡傾向（第八批）：壞女巫轉化率、機械人非放逐引爆率、
     異形票狼王落殺率、秦焚書率。只影響 Bot，唔改規則。 */
  var TUNING_BADWITCH_CONVERT = 0.62;
  var TUNING_ROBOT_BOMB = 0.55;
  var TUNING_ALIEN_KILL = 0.75;
  var TUNING_QIN_BURN = 0.75;
  var GOD_ROLES = ["預言家", "女巫", "獵人", "守衛", "騎士", "白癡", "魔術師", "通靈師",
    "攝夢人", "守墓人", "烏鴉", "黑市商人", "丘比特", "獵魔人", "王子", "神父", "舞者",
    "熊", "獅子", "熊貓", "桃樂斯", "項少龍", "幻影侍衞", "聖僧", "聖徒", "超級黑商"];

  /* ---------- 狀態 ---------- */
  function S(g) {
    if (!g.s33) g.s33 = {};
    if (!g.s33.knifeUnlocked) g.s33.knifeUnlocked = {};
    if (!g.s33.b3) {
      g.s33.b3 = {
        gifts: { lion: [], whiteWitch: [], panda: null, drawn: false,
                 lionGiven: {}, wwGiven: {}, holders: {} },
        shieldActive: {},            // seat -> 生效夜晚 day
        bomb: null,                  // {holder, stage:1|2, chain:[], receivedDay}
        assassinMarks: [],           // {holder,target,day,dueNight,source}
        giftPrinceSeat: 0, princeSeat: 0, princePrompt: null, princeRevote: null,
        whiteCatPending: [],         // {seat,reason,sinceDay,fromExile}
        catExpiring: {},
        white: {},                   // seat -> {faction,form,convertedBy,convertedNight,formPending}
        dorothy: { used: false, checks: [] },
        badWitch: { used: false, checks: [] },
        whiteAutoDone: false, whiteDeathsEarly: 0, whiteDeadCounted: {},
        whiteExiledDay1: false, whiteMilk: false,
        robotSeat: 0, robotUsed: false, robotVoters: [], robotPrompt: null,
        qin: { burnUsed: false, terracottaUsed: false, terracottaSeat: 0, burnWolfDeath: null,
               exileImmuneDay: 0, exileImmuneSeat: 0, pendingBurn: 0 },
        xiang: { travelUsed: false, historyUsed: false, checks: [], predicted: [] },
        trader: { given: {}, informed: false, faction: null, alienVoteUnlocked: false },
        private: {}, skillLost: {},  // seat -> [私密訊息]；Q1 焚書永久失技
        qinWin: false, xiangWin: false, winKind: null,
        terracottaSaved: 0, lastExileVotes: null
      };
    }
    return g.s33.b3;
  }
  function priv(g, seat, text) {
    var b = S(g);
    if (!b.private[seat]) b.private[seat] = [];
    b.private[seat].push({ day: g.day, text: text });
  }
  function note(g, ctx, text) {
    if (ctx && ctx.notes) ctx.notes.push(text);
    H.note(g, text);
  }
  function aliveP(g, seat) { var p = seat && H.player(g, seat); return p && p.alive ? p : null; }
  function susp(g, seat) { return (g.suspicionScore && g.suspicionScore[seat]) || 0; }
  function trust(g, seat) { return (g.trustScore && g.trustScore[seat]) || 0; }
  function topBy(g, seats, scoreFn, rnd) {
    if (!seats.length) return 0;
    var sorted = seats.slice().sort(function (a, b) { return scoreFn(b) - scoreFn(a) || a - b; });
    var best = scoreFn(sorted[0]);
    var top = sorted.filter(function (s) { return scoreFn(s) >= best - 4; });
    return rnd ? H.pick(top, rnd) : top[0];
  }

  /* 有效陣營（唔經 H.eff，避免 core eff 回呼 handler 造成遞迴） */
  function factionOf(g, p) {
    if (!p) return null;
    var b = S(g);
    if (p.role === "白牌") {
      var w = b.white[p.seat];
      if (w && w.faction) return w.faction;
      if (p.faction === "wolf" || p.faction === "good") {
        /* 已自動轉化但 white 表未記（例如 role 已改）時跟 p.faction */
        if (w && w.auto) return p.faction;
      }
      return "third";
    }
    if (p.role === "超級黑商") return b.trader.faction || "good";
    if (p.role === "白女巫" || p.role === "壞女巫" || p.role === "秦始皇") return "wolf";
    if (p.role === "獅子" || p.role === "熊貓" || p.role === "桃樂斯" || p.role === "項少龍") return "good";
    if (p.faction === "wolf") return "wolf";
    if (p.faction === "third") return "third";
    return "good";
  }
  function isGodRole(r) { return GOD_ROLES.indexOf(r) !== -1; }

  /* ---------- 禮物持有 ---------- */
  function addHolder(g, seat, gift, from) {
    var b = S(g);
    if (!b.gifts.holders[seat]) b.gifts.holders[seat] = [];
    var item = { gift: gift, from: from, day: g.day, used: false };
    b.gifts.holders[seat].push(item);
    if (gift === "王子") { b.giftPrinceSeat = seat; b.princeSeat = seat; }
    if (gift === "炸彈") {
      b.bomb = { holder: seat, stage: 1, chain: [seat], receivedDay: g.day };
    }
    return item;
  }
  function holderItem(g, seat, gift) {
    var list = S(g).gifts.holders[seat] || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].gift === gift && !list[i].used) return list[i];
    }
    return null;
  }
  function holdersOf(g, gift) {
    var b = S(g), out = [];
    Object.keys(b.gifts.holders).forEach(function (seat) {
      if (holderItem(g, +seat, gift) && aliveP(g, +seat)) out.push(+seat);
    });
    return out;
  }

  /* ---------- 刀權解鎖 ---------- */
  function refreshKnife(g) {
    var b = S(g);
    var qin = H.anyByRole(g, "秦始皇");
    if (qin) {
      var deadWolves = g.players.filter(function (p) {
        return !p.alive && p.seat !== qin.seat && factionOf(g, p) === "wolf";
      }).length;
      g.s33.knifeUnlocked[qin.seat] = deadWolves >= 3;
    }
    var ww = H.anyByRole(g, "白女巫");
    if (ww) g.s33.knifeUnlocked[ww.seat] = false; /* 白女巫永不落刀／唔自爆 */
    /* O7A 綠野帶刀順序：小狼 ＞ 無技能白牌小狼＋壞女巫 ＞ 有技能白牌狼。
       knifeUnlocked 跟層級開：該層之前嘅狼死晒先解鎖。 */
    var badWitch = H.anyByRole(g, "壞女巫");
    var tier1Alive = g.players.some(function (p) {
      return p.alive && p.role === "狼人" &&
        !(b.white[p.seat] && b.white[p.seat].auto);
    });
    var tier2Alive = g.players.some(function (p) {
      return p.alive && (p.role === "壞女巫" ||
        (b.white[p.seat] && b.white[p.seat].auto &&
         b.white[p.seat].faction === "wolf"));
    });
    if (badWitch) g.s33.knifeUnlocked[badWitch.seat] = !tier1Alive;
    Object.keys(b.white).forEach(function (seat) {
      var w = b.white[seat];
      if (w.faction === "wolf") {
        g.s33.knifeUnlocked[seat] = w.auto ? !tier1Alive
          : (!tier1Alive && !tier2Alive);
      }
    });
    var trader = H.anyByRole(g, "超級黑商");
    if (trader) g.s33.knifeUnlocked[trader.seat] = b.trader.faction === "wolf";
  }

  /* ---------- init ---------- */
  function init(g, rnd) {
    rnd = rnd || Math.random;
    var b = S(g);
    var lion = H.anyByRole(g, "獅子"), ww = H.anyByRole(g, "白女巫"),
        panda = H.anyByRole(g, "熊貓");
    if ((lion || ww || panda) && !b.gifts.drawn) {
      var deck = H.shuffle(GIFTS, rnd);
      b.gifts.lion = deck.slice(0, 3);
      b.gifts.whiteWitch = deck.slice(3, 6);
      b.gifts.panda = deck[6];
      b.gifts.drawn = true;
      if (panda) {
        var saveDay = g.day; g.day = 0; /* 開局持有：首夜可用 */
        addHolder(g, panda.seat, b.gifts.panda, "熊貓");
        g.day = saveDay;
        priv(g, panda.seat, "熊貓開局持有禮物「" + b.gifts.panda + "」");
      }
      if (lion) priv(g, lion.seat, "獅子禮物：" + b.gifts.lion.join("、"));
      if (ww) {
        priv(g, ww.seat, "白女巫禮物：" + b.gifts.whiteWitch.join("、"));
        b.whiteWitchKnownWolves = g.players.filter(function (p) {
          return p.role === "狼人";
        }).map(function (p) { return p.seat; });
        priv(g, ww.seat, "已知小狼：" + b.whiteWitchKnownWolves.join("、") + "號");
      }
    }
    g.players.forEach(function (p) {
      if (p.role === "白牌" && !b.white[p.seat]) {
        b.white[p.seat] = { faction: null, form: null, convertedBy: null,
                            convertedNight: 0, formPending: false, auto: false };
      }
    });
    refreshKnife(g);
    return b;
  }

  /* ---------- 選擇讀取 ---------- */
  function choice(ch, role, seat) {
    if (!ch) return {};
    if (!ch.s33) ch.s33 = {};
    var bySeat = seat ? ch.s33["seat" + seat] : null;
    var byRole = role ? ch.s33[role] : null;
    var out = {}, k;
    if (byRole) for (k in byRole) out[k] = byRole[k];
    if (bySeat) for (k in bySeat) out[k] = bySeat[k];
    return out;
  }
  function setChoice(c, role, seat, obj) {
    if (!c.s33) c.s33 = {};
    if (role) c.s33[role] = obj;
    if (seat) c.s33["seat" + seat] = obj;
    return obj;
  }
  function redirSwap(ch, seat) {
    var sw = ch && ch.magicianSwap;
    if (!seat || !sw || sw.length !== 2) return seat || 0;
    if (seat === sw[0]) return sw[1];
    if (seat === sw[1]) return sw[0];
    return seat;
  }
  function protectedBy(ctx, seat) {
    return !!(ctx && ctx.protect && ctx.protect.indexOf(seat) !== -1);
  }
  function poisonImmune(ctx, seat) {
    return !!(ctx && ctx.poisonImmune && ctx.poisonImmune.indexOf(seat) !== -1);
  }
  function isPoisonReason(r) { return /毒/.test(r || ""); }
  function isDreamReason(r) { return /夢/.test(r || ""); }

  /* ---------- 白牌轉化 ---------- */
  function convertWhite(g, seat, faction, by, formChoice, rnd) {
    var b = S(g), p = H.player(g, seat);
    if (!p || p.role !== "白牌") return false;
    if (!b.white[seat]) b.white[seat] = { faction: null, form: null };
    var w = b.white[seat];
    if (w.faction) return false;
    w.faction = faction; w.convertedBy = by; w.convertedNight = g.day;
    p.faction = faction;
    if (formChoice && FORMS.indexOf(formChoice) !== -1) {
      w.form = formChoice; w.formPending = false;
    } else if (p.isMe || seat === g.mySeat) {
      w.formPending = true; /* 玩家下晚揀形態；bot 即刻隨機 */
      w.form = null;
    } else {
      w.form = H.pick(FORMS, rnd); w.formPending = false;
    }
    if (w.form === "機械人") b.robotSeat = seat;
    if (faction === "wolf") g.s33.knifeUnlocked[seat] = false;
    priv(g, seat, "你已被" + by + "轉化為" + (faction === "wolf" ? "狼陣營" : "神職") +
         (w.form ? "，形態「" + w.form + "」" : "，請揀形態"));
    refreshKnife(g);
    return true;
  }
  function whiteSeats(g) {
    return g.players.filter(function (p) { return p.role === "白牌"; })
      .map(function (p) { return p.seat; });
  }
  function countWhiteEarlyDeaths(g) {
    var b = S(g);
    if (g.day > 2) return;
    whiteSeats(g).forEach(function (seat) {
      var p = H.player(g, seat);
      if (p && !p.alive && !b.whiteDeadCounted[seat]) {
        b.whiteDeadCounted[seat] = 1;
        b.whiteDeathsEarly++;
        /* O4A 奶穿只計白牌本人奶穿死，唔係全場任何奶穿 */
        if (g.lastNight && g.lastNight.milkThrough &&
            g.lastNight.milkVictim === seat) b.whiteMilk = true;
      }
    });
  }
  /* 首兩晚後自動轉化（codex 5 條，近似奶穿判定見檔頭） */
  function whiteAutoConvert(g, rnd, ctx) {
    var b = S(g);
    if (b.whiteAutoDone || !whiteSeats(g).length) return [];
    b.whiteAutoDone = true;
    countWhiteEarlyDeaths(g);
    var deaths = [];
    var converted = whiteSeats(g).filter(function (s) {
      return b.white[s] && b.white[s].faction && !b.white[s].auto;
    });
    var rest = whiteSeats(g).filter(function (s) {
      return aliveP(g, s) && !(b.white[s] && b.white[s].faction);
    });
    function autoTo(seat, kind) {
      var p = H.player(g, seat);
      b.white[seat].auto = true;
      if (kind === "wolf") {
        b.white[seat].faction = "wolf"; p.role = "狼人"; p.faction = "wolf";
        priv(g, seat, "白牌自動轉化：小狼");
      } else {
        b.white[seat].faction = "good"; p.role = "平民"; p.faction = "good";
        priv(g, seat, "白牌自動轉化：平民");
      }
    }
    if (!rest.length) return deaths;
    /* 奶穿 2 白 → 剩低嗰張死 */
    if (b.whiteDeathsEarly >= 2 && b.whiteMilk) {
      rest.forEach(function (s) {
        note(g, ctx, s + "號白牌奶穿連鎖出局");
        H.die(g, s, "奶穿", rnd).forEach(function (d) { deaths.push(d); });
      });
      return deaths;
    }
    /* 白牌首日被放逐／奶穿，且兩晚只轉化 1 張 → 另一張變相反陣營 */
    if ((b.whiteExiledDay1 || b.whiteMilk) && converted.length === 1 && rest.length === 1) {
      var cf = b.white[converted[0]].faction;
      autoTo(rest[0], cf === "good" ? "wolf" : "good");
      note(g, ctx, rest[0] + "號白牌自動轉化（相反陣營）");
      return deaths;
    }
    if (converted.length === 0) {
      rest.forEach(function (s) {
        note(g, ctx, s + "號白牌無人轉化，出局");
        H.die(g, s, "白牌消散", rnd).forEach(function (d) { deaths.push(d); });
      });
    } else if (converted.length === 1) {
      var shuffled = H.shuffle(rest, rnd);
      if (shuffled[0]) autoTo(shuffled[0], "wolf");
      shuffled.slice(1).forEach(function (s) { autoTo(s, "good"); });
      note(g, ctx, "剩餘白牌自動轉化：一小狼一平民");
    } else {
      rest.forEach(function (s) { autoTo(s, "good"); });
      note(g, ctx, "剩餘白牌自動轉化：平民");
    }
    refreshKnife(g);
    return deaths;
  }

  /* ---------- bot ---------- */
  function bot(g, c, rnd) {
    rnd = rnd || Math.random;
    init(g, rnd);
    var b = S(g);
    if (!c.s33) c.s33 = {};
    var alive = H.aliveSeats(g);
    function notMe(seat) { return seat !== g.mySeat; }

    /* 獅子：派畀高信任、未派過、非自己 */
    var lion = H.byRole(g, "獅子");
    if (lion && notMe(lion.seat) && b.gifts.lion.length) {
      var pool = alive.filter(function (s) {
        return s !== lion.seat && !b.gifts.lionGiven[s];
      });
      if (pool.length) {
        var lionTarget = topBy(g, pool, function (s) { return trust(g, s); }, rnd);
        /* Bot 派禮傾向：高信任位優先派防禦禮物（盾/白貓/王子） */
        var pref = ["無敵盾", "白貓", "王子", "獵槍", "刺客", "毒藥", "炸彈"];
        var lionGift = pref.filter(function (x) {
          return b.gifts.lion.indexOf(x) !== -1; })[0] || H.pick(b.gifts.lion, rnd);
        setChoice(c, "獅子", lion.seat, { gift: lionGift, target: lionTarget });
      }
    }
    /* 白女巫：優先派畀已知小狼，否則自己（未派過） */
    var ww = H.byRole(g, "白女巫");
    if (ww && notMe(ww.seat) && b.gifts.whiteWitch.length) {
      var wolves = (b.whiteWitchKnownWolves || []).filter(function (s) {
        return aliveP(g, s) && !b.gifts.wwGiven[s];
      });
      var target = wolves.length ? H.pick(wolves, rnd)
        : (!b.gifts.wwGiven[ww.seat] ? ww.seat
           : H.randSeat(g, rnd, function (s) { return !b.gifts.wwGiven[s]; }));
      if (target) {
        setChoice(c, "白女巫", ww.seat, {
          gift: H.pick(b.gifts.whiteWitch, rnd), target: target
        });
      }
    }
    /* 桃樂斯／壞女巫：首兩晚查 3、轉化查中嘅白牌 */
    [["桃樂斯", b.dorothy], ["壞女巫", b.badWitch]].forEach(function (pair) {
      var actor = H.byRole(g, pair[0]), st = pair[1];
      if (!actor || !notMe(actor.seat) || g.day > 2 || st.used) return;
      var checked = {};
      st.checks.forEach(function (x) { x.seats.forEach(function (s) { checked[s] = 1; }); });
      var pool2 = alive.filter(function (s) { return s !== actor.seat && !checked[s]; });
      var checks = H.shuffle(pool2, rnd).slice(0, 3);
      var whiteHit = checks.filter(function (s) {
        var p = H.player(g, s);
        return p.role === "白牌" && !(b.white[s] && b.white[s].faction);
      });
      var convertSeat = whiteHit.length ? whiteHit[0] : 0;
      /* Bot 傾向：壞女巫有時留手唔轉（平衡綠野狼勝率） */
      if (pair[0] === "壞女巫" && convertSeat && rnd() >= TUNING_BADWITCH_CONVERT)
        convertSeat = 0;
      setChoice(c, pair[0], actor.seat, {
        check: checks, convert: convertSeat
      });
    });
    /* 白牌 bot 預揀形態 + 形態行動 */
    whiteSeats(g).forEach(function (seat) {
      if (!aliveP(g, seat) || !notMe(seat)) return;
      var w = b.white[seat] || {};
      var obj = choice(c, null, seat);
      if (!w.form) obj.form = H.pick(FORMS, rnd);
      if (w.form === "稻草人" || (!w.faction && obj.form === "稻草人")) {
        var same = alive.filter(function (s) {
          return factionOf(g, H.player(g, s)) === (w.faction || "third") || s === seat;
        });
        obj.guard = H.shuffle(same.length ? same : alive, rnd).slice(0, 2);
        if (obj.guard.indexOf(seat) === -1 && obj.guard.length) obj.guard[0] = seat;
      }
      if (w.form === "獅子") {
        var others = alive.filter(function (s) { return s !== seat; });
        obj.hunt = w.faction === "wolf"
          ? topBy(g, others.filter(function (s) {
              return factionOf(g, H.player(g, s)) !== "wolf";
            }), function (s) { return trust(g, s); }, rnd)
          : topBy(g, others, function (s) { return susp(g, s); }, rnd);
      }
      setChoice(c, null, seat, obj);
    });
    /* 秦始皇 */
    var qin = H.byRole(g, "秦始皇");
    if (qin && notMe(qin.seat)) {
      var goods = alive.filter(function (s) {
        return s !== qin.seat && factionOf(g, H.player(g, s)) !== "wolf";
      });
      if (!b.qin.burnUsed && g.day >= 2 && goods.length && rnd() < TUNING_QIN_BURN) {
        setChoice(c, "秦始皇", qin.seat, {
          action: "burn",
          target: topBy(g, goods, function (s) { return trust(g, s); }, rnd)
        });
      } else if (!b.qin.terracottaUsed) {
        var mates = alive.filter(function (s) {
          return s !== qin.seat && factionOf(g, H.player(g, s)) === "wolf";
        });
        setChoice(c, "秦始皇", qin.seat, {
          action: "terracotta",
          target: mates.length && rnd() < 0.7 ? H.pick(mates, rnd) : qin.seat
        });
      } else if (!b.qin.burnUsed && goods.length) {
        setChoice(c, "秦始皇", qin.seat, {
          action: "burn",
          target: topBy(g, goods, function (s) { return trust(g, s); }, rnd)
        });
      }
    }
    /* 項少龍 */
    var xiang = H.byRole(g, "項少龍");
    if (xiang && notMe(xiang.seat)) {
      var predicted = [];
      if (c.wolfVictim) predicted.push(c.wolfVictim);
      if (c.witchPoison) predicted.push(c.witchPoison);
      var qinBotChoice = c.s33 && c.s33["秦始皇"];
      if (qinBotChoice && qinBotChoice.action === "burn" && qinBotChoice.target)
        predicted.push(qinBotChoice.target); /* Q7A 全部死亡號碼 */
      if (!b.xiang.travelUsed && predicted.length &&
          (predicted.indexOf(xiang.seat) !== -1 || g.day >= 2)) {
        var save = predicted.indexOf(xiang.seat) !== -1 ? xiang.seat
          : topBy(g, predicted.filter(function (s) { return aliveP(g, s); }),
                  function (s) { return trust(g, s); }, rnd);
        setChoice(c, "項少龍", xiang.seat, { action: "travel", target: save });
      } else if (!b.xiang.historyUsed) {
        var others2 = alive.filter(function (s) { return s !== xiang.seat; });
        setChoice(c, "項少龍", xiang.seat, {
          action: "history",
          target: topBy(g, others2, function (s) { return susp(g, s); }, rnd),
          swap: H.shuffle(alive, rnd).slice(0, 2)
        });
      } else if (!b.xiang.travelUsed) {
        setChoice(c, "項少龍", xiang.seat, {
          action: "travel",
          target: topBy(g, alive, function (s) { return trust(g, s); }, rnd)
        });
      }
    }
    /* 超級黑商首夜派三道具畀高信任三人 */
    var trader = H.byRole(g, "超級黑商");
    if (trader && notMe(trader.seat) && g.day === 1 && !b.trader.given.check) {
      var pool3 = alive.filter(function (s) { return s !== trader.seat; });
      var picks = H.shuffle(pool3, rnd).slice(0, 3); /* 首夜無資訊，隨機三人 */
      if (picks.length === 3) {
        setChoice(c, "超級黑商", trader.seat, {
          check: picks[0], poison: picks[1], gun: picks[2]
        });
      }
    }
    /* 禮物道具持有人（bot） */
    Object.keys(b.gifts.holders).forEach(function (seatStr) {
      var seat = +seatStr;
      if (!aliveP(g, seat) || !notMe(seat)) return;
      var obj = choice(c, null, seat);
      var me = H.player(g, seat), myFac = factionOf(g, me);
      var poison = holderItem(g, seat, "毒藥");
      if (poison && g.day >= 2) {
        var pool4 = alive.filter(function (s) { return s !== seat; });
        obj.giftPoison = myFac === "wolf"
          ? topBy(g, pool4.filter(function (s) {
              return factionOf(g, H.player(g, s)) !== "wolf";
            }), function (s) { return trust(g, s); }, rnd)
          : topBy(g, pool4, function (s) { return susp(g, s); }, rnd);
        if (myFac !== "wolf" && susp(g, obj.giftPoison) < 30 && g.day < 4) obj.giftPoison = 0;
      }
      if (b.bomb && b.bomb.holder === seat) {
        var pool5 = alive.filter(function (s) { return s !== seat; });
        obj.bombPass = myFac === "wolf"
          ? topBy(g, pool5.filter(function (s) {
              return factionOf(g, H.player(g, s)) !== "wolf";
            }), function (s) { return trust(g, s); }, rnd)
          : topBy(g, pool5, function (s) { return susp(g, s); }, rnd);
      }
      setChoice(c, null, seat, obj);
    });
    /* 黑商道具收受者（bot）：第 2 夜起查驗／毒 */
    if (g.day >= 2) {
      ["check", "poison"].forEach(function (kind) {
        var seat = b.trader.given[kind];
        if (!seat || !aliveP(g, seat) || !notMe(seat)) return;
        if (b.trader["used_" + kind]) return;
        var obj = choice(c, null, seat);
        var pool6 = alive.filter(function (s) { return s !== seat; });
        var t = topBy(g, pool6, function (s) { return susp(g, s); }, rnd);
        if (kind === "check") obj.traderCheck = t;
        else if (susp(g, t) >= 30 || g.day >= 4) obj.traderPoison = t;
        setChoice(c, null, seat, obj);
      });
    }
    return c;
  }

  /* ---------- pre ---------- */
  function giveGift(g, giverRole, giver, ch, rnd, ctx) {
    var b = S(g);
    var isLion = giverRole === "獅子";
    var stock = isLion ? b.gifts.lion : b.gifts.whiteWitch;
    var given = isLion ? b.gifts.lionGiven : b.gifts.wwGiven;
    if (!giver || !stock.length) return;
    var cc = choice(ch, giverRole, giver.seat);
    var gift = cc.gift, target = cc.target;
    if (!gift || stock.indexOf(gift) === -1) gift = stock[0];
    if (!target || !aliveP(g, target) || given[target]) return;
    if (isLion && target === giver.seat) return; /* 獅子唔派自己 */
    stock.splice(stock.indexOf(gift), 1);
    given[target] = gift;
    var want = isLion ? "good" : "wolf";
    if (factionOf(g, H.player(g, target)) === want) {
      addHolder(g, target, gift, giverRole);
      priv(g, target, "你收到禮物「" + gift + "」");
      /* N2A 炸彈逐晚傳：今晚收到，下晚先傳畀下一個人（唔同晚即傳） */
    }
    /* 派錯陣營：禮物消耗、對方收唔到、派發者唔知結果（唔出 note） */
  }
  function passBomb(g, to, rnd, ctx, sameNight) {
    var b = S(g);
    if (!b.bomb || !aliveP(g, to) || to === b.bomb.holder) return;
    b.bomb.chain.push(to);
    b.bomb.holder = to;
    b.bomb.stage++;
    b.bomb.receivedDay = g.day;
    priv(g, to, "炸彈傳到你手（第 " + b.bomb.stage + " 手）");
    if (b.bomb.stage >= 3) {
      b.bomb.detonate = to; /* post 結算，俾盾／守護擋 */
    }
  }

  function pre(g, ch, rnd, ctx) {
    rnd = rnd || Math.random;
    ctx = ctx || { protect: [], poisonImmune: [], extraKills: [], notes: [] };
    ctx.protect = ctx.protect || []; ctx.poisonImmune = ctx.poisonImmune || [];
    ctx.extraKills = ctx.extraKills || []; ctx.notes = ctx.notes || [];
    init(g, rnd);
    var b = S(g);
    if (g.day >= 3 && !b.whiteAutoDone && whiteSeats(g).length) {
      whiteAutoConvert(g, rnd, ctx);
    }
    refreshKnife(g);
    /* Q1A 焚書永久失技：失技神職夜晚選擇清零 */
    Object.keys(b.skillLost || {}).forEach(function (seatStr) {
      var lp = H.player(g, +seatStr);
      if (!lp) return;
      if (lp.role === "預言家") ch.seerTarget = 0;
      if (lp.role === "通靈師") ch.psychicTarget = 0;
      if (lp.role === "女巫") { ch.witchSave = false; ch.witchPoison = 0; }
      if (lp.role === "守衛") ch.guardProtect = 0;
      if (lp.role === "攝夢人") ch.dreamTarget = 0;
      if (lp.role === "夢魘" && ch.s33) ch.s33["夢魘"] = {};
    });

    /* 1) 獅子先派、2) 白女巫後派 */
    giveGift(g, "獅子", H.byRole(g, "獅子"), ch, rnd, ctx);
    giveGift(g, "白女巫", H.byRole(g, "白女巫"), ch, rnd, ctx);

    /* 無敵盾：收到後第一晚自動生效 */
    holdersOf(g, "無敵盾").forEach(function (seat) {
      var item = holderItem(g, seat, "無敵盾");
      if (item && item.day < g.day) {
        item.used = true;
        b.shieldActive[seat] = g.day;
        if (ctx.protect.indexOf(seat) === -1) ctx.protect.push(seat);
        if (ctx.poisonImmune.indexOf(seat) === -1) ctx.poisonImmune.push(seat);
        priv(g, seat, "無敵盾今晚生效");
      }
    });

    /* 炸彈傳遞（已持有者；同晚新收到嘅 bot 已喺 giveGift 處理） */
    if (b.bomb && b.bomb.stage < 3 && b.bomb.receivedDay < g.day) {
      var holder = b.bomb.holder;
      if (aliveP(g, holder)) {
        var bc = choice(ch, H.player(g, holder).role, holder);
        var to = bc.bombPass;
        if (!to || !aliveP(g, to) || to === holder) {
          if (holder !== g.mySeat) {
            to = H.randSeat(g, rnd, function (s) { return s !== holder; });
          }
        }
        if (to) passBomb(g, to, rnd, ctx, false);
      } else {
        b.bomb = null; /* 持有人已死，炸彈失效 */
      }
    }

    /* 3) 桃樂斯／壞女巫查驗 + 轉化（首兩晚） */
    var conversions = [];
    [["桃樂斯", b.dorothy, "good"], ["壞女巫", b.badWitch, "wolf"]].forEach(function (pair) {
      var actor = H.byRole(g, pair[0]), st = pair[1];
      if (!actor || g.day > 2 || st.used) return;
      var cc = choice(ch, pair[0], actor.seat);
      var checks = (cc.check || []).filter(function (s) {
        return aliveP(g, s) && s !== actor.seat;
      }).slice(0, 3);
      if (checks.length) {
        st.checks.push({ day: g.day, seats: checks.slice() });
        checks.forEach(function (s) {
          var isWhite = H.player(g, s).role === "白牌" &&
                        !(b.white[s] && b.white[s].faction);
          priv(g, actor.seat, "查驗 " + s + "號：" + (isWhite ? "白牌" : "唔係白牌"));
        });
      }
      if (cc.convert && aliveP(g, cc.convert)) {
        conversions.push({ by: pair[0], faction: pair[2], seat: cc.convert, actor: actor.seat });
      }
    });
    if (conversions.length === 2 && conversions[0].seat === conversions[1].seat) {
      var victim = conversions[0].seat;
      b.dorothy.used = true; b.badWitch.used = true;
      if (H.player(g, victim).role === "白牌") {
        b.pendingWhiteDeath = victim;
        note(g, ctx, victim + "號白牌雙重轉化衝突");
      }
    } else {
      conversions.forEach(function (cv) {
        var p = H.player(g, cv.seat);
        if (p.role === "白牌" && !(b.white[cv.seat] && b.white[cv.seat].faction)) {
          var formPref = choice(ch, "白牌", cv.seat).form;
          if (convertWhite(g, cv.seat, cv.faction, cv.by, formPref, rnd)) {
            if (cv.by === "桃樂斯") b.dorothy.used = true; else b.badWitch.used = true;
            priv(g, cv.actor, "轉化成功：" + cv.seat + "號");
          }
        } else {
          priv(g, cv.actor, "轉化失敗：" + cv.seat + "號唔係未轉化白牌");
        }
      });
    }

    /* 白牌形態行動：稻草人守 2（異陣營唔受守）、獅子隔晚獵 */
    b.pendingHunts = [];
    whiteSeats(g).forEach(function (seat) {
      var w = b.white[seat];
      if (!w || !w.faction || !aliveP(g, seat)) return;
      var cc = choice(ch, "白牌", seat);
      if (w.formPending && cc.form && FORMS.indexOf(cc.form) !== -1) {
        w.form = cc.form; w.formPending = false;
        if (w.form === "機械人") b.robotSeat = seat;
      }
      if (w.form === "稻草人") {
        var guards = (cc.guard || []).slice(0, 2);
        if (!guards.length && seat !== g.mySeat) {
          guards = [seat, topBy(g, H.aliveSeats(g).filter(function (s) {
            return s !== seat && factionOf(g, H.player(g, s)) === w.faction;
          }), function (s) { return trust(g, s); }, rnd)].filter(Boolean);
        }
        guards.forEach(function (s) {
          if (aliveP(g, s) && factionOf(g, H.player(g, s)) === w.faction) {
            if (ctx.protect.indexOf(s) === -1) ctx.protect.push(s);
            /* O9A 稻草人守護包毒（刀、毒、獵） */
            if (ctx.poisonImmune.indexOf(s) === -1) ctx.poisonImmune.push(s);
          }
        });
      }
      if (w.form === "獅子" && (g.day - w.convertedNight) % 2 === 0) {
        var hunt = cc.hunt;
        if ((!hunt || !aliveP(g, hunt) || hunt === seat) && seat !== g.mySeat) {
          var others = H.aliveSeats(g).filter(function (s) { return s !== seat; });
          hunt = w.faction === "wolf"
            ? topBy(g, others.filter(function (s) {
                return factionOf(g, H.player(g, s)) !== "wolf";
              }), function (s) { return trust(g, s); }, rnd)
            : topBy(g, others, function (s) { return susp(g, s); }, rnd);
        }
        if (hunt && aliveP(g, hunt) && hunt !== seat) {
          b.pendingHunts.push({ from: seat, target: hunt, faction: w.faction });
        }
      }
    });

    /* 4) 項少龍（穿越保護要喺焚書結算前入 ctx；更改史書 swap 影響全晚） */
    var xiang = H.byRole(g, "項少龍");
    if (xiang) {
      var xc = choice(ch, "項少龍", xiang.seat);
      var predicted = [];
      if (ch.wolfVictim) predicted.push(ch.wolfVictim);
      if (ch.witchPoison) predicted.push(ch.witchPoison);
      var qinChoice = choice(ch, "秦始皇", (H.byRole(g, "秦始皇") || {}).seat);
      if (qinChoice.action === "burn" && qinChoice.target) predicted.push(qinChoice.target);
      b.assassinMarks.forEach(function (m) {
        if (m.dueNight <= g.day) predicted.push(m.target); });
      if (b.bomb && b.bomb.detonate) predicted.push(b.bomb.detonate);
      predicted = predicted.filter(function (x, i) { return predicted.indexOf(x) === i; });
      b.xiang.predicted = predicted.slice();
      if (xc.action === "travel" && !b.xiang.travelUsed) {
        b.xiang.travelUsed = true;
        priv(g, xiang.seat, "穿越時空：今晚將死 " +
             (predicted.length ? predicted.join("、") + "號" : "（無）"));
        var save = xc.target;
        if (save && aliveP(g, save)) {
          if (ctx.protect.indexOf(save) === -1) ctx.protect.push(save);
          if (ctx.poisonImmune.indexOf(save) === -1) ctx.poisonImmune.push(save);
          b.xiang.savedSeat = save;
        }
      } else if (xc.action === "history" && !b.xiang.historyUsed) {
        b.xiang.historyUsed = true;
        if (xc.target && H.player(g, xc.target)) {
          var tp = H.player(g, xc.target);
          b.xiang.checks.push({ day: g.day, seat: xc.target, role: tp.role,
                                faction: factionOf(g, tp) });
          priv(g, xiang.seat, "更改史書查驗 " + xc.target + "號：" + tp.role +
               "（" + factionOf(g, tp) + "）");
        }
        if (xc.swap && xc.swap.length === 2 && xc.swap[0] !== xc.swap[1] &&
            aliveP(g, xc.swap[0]) && aliveP(g, xc.swap[1])) {
          ch.magicianSwap = xc.swap.slice();
          note(g, ctx, "項少龍更改史書：交換 " + xc.swap[0] + "號 ↔ " + xc.swap[1] + "號");
        }
      }
    }

    /* 5) 秦始皇 */
    var qin = H.byRole(g, "秦始皇");
    b.qin.pendingBurn = 0;
    if (qin) {
      var qc = choice(ch, "秦始皇", qin.seat);
      if (qc.action === "burn" && !b.qin.burnUsed && qc.target && aliveP(g, qc.target)) {
        b.qin.burnUsed = true;
        b.qin.pendingBurn = qc.target;
      } else if (qc.action === "terracotta" && !b.qin.terracottaUsed &&
                 qc.target && aliveP(g, qc.target)) {
        b.qin.terracottaUsed = true;
        b.qin.terracottaSeat = qc.target;
        /* Q4A 守中非狼隊友技能立即失效、秦唔知；Q3A 守自己都有免放逐 */
        if (factionOf(g, H.player(g, qc.target)) === "wolf") {
          if (ctx.protect.indexOf(qc.target) === -1) ctx.protect.push(qc.target);
          b.qin.exileImmuneSeat = qc.target;
          b.qin.exileImmuneDay = g.day + 1;
          priv(g, qc.target, "兵馬俑守護：明日免放逐");
        }
      }
    }

    /* 6) 超級黑商 */
    var trader = H.byRole(g, "超級黑商");
    if (trader && g.day === 1 && !b.trader.given.check) {
      var tc = choice(ch, "超級黑商", trader.seat);
      var seats = [tc.check, tc.poison, tc.gun];
      var valid = seats.every(function (s) {
        return s && aliveP(g, s) && s !== trader.seat;
      }) && seats[0] !== seats[1] && seats[0] !== seats[2] && seats[1] !== seats[2];
      if (valid) {
        b.trader.given = { check: tc.check, poison: tc.poison, gun: tc.gun };
        priv(g, tc.check, "收到通靈查驗（第2夜起可用）");
        priv(g, tc.poison, "收到女巫毒（第2夜起可用）");
        priv(g, tc.gun, "收到獵人槍（死亡時開槍）");
        if (H.player(g, tc.gun).role === "狼王") {
          b.trader.alienVoteUnlocked = true;
          priv(g, tc.gun, "異形票已解鎖：單票目標翌晚死亡");
        }
      }
    }
    if (trader && g.day >= 2 && b.trader.given.check && !b.trader.informed) {
      b.trader.informed = true;
      var recips = [b.trader.given.check, b.trader.given.poison, b.trader.given.gun]
        .map(function (s) { return H.player(g, s); }).filter(Boolean);
      var anyWolf = recips.some(function (p) { return factionOf(g, p) === "wolf"; });
      var allGood = recips.every(function (p) { return factionOf(g, p) === "good"; });
      if (allGood && !anyWolf) {
        b.trader.faction = "wolf";
        trader.faction = "wolf";
        priv(g, trader.seat, "三位收受者全好人：你加入狼隊");
      } else {
        b.trader.faction = "good";
        trader.faction = "good";
        priv(g, trader.seat, "收受者中有狼（或非全好人）：你留喺神職陣營");
      }
      refreshKnife(g);
    }
    /* 黑商收受者查驗（第2夜起，通靈：真身份） */
    if (g.day >= 2 && b.trader.given.check && !b.trader.used_check) {
      var cs = b.trader.given.check;
      if (aliveP(g, cs)) {
        var cc2 = choice(ch, H.player(g, cs).role, cs);
        if (cc2.traderCheck && H.player(g, cc2.traderCheck)) {
          b.trader.used_check = true;
          var cp = H.player(g, cc2.traderCheck);
          priv(g, cs, "通靈查驗 " + cc2.traderCheck + "號：" + cp.role);
          if (factionOf(g, cp) === "wolf" && g.suspicionScore) {
            g.suspicionScore[cc2.traderCheck] = susp(g, cc2.traderCheck) + 85;
          }
        }
      }
    }
    return ctx;
  }

  /* ---------- post ---------- */
  function nightKill(g, seat, reason, rnd, ctx, opts) {
    opts = opts || {};
    if (!aliveP(g, seat)) return [];
    if (protectedBy(ctx, seat) && !opts.ignoreProtect) return [];
    if (isPoisonReason(reason) && poisonImmune(ctx, seat)) return [];
    var p = H.player(g, seat);
    if ((p.role === "秦始皇" || p.role === "項少龍") &&
        (isPoisonReason(reason) || isDreamReason(reason))) return [];
    return H.die(g, seat, reason, rnd) || [];
  }

  function post(g, ch, res, rnd, ctx) {
    rnd = rnd || Math.random;
    ctx = ctx || { protect: [], poisonImmune: [], extraKills: [], notes: [] };
    ctx.protect = ctx.protect || []; ctx.poisonImmune = ctx.poisonImmune || [];
    ctx.notes = ctx.notes || [];
    init(g, rnd);
    var b = S(g);
    var deaths = [];
    function add(list) {
      (list || []).forEach(function (s) { if (deaths.indexOf(s) === -1) deaths.push(s); });
    }
    if (res && res.milkThrough && ch.wolfVictim && H.player(g, ch.wolfVictim) &&
        H.player(g, ch.wolfVictim).role === "白牌") b.whiteMilk = true; /* O4A */
    countWhiteEarlyDeaths(g);

    /* 雙轉化衝突白牌死 */
    if (b.pendingWhiteDeath) {
      var pwd = b.pendingWhiteDeath; b.pendingWhiteDeath = 0;
      add(nightKill(g, pwd, "轉化衝突", rnd, ctx, { ignoreProtect: true }));
    }
    /* 秦焚書坑儒 */
    if (b.qin.pendingBurn) {
      var burnTarget = redirSwap(ch, b.qin.pendingBurn);
      b.qin.pendingBurn = 0;
      var qin = H.anyByRole(g, "秦始皇");
      if (aliveP(g, burnTarget)) {
        var burnP = H.player(g, burnTarget);
        if (burnP.role === "項少龍") {
          if (qin) priv(g, qin.seat, "焚書坑儒對項少龍無效，佢係項少龍");
          note(g, ctx, "焚書坑儒無效");
        } else {
          /* Q1A 被救起照永久失技；Q8A 焚夢魘夢魘失技 */
          b.skillLost[burnTarget] = burnP.role;
          priv(g, burnTarget, "焚書坑儒：你嘅技能永久失去");
          if (protectedBy(ctx, burnTarget) || ch.guardProtect === burnTarget ||
              (ch.witchSave && ch.wolfVictim === burnTarget) ||
              (g.dreamTarget && g.dreamTarget === burnTarget)) {
            note(g, ctx, burnTarget + "號被救起，但技能永久失去（焚書坑儒）");
          } else if (factionOf(g, burnP) === "wolf") {
            /* Q2A+Q2bB 焚狼翌日白天死，可發言唔投票（game.js exileTally 結算） */
            b.qin.burnWolfDeath = { seat: burnTarget, day: g.day + 1 };
            note(g, ctx, burnTarget + "號被焚書坑儒，翌日白天死亡");
          } else {
            note(g, ctx, burnTarget + "號被焚書坑儒");
            add(nightKill(g, burnTarget, "焚書坑儒", rnd, ctx,
              { ignoreProtect: true }));
          }
        }
      }
    }
    /* 白牌獅子形態獵殺（異陣營先死） */
    (b.pendingHunts || []).forEach(function (h) {
      var target = redirSwap(ch, h.target);
      if (!aliveP(g, target) || !aliveP(g, h.from)) return;
      if (factionOf(g, H.player(g, target)) !== h.faction) {
        note(g, ctx, target + "號被獅子獵殺");
        add(nightKill(g, target, "獅子獵殺", rnd, ctx));
      }
    });
    b.pendingHunts = [];
    /* 禮物毒藥（第2夜起；收到嗰晚已過第2夜可即用） */
    holdersOf(g, "毒藥").forEach(function (seat) {
      var item = holderItem(g, seat, "毒藥");
      if (!item || g.day < 2) return;
      var cc = choice(ch, H.player(g, seat).role, seat);
      var t = redirSwap(ch, cc.giftPoison);
      /* N2A 第 2 夜後收到毒藥可即用：Bot 今晚先收到就即揀目標 */
      if (!t && item.day === g.day && seat !== g.mySeat) {
        var poolP = H.aliveSeats(g).filter(function (x) { return x !== seat; });
        t = factionOf(g, H.player(g, seat)) === "wolf"
          ? topBy(g, poolP.filter(function (x) {
              return factionOf(g, H.player(g, x)) !== "wolf"; }),
              function (x) { return trust(g, x); }, rnd)
          : topBy(g, poolP, function (x) { return susp(g, x); }, rnd);
        if (factionOf(g, H.player(g, seat)) !== "wolf" &&
            susp(g, t) < 30 && g.day < 4) t = 0;
      }
      if (t && aliveP(g, t) && t !== seat) {
        item.used = true;
        note(g, ctx, t + "號中毒（禮物毒藥）");
        add(nightKill(g, t, "毒殺", rnd, ctx, { ignoreProtect: true }));
      }
    });
    /* 黑商女巫毒（第2夜起） */
    if (g.day >= 2 && b.trader.given.poison && !b.trader.used_poison) {
      var ps = b.trader.given.poison;
      if (aliveP(g, ps)) {
        var pc = choice(ch, H.player(g, ps).role, ps);
        var pt = redirSwap(ch, pc.traderPoison);
        if (pt && aliveP(g, pt) && pt !== ps) {
          b.trader.used_poison = true;
          note(g, ctx, pt + "號中毒（黑商毒藥）");
          add(nightKill(g, pt, "毒殺", rnd, ctx, { ignoreProtect: true }));
        }
      }
    }
    /* 刺客標記到期（翌晚死）；異形票 S4B 狼王翌晚揀殺唔殺 */
    b.assassinMarks = b.assassinMarks.filter(function (m) {
      if (m.dueNight > g.day) return true;
      var t = redirSwap(ch, m.target);
      if (m.source === "異形票") {
        var wkChoice = choice(ch, "狼王", m.holder);
        var decide = wkChoice.alienKill;
        if (decide === undefined)
          decide = m.holder !== g.mySeat && rnd() < TUNING_ALIEN_KILL;
        if (!decide) {
          priv(g, m.holder, "異形票：你揀唔殺 " + t + "號");
          return false;
        }
        if (aliveP(g, t)) {
          note(g, ctx, t + "號被異形票擊殺");
          add(nightKill(g, t, "異形票擊殺", rnd, ctx));
        }
        return false;
      }
      if (aliveP(g, t)) {
        note(g, ctx, t + "號被刺客刺殺");
        add(nightKill(g, t, "刺客刺殺", rnd, ctx));
      }
      return false;
    });
    /* 炸彈第三手引爆 */
    if (b.bomb && b.bomb.detonate) {
      var bt = b.bomb.detonate;
      b.bomb = null;
      if (aliveP(g, bt)) {
        note(g, ctx, bt + "號炸彈引爆");
        add(nightKill(g, bt, "炸彈", rnd, ctx));
      }
    }
    /* 首兩晚後白牌自動轉化 */
    if (g.day === 2 && whiteSeats(g).length) {
      add(whiteAutoConvert(g, rnd, ctx));
    }
    countWhiteEarlyDeaths(g);
    refreshKnife(g);
    return deaths;
  }

  /* ---------- kill / afterDeath / win / faction ---------- */
  function kill(g, seat, reason, ctx) {
    var b = S(g), p = H.player(g, seat);
    if (!p || !p.alive) return true;
    /* 秦／項永不毒死／夢死 */
    if ((p.role === "秦始皇" || p.role === "項少龍") &&
        (isPoisonReason(reason) || isDreamReason(reason))) return false;
    /* 無敵盾當晚擋夜傷（放逐／決鬥／自爆唔擋） */
    if (b.shieldActive[seat] === g.day &&
        ["放逐", "決鬥", "自爆", "白牌消散", "奶穿"].indexOf(reason) === -1 &&
        g.phase !== "day") return false;
    /* 兵馬俑免放逐 */
    if (reason === "放逐" && b.qin.exileImmuneSeat === seat &&
        b.qin.exileImmuneDay === g.day) {
      b.terracottaSaved = seat;
      return false;
    }
    /* 王子禮物：已啟動逆轉嗰日唔可以被放逐 */
    if (reason === "放逐" && b.princeRevote &&
        b.princeRevote.seat === seat && b.princeRevote.day === g.day) return false;
    /* 白貓 N4A：任何方式出局延遲，唯獨自爆唔延遲 */
    if (reason !== "自爆" && !b.catExpiring[seat]) {
      var cat = holderItem(g, seat, "白貓");
      if (cat) {
        cat.used = true;
        b.whiteCatPending.push({ seat: seat, reason: reason || "夜殺",
                                 sinceDay: g.day, fromExile: reason === "放逐" });
        priv(g, seat, "白貓替你延遲死亡到下一次放逐投票後");
        H.note(g, seat + "號白貓延遲死亡");
        return false;
      }
    }
    return true;
  }

  function gunTargetBot(g, shooter, rnd) {
    var others = H.aliveSeats(g).filter(function (s) { return s !== shooter.seat; });
    if (!others.length) return 0;
    if (shooter.role === "秦始皇" || shooter.role === "項少龍") {
      return topBy(g, others, function (s) { return susp(g, s); }, rnd);
    }
    if (factionOf(g, shooter) === "wolf") {
      var goods = others.filter(function (s) {
        return factionOf(g, H.player(g, s)) !== "wolf";
      });
      return topBy(g, goods.length ? goods : others,
                   function (s) { return trust(g, s); }, rnd);
    }
    return topBy(g, others, function (s) { return susp(g, s); }, rnd);
  }
  function markSpecialWin(g, shooter, target) {
    var b = S(g);
    var sp = H.player(g, shooter), tp = H.player(g, target);
    if (!sp || !tp) return;
    if (sp.role === "秦始皇" && tp.role === "項少龍") {
      var otherGods = g.players.filter(function (p) {
        return p.alive && p.seat !== target && factionOf(g, p) === "good" &&
               isGodRole(p.role);
      }).length;
      b.qinWin = true;
      b.winKind = otherGods === 0 ? "wolf" : "qin";
      H.note(g, "秦始皇槍殺項少龍" + (b.winKind === "wolf" ? "（狼隊＋秦始皇勝）" : "（秦始皇獨立勝）"));
    }
    if (sp.role === "項少龍" && tp.role === "秦始皇") {
      var otherWolves = g.players.filter(function (p) {
        return p.alive && p.seat !== target && factionOf(g, p) === "wolf";
      }).length;
      b.xiangWin = true;
      b.winKind = otherWolves === 0 ? "good" : "xiang";
      H.note(g, "項少龍槍殺秦始皇" + (b.winKind === "good" ? "（好人＋項少龍勝）" : "（項少龍獨立勝）"));
    }
  }
  function fireGun(g, seat, role, reason, queue, rnd) {
    var p = H.player(g, seat);
    if (seat === g.mySeat || (p && p.isMe)) {
      if (!g.s33.pendingGun) g.s33.pendingGun = { seat: seat, role: role };
      return;
    }
    var t = gunTargetBot(g, p, rnd);
    if (t && aliveP(g, t)) {
      markSpecialWin(g, seat, t);
      queue.push({ seat: t, reason: "獵槍槍殺" });
      H.note(g, seat + "號開槍帶走 " + t + "號");
    }
  }
  function afterDeath(g, seat, reason, queue, rnd, ctx) {
    rnd = rnd || Math.random;
    queue = queue || [];
    var b = S(g), p = H.player(g, seat);
    if (!p) return queue;
    countWhiteEarlyDeaths(g);
    /* 禮物獵槍：毒死唔開槍 */
    var gun = holderItem(g, seat, "獵槍");
    if (gun && !isPoisonReason(reason)) {
      gun.used = true;
      fireGun(g, seat, "獵槍", reason, queue, rnd);
    }
    /* 黑商獵人槍 */
    if (b.trader.given.gun === seat && !b.trader.used_gun &&
        !isPoisonReason(reason)) {
      b.trader.used_gun = true;
      fireGun(g, seat, "獵人槍", reason, queue, rnd);
    }
    /* Q5A 秦/項只限被刀（夜殺）/被放逐先開槍 */
    var gunReasonOk = reason === "夜殺" || reason === "放逐";
    /* 秦始皇槍（唔係最後一狼先開） */
    if (p.role === "秦始皇" && gunReasonOk) {
      var wolvesLeft = g.players.filter(function (x) {
        return x.alive && x.seat !== seat && factionOf(g, x) === "wolf";
      }).length;
      if (wolvesLeft > 0) fireGun(g, seat, "秦始皇", reason, queue, rnd);
    }
    /* 項少龍槍 */
    if (p.role === "項少龍" && gunReasonOk) fireGun(g, seat, "項少龍", reason, queue, rnd);
    /* 炸彈持有人死：炸彈失效 */
    if (b.bomb && b.bomb.holder === seat && !b.bomb.detonate) b.bomb = null;
    refreshKnife(g);
    return queue;
  }
  function win(g) {
    var b = S(g);
    if (b.qinWin || b.xiangWin) return b.winKind || (b.qinWin ? "qin" : "xiang");
    return null;
  }
  function faction(g, p) {
    var roles = ["獅子", "白女巫", "熊貓", "桃樂斯", "壞女巫", "白牌",
                 "秦始皇", "項少龍", "超級黑商"];
    if (!p || roles.indexOf(p.role) === -1) return null;
    return factionOf(g, p);
  }

  /* ---------- 白天：exile / exileResult ---------- */
  function voteCounts(votes) {
    var counts = {}, voters = {};
    Object.keys(votes && typeof votes === "object" && !Array.isArray(votes) ? votes : {})
      .forEach(function (v) {
      var t = Math.floor(+votes[v]) || 0; /* ninefix56-B: 原型名目標唔入 voters[t].push crash */
      if (!t) return;
      counts[t] = (counts[t] || 0) + 1;
      if (!voters[t]) voters[t] = [];
      voters[t].push(+v);
    });
    return { counts: counts, voters: voters };
  }
  function exile(g, votes, rnd) {
    init(g, rnd);
    var b = S(g);
    b.lastExileVotes = votes || {};
    var vc = voteCounts(votes);
    /* 刺客禮物：持有人目標只得佢一票 → 目標翌晚死 */
    holdersOf(g, "刺客").forEach(function (seat) {
      var t = votes && votes[seat];
      if (t && vc.counts[t] === 1 && aliveP(g, t)) {
        var item = holderItem(g, seat, "刺客");
        if (item) item.used = true;
        b.assassinMarks.push({ holder: seat, target: t, day: g.day,
                               dueNight: g.day + 1, source: "刺客" });
        priv(g, seat, "刺客標記 " + t + "號，翌晚死亡");
      }
    });
    /* 狼王異形票（超級黑商槍） */
    if (b.trader.alienVoteUnlocked && b.trader.given.gun) {
      var wk = b.trader.given.gun;
      var t2 = votes && votes[wk];
      if (aliveP(g, wk) && t2 && vc.counts[t2] === 1 && aliveP(g, t2) &&
          !b.assassinMarks.some(function (m) {
            return m.holder === wk && m.day === g.day;
          })) {
        b.assassinMarks.push({ holder: wk, target: t2, day: g.day,
                               dueNight: g.day + 1, source: "異形票" });
        priv(g, wk, "異形票標記 " + t2 + "號，翌晚死亡");
      }
    }
    /* 機械人投票者記錄 */
    if (b.robotSeat && aliveP(g, b.robotSeat)) {
      b.robotVoters = (vc.voters[b.robotSeat] || []).slice();
    }
    return b;
  }
  function exileResult(g, tally, rnd) {
    rnd = rnd || Math.random;
    init(g, rnd);
    var b = S(g);
    var exiled = 0, voters = {};
    if (tally && typeof tally === "object") {
      exiled = tally.exiled || 0;
      voters = tally.voters || {};
      if (!exiled && tally.tally) {
        var ranked = Object.keys(tally.tally).map(Number)
          .sort(function (x, y) { return tally.tally[y] - tally.tally[x] || x - y; });
        if (ranked.length === 1 ||
            (ranked.length > 1 && tally.tally[ranked[0]] > tally.tally[ranked[1]])) {
          exiled = ranked[0];
        }
      }
    }
    if (exiled && H.player(g, exiled) && H.player(g, exiled).role === "白牌" &&
        g.day === 1) b.whiteExiledDay1 = true;
    /* 王子禮物提示 */
    b.princePrompt = null;
    if (exiled && holderItem(g, exiled, "王子")) {
      b.giftPrinceSeat = exiled; b.princeSeat = exiled;
      b.princePrompt = { seat: exiled, day: g.day };
      if (exiled !== g.mySeat) usePrince(g); /* bot 自動逆轉 */
    }
    /* 兵馬俑免放逐提示 */
    if (exiled && b.qin.exileImmuneSeat === exiled &&
        b.qin.exileImmuneDay === g.day) b.terracottaSaved = exiled;
    /* 機械人提示／bot 自動引爆 */
    b.robotPrompt = null;
    if (b.robotSeat && aliveP(g, b.robotSeat) && !b.robotUsed) {
      var robotVoters = (voters[b.robotSeat] || b.robotVoters || [])
        .filter(function (v) { return typeof v === "number"; });
      b.robotVoters = robotVoters.slice();
      var diff = robotVoters.filter(function (v) {
        return aliveP(g, v) &&
          factionOf(g, H.player(g, v)) !== factionOf(g, H.player(g, b.robotSeat));
      });
      if (diff.length) {
        b.robotPrompt = { seat: b.robotSeat, day: g.day, voters: diff.slice() };
        /* O6C 揀發動先一齊死：Bot 被放逐必爆，非放逐按傾向揀 */
        if (b.robotSeat !== g.mySeat &&
            (exiled === b.robotSeat ||
             (diff.length >= 2 && rnd() < TUNING_ROBOT_BOMB))) {
          useRobot(g, rnd);
        }
      }
    }
    /* 白貓延遲死亡：下一次放逐投票後結算 */
    var deaths = [];
    var still = [];
    b.whiteCatPending.forEach(function (entry) {
      var due = entry.fromExile ? g.day > entry.sinceDay : g.day >= entry.sinceDay;
      if (due && aliveP(g, entry.seat)) {
        b.catExpiring[entry.seat] = true;
        H.die(g, entry.seat, entry.reason, rnd).forEach(function (d) {
          deaths.push(d);
        });
        delete b.catExpiring[entry.seat];
      } else if (aliveP(g, entry.seat)) {
        still.push(entry);
      }
    });
    b.whiteCatPending = still;
    countWhiteEarlyDeaths(g);
    refreshKnife(g);
    return deaths;
  }

  /* ---------- b3Day（day.html 整合） ---------- */
  function princePrompt(g) { return S(g).princePrompt; }
  function usePrince(g) {
    var b = S(g);
    var prompt = b.princePrompt;
    var seat = prompt ? prompt.seat : b.giftPrinceSeat;
    if (!seat || !holderItem(g, seat, "王子")) return null;
    holderItem(g, seat, "王子").used = true;
    /* N5A 王子逆轉取消刺客單票標記 */
    b.assassinMarks = b.assassinMarks.filter(function (m) {
      return !(m.source === "刺客" && m.target === seat);
    });
    b.princePrompt = null;
    b.princeRevote = { seat: seat, day: g.day, immuneDay: g.day };
    H.note(g, seat + "號王子逆轉投票：重新發言、重新投票，今日唔可以被放逐");
    return b.princeRevote;
  }
  function robotPrompt(g) { return S(g).robotPrompt; }
  function useRobot(g, rnd) {
    rnd = rnd || Math.random;
    var b = S(g);
    var seat = b.robotSeat;
    if (!seat || b.robotUsed || !aliveP(g, seat)) return [];
    var voters = (b.robotPrompt && b.robotPrompt.voters) || b.robotVoters || [];
    var targets = voters.filter(function (v) {
      return aliveP(g, v) && v !== seat &&
        factionOf(g, H.player(g, v)) !== factionOf(g, H.player(g, seat));
    });
    if (!targets.length) return [];
    b.robotUsed = true;
    b.robotPrompt = null;
    var deaths = [];
    H.note(g, seat + "號機械人引爆");
    targets.forEach(function (t) {
      H.die(g, t, "機械人自爆", rnd).forEach(function (d) { deaths.push(d); });
    });
    if (aliveP(g, seat)) {
      H.die(g, seat, "機械人自爆", rnd).forEach(function (d) { deaths.push(d); });
    }
    return deaths;
  }
  function shoot(g, seat, target, rnd) {
    rnd = rnd || Math.random;
    if (g.s33 && g.s33.pendingGun && g.s33.pendingGun.seat === seat) {
      g.s33.pendingGun = null;
    }
    if (!target || !aliveP(g, target) || target === seat) return [];
    markSpecialWin(g, seat, target);
    H.note(g, seat + "號開槍帶走 " + target + "號");
    return H.die(g, target, "獵槍槍殺", rnd) || [];
  }

  /* ---------- mySteps（玩家夜晚步驟） ---------- */
  function mySteps(g, me) {
    init(g, Math.random);
    var b = S(g);
    var seat = typeof me === "number" ? me : (me && me.seat) || g.mySeat;
    var p = H.player(g, seat);
    if (!p || !p.alive) return null;
    var steps = [];
    var alive = H.aliveSeats(g);

    if (p.role === "獅子" && b.gifts.lion.length) {
      steps.push({ key: "gift", title: "獅子派禮物", prompt: "揀一件禮物派出去（派畀好人先收到）",
        count: 1, min: 1, options: b.gifts.lion.map(function (x) {
          return { label: x, value: x };
        }) });
      steps.push({ key: "target", title: "派畀邊個", prompt: "唔可以派自己、唔可以重複派同一人",
        count: 1, min: 1, allowSelf: false,
        forbidden: Object.keys(b.gifts.lionGiven).map(Number) });
    }
    if (p.role === "白女巫" && b.gifts.whiteWitch.length) {
      steps.push({ key: "gift", title: "白女巫派禮物",
        prompt: "派畀狼陣營先收到。已知小狼：" +
          ((b.whiteWitchKnownWolves || []).join("、") || "無") + "號",
        count: 1, min: 1, options: b.gifts.whiteWitch.map(function (x) {
          return { label: x, value: x };
        }) });
      steps.push({ key: "target", title: "派畀邊個", prompt: "可以派自己，唔可以重複派同一人",
        count: 1, min: 1, allowSelf: true,
        forbidden: Object.keys(b.gifts.wwGiven).map(Number) });
    }
    if ((p.role === "桃樂斯" && !b.dorothy.used) ||
        (p.role === "壞女巫" && !b.badWitch.used)) {
      if (g.day <= 2) {
        steps.push({ key: "check", title: p.role + "查驗白牌",
          prompt: "查最多 3 人係唔係白牌", count: 3, min: 0, optional: true,
          allowSelf: false });
        steps.push({ key: "convert", title: "轉化白牌",
          prompt: "揀 1 張白牌轉化入你陣營（成功後失去技能；可唔轉）",
          count: 1, min: 0, optional: true, allowSelf: false });
      }
    }
    if (p.role === "白牌") {
      var w = b.white[seat] || {};
      if (!w.form) {
        steps.push({ key: "form", title: "白牌形態",
          prompt: "被轉化後即刻變呢個形態：稻草人守2／機械人引爆／獅子隔晚獵",
          count: 1, min: 0, optional: true,
          options: FORMS.map(function (x) { return { label: x, value: x }; }) });
      }
      if (w.form === "稻草人" || (!w.faction)) {
        steps.push({ key: "guard", title: "稻草人守護",
          prompt: "守 2 人（異陣營唔受守；未轉化／非稻草人可跳過）",
          count: 2, min: 0, optional: true, allowSelf: true });
      }
      if (w.form === "獅子" && (g.day - (w.convertedNight || g.day)) % 2 === 0) {
        steps.push({ key: "hunt", title: "獅子獵殺",
          prompt: "獵 1 人：異陣營死亡，同陣營無事", count: 1, min: 0,
          optional: true, allowSelf: false });
      }
    }
    if (p.role === "秦始皇") {
      var opts = [];
      if (!b.qin.burnUsed) opts.push({ label: "焚書坑儒（燒殺1人，用完失技）", value: "burn" });
      if (!b.qin.terracottaUsed) opts.push({ label: "兵馬俑（守護1人）", value: "terracotta" });
      if (opts.length) {
        steps.push({ key: "action", title: "秦始皇", prompt: "每晚揀一個未用過嘅技能",
          count: 1, min: 0, optional: true, options: opts });
        steps.push({ key: "target", title: "技能目標", prompt: "焚書唔可以揀自己；兵馬俑可以守自己",
          count: 1, min: 0, optional: true, allowSelf: true });
      }
    }
    if (p.role === "項少龍") {
      var opts2 = [];
      if (!b.xiang.travelUsed) opts2.push({ label: "穿越時空（救今晚將死1人）", value: "travel" });
      if (!b.xiang.historyUsed) opts2.push({ label: "更改史書（查身份＋交換2人）", value: "history" });
      if (opts2.length) {
        var predicted = b.xiang.predicted || [];
        steps.push({ key: "action", title: "項少龍",
          prompt: "每晚揀一個未用過嘅技能" +
            (predicted.length ? "。今晚預計死亡：" + predicted.join("、") + "號" : ""),
          count: 1, min: 0, optional: true, options: opts2,
          info: predicted.length ? "今晚將死：" + predicted.join("、") + "號" : "" });
        steps.push({ key: "target", title: "技能目標",
          prompt: "穿越：揀救邊個（可救自己）；史書：查邊個真身份",
          count: 1, min: 0, optional: true, allowSelf: true });
        steps.push({ key: "swap", title: "更改史書交換",
          prompt: "交換 2 人座位（影響刀／燒／毒／夢／查；穿越時跳過）",
          count: 2, min: 0, optional: true, allowSelf: true });
      }
    }
    if (p.role === "超級黑商" && g.day === 1 && !b.trader.given.check) {
      steps.push({ key: "check", title: "派通靈查驗", prompt: "派畀 1 人（第2夜起可用）",
        count: 1, min: 1, allowSelf: false });
      steps.push({ key: "poison", title: "派女巫毒", prompt: "派畀另一人（第2夜起可用）",
        count: 1, min: 1, allowSelf: false });
      steps.push({ key: "gun", title: "派獵人槍", prompt: "派畀第三人（死亡時開槍）",
        count: 1, min: 1, allowSelf: false });
    }
    /* 禮物／黑商道具持有人步驟（任何角色） */
    var poisonItem = holderItem(g, seat, "毒藥");
    if (poisonItem && g.day >= 2) {
      steps.push({ key: "giftPoison", title: "禮物毒藥", prompt: "毒 1 人（可唔用）",
        count: 1, min: 0, optional: true, allowSelf: false });
    }
    if (b.bomb && b.bomb.holder === seat && b.bomb.stage < 3 &&
        b.bomb.receivedDay < g.day) { /* N2A 下晚先傳 */
      steps.push({ key: "bombPass", title: "傳炸彈",
        prompt: "炸彈第 " + b.bomb.stage + " 手：必須傳畀另一人",
        count: 1, min: 1, allowSelf: false });
    }
    if (g.day >= 2 && b.trader.given.check === seat && !b.trader.used_check) {
      steps.push({ key: "traderCheck", title: "通靈查驗", prompt: "查 1 人真身份（可唔用）",
        count: 1, min: 0, optional: true, allowSelf: false });
    }
    if (g.day >= 2 && b.trader.given.poison === seat && !b.trader.used_poison) {
      steps.push({ key: "traderPoison", title: "女巫毒", prompt: "毒 1 人（可唔用）",
        count: 1, min: 0, optional: true, allowSelf: false });
    }
    var alienMark = b.assassinMarks.filter(function (m) {
      return m.source === "異形票" && m.holder === seat && m.dueNight <= g.day;
    })[0];
    if (alienMark) {
      steps.push({ key: "alienKill", title: "異形票",
        prompt: "你嘅單票目標 " + alienMark.target + "號：今晚殺唔殺？（S4B 你揀）",
        count: 1, min: 0, optional: true,
        options: [{ label: "擊殺", value: true }, { label: "唔殺", value: false }] });
    }
    void alive;
    return steps.length ? steps : null;
  }

  var handler = {
    init: init, bot: bot, pre: pre, post: post, kill: kill,
    afterDeath: afterDeath, win: win, faction: faction,
    exile: exile, exileResult: exileResult, mySteps: mySteps
  };
  HK33.b3Day = {
    princePrompt: princePrompt, usePrince: usePrince,
    robotPrompt: robotPrompt, useRobot: useRobot, shoot: shoot
  };
  HK33.b3Handler = handler;
  if (HK33.register) HK33.register("b3", handler);
  if (typeof module !== "undefined" && module.exports) module.exports = handler;
})(typeof window !== "undefined" ? window : globalThis);
