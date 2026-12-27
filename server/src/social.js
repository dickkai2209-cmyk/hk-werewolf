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
 *   POST   /api/friends/:userId/room-invite {code,password?}  auth,
 *          accepted friends only; inviter must hold a seat in that
 *          room; invite expires (default 5 min), pushed over WS if
 *          online. Batch 6C password rooms: inviter must supply the
 *          room's 4-digit password (verified against the room hash,
 *          never stored in DB); it is held in-memory keyed by invite
 *          id and returned ONLY to the invitee on accept, so the
 *          client can autofill (sessionStorage hk-room-join-pw).
 *          Lists/pushes carry hasPassword only — never the password.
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
 *   PATCH  /api/guilds/:id {description?,announcement?,joinApproval?,
 *          announcementPinned?,memberLimit?}  auth, owner only
 *          (batch 6C: pin the member-only announcement; memberLimit
 *          0 = no limit, else 2..200 and not below current count,
 *          enforced on join + application approve -> 409 guild_full).
 *          Guild application create/decide + free join push a WS
 *          event to the owner/applicant's verified presence when
 *          they have a live presence connection (batch 6C); the
 *          HTTP response reports notified count, and clients also
 *          poll as fallback when nobody is connected.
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
 * Friends reads (GET /api/friends + /api/friends/room-invites)
 * share a separate 120/min/user read pool (ninefix94-C); public
 * guild reads share 120/min/IP (ninefix87-C); the owner-only
 * applications read has its own 120/min/user pool (ninefix96-C);
 * myApplications is capped at 500 rows in db.js (ninefix97-C,
 * same cap as the owner list; the frontend slices to 100);
 * friends/incoming/outgoing are capped at 200 rows per category
 * in db.js (ninefix98-C, exactly the friends.html slice); guild
 * detail members are capped at 200 rows in db.js (ninefix99-C,
 * exactly the guild.html slice; transfer uses a userId-scoped
 * lookup so members past the cap stay transferable).
 */
const crypto = require("crypto");
const net = require("net");
const { authenticate } = require("./auth");

const GUILD_NAME_MIN = 2;
const GUILD_NAME_MAX = 16;
const GUILD_DESC_MAX = 120;
const GUILD_ANNOUNCE_MAX = 300;
const GUILD_APPLY_MSG_MAX = 100;
const GUILD_MEMBER_LIMIT_MIN = 2;
const GUILD_MEMBER_LIMIT_MAX = 200;

function createSocialRouter(ctx) {
  const context = ctx || {};
  const config = context.config || {};
  const db = context.db || null;
  const sendJson = context.sendJson;
  const readBody = context.readBody;
  const limitPerMin = Number(config.socialRateLimitPerMin) > 0
    ? Math.floor(Number(config.socialRateLimitPerMin)) : 30;
  const writeHits = new Map(); // userId -> [timestamps]
  /* ninefix87-C: the two public guild reads (GET /api/guilds and
     GET /api/guilds/:id) were the last unauthenticated reads with
     no bound at all — the write limiter above never applied to
     them. Every list call rescans/sorts all guilds (SQL: correlated
     member-count subquery per guild; JSON: getGuildById per guild)
     and rotating q defeats any cache; the detail call loads the
     guild + full member list. Probe: 200 rotating-q requests from
     one IP, no auth = 200 ok, 200 listGuilds scans, zero limited;
     200 detail requests likewise. The frontend fetches the list
     once per guild/ranking page open and once per search submit,
     so 120/min/IP — the ranking/queues/directory bound — is
     generous. Both reads share one budget. */
  const guildReadHits = new Map(); // ip -> [timestamps]
  function clientIp(req) {
    /* ninefix65-C pattern (auth.js): last XFF entry only, and only
       when trustProxy is on. */
    if (config.trustProxy && req.headers &&
        req.headers["x-forwarded-for"]) {
      const parts = String(req.headers["x-forwarded-for"])
        .split(",").map((s) => s.trim()).filter(Boolean);
      const last = parts[parts.length - 1] || "";
      if (net.isIP(last)) return last;
    }
    if (req.socket && req.socket.remoteAddress) {
      return req.socket.remoteAddress;
    }
    return "unknown";
  }
  /* Returns retry-after seconds, 0 = ok. Counts before any DB work. */
  function guildReadLimited(req) {
    const ip = clientIp(req);
    const now = Date.now();
    const cutoff = now - 60000;
    const list = (guildReadHits.get(ip) || [])
      .filter((t) => t > cutoff);
    if (list.length >= 120) {
      guildReadHits.set(ip, list);
      return Math.max(1, Math.ceil((list[0] + 60000 - now) / 1000));
    }
    list.push(now);
    guildReadHits.set(ip, list);
    if (guildReadHits.size > 10000) { // bound memory under attack
      for (const [k, v] of guildReadHits) {
        const kept = v.filter((t) => t > cutoff);
        if (kept.length) guildReadHits.set(k, kept);
        else guildReadHits.delete(k);
      }
    }
    return 0;
  }
  /* Sends 429 and returns true when the public guild-read budget
     for this IP is exhausted. */
  function guildReadGate(req, res) {
    const retry = guildReadLimited(req);
    if (!retry) return false;
    res.setHeader("Retry-After", String(retry));
    fail(res, 429, "rate_limited", "too many requests, try again later",
      { retryAfterSec: retry });
    return true;
  }
  /* ninefix94-C: the two authenticated friends reads (GET
     /api/friends and GET /api/friends/room-invites) had no bound
     at all — the write limiter never applied to them and 87C only
     covered the public guild reads. Each friends read rebuilds
     verified presence by scanning every room/player, the queue
     and every presence conn (rooms.presenceByUserId), then scans
     the whole stored-invite map twice more (incoming + outgoing,
     each with a prune pass); room-invites does the invite scans.
     The cost grows with how busy the server is, exactly when the
     event loop can least afford it. Probe (busy seed: 200 rooms
     x 12 connected players, 2000 presence conns, 5000 stored
     invites): 300 friends reads from ONE registered account =
     300 ok, 300 presence scans + 600 invite prunes, ~19.6s of
     sequential loopback time (~65ms CPU per tiny 154B reply);
     300 room-invites reads likewise ~10.1s, zero limited. The
     frontend polls friends every 30s (2/min) plus a refresh after
     friend actions, so 120/min/user — the save/guild-read
     standard — is generous. Both reads share one per-user pool,
     separate from the 30/min write pool so a read flood cannot
     block the player's own friend writes (or vice versa), and
     keyed by user id so a venue NAT is unaffected. Counted in
     requireRegistered after auth, before any DB/rooms scan, so
     401/403 floods never burn a real user's budget. */
  /* 120/min/user sliding-window read limiter factory; the returned
     function gives retry-after seconds, 0 = ok. */
  function makeUserReadLimiter() {
    const hits = new Map(); // userId -> [timestamps]
    return function userReadLimited(userId) {
      const now = Date.now();
      const cutoff = now - 60000;
      const list = (hits.get(userId) || []).filter((t) => t > cutoff);
      if (list.length >= 120) {
        hits.set(userId, list);
        return Math.max(1, Math.ceil((list[0] + 60000 - now) / 1000));
      }
      list.push(now);
      hits.set(userId, list);
      if (hits.size > 10000) { // bound memory under attack
        for (const [k, v] of hits) {
          const kept = v.filter((t) => t > cutoff);
          if (kept.length) hits.set(k, kept);
          else hits.delete(k);
        }
      }
      return 0;
    };
  }
  const friendReadLimited = makeUserReadLimiter();
  /* ninefix96-C: the owner-only applications read
     (GET /api/guilds/:id/applications) had no bound at all — the
     write limiter never applied to it, 87C covered only the public
     guild reads and 94C only the friends reads. It looks small
     with a handful of pending applications, but the db cap is
     LIMIT 500 and each application carries a 100-char message, so
     at the cap one read rebuilds and returns 500 joined rows.
     Probe (real server + real db, guild seeded with 500 pending
     applications): 300 owner reads = 300 ok, 276,918B per reply,
     83.1MB egress, ~50s sequential loopback, zero limited — a
     bigger reply than the 95C history read. The guild page
     refreshes applications every 30s (2/min) plus after owner
     actions, so 120/min/user in its own pool (separate from the
     friends-read and write pools, keyed by user id) is generous.
     Counted in requireRegistered after auth, before any DB work,
     so 401/403 floods never burn a real user's budget. */
  const appReadLimited = makeUserReadLimiter();
  /* Batch 6C: room passwords for pending friend invites, in-memory
     only (same lifetime as the invites themselves in rooms.js).
     inviteId -> {password, toId, expiresAt}. Never persisted, never
     listed; read once by the invitee on accept. */
  const invitePasswords = new Map();
  function pruneInvitePasswords() {
    const now = Date.now();
    for (const [id, rec] of invitePasswords) {
      if (now > rec.expiresAt) invitePasswords.delete(id);
    }
  }
  /* Push only to presence connections bound to the verified account
     (pr.userId from a valid auth JWT). rooms.notifyUser also matches
     a merely claimed playerId, which would leak guild applications
     to an impersonator — so send directly to verified conns. */
  function notify(userId, ev) {
    const rooms = context.rooms || null;
    if (!rooms || !rooms.presence || !userId) return 0;
    let sent = 0;
    for (const [conn, pr] of rooms.presence) {
      if (pr && pr.userId === String(userId)) {
        try { conn.send(ev); sent++; } catch (e) {}
      }
    }
    return sent;
  }
  /* Augment a rooms.roomInviteView with hasPassword (hint only). */
  function inviteView(view) {
    /* ninefix68-C: no prune here — inviteViews maps this over a
       list and pruning the whole map per view was O(n^2) on every
       GET /api/friends. Callers prune once. */
    const rec = view && invitePasswords.get(view.inviteId);
    let hasPassword = !!rec;
    if (!hasPassword && view && context.rooms) {
      const room = context.rooms.rooms.get(view.code);
      hasPassword = !!(room && room.pwHash);
    }
    return Object.assign({}, view, { hasPassword });
  }
  const inviteViews = (list) => {
    pruneInvitePasswords(); /* ninefix68-C: once per list */
    return (list || []).map(inviteView);
  };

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
    if (!raw || typeof raw !== "object" || Array.isArray(raw) ||
        raw._raw !== undefined) return null; /* ninefix65-C */
    return raw;
  }
  /* Returns registered user, or null after sending 401/403/429.
     opts.write applies the per-user write rate limit; opts.read
     applies the per-user friends-read limit (ninefix94-C);
     opts.appRead applies the applications-read limit (ninefix96-C). */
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
    if (opts && opts.read) { /* ninefix94-C */
      const retry = friendReadLimited(user.id);
      if (retry) {
        res.setHeader("Retry-After", String(retry));
        fail(res, 429, "rate_limited", "too many requests, try again later",
          { retryAfterSec: retry });
        return null;
      }
    }
    if (opts && opts.appRead) { /* ninefix96-C */
      const retry = appReadLimited(user.id);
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
      memberLimit: Math.max(0, Math.floor(Number(g.memberLimit) || 0)),
    };
    if (opts && opts.announcement) {
      out.announcement = g.announcement || "";
      out.announcementPinned = !!g.announcementPinned;
    }
    return out;
  };
  const applicationPub = (a) => ({
    id: a.id, guildId: a.guildId, guildName: a.guildName || null,
    user: { id: a.userId, name: a.userName }, status: a.status,
    message: a.message || "", createdAt: a.createdAt,
  });
  function cleanText(v, max) {
    if (typeof v !== "string") return null;
    /* ninefix68-C: bidi-override + zero-width strip, same as
       display names — guild text rendered in member clients could
       visually spoof/reorder like a name could. */
    const text = v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, " ")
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
    if (b.announcementPinned !== undefined) {
      if (typeof b.announcementPinned !== "boolean") {
        return { errorField: "announcementPinned" };
      }
      patch.announcementPinned = b.announcementPinned;
    }
    if (b.memberLimit !== undefined) {
      const v = b.memberLimit;
      if (!Number.isInteger(v) ||
          !(v === 0 || (v >= GUILD_MEMBER_LIMIT_MIN &&
            v <= GUILD_MEMBER_LIMIT_MAX))) {
        return { errorField: "memberLimit" };
      }
      patch.memberLimit = v;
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

  const guildFull = (g) => {
    const limit = Math.max(0, Math.floor(Number(g.memberLimit) || 0));
    return limit > 0 && g.memberCount >= limit;
  };

  async function handleFriends(req, res, url, method) {
    const rooms = context.rooms || null;
    if (method === "GET" && url.pathname === "/api/friends/room-invites") {
      const user = await requireRegistered(req, res, { read: true }); /* ninefix94-C */
      if (!user) return;
      if (!rooms) return fail(res, 503, "rooms_unavailable",
        "room invites unavailable");
      sendJson(res, 200, { ok: true,
        incoming: inviteViews(rooms.listRoomInvitesFor(user.id)),
        outgoing: inviteViews(rooms.roomInvitesFrom(user.id)) });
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
        invitePasswords.delete(inviteId);
        return fail(res, 410, "invite_expired", "room invite has expired");
      }
      if (r.error) return fail(res, 404, "invite_not_found",
        "no such pending room invite");
      /* Password goes only to the invitee, only on accept. */
      pruneInvitePasswords();
      const pwRec = invitePasswords.get(inviteId);
      const password = accept && pwRec && pwRec.toId === user.id
        ? pwRec.password : null;
      invitePasswords.delete(inviteId);
      const view = inviteView(rooms.roomInviteView(r.invite));
      sendJson(res, 200, { ok: true,
        status: accept ? "accepted" : "declined",
        invite: view,
        hasPassword: !!password || view.hasPassword,
        password,
        joinPath: accept ? view.joinPath : null });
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
      /* ninefix66-C: friendship was checked before the body await;
         an unfriend landing while the body was in flight still got
         the invite. Re-check now that everything below is sync. */
      const relNow = db.getFriendshipBetween(user.id, friendId);
      if (!relNow || relNow.status !== "accepted") {
        return fail(res, 403, "not_friends",
          "room invites are for accepted friends only");
      }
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
      /* ninefix66-C: the inviter's seat must be connected — a
         disconnected lobby seat let an absent player keep inviting
         friends into a room nobody is hosting. */
      if (!room.players.some((pl) => !pl.isBot && pl.connected &&
          pl.userId === user.id)) {
        return fail(res, 403, "not_in_room",
          "join or create the room first, then invite your friend");
      }
      if (room.players.some((pl) => !pl.isBot && pl.userId === friendId)) {
        return fail(res, 409, "already_in_room",
          "your friend is already in that room");
      }
      /* Password room: inviter supplies the password so the invitee
         can autofill on accept. Verified against the room hash here
         (same sha256(salt:pw) as rooms.js); wrong/absent = no invite,
         so an invite never strands the invitee at a password prompt
         they cannot answer. */
      let invitePassword = null;
      if (room.pwHash) {
        const given = b.password == null ? "" : String(b.password);
        if (!/^\d{4}$/.test(given)) {
          return fail(res, 400, "password_required_for_invite",
            "this is a password room: include its 4-digit password " +
            "so your friend can join from the invite");
        }
        const hash = crypto.createHash("sha256")
          .update(room.pwSalt + ":" + given).digest("hex");
        const a = Buffer.from(hash), c = Buffer.from(room.pwHash);
        if (a.length !== c.length || !crypto.timingSafeEqual(a, c)) {
          return fail(res, 400, "wrong_room_password",
            "that password does not match this room");
        }
        invitePassword = given;
      }
      const friend = db.getUserById(friendId);
      const inv = rooms.createRoomInvite({
        fromId: user.id, fromName: user.name, toId: friendId,
        toName: friend ? friend.name : null, code: room.code,
        board: room.board, size: room.size,
        humans: room.players.filter((pl) => !pl.isBot).length });
      pruneInvitePasswords(); /* ninefix66-C: map only pruned on read */
      if (invitePassword) {
        invitePasswords.set(inv.id, { password: invitePassword,
          toId: friendId, expiresAt: inv.expiresAt });
      } else {
        invitePasswords.delete(inv.id);
      }
      const presence = rooms.presenceByUserId();
      sendJson(res, 201, { ok: true,
        invite: inviteView(rooms.roomInviteView(inv)),
        delivered: presence.has(friendId) });
      return;
    }
    if (method === "GET" && url.pathname === "/api/friends") {
      const user = await requireRegistered(req, res, { read: true }); /* ninefix94-C */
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
          incoming: inviteViews(rooms.listRoomInvitesFor(user.id)),
          outgoing: inviteViews(rooms.roomInvitesFrom(user.id)),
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
      if (guildReadGate(req, res)) return; /* ninefix87-C */
      const user = await authenticate(req, { db, config });
      const guilds = db.listGuilds(
        (url.searchParams.get("q") || "").slice(0, 64), /* ninefix66-C */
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
        .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, " ")
        .replace(/\s+/g, " ").trim(); /* ninefix68-C */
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
        const decided = applicationPub(db.getGuildApplication(app.id));
        const notified = notify(app.userId, {
          type: "guild_application_decided", status: "rejected",
          guildId: gid, guildName: g.name, application: decided });
        sendJson(res, 200, { ok: true, status: "rejected",
          application: decided, notified });
        return;
      }
      /* approve: applicant must still be guildless (一人一會). If they
         joined elsewhere meanwhile the application stays pending so
         the owner can reject it explicitly. */
      if (db.getGuildMembership(app.userId)) {
        return fail(res, 409, "already_in_guild",
          "applicant already joined another guild");
      }
      if (guildFull(g)) {
        return fail(res, 409, "guild_full",
          "guild has reached its member limit");
      }
      try {
        /* ninefix66-C: member-add + status flip as one db step —
           add-then-status left a member with a stuck pending
           application if the status write failed. */
        if (typeof db.approveGuildApplication === "function") {
          db.approveGuildApplication(app.id, gid, app.userId, user.id);
        } else {
          db.addGuildMember(gid, app.userId, "member");
          db.setGuildApplicationStatus(app.id, "approved", user.id);
        }
      } catch (err) {
        if (err.code === "ALREADY_IN_GUILD") {
          return fail(res, 409, "already_in_guild",
            "applicant already joined another guild");
        }
        throw err;
      }
      const decided = applicationPub(db.getGuildApplication(app.id));
      const notified = notify(app.userId, {
        type: "guild_application_decided", status: "approved",
        guildId: gid, guildName: g.name, application: decided });
      sendJson(res, 200, { ok: true, status: "approved",
        application: decided, notified,
        guild: guildPub(db.getGuildById(gid), { announcement: true }) });
      return;
    }
    const guildMatch = /^\/api\/guilds\/([^/]+)(?:\/(join|leave|transfer|applications))?$/
      .exec(url.pathname);
    if (!guildMatch) return fail(res, 404, "not_found", "not found");
    const guildId = dec(guildMatch[1]);
    const action = guildMatch[2] || null;

    if (method === "GET" && !action) {
      if (guildReadGate(req, res)) return; /* ninefix87-C */
      const g = db.getGuildById(guildId);
      if (!g) return fail(res, 404, "guild_not_found", "guild not found");
      const user = await authenticate(req, { db, config });
      const mine = myGuild(user);
      const isMember = !!(mine && mine.id === g.id);
      const registered = user && user.provider !== "guest";
      /* ninefix97-C: guild-scoped fetch (one row) instead of
         rebuilding every pending application to find this one;
         also keeps myApplication visible past the 500 list cap. */
      const myApp = registered &&
          typeof db.listGuildApplicationsForUser === "function"
        ? db.listGuildApplicationsForUser(user.id, "pending",
            { guildId: g.id, limit: 1 })[0] || null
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
          "provide description, announcement, joinApproval, " +
          "announcementPinned or memberLimit");
      }
      /* ninefix66-C: g was read before the body await — ownership
         may have transferred and members may have joined meanwhile.
         Re-read and re-check both before writing. */
      const gNow = db.getGuildById(guildId);
      if (!gNow) return fail(res, 404, "guild_not_found", "guild not found");
      if (gNow.ownerId !== user.id) {
        return fail(res, 403, "owner_only",
          "only the guild owner can edit the guild profile");
      }
      if (profile.patch.memberLimit > 0 &&
          profile.patch.memberLimit < gNow.memberCount) {
        return fail(res, 409, "member_limit_below_count",
          "member limit cannot be below the current member count");
      }
      const updated = db.updateGuild(guildId, profile.patch);
      if (!updated) return fail(res, 404, "guild_not_found", "guild not found");
      sendJson(res, 200, { ok: true,
        guild: Object.assign(guildPub(updated, { announcement: true }),
          { myRole: "owner" }) });
      return;
    }
    if (method === "GET" && action === "applications") {
      const user = await requireRegistered(req, res,
        { appRead: true }); /* ninefix96-C */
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
      const b = await body(req);
      if (b === null) return fail(res, 400, "bad_json", "invalid JSON body");
      /* ninefix65-C: body first, then check+add with no await in
         between — parallel joins both passed guildFull while their
         bodies were in flight and overshot memberLimit. */
      const g = db.getGuildById(guildId);
      if (!g) return fail(res, 404, "guild_not_found", "guild not found");
      if (db.getGuildMembership(user.id)) {
        return fail(res, 409, "already_in_guild",
          "leave your current guild first (one guild per player)");
      }
      if (guildFull(g)) {
        return fail(res, 409, "guild_full",
          "guild has reached its member limit");
      }
      if (g.joinApproval) {
        const message = b.message === undefined ? ""
          : cleanText(b.message, GUILD_APPLY_MSG_MAX);
        if (message === null) {
          return fail(res, 400, "invalid_application_message",
            "application message too long", { field: "message" });
        }
        try {
          const app = db.createGuildApplication(g.id, user.id, message);
          const pubApp = applicationPub(app);
          const notified = notify(g.ownerId, {
            type: "guild_application", guildId: g.id,
            guildName: g.name, application: pubApp });
          sendJson(res, 202, { ok: true, status: "pending",
            application: pubApp, guild: guildPub(g), notified });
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
      const notified = notify(g.ownerId, {
        type: "guild_member_joined", guildId: g.id, guildName: g.name,
        user: pub(user) });
      sendJson(res, 200, { ok: true, status: "joined", notified,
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
        /* ninefix99-C: only "anyone else?" matters — 2 rows. */
        const members = db.listGuildMembers(guildId, { limit: 2 });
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
      /* ninefix99-C: scoped lookup — the member list is capped at
         200 rows, a transfer target past the cap must still be
         found (and a non-member still 404s). */
      const member = db.listGuildMembers(guildId,
        { userId: targetId })[0] || null;
      if (!member) {
        return fail(res, 404, "member_not_found",
          "target is not a member of this guild");
      }
      const updated = db.transferGuild(guildId, user.id, targetId);
      /* ninefix66-C: transferGuild returns null when ownership
         changed during the body await — guildPub(null) was a 500. */
      if (!updated) {
        return fail(res, 409, "owner_changed",
          "guild ownership changed; reload and try again");
      }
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
      /* ninefix68-C: an oversize body was a 500, not a 413. */
      if (err && err.message === "body_too_large") {
        if (!res.headersSent) fail(res, 413, "body_too_large", "request body too large");
        return true;
      }
      console.error("[social] unhandled error:", err.message);
      if (!res.headersSent) fail(res, 500, "server_error", "internal server error");
    }
    return true;
  };
}

module.exports = { createSocialRouter, GUILD_NAME_MIN, GUILD_NAME_MAX };
