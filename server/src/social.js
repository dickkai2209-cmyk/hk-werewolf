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
 *          -> {me, friends[] (with verified presence: online/status
 *             online|in_room|gaming|offline, board, roomCode when in a
 *             lobby), incoming[], outgoing[], roomInvites}
 *   POST   /api/friends/:userId/room-invite {code}  auth, accepted
 *          friends only; inviter must hold a seat in that room;
 *          invite expires (default 5 min), pushed over WS if online
 *   GET    /api/friends/room-invites          auth -> {incoming,outgoing}
 *   POST   /api/friends/room-invites/:id/accept   auth -> {joinPath,code,board}
 *   POST   /api/friends/room-invites/:id/decline  auth
 *   POST   /api/friends/requests {target}     auth
 *          (reverse pending auto-accepts: both sides asked)
 *   POST   /api/friends/requests/:id/accept   auth (addressee only)
 *   POST   /api/friends/requests/:id/decline  auth (addressee only)
 *   DELETE /api/friends/requests/:id          auth (requester cancel)
 *   DELETE /api/friends/:userId               auth (remove friend)
 *   GET    /api/guilds?q=&limit=              public list/search
 *          (description + joinApproval public, announcement never);
 *          with auth also mine (+announcement, member-only) and
 *          myApplications[] (pending)
 *   POST   /api/guilds {name,description?,announcement?,joinApproval?}
 *          auth, name 2-16 chars, unique (case-insensitive),
 *          one guild per user
 *   GET    /api/guilds/:id                    public, + members[];
 *          announcement only when caller is a member
 *   PATCH  /api/guilds/:id {description?,announcement?,joinApproval?}
 *          auth, owner only
 *   POST   /api/guilds/:id/join {message?}    auth, one guild per
 *          user; joinApproval guilds -> 202 pending application
 *   GET    /api/guilds/:id/applications       auth, owner only (pending)
 *   POST   /api/guilds/:id/applications/:appId/approve  owner only
 *   POST   /api/guilds/:id/applications/:appId/reject   owner only
 *   DELETE /api/guilds/:id/applications/:appId          applicant cancel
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
const GUILD_DESC_MAX = 120;
const GUILD_ANNOUNCE_MAX = 300;
const GUILD_APPLY_MSG_MAX = 100;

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
  /* description + joinApproval are public (search); announcement is
     member-only and only included when opts.announcement is set by a
     caller that verified membership. Email never appears anywhere. */
  const guildPub = (g, opts) => {
    const out = {
      id: g.id, name: g.name, memberCount: g.memberCount,
      owner: { id: g.ownerId, name: g.ownerName }, createdAt: g.createdAt,
      description: g.description || "",
      joinApproval: !!g.joinApproval,
    };
    if (opts && opts.announcement) out.announcement = g.announcement || "";
    return out;
  };
  const applicationPub = (a) => ({
    id: a.id, guildId: a.guildId, guildName: a.guildName || null,
    user: { id: a.userId, name: a.userName }, status: a.status,
    message: a.message || "", createdAt: a.createdAt,
  });
  function cleanText(v, max) {
    if (typeof v !== "string") return null;
    const text = v.replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ").trim();
    return [...text].length <= max ? text : null;
  }
  /* Validate optional guild profile fields; returns {patch} or
     {errorField}. Only fields present in body are patched. */
  function guildProfilePatch(b) {
    const patch = {};
    if (b.description !== undefined) {
      const v = cleanText(b.description, GUILD_DESC_MAX);
      if (v === null) return { errorField: "description" };
      patch.description = v;
    }
    if (b.announcement !== undefined) {
      const v = cleanText(b.announcement, GUILD_ANNOUNCE_MAX);
      if (v === null) return { errorField: "announcement" };
      patch.announcement = v;
    }
    if (b.joinApproval !== undefined) {
      if (typeof b.joinApproval !== "boolean") {
        return { errorField: "joinApproval" };
      }
      patch.joinApproval = b.joinApproval;
    }
    return { patch };
  }
  function myGuild(user) {
    if (!user || user.provider === "guest") return null;
    const m = db.getGuildMembership(user.id);
    if (!m) return null;
    const g = db.getGuildById(m.guildId);
    if (!g) return null;
    return Object.assign(guildPub(g, { announcement: true }),
      { myRole: m.role });
  }

  async function handleFriends(req, res, url, method) {
    const rooms = context.rooms || null;
    if (method === "GET" && url.pathname === "/api/friends/room-invites") {
      const user = await requireRegistered(req, res);
      if (!user) return;
      if (!rooms) return fail(res, 503, "rooms_unavailable",
        "room invites unavailable");
      sendJson(res, 200, { ok: true,
        incoming: rooms.listRoomInvitesFor(user.id),
        outgoing: rooms.roomInvitesFrom(user.id) });
      return;
    }
    const inviteAction = /^\/api\/friends\/room-invites\/([^/]+)\/(accept|decline)$/
      .exec(url.pathname);
    if (method === "POST" && inviteAction) {
      const user = await requireRegistered(req, res, { write: true });
      if (!user) return;
      if (!rooms) return fail(res, 503, "rooms_unavailable",
        "room invites unavailable");
      const inviteId = dec(inviteAction[1]);
      const accept = inviteAction[2] === "accept";
      if (accept) {
        /* Room must still be joinable before marking accepted. */
        const pending = rooms.listRoomInvitesFor(user.id)
          .find((i) => i.inviteId === inviteId);
        if (!pending) {
          const any = [...rooms.roomInvites.values()]
            .find((i) => i.id === inviteId && i.toId === user.id);
          if (any && any.status === "expired") {
            return fail(res, 410, "invite_expired",
              "room invite has expired");
          }
          return fail(res, 404, "invite_not_found",
            "no such pending room invite");
        }
        const room = rooms.rooms.get(pending.code);
        if (!room) return fail(res, 410, "room_gone",
          "that room no longer exists");
        if (room.started) return fail(res, 409, "game_started",
          "that game has already started");
        if (room.players.length >= room.size) {
          return fail(res, 409, "room_full", "that room is full");
        }
      }
      const r = rooms.respondRoomInvite(inviteId, user.id, accept, user.name);
      if (r.error === "invite_expired") {
        return fail(res, 410, "invite_expired", "room invite has expired");
      }
      if (r.error) return fail(res, 404, "invite_not_found",
        "no such pending room invite");
      sendJson(res, 200, { ok: true,
        status: accept ? "accepted" : "declined",
        invite: rooms.roomInviteView(r.invite),
        joinPath: accept ? rooms.roomInviteView(r.invite).joinPath : null });
      return;
    }
    const roomInviteCreate = /^\/api\/friends\/([^/]+)\/room-invite$/
      .exec(url.pathname);
    if (method === "POST" && roomInviteCreate) {
      const user = await requireRegistered(req, res, { write: true });
      if (!user) return;
      if (!rooms) return fail(res, 503, "rooms_unavailable",
        "room invites unavailable");
      const friendId = dec(roomInviteCreate[1]);
      const rel = db.getFriendshipBetween(user.id, friendId);
      if (!rel || rel.status !== "accepted") {
        return fail(res, 403, "not_friends",
          "room invites are for accepted friends only");
      }
      const b = await body(req);
      if (!b) return fail(res, 400, "bad_json", "invalid JSON body");
      const code = String(b.code || "").trim().toUpperCase();
      if (!/^[A-Z2-9]{6}$/.test(code)) {
        return fail(res, 400, "bad_room_code",
          "a 6-character real-room code is required");
      }
      const room = rooms.rooms.get(code);
      if (!room) return fail(res, 404, "room_not_found", "room not found");
      if (room.started) return fail(res, 409, "game_started",
        "that game has already started");
      if (room.players.length >= room.size) {
        return fail(res, 409, "room_full", "that room is full");
      }
      if (!room.players.some((pl) => !pl.isBot && pl.userId === user.id)) {
        return fail(res, 403, "not_in_room",
          "join or create the room first, then invite your friend");
      }
      if (room.players.some((pl) => !pl.isBot && pl.userId === friendId)) {
        return fail(res, 409, "already_in_room",
          "your friend is already in that room");
      }
      const friend = db.getUserById(friendId);
      const inv = rooms.createRoomInvite({
        fromId: user.id, fromName: user.name, toId: friendId,
        toName: friend ? friend.name : null, code: room.code,
        board: room.board, size: room.size,
        humans: room.players.filter((pl) => !pl.isBot).length });
      const presence = rooms.presenceByUserId();
      sendJson(res, 201, { ok: true, invite: rooms.roomInviteView(inv),
        delivered: presence.has(friendId) });
      return;
    }
    if (method === "GET" && url.pathname === "/api/friends") {
      const user = await requireRegistered(req, res);
      if (!user) return;
      const rows = db.listFriendships(user.id);
      /* Verified presence only (rooms.presenceByUserId): an account
         with no live WS seat/presence is offline, never guessed. */
      const presence = rooms && typeof rooms.presenceByUserId === "function"
        ? rooms.presenceByUserId() : null;
      const friends = [], incoming = [], outgoing = [];
      for (const r of rows) {
        if (r.status === "accepted") {
          const pr = presence ? presence.get(r.other.id) : null;
          friends.push({ id: r.other.id, name: r.other.name,
            since: r.updatedAt,
            online: presence ? !!pr : null,
            status: presence ? (pr ? pr.status : "offline") : "unknown",
            board: pr ? (pr.board || null) : null,
            size: pr ? (pr.size || null) : null,
            roomCode: pr ? (pr.roomCode || null) : null,
            humans: pr ? (pr.humans || null) : null });
        } else if (r.direction === "incoming") {
          incoming.push({ requestId: r.id, from: r.other,
            createdAt: r.createdAt });
        } else {
          outgoing.push({ requestId: r.id, to: r.other,
            createdAt: r.createdAt });
        }
      }
      sendJson(res, 200, { ok: true, me: pub(user),
        friends, incoming, outgoing,
        roomInvites: rooms ? {
          incoming: rooms.listRoomInvitesFor(user.id),
          outgoing: rooms.roomInvitesFrom(user.id),
        } : { incoming: [], outgoing: [] } });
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
        url.searchParams.get("limit")).map((g) => guildPub(g));
      const registered = user && user.provider !== "guest";
      sendJson(res, 200, { ok: true, guilds, mine: myGuild(user),
        me: registered ? pub(user) : null,
        myApplications: registered &&
            typeof db.listGuildApplicationsForUser === "function"
          ? db.listGuildApplicationsForUser(user.id, "pending")
              .map(applicationPub)
          : [] });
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
      const profile = guildProfilePatch(b);
      if (profile.errorField) {
        return fail(res, 400, "invalid_guild_profile",
          "invalid guild profile field", { field: profile.errorField });
      }
      if (db.getGuildMembership(user.id)) {
        return fail(res, 409, "already_in_guild",
          "leave your current guild first (one guild per player)");
      }
      try {
        const g = db.createGuild(user.id, name, profile.patch);
        sendJson(res, 201, { ok: true,
          guild: Object.assign(guildPub(g, { announcement: true }),
            { myRole: "owner" }) });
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
    const appAction = /^\/api\/guilds\/([^/]+)\/applications\/([^/]+)(?:\/(approve|reject))?$/
      .exec(url.pathname);
    if (appAction && (method === "POST" || method === "DELETE")) {
      const user = await requireRegistered(req, res, { write: true });
      if (!user) return;
      const gid = dec(appAction[1]);
      const appId = dec(appAction[2]);
      const act = appAction[3] || null;
      const g = db.getGuildById(gid);
      if (!g) return fail(res, 404, "guild_not_found", "guild not found");
      const app = typeof db.getGuildApplication === "function"
        ? db.getGuildApplication(appId) : null;
      if (!app || app.guildId !== gid || app.status !== "pending") {
        return fail(res, 404, "application_not_found",
          "no such pending guild application");
      }
      if (method === "DELETE" && !act) {
        if (app.userId !== user.id) {
          return fail(res, 403, "applicant_only",
            "only the applicant can cancel this application");
        }
        db.setGuildApplicationStatus(app.id, "cancelled", user.id);
        sendJson(res, 200, { ok: true, status: "cancelled",
          application: applicationPub(db.getGuildApplication(app.id)) });
        return;
      }
      if (method !== "POST" || !act) {
        return fail(res, 405, "method_not_allowed", "method not allowed");
      }
      if (g.ownerId !== user.id) {
        return fail(res, 403, "owner_only",
          "only the guild owner can review applications");
      }
      if (act === "reject") {
        db.setGuildApplicationStatus(app.id, "rejected", user.id);
        sendJson(res, 200, { ok: true, status: "rejected",
          application: applicationPub(db.getGuildApplication(app.id)) });
        return;
      }
      /* approve: applicant must still be guildless (一人一會). If they
         joined elsewhere meanwhile the application stays pending so
         the owner can reject it explicitly. */
      if (db.getGuildMembership(app.userId)) {
        return fail(res, 409, "already_in_guild",
          "applicant already joined another guild");
      }
      try {
        db.addGuildMember(gid, app.userId, "member");
      } catch (err) {
        if (err.code === "ALREADY_IN_GUILD") {
          return fail(res, 409, "already_in_guild",
            "applicant already joined another guild");
        }
        throw err;
      }
      db.setGuildApplicationStatus(app.id, "approved", user.id);
      sendJson(res, 200, { ok: true, status: "approved",
        application: applicationPub(db.getGuildApplication(app.id)),
        guild: guildPub(db.getGuildById(gid), { announcement: true }) });
      return;
    }
    const guildMatch = /^\/api\/guilds\/([^/]+)(?:\/(join|leave|transfer|applications))?$/
      .exec(url.pathname);
    if (!guildMatch) return fail(res, 404, "not_found", "not found");
    const guildId = dec(guildMatch[1]);
    const action = guildMatch[2] || null;

    if (method === "GET" && !action) {
      const g = db.getGuildById(guildId);
      if (!g) return fail(res, 404, "guild_not_found", "guild not found");
      const user = await authenticate(req, { db, config });
      const mine = myGuild(user);
      const isMember = !!(mine && mine.id === g.id);
      const registered = user && user.provider !== "guest";
      const myApp = registered &&
          typeof db.listGuildApplicationsForUser === "function"
        ? db.listGuildApplicationsForUser(user.id, "pending")
            .find((a) => a.guildId === g.id)
        : null;
      sendJson(res, 200, { ok: true,
        me: registered ? pub(user) : null,
        guild: Object.assign(
          guildPub(g, { announcement: isMember }),
          { myRole: isMember ? mine.myRole : null }),
        myApplication: myApp ? applicationPub(myApp) : null,
        members: db.listGuildMembers(g.id).map((m) => ({
          id: m.userId, name: m.name, role: m.role,
          joinedAt: m.joinedAt })) });
      return;
    }
    if (method === "PATCH" && !action) {
      const user = await requireRegistered(req, res, { write: true });
      if (!user) return;
      const g = db.getGuildById(guildId);
      if (!g) return fail(res, 404, "guild_not_found", "guild not found");
      if (g.ownerId !== user.id) {
        return fail(res, 403, "owner_only",
          "only the guild owner can edit the guild profile");
      }
      const b = await body(req);
      if (!b) return fail(res, 400, "bad_json", "invalid JSON body");
      const profile = guildProfilePatch(b);
      if (profile.errorField) {
        return fail(res, 400, "invalid_guild_profile",
          "invalid guild profile field", { field: profile.errorField });
      }
      if (!Object.keys(profile.patch).length) {
        return fail(res, 400, "nothing_to_update",
          "provide description, announcement or joinApproval");
      }
      const updated = db.updateGuild(guildId, profile.patch);
      sendJson(res, 200, { ok: true,
        guild: Object.assign(guildPub(updated, { announcement: true }),
          { myRole: "owner" }) });
      return;
    }
    if (method === "GET" && action === "applications") {
      const user = await requireRegistered(req, res);
      if (!user) return;
      const g = db.getGuildById(guildId);
      if (!g) return fail(res, 404, "guild_not_found", "guild not found");
      if (g.ownerId !== user.id) {
        return fail(res, 403, "owner_only",
          "only the guild owner can view applications");
      }
      sendJson(res, 200, { ok: true,
        applications: db.listGuildApplications(guildId, "pending")
          .map(applicationPub) });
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
      const b = await body(req);
      if (b === null) return fail(res, 400, "bad_json", "invalid JSON body");
      if (g.joinApproval) {
        const message = b.message === undefined ? ""
          : cleanText(b.message, GUILD_APPLY_MSG_MAX);
        if (message === null) {
          return fail(res, 400, "invalid_application_message",
            "application message too long", { field: "message" });
        }
        try {
          const app = db.createGuildApplication(g.id, user.id, message);
          sendJson(res, 202, { ok: true, status: "pending",
            application: applicationPub(app), guild: guildPub(g) });
        } catch (err) {
          if (err.code === "APPLICATION_PENDING") {
            return fail(res, 409, "application_pending",
              "your application is already pending review");
          }
          throw err;
        }
        return;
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
      sendJson(res, 200, { ok: true, status: "joined",
        guild: Object.assign(
          guildPub(db.getGuildById(g.id), { announcement: true }),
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
