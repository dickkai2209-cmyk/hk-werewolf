/* HK狼人殺 — 33 技能 Batch 2（assets/skills33-b2.js）
   角色：大機 No.112 / 小機 No.113 / 覺醒機械狼 No.114 / 幻影侍衞 No.115。
   規格（身份卡原文 + batch 2 任務書）：
   - 大機/小機：不與狼隊見面、全程不可自爆；首晚《模仿》一位玩家，
     第二晚起按學到身份自動切換面板：
       通靈師 → 每晚查驗真實身份（驗機械狼顯示其模仿身份）；
       女巫   → 一瓶毒藥，第二晚起可用（全場一次）；
       守衛   → 第二晚起守人（可自守、不可連守同一人），
                守護擋狼刀，並可抵擋女巫毒藥一次（全場一次）；
       獵人   → 出局開槍（夜殺/放逐），被毒則無法開槍；
       機械狼 → 第二晚可重新模仿一位玩家（新技能翌晚生效）；
       小狼   → 雙刀/入狼隊，見 computeUnlock 註解。
     帶刀：其餘 2 小狼出局後可帶刀（雙刀條件另計）。
   - 覺醒機械狼：不可自爆、最後一狼先帶刀；首晚必須學兩個技能；
     每晚揀一個身份做當晚身份，可連續揀同一身份，
     切換身份當晚主動技能鎖定（greyed），翌晚同身份先可用。
     學到技能同機械狼模仿一樣（通靈查驗/女巫毒/守衛/獵人槍/
     石像鬼查驗/小狼雙刀/幻影形態/機械狼重學等按適用）。
   - 幻影侍衞：每晚揀形態——守衛形態守一人（包括自己，
     抵擋所有夜間傷害、不可連守同一人）；獵魔人形態一次性狩獵
     （獵中狼目標死、獵中好人自己死），該形態被動免疫毒。
   介面：向 core（assets/skills33.js）HK33.register('b2', handler)。
   狀態全部放 g.s33.b2（JSON 可序列化）；選擇放 c/ch.s33[角色名]。
   單機械狼（機械狼 No.17）仍由 game.js 處理，本檔唔掂佢。
*/
(function (root) {
  "use strict";

  var BIG = "大機", SMALL = "小機", AWAKENED = "覺醒機械狼", PHANTOM = "幻影侍衞";
  var MECH_ROLES = [BIG, SMALL, AWAKENED];
  var RELEARN_ROLES = ["機械狼", BIG, SMALL, AWAKENED]; // 模仿到呢啲 → 可重學
  var CHECK_ROLES = ["通靈師", "預言家", "石像鬼"];
  var NIGHT_DAMAGE = ["夜殺", "毒殺", "獵魔狩獵", "獵魔反噬", "獵人槍殺",
    "狼王槍殺", "反傷", "夢死", "夢遊殉情", "魅惑殉情", "黑市反噬", "爆死"];

  /* ---------- helpers：優先用 core HK33.H，缺邊樣補邊樣 ---------- */
  function fallbackH() {
    var G = root.HKGame || null;
    return {
      alive: function (g) { return g.players.filter(function (p) { return p.alive; }); },
      aliveSeats: function (g) {
        return g.players.filter(function (p) { return p.alive; })
          .map(function (p) { return p.seat; });
      },
      player: function (g, seat) { return g.players[seat - 1] || null; },
      byRole: function (g, role) {
        return g.players.filter(function (p) { return p.alive && p.role === role; })[0] || null;
      },
      anyByRole: function (g, role) {
        return g.players.filter(function (p) { return p.role === role; })[0] || null;
      },
      eff: function (g, p) {
        if (G && G.effectiveFaction) return G.effectiveFaction(g, p);
        return p.faction === "wolf" ? "wolf" : (p.faction === "third" ? "third" : "good");
      },
      isWolfRole: function (r) {
        if (G && G.isWolf) return G.isWolf(r);
        return ["狼人", "狼王", "白狼王", "惡靈騎士", "石像鬼", "狼美人", "機械狼",
          BIG, SMALL, AWAKENED].indexOf(r) !== -1;
      },
      die: function (g, seat, reason, rnd) {
        if (G && G.resolveDeath) return G.resolveDeath(g, seat, reason, rnd || Math.random, {});
        var p = g.players[seat - 1];
        if (!p || !p.alive) return [];
        p.alive = false; p.deathReason = reason || "";
        return [seat];
      },
      note: function (g, text) {
        if (!g.s33) g.s33 = {};
        if (!g.s33.notes) g.s33.notes = [];
        g.s33.notes.push(text);
      },
      pick: function (arr, rnd) { return arr[Math.floor((rnd || Math.random)() * arr.length)]; },
      shuffle: function (arr, rnd) {
        var a = arr.slice(); rnd = rnd || Math.random;
        for (var i = a.length - 1; i > 0; i--) {
          var j = Math.floor(rnd() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
        }
        return a;
      },
      randSeat: function (g, rnd, filterFn) {
        var pool = g.players.filter(function (p) {
          return p.alive && (!filterFn || filterFn(p.seat, p));
        }).map(function (p) { return p.seat; });
        return pool.length ? pool[Math.floor((rnd || Math.random)() * pool.length)] : 0;
      }
    };
  }
  function H() {
    var core = (root.HK33 && root.HK33.H) || {};
    var fb = fallbackH(), out = {};
    Object.keys(fb).forEach(function (k) { out[k] = core[k] || fb[k]; });
    Object.keys(core).forEach(function (k) { if (!out[k]) out[k] = core[k]; });
    return out;
  }
  function P(g, seat) { return seat ? (g.players[seat - 1] || null) : null; }
  function aliveList(g) { return g.players.filter(function (p) { return p.alive; }); }
  function eff(g, p) { return p ? H().eff(g, p) : "good"; }
  function note(g, text) { H().note(g, text); }
  function pushUnique(arr, v) { if (v && arr.indexOf(v) === -1) arr.push(v); }
  function rndOf(rnd) { return rnd || Math.random; }

  /* ---------- 狀態 ---------- */
  function newSlot(targetSeat, role, day) {
    return { targetSeat: targetSeat || 0, role: role || "", learnedNight: day,
      effectiveFrom: day + 1, poisonUsed: false, poisonNight: 0,
      antiPoison: 1, antiPoisonNight: 0, huntUsed: false, huntNight: 0,
      guardLast: 0, guardTonight: 0, guardNight: 0,
      form: "", formNight: 0, formGuardTarget: 0, formHuntTarget: 0,
      checks: [], relearned: false };
  }
  function S(g) {
    if (!g.s33) g.s33 = {};
    if (!g.s33.notes) g.s33.notes = [];
    if (!g.s33.knifeUnlocked) g.s33.knifeUnlocked = {};
    if (!g.s33.b2) {
      g.s33.b2 = { mechs: {}, phantom: null, joinedNight: 0,
        invincibleKnifeNight: 0, invincibleNotedDay: 0, invincibleBypassSeat: 0 };
    }
    var b2 = g.s33.b2;
    if (!b2.mechs) b2.mechs = {};
    g.players.forEach(function (p) {
      if (MECH_ROLES.indexOf(p.role) !== -1 && !b2.mechs[p.seat]) {
        b2.mechs[p.seat] = { seat: p.seat, role: p.role, slots: [],
          identityIdx: -1, identityNight: 0, prevIdentityIdx: -1, prevIdentityNight: 0,
          locked: false, lockedNight: 0, knifeUnlocked: false, doubleUnlocked: false,
          joinedWolfTeam: false, shotTarget: 0, shotFired: false, pending: {} };
      }
      if (p.role === PHANTOM && !b2.phantom) {
        b2.phantom = { seat: p.seat, form: "", formNight: 0, guardTarget: 0,
          guardLast: 0, huntUsed: false, huntNight: 0, huntTarget: 0, pending: {} };
      }
    });
    return b2;
  }
  function mechEntry(g, role) {
    var b2 = S(g), found = null;
    Object.keys(b2.mechs).forEach(function (k) {
      if (b2.mechs[k].role === role) found = b2.mechs[k];
    });
    return found;
  }
  function slotRole(entry, idx) {
    var s = entry && entry.slots[idx || 0];
    return s ? s.role : "";
  }
  function bothLearnedWolf(g) {
    var big = mechEntry(g, BIG), small = mechEntry(g, SMALL);
    return !!(big && small && slotRole(big, 0) === "狼人" && slotRole(small, 0) === "狼人");
  }

  /* ---------- 帶刀 / 雙刀解鎖 ----------
     大機學小狼：2 小狼出局後雙刀。
     小機學小狼：2 小狼出局後先單刀，大機再出局後雙刀。
     兩機都學小狼：小機失去雙刀，學習翌晚入狼隊參與狼刀，
       當晚狼刀無敵刀（守/救都擋唔住）；大機等所有其他狼出局後雙刀。
     冇學小狼：2 小狼出局後單刀。
     覺醒機械狼：最後一狼（其他狼全滅）先帶刀；
       當晚身份係小狼且冇鎖定，先有雙刀。 */
  function computeUnlock(g) {
    var b2 = S(g);
    var smallWolves = g.players.filter(function (p) { return p.role === "狼人"; });
    var deadSmall = smallWolves.filter(function (p) { return !p.alive; }).length;
    var smallDone = smallWolves.length === 0 ||
      deadSmall >= Math.min(2, smallWolves.length);
    var both = bothLearnedWolf(g);
    if (both && !b2.joinedNight) {
      var big0 = mechEntry(g, BIG), small0 = mechEntry(g, SMALL);
      b2.joinedNight = Math.max(big0.slots[0].learnedNight,
        small0.slots[0].learnedNight) + 1;
      b2.invincibleKnifeNight = b2.joinedNight;
    }
    Object.keys(b2.mechs).forEach(function (k) {
      var e = b2.mechs[k], me = P(g, e.seat);
      var otherWolvesAlive = aliveList(g).filter(function (p) {
        return p.seat !== e.seat && eff(g, p) === "wolf";
      }).length;
      e.knifeUnlocked = false; e.doubleUnlocked = false;
      if (me && me.alive && e.slots.length) {
        if (e.role === AWAKENED) {
          e.knifeUnlocked = otherWolvesAlive === 0;
          e.doubleUnlocked = e.knifeUnlocked && !e.locked &&
            e.identityNight === g.day && slotRole(e, e.identityIdx) === "狼人";
        } else if (both && e.role === SMALL) {
          e.joinedWolfTeam = g.day >= b2.joinedNight;
          e.knifeUnlocked = e.joinedWolfTeam;
          e.doubleUnlocked = false;
        } else if (both && e.role === BIG) {
          e.knifeUnlocked = otherWolvesAlive === 0;
          e.doubleUnlocked = e.knifeUnlocked;
        } else if (slotRole(e, 0) === "狼人" && e.role === BIG) {
          e.knifeUnlocked = smallDone;
          e.doubleUnlocked = smallDone;
        } else if (slotRole(e, 0) === "狼人" && e.role === SMALL) {
          var big = mechEntry(g, BIG);
          var bigDead = !big || !P(g, big.seat) || !P(g, big.seat).alive;
          e.knifeUnlocked = smallDone;
          e.doubleUnlocked = smallDone && bigDead;
        } else {
          e.knifeUnlocked = smallDone;
        }
      }
      g.s33.knifeUnlocked[e.seat] = !!e.knifeUnlocked;
    });
    return b2;
  }

  /* ---------- 學習 / 重學 ---------- */
  function validTarget(g, holderSeat, seat) {
    var p = P(g, seat);
    return !!(p && p.alive && seat !== holderSeat);
  }
  function applyLearn(g, entry, targets, rnd) {
    rnd = rndOf(rnd);
    var want = entry.role === AWAKENED ? 2 : 1;
    targets = (targets || []).filter(function (s) {
      return validTarget(g, entry.seat, s);
    });
    // 必須學滿（覺醒首晚必須學兩個）；揀漏/揀錯就隨機補，唔可以唔學
    var pool = aliveList(g).map(function (p) { return p.seat; })
      .filter(function (s) { return s !== entry.seat && targets.indexOf(s) === -1; });
    while (targets.length < want && pool.length) {
      var s = H().pick(pool, rnd);
      targets.push(s);
      pool = pool.filter(function (x) { return x !== s; });
    }
    targets.slice(0, want).forEach(function (seat, idx) {
      if (entry.slots[idx]) return;
      var t = P(g, seat);
      entry.slots[idx] = newSlot(seat, t.role, g.day);
      note(g, entry.role + "模仿：" + seat + "號（" + t.role + "）");
    });
    computeUnlock(g); // 兩機都學小狼 → 定入狼隊/無敵刀嗰晚
  }
  function applyRelearn(g, entry, idx, targetSeat) {
    var slot = entry.slots[idx];
    if (!slot || slot.relearned || g.day < 2) return false;
    if (RELEARN_ROLES.indexOf(slot.role) === -1) return false;
    if (!validTarget(g, entry.seat, targetSeat)) return false;
    var t = P(g, targetSeat);
    var fresh = newSlot(targetSeat, t.role, g.day);
    fresh.relearned = true; // 新技能翌晚（effectiveFrom）先生效
    entry.slots[idx] = fresh;
    note(g, entry.role + "重新模仿：" + targetSeat + "號（" + t.role + "），翌晚生效");
    computeUnlock(g);
    return true;
  }

  /* ---------- Bot 揀目標 ---------- */
  function goodTarget(g, exclude, rnd) {
    rnd = rndOf(rnd);
    var pool = aliveList(g).filter(function (p) {
      return eff(g, p) === "good" && (exclude || []).indexOf(p.seat) === -1;
    });
    if (!pool.length) return 0;
    var claimed = (g.claims || []).map(function (c) { return c.seat; })
      .filter(function (s) { return pool.some(function (p) { return p.seat === s; }); });
    if (claimed.length) return claimed[0];
    pool.sort(function (a, b) {
      return ((g.trustScore || {})[b.seat] || 0) + rnd() * 25 -
             (((g.trustScore || {})[a.seat] || 0) + rnd() * 25);
    });
    return pool[0].seat;
  }
  function checkTargetBot(g, entry, slot, rnd) {
    rnd = rndOf(rnd);
    var checked = (slot.checks || []).map(function (c) { return c.seat; });
    var pool = aliveList(g).filter(function (p) {
      return p.seat !== entry.seat && checked.indexOf(p.seat) === -1;
    });
    if (!pool.length) return 0;
    pool.sort(function (a, b) {
      return ((g.trustScore || {})[b.seat] || 0) + rnd() * 30 -
             (((g.trustScore || {})[a.seat] || 0) + rnd() * 30);
    });
    return pool[0].seat;
  }
  function guardTargetBot(g, entry, slot) {
    if (slot.guardLast !== entry.seat) return entry.seat; // 先自守
    var mate = aliveList(g).filter(function (p) {
      return p.seat !== entry.seat && eff(g, p) === "wolf" && p.seat !== slot.guardLast;
    })[0];
    return mate ? mate.seat : 0; // 冇隊友可守就空守，唔守好人
  }
  function slotActionBot(g, entry, idx, choice, rnd, wolfVictim) {
    var slot = entry.slots[idx];
    if (!slot || g.day < slot.effectiveFrom) return;
    if (CHECK_ROLES.indexOf(slot.role) !== -1) {
      choice.checkTarget = checkTargetBot(g, entry, slot, rnd);
    } else if (slot.role === "女巫" && !slot.poisonUsed) {
      var claimedAlive = (g.claims || []).some(function (c) {
        var p = P(g, c.seat); return p && p.alive && eff(g, p) === "good";
      });
      if (claimedAlive || g.day >= 3 || rndOf(rnd)() < 0.5) {
        choice.poisonTarget = goodTarget(g, [entry.seat], rnd);
      }
    } else if (slot.role === "守衛") {
      choice.guardTarget = guardTargetBot(g, entry, slot);
    } else if (slot.role === "獵人" || slot.role === "狼王") {
      choice.shotTarget = goodTarget(g, [entry.seat], rnd);
    } else if (slot.role === "狼人" && entry.doubleUnlocked) {
      choice.doubleKnifeTarget = goodTarget(g, [entry.seat, wolfVictim || 0], rnd);
    } else if (slot.role === PHANTOM) {
      choice.phantomForm = "guard";
      choice.guardTarget = guardTargetBot(g, entry, slot);
    }
    choice["slot" + idx + "Target"] =
      choice.checkTarget || choice.poisonTarget || choice.guardTarget ||
      choice.doubleKnifeTarget || 0;
  }
  function slotUsefulness(g, entry, idx) {
    var slot = entry.slots[idx];
    if (!slot) return -1;
    if (g.day < slot.effectiveFrom) return 0;
    if (CHECK_ROLES.indexOf(slot.role) !== -1) return 3;
    if (slot.role === "女巫") return slot.poisonUsed ? 0 : 4;
    if (slot.role === "守衛" || slot.role === PHANTOM) return 2;
    if (slot.role === "獵人" || slot.role === "狼王") return 1;
    if (slot.role === "狼人") return entry.knifeUnlocked ? 5 : 0;
    if (RELEARN_ROLES.indexOf(slot.role) !== -1) return slot.relearned ? 0 : 3;
    return 0;
  }

  /* ---------- handler: init / bot ---------- */
  function init(g) {
    S(g);
    computeUnlock(g);
  }
  function bot(g, c, rnd) {
    rnd = rndOf(rnd);
    var b2 = S(g);
    computeUnlock(g);
    c.s33 = c.s33 || {};
    Object.keys(b2.mechs).forEach(function (k) {
      var e = b2.mechs[k], me = P(g, e.seat);
      if (!me || !me.alive) return;
      var choice = {};
      c.s33[e.role] = choice; // isMe 都照 set default，core 用 s33Mine 覆寫
      var others = aliveList(g).map(function (p) { return p.seat; })
        .filter(function (s) { return s !== e.seat; });
      if (!e.slots.length) {
        if (e.role === AWAKENED) {
          choice.learnTargets = H().shuffle(others, rnd).slice(0, 2);
        } else {
          choice.learnTarget = H().pick(others, rnd);
        }
        return;
      }
      if (e.role === AWAKENED) {
        if (e.slots.length < 2) {
          choice.learnTargets = H().shuffle(others, rnd).slice(0, 2);
          return;
        }
        var prev = (e.identityNight && e.identityNight < g.day) ? e.identityIdx
          : e.prevIdentityIdx;
        var idx;
        if (prev === 0 || prev === 1) {
          // 切換當晚鎖主動技：除非舊身份技能用完，否則唔切
          idx = slotUsefulness(g, e, prev) > 0 ? prev : 1 - prev;
        } else {
          idx = slotUsefulness(g, e, 1) > slotUsefulness(g, e, 0) ? 1 : 0;
        }
        choice.identityIdx = idx;
        var slot = e.slots[idx];
        if (RELEARN_ROLES.indexOf(slot.role) !== -1 && !slot.relearned && g.day >= 2) {
          choice.relearnTarget = H().pick(others.filter(function (s) {
            return s !== slot.targetSeat;
          }), rnd);
        } else if (idx === prev || prev < 0) {
          slotActionBot(g, e, idx, choice, rnd, c.wolfVictim);
        } // 切換嗰晚鎖定，唔 set 行動目標
        return;
      }
      var s0 = e.slots[0];
      if (RELEARN_ROLES.indexOf(s0.role) !== -1 && !s0.relearned && g.day >= 2) {
        choice.relearnTarget = H().pick(others.filter(function (s) {
          return s !== s0.targetSeat;
        }), rnd);
        return;
      }
      slotActionBot(g, e, 0, choice, rnd, c.wolfVictim);
    });
    var ph = b2.phantom;
    if (ph && P(g, ph.seat) && P(g, ph.seat).alive) {
      var pc = {};
      c.s33[PHANTOM] = pc;
      var top = 0, topScore = -1;
      aliveList(g).forEach(function (p) {
        if (p.seat === ph.seat) return;
        var sc = (g.suspicionScore || {})[p.seat] || 0;
        if (sc > topScore) { topScore = sc; top = p.seat; }
      });
      if (!ph.huntUsed && g.day >= 2 && top && topScore >= 50) {
        pc.form = "hunter";
        pc.huntTarget = top;
      } else if (ph.huntUsed && ((g.suspicionScore || {})[ph.seat] || 0) >= 60 &&
                 rnd() < 0.5) {
        pc.form = "hunter"; // 冇狩獵剩，借獵魔形態免疫毒
      } else {
        pc.form = "guard";
        var claimed = (g.claims || []).map(function (x) { return x.seat; })
          .filter(function (s) {
            var p = P(g, s);
            return p && p.alive && s !== ph.guardLast;
          });
        pc.guardTarget = claimed.length ? claimed[0]
          : (ph.guardLast !== ph.seat ? ph.seat : 0);
      }
    }
  }

  /* ---------- pre：落實學習/身份/形態，寫 ctx 保護 ---------- */
  function choiceOf(ch, role) {
    return (ch && ch.s33 && ch.s33[role]) || {};
  }
  function targetOf(choice, idx, keys) {
    for (var i = 0; i < keys.length; i++) {
      if (choice[keys[i]]) return choice[keys[i]];
    }
    if (choice["slot" + idx + "Target"]) return choice["slot" + idx + "Target"];
    return 0;
  }
  function applyPhantomForm(g, holderSeat, state, form, guardTarget, huntTarget, ctx) {
    // state 可以係幻影本人 state，或者覺醒學到幻影嗰個 slot
    var isSlot = state !== S(g).phantom;
    state.form = form === "hunter" ? "hunter" : "guard";
    state.formNight = g.day;
    var guardLast = isSlot ? state.guardLast : state.guardLast;
    if (state.form === "guard") {
      var t = P(g, guardTarget);
      var ok = t && t.alive && guardTarget !== guardLast;
      var gt = ok ? guardTarget : 0; // 連守同一人 → 空守
      if (isSlot) { state.formGuardTarget = gt; state.guardTonight = gt; state.guardNight = g.day; }
      else state.guardTarget = gt;
      if (gt) {
        pushUnique(ctx.protect, gt);       // 擋狼刀
        pushUnique(ctx.poisonImmune, gt);  // 抵擋所有夜間傷害，包括毒
      }
      state.pending = { kind: "phantomGuard", target: gt };
    } else {
      if (isSlot) { state.formGuardTarget = 0; state.guardTonight = 0; }
      else state.guardTarget = 0;
      pushUnique(ctx.poisonImmune, holderSeat); // 獵魔形態被動免疫毒
      var ht = huntTarget || 0;
      if (state.huntUsed && state.huntNight === g.day && state.pending &&
          state.pending.kind === "phantomHunt") {
        ht = state.pending.target; // 同晚重入 pre，唔好重複消耗
      } else if (ht && validTarget(g, holderSeat, ht) && !state.huntUsed) {
        state.huntUsed = true;
        state.huntNight = g.day;
      } else {
        ht = 0;
      }
      if (isSlot) state.formHuntTarget = ht; else state.huntTarget = ht;
      state.pending = { kind: "phantomHunt", target: ht };
    }
  }
  function applySlotAction(g, entry, idx, choice, ch, ctx, rnd) {
    var slot = entry.slots[idx];
    entry.pending = {};
    if (!slot || g.day < slot.effectiveFrom) return;
    var t;
    if (CHECK_ROLES.indexOf(slot.role) !== -1) {
      t = targetOf(choice, idx, ["checkTarget"]);
      if (validTarget(g, entry.seat, t)) {
        entry.pending = { kind: "check", target: t, slotIdx: idx };
      }
    } else if (slot.role === "女巫") {
      if (slot.poisonUsed && slot.poisonNight === g.day && entry.pendingPoison) {
        entry.pending = entry.pendingPoison;
        return;
      }
      t = targetOf(choice, idx, ["poisonTarget"]);
      if (t && validTarget(g, entry.seat, t) && !slot.poisonUsed) {
        slot.poisonUsed = true; // 全場一瓶，揀咗就消耗（目標俾刀死都照消耗）
        slot.poisonNight = g.day;
        entry.pending = { kind: "poison", target: t, slotIdx: idx };
        entry.pendingPoison = entry.pending;
      }
    } else if (slot.role === "守衛") {
      t = targetOf(choice, idx, ["guardTarget"]);
      var gt = (t && P(g, t) && P(g, t).alive && t !== slot.guardLast) ? t : 0;
      slot.guardTonight = gt;
      slot.guardNight = g.day;
      // core pre 之後會將免疫毒嘅 ch.witchPoison 清零，先記低毒藥有冇落守護位
      slot.poisonAttemptNight = (gt && ch.witchPoison === gt) ? g.day : 0;
      if (gt) {
        pushUnique(ctx.protect, gt);
        if (slot.antiPoison > 0) pushUnique(ctx.poisonImmune, gt);
      }
      entry.pending = { kind: "guard", target: gt, slotIdx: idx };
    } else if (slot.role === "獵人" || slot.role === "狼王") {
      if (choice.shotTarget) entry.shotTarget = choice.shotTarget;
      entry.pending = { kind: "gun", slotIdx: idx };
    } else if (slot.role === "狼人") {
      computeUnlock(g);
      if (entry.doubleUnlocked) {
        t = targetOf(choice, idx, ["doubleKnifeTarget"]);
        if (!t || !validTarget(g, entry.seat, t) || t === ch.wolfVictim) {
          t = goodTarget(g, [entry.seat, ch.wolfVictim || 0], rnd);
        }
        if (t) {
          entry.pending = { kind: "double", target: t, slotIdx: idx };
          ch.s33DoubleKnife = t;
        }
      }
    } else if (slot.role === PHANTOM) {
      var form = choice["slot" + idx + "Form"] || choice.phantomForm || choice.form;
      applyPhantomForm(g, entry.seat, slot, form,
        choice["slot" + idx + "GuardTarget"] || choice.guardTarget || 0,
        choice["slot" + idx + "HuntTarget"] || choice.huntTarget || 0, ctx);
      entry.pending = slot.pending;
      entry.pending.slotIdx = idx;
    }
  }
  function pre(g, ch, rnd, ctx) {
    rnd = rndOf(rnd);
    ctx = ctx || {};
    ctx.protect = ctx.protect || [];
    ctx.poisonImmune = ctx.poisonImmune || [];
    ctx.extraKills = ctx.extraKills || [];
    ctx.notes = ctx.notes || [];
    ch.s33 = ch.s33 || {};
    var b2 = S(g);
    // 1) 首晚學習（覺醒必須學兩個）
    Object.keys(b2.mechs).forEach(function (k) {
      var e = b2.mechs[k], me = P(g, e.seat);
      if (!me || !me.alive) return;
      var choice = choiceOf(ch, e.role);
      var want = e.role === AWAKENED ? 2 : 1;
      if (e.slots.length < want) {
        var targets = choice.learnTargets ||
          [choice.learnTarget, choice.learnTarget2].filter(Boolean);
        applyLearn(g, e, targets, rnd);
      }
    });
    computeUnlock(g);
    // 2) 身份 / 行動
    Object.keys(b2.mechs).forEach(function (k) {
      var e = b2.mechs[k], me = P(g, e.seat);
      if (!me || !me.alive || !e.slots.length) return;
      var choice = choiceOf(ch, e.role);
      if (e.role === AWAKENED) {
        var prevIdx = (e.identityNight && e.identityNight < g.day)
          ? e.identityIdx : e.prevIdentityIdx;
        var prevNight = (e.identityNight && e.identityNight < g.day)
          ? e.identityNight : e.prevIdentityNight;
        var idx = choice.identityIdx;
        if (idx !== 0 && idx !== 1) idx = (prevIdx === 0 || prevIdx === 1) ? prevIdx : 0;
        e.prevIdentityIdx = prevIdx;
        e.prevIdentityNight = prevNight;
        e.identityIdx = idx;
        e.identityNight = g.day;
        e.locked = (prevIdx === 0 || prevIdx === 1) &&
          prevNight === g.day - 1 && idx !== prevIdx;
        e.lockedNight = e.locked ? g.day : 0;
        computeUnlock(g);
        if (e.locked) {
          e.pending = {};
          note(g, "覺醒機械狼切換身份（" + slotRole(e, idx) +
            "），今晚主動技能鎖定");
          return;
        }
        var slot = e.slots[idx];
        if (slot && RELEARN_ROLES.indexOf(slot.role) !== -1 &&
            choice.relearnTarget && applyRelearn(g, e, idx, choice.relearnTarget)) {
          e.pending = {};
          return;
        }
        applySlotAction(g, e, idx, choice, ch, ctx, rnd);
        return;
      }
      var s0 = e.slots[0];
      if (RELEARN_ROLES.indexOf(s0.role) !== -1 && choice.relearnTarget &&
          applyRelearn(g, e, 0, choice.relearnTarget)) {
        e.pending = {};
        return;
      }
      applySlotAction(g, e, 0, choice, ch, ctx, rnd);
    });
    // 3) 幻影形態
    var ph = b2.phantom;
    if (ph && P(g, ph.seat) && P(g, ph.seat).alive) {
      var pc = choiceOf(ch, PHANTOM);
      applyPhantomForm(g, ph.seat, ph, pc.form, pc.guardTarget || 0,
        pc.huntTarget || 0, ctx);
    }
    // 4) 兩機學小狼：小機入狼隊嗰晚，狼刀無敵刀
    if (b2.invincibleKnifeNight === g.day && bothLearnedWolf(g)) {
      var small = mechEntry(g, SMALL);
      if (small && P(g, small.seat) && P(g, small.seat).alive) {
        ctx.notes.push("小機今晚入狼隊，狼隊無敵刀");
        if (b2.invincibleNotedDay !== g.day) {
          b2.invincibleNotedDay = g.day;
          note(g, "小機入狼隊參與狼刀，今晚狼刀無敵刀");
        }
      }
    }
    computeUnlock(g);
  }

  /* ---------- post：查驗 / 毒 / 狩獵 / 雙刀 / 無敵刀 ---------- */
  function displayRoleForCheck(g, targetSeat) {
    // 通靈師驗機械狼：顯示模仿身份；未模仿顯示機械狼本身
    var b2 = S(g), e = b2.mechs[targetSeat], t = P(g, targetSeat);
    if (!e || !e.slots.length) return t ? t.role : "";
    if (e.role === AWAKENED && e.identityIdx >= 0) return slotRole(e, e.identityIdx);
    return slotRole(e, 0) || t.role;
  }
  function resolveHunt(g, holderSeat, target, rnd) {
    var t = P(g, target);
    if (!t || !t.alive) return;
    if (eff(g, t) === "wolf") {
      note(g, "獵魔狩獵：" + target + "號係狼，出局");
      H().die(g, target, "獵魔狩獵", rnd);
    } else {
      note(g, "獵魔狩獵：" + target + "號係好人，狩獵者出局");
      H().die(g, holderSeat, "獵魔反噬", rnd);
    }
  }
  function post(g, ch, res, rnd, ctx) {
    rnd = rndOf(rnd);
    ctx = ctx || {};
    ctx.protect = ctx.protect || [];
    ctx.poisonImmune = ctx.poisonImmune || [];
    ctx.extraKills = ctx.extraKills || [];
    var b2 = S(g);
    // 無敵刀：守/救都擋唔住，core 結算完仲生還就強制落刀
    // （core pre 見 ctx.protect 會將 ch.wolfVictim 清零，刀口放 ctx.knifeBlocked）
    var knifeTarget = ch.wolfVictim || ctx.knifeBlocked || 0;
    if (b2.invincibleKnifeNight === g.day && bothLearnedWolf(g) &&
        knifeTarget && P(g, knifeTarget) && P(g, knifeTarget).alive) {
      b2.invincibleBypassSeat = knifeTarget;
      H().die(g, knifeTarget, "夜殺", rnd);
      b2.invincibleBypassSeat = 0;
      note(g, "無敵刀：" + knifeTarget + "號出局");
    }
    var entries = Object.keys(b2.mechs).map(function (k) { return b2.mechs[k]; });
    var poisonTargets = entries.filter(function (e) {
      return e.pending && e.pending.kind === "poison";
    }).map(function (e) { return e.pending.target; });
    entries.forEach(function (e) {
      var pend = e.pending || {};
      var slot = e.slots[pend.slotIdx || 0];
      if (pend.kind === "check" && slot) {
        var t = P(g, pend.target);
        if (t && !slot.checks.some(function (x) {
          return x.day === g.day && x.seat === pend.target;
        })) {
          var result = slot.role === "預言家"
            ? (eff(g, t) === "wolf" ? "查殺" : "金水")
            : displayRoleForCheck(g, pend.target);
          slot.checks.push({ day: g.day, seat: pend.target, role: result });
          note(g, e.role + "查驗：" + pend.target + "號（" + result + "）");
        }
      } else if (pend.kind === "poison") {
        var pt = P(g, pend.target);
        if (pt && pt.alive) {
          if (ctx.poisonImmune.indexOf(pend.target) !== -1) {
            note(g, e.role + "毒藥被抵擋：" + pend.target + "號");
          } else {
            H().die(g, pend.target, "毒殺", rnd);
          }
        }
      } else if (pend.kind === "guard" && slot) {
        var poisonedAtGuard = pend.target && (
          slot.poisonAttemptNight === g.day ||
          ch.witchPoison === pend.target ||
          poisonTargets.indexOf(pend.target) !== -1 ||
          (res && res.poisoned === pend.target) ||
          ctx.extraKills.some(function (x) {
            return x.seat === pend.target && x.reason === "毒殺";
          }));
        if (poisonedAtGuard && slot.antiPoison > 0 &&
            slot.antiPoisonNight !== g.day) {
          slot.antiPoison -= 1;
          slot.antiPoisonNight = g.day;
          note(g, e.role + "守衛抵擋毒藥一次（" + pend.target + "號），剩餘 " +
            slot.antiPoison + " 次");
        }
        slot.guardLast = pend.target || 0;
      } else if (pend.kind === "double") {
        var dt = P(g, pend.target);
        if (dt && dt.alive && pend.target !== ch.wolfVictim) {
          if (ctx.protect.indexOf(pend.target) !== -1) {
            note(g, e.role + "雙刀被守護擋住：" + pend.target + "號");
          } else {
            ctx.extraKills.push({ seat: pend.target, reason: "夜殺" });
            note(g, e.role + "雙刀：" + pend.target + "號");
          }
        }
      } else if (pend.kind === "phantomHunt" && pend.target) {
        resolveHunt(g, e.seat, pend.target, rnd);
      } else if (pend.kind === "phantomGuard" && slot) {
        slot.guardLast = pend.target || 0;
      }
      e.pending = {};
      e.pendingPoison = null;
      // 今晚冇用守衛/幻影守護身份 → 連守限制解除，翌晚可再守同一人
      e.slots.forEach(function (slot, idx) {
        var usedGuard = (pend.kind === "guard" || pend.kind === "phantomGuard") &&
          (pend.slotIdx || 0) === idx;
        if (!usedGuard && (slot.role === "守衛" || slot.role === PHANTOM)) {
          slot.guardLast = 0;
        }
      });
    });
    var ph = b2.phantom;
    if (ph) {
      var pp = ph.pending || {};
      if (pp.kind === "phantomHunt" && pp.target) {
        resolveHunt(g, ph.seat, pp.target, rnd);
      } else if (pp.kind === "phantomGuard") {
        ph.guardLast = pp.target || 0;
      } else {
        ph.guardLast = 0; // 獵魔形態嗰晚冇守，連守限制解除
      }
      ph.pending = {};
    }
    computeUnlock(g);
  }

  /* ---------- kill / afterDeath ---------- */
  function kill(g, seat, reason, ctx) {
    var b2 = S(g), p = P(g, seat);
    if (!p) return undefined;
    if (reason === "自爆" && MECH_ROLES.indexOf(p.role) !== -1) return false;
    if (b2.invincibleBypassSeat === seat && reason === "夜殺") return undefined;
    // 只擋夜間傷害：白天放逐後獵人槍唔受上晚守護影響（phase 由 night/day.html 維護）
    var nightCtx = g.phase === "night" || (!g.phase && !!ctx);
    if (!nightCtx) return undefined;
    var ph = b2.phantom;
    if (ph && ph.formNight === g.day) {
      if (ph.form === "guard" && ph.guardTarget === seat &&
          NIGHT_DAMAGE.indexOf(reason) !== -1) return false;
      if (ph.form === "hunter" && ph.seat === seat && reason === "毒殺") return false;
    }
    var blocked = false;
    Object.keys(b2.mechs).forEach(function (k) {
      var e = b2.mechs[k];
      e.slots.forEach(function (slot) {
        if (blocked) return;
        // 機械守衛抵擋毒藥一次
        if (slot.role === "守衛" && slot.guardNight === g.day &&
            slot.guardTonight === seat && reason === "毒殺" &&
            slot.antiPoison > 0 && slot.antiPoisonNight !== g.day) {
          slot.antiPoison -= 1;
          slot.antiPoisonNight = g.day;
          note(g, e.role + "守衛抵擋毒藥一次（" + seat + "號），剩餘 " +
            slot.antiPoison + " 次");
          blocked = true;
        }
        // 覺醒學幻影：守衛形態抵擋所有夜傷 / 獵魔形態免疫毒
        if (slot.role === PHANTOM && slot.formNight === g.day) {
          if (slot.form === "guard" && slot.formGuardTarget === seat &&
              NIGHT_DAMAGE.indexOf(reason) !== -1) blocked = true;
          if (slot.form === "hunter" && e.seat === seat && reason === "毒殺") {
            blocked = true;
          }
        }
      });
    });
    return blocked ? false : undefined;
  }
  function afterDeath(g, seat, reason, queue, rnd) {
    rnd = rndOf(rnd);
    var b2 = S(g), e = b2.mechs[seat], p = P(g, seat);
    if (e && p && !e.shotFired && (reason === "夜殺" || reason === "放逐")) {
      var idx = e.role === AWAKENED ? e.identityIdx : 0;
      var slot = idx >= 0 ? e.slots[idx] : null;
      // 獵人槍係被動觸發：切換身份鎖主動技，唔鎖槍；被毒（毒殺）唔開槍
      if (slot && (slot.role === "獵人" || slot.role === "狼王") &&
          g.day >= slot.effectiveFrom) {
        e.shotFired = true;
        var shotReason = slot.role === "狼王" ? "狼王槍殺" : "獵人槍殺";
        var target = (e.shotTarget && validTarget(g, seat, e.shotTarget))
          ? e.shotTarget : 0;
        if (!target && p.isMe) {
          // 真人自己揀槍口：跟 game.js pendingShot 流程，白天公佈時揀
          g.pendingShot = { seat: seat, role: p.role, reason: reason,
            shotReason: shotReason, day: g.day };
        } else {
          if (!target) target = goodTarget(g, [seat], rnd);
          if (target && queue) {
            queue.push({ seat: target, reason: shotReason });
            note(g, e.role + "學獵人開槍：" + target + "號");
          }
        }
      }
    }
    computeUnlock(g); // 小狼/大機出局 → 翌晚帶刀/雙刀解鎖
  }

  /* ---------- faction / win / exile ---------- */
  function faction(g, p) {
    if (!p) return null;
    if (MECH_ROLES.indexOf(p.role) !== -1) return "wolf";
    if (p.role === PHANTOM) return "good";
    return null;
  }
  function win() { return null; }   // 屠邊由 core 計，冇獨立勝利
  function exile() { return undefined; }

  /* ---------- mySteps ---------- */
  function seatStep(key, title, prompt, opts) {
    opts = opts || {};
    return { key: key, title: title, prompt: prompt,
      count: opts.count || 1, min: opts.min === undefined ? 1 : opts.min,
      allowSelf: !!opts.allowSelf, forbidden: opts.forbidden || [],
      optional: !!opts.optional, info: opts.info || "" };
  }
  function infoStep(title, prompt) {
    return { infoOnly: true, title: title, prompt: prompt };
  }
  function slotActionStep(g, entry, idx, bothMode) {
    var slot = entry.slots[idx];
    if (!slot) return null;
    var key = bothMode ? "slot" + idx + "Target" : null;
    var label = bothMode ? "身份" + (idx === 0 ? "一" : "二") + " · " : "";
    if (g.day < slot.effectiveFrom) {
      return infoStep(label + slot.role,
        "已模仿" + slot.role + "，技能第 " + slot.effectiveFrom + " 晚先生效。");
    }
    if (CHECK_ROLES.indexOf(slot.role) !== -1) {
      var unchecked = aliveList(g).filter(function (p) {
        return p.seat !== entry.seat &&
          !slot.checks.some(function (c) { return c.seat === p.seat; });
      });
      if (!unchecked.length) {
        return infoStep(label + slot.role + "查驗", "存活玩家已全部查驗過。");
      }
      return seatStep(key || "checkTarget", label + slot.role + "查驗",
        "揀一位玩家查驗真實身份。",
        { forbidden: [entry.seat].concat(
            slot.checks.map(function (c) { return c.seat; })) });
    }
    if (slot.role === "女巫") {
      if (slot.poisonUsed) {
        return infoStep(label + "女巫毒藥", "毒藥已用（剩餘 0 瓶）。");
      }
      return seatStep(key || "poisonTarget", label + "女巫毒藥",
        "可毒一位玩家（全場一瓶，可留起唔用）。",
        { min: 0, optional: true, forbidden: [entry.seat],
          info: "毒藥剩餘 1 瓶" });
    }
    if (slot.role === "守衛") {
      return seatStep(key || "guardTarget", label + "守衛守護",
        "揀一位玩家守護（可自守，不可連守同一人；可空守）。",
        { min: 0, optional: true, allowSelf: true,
          forbidden: slot.guardLast ? [slot.guardLast] : [],
          info: "守護擋狼刀；抵擋毒藥剩餘 " + slot.antiPoison + " 次" });
    }
    if (slot.role === "獵人" || slot.role === "狼王") {
      return infoStep(label + slot.role,
        "出局時可開槍帶走一位玩家（被毒則無法開槍）。");
    }
    if (slot.role === "狼人") {
      computeUnlock(g);
      if (entry.doubleUnlocked) {
        return seatStep(key || "doubleKnifeTarget", label + "雙刀",
          "已解鎖雙刀：揀第二刀目標（可唔用第二刀）。",
          { min: 0, optional: true, forbidden: [entry.seat] });
      }
      if (bothLearnedWolf(g) && entry.role === SMALL) {
        return infoStep(label + "小狼",
          g.day >= S(g).joinedNight
            ? "已入狼隊參與狼刀（無雙刀）。"
            : "下一晚入狼隊參與狼刀，當晚狼刀無敵刀（無雙刀）。");
      }
      return infoStep(label + "小狼",
        entry.knifeUnlocked ? "已帶刀，今晚參與狼刀（雙刀未解鎖）。"
          : "未帶刀：等小狼出局後先帶刀/雙刀。");
    }
    if (RELEARN_ROLES.indexOf(slot.role) !== -1) {
      if (slot.relearned || g.day < 2) {
        return infoStep(label + slot.role, "模仿機械狼，冇主動技能。");
      }
      return seatStep(key || "relearnTarget", label + "重新模仿",
        "模仿到機械狼：今晚可重新模仿一位玩家，新技能翌晚生效（可唔換）。",
        { min: 0, optional: true, forbidden: [entry.seat] });
    }
    if (slot.role === PHANTOM) {
      var steps = [{
        key: bothMode ? "slot" + idx + "Form" : "phantomForm",
        title: label + PHANTOM + "形態", prompt: "揀今晚形態。",
        options: [
          { label: "守衛形態（抵擋所有夜傷，可自守）", value: "guard" },
          { label: "獵魔人形態（狩獵剩餘 " + (slot.huntUsed ? 0 : 1) +
              " 次，免疫毒）", value: "hunter" }
        ],
        info: "狩獵剩餘 " + (slot.huntUsed ? 0 : 1) + " 次"
      }];
      steps.push(seatStep(
        bothMode ? "slot" + idx + "GuardTarget" : "guardTarget",
        label + "守衛形態守護", "只在守衛形態生效（可自守，不可連守同一人）。",
        { min: 0, optional: true, allowSelf: true,
          forbidden: slot.guardLast ? [slot.guardLast] : [] }));
      if (!slot.huntUsed) {
        steps.push(seatStep(
          bothMode ? "slot" + idx + "HuntTarget" : "huntTarget",
          label + "獵魔狩獵",
          "只在獵魔人形態生效：獵中狼目標死，獵中好人自己死（可唔獵）。",
          { min: 0, optional: true, forbidden: [entry.seat],
            info: "狩獵剩餘 1 次" }));
      }
      return steps;
    }
    return infoStep(label + slot.role, "模仿" + slot.role + "，冇夜晚主動技能。");
  }
  function flattenSteps(list) {
    var out = [];
    list.forEach(function (s) {
      if (!s) return;
      if (Array.isArray(s)) out = out.concat(s); else out.push(s);
    });
    return out;
  }
  function mySteps(g, me) {
    var b2 = S(g);
    var p = (typeof me === "number") ? P(g, me)
      : (me && me.seat ? me : P(g, g.mySeat));
    if (!p || !p.alive) return null;
    if (p.role === PHANTOM) {
      var ph = b2.phantom;
      if (!ph) return null;
      var steps = [{
        key: "form", title: PHANTOM + "形態",
        prompt: "每晚揀一個身份做當晚身份，可連續揀同一形態。",
        options: [
          { label: "守衛形態（抵擋所有夜傷，可自守）", value: "guard" },
          { label: "獵魔人形態（狩獵剩餘 " + (ph.huntUsed ? 0 : 1) +
              " 次，免疫毒）", value: "hunter" }
        ],
        info: "狩獵剩餘 " + (ph.huntUsed ? 0 : 1) + " 次"
      }];
      steps.push(seatStep("guardTarget", "守衛形態守護",
        "只在守衛形態生效：守一位玩家（包括自己），抵擋所有夜間傷害，不可連守同一人。",
        { min: 0, optional: true, allowSelf: true,
          forbidden: ph.guardLast ? [ph.guardLast] : [] }));
      if (!ph.huntUsed) {
        steps.push(seatStep("huntTarget", "獵魔狩獵",
          "只在獵魔人形態生效：獵中狼目標死，獵中好人自己死（可唔獵，留返狩獵）。",
          { min: 0, optional: true, forbidden: [p.seat],
            info: "狩獵剩餘 1 次" }));
      } else {
        steps.push(infoStep("獵魔狩獵",
          "狩獵已用（剩餘 0 次）；獵魔人形態仍然免疫毒。"));
      }
      return steps;
    }
    if (MECH_ROLES.indexOf(p.role) === -1) return null;
    var e = b2.mechs[p.seat];
    if (!e) return null;
    if (e.role === AWAKENED) {
      if (e.slots.length < 2) {
        return [seatStep("learnTargets", "學習兩個技能",
          "首晚必須揀兩位玩家，學習佢哋嘅技能做兩個身份（不可自爆，最後一狼先帶刀）。",
          { count: 2, min: 2, forbidden: [p.seat] })];
      }
      var mine = (p.s33Mine && p.s33Mine[AWAKENED]) || {};
      var pendingIdx = (mine.identityIdx === 0 || mine.identityIdx === 1)
        ? mine.identityIdx
        : (e.identityNight === g.day ? e.identityIdx : null);
      var prevIdx = (e.identityNight && e.identityNight < g.day)
        ? e.identityIdx : e.prevIdentityIdx;
      var prevNight = (e.identityNight && e.identityNight < g.day)
        ? e.identityNight : e.prevIdentityNight;
      var steps2 = [{
        key: "identityIdx", title: "揀今晚身份",
        prompt: "揀一個身份做今晚身份；切換身份當晚主動技能鎖定，連續同身份先可用。",
        options: [0, 1].map(function (i) {
          return { label: "身份" + (i === 0 ? "一" : "二") + "：" +
            slotRole(e, i) + (prevIdx === i ? "（上晚身份）" : ""), value: i };
        }),
        info: prevIdx >= 0
          ? "上晚身份：" + slotRole(e, prevIdx) + "；切換今晚鎖主動技"
          : "首晚學習後第一次揀身份，今晚唔鎖技能"
      }];
      if (pendingIdx === 0 || pendingIdx === 1) {
        var locked = (prevIdx === 0 || prevIdx === 1) &&
          prevNight === g.day - 1 && pendingIdx !== prevIdx;
        if (locked) {
          steps2.push(infoStep(slotRole(e, pendingIdx) + "（已鎖定）",
            "切換身份當晚不能發動主動技能；翌晚繼續呢個身份先可用。"));
        } else {
          steps2 = steps2.concat(flattenSteps([slotActionStep(g, e, pendingIdx, false)]));
        }
      } else {
        // 未揀身份：兩個身份行動步都出，pre 只用揀中嗰個
        steps2 = steps2.concat(flattenSteps([
          slotActionStep(g, e, 0, true), slotActionStep(g, e, 1, true)]));
      }
      return steps2;
    }
    if (!e.slots.length) {
      return [seatStep("learnTarget", "模仿",
        "揀一位玩家模仿，獲得佢嘅技能（不與狼隊見面、不可自爆，第二晚起生效）。",
        { forbidden: [p.seat] })];
    }
    return flattenSteps([slotActionStep(g, e, 0, false)]);
  }

  var handler = { init: init, bot: bot, pre: pre, post: post, kill: kill,
    afterDeath: afterDeath, win: win, faction: faction, exile: exile,
    mySteps: mySteps };

  if (root.HK33 && root.HK33.register) root.HK33.register("b2", handler);
  root.HK33B2 = handler;
  if (typeof module !== "undefined" && module.exports) module.exports = handler;
})(typeof window !== "undefined" ? window : globalThis);
