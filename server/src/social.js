"use strict";
/* Friends + guilds HTTP router (batch 4B).
 *
 * Mounted by index.js like auth/oauth/iap:
 *   createSocialRouter(ctx) -> async (req,res,url)=>bool handled
 *   ctx = { config, sendJson, readBody, db }
 *
 * Identity: existing auth Bearer JWT (auth.js authenticate). Social
 * writes require a registered (non-guest) account: guest ids/names are
 * throwaway and share default names, so they cannot hold friendships
 * or guild seats (403 guest_not_allowed; frontend says 登入註冊帳號).
 * Public player shape is {id, name} only — email/provider/passHash
 * are never returned. Invite target = player ID (u_…) or exact
 * display name; a shared display name returns 409 ambiguous_name
 * with {id,name} candidates so the client can re-send by ID.
 *
 * Endpoints:
 *   GET    /api/friends                       auth
 *          -> {me, friends[], incoming[], outgoing[]}
 *   POST   /api/friends/requests {target}     auth
 *          (reverse pending auto-accepts: both sides asked)
 *   POST   /api/friends/requests/:id/accept   auth (addressee only)
 *   POST   /api/friends/requests/:id/decline  auth (addressee only)
 *   DELETE /api/friends/requests/:id          auth (requester cancel)
 *   DELETE /api/friends/:userId               auth (remove friend)
 *   GET    /api/guilds?q=&limit=              public list/search;
 *          with auth also returns mine (guild + my role) or null
 *   POST   /api/guilds {name}                 auth, name 2-16 chars,
 *          unique (case-insensitive), one guild per user
 *   GET    /api/guilds/:id                    public, + members[]
 *   POST   /api/guilds/:id/join               auth, one guild per user
 *   POST   /api/guilds/:id/leave              auth; owner with members
 *          must transfer or dissolve first (409), owner alone leaving
 *          dissolves the guild
 *   POST   /api/guilds/:id/transfer {targetId} auth, owner only,
 *          target must already be a member
 *   DELETE /api/guilds/:id                    auth, owner only (解散)
 *
 * Write rate limit: config.socialRateLimitPerMin (default 30) per
 * user, sliding 60s window, in-memory (single instance, like the
 * report/login limiters). 429 {error:"rate_limited",retryAfterSec}.
 */
const { authenticate } = require("./auth");

const GUILD_NAME_MIN = 2;
const GUILD_NAME_MAX = 16;

function createSocialRouter(ctx) {
  const context = ctx || {};
  const config = context.config || {};
  const db = context.db || null;
  const sendJson = context.sendJson;
  const readBody = context.readBody;
  const limitPerMin = Number(config.socialRateLimitPerMin) > 0
    ? Math.floor(Number(config.socialRateLimitPerMin)) : 30;
  const writeHits = new Map(); // userId -> [timestamps]

  function fail(res, status, code, message, extra) {
    sendJson(res, status, Object.assign({ error: code, message }, extra || {}));
  }
  function rateLimited(userId) {
    const now = Date.now();
    const cutoff = now - 60000;
    const list = (writeHits.get(userId) || []).filter((t) => t > cutoff);
    if (list.length >= limitPerMin) {
      writeHits.set(userId, list);
      return Math.max(1, Math.ceil((list[0] + 60000 - now) / 1000));
    }
    list.push(now);
    writeHits.set(userId, list);
    if (writeHits.size > 10000) {
      for (const [k, v] of writeHits) {
        const kept = v.filter((t) => t > cutoff);
        if (kept.length) writeHits.set(k, kept); else writeHits.delete(k);
      }
    }
    return 0;
  }
  async function body(req) {
    const raw = await readBody(req, 16 * 1024);
    if (!raw || typeof raw !== "object" || raw._raw !== undefined) return null;
    return raw;
  }
  /* Returns registered user, or null after sending 401/403/429.
     opts.write applies the per-user write rate limit. */
  async function requireRegistered(req, res, opts) {
    const user = await authenticate(req, { db, config });
    if (!user) {
      fail(res, 401, "unauthorized", "login required");
      return null;
    }
    if (user.provider === "guest") {
      fail(res, 403, "guest_not_allowed",
        "registered account required for friends/guilds");
      return null;
    }
    if (opts && opts.write) {
      const retry = rateLimited(user.id);
      if (retry) {
        res.setHeader("Retry-After", String(retry));
        fail(res, 429, "rate_limited", "too many requests, try again later",
          { retryAfterSec: retry });
        return null;
      }
    }
    return user;
  }
  const pub = (u) => ({ id: u.id, name: u.name || "玩家" });
  const dec = (v) => { try { return decodeURIComponent(v); }
    catch (e) { return String(v); } };
  const guildPub = (g) => ({
    id: g.id, name: g.name, memberCount: g.memberCount,
    owner: { id: g.ownerId, name: g.ownerName }, createdAt: g.createdAt,
  });
  function myGuild(user) {
    if (!user || user.provider === "guest") return null;
    const m = db.getGuildMembership(user.id);
    if (!m) return null;
    const g = db.getGuildById(m.guildId);
    if (!g) return null;
    return Object.assign(guildPub(g), { myRole: m.role });
  }

  async function handleFriends(req, res, url, method) {
    if (method === "GET" && url.pathname === "/api/friends") {
      const user = await requireRegistered(req, res);
      if (!user) return;
      const rows = db.listFriendships(user.id);
      const friends = [], incoming = [], outgoing = [];
      for (const r of rows) {
        if (r.status === "accepted") {
          friends.push({ id: r.other.id, name: r.other.name,
            since: r.updatedAt });
        } else if (r.direction === "incoming") {
          incoming.push({ requestId: r.id, from: r.other,
            createdAt: r.createdAt });
        } else {
          outgoing.push({ requestId: r.id, to: r.other,
            createdAt: r.createdAt });
        }
      }
      sendJson(res, 200, { ok: true, me: pub(user),
        friends, incoming, outgoing });
      return;
    }
    if (method === "POST" && url.pathname === "/api/friends/requests") {
      const user = await requireRegistered(req, res, { write: true });
      if (!user) return;
      const b = await body(req);
      if (!b) return fail(res, 400, "bad_json", "invalid JSON body");
      const target = String(b.targetId || b.target || b.name || "")
        .trim().slice(0, 64);
      if (!target) {
        return fail(res, 400, "target_required",
          "player name or ID required");
      }
      if (target === user.id || target === (user.name || "")) {
        /* Name match alone is not proof of self when names collide;
           only treat as self if no other registered user has it. */
        if (target === user.id ||
            db.findRegisteredUsersByName(target)
              .every((u) => u.id === user.id)) {
          return fail(res, 400, "cannot_add_self",
            "cannot add yourself as a friend");
        }
      }
      let other = null;
      const byId = db.getUserById(target);
      if (byId && byId.provider !== "guest") {
        other = byId;
      } else {
        const matches = db.findRegisteredUsersByName(target)
          .filter((u) => u.id !== user.id);
        if (!matches.length) {
          return fail(res, 404, "user_not_found",
            "no registered player with that name or ID");
        }
        if (matches.length > 1) {
          return fail(res, 409, "ambiguous_name",
            "multiple players share that name; invite by player ID",
            { candidates: matches });
        }
        other = db.getUserById(matches[0].id);
      }
      if (!other) {
        return fail(res, 404, "user_not_found",
          "no registered player with that name or ID");
      }
      if (other.id === user.id) {
        return fail(res, 400, "cannot_add_self",
          "cannot add yourself as a friend");
      }
      const existing = db.getFriendshipBetween(user.id, other.id);
      if (existing) {
        if (existing.status === "accepted") {
          return fail(res, 409, "already_friends", "already friends");
        }
        if (existing.requesterId === user.id) {
          return fail(res, 409, "request_pending",
            "friend request already sent");
        }
        /* They already asked us: asking back accepts. */
        db.setFriendshipStatus(existing.id, "accepted");
        sendJson(res, 200, { ok: true, status: "accepted",
          friend: pub(other) });
        return;
      }
      try {
        const rec = db.createFriendship(user.id, other.id);
        sendJson(res, 201, { ok: true, status: "pending",
          requestId: rec.id, to: pub(other) });
      } catch (err) {
        if (err.code === "FRIENDSHIP_EXISTS") {
          return fail(res, 409, "request_pending",
            "friend request already exists");
        }
        throw err;
      }
      return;
    }
    const reqAction = /^\/api\/friends\/requests\/([^/]+)\/(accept|decline)$/
      .exec(url.pathname);
    if (method === "POST" && reqAction) {
      const user = await requireRegistered(req, res, { write: true });
      if (!user) return;
      const rec = db.getFriendshipById(dec(reqAction[1]));
      if (!rec || rec.status !== "pending" ||
          rec.addresseeId !== user.id) {
        return fail(res, 404, "request_not_found",
          "no such pending friend request");
      }
      if (reqAction[2] === "accept") {
        db.setFriendshipStatus(rec.id, "accepted");
        const from = db.getUserById(rec.requesterId);
        sendJson(res, 200, { ok: true, status: "accepted",
          friend: from ? pub(from) : { id: rec.requesterId, name: "玩家" } });
      } else {
        db.deleteFriendship(rec.id);
        sendJson(res, 200, { ok: true, status: "declined" });
      }
      return;
    }
    const reqDelete = /^\/api\/friends\/requests\/([^/]+)$/
      .exec(url.pathname);
    if (method === "DELETE" && reqDelete) {
      const user = await requireRegistered(req, res, { write: true });
      if (!user) return;
      const rec = db.getFriendshipById(dec(reqDelete[1]));
      if (!rec || rec.status !== "pending" ||
          rec.requesterId !== user.id) {
        return fail(res, 404, "request_not_found",
          "no such outgoing friend request");
      }
      db.deleteFriendship(rec.id);
      sendJson(res, 200, { ok: true, status: "cancelled" });
      return;
    }
    const friendDelete = /^\/api\/friends\/([^/]+)$/.exec(url.pathname);
    if (method === "DELETE" && friendDelete) {
      const user = await requireRegistered(req, res, { write: true });
      if (!user) return;
      const otherId = dec(friendDelete[1]);
      const rec = db.getFriendshipBetween(user.id, otherId);
      if (!rec || rec.status !== "accepted") {
        return fail(res, 404, "friend_not_found", "not friends");
      }
      db.deleteFriendship(rec.id);
      sendJson(res, 200, { ok: true, removed: otherId });
      return;
    }
    fail(res, 404, "not_found", "not found");
  }

  async function handleGuilds(req, res, url, method) {
    if (method === "GET" && url.pathname === "/api/guilds") {
      const user = await authenticate(req, { db, config });
      const guilds = db.listGuilds(url.searchParams.get("q") || "",
        url.searchParams.get("limit")).map(guildPub);
      sendJson(res, 200, { ok: true, guilds, mine: myGuild(user),
        me: user && user.provider !== "guest" ? pub(user) : null });
      return;
    }
    if (method === "POST" && url.pathname === "/api/guilds") {
      const user = await requireRegistered(req, res, { write: true });
      if (!user) return;
      const b = await body(req);
      if (!b) return fail(res, 400, "bad_json", "invalid JSON body");
      const name = String(b.name || "")
        .replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
      if ([...name].length < GUILD_NAME_MIN || [...name].length > GUILD_NAME_MAX) {
        return fail(res, 400, "invalid_guild_name",
          "guild name must be " + GUILD_NAME_MIN + "-" +
          GUILD_NAME_MAX + " characters");
      }
      if (db.getGuildMembership(user.id)) {
        return fail(res, 409, "already_in_guild",
          "leave your current guild first (one guild per player)");
      }
      try {
        const g = db.createGuild(user.id, name);
        sendJson(res, 201, { ok: true,
          guild: Object.assign(guildPub(g), { myRole: "owner" }) });
      } catch (err) {
        if (err.code === "GUILD_NAME_TAKEN") {
          return fail(res, 409, "guild_name_taken",
            "guild name already taken");
        }
        if (err.code === "ALREADY_IN_GUILD") {
          return fail(res, 409, "already_in_guild",
            "leave your current guild first (one guild per player)");
        }
        throw err;
      }
      return;
    }
    const guildMatch = /^\/api\/guilds\/([^/]+)(?:\/(join|leave|transfer))?$/
      .exec(url.pathname);
    if (!guildMatch) return fail(res, 404, "not_found", "not found");
    const guildId = dec(guildMatch[1]);
    const action = guildMatch[2] || null;

    if (method === "GET" && !action) {
      const g = db.getGuildById(guildId);
      if (!g) return fail(res, 404, "guild_not_found", "guild not found");
      const user = await authenticate(req, { db, config });
      const mine = myGuild(user);
      sendJson(res, 200, { ok: true,
        me: user && user.provider !== "guest" ? pub(user) : null,
        guild: Object.assign(guildPub(g),
          { myRole: mine && mine.id === g.id ? mine.myRole : null }),
        members: db.listGuildMembers(g.id).map((m) => ({
          id: m.userId, name: m.name, role: m.role,
          joinedAt: m.joinedAt })) });
      return;
    }
    if (method === "POST" && action === "join") {
      const user = await requireRegistered(req, res, { write: true });
      if (!user) return;
      const g = db.getGuildById(guildId);
      if (!g) return fail(res, 404, "guild_not_found", "guild not found");
      if (db.getGuildMembership(user.id)) {
        return fail(res, 409, "already_in_guild",
          "leave your current guild first (one guild per player)");
      }
      try {
        db.addGuildMember(g.id, user.id, "member");
      } catch (err) {
        if (err.code === "ALREADY_IN_GUILD") {
          return fail(res, 409, "already_in_guild",
            "leave your current guild first (one guild per player)");
        }
        throw err;
      }
      sendJson(res, 200, { ok: true,
        guild: Object.assign(guildPub(db.getGuildById(g.id)),
          { myRole: "member" }) });
      return;
    }
    if (method === "POST" && action === "leave") {
      const user = await requireRegistered(req, res, { write: true });
      if (!user) return;
      const m = db.getGuildMembership(user.id);
      if (!m || m.guildId !== guildId) {
        return fail(res, 404, "not_in_guild", "you are not in this guild");
      }
      if (m.role === "owner") {
        const members = db.listGuildMembers(guildId);
        if (members.length > 1) {
          return fail(res, 409, "owner_must_transfer_or_dissolve",
            "guild owner must transfer ownership or dissolve the guild");
        }
        db.deleteGuild(guildId);
        sendJson(res, 200, { ok: true, left: guildId, dissolved: true });
        return;
      }
      db.removeGuildMember(guildId, user.id);
      sendJson(res, 200, { ok: true, left: guildId, dissolved: false });
      return;
    }
    if (method === "POST" && action === "transfer") {
      const user = await requireRegistered(req, res, { write: true });
      if (!user) return;
      const g = db.getGuildById(guildId);
      if (!g) return fail(res, 404, "guild_not_found", "guild not found");
      if (g.ownerId !== user.id) {
        return fail(res, 403, "owner_only", "only the guild owner can transfer");
      }
      const b = await body(req);
      if (!b) return fail(res, 400, "bad_json", "invalid JSON body");
      const targetId = String(b.targetId || "").trim();
      if (!targetId || targetId === user.id) {
        return fail(res, 400, "bad_target", "choose another member");
      }
      const member = db.listGuildMembers(guildId)
        .find((m) => m.userId === targetId);
      if (!member) {
        return fail(res, 404, "member_not_found",
          "target is not a member of this guild");
      }
      const updated = db.transferGuild(guildId, user.id, targetId);
      sendJson(res, 200, { ok: true,
        guild: Object.assign(guildPub(updated), { myRole: "member" }) });
      return;
    }
    if (method === "DELETE" && !action) {
      const user = await requireRegistered(req, res, { write: true });
      if (!user) return;
      const g = db.getGuildById(guildId);
      if (!g) return fail(res, 404, "guild_not_found", "guild not found");
      if (g.ownerId !== user.id) {
        return fail(res, 403, "owner_only",
          "only the guild owner can dissolve the guild");
      }
      db.deleteGuild(guildId);
      sendJson(res, 200, { ok: true, dissolved: guildId });
      return;
    }
    fail(res, 405, "method_not_allowed", "method not allowed");
  }

  return async function socialRouter(req, res, url) {
    const pathname = url && url.pathname;
    if (!pathname || (!pathname.startsWith("/api/friends") &&
        !pathname.startsWith("/api/guilds"))) {
      return false;
    }
    if (!db || typeof db.listFriendships !== "function") {
      fail(res, 503, "social_unavailable", "social service unavailable");
      return true;
    }
    const method = String(req.method || "GET").toUpperCase();
    try {
      if (pathname.startsWith("/api/friends")) {
        await handleFriends(req, res, url, method);
      } else {
        await handleGuilds(req, res, url, method);
      }
    } catch (err) {
      console.error("[social] unhandled error:", err.message);
      if (!res.headersSent) fail(res, 500, "server_error", "internal server error");
    }
    return true;
  };
}

module.exports = { createSocialRouter, GUILD_NAME_MIN, GUILD_NAME_MAX };
