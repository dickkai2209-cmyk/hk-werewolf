"use strict";
/* HK Werewolf server storage (Group B: accounts + cloud save).
 *
 * Zero dependencies, Node built-ins only.
 *
 * Backends, in order:
 *   1. node:sqlite available (Node >= 22.5) -> SQLite file
 *      $DATA_DIR/hk-werewolf.sqlite  (default DATA_DIR: ./data relative to cwd,
 *      or the dataDir option). This is the normal production path on a host
 *      with a persistent disk.
 *   2. Otherwise -> JSON file $DATA_DIR/db.json (atomic tmp+rename writes).
 *      Also forced with HK_DB_BACKEND=json or getDb({ backend: "json" }).
 *      getDb({ backend: "memory" }) / dataDir ":memory:" keeps everything in
 *      RAM (tests).
 *
 * Postgres: the adapter was never implemented and "pg" was never a
 * dependency, so NO account/save/purchase data has ever been written to
 * Postgres by this server — the only store that has ever held data is
 * SQLite/JSON on DATA_DIR. ninefix69-C: a set DATABASE_URL (e.g. copied
 * from another service in the Render dashboard) therefore no longer
 * takes auth down: getDb() logs a loud warning (never the value — it
 * contains credentials), flags store.ignoredDatabaseUrl, and opens the
 * usual DATA_DIR store. This cannot split data, because there is no
 * Postgres copy to split from; unset DATABASE_URL to silence it. If a
 * real Postgres adapter is ever implemented, this ignore must be
 * revisited BEFORE any data is written there.
 * DATA_DIR failures (disk not mounted / unwritable) and a corrupt
 * SQLite/JSON file still throw from getDb(): silently falling back to
 * an ephemeral directory would create accounts that vanish on the next
 * deploy and diverge from the real store once the disk is fixed, and
 * auto-renaming a "corrupt" file aside would discard the only copy of
 * every account. index.js turns that throw into a loud degraded boot
 * (rooms-only, db state in /health + /api/config), never a silent one.
 * dbHealth() never throws.
 *
 * Collections:
 *   users(id, email, passHash, provider, providerId, name, createdAt,
 *         appleRefreshTokenEnc)
 *     provider: "email" | "guest" | future "apple" | "google".
 *     email is null for guests; unique (case-insensitive) when present.
 *     appleRefreshTokenEnc (apple-revoke 2026-12-28): AES-256-GCM
 *     ciphertext of the Apple refresh token (+ issuing client id),
 *     written by oauth.js only, read only to revoke on account
 *     deletion; never returned by any public user shape.
 *   saves(userId, data, version, updatedAt)   data = { "hk-*": value, ... }
 *   purchases(id, userId, txnId, productId, amount, currency, status,
 *             raw, createdAt)  -- reserved for Group C (IAP). txnId unique;
 *             recordPurchase is idempotent by txnId.
 *   reports(id, ts, target_id, target_name, reason, detail, room_code,
 *           reporter_id, reporter_name, status)  -- player reports
 *           (POST /api/reports); status starts 'received'. Helpers expose
 *           camelCase fields (targetId, roomCode, ...).
 *   friends(id, requester_id, addressee_id, status, created_at,
 *           updated_at)  -- status pending|accepted; one row per pair
 *           (either direction; unique index on the unordered pair).
 *   guilds(id, name, name_key, owner_id, created_at, description,
 *           announcement, join_approval)
 *           name_key = lower(trimmed name), unique. One guild per user
 *           is enforced by guild_members.user_id being unique.
 *           description is public; announcement is member-only at the
 *           API layer; join_approval=1 means join creates an
 *           application the owner must approve (batch 5C).
 *           Batch 6C: announcement_pinned (owner pins the member-only
 *           announcement) + member_limit (0 = no limit set, the legacy
 *           default; owner may set 2..200, enforced at join/approve).
 *   guild_members(guild_id, user_id, role, joined_at)
 *           role owner|member; user_id unique (一人一會).
 *   guild_applications(id, guild_id, user_id, status, message,
 *           created_at, decided_at, decided_by)
 *           status pending|approved|rejected|cancelled; at most one
 *           pending row per (guild,user).
 *   match_records(id, match_id, room_code, board, winner, user_id,
 *           seat, role, won, is_mvp, created_at)
 *           One row per registered player per finished real-room game,
 *           written by the server at game_over (rooms.js hook via
 *           index.js); unique(match_id,user_id) makes the hook
 *           idempotent. Guests/bots are never recorded.
 *   match_queue(user_id PK, board, queue_key, name, avatar,
 *           sheriff_opt, enqueued_at, expires_at,
 *           guest_token_hash)  -- batch 7A + batch 9C guest token
 *           quick-match queue persistence. One row per REGISTERED
 *           account (user_id is the key, re-queue replaces) or per
 *           GUEST queue token: guest rows key user_id as the synthetic
 *           "guest:<sha256>" and store ONLY the token hash in
 *           guest_token_hash — the raw bearer token (rooms.js issues
 *           it, client keeps it in localStorage) and any room
 *           password/auth token are whitelist-dropped here, never
 *           written. listQueueEntries() maps guest rows back to
 *           {userId:null, guestTokenHash} so a guest never looks like
 *           a registered account (presence/ranking stay clean).
 *           A guest entry with no token hash is still never written.
 *           enqueued_at/expires_at are epoch ms (rooms.js clock).
 *   room_invites(id, from_id, from_name, to_id, to_name, code,
 *           board, size, humans, status, created_at, expires_at,
 *           responded_at, has_password)  -- batch 7A expiring room
 *           invites. has_password is a hint flag ONLY: the room
 *           password itself is never written here (batch 6C design:
 *           social.js holds it in memory and reveals it to the
 *           invitee only on accept; after a restart that copy is
 *           gone, password=null on accept and the invitee is asked
 *           for the password manually). Helpers whitelist fields,
 *           so a password passed in by mistake is dropped, not
 *           stored. Timestamps epoch ms.
 * Ranking (GET /api/ranking): season = HKT calendar month derived
 * from match_records.created_at (seasonOf/currentSeason); a season
 * ranking counts only that month's server records (no cloud-history
 * fallback, no invented rows). Tier （段位） is derived from the same
 * ladder score by tierFor(). listMatchHistory()/getMatchDetail()
 * expose a player's own finished matches (participants/seat/role/
 * winner/MVP) for the replay page — participants only.
 * listRanking() prefers server-written
 * match_records (source:"server") for games/wins/winRate/score; a
 * registered user with no server records falls back to the cloud-save
 * hk-game-result-history derivation (source:"cloud-save-history",
 * client-reported, capped at 20 games — same cap/formula as homepage
 * hk-state.js stats()). Ranking rows expose display name +
 * games/wins/winRate/score/source only (never email/id).
 * Timestamps are ISO strings. All helpers are synchronous (await-safe).
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

let singleton = null;

function nowIso() { return new Date().toISOString(); }
function newId(prefix) { return prefix + crypto.randomBytes(12).toString("hex"); }
function normEmail(email) {
  /* ninefix68-C: "" is not an email — stored verbatim it collided
     on the unique lower(email) index for the second such user. */
  if (typeof email !== "string") return null;
  const e = email.trim().toLowerCase();
  return e || null;
}
function dbError(code, message, extra) {
  const e = new Error(message); e.code = code;
  if (extra) Object.assign(e, extra);
  return e;
}


/* ---- ranking derivation (shared by both backends) ---- */
function parseHistory(raw) {
  let v = raw;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (_) { return []; } }
  if (!Array.isArray(v)) return [];
  /* Same validity rule + 20-game cap as the client history writer. */
  return v.filter((r) => r && Array.isArray(r.players) && r.players.length)
    .slice(0, 20);
}
/* ---- season + tier derivation (batch 6C, shared by both backends) ----
   Season id = HKT calendar month "YYYY-MM" of the server settlement
   timestamp. Tier thresholds are on the existing ladder score
   (win +25 / loss -10 / MVP +10); fewer than 3 recorded games is
   未定級 so a single win never mints a tier. */
const TIERS = [
  { tier: "青銅", min: 0 }, { tier: "白銀", min: 100 },
  { tier: "黃金", min: 250 }, { tier: "鉑金", min: 450 },
  { tier: "鑽石", min: 700 }, { tier: "王者", min: 1000 },
];
function seasonOf(createdAt) {
  const t = Date.parse(createdAt || "");
  if (!Number.isFinite(t)) return null;
  const hkt = new Date(t + 8 * 60 * 60 * 1000);
  return hkt.getUTCFullYear() + "-" +
    String(hkt.getUTCMonth() + 1).padStart(2, "0");
}
function currentSeason(now) {
  return seasonOf(new Date(now || Date.now()).toISOString());
}
function tierFor(score, games) {
  const sc = Math.max(0, Number(score) || 0);
  if (!(Number(games) >= 3)) {
    return { tier: "未定級", tierMin: null,
      nextTier: TIERS[0].tier, nextAt: TIERS[0].min };
  }
  let cur = TIERS[0], next = null;
  for (let i = 0; i < TIERS.length; i++) {
    if (sc >= TIERS[i].min) { cur = TIERS[i]; next = TIERS[i + 1] || null; }
  }
  return { tier: cur.tier, tierMin: cur.min,
    nextTier: next ? next.tier : null, nextAt: next ? next.min : null };
}
function rankingRow(name, saveData) {
  const hist = parseHistory(saveData && saveData["hk-game-result-history"]);
  if (!hist.length) return null;
  let wins = 0, score = 0;
  /* Chronological ladder, identical to hk-state.js: win +25, loss -10,
     MVP +10, floored at 0 after every game. */
  hist.slice().reverse().forEach((r) => {
    if (r.myWin) wins++;
    score = Math.max(0, score + (r.myWin ? 25 : -10) +
      (r.mvpSeat !== undefined && r.mvpSeat === r.mySeat ? 10 : 0));
  });
  const display = displayName(name); /* ninefix68-C */
  return Object.assign({ name: display, games: hist.length, wins,
    winRate: Math.round(wins / hist.length * 100), score,
    source: "cloud-save-history" }, tierFor(score, hist.length));
}
/* Server match_records -> per-user ladder stats. rows chronological
   [{userId, won, isMvp}]; same ladder formula as cloud history
   (win +25, loss -10, MVP +10, floored at 0 after every game) but
   over ALL recorded games, not a 20-game client cap. */
function matchStatsByUser(rows) {
  const byUser = new Map();
  for (const r of rows || []) {
    let s = byUser.get(r.userId);
    if (!s) { s = { games: 0, wins: 0, score: 0 }; byUser.set(r.userId, s); }
    s.games++;
    if (r.won) s.wins++;
    s.score = Math.max(0, s.score + (r.won ? 25 : -10) + (r.isMvp ? 10 : 0));
  }
  return byUser;
}
/* users: [{id, name, saveData}] registered only. Server records win
   over cloud history per user; cloud is only a legacy fallback. */
function mergeRanking(users, matchRows, limit, keepId, season) {
  const rowsIn = season
    ? (matchRows || []).filter((r) => seasonOf(r.createdAt) === season)
    : matchRows;
  const stats = matchStatsByUser(rowsIn);
  return sortRanking(users.map((u) => {
    const s = stats.get(u.id);
    let row = null;
    if (s && s.games > 0) {
      row = Object.assign({ name: displayName(u.name), games: s.games,
        wins: s.wins,
        winRate: Math.round(s.wins / s.games * 100), score: s.score,
        source: "server" }, tierFor(s.score, s.games));
    } else if (!season) {
      /* Cloud-history fallback is all-time only: it has no reliable
         per-game server timestamp, so it never enters a season. */
      row = rankingRow(u.name, u.saveData);
    }
    if (row && keepId) row.id = u.id; /* internal only, stripped by API */
    return row;
  }), limit);
}
/* ninefix100-C: merged-rows memo. The public rows were cached
   10s in index.js and the ranking inputs (every registered user
   + every match record) 10s in each backend (66C), but the merge
   itself — matchStats over every record, parseHistory JSON.parse
   of every cloud-history save, sort of every ranked user —
   reran on EVERY authenticated ranking read (rankingForUser
   'me') and every rotated season string (listRanking), at the
   78C 120/min/IP bound. Per-request cost grew without bound
   with total users/records (probe: 4000 users / 18000 records
   = ~228ms CPU per authed read, 60 reads = 13.7s CPU; memoised
   repeats = 444ms CPU for the same 60 reads).
   The memo hangs off the inputs-cache object, so it lives and
   dies with that 10s cache: every mutation that drops the
   inputs cache (recordMatch, upsertSave, create/update/delete
   user) drops the memo too — freshness is exactly as before.
   Season entries are a 4-entry LRU (all-time + current + two
   toggles is the legit working set) so season rotation cannot
   grow memory. Memo rows carry ids internally and never escape:
   listRankingRows returns id-stripped copies and
   rankingRowForUser builds a fresh row. */
function rankingRowsMemo(inputs, season) {
  if (!inputs.merged) inputs.merged = new Map();
  const key = season || "";
  let rows = inputs.merged.get(key);
  if (rows) {
    inputs.merged.delete(key); /* LRU refresh */
    inputs.merged.set(key, rows);
    return rows;
  }
  rows = mergeRanking(inputs.users, inputs.matchRows, null, true,
    season || null);
  inputs.merged.set(key, rows);
  while (inputs.merged.size > 4) {
    inputs.merged.delete(inputs.merged.keys().next().value);
  }
  return rows;
}
/* listRanking shape/limit semantics unchanged (sortRanking):
   limit null = all rows, otherwise clamp 1..100, default 50. */
function listRankingRows(inputs, limit, season) {
  const rows = rankingRowsMemo(inputs, season);
  const n = limit === null ? rows.length
    : Math.max(1, Math.min(100, Number(limit) || 50));
  return rows.slice(0, n).map((r) => {
    const copy = Object.assign({}, r);
    delete copy.id; /* internal only, stripped by API */
    return copy;
  });
}
/* Own rank lookup over the memoised full sorted rows. */
function rankingRowForUser(inputs, userId, season) {
  const rows = rankingRowsMemo(inputs, season);
  const idx = rows.findIndex((r) => r.id === String(userId));
  if (idx === -1) return null;
  const r = rows[idx];
  return { rank: idx + 1, name: r.name, games: r.games, wins: r.wins,
    winRate: r.winRate, score: r.score, source: r.source,
    tier: r.tier, tierMin: r.tierMin,
    nextTier: r.nextTier, nextAt: r.nextAt };
}
/* Group raw match_record rows (all participants of the matches the
   caller played) into replay summaries, newest first. nameOf(userId)
   resolves display names; unknown/deleted accounts stay 玩家.
   Only matches containing userId are returned (participant-only). */
function groupMatchHistory(rows, userId, nameOf, limit) {
  const byMatch = new Map();
  for (const r of rows || []) {
    let m = byMatch.get(r.matchId);
    if (!m) {
      m = { matchId: r.matchId, roomCode: r.roomCode || null,
        board: r.board || null, winner: r.winner || null,
        createdAt: r.createdAt, season: seasonOf(r.createdAt),
        participants: [], me: null };
      byMatch.set(r.matchId, m);
    }
    const part = { name: displayName(nameOf ? nameOf(r.userId) : null),
      seat: r.seat === undefined ? null : r.seat,
      role: r.role || null, won: !!r.won, isMvp: !!r.isMvp,
      isMe: String(r.userId) === String(userId) };
    m.participants.push(part);
    if (part.isMe) m.me = { seat: part.seat, role: part.role,
      won: part.won, isMvp: part.isMvp };
  }
  const out = [...byMatch.values()].filter((m) => m.me);
  for (const m of out) {
    m.participants.sort((a, b) =>
      (a.seat || 99) - (b.seat || 99) || a.name.localeCompare(b.name));
  }
  out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const n = limit === null || limit === undefined ? out.length
    : Math.max(1, Math.min(100, Number(limit) || 20));
  return out.slice(0, n);
}
function displayName(name) {
  /* ninefix68-C: same bidi/zero-width strip + code-point cap as
     the write paths, for legacy rows stored before them. */
  if (typeof name !== "string") return "玩家";
  const n = [...name
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, " ")
    .replace(/\s+/g, " ").trim()].slice(0, 24).join("");
  return n || "玩家";
}
/* ---- batch 7A queue / room-invite rows (shared whitelist) ----
   Only the fields below ever reach storage. In particular a room
   password, conn/bind closure or auth token handed in by a caller
   is dropped here, so persistence can never leak it. */
const GUEST_TOKEN_HASH_RE = /^[a-f0-9]{64}$/;
/* ninefix70-C: equipped shop effect on a queue entry (rooms.js
   EQUIPPED_EFFECTS — keep the two lists identical). Stored so a
   restart-restored queue seat still shows its entrance/speech
   effect; anything not on the list normalises to null. */
const EQUIPPED_EFFECTS = ["血月登場特效", "星辰降臨特效", "金色聲浪",
  "紫晶光環", "暗影狼嘯", "古金卷軸框", "血月霓虹框", "星空流光框"];
const cleanEffect = (v) => EQUIPPED_EFFECTS.includes(v) ? v : null;
/* hk-next: outfit/pet slug allowlists (mirror rooms.js) */
const EQUIPPED_OUTFITS = ["ajie","char10-01","char10-02","char10-03","char10-04","char10-05","char10-06","char10-07","char10-08","char10-09","char10-10"];
const EQUIPPED_PETS = ["moonwolf","bloodmoon-king","unicorn","bat","owl","blackcat","deer","lion","fox","mechwolf","bee","dove","panda","penguin","crow","moonrabbit","bear","shiba"];
const cleanOutfit = (v) => EQUIPPED_OUTFITS.includes(v) ? v : null;
const cleanPet = (v) => EQUIPPED_PETS.includes(v) ? v : null;
function queueEntryNorm(e) {
  if (!e) return null;
  /* Batch 9C: a guest entry persists only via its token HASH
     (rooms.js hashes the raw bearer token before calling). A raw
     guestQueueToken/password/authToken field is dropped, not stored.
     Guest rows key on the synthetic "guest:<hash>" so the existing
     one-row-per-identity PK / replace / prune rules apply unchanged. */
  const guestTokenHash = (typeof e.guestTokenHash === "string" &&
    GUEST_TOKEN_HASH_RE.test(e.guestTokenHash) &&
    (!e.userId || e.userId === "guest:" + e.guestTokenHash))
    ? e.guestTokenHash : null;
  if (!e.userId && !guestTokenHash) return null;
  return { userId: e.userId ? String(e.userId) : "guest:" + guestTokenHash,
    guestTokenHash,
    board: String(e.board || ""),
    key: String(e.key || e.board || ""),
    name: String(e.name || "玩家").slice(0, 24),
    avatar: e.avatar ? String(e.avatar).slice(0, 16) : null,
    effect: cleanEffect(e.effect), outfit: cleanOutfit(e.outfit), pet: cleanPet(e.pet),
    sheriffOpt: e.sheriffOpt === undefined ? null : e.sheriffOpt,
    enqueuedAt: Number(e.enqueuedAt) || 0,
    expiresAt: Number(e.expiresAt) || 0 };
}
/* Internal row -> caller shape: guest synthetic id never leaks as a
   userId (it is not an account); the hash is the reclaim key. */
function queueEntryPublic(e) {
  if (!e) return null;
  const guestTokenHash = e.guestTokenHash ||
    (typeof e.userId === "string" && e.userId.startsWith("guest:") &&
     GUEST_TOKEN_HASH_RE.test(e.userId.slice(6))
      ? e.userId.slice(6) : null);
  return { userId: guestTokenHash ? null : (e.userId || null),
    guestTokenHash: guestTokenHash || null,
    board: e.board, key: e.key, name: e.name, avatar: e.avatar,
    effect: cleanEffect(e.effect), outfit: cleanOutfit(e.outfit), pet: cleanPet(e.pet),
    sheriffOpt: e.sheriffOpt === undefined ? null : e.sheriffOpt,
    enqueuedAt: e.enqueuedAt, expiresAt: e.expiresAt };
}
/* removeQueueEntry identifier: registered userId string, synthetic
   guest string, or an entry object {userId} / {guestTokenHash}. */
function queueEntryKey(idOrEntry) {
  if (!idOrEntry) return null;
  if (typeof idOrEntry === "string") return idOrEntry;
  if (idOrEntry.userId) return String(idOrEntry.userId);
  if (typeof idOrEntry.guestTokenHash === "string" &&
      GUEST_TOKEN_HASH_RE.test(idOrEntry.guestTokenHash)) {
    return "guest:" + idOrEntry.guestTokenHash;
  }
  return null;
}
function roomInviteNorm(inv) {
  if (!inv || !inv.id) return null;
  return { id: String(inv.id),
    fromId: String(inv.fromId || ""),
    fromName: String(inv.fromName || "玩家").slice(0, 24),
    toId: String(inv.toId || ""),
    toName: inv.toName ? String(inv.toName).slice(0, 24) : null,
    code: String(inv.code || ""),
    board: inv.board ? String(inv.board) : null,
    size: Number.isInteger(inv.size) ? inv.size : null,
    humans: Number.isInteger(inv.humans) ? inv.humans : null,
    status: String(inv.status || "pending"),
    createdAt: Number(inv.createdAt) || 0,
    expiresAt: Number(inv.expiresAt) || 0,
    respondedAt: inv.respondedAt ? Number(inv.respondedAt) : null,
    hasPassword: !!inv.hasPassword };
}
function friendRow(r) {
  return { id: r.id, requesterId: r.requester_id,
    addresseeId: r.addressee_id, status: r.status,
    createdAt: r.created_at, updatedAt: r.updated_at };
}
function guildRow(r) {
  return { id: r.id, name: r.name, ownerId: r.owner_id,
    ownerName: displayName(r.owner_name),
    memberCount: Number(r.member_count) || 0, createdAt: r.created_at,
    description: r.description || "", announcement: r.announcement || "",
    announcementPinned: !!(r.announcement_pinned === 1 ||
      r.announcement_pinned === true),
    memberLimit: Math.max(0, Math.floor(Number(r.member_limit) || 0)),
    joinApproval: !!(r.join_approval === 1 || r.join_approval === true) };
}
/* ninefix101-C: filter/slice the memoised sorted guild rows.
   Rows carry an internal _nameKey (lowercased name) so a search
   never re-lowercases every guild name; it is stripped from the
   copies handed out, so callers cannot poison the memo. Match
   semantics are the pre-fix ones: name substring (case-folded)
   or exact guild id, memberCount desc then oldest first (the
   memo is built in that order), limit clamped 1..100, default 50. */
function guildListFromRows(rows, query, limit) {
  const n = Math.floor(Math.max(1, Math.min(100, Number(limit) || 50)));
  const raw = String(query || "").trim();
  const q = raw.toLowerCase();
  const out = [];
  for (const row of rows) {
    if (q && !row._nameKey.includes(q) && row.id !== raw) continue;
    const copy = Object.assign({}, row);
    delete copy._nameKey;
    out.push(copy);
    if (out.length >= n) break;
  }
  return out;
}
function guildApplicationRow(r) {
  return { id: r.id, guildId: r.guild_id, userId: r.user_id,
    userName: displayName(r.user_name), guildName: r.guild_name || null,
    status: r.status, message: r.message || "",
    createdAt: r.created_at, decidedAt: r.decided_at || null,
    decidedBy: r.decided_by || null };
}
function sortRanking(rows, limit) {
  const n = limit === null ? rows.length
    : Math.max(1, Math.min(100, Number(limit) || 50));
  return rows.filter(Boolean)
    .sort((a, b) => b.score - a.score || b.wins - a.wins ||
      b.games - a.games || a.name.localeCompare(b.name))
    .slice(0, n);
}

/* ---------------- DATABASE_URL ignore (ninefix69-C) ----------------
   See header: Postgres was never implemented, so ignoring the variable
   cannot split data. Warn loudly, never log the value. */
function warnIgnoredDatabaseUrl() {
  console.error("[db] WARNING: DATABASE_URL is set but this server has " +
    "no Postgres adapter (zero-dependency; accounts live in SQLite/JSON " +
    "on DATA_DIR). Ignoring DATABASE_URL and opening the DATA_DIR store. " +
    "Unset DATABASE_URL in the host dashboard to silence this warning.");
}

/* ---------------- SQLite backend ---------------- */
function openSqlite(file) {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(file);
  try {
    return initSqlite(db, file);
  } catch (err) {
    /* ninefix69-C: schema/migration failure (e.g. corrupt file) used
       to leak the open handle — every retry pinned another fd and
       could hold the WAL lock against a later recovery attempt. */
    try { db.close(); } catch (_) {}
    throw err;
  }
}
function initSqlite(db, file) {
  if (file !== ":memory:") {
    try { db.exec("PRAGMA journal_mode=WAL;"); } catch (_) {}
  }
  db.exec(
    "CREATE TABLE IF NOT EXISTS users(" +
    " id TEXT PRIMARY KEY, email TEXT, passHash TEXT, provider TEXT NOT NULL," +
    " providerId TEXT, name TEXT, createdAt TEXT NOT NULL," +
    " appleRefreshTokenEnc TEXT);" +
    "CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(lower(email)) WHERE email IS NOT NULL;" +
    "CREATE INDEX IF NOT EXISTS users_provider ON users(provider, providerId);" +
    "CREATE TABLE IF NOT EXISTS saves(" +
    " userId TEXT PRIMARY KEY, data TEXT NOT NULL, version INTEGER NOT NULL," +
    " updatedAt TEXT NOT NULL);" +
    "CREATE TABLE IF NOT EXISTS purchases(" +
    " id TEXT PRIMARY KEY, userId TEXT, txnId TEXT NOT NULL UNIQUE," +
    " productId TEXT, amount REAL, currency TEXT, status TEXT," +
    " raw TEXT, createdAt TEXT NOT NULL);" +
    "CREATE INDEX IF NOT EXISTS purchases_user ON purchases(userId);" +
    /* ninefix102-C: composite index for hasPriorPurchase — the
       first-purchase check must not load/parse every purchase row
       (incl. raw) the user ever made. Columns exist in the
       original purchases schema, so this is safe on old files. */
    "CREATE INDEX IF NOT EXISTS purchases_user_product" +
    " ON purchases(userId, productId);" +
    "CREATE TABLE IF NOT EXISTS reports(" +
    " id TEXT PRIMARY KEY, ts TEXT NOT NULL, target_id TEXT, target_name TEXT," +
    " reason TEXT NOT NULL, detail TEXT, room_code TEXT, reporter_id TEXT," +
    " reporter_name TEXT, status TEXT NOT NULL DEFAULT 'received');" +
    "CREATE INDEX IF NOT EXISTS reports_ts ON reports(ts DESC);" +
    "CREATE TABLE IF NOT EXISTS friends(" +
    " id TEXT PRIMARY KEY, requester_id TEXT NOT NULL," +
    " addressee_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending'," +
    " created_at TEXT NOT NULL, updated_at TEXT NOT NULL);" +
    "CREATE UNIQUE INDEX IF NOT EXISTS friends_pair ON friends(" +
    " min(requester_id,addressee_id), max(requester_id,addressee_id));" +
    "CREATE INDEX IF NOT EXISTS friends_requester ON friends(requester_id);" +
    "CREATE INDEX IF NOT EXISTS friends_addressee ON friends(addressee_id);" +
    "CREATE TABLE IF NOT EXISTS guilds(" +
    " id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE," +
    " owner_id TEXT NOT NULL, created_at TEXT NOT NULL," +
    " description TEXT NOT NULL DEFAULT ''," +
    " announcement TEXT NOT NULL DEFAULT ''," +
    " join_approval INTEGER NOT NULL DEFAULT 0," +
    " announcement_pinned INTEGER NOT NULL DEFAULT 0," +
    " member_limit INTEGER NOT NULL DEFAULT 0);" +
    "CREATE TABLE IF NOT EXISTS guild_members(" +
    " guild_id TEXT NOT NULL, user_id TEXT NOT NULL UNIQUE," +
    " role TEXT NOT NULL DEFAULT 'member', joined_at TEXT NOT NULL," +
    " PRIMARY KEY(guild_id,user_id));" +
    "CREATE INDEX IF NOT EXISTS guild_members_guild ON guild_members(guild_id);" +
    "CREATE TABLE IF NOT EXISTS guild_applications(" +
    " id TEXT PRIMARY KEY, guild_id TEXT NOT NULL, user_id TEXT NOT NULL," +
    " status TEXT NOT NULL DEFAULT 'pending', message TEXT," +
    " created_at TEXT NOT NULL, decided_at TEXT, decided_by TEXT);" +
    "CREATE UNIQUE INDEX IF NOT EXISTS guild_applications_pending" +
    " ON guild_applications(guild_id,user_id) WHERE status='pending';" +
    "CREATE INDEX IF NOT EXISTS guild_applications_guild" +
    " ON guild_applications(guild_id,status);" +
    "CREATE INDEX IF NOT EXISTS guild_applications_user" +
    " ON guild_applications(user_id,status);" +
    "CREATE TABLE IF NOT EXISTS match_records(" +
    " id TEXT PRIMARY KEY, match_id TEXT NOT NULL, room_code TEXT," +
    " board TEXT, winner TEXT, user_id TEXT NOT NULL, seat INTEGER," +
    " role TEXT, won INTEGER NOT NULL DEFAULT 0," +
    " is_mvp INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL," +
    " UNIQUE(match_id,user_id));" +
    "CREATE INDEX IF NOT EXISTS match_records_user ON match_records(user_id);" +
    "CREATE INDEX IF NOT EXISTS match_records_match ON match_records(match_id);" +
    "CREATE TABLE IF NOT EXISTS match_queue(" +
    " user_id TEXT PRIMARY KEY, board TEXT NOT NULL, queue_key TEXT NOT NULL," +
    " name TEXT, avatar TEXT, sheriff_opt TEXT," +
    " enqueued_at INTEGER NOT NULL, expires_at INTEGER NOT NULL," +
    " guest_token_hash TEXT, effect TEXT, outfit TEXT, pet TEXT);" +
    "CREATE INDEX IF NOT EXISTS match_queue_expires ON match_queue(expires_at);" +
    /* ninefix70: match_queue_guest_token index must NOT be created
       here. On a pre-9C database file match_queue already exists
       WITHOUT guest_token_hash (CREATE TABLE IF NOT EXISTS above is
       a no-op), so indexing the column here threw
       "no such column: guest_token_hash" and the ALTER migration
       below never ran — production booted degraded (auth off).
       The index is created after the migration, further down. */
    "CREATE TABLE IF NOT EXISTS room_invites(" +
    " id TEXT PRIMARY KEY, from_id TEXT NOT NULL, from_name TEXT," +
    " to_id TEXT NOT NULL, to_name TEXT, code TEXT NOT NULL, board TEXT," +
    " size INTEGER, humans INTEGER, status TEXT NOT NULL DEFAULT 'pending'," +
    " created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL," +
    " responded_at INTEGER, has_password INTEGER NOT NULL DEFAULT 0);" +
    "CREATE INDEX IF NOT EXISTS room_invites_to ON room_invites(to_id,status);" +
    "CREATE INDEX IF NOT EXISTS room_invites_from ON room_invites(from_id);"
  );
  /* Batch 5C migration: guilds tables created before description /
     announcement / join_approval existed gain the columns in place
     (existing rows default to '' / '' / 0 = free join, as before). */
  const guildCols = db.prepare("PRAGMA table_info(guilds)").all()
    .map((c) => c.name);
  for (const [col, ddl] of [
    ["description", "ALTER TABLE guilds ADD COLUMN description TEXT NOT NULL DEFAULT ''"],
    ["announcement", "ALTER TABLE guilds ADD COLUMN announcement TEXT NOT NULL DEFAULT ''"],
    ["join_approval", "ALTER TABLE guilds ADD COLUMN join_approval INTEGER NOT NULL DEFAULT 0"],
    ["announcement_pinned", "ALTER TABLE guilds ADD COLUMN announcement_pinned INTEGER NOT NULL DEFAULT 0"],
    ["member_limit", "ALTER TABLE guilds ADD COLUMN member_limit INTEGER NOT NULL DEFAULT 0"],
  ]) {
    if (!guildCols.includes(col)) db.exec(ddl);
  }
  /* Batch 9C migration: match_queue created before guest tokens
     gains guest_token_hash in place (existing registered rows keep
     NULL = not a guest row). */
  const queueCols = db.prepare("PRAGMA table_info(match_queue)").all()
    .map((c) => c.name);
  if (!queueCols.includes("guest_token_hash")) {
    db.exec("ALTER TABLE match_queue ADD COLUMN guest_token_hash TEXT");
  }
  /* ninefix70-C: equipped-effect column for queue entries. Same
     old-schema rule as guest_token_hash: ensure the column on
     pre-existing files BEFORE any statement names it (the CREATE
     TABLE above is a no-op there); existing rows keep NULL. */
  if (!queueCols.includes("effect")) {
    db.exec("ALTER TABLE match_queue ADD COLUMN effect TEXT");
  }
  if (!queueCols.includes("outfit")) db.exec("ALTER TABLE match_queue ADD COLUMN outfit TEXT");
  if (!queueCols.includes("pet")) db.exec("ALTER TABLE match_queue ADD COLUMN pet TEXT");
  /* Index only after the column is guaranteed to exist (ninefix70). */
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS match_queue_guest_token" +
    " ON match_queue(guest_token_hash) WHERE guest_token_hash IS NOT NULL");
  /* ninefix70: same old-schema class for room_invites — a table
     created before has_password existed would break every invite
     write (saveRoomInvite names the column). Default 0 = no
     password hint, as before. */
  const inviteCols = db.prepare("PRAGMA table_info(room_invites)").all()
    .map((c) => c.name);
  if (!inviteCols.includes("has_password")) {
    db.exec("ALTER TABLE room_invites" +
      " ADD COLUMN has_password INTEGER NOT NULL DEFAULT 0");
  }
  /* apple-revoke 2026-12-28: encrypted Apple refresh token for
     account-deletion revocation (App Store requirement). Same
     old-schema rule: ensure the column on pre-existing files
     BEFORE any statement names it; existing rows keep NULL =
     no stored token (revoke is then a logged no-op until the
     player signs in with Apple again). */
  const userCols = db.prepare("PRAGMA table_info(users)").all()
    .map((c) => c.name);
  if (!userCols.includes("appleRefreshTokenEnc")) {
    db.exec("ALTER TABLE users ADD COLUMN appleRefreshTokenEnc TEXT");
  }
  return db;
}

function sqliteStore(db, file) {
  const row = (r) => (r ? Object.assign({}, r) : null);
  /* ninefix66-C: ranking inputs cache. listRanking rows were
     cached 10s in index.js, but rankingForUser ('me') re-scanned
     every registered user + match record on every request.
     Invalidated by every mutation that can change a row. */
  let rankingCache = null;
  const dropRankingCache = () => { rankingCache = null; };
  /* ninefix101-C: guild-list memo. GET /api/guilds is public and
     every call rescanned all guilds with a correlated member-
     count subquery per guild plus a full sort, just to return
     <=100 rows (87C bounded it to 120/min/IP; the per-request
     cost still grew without bound with total guilds, and IP
     rotation multiplies it — probe: 4000 guilds, 50 public reads
     = 899ms CPU). Memoise the sorted rows for 10s (the ranking
     inputs TTL); every mutation that can change a row (guild
     create/update/delete/transfer, member join/leave, owner
     rename, account delete) drops it, so freshness is the
     pre-fix semantics, and rotating q only filters the memo. */
  let guildListCache = null;
  const dropGuildListCache = () => { guildListCache = null; };
  /* ninefix68-C: reentrant transaction wrapper for multi-write
     methods (deleteUser / transferGuild / deleteGuild /
     createGuild were sequences of bare writes — a crash mid-way
     left e.g. owner_id transferred with stale member roles, or a
     guild with no members squatting its name). */
  let txDepth = 0;
  const withTx = (fn) => {
    if (txDepth > 0) return fn();
    db.exec("BEGIN IMMEDIATE");
    txDepth++;
    try {
      const r = fn();
      db.exec("COMMIT");
      return r;
    } catch (err) {
      try { db.exec("ROLLBACK"); } catch (_) {}
      throw err;
    } finally { txDepth--; }
  };
  const store = {
    backend: file === ":memory:" ? "sqlite-memory" : "sqlite",
    path: file,
    getUserByEmail(email) {
      const e = normEmail(email); if (!e) return null;
      return row(db.prepare("SELECT * FROM users WHERE lower(email)=?").get(e));
    },
    getUserById(id) {
      return row(db.prepare("SELECT * FROM users WHERE id=?").get(String(id)));
    },
    getUserByProvider(provider, providerId) {
      /* ninefix65-C: an email account linked via OAuth keeps
         provider='email' with providerId='google:<sub>' (see
         oauth.js); match that form too, or a later login without an
         email claim created a duplicate account and split the save. */
      return row(db.prepare(
        "SELECT * FROM users WHERE (provider=? AND providerId=?)" +
        " OR (provider='email' AND providerId=?)")
        .get(String(provider), String(providerId),
          String(provider) + ":" + String(providerId)));
    },
    createUser(u) {
      /* ninefix65-C: one account per OAuth identity. Parallel first
         logins (no email claim) both passed the upsert lookup and
         created duplicates; fail the second insert instead. */
      if (u.providerId && u.provider && u.provider !== "guest" &&
          u.provider !== "email" &&
          this.getUserByProvider(u.provider, u.providerId)) {
        throw dbError("PROVIDER_TAKEN", "provider identity already registered");
      }
      const user = {
        id: u.id || newId("u_"),
        email: normEmail(u.email),
        passHash: u.passHash || null,
        provider: u.provider || "email",
        providerId: u.providerId || null,
        name: u.name || null,
        createdAt: u.createdAt || nowIso(),
        appleRefreshTokenEnc: u.appleRefreshTokenEnc || null,
      };
      try {
        db.prepare("INSERT INTO users(id,email,passHash,provider,providerId,name,createdAt,appleRefreshTokenEnc)" +
          " VALUES(?,?,?,?,?,?,?,?)")
          .run(user.id, user.email, user.passHash, user.provider,
               user.providerId, user.name, user.createdAt,
               user.appleRefreshTokenEnc);
      } catch (err) {
        if (/UNIQUE/i.test(err.message)) {
          throw dbError("EMAIL_TAKEN", "email already registered");
        }
        throw err;
      }
      dropRankingCache();
      return Object.assign({}, user);
    },
    updateUser(id, patch) {
      const cur = this.getUserById(id);
      if (!cur) throw dbError("USER_NOT_FOUND", "user not found");
      const next = Object.assign({}, cur, patch, { id: cur.id, createdAt: cur.createdAt });
      next.email = normEmail(next.email);
      /* ninefix66-C: one account per provider identity on link too
         (createUser checked; updateUser linking did not, so the
         same google:sub could end up on two email accounts and
         getUserByProvider returned an arbitrary one). */
      if (next.providerId && next.provider !== "guest") {
        const holder = this.getUserByProvider(
          next.provider === "email" &&
            String(next.providerId).includes(":")
            ? String(next.providerId).split(":")[0] : next.provider,
          next.provider === "email" &&
            String(next.providerId).includes(":")
            ? String(next.providerId).slice(
                String(next.providerId).indexOf(":") + 1)
            : next.providerId);
        /* ninefix68-C: cross-form too — an existing google account
           (providerId=sub) did not block linking google:sub onto
           an email account because the stored strings differ;
           getUserByProvider then returned an arbitrary account. */
        if (holder && holder.id !== cur.id) {
          throw dbError("PROVIDER_TAKEN",
            "provider identity already registered");
        }
      }
      try {
        db.prepare("UPDATE users SET email=?,passHash=?,provider=?,providerId=?,name=?,appleRefreshTokenEnc=? WHERE id=?")
          .run(next.email, next.passHash, next.provider, next.providerId, next.name,
               next.appleRefreshTokenEnc || null, cur.id);
      } catch (err) {
        if (/UNIQUE/i.test(err.message)) {
          throw dbError("EMAIL_TAKEN", "email already registered");
        }
        throw err;
      }
      dropRankingCache(); dropGuildListCache(); /* ownerName may change */
      return next;
    },
    /* ninefix65-C: atomic guest-only upgrade (parallel upgrades:
       exactly one wins, the other gets null). */
    upgradeGuestUser(id, patch) {
      const cur = this.getUserById(id);
      if (!cur || cur.provider !== "guest") return null;
      const next = Object.assign({}, cur, patch,
        { id: cur.id, createdAt: cur.createdAt });
      next.email = normEmail(next.email);
      let info;
      try {
        info = db.prepare("UPDATE users SET email=?,passHash=?," +
          "provider=?,providerId=?,name=?,appleRefreshTokenEnc=? WHERE id=? AND provider='guest'")
          .run(next.email, next.passHash, next.provider, next.providerId,
            next.name, next.appleRefreshTokenEnc || null, cur.id);
      } catch (err) {
        if (/UNIQUE/i.test(err.message)) {
          throw dbError("EMAIL_TAKEN", "email already registered");
        }
        throw err;
      }
      if (info.changes) { dropRankingCache(); dropGuildListCache(); }
      return info.changes ? this.getUserById(cur.id) : null;
    },
    deleteUser(id) {
      const uid = String(id);
      const existed = !!this.getUserById(uid);
      dropRankingCache(); dropGuildListCache();
      /* Social cleanup: friendships + match records go with the
         account; guild ownership passes to the earliest remaining
         member, or the guild is dissolved if the owner was alone. */
      const membership = this.getGuildMembership(uid);
      if (membership) {
        if (membership.role === "owner") {
          /* ninefix99-C: owner + earliest successor only. */
          const others = this.listGuildMembers(membership.guildId,
            { limit: 2 }).filter((m) => m.userId !== uid);
          if (others.length) {
            this.transferGuild(membership.guildId, uid, others[0].userId);
          } else {
            this.deleteGuild(membership.guildId);
          }
        }
        db.prepare("DELETE FROM guild_members WHERE user_id=?").run(uid);
      }
      db.prepare("DELETE FROM friends WHERE requester_id=? OR addressee_id=?")
        .run(uid, uid);
      db.prepare("DELETE FROM guild_applications WHERE user_id=?").run(uid);
      db.prepare("DELETE FROM match_records WHERE user_id=?").run(uid);
      db.prepare("DELETE FROM match_queue WHERE user_id=?").run(uid);
      db.prepare("DELETE FROM room_invites WHERE from_id=? OR to_id=?")
        .run(uid, uid);
      db.prepare("DELETE FROM saves WHERE userId=?").run(uid);
      /* ninefix66-C: keep purchase rows anonymised — deleting them
         let a deleted-then-recreated account replay the same store
         transaction and get granted a second time. The txnId
         unique row now blocks replay; no user link remains. */
      db.prepare("UPDATE purchases SET userId=NULL WHERE userId=?")
        .run(uid);
      db.prepare("DELETE FROM users WHERE id=?").run(uid);
      return existed;
    },
    getSave(userId) {
      const r = db.prepare("SELECT * FROM saves WHERE userId=?").get(String(userId));
      if (!r) return null;
      let data = {};
      try { data = JSON.parse(r.data); } catch (_) { data = {}; }
      return { userId: r.userId, data, version: r.version, updatedAt: r.updatedAt };
    },
    upsertSave(userId, data, baseVersion) {
      const uid = String(userId);
      /* ninefix66-C: save data is a flat hk-* map; an array/string
         written here corrupted every later merge/grant read. */
      if (data !== undefined && data !== null &&
          (typeof data !== "object" || Array.isArray(data))) {
        throw dbError("BAD_SAVE", "save data must be an object");
      }
      const cur = this.getSave(uid);
      const curVersion = cur ? cur.version : 0;
      if (baseVersion !== undefined && baseVersion !== null &&
          Number(baseVersion) !== curVersion) {
        throw dbError("VERSION_CONFLICT", "save version conflict", {
          serverVersion: curVersion,
          serverUpdatedAt: cur ? cur.updatedAt : null,
          serverData: cur ? cur.data : null,
        });
      }
      const version = curVersion + 1;
      const updatedAt = nowIso();
      db.prepare("INSERT INTO saves(userId,data,version,updatedAt) VALUES(?,?,?,?)" +
        " ON CONFLICT(userId) DO UPDATE SET data=excluded.data," +
        " version=excluded.version, updatedAt=excluded.updatedAt")
        .run(uid, JSON.stringify(data || {}), version, updatedAt);
      dropRankingCache(); /* cloud-history fallback may change */
      return { userId: uid, data: data || {}, version, updatedAt };
    },
    recordPurchase(p) {
      /* ninefix66-C: a missing txnId was stored as the literal
         string "undefined" and collided on the next such call. */
      if (!p || p.txnId === undefined || p.txnId === null ||
          String(p.txnId) === "") {
        throw dbError("BAD_TXN", "txnId required");
      }
      const existing = this.findPurchaseByTxn(p.txnId);
      if (existing) return Object.assign({}, existing, { duplicate: true });
      const rec = {
        id: p.id || newId("p_"),
        userId: p.userId || null,
        txnId: String(p.txnId),
        productId: p.productId || null,
        amount: p.amount === undefined ? null : p.amount,
        currency: p.currency || null,
        status: p.status || "recorded",
        raw: p.raw === undefined ? null : p.raw,
        createdAt: p.createdAt || nowIso(),
      };
      try {
        db.prepare("INSERT INTO purchases(id,userId,txnId,productId,amount,currency,status,raw,createdAt)" +
          " VALUES(?,?,?,?,?,?,?,?,?)")
          .run(rec.id, rec.userId, rec.txnId, rec.productId, rec.amount,
               rec.currency, rec.status,
               rec.raw === null ? null : JSON.stringify(rec.raw), rec.createdAt);
      } catch (err) {
        if (/UNIQUE/i.test(err.message)) {
          const again = this.findPurchaseByTxn(rec.txnId);
          if (again) return Object.assign({}, again, { duplicate: true });
        }
        throw err;
      }
      return Object.assign({}, rec, { duplicate: false });
    },
    findPurchaseByTxn(txnId) {
      if (txnId === undefined || txnId === null) return null;
      const r = db.prepare("SELECT * FROM purchases WHERE txnId=?").get(String(txnId));
      if (!r) return null;
      const out = Object.assign({}, r);
      if (typeof out.raw === "string") {
        try { out.raw = JSON.parse(out.raw); } catch (_) {}
      }
      return out;
    },
    listPurchases(userId) {
      return db.prepare("SELECT * FROM purchases WHERE userId=? ORDER BY createdAt")
        .all(String(userId)).map((r) => {
          const out = Object.assign({}, r);
          if (typeof out.raw === "string") {
            try { out.raw = JSON.parse(out.raw); } catch (_) {}
          }
          return out;
        });
    },
    /* ninefix102-C: scoped EXISTS for the first-purchase-double
       authority. iap.js used to listPurchases() — every row the
       user ever made (monthly-claim rows accrue daily, packs
       forever), raw JSON.parse per row — just to answer one
       boolean, on every crystal-pack verify (30/min/user).
       Semantics are the old .some() verbatim: same user, same
       productId (IS ? keeps null-product parity), a different
       txn, and monthly-claim rows never count (substr, not LIKE:
       LIKE is ASCII case-insensitive, startsWith is not). */
    hasPriorPurchase(userId, productId, exceptTxnId) {
      /* Stored productId is TEXT or NULL; anything else could
         never === a row's productId on the old list path. */
      if (productId !== null && typeof productId !== "string") {
        return false;
      }
      return !!db.prepare(
        "SELECT 1 AS one FROM purchases" +
        " WHERE userId=? AND productId IS ? AND txnId<>?" +
        " AND substr(txnId,1,14)<>'monthly-claim:' LIMIT 1")
        .get(String(userId), productId, String(exceptTxnId));
    },
    createReport(r) {
      const rec = {
        id: r.id || newId("r_"),
        ts: r.ts || nowIso(),
        targetId: r.targetId || null,
        targetName: r.targetName || null,
        reason: String(r.reason),
        detail: r.detail || null,
        roomCode: r.roomCode || null,
        reporterId: r.reporterId || null,
        reporterName: r.reporterName || null,
        status: r.status || "received",
      };
      db.prepare("INSERT INTO reports(id,ts,target_id,target_name,reason,detail," +
        "room_code,reporter_id,reporter_name,status) VALUES(?,?,?,?,?,?,?,?,?,?)")
        .run(rec.id, rec.ts, rec.targetId, rec.targetName, rec.reason,
             rec.detail, rec.roomCode, rec.reporterId, rec.reporterName,
             rec.status);
      return Object.assign({}, rec);
    },
    listReports(limit) {
      const n = Math.floor(Math.max(1, Math.min(200, Number(limit) || 50))); /* ninefix68-C */
      return db.prepare(
        "SELECT id, ts, target_id AS targetId, target_name AS targetName," +
        " reason, detail, room_code AS roomCode, reporter_id AS reporterId," +
        " reporter_name AS reporterName, status FROM reports" +
        " ORDER BY ts DESC, rowid DESC LIMIT ?").all(n)
        .map((r) => Object.assign({}, r));
    },
    /* reports-retention (2026-12-29, Leung approved 12 months):
       delete reports strictly older than the cutoff ISO instant.
       ts is server-generated ISO-8601 UTC (nowIso), so lexical
       compare is chronological. Returns the deleted count only —
       callers log the count, never report content. */
    deleteReportsOlderThan(cutoffIso) {
      const info = db.prepare("DELETE FROM reports WHERE ts < ?")
        .run(String(cutoffIso));
      return info.changes;
    },
    updateReportStatus(id, status) {
      const info = db.prepare("UPDATE reports SET status=? WHERE id=?")
        .run(String(status), String(id));
      if (!info.changes) return null;
      const r = db.prepare(
        "SELECT id, ts, target_id AS targetId, target_name AS targetName," +
        " reason, detail, room_code AS roomCode, reporter_id AS reporterId," +
        " reporter_name AS reporterName, status FROM reports WHERE id=?")
        .get(String(id));
      return r ? Object.assign({}, r) : null;
    },
    /* ---- social: friends / guilds / match records ---- */
    findRegisteredUsersByName(name) {
      const n = String(name || "").trim();
      if (!n) return [];
      return db.prepare(
        "SELECT id, name FROM users WHERE provider <> 'guest' AND name=?" +
        " ORDER BY createdAt LIMIT 10").all(n)
        .map((r) => ({ id: r.id, name: displayName(r.name) }));
    },
    getFriendshipBetween(a, b) {
      const r = db.prepare(
        "SELECT * FROM friends WHERE (requester_id=? AND addressee_id=?)" +
        " OR (requester_id=? AND addressee_id=?)")
        .get(String(a), String(b), String(b), String(a));
      return r ? friendRow(r) : null;
    },
    getFriendshipById(id) {
      const r = db.prepare("SELECT * FROM friends WHERE id=?").get(String(id));
      return r ? friendRow(r) : null;
    },
    createFriendship(requesterId, addresseeId) {
      const rec = { id: newId("f_"), requesterId: String(requesterId),
        addresseeId: String(addresseeId), status: "pending",
        createdAt: nowIso(), updatedAt: nowIso() };
      try {
        db.prepare("INSERT INTO friends(id,requester_id,addressee_id,status," +
          "created_at,updated_at) VALUES(?,?,?,?,?,?)")
          .run(rec.id, rec.requesterId, rec.addresseeId, rec.status,
               rec.createdAt, rec.updatedAt);
      } catch (err) {
        if (/UNIQUE/i.test(err.message)) {
          throw dbError("FRIENDSHIP_EXISTS", "friendship already exists");
        }
        throw err;
      }
      return Object.assign({}, rec);
    },
    setFriendshipStatus(id, status) {
      const info = db.prepare(
        "UPDATE friends SET status=?, updated_at=? WHERE id=?")
        .run(String(status), nowIso(), String(id));
      return info.changes ? this.getFriendshipById(id) : null;
    },
    deleteFriendship(id) {
      return !!db.prepare("DELETE FROM friends WHERE id=?")
        .run(String(id)).changes;
    },
    /* ninefix98-C: per-category row cap. This returned EVERY
       friendship row, so GET /api/friends rebuilt + returned an
       unbounded joined list (probe: 1500 accepted + 300 incoming
       + 300 outgoing = 2100 rows, 387,326B per response at the
       94C 120/min/user read bound). friends.html already slices
       friends/incoming/outgoing to 200 rows each, so rows past
       200 per category were pure CPU/egress and never visible.
       Cap each category (accepted / pending incoming / pending
       outgoing, the exact split social.js makes) at 200, oldest
       first as before; overall order is unchanged. */
    listFriendships(userId, opts) {
      const uid = String(userId);
      const o = opts || {};
      const limit = Math.max(1, Math.min(200,
        Math.floor(Number(o.limitPerCategory)) || 200));
      const cat = (where) =>
        "SELECT * FROM (SELECT f.*, f.rowid AS _rowid," +
        " u.name AS other_name FROM friends f JOIN users u" +
        " ON u.id = CASE WHEN f.requester_id=? THEN f.addressee_id" +
        " ELSE f.requester_id END WHERE " + where +
        " ORDER BY f.created_at, f.rowid LIMIT ?)";
      return db.prepare(
        cat("f.status='accepted'" +
            " AND (f.requester_id=? OR f.addressee_id=?)") +
        " UNION ALL " +
        cat("f.status<>'accepted' AND f.addressee_id=?" +
            " AND f.requester_id<>?") +
        " UNION ALL " +
        cat("f.status<>'accepted' AND f.requester_id=?") +
        " ORDER BY created_at, _rowid")
        .all(uid, uid, uid, limit,
             uid, uid, uid, limit,
             uid, uid, limit)
        .map((r) => Object.assign(friendRow(r), {
          other: { id: r.requester_id === uid ? r.addressee_id
            : r.requester_id, name: displayName(r.other_name) },
          direction: r.requester_id === uid ? "outgoing" : "incoming",
        }));
    },
    getGuildById(id) {
      const r = db.prepare(
        "SELECT g.*, u.name AS owner_name," +
        " (SELECT COUNT(*) FROM guild_members m WHERE m.guild_id=g.id)" +
        " AS member_count FROM guilds g LEFT JOIN users u" +
        " ON u.id=g.owner_id WHERE g.id=?").get(String(id));
      return r ? guildRow(r) : null;
    },
    getGuildByNameKey(nameKey) {
      const r = db.prepare("SELECT id FROM guilds WHERE name_key=?")
        .get(String(nameKey));
      return r ? this.getGuildById(r.id) : null;
    },
    createGuild(ownerId, name, opts) {
      const o = opts || {};
      const guild = { id: newId("g_"), name: String(name).trim(),
        ownerId: String(ownerId), createdAt: nowIso() };
      try {
        db.prepare("INSERT INTO guilds(id,name,name_key,owner_id,created_at," +
          "description,announcement,join_approval,announcement_pinned," +
          "member_limit) VALUES(?,?,?,?,?,?,?,?,?,?)")
          .run(guild.id, guild.name, guild.name.toLowerCase(),
               guild.ownerId, guild.createdAt,
               String(o.description || ""), String(o.announcement || ""),
               o.joinApproval ? 1 : 0, o.announcementPinned ? 1 : 0,
               Math.max(0, Math.floor(Number(o.memberLimit) || 0)));
      } catch (err) {
        if (/UNIQUE/i.test(err.message)) {
          throw dbError("GUILD_NAME_TAKEN", "guild name already taken");
        }
        throw err;
      }
      try {
        this.addGuildMember(guild.id, guild.ownerId, "owner");
      } catch (err) {
        db.prepare("DELETE FROM guilds WHERE id=?").run(guild.id);
        dropGuildListCache();
        throw err;
      }
      dropGuildListCache();
      return this.getGuildById(guild.id);
    },
    listGuilds(query, limit) {
      /* ninefix101-C: serve from the 10s sorted-rows memo (see
         dropGuildListCache); only a cold/expired memo pays the
         correlated-count scan + sort, once per TTL window. */
      if (!guildListCache || Date.now() - guildListCache.at >= 10000) {
        const rows = db.prepare(
          "SELECT g.*, u.name AS owner_name," +
          " (SELECT COUNT(*) FROM guild_members m WHERE m.guild_id=g.id)" +
          " AS member_count FROM guilds g LEFT JOIN users u" +
          " ON u.id=g.owner_id" +
          " ORDER BY member_count DESC, g.created_at").all()
          .map((r) => Object.assign(guildRow(r),
            { _nameKey: r.name_key || "" }));
        guildListCache = { at: Date.now(), rows };
      }
      return guildListFromRows(guildListCache.rows, query, limit);
    },
    getGuildMembership(userId) {
      const r = db.prepare(
        "SELECT guild_id AS guildId, user_id AS userId, role," +
        " joined_at AS joinedAt FROM guild_members WHERE user_id=?")
        .get(String(userId));
      return r ? Object.assign({}, r) : null;
    },
    /* ninefix103-C: batch membership check for guild-chat fanout.
       Recipient re-verify (66C) called getGuildMembership once per
       online guildmate per message — memberLimit 0 = no limit, so
       one post cost O(online guildmates) prepared queries (probe:
       500 online = 502 calls, ~9.8ms CPU per message; the 700ms
       sender rate does not bound it, a busy guild has many
       senders). One indexed IN query per 400 ids instead; returns
       the subset of userIds that are members of guildId. */
    guildMemberIdsAmong(guildId, userIds) {
      const ids = [...new Set((userIds || [])
        .filter((id) => id !== null && id !== undefined)
        .map(String))];
      const out = [];
      for (let i = 0; i < ids.length; i += 400) {
        const chunk = ids.slice(i, i + 400);
        const rows = db.prepare(
          "SELECT user_id AS userId FROM guild_members" +
          " WHERE guild_id=? AND user_id IN (" +
          chunk.map(() => "?").join(",") + ")")
          .all(String(guildId), ...chunk);
        for (const r of rows) out.push(r.userId);
      }
      return out;
    },
    addGuildMember(guildId, userId, role) {
      /* ninefix66-C: membership in a nonexistent guild left the
         user stuck already_in_guild with no guild to leave. */
      if (!db.prepare("SELECT id FROM guilds WHERE id=?")
          .get(String(guildId))) {
        throw dbError("GUILD_NOT_FOUND", "guild not found");
      }
      const rec = { guildId: String(guildId), userId: String(userId),
        role: role === "owner" ? "owner" : "member", joinedAt: nowIso() };
      try {
        db.prepare("INSERT INTO guild_members(guild_id,user_id,role,joined_at)" +
          " VALUES(?,?,?,?)")
          .run(rec.guildId, rec.userId, rec.role, rec.joinedAt);
      } catch (err) {
        if (/UNIQUE/i.test(err.message)) {
          throw dbError("ALREADY_IN_GUILD", "user already in a guild");
        }
        throw err;
      }
      dropGuildListCache(); /* memberCount changed */
      return Object.assign({}, rec);
    },
    removeGuildMember(guildId, userId) {
      const changed = !!db.prepare(
        "DELETE FROM guild_members WHERE guild_id=? AND user_id=?")
        .run(String(guildId), String(userId)).changes;
      if (changed) dropGuildListCache();
      return changed;
    },
    /* ninefix99-C: row cap. This returned EVERY member row, so the
       public GET /api/guilds/:id rebuilt + returned an unbounded
       joined list (probe: 1501 members = 1501 rows, 168,801B per
       unauthenticated response at the 87C 120/min/IP read bound;
       memberLimit 0 = no limit is the default, so N grows with
       joins). guild.html already slices members to 200
       (ninefix61-B), so rows past 200 were pure CPU/egress and
       never visible. Cap at 200, owner first then oldest as
       before. opts.userId scopes to one member (transfer target
       lookup must still find a member past the cap); opts.limit
       only ever shrinks the cap (leave/deleteUser need 2 rows). */
    listGuildMembers(guildId, opts) {
      const o = opts || {};
      const limit = Math.max(1, Math.min(200,
        Math.floor(Number(o.limit)) || 200));
      const scoped = o.userId !== undefined && o.userId !== null;
      const args = scoped
        ? [String(guildId), String(o.userId), limit]
        : [String(guildId), limit];
      return db.prepare(
        "SELECT m.user_id AS userId, m.role, m.joined_at AS joinedAt," +
        " u.name AS name FROM guild_members m LEFT JOIN users u" +
        " ON u.id=m.user_id WHERE m.guild_id=?" +
        (scoped ? " AND m.user_id=?" : "") +
        " ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END," +
        " m.joined_at, m.rowid LIMIT ?").all(...args)
        .map((r) => ({ userId: r.userId, name: displayName(r.name),
          role: r.role, joinedAt: r.joinedAt }));
    },
    transferGuild(guildId, fromUserId, toUserId) {
      const gid = String(guildId);
      /* ninefix66-C: transferring to a non-member left owner_id
         pointing at someone with no member row (unmanageable). */
      const targetMember = db.prepare(
        "SELECT user_id FROM guild_members WHERE guild_id=? AND user_id=?")
        .get(gid, String(toUserId));
      if (!targetMember) return null;
      const info = db.prepare(
        "UPDATE guilds SET owner_id=? WHERE id=? AND owner_id=?")
        .run(String(toUserId), gid, String(fromUserId));
      if (!info.changes) return null;
      db.prepare("UPDATE guild_members SET role='member'" +
        " WHERE guild_id=? AND user_id=?").run(gid, String(fromUserId));
      db.prepare("UPDATE guild_members SET role='owner'" +
        " WHERE guild_id=? AND user_id=?").run(gid, String(toUserId));
      dropGuildListCache(); /* ownerId/ownerName changed */
      return this.getGuildById(gid);
    },
    deleteGuild(guildId) {
      const gid = String(guildId);
      db.prepare("DELETE FROM guild_members WHERE guild_id=?").run(gid);
      db.prepare("DELETE FROM guild_applications WHERE guild_id=?").run(gid);
      const changed = !!db.prepare("DELETE FROM guilds WHERE id=?")
        .run(gid).changes;
      dropGuildListCache();
      return changed;
    },
    updateGuild(guildId, patch) {
      const cur = this.getGuildById(guildId);
      if (!cur) return null;
      const p = patch || {};
      const next = {
        description: p.description !== undefined
          ? String(p.description) : cur.description,
        announcement: p.announcement !== undefined
          ? String(p.announcement) : cur.announcement,
        joinApproval: p.joinApproval !== undefined
          ? !!p.joinApproval : cur.joinApproval,
        announcementPinned: p.announcementPinned !== undefined
          ? !!p.announcementPinned : cur.announcementPinned,
        memberLimit: p.memberLimit !== undefined
          ? Math.max(0, Math.floor(Number(p.memberLimit) || 0))
          : cur.memberLimit,
      };
      db.prepare("UPDATE guilds SET description=?, announcement=?," +
        " join_approval=?, announcement_pinned=?, member_limit=?" +
        " WHERE id=?")
        .run(next.description, next.announcement,
             next.joinApproval ? 1 : 0,
             next.announcementPinned ? 1 : 0, next.memberLimit,
             String(guildId));
      dropGuildListCache();
      return this.getGuildById(guildId);
    },
    createGuildApplication(guildId, userId, message) {
      const rec = { id: newId("ga_"), guildId: String(guildId),
        userId: String(userId), status: "pending",
        message: String(message || ""), createdAt: nowIso() };
      try {
        db.prepare("INSERT INTO guild_applications(id,guild_id,user_id," +
          "status,message,created_at) VALUES(?,?,?,?,?,?)")
          .run(rec.id, rec.guildId, rec.userId, rec.status,
               rec.message, rec.createdAt);
      } catch (err) {
        if (/UNIQUE/i.test(err.message)) {
          throw dbError("APPLICATION_PENDING",
            "guild application already pending");
        }
        throw err;
      }
      return this.getGuildApplication(rec.id);
    },
    getGuildApplication(id) {
      const r = db.prepare(
        "SELECT a.*, u.name AS user_name, g.name AS guild_name" +
        " FROM guild_applications a LEFT JOIN users u ON u.id=a.user_id" +
        " LEFT JOIN guilds g ON g.id=a.guild_id WHERE a.id=?")
        .get(String(id));
      return r ? guildApplicationRow(r) : null;
    },
    listGuildApplications(guildId, status) {
      const rows = db.prepare(
        "SELECT a.*, u.name AS user_name, g.name AS guild_name" +
        " FROM guild_applications a LEFT JOIN users u ON u.id=a.user_id" +
        " LEFT JOIN guilds g ON g.id=a.guild_id WHERE a.guild_id=?" +
        (status ? " AND a.status=?" : "") +
        " ORDER BY a.created_at, a.rowid LIMIT 500") /* ninefix66-C */
        .all(...(status ? [String(guildId), String(status)]
          : [String(guildId)]));
      return rows.map(guildApplicationRow);
    },
    /* ninefix97-C: applicant-side twin of the 66C owner cap.
       This returned EVERY pending row, so GET /api/guilds
       (myApplications) rebuilt + returned an unbounded joined
       list with 100-char messages, and GET /api/guilds/:id
       rebuilt all of them to .find() its one myApplication.
       Cap at the same 500; opts.guildId scopes to one guild
       (detail read) so an applicant past the cap still sees
       their own application on that guild's page. */
    listGuildApplicationsForUser(userId, status, opts) {
      const o = opts || {};
      const limit = Math.max(1, Math.min(500,
        Math.floor(Number(o.limit)) || 500));
      const args = [String(userId)];
      let sql = "SELECT a.*, u.name AS user_name, g.name AS guild_name" +
        " FROM guild_applications a LEFT JOIN users u ON u.id=a.user_id" +
        " LEFT JOIN guilds g ON g.id=a.guild_id WHERE a.user_id=?";
      if (status) { sql += " AND a.status=?"; args.push(String(status)); }
      if (o.guildId) {
        sql += " AND a.guild_id=?"; args.push(String(o.guildId));
      }
      const rows = db.prepare(
        sql + " ORDER BY a.created_at, a.rowid LIMIT ?")
        .all(...args, limit);
      return rows.map(guildApplicationRow);
    },
    setGuildApplicationStatus(id, status, decidedBy) {
      const info = db.prepare(
        "UPDATE guild_applications SET status=?, decided_at=?," +
        " decided_by=? WHERE id=?")
        .run(String(status), nowIso(),
             decidedBy ? String(decidedBy) : null, String(id));
      return info.changes ? this.getGuildApplication(id) : null;
    },
    /* ninefix66-C: approve = add member + flip status atomically. */
    approveGuildApplication(appId, guildId, userId, decidedBy) {
      /* ninefix68-C: transaction supplied by the withTx wrapper
         below (reentrant, so deleteUser -> transferGuild nesting
         cannot double-BEGIN). */
      this.addGuildMember(guildId, userId, "member");
      this.setGuildApplicationStatus(appId, "approved", decidedBy);
      return this.getGuildApplication(appId);
    },
    recordMatch(match) {
      const matchId = String(match.matchId || "");
      if (!matchId) throw dbError("BAD_MATCH", "matchId required");
      const existing = db.prepare(
        "SELECT COUNT(*) AS n FROM match_records WHERE match_id=?")
        .get(matchId);
      if (existing && existing.n > 0) {
        return { recorded: 0, duplicate: true };
      }
      const createdAt = match.createdAt || nowIso();
      let recorded = 0;
      /* ninefix66-C: all participant rows or none — a mid-loop
         failure left a partial match the duplicate guard then
         refused to complete on retry. Transaction via withTx
         wrapper below (ninefix68-C). */
      const insert = db.prepare(
        "INSERT OR IGNORE INTO match_records(id,match_id,room_code,board," +
        "winner,user_id,seat,role,won,is_mvp,created_at)" +
        " VALUES(?,?,?,?,?,?,?,?,?,?,?)");
      for (const p of match.players || []) {
        if (!p || !p.userId) continue;
        const info = insert.run(newId("m_"), matchId,
          match.roomCode || null, match.board || null,
          match.winner || null, String(p.userId),
          Number.isInteger(p.seat) ? p.seat : null,
          p.role ? String(p.role).slice(0, 32) : null,
          p.won ? 1 : 0, p.isMvp ? 1 : 0, createdAt);
        recorded += info.changes;
      }
      dropRankingCache();
      return { recorded, duplicate: false };
    },
    listMatchRecords(userId) {
      const sql = "SELECT id, match_id AS matchId, room_code AS roomCode," +
        " board, winner, user_id AS userId, seat, role, won," +
        " is_mvp AS isMvp, created_at AS createdAt FROM match_records" +
        (userId ? " WHERE user_id=?" : "") +
        " ORDER BY created_at, rowid";
      const rows = userId ? db.prepare(sql).all(String(userId))
        : db.prepare(sql).all();
      return rows.map((r) => Object.assign({}, r,
        { won: !!r.won, isMvp: !!r.isMvp }));
    },
    _rankingInputs() {
      if (rankingCache && Date.now() - rankingCache.at < 10000) {
        return rankingCache.value;
      }
      /* ninefix64-D: ranking only needs the history key — extracting
         it in SQL avoids JSON-parsing every registered user's whole
         (up to 512KB) save on every public /api/ranking request. */
      const rows = db.prepare(
        "SELECT u.id AS id, u.name AS name," +
        " CASE WHEN s.data IS NOT NULL AND json_valid(s.data)" +
        " THEN json_extract(s.data, '$.\"hk-game-result-history\"')" +
        " END AS hist" +
        " FROM users u" +
        " LEFT JOIN saves s ON s.userId = u.id" +
        " WHERE u.provider <> 'guest'").all();
      const users = rows.map((r) => ({
        id: r.id, name: r.name,
        saveData: r.hist == null ? null
          : { "hk-game-result-history": r.hist },
      }));
      const matchRows = db.prepare(
        "SELECT user_id AS userId, won, is_mvp AS isMvp," +
        " created_at AS createdAt" +
        " FROM match_records ORDER BY created_at, rowid").all()
        .map((r) => ({ userId: r.userId, won: !!r.won,
          isMvp: !!r.isMvp, createdAt: r.createdAt }));
      rankingCache = { at: Date.now(), value: { users, matchRows } };
      return rankingCache.value;
    },
    listRanking(limit, opts) {
      /* Registered accounts only — guests share default names and are
         not leaderboard identities. Server match_records first,
         cloud-save history only as legacy fallback (mergeRanking);
         opts.season ("YYYY-MM") counts that month's server records
         only. */
      return listRankingRows(this._rankingInputs(), limit,
        opts && opts.season ? String(opts.season) : null);
    },
    rankingForUser(userId, opts) {
      return rankingRowForUser(this._rankingInputs(), userId,
        opts && opts.season ? String(opts.season) : null);
    },
    listMatchHistory(userId, limit) {
      /* ninefix65-C: cap the match-id set in SQL (newest first)
         instead of loading every match the user ever played and
         slicing in JS. */
      const n = limit === null || limit === undefined ? 1000
        : Math.floor(Math.max(1, Math.min(100, Number(limit) || 20))); /* ninefix68-C */
      const rows = db.prepare(
        "SELECT match_id AS matchId, room_code AS roomCode, board," +
        " winner, user_id AS userId, seat, role, won," +
        " is_mvp AS isMvp, created_at AS createdAt, u.name AS userName" +
        " FROM match_records m LEFT JOIN users u ON u.id = m.user_id" +
        " WHERE m.match_id IN (SELECT match_id FROM match_records" +
        " WHERE user_id=? GROUP BY match_id" +
        " ORDER BY MAX(created_at) DESC, MAX(rowid) DESC LIMIT ?)" +
        " ORDER BY m.created_at, m.rowid")
        .all(String(userId), n);
      const names = new Map(rows.map((r) => [r.userId, r.userName]));
      return groupMatchHistory(rows.map((r) => Object.assign({}, r,
        { won: !!r.won, isMvp: !!r.isMvp })), userId,
        (id) => names.get(id), limit);
    },
    getMatchDetail(userId, matchId) {
      /* ninefix65-C: direct participant-checked lookup, not a full
         history scan. */
      const rows = db.prepare(
        "SELECT match_id AS matchId, room_code AS roomCode, board," +
        " winner, user_id AS userId, seat, role, won," +
        " is_mvp AS isMvp, created_at AS createdAt, u.name AS userName" +
        " FROM match_records m LEFT JOIN users u ON u.id = m.user_id" +
        " WHERE m.match_id=? ORDER BY m.created_at, m.rowid")
        .all(String(matchId));
      if (!rows.some((r) => String(r.userId) === String(userId))) {
        return null;
      }
      const names = new Map(rows.map((r) => [r.userId, r.userName]));
      return groupMatchHistory(rows.map((r) => Object.assign({}, r,
        { won: !!r.won, isMvp: !!r.isMvp })), userId,
        (id) => names.get(id), null)[0] || null;
    },
    /* ---- batch 7A: queue + room-invite persistence ---- */
    saveQueueEntry(entry) {
      const e = queueEntryNorm(entry);
      if (!e) return null; /* no userId + no guest hash: never persisted */
      db.prepare("INSERT INTO match_queue(user_id,board,queue_key,name," +
        "avatar,sheriff_opt,enqueued_at,expires_at,guest_token_hash,effect,outfit,pet)" +
        " VALUES(?,?,?,?,?,?,?,?,?,?,?,?)" +
        " ON CONFLICT(user_id) DO UPDATE SET board=excluded.board," +
        " queue_key=excluded.queue_key, name=excluded.name," +
        " avatar=excluded.avatar, sheriff_opt=excluded.sheriff_opt," +
        " enqueued_at=excluded.enqueued_at, expires_at=excluded.expires_at," +
        " guest_token_hash=excluded.guest_token_hash," +
        " effect=excluded.effect, outfit=excluded.outfit, pet=excluded.pet")
        .run(e.userId, e.board, e.key, e.name, e.avatar,
             JSON.stringify(e.sheriffOpt), e.enqueuedAt, e.expiresAt,
             e.guestTokenHash, e.effect, e.outfit, e.pet);
      return queueEntryPublic(e);
    },
    removeQueueEntry(idOrEntry) {
      const key = queueEntryKey(idOrEntry);
      if (!key) return false;
      return !!db.prepare("DELETE FROM match_queue WHERE user_id=?")
        .run(key).changes;
    },
    listQueueEntries() {
      return db.prepare("SELECT * FROM match_queue" +
        " ORDER BY enqueued_at, user_id").all().map((r) => {
        let sheriffOpt = null;
        try { sheriffOpt = JSON.parse(r.sheriff_opt); } catch (_) {}
        return queueEntryPublic({ userId: r.user_id,
          guestTokenHash: r.guest_token_hash || null,
          board: r.board, key: r.queue_key,
          name: r.name, avatar: r.avatar, effect: r.effect || null, outfit: r.outfit || null, pet: r.pet || null,
          sheriffOpt,
          enqueuedAt: r.enqueued_at, expiresAt: r.expires_at });
      });
    },
    pruneQueueEntries(nowMs) {
      return db.prepare("DELETE FROM match_queue WHERE expires_at<=?")
        .run(Number(nowMs) || Date.now()).changes;
    },
    saveRoomInvite(invite) {
      const inv = roomInviteNorm(invite);
      if (!inv) return null;
      db.prepare("INSERT INTO room_invites(id,from_id,from_name,to_id," +
        "to_name,code,board,size,humans,status,created_at,expires_at," +
        "responded_at,has_password) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)" +
        " ON CONFLICT(id) DO UPDATE SET from_id=excluded.from_id," +
        " from_name=excluded.from_name, to_id=excluded.to_id," +
        " to_name=excluded.to_name, code=excluded.code," +
        " board=excluded.board, size=excluded.size," +
        " humans=excluded.humans, status=excluded.status," +
        " created_at=excluded.created_at, expires_at=excluded.expires_at," +
        " responded_at=excluded.responded_at," +
        " has_password=excluded.has_password")
        .run(inv.id, inv.fromId, inv.fromName, inv.toId, inv.toName,
             inv.code, inv.board, inv.size, inv.humans, inv.status,
             inv.createdAt, inv.expiresAt, inv.respondedAt,
             inv.hasPassword ? 1 : 0);
      return Object.assign({}, inv);
    },
    removeRoomInvite(id) {
      return !!db.prepare("DELETE FROM room_invites WHERE id=?")
        .run(String(id)).changes;
    },
    listRoomInvites() {
      return db.prepare("SELECT * FROM room_invites" +
        " ORDER BY created_at, id").all().map((r) => ({
        id: r.id, fromId: r.from_id, fromName: r.from_name,
        toId: r.to_id, toName: r.to_name, code: r.code,
        board: r.board, size: r.size, humans: r.humans,
        status: r.status, createdAt: r.created_at,
        expiresAt: r.expires_at, respondedAt: r.responded_at,
        hasPassword: !!r.has_password }));
    },
    /* Pending past expiry -> expired (kept so accept can answer
       invite_expired); rows created before deleteBeforeMs go. */
    pruneRoomInvites(nowMs, deleteBeforeMs) {
      const now = Number(nowMs) || Date.now();
      const expired = db.prepare("UPDATE room_invites SET status='expired'" +
        " WHERE status='pending' AND expires_at<?").run(now).changes;
      const deleted = deleteBeforeMs
        ? db.prepare("DELETE FROM room_invites WHERE created_at<?")
            .run(Number(deleteBeforeMs)).changes : 0;
      return { expired, deleted };
    },
    health() { return { ok: true, backend: this.backend }; },
    close() { try { db.close(); } catch (_) {} },
  };
  for (const m of ["deleteUser", "transferGuild", "deleteGuild",
                   "createGuild", "approveGuildApplication",
                   "recordMatch"]) {
    const orig = store[m].bind(store);
    store[m] = (...args) => withTx(() => orig(...args));
  }
  return store;
}

/* ---------------- JSON / memory backend ---------------- */
function jsonStore(file) {
  let state = { users: [], saves: {}, purchases: [], reports: [],
    friends: [], guilds: [], guildMembers: [], guildApplications: [],
    matchRecords: [], matchQueue: [], roomInvites: [] };
  if (file && fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      if (parsed && typeof parsed === "object") {
        state = {
          users: Array.isArray(parsed.users) ? parsed.users : [],
          saves: parsed.saves && typeof parsed.saves === "object" ? parsed.saves : {},
          purchases: Array.isArray(parsed.purchases) ? parsed.purchases : [],
          reports: Array.isArray(parsed.reports) ? parsed.reports : [],
          friends: Array.isArray(parsed.friends) ? parsed.friends : [],
          guilds: Array.isArray(parsed.guilds) ? parsed.guilds : [],
          guildMembers: Array.isArray(parsed.guildMembers)
            ? parsed.guildMembers : [],
          guildApplications: Array.isArray(parsed.guildApplications)
            ? parsed.guildApplications : [],
          matchRecords: Array.isArray(parsed.matchRecords)
            ? parsed.matchRecords : [],
          matchQueue: (Array.isArray(parsed.matchQueue)
            ? parsed.matchQueue : []).map(queueEntryNorm).filter(Boolean),
          roomInvites: (Array.isArray(parsed.roomInvites)
            ? parsed.roomInvites : []).map(roomInviteNorm).filter(Boolean),
        };
      }
    } catch (err) {
      /* Corrupt file: do not silently wipe accounts. Fail loudly. */
      throw dbError("DB_CORRUPT",
        "JSON database at " + file + " is unreadable: " + err.message);
    }
  }
  function persist() {
    if (!file) return;
    const tmp = file + ".tmp-" + process.pid;
    /* ninefix68-C: fsync before rename (+ dir after, best effort) —
       rename alone is atomic for readers but a power loss could
       still land an empty/partial file as the whole database. */
    const fd = fs.openSync(tmp, "w");
    try {
      fs.writeFileSync(fd, JSON.stringify(state));
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
    try {
      const dirFd = fs.openSync(path.dirname(file), "r");
      try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
    } catch (_) { /* dir fsync unsupported on some platforms */ }
  }
  const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  /* ninefix66-C: ranking inputs cache, JSON parity with SQLite. */
  let rankingCache = null;
  const dropRankingCache = () => { rankingCache = null; };
  /* ninefix101-C: guild-list memo, JSON parity with SQLite. The
     JSON list was worse: getGuildById per guild, each filtering
     all guildMembers (O(guilds x members) per public read). */
  let guildListCache = null;
  const dropGuildListCache = () => { guildListCache = null; };
  const rankingInputs = () => {
    if (rankingCache && Date.now() - rankingCache.at < 10000) {
      return rankingCache.value;
    }
    const users = state.users
      .filter((u) => u.provider !== "guest")
      .map((u) => ({ id: u.id, name: u.name,
        saveData: state.saves[u.id] && state.saves[u.id].data
          ? { "hk-game-result-history":
              state.saves[u.id].data["hk-game-result-history"] }
          : null }));
    rankingCache = { at: Date.now(),
      value: { users, matchRows: state.matchRecords } };
    return rankingCache.value;
  };
  return {
    backend: file ? "json" : "memory",
    path: file || ":memory:",
    getUserByEmail(email) {
      const e = normEmail(email); if (!e) return null;
      const u = state.users.find((x) => x.email === e);
      return u ? clone(u) : null;
    },
    getUserById(id) {
      const u = state.users.find((x) => x.id === String(id));
      return u ? clone(u) : null;
    },
    getUserByProvider(provider, providerId) {
      const u = state.users.find((x) =>
        (x.provider === String(provider) &&
          x.providerId === String(providerId)) ||
        (x.provider === "email" &&
          x.providerId === String(provider) + ":" + String(providerId)));
      return u ? clone(u) : null;
    },
    createUser(u) {
      if (u.providerId && u.provider && u.provider !== "guest" &&
          u.provider !== "email" &&
          this.getUserByProvider(u.provider, u.providerId)) {
        throw dbError("PROVIDER_TAKEN", "provider identity already registered");
      }
      const email = normEmail(u.email);
      if (email && state.users.some((x) => x.email === email)) {
        throw dbError("EMAIL_TAKEN", "email already registered");
      }
      const user = {
        id: u.id || newId("u_"), email,
        passHash: u.passHash || null,
        provider: u.provider || "email",
        providerId: u.providerId || null,
        name: u.name || null,
        createdAt: u.createdAt || nowIso(),
        appleRefreshTokenEnc: u.appleRefreshTokenEnc || null,
      };
      state.users.push(user); persist(); dropRankingCache();
      return clone(user);
    },
    updateUser(id, patch) {
      const idx = state.users.findIndex((x) => x.id === String(id));
      if (idx === -1) throw dbError("USER_NOT_FOUND", "user not found");
      const next = Object.assign({}, state.users[idx], patch,
        { id: state.users[idx].id, createdAt: state.users[idx].createdAt });
      next.email = normEmail(next.email);
      /* ninefix66-C: provider-identity uniqueness on link (parity).
         ninefix68-C: cross-form (google:sub on an email account vs
         sub on a google account) — same hole as the SQLite path. */
      if (next.providerId && next.provider !== "guest") {
        const pid = String(next.providerId);
        const linked = next.provider === "email" && pid.includes(":")
          ? { provider: pid.split(":")[0],
              sub: pid.slice(pid.indexOf(":") + 1) }
          : { provider: next.provider, sub: pid };
        const taken = state.users.some((x, i) => i !== idx &&
          ((x.provider === linked.provider &&
            x.providerId === linked.sub) ||
           (x.provider === "email" &&
            x.providerId === linked.provider + ":" + linked.sub) ||
           (x.provider === next.provider && x.providerId === pid)));
        if (taken) {
          throw dbError("PROVIDER_TAKEN",
            "provider identity already registered");
        }
      }
      if (next.email && state.users.some(
        (x, i) => i !== idx && x.email === next.email)) {
        throw dbError("EMAIL_TAKEN", "email already registered");
      }
      state.users[idx] = next; persist();
      dropRankingCache(); dropGuildListCache(); /* ownerName may change */
      return clone(next);
    },
    upgradeGuestUser(id, patch) {
      const idx = state.users.findIndex((x) => x.id === String(id));
      if (idx === -1 || state.users[idx].provider !== "guest") return null;
      const next = Object.assign({}, state.users[idx], patch,
        { id: state.users[idx].id, createdAt: state.users[idx].createdAt });
      next.email = normEmail(next.email);
      if (next.email && state.users.some(
        (x, i) => i !== idx && x.email === next.email)) {
        throw dbError("EMAIL_TAKEN", "email already registered");
      }
      state.users[idx] = next; persist();
      dropRankingCache(); dropGuildListCache();
      return clone(next);
    },
    deleteUser(id) {
      const uid = String(id);
      const before = state.users.length;
      const membership = this.getGuildMembership(uid);
      if (membership) {
        if (membership.role === "owner") {
          /* ninefix99-C: owner + earliest successor only. */
          const others = this.listGuildMembers(membership.guildId,
            { limit: 2 }).filter((m) => m.userId !== uid);
          if (others.length) {
            this.transferGuild(membership.guildId, uid, others[0].userId);
          } else {
            this.deleteGuild(membership.guildId);
          }
        }
        state.guildMembers = state.guildMembers
          .filter((m) => m.userId !== uid);
      }
      state.friends = state.friends.filter(
        (f) => f.requesterId !== uid && f.addresseeId !== uid);
      state.guildApplications = state.guildApplications
        .filter((a) => a.userId !== uid);
      state.matchRecords = state.matchRecords
        .filter((m) => m.userId !== uid);
      state.matchQueue = state.matchQueue
        .filter((e) => e.userId !== uid);
      state.roomInvites = state.roomInvites
        .filter((i) => i.fromId !== uid && i.toId !== uid);
      state.users = state.users.filter((x) => x.id !== uid);
      delete state.saves[uid];
      /* ninefix66-C: anonymise purchases, do not delete (parity —
         replay-after-recreate double grant). */
      for (const p of state.purchases) {
        if (p.userId === uid) p.userId = null;
      }
      persist(); dropRankingCache(); dropGuildListCache();
      return state.users.length !== before;
    },
    getSave(userId) {
      const s = state.saves[String(userId)];
      return s ? clone(s) : null;
    },
    upsertSave(userId, data, baseVersion) {
      const uid = String(userId);
      if (data !== undefined && data !== null &&
          (typeof data !== "object" || Array.isArray(data))) {
        throw dbError("BAD_SAVE", "save data must be an object");
      }
      const cur = state.saves[uid] || null;
      const curVersion = cur ? cur.version : 0;
      if (baseVersion !== undefined && baseVersion !== null &&
          Number(baseVersion) !== curVersion) {
        throw dbError("VERSION_CONFLICT", "save version conflict", {
          serverVersion: curVersion,
          serverUpdatedAt: cur ? cur.updatedAt : null,
          serverData: cur ? clone(cur.data) : null,
        });
      }
      const rec = {
        userId: uid, data: clone(data || {}),
        version: curVersion + 1, updatedAt: nowIso(),
      };
      state.saves[uid] = rec; persist(); dropRankingCache();
      return clone(rec);
    },
    recordPurchase(p) {
      /* ninefix66-C: a missing txnId was stored as the literal
         string "undefined" and collided on the next such call. */
      if (!p || p.txnId === undefined || p.txnId === null ||
          String(p.txnId) === "") {
        throw dbError("BAD_TXN", "txnId required");
      }
      const existing = this.findPurchaseByTxn(p.txnId);
      if (existing) return Object.assign({}, existing, { duplicate: true });
      const rec = {
        id: p.id || newId("p_"),
        userId: p.userId || null,
        txnId: String(p.txnId),
        productId: p.productId || null,
        amount: p.amount === undefined ? null : p.amount,
        currency: p.currency || null,
        status: p.status || "recorded",
        raw: p.raw === undefined ? null : clone(p.raw),
        createdAt: p.createdAt || nowIso(),
      };
      state.purchases.push(rec); persist();
      return Object.assign({}, clone(rec), { duplicate: false });
    },
    findPurchaseByTxn(txnId) {
      if (txnId === undefined || txnId === null) return null;
      const r = state.purchases.find((x) => x.txnId === String(txnId));
      return r ? clone(r) : null;
    },
    listPurchases(userId) {
      return clone(state.purchases.filter((x) => x.userId === String(userId)));
    },
    /* ninefix102-C: JSON parity — same .some() semantics as the
       old listPurchases path, without cloning every row (raw
       included) to answer one boolean. */
    hasPriorPurchase(userId, productId, exceptTxnId) {
      return state.purchases.some((r) => r
        && r.userId === String(userId)
        && r.productId === productId
        && String(r.txnId || r.transactionId || "") !==
          String(exceptTxnId)
        && !String(r.txnId || "").startsWith("monthly-claim:"));
    },
    createReport(r) {
      const rec = {
        id: r.id || newId("r_"),
        ts: r.ts || nowIso(),
        targetId: r.targetId || null,
        targetName: r.targetName || null,
        reason: String(r.reason),
        detail: r.detail || null,
        roomCode: r.roomCode || null,
        reporterId: r.reporterId || null,
        reporterName: r.reporterName || null,
        status: r.status || "received",
      };
      state.reports.push(rec); persist();
      return clone(rec);
    },
    listReports(limit) {
      const n = Math.max(1, Math.min(200, Number(limit) || 50));
      return clone(state.reports.slice(-n).reverse());
    },
    /* reports-retention: JSON parity with the sqlite backend —
       same lexical ISO compare, same strictly-older rule. */
    deleteReportsOlderThan(cutoffIso) {
      const cutoff = String(cutoffIso);
      const before = state.reports.length;
      state.reports = state.reports.filter(
        (r) => !(r && typeof r.ts === "string" && r.ts < cutoff));
      const deleted = before - state.reports.length;
      if (deleted) persist();
      return deleted;
    },
    updateReportStatus(id, status) {
      const rec = state.reports.find((x) => x.id === String(id));
      if (!rec) return null;
      rec.status = String(status); persist();
      return clone(rec);
    },
    /* ---- social: friends / guilds / match records ---- */
    findRegisteredUsersByName(name) {
      const n = String(name || "").trim();
      if (!n) return [];
      return state.users
        .filter((u) => u.provider !== "guest" && u.name === n)
        .slice(0, 10)
        .map((u) => ({ id: u.id, name: displayName(u.name) }));
    },
    getFriendshipBetween(a, b) {
      const x = String(a), y = String(b);
      const r = state.friends.find((f) =>
        (f.requesterId === x && f.addresseeId === y) ||
        (f.requesterId === y && f.addresseeId === x));
      return r ? clone(r) : null;
    },
    getFriendshipById(id) {
      const r = state.friends.find((f) => f.id === String(id));
      return r ? clone(r) : null;
    },
    createFriendship(requesterId, addresseeId) {
      if (this.getFriendshipBetween(requesterId, addresseeId)) {
        throw dbError("FRIENDSHIP_EXISTS", "friendship already exists");
      }
      const rec = { id: newId("f_"), requesterId: String(requesterId),
        addresseeId: String(addresseeId), status: "pending",
        createdAt: nowIso(), updatedAt: nowIso() };
      state.friends.push(rec); persist();
      return clone(rec);
    },
    setFriendshipStatus(id, status) {
      const r = state.friends.find((f) => f.id === String(id));
      if (!r) return null;
      r.status = String(status); r.updatedAt = nowIso(); persist();
      return clone(r);
    },
    deleteFriendship(id) {
      const before = state.friends.length;
      state.friends = state.friends.filter((f) => f.id !== String(id));
      if (state.friends.length !== before) persist();
      return state.friends.length !== before;
    },
    /* ninefix98-C: same per-category 200 cap as sqlite above;
       select the capped rows BEFORE the per-row view build
       (each view scans users for the other party). */
    listFriendships(userId, opts) {
      const uid = String(userId);
      const o = opts || {};
      const limit = Math.max(1, Math.min(200,
        Math.floor(Number(o.limitPerCategory)) || 200));
      const seen = { accepted: 0, incoming: 0, outgoing: 0 };
      return state.friends
        .filter((f) => f.requesterId === uid || f.addresseeId === uid)
        .filter((f) => {
          const c = f.status === "accepted" ? "accepted"
            : f.requesterId === uid ? "outgoing" : "incoming";
          seen[c] += 1;
          return seen[c] <= limit;
        })
        .map((f) => {
          const otherId = f.requesterId === uid
            ? f.addresseeId : f.requesterId;
          const other = state.users.find((u) => u.id === otherId);
          return Object.assign(clone(f), {
            other: { id: otherId,
              name: displayName(other && other.name) },
            direction: f.requesterId === uid ? "outgoing" : "incoming",
          });
        });
    },
    getGuildById(id) {
      const g = state.guilds.find((x) => x.id === String(id));
      if (!g) return null;
      const owner = state.users.find((u) => u.id === g.ownerId);
      return { id: g.id, name: g.name, ownerId: g.ownerId,
        ownerName: displayName(owner && owner.name),
        memberCount: state.guildMembers
          .filter((m) => m.guildId === g.id).length,
        createdAt: g.createdAt,
        description: g.description || "",
        announcement: g.announcement || "",
        announcementPinned: !!g.announcementPinned,
        memberLimit: Math.max(0, Math.floor(Number(g.memberLimit) || 0)),
        joinApproval: !!g.joinApproval };
    },
    getGuildByNameKey(nameKey) {
      const g = state.guilds.find(
        (x) => x.name.toLowerCase() === String(nameKey));
      return g ? this.getGuildById(g.id) : null;
    },
    createGuild(ownerId, name, opts) {
      const clean = String(name).trim();
      const o = opts || {};
      if (this.getGuildByNameKey(clean.toLowerCase())) {
        throw dbError("GUILD_NAME_TAKEN", "guild name already taken");
      }
      const guild = { id: newId("g_"), name: clean,
        ownerId: String(ownerId), createdAt: nowIso(),
        description: String(o.description || ""),
        announcement: String(o.announcement || ""),
        announcementPinned: !!o.announcementPinned,
        memberLimit: Math.max(0, Math.floor(Number(o.memberLimit) || 0)),
        joinApproval: !!o.joinApproval };
      state.guilds.push(guild);
      try {
        this.addGuildMember(guild.id, guild.ownerId, "owner");
      } catch (err) {
        state.guilds = state.guilds.filter((g) => g.id !== guild.id);
        persist(); dropGuildListCache();
        throw err;
      }
      persist(); dropGuildListCache();
      return this.getGuildById(guild.id);
    },
    listGuilds(query, limit) {
      /* ninefix101-C: 10s sorted-rows memo (see dropGuildListCache);
         a cold build counts members + resolves owners in one pass
         each instead of getGuildById's per-guild member filter. */
      if (!guildListCache || Date.now() - guildListCache.at >= 10000) {
        const counts = new Map();
        for (const m of state.guildMembers) {
          counts.set(m.guildId, (counts.get(m.guildId) || 0) + 1);
        }
        const names = new Map(state.users.map((u) => [u.id, u.name]));
        const rows = state.guilds.map((g) => ({
          id: g.id, name: g.name, ownerId: g.ownerId,
          ownerName: displayName(names.get(g.ownerId)),
          memberCount: counts.get(g.id) || 0, createdAt: g.createdAt,
          description: g.description || "",
          announcement: g.announcement || "",
          announcementPinned: !!g.announcementPinned,
          memberLimit: Math.max(0,
            Math.floor(Number(g.memberLimit) || 0)),
          joinApproval: !!g.joinApproval,
          _nameKey: g.name.toLowerCase(),
        })).sort((a, b) => b.memberCount - a.memberCount ||
          String(a.createdAt).localeCompare(String(b.createdAt)));
        guildListCache = { at: Date.now(), rows };
      }
      return guildListFromRows(guildListCache.rows, query, limit);
    },
    getGuildMembership(userId) {
      const r = state.guildMembers
        .find((m) => m.userId === String(userId));
      return r ? clone(r) : null;
    },
    /* ninefix103-C: JSON parity with the sqlite batch check — one
       pass over guildMembers for the whole recipient set, instead
       of a linear .find() per online guildmate per guild-chat
       message (O(online x total members)). */
    guildMemberIdsAmong(guildId, userIds) {
      const want = new Set((userIds || [])
        .filter((id) => id !== null && id !== undefined)
        .map(String));
      if (!want.size) return [];
      const gid = String(guildId);
      const out = [];
      for (const m of state.guildMembers) {
        if (m.guildId === gid && want.has(m.userId)) out.push(m.userId);
      }
      return out;
    },
    addGuildMember(guildId, userId, role) {
      if (!state.guilds.some((g) => g.id === String(guildId))) {
        throw dbError("GUILD_NOT_FOUND", "guild not found");
      }
      if (this.getGuildMembership(userId)) {
        throw dbError("ALREADY_IN_GUILD", "user already in a guild");
      }
      const rec = { guildId: String(guildId), userId: String(userId),
        role: role === "owner" ? "owner" : "member", joinedAt: nowIso() };
      state.guildMembers.push(rec); persist(); dropGuildListCache();
      return clone(rec);
    },
    removeGuildMember(guildId, userId) {
      const before = state.guildMembers.length;
      state.guildMembers = state.guildMembers.filter((m) =>
        !(m.guildId === String(guildId) && m.userId === String(userId)));
      if (state.guildMembers.length !== before) {
        persist(); dropGuildListCache();
      }
      return state.guildMembers.length !== before;
    },
    /* ninefix99-C: same 200-row cap + userId scope as the sqlite
       backend; capped rows are selected before the per-row user
       lookup, so the view build is bounded too. */
    listGuildMembers(guildId, opts) {
      const o = opts || {};
      const limit = Math.max(1, Math.min(200,
        Math.floor(Number(o.limit)) || 200));
      const scoped = o.userId !== undefined && o.userId !== null;
      return state.guildMembers
        .filter((m) => m.guildId === String(guildId) &&
          (!scoped || m.userId === String(o.userId)))
        .sort((a, b) =>
          (a.role === "owner" ? 0 : 1) - (b.role === "owner" ? 0 : 1) ||
          String(a.joinedAt).localeCompare(String(b.joinedAt)))
        .slice(0, limit)
        .map((m) => {
          const u = state.users.find((x) => x.id === m.userId);
          return { userId: m.userId, name: displayName(u && u.name),
            role: m.role, joinedAt: m.joinedAt };
        });
    },
    transferGuild(guildId, fromUserId, toUserId) {
      const g = state.guilds.find((x) => x.id === String(guildId));
      if (!g || g.ownerId !== String(fromUserId)) return null;
      if (!state.guildMembers.some((m) => m.guildId === g.id &&
          m.userId === String(toUserId))) return null; /* ninefix66-C */
      g.ownerId = String(toUserId);
      for (const m of state.guildMembers) {
        if (m.guildId !== g.id) continue;
        if (m.userId === String(fromUserId)) m.role = "member";
        if (m.userId === String(toUserId)) m.role = "owner";
      }
      persist(); dropGuildListCache();
      return this.getGuildById(g.id);
    },
    deleteGuild(guildId) {
      const gid = String(guildId);
      const before = state.guilds.length;
      state.guildMembers = state.guildMembers
        .filter((m) => m.guildId !== gid);
      state.guildApplications = state.guildApplications
        .filter((a) => a.guildId !== gid);
      state.guilds = state.guilds.filter((g) => g.id !== gid);
      if (state.guilds.length !== before) persist();
      dropGuildListCache();
      return state.guilds.length !== before;
    },
    updateGuild(guildId, patch) {
      const g = state.guilds.find((x) => x.id === String(guildId));
      if (!g) return null;
      const p = patch || {};
      if (p.description !== undefined) g.description = String(p.description);
      if (p.announcement !== undefined) {
        g.announcement = String(p.announcement);
      }
      if (p.joinApproval !== undefined) g.joinApproval = !!p.joinApproval;
      if (p.announcementPinned !== undefined) {
        g.announcementPinned = !!p.announcementPinned;
      }
      if (p.memberLimit !== undefined) {
        g.memberLimit = Math.max(0, Math.floor(Number(p.memberLimit) || 0));
      }
      persist(); dropGuildListCache();
      return this.getGuildById(g.id);
    },
    _guildApplicationView(a) {
      const u = state.users.find((x) => x.id === a.userId);
      const g = state.guilds.find((x) => x.id === a.guildId);
      return { id: a.id, guildId: a.guildId, userId: a.userId,
        userName: displayName(u && u.name),
        guildName: g ? g.name : null, status: a.status,
        message: a.message || "", createdAt: a.createdAt,
        decidedAt: a.decidedAt || null, decidedBy: a.decidedBy || null };
    },
    createGuildApplication(guildId, userId, message) {
      if (state.guildApplications.some((a) =>
          a.guildId === String(guildId) && a.userId === String(userId) &&
          a.status === "pending")) {
        throw dbError("APPLICATION_PENDING",
          "guild application already pending");
      }
      const rec = { id: newId("ga_"), guildId: String(guildId),
        userId: String(userId), status: "pending",
        message: String(message || ""), createdAt: nowIso(),
        decidedAt: null, decidedBy: null };
      state.guildApplications.push(rec); persist();
      return this._guildApplicationView(rec);
    },
    getGuildApplication(id) {
      const a = state.guildApplications.find((x) => x.id === String(id));
      return a ? this._guildApplicationView(a) : null;
    },
    listGuildApplications(guildId, status) {
      return state.guildApplications
        .filter((a) => a.guildId === String(guildId) &&
          (!status || a.status === String(status)))
        .slice(0, 500) /* ninefix66-C */
        .map((a) => this._guildApplicationView(a));
    },
    /* ninefix97-C: same 500 cap + guild scope as sqlite above;
       slice BEFORE the per-row view build (each view scans
       users + guilds, so mapping first was O(rows x tables)). */
    listGuildApplicationsForUser(userId, status, opts) {
      const o = opts || {};
      const limit = Math.max(1, Math.min(500,
        Math.floor(Number(o.limit)) || 500));
      return state.guildApplications
        .filter((a) => a.userId === String(userId) &&
          (!status || a.status === String(status)) &&
          (!o.guildId || a.guildId === String(o.guildId)))
        .slice(0, limit)
        .map((a) => this._guildApplicationView(a));
    },
    setGuildApplicationStatus(id, status, decidedBy) {
      const a = state.guildApplications.find((x) => x.id === String(id));
      if (!a) return null;
      a.status = String(status); a.decidedAt = nowIso();
      a.decidedBy = decidedBy ? String(decidedBy) : null;
      persist();
      return this._guildApplicationView(a);
    },
    approveGuildApplication(appId, guildId, userId, decidedBy) {
      this.addGuildMember(guildId, userId, "member");
      try {
        return this.setGuildApplicationStatus(
          appId, "approved", decidedBy);
      } catch (err) {
        this.removeGuildMember(guildId, userId); /* roll back */
        throw err;
      }
    },
    recordMatch(match) {
      const matchId = String(match.matchId || "");
      if (!matchId) throw dbError("BAD_MATCH", "matchId required");
      if (state.matchRecords.some((m) => m.matchId === matchId)) {
        return { recorded: 0, duplicate: true };
      }
      const createdAt = match.createdAt || nowIso();
      let recorded = 0;
      for (const p of match.players || []) {
        if (!p || !p.userId) continue;
        if (state.matchRecords.some((m) => m.matchId === matchId &&
            m.userId === String(p.userId))) continue;
        state.matchRecords.push({ id: newId("m_"), matchId,
          roomCode: match.roomCode || null, board: match.board || null,
          winner: match.winner || null, userId: String(p.userId),
          seat: Number.isInteger(p.seat) ? p.seat : null,
          role: p.role ? String(p.role).slice(0, 32) : null,
          won: !!p.won, isMvp: !!p.isMvp, createdAt });
        recorded++;
      }
      if (recorded) { persist(); dropRankingCache(); }
      return { recorded, duplicate: false };
    },
    listMatchRecords(userId) {
      return clone(state.matchRecords.filter(
        (m) => !userId || m.userId === String(userId)));
    },
    listRanking(limit, opts) {
      return listRankingRows(rankingInputs(), limit,
        opts && opts.season ? String(opts.season) : null);
    },
    rankingForUser(userId, opts) {
      return rankingRowForUser(rankingInputs(), userId,
        opts && opts.season ? String(opts.season) : null);
    },
    listMatchHistory(userId, limit) {
      const mine = new Set(state.matchRecords
        .filter((m) => m.userId === String(userId))
        .map((m) => m.matchId));
      const rows = state.matchRecords.filter((m) => mine.has(m.matchId));
      return groupMatchHistory(clone(rows), userId, (id) => {
        const u = state.users.find((x) => x.id === id);
        return u ? u.name : null;
      }, limit);
    },
    getMatchDetail(userId, matchId) {
      return this.listMatchHistory(userId, null)
        .find((m) => m.matchId === String(matchId)) || null;
    },
    /* ---- batch 7A: queue + room-invite persistence ---- */
    saveQueueEntry(entry) {
      const e = queueEntryNorm(entry);
      if (!e) return null; /* no userId + no guest hash: never persisted */
      const idx = state.matchQueue.findIndex((x) => x.userId === e.userId);
      if (idx === -1) state.matchQueue.push(e);
      else state.matchQueue[idx] = e;
      persist();
      return queueEntryPublic(clone(e));
    },
    removeQueueEntry(idOrEntry) {
      const key = queueEntryKey(idOrEntry);
      if (!key) return false;
      const before = state.matchQueue.length;
      state.matchQueue = state.matchQueue
        .filter((x) => x.userId !== key);
      if (state.matchQueue.length !== before) persist();
      return state.matchQueue.length !== before;
    },
    listQueueEntries() {
      return state.matchQueue.slice().sort((a, b) =>
        a.enqueuedAt - b.enqueuedAt ||
        String(a.userId).localeCompare(String(b.userId)))
        .map((e) => queueEntryPublic(clone(e)));
    },
    pruneQueueEntries(nowMs) {
      const now = Number(nowMs) || Date.now();
      const before = state.matchQueue.length;
      state.matchQueue = state.matchQueue.filter((e) => e.expiresAt > now);
      if (state.matchQueue.length !== before) persist();
      return before - state.matchQueue.length;
    },
    saveRoomInvite(invite) {
      const inv = roomInviteNorm(invite);
      if (!inv) return null;
      const idx = state.roomInvites.findIndex((x) => x.id === inv.id);
      if (idx === -1) state.roomInvites.push(inv);
      else state.roomInvites[idx] = inv;
      persist();
      return clone(inv);
    },
    removeRoomInvite(id) {
      const before = state.roomInvites.length;
      state.roomInvites = state.roomInvites
        .filter((x) => x.id !== String(id));
      if (state.roomInvites.length !== before) persist();
      return state.roomInvites.length !== before;
    },
    listRoomInvites() {
      return clone(state.roomInvites.slice().sort((a, b) =>
        a.createdAt - b.createdAt ||
        String(a.id).localeCompare(String(b.id))));
    },
    pruneRoomInvites(nowMs, deleteBeforeMs) {
      const now = Number(nowMs) || Date.now();
      let expired = 0;
      for (const inv of state.roomInvites) {
        if (inv.status === "pending" && inv.expiresAt < now) {
          inv.status = "expired"; expired++;
        }
      }
      const before = state.roomInvites.length;
      if (deleteBeforeMs) {
        state.roomInvites = state.roomInvites
          .filter((i) => i.createdAt >= Number(deleteBeforeMs));
      }
      const deleted = before - state.roomInvites.length;
      if (expired || deleted) persist();
      return { expired, deleted };
    },
    health() { return { ok: true, backend: this.backend }; },
    close() {},
  };
}

/* ---------------- getDb singleton ---------------- */
/**
 * getDb(options?) -> store (singleton; later calls return the same store
 * regardless of options — call resetDb() first to reconfigure, e.g. tests).
 * options: { dataDir, backend: "sqlite"|"json"|"memory", databaseUrl }
 * Env: DATA_DIR, HK_DB_BACKEND, DATABASE_URL.
 */
function getDb(options) {
  if (singleton) return singleton;
  const opts = options || {};
  const databaseUrl = opts.databaseUrl !== undefined
    ? opts.databaseUrl : process.env.DATABASE_URL;
  /* ninefix69-C: ignore (loudly), never throw — see header. No data
     has ever lived in Postgres, so this cannot split accounts. */
  const ignoredDatabaseUrl =
    typeof databaseUrl === "string" && databaseUrl.trim() !== "";
  if (ignoredDatabaseUrl) warnIgnoredDatabaseUrl();
  const finish = (store) => {
    store.ignoredDatabaseUrl = ignoredDatabaseUrl;
    singleton = store;
    return singleton;
  };

  const backend = opts.backend || process.env.HK_DB_BACKEND || null;
  const dataDir = opts.dataDir || process.env.DATA_DIR ||
    path.join(process.cwd(), "data");

  if (backend === "memory" || dataDir === ":memory:") {
    /* Prefer real SQLite in-memory when available (same code path as prod);
       fall back to the JSON store held in RAM. */
    if (backend !== "json") {
      try { return finish(sqliteStore(openSqlite(":memory:"), ":memory:")); }
      catch (_) { /* fall through */ }
    }
    return finish(jsonStore(null));
  }

  try {
    fs.mkdirSync(dataDir, { recursive: true });
  } catch (err) {
    /* ninefix69-C: name the real cause (disk not mounted at DATA_DIR,
       read-only mount, DATA_DIR is a file) instead of a bare EACCES.
       Still throws: an ephemeral fallback dir would split/lose data. */
    throw dbError(err.code || "DB_OPEN",
      "cannot create DATA_DIR " + dataDir + " (" +
      (err.code || "error") + "): check the persistent disk is mounted " +
      "there and writable. Refusing to fall back to an ephemeral " +
      "directory — accounts created there would vanish on redeploy " +
      "and diverge from the real store.");
  }
  if (backend !== "json") {
    const file = path.join(dataDir, "hk-werewolf.sqlite");
    try {
      return finish(sqliteStore(openSqlite(file), file));
    } catch (err) {
      if (backend === "sqlite") throw err; /* explicitly requested: be loud */
      /* ninefix66-C: only fall back to JSON when node:sqlite itself
         is unavailable. A corrupt/unreadable existing SQLite file
         silently switching to an empty db.json split every account
         across two stores — fail loudly instead. */
      const moduleMissing = err &&
        (err.code === "ERR_UNKNOWN_BUILTIN_MODULE" ||
         err.code === "MODULE_NOT_FOUND");
      if (!moduleMissing && fs.existsSync(file)) throw err;
      if (!moduleMissing && !fs.existsSync(file) &&
          !/no such module|cannot find/i.test(String(err.message))) {
        throw err;
      }
    }
  }
  return finish(jsonStore(path.join(dataDir, "db.json")));
}

/** Health check that never throws (for Group A's /health). */
function dbHealth(options) {
  try {
    const db = getDb(options);
    return Object.assign(db.health(),
      { ignoredDatabaseUrl: !!db.ignoredDatabaseUrl });
  } catch (err) {
    return {
      ok: false,
      backend: "unknown",
      error: err.message,
      code: err.code || "DB_ERROR",
    };
  }
}

/** Close and forget the singleton (tests / reconfiguration). */
function resetDb() {
  if (singleton) { try { singleton.close(); } catch (_) {} }
  singleton = null;
}

module.exports = { getDb, dbHealth, resetDb,
  seasonOf, currentSeason, tierFor };
