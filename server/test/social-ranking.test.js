"use strict";
/* Batch 4B: friends/guilds real API + server match-record ranking.
   Temp DATA_DIR db injected; tokens signed with a throwaway secret. */
const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createServer } = require("../src/index");
const { getDb, resetDb } = require("../src/db");
const { signToken } = require("../src/auth");
const { isWolf } = require("../src/game-engine");

const SECRET = "test-social-secret-not-a-real-credential";
let dataDir, db, seq = 0;

test.before(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "hk-social-test-"));
  db = getDb({ dataDir });
});
test.after(() => {
  resetDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function startApp(t, config) {
  const app = createServer({
    db,
    config: Object.assign(
      { port: 0, host: "127.0.0.1", staticDir: null, phaseTimeoutMs: 0,
        jwtSecret: SECRET },
      config || {}),
  });
  const addr = await app.listen(0, "127.0.0.1");
  t.after(() => app.close());
  return { app, port: addr.port };
}

function reqJson(port, method, p, body, headers) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request({
      host: "127.0.0.1", port, path: p, method,
      headers: Object.assign(
        payload ? { "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload) } : {},
        headers || {}),
    }, (res) => {
      let text = "";
      res.on("data", (c) => { text += c; });
      res.on("end", () => resolve({
        status: res.statusCode, headers: res.headers, text,
        json: text ? JSON.parse(text) : null,
      }));
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function makeUser(name, provider) {
  seq++;
  const user = db.createUser({
    email: provider === "guest" ? null : "social" + seq + "@example.com",
    passHash: "secret-hash", provider: provider || "email", name,
  });
  return { user, auth: { Authorization: "Bearer " +
    signToken({ sub: user.id, provider: user.provider }, SECRET) } };
}
function assertNoEmail(res, label) {
  assert.ok(!res.text.includes("@example.com"), label + " leaks email");
  assert.ok(!res.text.includes("secret-hash"), label + " leaks passHash");
  assert.ok(!res.text.includes('"email"'), label + " has email field");
}

test("friends/guilds: unauthenticated 401, guest 403, guild list public", async (t) => {
  const { port } = await startApp(t);
  for (const [method, p, body] of [
    ["GET", "/api/friends", undefined],
    ["POST", "/api/friends/requests", { target: "x" }],
    ["POST", "/api/guilds", { name: "狼群" }],
    ["POST", "/api/guilds/g_x/join", {}],
    ["DELETE", "/api/friends/u_x", undefined],
  ]) {
    const res = await reqJson(port, method, p, body);
    assert.strictEqual(res.status, 401, method + " " + p);
    assert.strictEqual(res.json.error, "unauthorized");
  }
  const bad = await reqJson(port, "GET", "/api/friends", undefined,
    { Authorization: "Bearer not-a-token" });
  assert.strictEqual(bad.status, 401);

  const guest = makeUser("遊客甲", "guest");
  const g1 = await reqJson(port, "GET", "/api/friends", undefined, guest.auth);
  assert.strictEqual(g1.status, 403);
  assert.strictEqual(g1.json.error, "guest_not_allowed");
  const g2 = await reqJson(port, "POST", "/api/guilds",
    { name: "遊客會" }, guest.auth);
  assert.strictEqual(g2.status, 403);

  const list = await reqJson(port, "GET", "/api/guilds");
  assert.strictEqual(list.status, 200);
  assert.strictEqual(list.json.ok, true);
  assert.ok(Array.isArray(list.json.guilds));
  assert.strictEqual(list.json.mine, null);
});

test("friends flow: invite/accept/decline/cancel/delete, no email leak", async (t) => {
  const { port } = await startApp(t);
  const a = makeUser("阿甲"), b = makeUser("阿乙"), c = makeUser("阿丙");

  const empty = await reqJson(port, "GET", "/api/friends", undefined, a.auth);
  assert.strictEqual(empty.status, 200);
  assert.deepStrictEqual(empty.json.friends, []);
  assert.deepStrictEqual(empty.json.incoming, []);
  assert.strictEqual(empty.json.me.id, a.user.id);
  assertNoEmail(empty, "friends list");

  const self = await reqJson(port, "POST", "/api/friends/requests",
    { target: a.user.id }, a.auth);
  assert.strictEqual(self.status, 400);
  assert.strictEqual(self.json.error, "cannot_add_self");
  const missing = await reqJson(port, "POST", "/api/friends/requests",
    { target: "無呢個人" }, a.auth);
  assert.strictEqual(missing.status, 404);

  /* Invite by exact display name. */
  const invite = await reqJson(port, "POST", "/api/friends/requests",
    { target: "阿乙" }, a.auth);
  assert.strictEqual(invite.status, 201);
  assert.strictEqual(invite.json.status, "pending");
  assert.strictEqual(invite.json.to.id, b.user.id);
  assertNoEmail(invite, "invite");
  const dup = await reqJson(port, "POST", "/api/friends/requests",
    { target: b.user.id }, a.auth);
  assert.strictEqual(dup.status, 409);
  assert.strictEqual(dup.json.error, "request_pending");

  /* Only the addressee can accept. */
  const wrongAccept = await reqJson(port, "POST",
    "/api/friends/requests/" + invite.json.requestId + "/accept", {}, c.auth);
  assert.strictEqual(wrongAccept.status, 404);
  const bList = await reqJson(port, "GET", "/api/friends", undefined, b.auth);
  assert.strictEqual(bList.json.incoming.length, 1);
  assert.strictEqual(bList.json.incoming[0].from.name, "阿甲");
  const accept = await reqJson(port, "POST",
    "/api/friends/requests/" + invite.json.requestId + "/accept", {}, b.auth);
  assert.strictEqual(accept.status, 200);
  assert.strictEqual(accept.json.status, "accepted");
  const aList = await reqJson(port, "GET", "/api/friends", undefined, a.auth);
  assert.deepStrictEqual(aList.json.friends.map((f) => f.id), [b.user.id]);
  const again = await reqJson(port, "POST", "/api/friends/requests",
    { target: "阿乙" }, a.auth);
  assert.strictEqual(again.status, 409);
  assert.strictEqual(again.json.error, "already_friends");

  /* Delete, then decline path. */
  const del = await reqJson(port, "DELETE",
    "/api/friends/" + b.user.id, undefined, a.auth);
  assert.strictEqual(del.status, 200);
  const invite2 = await reqJson(port, "POST", "/api/friends/requests",
    { target: b.user.id }, a.auth);
  assert.strictEqual(invite2.status, 201);
  const decline = await reqJson(port, "POST",
    "/api/friends/requests/" + invite2.json.requestId + "/decline", {}, b.auth);
  assert.strictEqual(decline.json.status, "declined");
  assert.deepStrictEqual(
    (await reqJson(port, "GET", "/api/friends", undefined, a.auth))
      .json.outgoing, []);

  /* Cancel outgoing; reverse invite auto-accepts. */
  const invite3 = await reqJson(port, "POST", "/api/friends/requests",
    { target: c.user.id }, a.auth);
  const cancel = await reqJson(port, "DELETE",
    "/api/friends/requests/" + invite3.json.requestId, undefined, a.auth);
  assert.strictEqual(cancel.json.status, "cancelled");
  const invite4 = await reqJson(port, "POST", "/api/friends/requests",
    { target: c.user.id }, a.auth);
  assert.strictEqual(invite4.status, 201);
  const reverse = await reqJson(port, "POST", "/api/friends/requests",
    { target: a.user.id }, c.auth);
  assert.strictEqual(reverse.status, 200);
  assert.strictEqual(reverse.json.status, "accepted");
  assert.deepStrictEqual(
    (await reqJson(port, "GET", "/api/friends", undefined, c.auth))
      .json.friends.map((f) => f.id), [a.user.id]);

  /* Ambiguous display name: candidates by id+name only. */
  const d1 = makeUser("同名"), d2 = makeUser("同名");
  const amb = await reqJson(port, "POST", "/api/friends/requests",
    { target: "同名" }, a.auth);
  assert.strictEqual(amb.status, 409);
  assert.strictEqual(amb.json.error, "ambiguous_name");
  assert.deepStrictEqual(amb.json.candidates.map((x) => x.id).sort(),
    [d1.user.id, d2.user.id].sort());
  assertNoEmail(amb, "ambiguous candidates");
});

test("guilds flow: create/join/search/members/transfer/leave/dissolve", async (t) => {
  const { port } = await startApp(t);
  const owner = makeUser("會長甲"), member = makeUser("會員乙"),
    outsider = makeUser("路人丙");

  for (const name of ["x", "呢個公會名真係太長啦超過十六個字呀"]) {
    const bad = await reqJson(port, "POST", "/api/guilds", { name }, owner.auth);
    assert.strictEqual(bad.status, 400, name);
    assert.strictEqual(bad.json.error, "invalid_guild_name");
  }
  const created = await reqJson(port, "POST", "/api/guilds",
    { name: "維港狼群" }, owner.auth);
  assert.strictEqual(created.status, 201);
  const guild = created.json.guild;
  assert.strictEqual(guild.myRole, "owner");
  assert.strictEqual(guild.memberCount, 1);
  assertNoEmail(created, "create guild");

  const dupName = await reqJson(port, "POST", "/api/guilds",
    { name: "維港狼群" }, outsider.auth);
  assert.strictEqual(dupName.status, 409);
  assert.strictEqual(dupName.json.error, "guild_name_taken");
  const second = await reqJson(port, "POST", "/api/guilds",
    { name: "第二會" }, owner.auth);
  assert.strictEqual(second.status, 409);
  assert.strictEqual(second.json.error, "already_in_guild");

  const search = await reqJson(port, "GET",
    "/api/guilds?q=" + encodeURIComponent("狼群"), undefined, member.auth);
  assert.strictEqual(search.json.guilds.length, 1);
  assert.strictEqual(search.json.mine, null);
  assert.strictEqual(search.json.me.id, member.user.id);
  const noHit = await reqJson(port, "GET", "/api/guilds?q=zzz-no-hit");
  assert.deepStrictEqual(noHit.json.guilds, []);

  const join = await reqJson(port, "POST",
    "/api/guilds/" + guild.id + "/join", {}, member.auth);
  assert.strictEqual(join.status, 200);
  assert.strictEqual(join.json.guild.memberCount, 2);
  const rejoin = await reqJson(port, "POST",
    "/api/guilds/" + guild.id + "/join", {}, member.auth);
  assert.strictEqual(rejoin.status, 409);
  assert.strictEqual(rejoin.json.error, "already_in_guild");

  const detail = await reqJson(port, "GET", "/api/guilds/" + guild.id,
    undefined, member.auth);
  assert.strictEqual(detail.json.guild.myRole, "member");
  assert.deepStrictEqual(detail.json.members.map((m) => [m.name, m.role]),
    [["會長甲", "owner"], ["會員乙", "member"]]);
  assertNoEmail(detail, "guild detail");

  /* Owner cannot just leave with members; transfer first. */
  const ownerLeave = await reqJson(port, "POST",
    "/api/guilds/" + guild.id + "/leave", {}, owner.auth);
  assert.strictEqual(ownerLeave.status, 409);
  assert.strictEqual(ownerLeave.json.error,
    "owner_must_transfer_or_dissolve");
  const badTransfer = await reqJson(port, "POST",
    "/api/guilds/" + guild.id + "/transfer",
    { targetId: outsider.user.id }, owner.auth);
  assert.strictEqual(badTransfer.status, 404);
  const notOwner = await reqJson(port, "POST",
    "/api/guilds/" + guild.id + "/transfer",
    { targetId: owner.user.id }, member.auth);
  assert.strictEqual(notOwner.status, 403);
  const transfer = await reqJson(port, "POST",
    "/api/guilds/" + guild.id + "/transfer",
    { targetId: member.user.id }, owner.auth);
  assert.strictEqual(transfer.status, 200);
  assert.strictEqual(transfer.json.guild.owner.id, member.user.id);
  assert.strictEqual(transfer.json.guild.myRole, "member");

  const leave = await reqJson(port, "POST",
    "/api/guilds/" + guild.id + "/leave", {}, owner.auth);
  assert.strictEqual(leave.status, 200);
  assert.strictEqual(leave.json.dissolved, false);

  /* Non-owner cannot dissolve; owner can. */
  const badDissolve = await reqJson(port, "DELETE",
    "/api/guilds/" + guild.id, undefined, outsider.auth);
  assert.strictEqual(badDissolve.status, 403);
  const dissolve = await reqJson(port, "DELETE",
    "/api/guilds/" + guild.id, undefined, member.auth);
  assert.strictEqual(dissolve.status, 200);
  const gone = await reqJson(port, "GET", "/api/guilds/" + guild.id);
  assert.strictEqual(gone.status, 404);

  /* Owner alone leaving dissolves; freed name can be reused. */
  const solo = await reqJson(port, "POST", "/api/guilds",
    { name: "維港狼群" }, outsider.auth);
  assert.strictEqual(solo.status, 201);
  const soloLeave = await reqJson(port, "POST",
    "/api/guilds/" + solo.json.guild.id + "/leave", {}, outsider.auth);
  assert.strictEqual(soloLeave.json.dissolved, true);
});

test("social write rate limit returns 429", async (t) => {
  const { port } = await startApp(t, { socialRateLimitPerMin: 2 });
  const a = makeUser("限流甲"), b = makeUser("限流乙"), c = makeUser("限流丙");
  assert.strictEqual((await reqJson(port, "POST", "/api/friends/requests",
    { target: b.user.id }, a.auth)).status, 201);
  assert.strictEqual((await reqJson(port, "POST", "/api/friends/requests",
    { target: c.user.id }, a.auth)).status, 201);
  const limited = await reqJson(port, "POST", "/api/friends/requests",
    { target: b.user.id }, a.auth);
  assert.strictEqual(limited.status, 429);
  assert.strictEqual(limited.json.error, "rate_limited");
  assert.ok(limited.json.retryAfterSec >= 1);
  /* Reads are not write-limited. */
  assert.strictEqual((await reqJson(port, "GET", "/api/friends",
    undefined, a.auth)).status, 200);
});

test("ranking: server records beat inflated cloud history; fallback labelled", async (t) => {
  const { port } = await startApp(t);
  const serverUser = makeUser("伺服器甲");
  const legacyUser = makeUser("舊歷史乙");
  const history = (wins) => Array.from({ length: wins }, (_, i) => ({
    id: "g" + i, ts: 1700000000000 + i, myWin: true, mySeat: 1,
    mvpSeat: 1, players: [{ seat: 1, isMe: true }, { seat: 2 }],
  }));
  /* Client-reported history claims 20 MVP wins; server saw 1 loss. */
  db.upsertSave(serverUser.user.id,
    { "hk-game-result-history": JSON.stringify(history(20)) });
  db.upsertSave(legacyUser.user.id,
    { "hk-game-result-history": JSON.stringify(history(2)) });

  const rec = db.recordMatch({ matchId: "match_test_rank_1",
    roomCode: "ABC123", board: "6-rookie", winner: "wolf",
    players: [{ userId: serverUser.user.id, seat: 3, role: "預言家",
      won: false, isMvp: false }] });
  assert.deepStrictEqual(rec, { recorded: 1, duplicate: false });
  const dup = db.recordMatch({ matchId: "match_test_rank_1",
    roomCode: "ABC123", board: "6-rookie", winner: "wolf",
    players: [{ userId: serverUser.user.id, seat: 3, role: "預言家",
      won: true, isMvp: true }] });
  assert.deepStrictEqual(dup, { recorded: 0, duplicate: true });

  const res = await reqJson(port, "GET", "/api/ranking?limit=100");
  assert.strictEqual(res.status, 200);
  const byName = Object.fromEntries(
    res.json.ranking.map((r) => [r.name, r]));
  assert.deepStrictEqual(
    (({ games, wins, winRate, score, source }) =>
      ({ games, wins, winRate, score, source }))(byName["伺服器甲"]),
    { games: 1, wins: 0, winRate: 0, score: 0, source: "server" });
  assert.strictEqual(byName["舊歷史乙"].source, "cloud-save-history");
  assert.strictEqual(byName["舊歷史乙"].games, 2);
  assert.strictEqual(res.json.source, "mixed");
  assertNoEmail(res, "ranking");
  assert.ok(!res.text.includes(serverUser.user.id), "ranking leaks user id");
  assert.ok(!res.text.includes(legacyUser.user.id), "ranking leaks user id");
  assert.strictEqual(res.json.me, null); /* anonymous: no me */

  const mine = await reqJson(port, "GET", "/api/ranking?limit=100",
    undefined, serverUser.auth);
  assert.strictEqual(mine.json.me.name, "伺服器甲");
  assert.strictEqual(mine.json.me.source, "server");
  assert.strictEqual(mine.json.me.games, 1);
  assert.ok(mine.json.me.rank >= 1);
  assert.ok(!("id" in mine.json.me));
});

test("real-room game_over hook records registered players once, guest/bots excluded", async (t) => {
  const { app } = await startApp(t);
  const a = makeUser("房主甲"), b = makeUser("房客乙");
  const guest = makeUser("房客遊客", "guest");

  /* Seat binding only from a valid registered-account token. */
  assert.strictEqual(app.rooms.resolveUserId(
    signToken({ sub: a.user.id }, SECRET)), a.user.id);
  assert.strictEqual(app.rooms.resolveUserId(
    signToken({ sub: guest.user.id }, SECRET)), null);
  assert.strictEqual(app.rooms.resolveUserId("garbage"), null);
  assert.strictEqual(app.rooms.resolveUserId(null), null);

  const created = app.rooms.createRoom("6-rookie", "房主甲", null, false,
    null, null, a.user.id);
  assert.ok(!created.error);
  const room = created.room;
  app.rooms.joinRoom(room.code, "房客乙", null, null, b.user.id);
  app.rooms.joinRoom(room.code, "房客遊客", null, null, null); // guest seat
  room.players.forEach((p) => { p.ready = true; });
  assert.deepStrictEqual(app.rooms.startGame(room, 1), { ok: true });
  assert.ok(room.matchId);
  assert.strictEqual(room.players.length, 6); // bots filled

  /* Public state must not leak account ids. */
  const stateText = JSON.stringify(app.rooms.stateFor(room, 1));
  assert.ok(!stateText.includes(a.user.id));
  assert.ok(!stateText.includes(b.user.id));

  /* Force a good win and fire game_over twice: one record set only. */
  room.players.forEach((p) => { if (isWolf(p.role)) p.alive = false; });
  assert.strictEqual(room.game.checkWin(), true);
  assert.strictEqual(room.game.winner, "good");
  room.game.checkWin();

  const records = db.listMatchRecords()
    .filter((r) => r.matchId === room.matchId);
  assert.strictEqual(records.length, 2);
  assert.deepStrictEqual(records.map((r) => r.userId).sort(),
    [a.user.id, b.user.id].sort());
  for (const r of records) {
    const seat = room.players.find((p) => p.userId === r.userId);
    assert.strictEqual(r.board, "6-rookie");
    assert.strictEqual(r.winner, "good");
    assert.strictEqual(r.role, seat.role);
    assert.strictEqual(r.seat, seat.seat);
    assert.strictEqual(r.won, !isWolf(seat.role));
    assert.ok(r.createdAt);
  }
  const ranking = db.listRanking(100);
  const rowA = ranking.find((r) => r.name === "房主甲");
  assert.strictEqual(rowA.source, "server");
  assert.strictEqual(rowA.games, 1);
});

test("guild chat presence: claimed guildId ignored, server membership wins", async (t) => {
  const { app } = await startApp(t);
  const owner = makeUser("頻道會長");
  const guild = db.createGuild(owner.user.id, "頻道狼群");
  const rooms = app.rooms;
  const mkConn = () => ({ sent: [], send(m) { this.sent.push(m); },
    on() {}, ping() {}, close() {} });
  const ctxFor = (conn) => ({ conn, err: (code) => conn.send({ type: "error", code }),
    bind() {}, bindSpectator() {}, room: null, me: null, setRoom() {} });

  /* Member with a forged claimed guild: server guild replaces it. */
  const c1 = mkConn();
  rooms.dispatch({ type: "presence_hello", playerId: "player_aaa",
    name: "頻道會長", guildId: "g_forged", guildName: "假公會",
    authToken: signToken({ sub: owner.user.id }, SECRET) }, ctxFor(c1));
  assert.strictEqual(rooms.presence.get(c1).guildId, guild.id);
  assert.strictEqual(rooms.presence.get(c1).guildName, "頻道狼群");
  assert.strictEqual(rooms.guildHistoryFor(c1).guildId, guild.id);

  /* Non-member claiming the real guild id: no guild, no channel. */
  const outsider = makeUser("頻道路人");
  const c2 = mkConn();
  rooms.dispatch({ type: "presence_hello", playerId: "player_bbb",
    name: "頻道路人", guildId: guild.id, guildName: "頻道狼群",
    authToken: signToken({ sub: outsider.user.id }, SECRET) }, ctxFor(c2));
  assert.strictEqual(rooms.presence.get(c2).guildId, null);
  assert.strictEqual(rooms.guildHistoryFor(c2).code, "no_guild");
  assert.strictEqual(rooms.postGuildChat(c2, "偷入").error, "no_guild");

  /* No token at all: claimed guild is not trusted either. */
  const c3 = mkConn();
  rooms.dispatch({ type: "presence_hello", playerId: "player_ccc",
    name: "無名", guildId: guild.id, guildName: "頻道狼群" }, ctxFor(c3));
  assert.strictEqual(rooms.presence.get(c3).guildId, null);
});

test("frontend pages wire real social/ranking APIs with honest states", () => {
  const root = path.join(__dirname, "..", "..", "homepage-hotspots");
  const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
  const socialApi = read("assets/social-api.js");
  assert.ok(socialApi.includes("/api/friends"));
  assert.ok(socialApi.includes("/api/guilds"));
  assert.ok(socialApi.includes("hk-auth-token"));

  const friends = read("friends.html");
  assert.ok(friends.includes("assets/social-api.js"));
  assert.ok(friends.includes("要登入註冊帳號先用到好友"));
  assert.ok(friends.includes("暫時未有好友"));

  const guild = read("guild.html");
  assert.ok(guild.includes("assets/social-api.js"));
  assert.ok(guild.includes("未加入公會"));
  const guildSearch = read("guild-search.html");
  assert.ok(guildSearch.includes("assets/social-api.js"));
  assert.ok(guildSearch.includes("暫時未有公會"));

  const ranking = read("ranking.html");
  assert.ok(ranking.includes("伺服器記錄"));
  assert.ok(ranking.includes("舊歷史"));
  assert.ok(ranking.includes("source"));

  const serverClient = read("assets/server-client.js");
  assert.ok(serverClient.includes("authToken"));
  assert.ok(serverClient.includes("hk-auth-token"));
});

test("JSON backend: friends/guilds/match records + ranking source", () => {
  resetDb();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hk-social-json-"));
  try {
    const jdb = getDb({ backend: "json", dataDir: dir });
    assert.strictEqual(jdb.backend, "json");
    const a = jdb.createUser({ email: "ja@example.com",
      provider: "email", name: "JSON甲" });
    const b = jdb.createUser({ email: "jb@example.com",
      provider: "email", name: "JSON乙" });
    const f = jdb.createFriendship(a.id, b.id);
    assert.throws(() => jdb.createFriendship(b.id, a.id),
      (e) => e.code === "FRIENDSHIP_EXISTS");
    jdb.setFriendshipStatus(f.id, "accepted");
    assert.strictEqual(jdb.listFriendships(b.id)[0].other.name, "JSON甲");

    const g = jdb.createGuild(a.id, "JSON狼群");
    assert.throws(() => jdb.createGuild(b.id, "json狼群"),
      (e) => e.code === "GUILD_NAME_TAKEN");
    jdb.addGuildMember(g.id, b.id, "member");
    assert.throws(() => jdb.addGuildMember(g.id, b.id, "member"),
      (e) => e.code === "ALREADY_IN_GUILD");
    assert.strictEqual(jdb.listGuilds("狼群")[0].memberCount, 2);
    assert.strictEqual(jdb.listGuildMembers(g.id).length, 2);

    assert.deepStrictEqual(jdb.recordMatch({ matchId: "match_json_1",
      board: "6-rookie", winner: "good",
      players: [{ userId: a.id, seat: 1, role: "獵人", won: true,
        isMvp: true }] }), { recorded: 1, duplicate: false });
    assert.deepStrictEqual(jdb.recordMatch({ matchId: "match_json_1",
      board: "6-rookie", winner: "good",
      players: [{ userId: a.id, seat: 1, role: "獵人", won: true }] }),
      { recorded: 0, duplicate: true });
    const ranking = jdb.listRanking(10);
    assert.strictEqual(ranking[0].name, "JSON甲");
    assert.strictEqual(ranking[0].source, "server");
    assert.strictEqual(ranking[0].score, 35);

    /* Persisted to disk: reload sees the same social state. */
    resetDb();
    const reloaded = getDb({ backend: "json", dataDir: dir });
    assert.strictEqual(reloaded.listFriendships(a.id).length, 1);
    assert.strictEqual(reloaded.listGuilds("")[0].name, "JSON狼群");
    assert.strictEqual(reloaded.listMatchRecords(a.id).length, 1);
  } finally {
    resetDb();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
