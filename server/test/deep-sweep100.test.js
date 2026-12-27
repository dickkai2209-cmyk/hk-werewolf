"use strict";
/* ninefix100-C server deep-sweep regression: authenticated
   GET /api/ranking ('me') forced a full mergeRanking recompute on
   every request. The public rows were cached 10s in index.js and
   the ranking INPUTS (all registered users + all match records)
   cached 10s in db.js (66C), but the merge itself — matchStats
   over every record, parseHistory JSON.parse of every cloud-
   history user's save, sort of every ranked user — reran per
   request whenever a token was presented (rankingForUser), and
   per rotated season string on the public path (listRanking).
   78C bounded it to 120/min/IP; the per-request cost still grows
   without bound with total users/records, and a free registered
   account + IP rotation multiplies it. Probe (4000 users, 2000
   cloud-history, 18000 match rows): see REPORT.md.
   Fix: memoise the merged rows per season on the inputs-cache
   object itself, so the memo lives and dies with the 10s inputs
   cache and every mutation that drops that cache (recordMatch,
   upsertSave, create/update/delete user) also drops the memo —
   freshness semantics are exactly the pre-fix ones. Season memo
   is a 4-entry LRU so season rotation cannot grow memory.
   listRanking returns id-stripped copies; rankingForUser builds
   a fresh row, so callers cannot poison the memo. */
const test = require("node:test");
const assert = require("node:assert");
const { createServer } = require("../src/index");
const { getDb, resetDb, currentSeason } = require("../src/db");
const { signToken } = require("../src/auth");

const SECRET = "sweep100-secret";
const MARKER = "sweep100histmarker";

/* Cloud history string carrying a unique marker, so a JSON.parse
   counter can prove whether parseHistory reran (the merge). */
function histStr(wins) {
  return JSON.stringify(Array.from({ length: 20 }, (_, i) => ({
    myWin: i < wins, mySeat: 1, mvpSeat: 2,
    players: [{ seat: 1, name: MARKER }, { seat: 2, name: "對手" }],
  })));
}

/* Season merge filters matchRows via seasonOf -> Date.parse per
   row (cloud history is all-time only, so no JSON.parse there);
   a Date.parse counter proves whether a season re-merged. */
function countDateParses(fn) {
  const orig = Date.parse;
  let n = 0;
  Date.parse = function (s) { n++; return orig.call(Date, s); };
  try { return { out: fn(), parses: n }; }
  finally { Date.parse = orig; }
}

function countHistoryParses(fn) {
  const orig = JSON.parse;
  let n = 0;
  JSON.parse = function (s, reviver) {
    if (typeof s === "string" && s.includes(MARKER)) n++;
    return orig.call(JSON, s, reviver);
  };
  try { return { out: fn(), parses: n }; }
  finally { JSON.parse = orig; }
}

/* 130 cloud-history users (past the 100-row list cap) + 2 server-
   record users. Returns ids in creation order. */
function seed(db) {
  const ids = [];
  for (let i = 0; i < 130; i++) {
    const u = db.createUser({ email: "sweep100c" + i + "@example.com",
      name: "雲端玩家" + i + "號", provider: "email" });
    db.upsertSave(u.id, { "hk-game-result-history": histStr(i % 21) });
    ids.push(u.id);
  }
  const a = db.createUser({ email: "sweep100a@example.com",
    name: "結算甲", provider: "email" });
  const b = db.createUser({ email: "sweep100b@example.com",
    name: "結算乙", provider: "email" });
  for (let m = 0; m < 3; m++) {
    db.recordMatch({ matchId: "sweep100-match-" + m,
      board: "12-standard", winner: "good",
      players: [
        { userId: a.id, seat: 1, role: "seer", won: true, isMvp: m === 0 },
        { userId: b.id, seat: 2, role: "wolf", won: false, isMvp: false },
      ] });
  }
  return { ids, a, b };
}

function checkMemo(db, label) {
  const { ids, a, b } = seed(db);

  /* Warm the all-time memo, then repeats must not re-merge:
     zero history parses across rankingForUser + listRanking. */
  const warm = db.rankingForUser(a.id);
  assert.strictEqual(warm.games, 3, label + ": server games");
  assert.strictEqual(warm.wins, 3, label + ": server wins");
  assert.strictEqual(warm.source, "server");
  const again = countHistoryParses(() => {
    for (let i = 0; i < 5; i++) {
      assert.deepStrictEqual(db.rankingForUser(a.id), warm);
      db.listRanking(100);
      db.rankingForUser(ids[7]);
    }
  });
  assert.strictEqual(again.parses, 0,
    label + ": repeat ranking reads must not re-merge (no history parse)");

  /* Shape/limit semantics unchanged: cap 100, default 50,
     limit null = all rows, no id leaks, order stable. */
  const top = db.listRanking(100000);
  assert.strictEqual(top.length, 100, label + ": limit clamped to 100");
  assert.strictEqual(db.listRanking(undefined).length, 50,
    label + ": default limit 50");
  const all = db.listRanking(null);
  assert.strictEqual(all.length, 132, label + ": limit null = every row");
  for (const r of all) assert.ok(!("id" in r), label + ": no id in rows");
  assert.deepStrictEqual(db.listRanking(100), top,
    label + ": repeat list identical");
  for (let i = 1; i < all.length; i++) {
    assert.ok(all[i - 1].score >= all[i].score,
      label + ": sorted by score desc");
  }

  /* Caller mutation cannot poison the memo. */
  top[0].score = -999999;
  top[0].name = "污染";
  const top2 = db.listRanking(100);
  assert.notStrictEqual(top2[0].score, -999999,
    label + ": memo immune to caller mutation");
  assert.notStrictEqual(top2[0].name, "污染");

  /* Season memo: first season read merges (cloud fallback is
     all-time only, so season rows are server-record users),
     repeat does not; rotating past 4 seasons evicts the oldest
     (bounded memory) and it recomputes on return. */
  const season = currentSeason();
  const sWarm = db.rankingForUser(a.id, { season });
  assert.strictEqual(sWarm.games, 3, label + ": season games");
  const sAgain = countDateParses(() => {
    assert.deepStrictEqual(
      db.rankingForUser(a.id, { season }), sWarm);
    assert.strictEqual(
      db.listRanking(100, { season }).length, 2,
      label + ": season rows are server-record users only");
  });
  assert.strictEqual(sAgain.parses, 0,
    label + ": season repeat must not re-merge");
  for (const y of ["2001-01", "2002-01", "2003-01", "2004-01"]) {
    db.listRanking(10, { season: y });
  }
  const evicted = countDateParses(() =>
    db.rankingForUser(a.id, { season }));
  assert.ok(evicted.parses > 0,
    label + ": oldest season evicted past the 4-entry memo (recompute)");
  assert.deepStrictEqual(evicted.out, sWarm,
    label + ": recomputed season row identical");

  /* Freshness: a finished game shows in 'me' immediately
     (recordMatch drops the inputs cache + memo with it). */
  const beforeGames = db.rankingForUser(b.id).games;
  db.recordMatch({ matchId: "sweep100-fresh", board: "12-standard",
    winner: "wolf", players: [
      { userId: b.id, seat: 2, role: "wolf", won: true, isMvp: true }] });
  const after = db.rankingForUser(b.id);
  assert.strictEqual(after.games, beforeGames + 1,
    label + ": finished game recorded and visible at once");
  assert.strictEqual(after.wins, 1);

  /* Freshness: a cloud-history save write is reflected at once. */
  const cloudId = ids[0]; /* histStr(0): 0 wins */
  assert.strictEqual(db.rankingForUser(cloudId).wins, 0);
  db.upsertSave(cloudId, { "hk-game-result-history": histStr(20) });
  assert.strictEqual(db.rankingForUser(cloudId).wins, 20,
    label + ": save write drops the memo");

  /* Unknown user: null, as before. */
  assert.strictEqual(db.rankingForUser("u_missing"), null);
}

test("100C sqlite: ranking merge memoised per season, freshness kept",
  () => {
    resetDb();
    checkMemo(getDb({ backend: "memory" }), "sqlite");
  });

test("100C json: ranking merge memoised per season, freshness kept",
  () => {
    resetDb();
    checkMemo(getDb({ backend: "json", dataDir: ":memory:" }), "json");
  });

test("100C HTTP: authed ranking me + public/guest/bad-season unchanged",
  async () => {
    resetDb();
    const db = getDb({ backend: "memory" });
    const { a } = seed(db);
    const guest = db.createUser({ name: "訪客", provider: "guest" });
    const app = createServer({ db, config: { staticDir: null, port: 0,
      host: "127.0.0.1", jwtSecret: SECRET } });
    const addr = await app.listen(0, "127.0.0.1");
    const base = "http://127.0.0.1:" + addr.port;
    const get = async (p, tok) => {
      const r = await fetch(base + p, { headers: tok
        ? { authorization: "Bearer " + tok } : {} });
      return { status: r.status, body: await r.json() };
    };
    try {
      const tok = signToken({ sub: a.id, provider: "email" }, SECRET);
      const r1 = await get("/api/ranking?limit=5", tok);
      assert.strictEqual(r1.status, 200);
      assert.strictEqual(r1.body.ranking.length, 5);
      assert.strictEqual(r1.body.me.games, 3);
      assert.strictEqual(r1.body.me.wins, 3);
      assert.ok(r1.body.me.rank >= 1);
      assert.ok(!("id" in r1.body.ranking[0]), "public rows id-free");
      const r2 = await get("/api/ranking?limit=5", tok);
      assert.deepStrictEqual(r2.body, r1.body, "repeat identical");

      const pub = await get("/api/ranking?limit=5", null);
      assert.strictEqual(pub.status, 200);
      assert.strictEqual(pub.body.me, null, "public me stays null");
      assert.deepStrictEqual(pub.body.ranking, r1.body.ranking);

      const gTok = signToken({ sub: guest.id, provider: "guest" },
        SECRET);
      const g = await get("/api/ranking?limit=5", gTok);
      assert.strictEqual(g.status, 200);
      assert.strictEqual(g.body.me, null, "guest me stays null");

      const bad = await get("/api/ranking?season=nope", tok);
      assert.strictEqual(bad.status, 400);
      assert.strictEqual(bad.body.error, "bad_season");

      const season = await get(
        "/api/ranking?limit=5&season=current", tok);
      assert.strictEqual(season.status, 200);
      assert.strictEqual(season.body.me.games, 3);
      assert.strictEqual(season.body.ranking.length, 2,
        "season rows server-record only");
    } finally {
      await app.close();
    }
  });
