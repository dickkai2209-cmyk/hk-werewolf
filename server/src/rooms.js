"use strict";
/* HK狼人殺 — room registry + WS message protocol (Group A).
   Protocol (JSON text frames):
   Client -> server:
     {type:"create_room", board, name, public?, password?, authToken?}
       authToken (optional account JWT) binds the seat to a registered
       user for server match_records/ranking; absent/guest = unranked.
                                              -> room_joined {code, seat, token, host:true}
                                                 有 password（4 位數字）必定係密碼私房，
                                                 唔會入一鍵湊局，入房要啱密碼。
     {type:"join_room", code, name, password?} -> room_joined {code, seat, token, host:false}
                                                 私房無／錯密碼 -> password_required /
                                                 wrong_password（連錯 5 次鎖 60 秒）
     {type:"reconnect", code, token}          -> room_joined + state (secrets re-sent to owner only)
     {type:"quick_match", board, name}       -> join open public room or create one (Bot fill)
     {type:"queue_join", board, name, avatar?, sheriff?, authToken?,
           guestQueueToken?}
                                              -> 真預約隊列 (batch 5C): queue_state
                                                 {board,position,queued,needed,size,
                                                  expiresAt}; 湊齊板子人數先自動開房，
                                                 queue_matched + room_joined 入房。
                                                 逾時 queue_timeout，唔扮假人/Bot 湊數。
                                                 無註冊帳號（guest）時 server 發
                                                 guestQueueToken 喺 queue_state
                                                 （只俾本人 conn；batch 9C），
                                                 client 存 localStorage，之後
                                                 queue_join/status/leave 同
                                                 presence_hello 帶返可認領
                                                 重啟後 dormant 嘅排隊；DB
                                                 只存 token hash，唔存原文。
     {type:"queue_leave", authToken?, guestQueueToken?}
                                              -> queue_left（取消排隊）
     {type:"queue_status", authToken?, guestQueueToken?}
                                              -> queue_state 或 queue_counts；
                                                 帶 authToken 或 guestQueueToken
                                                 可認領重啟後恢復嘅排隊
                                                 （batch 7A / 9C）
     {type:"room_invite_accept", inviteId}   -> invite_accepted {code,board,joinPath}
     {type:"room_invite_decline", inviteId}  -> invite_declined 通知邀請者
     {type:"host_mute", seat, muted}          host only: mute/unmute a player
     {type:"host_speech_next"}               host only: skip current speaker
     {type:"spectate_room", code, name, password?} watch started game (no role secrets);
                                                 密碼私房觀戰同樣要啱密碼
     {type:"wolf_chat", text}                 wolves only, night only
     {type:"presence_hello", playerId, name, avatar, guildId, guildName}
     effect? on create_room/join_room/quick_match/queue_join/
       presence_hello/reconnect: equipped shop effect name
       (hk-equipped-effect); allowlisted server-side, exposed as
       players[].effect in room_state + chat payloads so OTHER
       players render entrance/speech/chat effects in game.
     {type:"invite_directory", friendIds, guildId} -> online friends/guild
     {type:"room_invite", toPlayerId}         lobby only; pushes room_invite
     {type:"invite_decline", toPlayerId}      tell inviter you declined
     {type:"guild_chat_history"}             -> last 50 guild channel msgs
     {type:"guild_chat", text}               guild channel (presence guild)
     {type:"chat_directory"}                 -> online players + conversations
     {type:"chat_history", toPlayerId}       -> DM history (marks read)
     {type:"player_chat", toPlayerId, text}  -> direct message to a player
     {type:"ready", ready:true}
     {type:"dodge_role", role}               lobby only; identity-avoidance card pick (null clears)
     {type:"start"}                           host only; bots fill empty seats
     {type:"night_action", action:{kind,target?,targets?,item?,save?,poison?}}
                          kinds: hybrid_model|magician_swap (targets:[a,b]
                          or null pass)|guard|gargoyle_check|wolf_kill|
                          witch|seer_check|dream|crow_slander|
                          wolf_beauty_charm|black_market_gift
                          (target+item 查驗/毒藥/免放逐）|gift_use
                          (target null = pass where the role allows it)
     {type:"shot_action", target}            hunter/狼王 death shot,
                                              target seat, 0 = pass
     {type:"speech_done"}                     end current turn (alias end_speech)
     {type:"vote", target}                    target seat, 0 = abstain
     Sheriff/boom/duel actions (direct type OR {type:"action",action:...}):
     {type:"sheriff_signup", run:true|false}  day-1 signup (15s)
     {type:"sheriff_withdraw"}                candidate withdraws （退水）
     {type:"sheriff_vote", target}            candidate seat, 0 = abstain
     {type:"badge_transfer", target}          dead sheriff: seat or 0 = tear
     {type:"wolf_boom", target?}              wolf boom; 白狼王 target = take
                                              (no take during sheriff election)
     {type:"knight_duel", target}             knight, speech phase, sheriff alive
     {type:"speech_direction", direction}    living sheriff before speech,
                                              15s: "forward" （順序， from
                                              sheriff+1) | "reverse" （逆序，
                                              from sheriff-1); sheriff last;
                                              timeout = forward
     {type:"day_choice", kind:"prince", activate:true|false}
                                              王子首次放逐：發動逆轉重投 /
                                              唔發動照放逐 (15s, timeout =
                                              auto-activate, Bot behaviour)
     {type:"day_choice", kind:"direction", direction:"forward"|"reverse"}
                                              狼女/聖徒死亡揀正序/逆序帶走
                                              (15s, timeout = Bot direction)
     night_action kinds also: mech2_learn (targets; 覺醒 2) |
       mech2_skill (identityIdx?, target?, form?) | phantom_form
       (form guard|hunter, target) | wolf_father_gaze (targets[2]) |
       wolf_father_devour (target) | wolf_daughter_gaze (targets[2]) |
       saint_redeem | monk (targets shield[2-3], target sanction) |
       priest_holy | demon_possess
     {type:"end_speech"}                      alias of speech_done (all turn phases)
     create_room/quick_match accept sheriff: true|false|"on"|"off"|
       "optional"|"none" (defaults: 6 never, 8 off, 10/12 on)
     {type:"chat", text}
     {type:"voice", kind:"offer|answer|ice|mute|speaking|ready|leave",
      toSeat?, data?, muted?, speaking?}      WebRTC mesh signalling relay
     {type:"leave"}
     {type:"ping"}                            -> {type:"pong"}
   Server -> client: welcome, room_joined, room_state (personalized),
     presence, game events from game-engine (your_role/seer_result/
     gargoyle_result/gravekeeper_result/night_prompt/shot_prompt/
     hybrid_result/magician_result/black_market_result/gift_received/
     gift_result are seat-private; shot_pending/shot_result/
     day_announce/vote_result/bear_roar/speech_direction_begin/
     speech_direction/last_words_begin (kind first_night|boom|exile)
     are public), voice relay {type:"voice", fromSeat, kind, ...},
     error {code}. Personalized state never contains another player's role
     (except knife-wolf teammates for a knife wolf — 石像鬼 neither sees
     nor is seen by the pack — and all roles after game_over). */
const crypto = require("crypto");
const { DECKS, BOT_NAMES, isKnifeWolfRole, wolfTeammatesFor, Game,
  sheriffEnabledFor, TURN_PHASES } = require("./game-engine");

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no I/L/O/0/1
const ROOM_TTL_MS = 2 * 60 * 60 * 1000;

/* ninefix63-D: own-property deck check (proto-key boards rejected). */
function isBoard(board) {
  return typeof board === "string" &&
    Object.prototype.hasOwnProperty.call(DECKS, board);
}
/* ninefix66-C: display names enter chat/lobby/guild/DM verbatim —
   strip control + bidi-override chars and cap by code point
   (slice(0,24) split emoji into lone surrogates). */
function cleanDisplayName(name, fallback) {
  const n = [...String(name || "")
    /* ninefix68-C: zero-width chars too — an invisible-name /
       impersonation variant the bidi strip missed. */
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, " ")
    .replace(/\s+/g, " ").trim()].slice(0, 24).join("");
  return n || fallback;
}
/* ninefix68-C: chat text got only the control-char strip, so a
   bidi-override in a message could visually reorder / spoof the
   sender line in every client that renders it. Same strip as
   display names; collapse=true keeps guild/DM whitespace folding. */
/* ninefix70-C: equipped-effect sync. The 8 shop effects
   (profile-change/shop EFFECTS, hk-equipped-effect) were preview-
   only: the client never sent the choice and room_state had no
   field, so nobody else could see an entrance/speech/chat effect
   in game. Allowlist exact names (same list in db.js queue
   whitelist); anything else -> null, never echoed into state. */
const EQUIPPED_EFFECTS = ["血月登場特效", "星辰降臨特效", "金色聲浪",
  "紫晶光環", "暗影狼嘯", "古金卷軸框", "血月霓虹框", "星空流光框"];
function cleanEffect(v) {
  return EQUIPPED_EFFECTS.includes(v) ? v : null;
}
const EQUIPPED_OUTFITS = ["ajie","char10-01","char10-02","char10-03","char10-04","char10-05","char10-06","char10-07","char10-08","char10-09","char10-10"];
const EQUIPPED_PETS = ["moonwolf","bloodmoon-king","unicorn","bat","owl","blackcat","deer","lion","fox","mechwolf","bee","dove","panda","penguin","crow","moonrabbit","bear","shiba"];
function cleanOutfit(v){ return EQUIPPED_OUTFITS.includes(v) ? v : null; }
function cleanPet(v){ return EQUIPPED_PETS.includes(v) ? v : null; }
function cleanChatText(raw, max, collapse) {
  let text = String(raw || "")
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, " ");
  if (collapse) text = text.replace(/\s+/g, " ");
  return [...text.trim()].slice(0, max).join("");
}
class RoomManager {
  constructor(config) {
    this.config = config || {};
    this.rooms = new Map(); // code -> room
    this.presence = new Map(); // conn -> {playerId,name,avatar,guildId,guildName,invites:[]}
    this.guildChat = new Map(); // guildId -> last 50 channel messages (memory)
    this.playerChat = new Map(); // pairKey -> last 100 direct messages (memory)
    this.chatProfiles = new Map(); // playerId -> {name,avatar,lastSeen}
    /* ninefix64-D: playerId -> {hash,userId,updatedAt}. A token-capable
       client's first presence_hello binds its (public, directory-
       listed) playerId to a server-issued bearer token; later hellos
       for that id must present it, so claiming someone's playerId no
       longer reads their DM history / accepts their invites. Legacy
       clients that never send the field stay unbound (no regression),
       but once an id is bound, omitting the token is rejected. */
    this.presenceBindings = new Map();
    /* ninefix74-C: presence rate-limit state keyed by IDENTITY
       (verified userId, else playerId), shared across every conn
       hello'd as that identity. It used to live on the per-conn
       presence object, so opening N conns as the same playerId
       (binding token in hand, multi-tab is legit) multiplied the
       DM 500ms / guild 700ms / invite+decline 10-per-min limits
       by N — probe: 20 conns = 20 instant DMs + 20 guild posts,
       zero rate-limited, each fanned out to the victim/guild. */
    this.presenceRates = new Map(); // identity -> {lastGuildChatAt,lastPlayerChatAt,invites,declines}
    this.connRoom = new Map(); // conn -> room
    this.joinFails = new Map(); // conn -> {count, until} 私房密碼連錯鎖定
    /* ninefix65-C: room-creation bound per IP + global room cap.
       Rooms linger up to ROOM_TTL_MS and every quick-match/queue/
       presence scan walks the map, so unbounded creation was a
       memory + O(n^2) CPU flood. */
    this.roomCreates = new Map(); // ip -> [timestamps]
    this.roomLookupFails = new Map(); /* ninefix68-C: ip -> [ts] */
    this.bindingMints = new Map(); /* ninefix66-C: ip -> [timestamps] */
    this.maxRooms = Number(this.config.maxRooms) > 0
      ? Math.floor(Number(this.config.maxRooms)) : 3000;
    /* Batch 5C invites + queue; batch 7A persistence.
       Invites keyed by invite id; toId/fromId are verified account ids
       when presence carried a valid authToken, else legacy local
       playerIds. Queue entries hold the conn's bind closure so a
       matched group can be seated without real-room changes.
       When config.db provides the batch-7A helpers, queue entries for
       REGISTERED accounts and all room invites are written through to
       the DB (SQLite/JSON/memory, see db.js) and restored here on
       startup: unexpired invites come back pending; unexpired queue
       entries come back DORMANT (conn/bind null, restored:true).
       A dormant entry is never counted as online, never appears in
       queueCounts/presence, and never fills a match — it only
       becomes live again when its owner reconnects and reclaims it
       via presence_hello / queue_status with a valid authToken
       (original enqueuedAt kept). Batch 9C: guest (no registered
       userId) entries persist too, keyed by a server-issued opaque
       guest queue token — queue_state hands the raw token to the
       owner's conn only, the DB stores just its SHA-256 hash
       (guestTokenHash), and presenting the token on queue_join /
       queue_status / queue_leave / presence_hello reclaims the
       dormant entry after a restart (same dormant rules: not
       counted, never fills a match, original enqueuedAt kept).
       A guest entry without a token hash is never persisted. Room
       passwords are never persisted: invites store hasPassword only;
       the password copy in social.js stays in-memory and is revealed
       to the invitee only on accept (after a restart it is gone, so
       accept returns password=null and the invitee enters it
       manually — the invite itself still survives). A client
       disconnect still leaves the queue (existing behaviour, DB row
       removed); persistence covers server restart, where the close
       handler never runs and dispose() must not delete DB rows. */
    this.roomInvites = new Map(); // inviteId -> invite
    this.matchQueue = []; // [{conn,bind,board,key,name,avatar,userId,guestTokenHash,guestQueueToken?(memory only),sheriffOpt,enqueuedAt,expiresAt,timer,restored?}]
    this.queueTimeoutMs = Number(this.config.queueTimeoutMs) > 0
      ? Number(this.config.queueTimeoutMs) : 5 * 60 * 1000;
    this.roomInviteTtlMs = Number(this.config.roomInviteTtlMs) > 0
      ? Number(this.config.roomInviteTtlMs) : 5 * 60 * 1000;
    this.db = (this.config.db &&
      typeof this.config.db.listQueueEntries === "function" &&
      typeof this.config.db.listRoomInvites === "function")
      ? this.config.db : null;
    this.restorePersisted();
    this.sweep = setInterval(() => this.sweepRooms(), 60000);
    if (this.sweep.unref) this.sweep.unref();
  }
  /* ninefix64-D: bound in-memory social stores (attacker-minted
     playerIds/guildIds otherwise grow them without limit). Oldest
     insertion-order entries go first. */
  capMap(map, max) {
    while (map.size > max) map.delete(map.keys().next().value);
  }
  /* ninefix67-C: chat-store eviction that a flood cannot aim at real
     conversations. Plain FIFO (capMap) meant minting `max` fresh
     DM pairs / guild channels evicted every real history (memory-
     only store, gone for good). Now disposable entries go first —
     a single unread DM to a peer the server has never seen hello
     (no profile, or a profile only claimed via toName, lastSeen 0),
     a one-message guild channel, a never-seen chat profile — and
     only when none are disposable does FIFO apply. A flooder's own
     entries are the disposable ones, so they evict each other;
     making an entry protected costs a real presence_hello + read
     per pair. Eviction runs in batches (down to max-batch) so the
     scan is amortised instead of O(max) on every post at the cap. */
  capChatMap(map, max, isDisposable) {
    if (map.size <= max) return;
    const batch = Math.max(10, Math.floor(max / 50));
    const target = max - batch;
    for (const [k, v] of map) {
      if (map.size <= target) break;
      if (isDisposable(k, v)) map.delete(k);
    }
    while (map.size > max) map.delete(map.keys().next().value);
  }
  /* ninefix74-C: shared per-identity presence rate state (above).
     Bounded like the other rate maps: stale entries (>60s idle)
     prune first, then FIFO — eviction only resets a limit, it
     never grants access, so it cannot be aimed at a victim. */
  presenceRateState(me) {
    const key = me && me.userId ? "u:" + me.userId
      : "p:" + (me && me.playerId);
    let st = this.presenceRates.get(key);
    if (st) return st;
    if (this.presenceRates.size >= 10000) {
      const cutoff = Date.now() - 60000;
      for (const [k, v] of this.presenceRates) {
        const last = Math.max(v.lastGuildChatAt || 0,
          v.lastPlayerChatAt || 0,
          v.invites.length ? v.invites[v.invites.length - 1] : 0,
          v.declines.length ? v.declines[v.declines.length - 1] : 0);
        if (last <= cutoff) this.presenceRates.delete(k);
      }
      while (this.presenceRates.size >= 10000) {
        this.presenceRates.delete(this.presenceRates.keys().next().value);
      }
    }
    st = { lastGuildChatAt: 0, lastPlayerChatAt: 0,
      invites: [], declines: [] };
    this.presenceRates.set(key, st);
    return st;
  }
  /* ---- batch 7A persistence helpers (write-through, fail-soft) ---- */
  persistQueueEntry(entry) {
    /* Registered (userId) or guest-token (guestTokenHash) entries
       persist; db.js whitelists fields, so entry.guestQueueToken
       (raw, memory-only) / password / authToken never reach storage. */
    if (!this.db || (!entry.userId && !entry.guestTokenHash)) return;
    try { this.db.saveQueueEntry(entry); }
    catch (e) { console.error("[rooms] saveQueueEntry failed:", e.message); }
  }
  unpersistQueueEntry(entryOrId) {
    if (!this.db || !entryOrId) return;
    try { this.db.removeQueueEntry(entryOrId); }
    catch (e) { console.error("[rooms] removeQueueEntry failed:", e.message); }
  }
  /* ---- batch 9C guest queue token ---- */
  newGuestQueueToken() {
    return "gq_" + crypto.randomBytes(32).toString("base64url");
  }
  /* Well-formed presented token -> its DB hash; anything else null
     (a weak/guessed string is never accepted as an identity). */
  guestQueueTokenHash(token) {
    if (typeof token !== "string" ||
        !/^gq_[A-Za-z0-9_-]{43}$/.test(token)) return null;
    return crypto.createHash("sha256").update(token).digest("hex");
  }
  findQueueByGuestHash(hash) {
    return hash ? this.matchQueue.find((e) =>
      e.guestTokenHash === hash) || null : null;
  }
  persistInvite(inv) {
    if (!this.db) return;
    try { this.db.saveRoomInvite(inv); }
    catch (e) { console.error("[rooms] saveRoomInvite failed:", e.message); }
  }
  unpersistInvite(id) {
    if (!this.db) return;
    try { this.db.removeRoomInvite(id); }
    catch (e) { console.error("[rooms] removeRoomInvite failed:", e.message); }
  }
  armQueueTimer(entry) {
    if (entry.timer) clearTimeout(entry.timer);
    const wait = Math.max(0, entry.expiresAt - Date.now());
    entry.timer = setTimeout(() => this.removeQueueEntry(entry, "expired"),
      wait);
    if (entry.timer.unref) entry.timer.unref();
  }
  /* Startup restore: prune expired in DB first, then load what is
     still valid. Queue entries load dormant (no conn) — see header. */
  restorePersisted() {
    if (!this.db) return { queue: 0, invites: 0 };
    const now = Date.now();
    try {
      this.db.pruneQueueEntries(now);
      const keepMs = Math.max(this.roomInviteTtlMs * 3, 15 * 60 * 1000);
      this.db.pruneRoomInvites(now, now - keepMs);
      for (const inv of this.db.listRoomInvites()) {
        this.roomInvites.set(inv.id, Object.assign({}, inv));
      }
      for (const e of this.db.listQueueEntries()) {
        if (!isBoard(e.board) || (!e.userId && !e.guestTokenHash)) { /* ninefix63-D */
          this.unpersistQueueEntry(e);
          continue;
        }
        const entry = { conn: null, bind: null, board: e.board,
          key: e.key || this.queueKey(e.board, e.sheriffOpt),
          name: e.name || "玩家", avatar: e.avatar || null,
          effect: cleanEffect(e.effect), outfit: cleanOutfit(e.outfit), pet: cleanPet(e.pet),
          userId: e.userId || null,
          guestTokenHash: e.guestTokenHash || null,
          guestQueueToken: null, /* raw token only ever held by client */
          sheriffOpt: e.sheriffOpt === undefined ? null : e.sheriffOpt,
          enqueuedAt: e.enqueuedAt, expiresAt: e.expiresAt,
          timer: null, restored: true };
        this.armQueueTimer(entry);
        this.matchQueue.push(entry);
      }
    } catch (e) {
      console.error("[rooms] restorePersisted failed:", e.message);
    }
    return { queue: this.matchQueue.length,
      invites: this.roomInvites.size };
  }
  dispose() {
    clearInterval(this.sweep);
    for (const e of this.matchQueue) if (e.timer) clearTimeout(e.timer);
    /* DB rows deliberately kept: dispose = process going away, the
       next RoomManager on the same DB restores queue/invites. */
    this.matchQueue = [];
    this.roomInvites.clear();
    for (const room of this.rooms.values()) {
      if (room._spectatorBroadcastTimer) {
        clearTimeout(room._spectatorBroadcastTimer);
        room._spectatorBroadcastTimer = null;
      }
      for (const p of room.players) {
        if (p._presenceBroadcastTimer) {
          clearTimeout(p._presenceBroadcastTimer);
          p._presenceBroadcastTimer = null;
        }
        p._pendingPresence = null;
      }
      if (room.game) room.game.dispose();
    }
    this.rooms.clear();
  }
  sweepRooms() {
    const now = Date.now();
    /* Periodic expiry cleanup (also prunes the DB rows). */
    this.pruneQueue();
    this.pruneRoomInvites(now);
    for (const [code, room] of this.rooms) {
      const anyConnected = room.players.some((p) => !p.isBot && p.connected);
      if (!anyConnected && now - room.touchedAt > ROOM_TTL_MS) {
        if (room._spectatorBroadcastTimer) {
          clearTimeout(room._spectatorBroadcastTimer);
          room._spectatorBroadcastTimer = null;
        }
        for (const p of room.players) {
          if (p._presenceBroadcastTimer) {
            clearTimeout(p._presenceBroadcastTimer);
            p._presenceBroadcastTimer = null;
          }
          p._pendingPresence = null;
        }
        if (room.game) room.game.dispose();
        this.rooms.delete(code);
      }
    }
  }
  newCode() {
    for (;;) {
      let code = "";
      const bytes = crypto.randomBytes(6);
      for (let i = 0; i < 6; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
      if (!this.rooms.has(code)) return code;
    }
  }
  hashRoomPassword(password) {
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = crypto.createHash("sha256").update(salt + ":" + password).digest("hex");
    return { salt, hash };
  }
  /* 回傳 null = 通過；私房無密碼 password_required、錯 wrong_password */
  checkRoomPassword(room, password) {
    if (!room.pwHash) return null;
    if (password == null || password === "") return "password_required";
    const hash = crypto.createHash("sha256")
      .update(room.pwSalt + ":" + String(password)).digest("hex");
    const a = Buffer.from(hash), b = Buffer.from(room.pwHash);
    return a.length === b.length && crypto.timingSafeEqual(a, b) ? null : "wrong_password";
  }
  /* ninefix76-C: one registered account, one connected seat.
     Queue join already refused a seated account, but create/join/
     quick-match only checked the conn — the same authToken on a
     second conn took a second seat in the same room and saw two
     identities. Disconnected seats stay reclaimable (lost-token
     recovery joins a fresh seat), guests carry no account id and
     are unaffected. */
  seatedConnectedUser(userId, exceptPlayer) {
    if (!userId) return false;
    for (const room of this.rooms.values()) {
      if (room.players.some((pl) => pl !== exceptPlayer && !pl.isBot &&
          pl.connected && pl.userId === userId)) return true;
    }
    return false;
  }
  createRoom(board, hostName, avatar, isPublic, password, sheriffOpt, userId, effect, outfit, pet) {
    if (!isBoard(board)) return { error: "unsupported_board" }; /* ninefix63-D */
    if (this.seatedConnectedUser(userId)) return { error: "already_in_room" };
    if (this.rooms.size >= this.maxRooms) {
      return { error: "server_busy" }; /* ninefix65-C */
    }
    if (password != null && password !== "" && !/^\d{4}$/.test(String(password)))
      return { error: "bad_password" };
    const pw = password ? this.hashRoomPassword(String(password)) : null;
    const room = {
      code: this.newCode(),
      board,
      size: DECKS[board].length,
      players: [], // {seat,name,isBot,connected,ready,host,token,conn,muted,speaking,botTakeover,role?,alive?}
      game: null,
      started: false,
      /* 有密碼必定私房：唔可以俾 public:true 覆寫成公開房 */
      public: pw ? false : !!isPublic,
      pwSalt: pw ? pw.salt : null,
      pwHash: pw ? pw.hash : null,
      spectators: [],
      sheriffOpt: sheriffOpt === undefined ? null : sheriffOpt,
      touchedAt: Date.now(),
    };
    this.rooms.set(room.code, room);
    const host = this.addHuman(room, hostName, true, avatar, userId, effect, outfit, pet);
    return { room, player: host };
  }
  addHuman(room, name, isHost, avatar, userId, effect, outfit, pet) {
    const seat = room.players.length + 1;
    const player = {
      seat,
      name: cleanDisplayName(name, "玩家" + seat), /* ninefix66-C */
      avatar: /^(ajie|a0[1-9]|a10)$/.test(String(avatar || "")) ? String(avatar) : null,
      effect: cleanEffect(effect), outfit: cleanOutfit(outfit), pet: cleanPet(pet),
      isBot: false,
      connected: false,
      ready: !!isHost,
      host: !!isHost,
      token: crypto.randomBytes(24).toString("hex"),
      conn: null,
      muted: true,
      speaking: false,
      botTakeover: false,
      hostMuted: false,
      alive: true,
      userId: userId || null, // registered account id (ranking), never broadcast
    };
    room.players.push(player);
    room.touchedAt = Date.now();
    return player;
  }
  joinRoom(code, name, avatar, password, userId, effect, outfit, pet) {
    const room = this.rooms.get(String(code || "").toUpperCase());
    if (!room) return { error: "room_not_found" };
    const pwErr = this.checkRoomPassword(room, password);
    if (pwErr) return { error: pwErr };
    if (this.seatedConnectedUser(userId)) return { error: "already_in_room" };
    if (room.started) return { error: "game_started" };
    if (room.players.length >= room.size) return { error: "room_full" };
    return { room, player: this.addHuman(room, name, false, avatar, userId, effect, outfit, pet) };
  }
  /* 一鍵湊局: join the fullest open public room for the board,
     otherwise create a new public room. Empty seats Bot-fill on start. */
  quickMatch(board, name, avatar, sheriffOpt, userId, effect, outfit, pet) {
    if (!isBoard(board)) return { error: "unsupported_board" }; /* ninefix63-D */
    if (this.seatedConnectedUser(userId)) return { error: "already_in_room" };
    let best = null;
    for (const room of this.rooms.values()) {
      if (!room.public || room.pwHash || room.started || room.board !== board) continue;
      if (sheriffEnabledFor(board, room.sheriffOpt) !==
          sheriffEnabledFor(board, sheriffOpt)) continue;
      const humans = room.players.filter((q) => !q.isBot);
      if (humans.length >= room.size) continue;
      if (!humans.some((q) => q.connected)) continue;
      if (!best || humans.length > best.players.filter((q) => !q.isBot).length) best = room;
    }
    if (best) return { room: best, player: this.addHuman(best, name, false, avatar, userId, effect, outfit, pet), matched: true };
    const r = this.createRoom(board, name, avatar, true, null, sheriffOpt, userId, effect, outfit, pet);
    if (r.error) return r;
    r.matched = false;
    return r;
  }
  /* 控麥 policy: lobby/ended free; speech only current speaker;
     night/day/vote everyone muted (non-speakers auto-muted). */
  micAllowed(room, p) {
    if (p.isBot || p.hostMuted) return false;
    if (!room.started || !room.game) return true;
    const g = room.game;
    if (g.phase === "ended") return true;
    if (TURN_PHASES.includes(g.phase)) return g.currentSpeaker() === p.seat;
    if (g.phase === "badge_transfer" && g.pendingBadgeTransfer)
      return g.pendingBadgeTransfer.fromSeat === p.seat;
    if (g.phase === "speech_direction")
      return g.sheriffSeat === p.seat;
    return false;
  }
  /* ninefix67-C: seat-token rotation. The token used to live for the
     whole room: one leak (hk-server-room in localStorage, a shared
     screenshot) let anyone hijack the seat — and kick the real
     player via bind's stale-socket close — at any later moment.
     Every successful reconnect now rotates: bind() already sends
     p.token in room_joined and the client overwrites desiredRoom +
     hk-server-room on every room_joined, so no client change is
     needed. The previous token stays valid for a short grace ONLY
     while the seat is disconnected, covering the lost-room_joined
     retry (client backoff is 1-30s); a prev-token holder cannot
     kick a connected seat. After the grace a leaked old token is
     worthless. */
  reconnect(code, token) {
    const room = this.rooms.get(String(code || "").toUpperCase());
    if (!room) return { error: "room_not_found" };
    const presented = typeof token === "string" ? token : "";
    const eq = (a) => typeof a === "string" && a.length === presented.length &&
      presented.length > 0 &&
      crypto.timingSafeEqual(Buffer.from(a), Buffer.from(presented));
    const now = Date.now();
    const player = room.players.find((p) => !p.isBot && (eq(p.token) ||
      (!p.connected && p.prevTokenExpiresAt > now && eq(p.prevToken)) ||
      (!p.connected && p.graceTokenExpiresAt > now &&
        eq(p.graceToken))));
    if (!player) return { error: "bad_token" };
    /* ninefix77-C: refuse a dual-seat reclaim BEFORE rotating the
       seat token. The 76C check sat in dispatch after reconnect()
       had already rotated: a refused reclaim demoted the holder's
       only token to the 120s prev-token grace, so once the other
       seat finally left (>120s later, e.g. after the game) the
       original token was bad_token and the seat was unreclaimable
       forever. A refused reclaim must leave token state untouched. */
    if (player.userId &&
        this.seatedConnectedUser(player.userId, player)) {
      return { error: "already_in_room" };
    }
    /* ninefix68-C: two grace slots. When a grace token is presented
       (the rotated room_joined was lost), retain THAT token until
       its original expiry in the second slot — overwriting it with
       the current token the client never received meant a second
       lost room_joined locked the player out of their own seat.
       Expiries are never extended, so leaked grace tokens still
       die on schedule; presenting the current token clears both. */
    if (presented === player.token) {
      player.prevToken = player.token;
      player.prevTokenExpiresAt = now + 120000;
      player.graceToken = null;
      player.graceTokenExpiresAt = 0;
    } else {
      if (presented === player.prevToken) {
        player.graceToken = player.prevToken;
        player.graceTokenExpiresAt = player.prevTokenExpiresAt;
      }
      player.prevToken = player.token;
      player.prevTokenExpiresAt = now + 120000;
    }
    player.token = crypto.randomBytes(24).toString("hex");
    return { room, player };
  }

  /* ---- sending ---- */
  sendTo(room, seat, obj) {
    const p = room.players.find((q) => q.seat === seat);
    if (p && p.conn) p.conn.send(obj);
  }
  broadcast(room, obj, exceptSeat) {
    for (const p of room.players) {
      if (p.isBot || !p.conn || p.seat === exceptSeat) continue;
      p.conn.send(obj);
    }
    // Spectators get public events only (private events use sendTo).
    for (const s of room.spectators || []) if (s.conn) s.conn.send(obj);
  }
  publicPlayer(p, room) {
    return { seat: p.seat, name: p.name, avatar: p.avatar || null,
      effect: cleanEffect(p.effect), outfit: cleanOutfit(p.outfit), pet: cleanPet(p.pet),
      isBot: p.isBot, connected: p.connected,
      ready: p.ready, host: p.host,
      alive: p.alive !== false || !!(room && room.game &&
        room.game.unannouncedDeathSeats.includes(p.seat)),
      idiotFlipped: !!p.idiotFlipped,
      sheriff: !!(room && room.game && room.game.sheriffSeat === p.seat),
      muted: !!p.muted, speaking: !!p.speaking, botTakeover: !!p.botTakeover,
      hostMuted: !!p.hostMuted,
      micAllowed: room ? this.micAllowed(room, p) : !p.hostMuted };
  }
  /* Personalized snapshot: own role (+ wolf teammates) only. */
  stateFor(room, seat) {
    const me = room.players.find((p) => p.seat === seat);
    const g = room.game;
    /* ninefix86-C: the current night step is private to its actors.
       nightSteps() only includes steps whose role is alive (skill
       not lost, conditional steps armed), so exposing the step to
       every seat + spectators told the whole room exactly which
       gods were still alive — e.g. the witch step vanishing the
       night after an unannounced witch death — and armed private
       states (alien_kill / bride_knife / gift_use / bomb_pass…).
       Actors already get a private night_prompt naming the step;
       everyone else now sees null. No frontend reads
       state.nightStep (grep: assets + pages, zero hits). */
    const visibleNightStep = g && g.nightStep && me &&
        typeof g.actorsFor === "function" &&
        g.actorsFor(g.nightStep).some((q) => q.seat === seat)
      ? g.nightStep : null;
    const state = {
      type: "room_state",
      code: room.code,
      board: room.board,
      size: room.size,
      started: room.started,
      phase: g ? g.phase : "lobby",
      day: g ? g.day : 0,
      nightStep: visibleNightStep, /* ninefix86-C: actors only */
      currentSpeaker: g ? g.currentSpeaker() : null,
      winner: g ? g.winner : null,
      /* ninefix68-C: copies, not live references — a delayed
         spectator snapshot (or any held state) must not mutate
         as the game log grows. */
      log: g ? g.log.slice() : [],
      mvp: g && g.mvp ? Object.assign({}, g.mvp) : null,
      spectators: (room.spectators || []).length,
      lastDeaths: g ? g.lastDeaths.slice() : [],
      pendingShotSeat: g && g.pendingShot ? g.pendingShot.seat : null,
      pendingDayChoiceSeat: g && g.pendingDayChoice
        ? g.pendingDayChoice.seat : null,
      princeChoiceSeat: g && g.pendingPrinceChoice
        ? g.pendingPrinceChoice.seat : null,
      sheriffEnabled: g ? g.sheriffEnabled
        : sheriffEnabledFor(room.board, room.sheriffOpt),
      sheriffSeat: g ? g.sheriffSeat : 0,
      badgeSwallowed: g ? g.badgeSwallowed : false,
      sheriffCandidates: g ? g.sheriffCandidates.slice() : [],
      sheriffWithdrawn: g ? g.sheriffWithdrawn.slice() : [],
      sheriffPkCandidates: g ? g.sheriffPkCandidates.slice() : [],
      electionDone: g ? g.electionDone : false,
      electionPending: g ? g.electionPending : false,
      boomCountToday: g ? g.boomCountToday : 0,
      sheriffBoomCount: g ? g.sheriffBoomCount : 0,
      speechOrder: g ? g.speechOrder.slice() : [],
      pendingBadgeTransferSeat: g && g.pendingBadgeTransfer
        ? g.pendingBadgeTransfer.fromSeat : null,
      knightUsed: g ? g.knightUsed : false,
      whiteWolfUsed: g ? g.whiteWolfUsed : false,
      speechDirection: g ? g.speechDirection : null,
      bearRoar: g ? g.bearRoar : null,
      lastWordsKind: g ? g._lastWordsKind : null,
      public: !!room.public,
      hasPassword: !!room.pwHash,
      players: room.players.map((p) => this.publicPlayer(p, room)),
      you: me ? { seat: me.seat, host: me.host, ready: me.ready,
        hostMuted: !!me.hostMuted, micAllowed: this.micAllowed(room, me) } : null,
    };
    if (me && room.started && me.role) {
      state.you.role = me.role;
      // Dynamic pack （小機/狼父入隊後先見隊友）; hidden wolves excluded.
      const mates = g ? g.wolfTeammates(me.seat)
        : wolfTeammatesFor(me, room.players);
      if (mates) state.you.wolfTeammates = mates;
      if (g && g.familyMateFor(me)) state.you.familyMate = g.familyMateFor(me);
      if (g) Object.assign(state.you, g.actionFlagsFor(me.seat));
      if (g && me.role === "狼美人") state.you.charmTarget = g.charmTarget;
      // Batch-4 private state (owner only, for reconnect resync):
      if (g && me.role === "混子") state.you.hybridModel = g.hybridModel;
      if (g && me.role === "魔術師") {
        state.you.magicianSwapped = g.magicianSwapped.slice();
      }
      if (g && g.blackMarketGift &&
          (me.role === "黑市商人" || g.blackMarketGift.seat === me.seat)) {
        state.you.blackMarketGift = Object.assign({}, g.blackMarketGift);
      }
    }
    /* ninefix64 狼靈公開狀態頂層俾所有人+觀戰（之前只入 state.you，
       觀戰/中途入房唔知冰封/火刀/禁爆/火待退出；附身唔入）。 */
    if (g && typeof g.wolfSpiritPublicState === "function") {
      const wsPublic = g.wolfSpiritPublicState();
      if (wsPublic) state.wolfSpirit = wsPublic;
    }
    if (g && g.phase === "ended") {
      state.roles = room.players.map((p) => ({ seat: p.seat, name: p.name, role: p.role, alive: p.alive }));
      /* ninefix64 完局附身揭曉入 state：錯過 game_over event 嘅重連/
         完局後觀戰都睇到（之前只喺 game_over event）。 */
      if (typeof g.isWolfSpirit === "function" && g.isWolfSpirit() &&
          g.wolfSpiritPossessedSeat()) {
        state.wolfSpiritPossessedSeat = g.wolfSpiritPossessedSeat();
        state.wolfSpiritPossessedRole =
          g.bySeat(g.wolfSpiritPossessedSeat()).role;
      }
    }
    return state;
  }
  broadcastState(room) {
    for (const p of room.players) {
      if (!p.isBot && p.conn) p.conn.send(this.stateFor(room, p.seat));
    }
    for (const s of room.spectators || []) {
      if (s.conn) { const st = this.stateFor(room, 0); st.spectator = true; s.conn.send(st); }
    }
  }

  /* ninefix89-C: spectator join/leave churn fan-out. A successful
     spectate bind and the matching close each broadcastState()d
     the whole room (a fresh stateFor per player + per spectator)
     just to move the cosmetic spectators count — no frontend
     reads state.spectators (grep: assets + pages, zero hits),
     and the joining spectator already gets its own state
     directly. Successes were not rate-limited (68C bounds failed
     lookups only), so one IP with the room code could cycle
     spectate -> close on fresh conns unboundedly. Probe (12
     players + 20 resident spectators): 600 cycles = 1,200
     room_state to every resident, 38,400 resident sends, ~135
     MiB egress, 0 limited. Coalesce per room instead of refusing
     anyone (venue NAT spectators stay welcome): leading edge
     immediate, further joins/leaves inside the window collapse
     into one trailing broadcast carrying the final count. */
  broadcastSpectatorState(room) {
    const windowMs = Number(this.config.spectatorBroadcastMs) > 0
      ? Number(this.config.spectatorBroadcastMs) : 1000;
    const now = Date.now();
    const last = room._spectatorBroadcastAt || 0;
    if (now - last >= windowMs) {
      room._spectatorBroadcastAt = now;
      if (room._spectatorBroadcastTimer) {
        clearTimeout(room._spectatorBroadcastTimer);
        room._spectatorBroadcastTimer = null;
      }
      this.broadcastState(room);
      return;
    }
    if (room._spectatorBroadcastTimer) return;
    room._spectatorBroadcastTimer = setTimeout(() => {
      room._spectatorBroadcastTimer = null;
      room._spectatorBroadcastAt = Date.now();
      if (this.rooms.get(room.code) === room) this.broadcastState(room);
    }, windowMs - (now - last));
    if (room._spectatorBroadcastTimer.unref) {
      room._spectatorBroadcastTimer.unref();
    }
  }

  /* ninefix90-C: seated-player reconnect/close churn fan-out
     (89C observation list). A successful reconnect bind broadcast
     presence + broadcastState() to the whole room and the
     matching close broadcast presence + voice-leave +
     broadcastState() again; successes were not bounded (68C
     limits failed lookups only), so one seat holder could cycle
     close -> reconnect on fresh conns unboundedly and lag every
     player + spectator in their own room. Probe (12 players +
     20 resident spectators): 600 cycles, all 600 reconnects
     accepted, 0 errors = 1,200 room_state + 1,200 presence +
     600 voice-leave to every resident player, 37,231 resident
     room_state sends, ~133.5 MiB egress. Coalesce per SEAT
     instead of refusing reconnects (a flaky venue connection
     must never be locked out of its own seat, and the client
     only auto-rejoins on socket reopen): a small burst of
     presence fan-outs per seat per minute stays immediate (page
     navigation close+reconnect, incl. a rename/effect change
     carried by that reconnect, must show at once — 70C), and
     flips past the burst collapse into trailing presence
     (+ voice-leave if finally disconnected) + broadcastState
     at most once per window, carrying the final connected
     truth. Other seats keep their own burst, create/join/
     quick-match binds stay immediate, and the reconnecting
     player still gets room_joined + own state + prompt
     directly in bind(). */
  broadcastSeatPresence(room, player, connected) {
    const windowMs = Number(this.config.presenceBroadcastMs) > 0
      ? Number(this.config.presenceBroadcastMs) : 1000;
    const burst = Number(this.config.presenceBurst) > 0
      ? Math.floor(Number(this.config.presenceBurst)) : 6;
    const now = Date.now();
    const flush = (isConnected) => {
      this.broadcast(room, { type: "presence", seat: player.seat,
        connected: isConnected },
        isConnected ? player.seat : undefined);
      if (!isConnected) {
        this.broadcast(room, { type: "voice", kind: "leave",
          fromSeat: player.seat });
      }
      this.broadcastState(room);
    };
    player._presenceFlushHits = (player._presenceFlushHits || [])
      .filter((t) => now - t < 60000);
    if (player._presenceFlushHits.length < burst) {
      player._presenceFlushHits.push(now);
      player._pendingPresence = null;
      if (player._presenceBroadcastTimer) {
        clearTimeout(player._presenceBroadcastTimer);
        player._presenceBroadcastTimer = null;
      }
      flush(connected);
      return;
    }
    player._pendingPresence = { connected };
    if (player._presenceBroadcastTimer) return;
    player._presenceBroadcastTimer = setTimeout(() => {
      player._presenceBroadcastTimer = null;
      const pending = player._pendingPresence;
      player._pendingPresence = null;
      /* Room swept / seat kicked inside the window: the pending
         presence is moot, never broadcast into a dead room. */
      if (!pending || this.rooms.get(room.code) !== room ||
          !room.players.includes(player)) return;
      player._presenceFlushHits = (player._presenceFlushHits || [])
        .filter((t) => Date.now() - t < 60000);
      player._presenceFlushHits.push(Date.now());
      flush(pending.connected);
    }, windowMs);
    if (player._presenceBroadcastTimer.unref) {
      player._presenceBroadcastTimer.unref();
    }
  }

  /* Optional account binding: config.resolveUserId(authToken) -> userId
     for a registered account, else null. Never throws into dispatch. */
  resolveUserId(authToken) {
    if (!authToken || typeof authToken !== "string" ||
        authToken.length > 4096 ||
        typeof this.config.resolveUserId !== "function") return null;
    try { return this.config.resolveUserId(authToken) || null; }
    catch (e) { return null; }
  }

  startGame(room, bySeat) {
    if (room.started) return { error: "already_started" };
    const host = room.players.find((p) => p.seat === bySeat);
    if (!host || !host.host) return { error: "host_only" };
    const humans = room.players.filter((p) => !p.isBot);
    /* ninefix66-C: a disconnected lobby player who never readied
       blocked start forever (no kick path). Only connected humans
       must be ready; disconnected seats get bot takeover below. */
    if (humans.some((p) => p.connected && !p.ready)) {
      return { error: "not_all_ready" };
    }
    // Bot fill to board size.
    let botIdx = 0;
    const usedAvatars = new Set(room.players.map((p) => p.avatar).filter(Boolean));
    while (room.players.length < room.size) {
      const seat = room.players.length + 1;
      /* Bot 頭像開局定死、唔同真人撞：大廳／夜晚／白天同一座位同一頭像 */
      let avNum = ((seat - 1) % 10) + 1, avatar = null;
      for (let k = 0; k < 10; k++) {
        const cand = "a" + String(((avNum - 1 + k) % 10) + 1).padStart(2, "0");
        if (!usedAvatars.has(cand)) { avatar = cand; break; }
      }
      if (avatar) usedAvatars.add(avatar);
      room.players.push({
        seat, name: BOT_NAMES[botIdx++ % BOT_NAMES.length] + " (Bot)", avatar,
        isBot: true, connected: true, ready: true, host: false, token: null,
        conn: null, muted: true, speaking: false, botTakeover: false, hostMuted: false, alive: true,
      });
    }
    room.started = true;
    room.matchId = "match_" + crypto.randomBytes(12).toString("hex");
    room._matchRecorded = false;
    room.touchedAt = Date.now();
    room.game = new Game(room.board, room.players, (ev, onlySeat) => {
      /* Server settlement record (ranking anti-cheat): exactly once
         per started game; db.recordMatch is also idempotent by
         matchId, so a repeated game_over cannot double-count. */
      if (ev.type === "game_over" && !room._matchRecorded) {
        room._matchRecorded = true;
        if (typeof this.config.onGameOver === "function") {
          try { this.config.onGameOver(room, ev); }
          catch (e) { console.error("[rooms] onGameOver failed:", e.message); }
        }
      }
      /* ninefix86-C: never broadcast the night-step sequence. The
         engine emits night_step with no onlySeat, and steps exist
         only while their role is alive / armed, so every player +
         spectator could read off which gods survived an
         unannounced death (witch/seer/guard step gone = that god
         is dead) plus private conditional states. Actors already
         received their private night_prompt just before this
         event; no frontend consumes night_step. Swallow it at the
         wire layer so engine-internal step tracking is unchanged. */
      if (ev.type === "night_step" && !onlySeat) return;
      if (onlySeat) this.sendTo(room, onlySeat, ev);
      else this.broadcast(room, ev);
      // Keep clients' snapshots fresh after public transitions.
      if (["night_begin", "day_announce", "speech_turn", "vote_begin",
           "vote_result", "game_over", "game_started",
           "shot_pending", "shot_result",
           "sheriff_signup_begin", "sheriff_candidates", "sheriff_speech_begin",
           "sheriff_withdraw", "sheriff_vote_begin", "sheriff_pk_begin",
           "sheriff_elected", "sheriff_none", "badge_transfer_begin",
           "badge_transferred", "wolf_boom", "last_words_begin",
           "knight_duel", "speech_direction_begin", "speech_direction",
           "bear_roar", "day_choice_pending", "day_choice_result",
           "prince_choice_pending", "white_cat_delayed",
           "robot_detonate", "burn_death", "wolf_spirit_flip"].includes(ev.type)) { /* ninefix64 翻牌即刷新 state/log/flags */
        this.broadcastState(room);
      }
    }, { phaseTimeoutMs: this.config.phaseTimeoutMs,
         rnd: this.config.rnd, sheriff: room.sheriffOpt });
    this.broadcastState(room);
    room.game.start();
    /* 迴避只生效一局：派完牌即清，唔可以下一局免費再迴避（client 已扣卡）。 */
    for (const p of room.players) p.dodgeRole = null;
    /* ninefix66-C: seats already disconnected at start never got a
       takeover timer (that is armed by the close handler, which
       fired while still in lobby) — their pending actions would
       wait for phase timeouts all game. Arm the same grace timer
       the close handler uses. */
    for (const p of room.players) {
      if (p.isBot || p.connected) continue;
      const grace = this.config.takeoverGraceMs == null
        ? 20000 : this.config.takeoverGraceMs;
      const seat = p.seat, rm = room, pl = p;
      if (grace <= 0) { if (rm.game) rm.game.onDisconnect(seat); }
      else {
        if (pl._takeoverTimer) clearTimeout(pl._takeoverTimer);
        pl._takeoverTimer = setTimeout(() => {
          pl._takeoverTimer = null;
          if (!pl.connected && rm.game) {
            rm.game.onDisconnect(seat); this.broadcastState(rm);
          }
        }, grace);
        if (pl._takeoverTimer.unref) pl._takeoverTimer.unref();
      }
    }
    return { ok: true };
  }

  /* ---- presence / invite directory ---- */
  presenceStatus(conn) {
    const room = this.connRoom.get(conn);
    if (!room) return "online";
    return room.started ? "gaming" : "in_room";
  }
  publicPresence(conn, pr) {
    return { playerId: pr.playerId, userId: pr.userId || null,
      verified: !!pr.userId, name: pr.name, avatar: pr.avatar,
      effect: cleanEffect(pr.effect), /* ninefix70-C */
      guildId: pr.guildId, guildName: pr.guildName, status: this.presenceStatus(conn) };
  }
  directoryFor(conn, friendIds, guildId) {
    const me = this.presence.get(conn);
    const want = new Set((Array.isArray(friendIds) ? friendIds : []).slice(0, 200).map(String));
    const friends = [], guild = [], seen = new Set();
    for (const [c, pr] of this.presence) {
      if (me && pr.playerId === me.playerId) continue;
      const seenKey = pr.userId || pr.playerId;
      if (seen.has(seenKey)) continue;
      /* friendIds may be legacy local playerIds or verified account
         ids (batch 5C friends list) — match either, never trust a
         claimed account id without authToken (userId is server-set). */
      const isFriend = want.has(pr.playerId) ||
        !!(pr.userId && want.has(pr.userId));
      const isGuild = guildId && pr.guildId === guildId;
      if (!isFriend && !isGuild) continue;
      seen.add(seenKey);
      if (isFriend) friends.push(this.publicPresence(c, pr));
      /* ninefix99-C: cap the guild list like the friend list
         (want is sliced to 200 above; chat_directory caps at
         100). memberLimit 0 = no limit, so online guildmates —
         and this payload — grew without bound (probe: 600
         online = 600 rows, 113,747B per directory call). */
      if (isGuild && guild.length < 200)
        guild.push(this.publicPresence(c, pr));
    }
    return { type: "invite_directory", friends, guild,
      guildName: me ? me.guildName : null };
  }
  connsForPlayer(playerId) {
    const out = [];
    for (const [c, pr] of this.presence) {
      if (pr.playerId === playerId || (pr.userId && pr.userId === playerId)) {
        out.push(c);
      }
    }
    return out;
  }
  /* Verified-account presence snapshot for HTTP friends list (batch
     5C). Only seats/presence bound to a registered account via a
     valid auth JWT count — a claimed local playerId never marks an
     account online. Room code is exposed only for a not-yet-started
     lobby (跟房/邀局用); a started game exposes board only. */
  presenceByUserId() {
    const rank = { online: 1, queued: 2, in_room: 3, gaming: 4 };
    const out = new Map();
    const put = (userId, info) => {
      if (!userId) return;
      const cur = out.get(userId);
      if (!cur || rank[info.status] > rank[cur.status]) out.set(userId, info);
    };
    for (const room of this.rooms.values()) {
      for (const p of room.players) {
        if (p.isBot || !p.connected || !p.userId) continue;
        put(p.userId, room.started
          ? { status: "gaming", board: room.board, size: room.size }
          : { status: "in_room", board: room.board, size: room.size,
              roomCode: room.code,
              humans: room.players.filter((q) => !q.isBot).length });
      }
    }
    for (const e of this.matchQueue) {
      /* Dormant restored entries (no conn) are NOT online/queued. */
      if (e.userId && e.conn && !e.conn.closed) {
        put(e.userId, { status: "queued", board: e.board,
          size: DECKS[e.board].length });
      }
    }
    for (const [conn, pr] of this.presence) {
      if (!pr.userId) continue;
      const status = this.presenceStatus(conn);
      const room = this.connRoom.get(conn);
      put(pr.userId, status === "online" || !room
        ? { status: "online" }
        : room.started
          ? { status: "gaming", board: room.board, size: room.size }
          : { status: "in_room", board: room.board, size: room.size,
              roomCode: room.code,
              humans: room.players.filter((q) => !q.isBot).length });
    }
    return out;
  }
  notifyUser(userId, ev) {
    let sent = 0;
    for (const c of this.connsForPlayer(String(userId))) {
      try { c.send(ev); sent++; } catch (e) {}
    }
    return sent;
  }

  /* ---- room invites (batch 5C; batch 7A persisted, no password) ---- */
  pruneRoomInvites(now) {
    now = now || Date.now();
    const keepMs = Math.max(this.roomInviteTtlMs * 3, 15 * 60 * 1000);
    for (const [id, inv] of this.roomInvites) {
      if (inv.status === "pending" && now > inv.expiresAt) {
        inv.status = "expired";
        this.persistInvite(inv);
      }
      if (now - inv.createdAt > keepMs) {
        this.roomInvites.delete(id);
        this.unpersistInvite(id);
      }
    }
  }
  roomInviteView(inv) {
    return { inviteId: inv.id, id: inv.id,
      from: { id: inv.fromId, name: inv.fromName },
      fromPlayerId: inv.fromId, fromName: inv.fromName,
      toPlayerId: inv.toId, code: inv.code, board: inv.board,
      size: inv.size, humans: inv.humans, status: inv.status,
      hasPassword: !!inv.hasPassword,
      createdAt: inv.createdAt, expiresAt: inv.expiresAt,
      joinPath: "lobby-12.html?srv=join&room=" +
        encodeURIComponent(inv.code) + "&view=player" };
  }
  createRoomInvite(opts) {
    this.pruneRoomInvites();
    for (const inv of this.roomInvites.values()) {
      if (inv.status === "pending" && inv.fromId === opts.fromId &&
          inv.toId === opts.toId && inv.code === opts.code) {
        return inv; // duplicate invite to same room: reuse, no spam rows
      }
    }
    const now = Date.now();
    /* hasPassword hint only — derived from the room hash / caller
       flag; the password itself never enters rooms.js or the DB. */
    const room = this.rooms.get(String(opts.code || "").toUpperCase());
    const inv = { id: "inv_" + crypto.randomBytes(9).toString("hex"),
      fromId: String(opts.fromId),
      fromName: cleanDisplayName(opts.fromName, "玩家"), /* ninefix68-C */
      toId: String(opts.toId), toName: opts.toName || null,
      code: String(opts.code), board: opts.board || null,
      size: opts.size || null, humans: opts.humans || null,
      status: "pending", createdAt: now,
      expiresAt: now + this.roomInviteTtlMs, respondedAt: null,
      hasPassword: opts.hasPassword !== undefined
        ? !!opts.hasPassword : !!(room && room.pwHash) };
    this.roomInvites.set(inv.id, inv);
    this.persistInvite(inv);
    this.notifyUser(inv.toId, Object.assign(
      { type: "room_invite" }, this.roomInviteView(inv)));
    return inv;
  }
  listRoomInvitesFor(userId) {
    this.pruneRoomInvites();
    return [...this.roomInvites.values()]
      .filter((i) => i.toId === String(userId) && i.status === "pending")
      .map((i) => this.roomInviteView(i));
  }
  roomInvitesFrom(userId) {
    this.pruneRoomInvites();
    return [...this.roomInvites.values()]
      .filter((i) => i.fromId === String(userId))
      .map((i) => this.roomInviteView(i));
  }
  respondRoomInvite(inviteId, userId, accept, responderName) {
    this.pruneRoomInvites();
    const inv = this.roomInvites.get(String(inviteId));
    if (!inv || inv.toId !== String(userId)) {
      return { error: "invite_not_found" };
    }
    if (inv.status === "expired") return { error: "invite_expired", invite: inv };
    if (inv.status !== "pending") return { error: "invite_not_pending", invite: inv };
    inv.status = accept ? "accepted" : "declined";
    inv.respondedAt = Date.now();
    this.persistInvite(inv);
    this.notifyUser(inv.fromId, {
      type: accept ? "invite_accepted" : "invite_declined",
      inviteId: inv.id, code: inv.code, board: inv.board,
      fromPlayerId: inv.toId,
      fromName: responderName || inv.toName || "玩家" });
    return { invite: inv };
  }

  /* ---- quick-match queue (batch 5C): 真人湊齊先開房 ---- */
  queueKey(board, sheriffOpt) {
    return board + "|" + (sheriffEnabledFor(board, sheriffOpt) ? "sheriff" : "nosheriff");
  }
  /* Live = has an open conn. Dormant restored entries are in
     matchQueue but are not online and never fill a match. */
  isLiveQueueEntry(e) { return !!(e && e.conn && !e.conn.closed); }
  queueCounts() {
    this.pruneQueue();
    /* ninefix79-C: one pass over the queue, not two full filters
       per board (40 boards = 80 scans of matchQueue per call).
       queueCounts runs on every WS welcome, every queue_status
       fallback and the public GET /api/matchmaking/queues, so at a
       near-max legit queue (~960 live+dormant entries) one call
       cost ~3.3ms of event-loop CPU (probe) and an unauthenticated
       HTTP flood could saturate the process with ~300 req/s. */
    const counts = new Map();
    for (const board of Object.keys(DECKS)) {
      counts.set(board, { queued: 0, waitingReconnect: 0 });
    }
    for (const e of this.matchQueue) {
      const c = counts.get(e.board);
      if (!c) continue; /* unknown board: never counted, as before */
      if (this.isLiveQueueEntry(e)) c.queued++;
      else c.waitingReconnect++;
    }
    return Object.keys(DECKS).map((board) => ({
      board, size: DECKS[board].length,
      queued: counts.get(board).queued,
      waitingReconnect: counts.get(board).waitingReconnect,
    }));
  }
  pruneQueue() {
    const now = Date.now();
    const dead = this.matchQueue.filter((e) =>
      now >= e.expiresAt || (e.conn && e.conn.closed));
    for (const e of dead) this.removeQueueEntry(e, "expired");
    return dead.length;
  }
  queueGroup(key) {
    return this.matchQueue.filter((e) => e.key === key);
  }
  liveQueueGroup(key) {
    return this.queueGroup(key).filter((e) => this.isLiveQueueEntry(e));
  }
  /* includeGuestToken: only when sending to the entry owner's own
     conn (broadcast/duplicate/reclaim). A liveElsewhere peek from
     another conn must never receive the raw token. */
  queueStateFor(entry, includeGuestToken) {
    const group = this.liveQueueGroup(entry.key);
    const idx = group.indexOf(entry);
    const st = { type: "queue_state", board: entry.board,
      size: DECKS[entry.board].length,
      queued: group.length,
      needed: Math.max(0, DECKS[entry.board].length - group.length),
      position: idx === -1 ? group.length + 1 : idx + 1,
      waitingReconnect: this.queueGroup(entry.key).length - group.length,
      restored: !!entry.restored,
      guest: !!entry.guestTokenHash,
      enqueuedAt: entry.enqueuedAt, expiresAt: entry.expiresAt,
      timeoutMs: this.queueTimeoutMs };
    if (includeGuestToken && entry.guestQueueToken) {
      st.guestQueueToken = entry.guestQueueToken;
    }
    return st;
  }
  broadcastQueueStates(key) {
    for (const e of this.liveQueueGroup(key)) {
      try { e.conn.send(this.queueStateFor(e, true)); } catch (err) {}
    }
  }
  removeQueueEntry(entry, reason) {
    const idx = this.matchQueue.indexOf(entry);
    if (idx === -1) return false;
    this.matchQueue.splice(idx, 1);
    if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
    this.unpersistQueueEntry(entry);
    if (reason === "expired" && entry.conn) {
      try { entry.conn.send({ type: "queue_timeout", board: entry.board,
        queued: this.liveQueueGroup(entry.key).length,
        size: DECKS[entry.board].length }); } catch (e) {}
    } else if (reason === "replaced" && entry.conn) {
      try { entry.conn.send({ type: "queue_cancelled", board: entry.board,
        reason: "replaced" }); } catch (e) {}
    }
    this.broadcastQueueStates(entry.key);
    return true;
  }
  removeQueueForConn(conn, reason) {
    const entry = this.matchQueue.find((e) => e.conn === conn);
    return entry ? this.removeQueueEntry(entry, reason || "disconnect") : false;
  }
  removeQueueForUser(userId, reason) {
    if (!userId) return false;
    const entry = this.matchQueue.find((e) => e.userId === userId);
    return entry ? this.removeQueueEntry(entry, reason || "cancel") : false;
  }
  /* 湊齊先開房：只計 live（有 conn）真人，dormant 恢復 entry 唔湊數、
     唔會誤開房。Returns {matched:true,room} or null. */
  tryMatchQueue(key) {
    const group = this.liveQueueGroup(key);
    if (!group.length) return null;
    const board = group[0].board;
    const size = DECKS[board].length;
    if (group.length < size) return null;
    const matched = group.slice(0, size);
    /* ninefix66-C: at the room cap, keep the matched group queued
       instead of removing+persist-deleting them and then failing
       createRoom — they silently lost their queue place. */
    if (this.rooms.size >= this.maxRooms) {
      for (const e of matched) {
        try { e.conn.send({ type: "error", code: "server_busy" }); }
        catch (err) {}
      }
      this.broadcastQueueStates(key);
      return { error: "server_busy" };
    }
    for (const e of matched) {
      const i = this.matchQueue.indexOf(e);
      if (i !== -1) this.matchQueue.splice(i, 1);
      if (e.timer) { clearTimeout(e.timer); e.timer = null; }
      this.unpersistQueueEntry(e);
    }
    const first = matched[0];
    const created = this.createRoom(board, first.name, first.avatar,
      true, null, first.sheriffOpt, first.userId, first.effect, first.outfit, first.pet);
    if (created.error) {
      for (const e of matched) {
        try { e.conn.send({ type: "error", code: created.error }); }
        catch (err) {}
      }
      this.broadcastQueueStates(key);
      return { error: created.error };
    }
    const room = created.room;
    const seats = [created.player];
    for (const e of matched.slice(1)) {
      seats.push(this.addHuman(room, e.name, false, e.avatar, e.userId, e.effect, e.outfit, e.pet));
    }
    seats.forEach((pl) => { pl.ready = true; });
    matched.forEach((e, i) => {
      try {
        e.conn.send({ type: "queue_matched", code: room.code,
          board, size, seat: seats[i].seat });
        e.bind(room, seats[i],
          { matched: true, quickMatch: true, queued: true });
      } catch (err) { /* conn died mid-match: seat stays, reconnectable */ }
    });
    this.broadcastQueueStates(key);
    return { matched: true, room };
  }
  /* Reclaim a dormant restored entry when its verified owner
     reconnects (presence_hello / queue_status). Keeps the original
     enqueuedAt; only then does the entry count / fill a match.
     A live entry on another conn is never stolen. If the owner is
     already seated in a room, the stale entry is cancelled. */
  reclaimQueue(conn, bind, userId) {
    if (!userId) return null;
    this.pruneQueue();
    const entry = this.matchQueue.find((e) => e.userId === userId);
    if (!entry) return null;
    return this.reclaimEntry(conn, bind, entry, () => {
      for (const room of this.rooms.values()) {
        if (room.players.some((pl) => !pl.isBot && pl.connected &&
            pl.userId === userId)) return true;
      }
      return false;
    });
  }
  /* Batch 9C: same reclaim, keyed by the guest bearer token. The
     raw token is kept in memory only so queue_state can echo it to
     the owner's conn; storage holds the hash alone. A guest seat
     carries no userId, so "already seated" is the caller's ctx.me
     check (dispatch refuses queue ops while seated). */
  reclaimGuestQueue(conn, bind, guestQueueToken) {
    const hash = this.guestQueueTokenHash(guestQueueToken);
    if (!hash) return null;
    this.pruneQueue();
    const entry = this.findQueueByGuestHash(hash);
    if (!entry) return null;
    entry.guestQueueToken = guestQueueToken;
    return this.reclaimEntry(conn, bind, entry, null);
  }
  reclaimEntry(conn, bind, entry, isSeatedElsewhere) {
    if (this.isLiveQueueEntry(entry)) {
      return { entry, matched: false, liveElsewhere: entry.conn !== conn };
    }
    if (isSeatedElsewhere && isSeatedElsewhere()) {
      this.removeQueueEntry(entry, "entered_room");
      return null;
    }
    entry.conn = conn;
    entry.bind = bind;
    const m = this.tryMatchQueue(entry.key);
    if (m && m.matched) return { entry, matched: true, room: m.room };
    this.broadcastQueueStates(entry.key);
    return { entry, matched: false };
  }
  joinQueue(conn, bind, msg) {
    const board = msg.board;
    if (!isBoard(board)) return { error: "unsupported_board" }; /* ninefix63-D */
    this.pruneQueue();
    const key = this.queueKey(board, msg.sheriff);
    /* ninefix68-C: resolve + seated-elsewhere check BEFORE the
       existing-entry removal below — a queued guest who then
       queue_joins with a seated account's authToken used to lose
       their queue place to the already_in_room error. */
    const earlyUserId = this.resolveUserId(msg.authToken);
    if (earlyUserId) {
      for (const room of this.rooms.values()) {
        if (room.players.some((pl) => !pl.isBot && pl.connected &&
            pl.userId === earlyUserId)) {
          return { error: "already_in_room" };
        }
      }
    }
    let prevGuestToken = null, prevGuestHash = null;
    const existing = this.matchQueue.find((e) => e.conn === conn);
    if (existing) {
      if (existing.board === board && existing.key === key) {
        conn.send(this.queueStateFor(existing, true));
        return { entry: existing, duplicate: true };
      }
      /* Switching board/sheriff on the same conn keeps the guest
         token identity, so the client's stored token stays valid. */
      prevGuestToken = existing.guestQueueToken || null;
      prevGuestHash = existing.guestTokenHash || null;
      this.removeQueueEntry(existing, "switch");
    }
    const userId = earlyUserId;
    const presentedHash = this.guestQueueTokenHash(msg.guestQueueToken);
    let guestQueueToken = null, guestTokenHash = null;
    if (userId) {
      for (const room of this.rooms.values()) {
        if (room.players.some((pl) => !pl.isBot && pl.connected &&
            pl.userId === userId)) {
          return { error: "already_in_room" };
        }
      }
      const stale = this.matchQueue.find((e) => e.userId === userId);
      if (stale) this.removeQueueEntry(stale, "replaced");
      /* Logged in now: a guest entry held by the same client is
         superseded, never a second queue slot for one person. */
      const staleGuest = this.findQueueByGuestHash(presentedHash);
      if (staleGuest) this.removeQueueEntry(staleGuest, "replaced");
    } else if (presentedHash) {
      const stale = this.findQueueByGuestHash(presentedHash);
      if (stale && !this.isLiveQueueEntry(stale) &&
          stale.board === board && stale.key === key) {
        /* Dormant guest entry, same board: reclaim in place and
           keep the original enqueuedAt (restart survival). */
        stale.name = cleanDisplayName(msg.name || stale.name, "玩家");
        if (msg.avatar) {
          stale.avatar = /^(ajie|a0[1-9]|a10)$/.test(String(msg.avatar))
            ? String(msg.avatar) : stale.avatar; /* ninefix68-C */
        }
        if (msg.effect !== undefined) {
          stale.effect = cleanEffect(msg.effect); stale.outfit=cleanOutfit(msg.outfit); stale.pet=cleanPet(msg.pet); /* ninefix70-C */
        }
        stale.guestQueueToken = msg.guestQueueToken;
        this.persistQueueEntry(stale);
        const r = this.reclaimEntry(conn, bind, stale, null);
        return r && r.matched ? r : { entry: stale, reclaimed: true };
      }
      /* Live elsewhere / different board / expired-unknown token:
         the presented token becomes this entry's identity (fresh
         enqueue time), replacing any stale slot for that token. */
      if (stale) this.removeQueueEntry(stale, "replaced");
      guestQueueToken = msg.guestQueueToken;
      guestTokenHash = presentedHash;
    } else if (prevGuestHash) {
      guestQueueToken = prevGuestToken;
      guestTokenHash = prevGuestHash;
    } else {
      /* First guest queue: issue the persistent token. Only its
         hash is persisted; the raw value goes to this conn alone
         in queue_state for the client to store. */
      guestQueueToken = this.newGuestQueueToken();
      guestTokenHash = this.guestQueueTokenHash(guestQueueToken);
    }
    const now = Date.now();
    const entry = { conn, bind, board, key,
      name: cleanDisplayName(msg.name, "玩家"), /* ninefix68-C */
      avatar: /^(ajie|a0[1-9]|a10)$/.test(String(msg.avatar || ""))
        ? String(msg.avatar) : null,
      effect: cleanEffect(msg.effect), outfit: cleanOutfit(msg.outfit), pet: cleanPet(msg.pet),
      userId,
      guestTokenHash: userId ? null : guestTokenHash,
      guestQueueToken: userId ? null : guestQueueToken,
      sheriffOpt: msg.sheriff === undefined ? null : msg.sheriff,
      enqueuedAt: now, expiresAt: now + this.queueTimeoutMs, timer: null };
    this.armQueueTimer(entry);
    this.matchQueue.push(entry);
    /* Write through to DB (registered or guest-token; same identity
       re-queue above already removed the old row, so this replaces
       it). If the group fills now, tryMatchQueue removes the DB
       rows again. */
    this.persistQueueEntry(entry);
    const m = this.tryMatchQueue(entry.key);
    if (m) return m.error ? { error: m.error } : m;
    this.broadcastQueueStates(entry.key);
    return { entry };
  }
  /* ---- guild channel chat ---- */
  guildOnlineCount(guildId) {
    const seen = new Set();
    for (const pr of this.presence.values())
      if (pr.guildId === guildId) seen.add(pr.playerId);
    return seen.size;
  }
  /* ninefix65-C: presence guild was verified at hello time only;
     leaving/being removed from the guild over HTTP left guild chat
     + directory access alive until reconnect. Re-check membership
     against the DB when we have a verified userId. */
  verifyPresenceGuild(conn) {
    const me = this.presence.get(conn);
    if (!me || !me.guildId) return me;
    if (me.userId && this.db &&
        typeof this.db.getGuildMembership === "function") {
      let m = null;
      try { m = this.db.getGuildMembership(me.userId); } catch (e) {}
      if (!m || String(m.guildId) !== String(me.guildId)) {
        me.guildId = null;
        me.guildName = null;
      }
    }
    return me;
  }
  guildHistoryFor(conn) {
    const me = this.verifyPresenceGuild(conn);
    if (!me || !me.guildId) return { type: "error", code: "no_guild" };
    return { type: "guild_chat_history", guildId: me.guildId,
      guildName: me.guildName, online: this.guildOnlineCount(me.guildId),
      messages: (this.guildChat.get(me.guildId) || []).slice() };
  }
  postGuildChat(conn, rawText) {
    const me = this.verifyPresenceGuild(conn); /* ninefix65-C */
    if (!me) return { error: "no_presence" };
    if (!me.guildId) return { error: "no_guild" };
    const text = cleanChatText(rawText, 200, true); /* ninefix68-C */
    if (!text) return { error: "empty_message" };
    const now = Date.now();
    const rate = this.presenceRateState(me); /* ninefix74-C */
    if (rate.lastGuildChatAt && now - rate.lastGuildChatAt < 700)
      return { error: "chat_rate_limited" };
    rate.lastGuildChatAt = now;
    const message = { id: "gc" + now.toString(36) + crypto.randomBytes(3).toString("hex"),
      playerId: me.playerId, name: me.name, avatar: me.avatar,
      effect: cleanEffect(me.effect), text, ts: now }; /* ninefix70-C */
    const list = this.guildChat.get(me.guildId) || [];
    list.push(message);
    while (list.length > 50) list.shift();
    this.guildChat.delete(me.guildId); /* ninefix64-D: refresh order */
    this.guildChat.set(me.guildId, list);
    this.capChatMap(this.guildChat, 2000,
      (k, list) => list.length <= 1); /* ninefix67-C */
    const ev = { type: "guild_chat", guildId: me.guildId,
      online: this.guildOnlineCount(me.guildId), message };
    /* ninefix66-C: re-verify recipients too (65C verified only the
       sender/history/directory) — a member who left/was removed
       over HTTP kept receiving guild chat until they acted.
       ninefix103-C: that re-verify was one db.getGuildMembership
       per online guildmate per message (probe: 500 online = 502
       calls, ~9.8ms CPU sqlite / ~3.2ms JSON per post; memberLimit
       0 is unlimited and the 700ms sender rate does not bound a
       guild with many senders). Batch it: one
       db.guildMemberIdsAmong for the distinct recipient userIds,
       same verdicts and same side effect (revoked presence loses
       guildId/guildName). No-userId presence keeps the old
       verifyPresenceGuild behaviour (unverifiable, left as-is);
       a db without the batch method, or a batch error, falls back
       to the exact per-recipient verify. */
    const candidates = [...this.presence]
      .filter(([, pr]) => pr.guildId === me.guildId);
    let memberIds = null;
    if (this.db && typeof this.db.guildMemberIdsAmong === "function") {
      try {
        memberIds = new Set(this.db.guildMemberIdsAmong(me.guildId,
          candidates.map(([, pr]) => pr.userId).filter(Boolean))
          .map(String));
      } catch (e) { memberIds = null; /* per-recipient fallback */ }
    }
    for (const [c, pr] of candidates) {
      if (!memberIds) {
        const checked = this.verifyPresenceGuild(c);
        if (checked && checked.guildId === me.guildId) c.send(ev);
      } else if (!pr.userId || memberIds.has(String(pr.userId))) {
        c.send(ev);
      } else {
        pr.guildId = null;
        pr.guildName = null;
      }
    }
    return { ok: true, message };
  }

  /* ---- player direct-message chat ---- */
  chatPairKey(a, b) { return [a, b].sort().join("|"); }
  chatPeerProfile(playerId) {
    const online = this.connsForPlayer(playerId)
      .map((c) => this.presence.get(c)).filter(Boolean)[0];
    const saved = this.chatProfiles.get(playerId) || {};
    return { playerId, name: (online && online.name) || saved.name || "玩家",
      avatar: (online && online.avatar) || saved.avatar || null,
      effect: cleanEffect((online && online.effect) || saved.effect),
      online: !!online,
      status: online ? this.presenceStatus(this.connsForPlayer(playerId)[0]) : "offline" };
  }
  chatDirectoryFor(conn) {
    const me = this.presence.get(conn);
    if (!me) return { type: "error", code: "no_presence" };
    const seen = new Set(), players = [];
    for (const [c, pr] of this.presence) {
      if (pr.playerId === me.playerId || seen.has(pr.playerId)) continue;
      seen.add(pr.playerId);
      players.push(this.publicPresence(c, pr));
      if (players.length >= 100) break;
    }
    /* ninefix66-C: cap at the 100 most recent conversations and
       resolve peer profiles only for those — the old code built a
       profile (two presence scans each) for every stored pair
       (up to 5000) and returned them all on every directory poll. */
    const raw = [];
    for (const [key, list] of this.playerChat) {
      const ids = key.split("|");
      if (!ids.includes(me.playerId) || !list.length) continue;
      const peerId = ids[0] === me.playerId ? ids[1] : ids[0];
      const last = list[list.length - 1];
      raw.push({ peerId,
        lastText: last.text, lastTs: last.ts, lastFromMe: last.from === me.playerId,
        unread: list.filter((m) => m.to === me.playerId && !m.read).length });
    }
    raw.sort((a, b) => b.lastTs - a.lastTs);
    const conversations = raw.slice(0, 100).map((c) => ({
      peer: this.chatPeerProfile(c.peerId), lastText: c.lastText,
      lastTs: c.lastTs, lastFromMe: c.lastFromMe, unread: c.unread }));
    return { type: "chat_directory", players, conversations };
  }
  chatHistoryFor(conn, toPlayerId) {
    const me = this.presence.get(conn);
    if (!me) return { type: "error", code: "no_presence" };
    const to = String(toPlayerId || "");
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(to) || to === me.playerId)
      return { type: "error", code: "bad_player_id" };
    const list = this.playerChat.get(this.chatPairKey(me.playerId, to)) || [];
    for (const m of list) if (m.to === me.playerId) m.read = true;
    return { type: "chat_history", peer: this.chatPeerProfile(to),
      messages: list.slice() };
  }
  postPlayerChat(conn, msg) {
    const me = this.presence.get(conn);
    if (!me) return { error: "no_presence" };
    const to = String((msg && msg.toPlayerId) || "");
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(to) || to === me.playerId)
      return { error: "bad_player_id" };
    const text = cleanChatText(msg && msg.text, 300, true); /* ninefix68-C */
    if (!text) return { error: "empty_message" };
    const now = Date.now();
    const rate = this.presenceRateState(me); /* ninefix74-C */
    if (rate.lastPlayerChatAt && now - rate.lastPlayerChatAt < 500)
      return { error: "chat_rate_limited" };
    rate.lastPlayerChatAt = now;
    if (!this.chatProfiles.has(to) && msg.toName) {
      /* ninefix66-C: cap here too — DMing fresh fake ids with a
         toName grew chatProfiles without bound (the cap only ran
         on presence_hello). */
      this.chatProfiles.set(to, { name: cleanDisplayName(msg.toName, "玩家"),
        avatar: /^(ajie|a0[1-9]|a10)$/.test(String(msg.toAvatar || "")) ? String(msg.toAvatar) : null,
        lastSeen: 0 });
      /* ninefix67-C: claimed-only profiles (lastSeen 0) evict before
         profiles of players who actually hello'd. */
      this.capChatMap(this.chatProfiles, 10000,
        (k, p) => !p || !p.lastSeen);
    }
    const message = { id: "dm" + now.toString(36) + crypto.randomBytes(3).toString("hex"),
      from: me.playerId, to, fromName: me.name, fromAvatar: me.avatar,
      fromEffect: cleanEffect(me.effect), /* ninefix70-C */
      text, ts: now, read: false };
    const key = this.chatPairKey(me.playerId, to);
    const list = this.playerChat.get(key) || [];
    list.push(message);
    while (list.length > 100) list.shift();
    this.playerChat.delete(key); /* ninefix64-D: refresh order */
    this.playerChat.set(key, list);
    /* ninefix67-C: disposable = one unread message whose recipient
       has never hello'd (see capChatMap). */
    this.capChatMap(this.playerChat, 5000, (k, l) => {
      if (l.length !== 1 || l[0].read) return false;
      const prof = this.chatProfiles.get(l[0].to);
      return !prof || !prof.lastSeen;
    });
    const targets = this.connsForPlayer(to);
    for (const c of targets)
      c.send({ type: "player_chat", message, peer: this.chatPeerProfile(me.playerId) });
    for (const c of this.connsForPlayer(me.playerId))
      c.send({ type: "player_chat_sent", message, delivered: targets.length > 0,
        peer: this.chatPeerProfile(to) });
    return { ok: true, message, delivered: targets.length > 0 };
  }

  /* ---- connection lifecycle ---- */
  handleConnection(conn, iceServers) {
    let room = null;
    let me = null;
    const err = (code) => conn.send({ type: "error", code });
    const sheriffDefaults = {};
    for (const b of Object.keys(DECKS)) sheriffDefaults[b] = sheriffEnabledFor(b);
    conn.send({ type: "welcome", boards: Object.keys(DECKS), iceServers,
      voice: "webrtc-mesh", sheriffEnabled: true, sheriffDefaults,
      matchmaking: { queue: true, guestQueueToken: true,
        queueTimeoutMs: this.queueTimeoutMs,
        counts: this.queueCounts() } });

    const bind = (r, p, extra, opts) => {
      /* Seated now: any queue entry for this account (incl. a dormant
         restored one) is done. Queue-matched entries are already
         removed before bind, so this is a no-op for them. */
      if (p.userId) this.removeQueueForUser(p.userId, "entered_room");
      /* ninefix68-C: seat the new conn BEFORE closing the stale
         socket. Closing first ran the old conn's close handler
         while it still owned the seat: a reconnecting lobby host
         was demoted and host handed to the next player, presence
         flickered false, and a takeover timer was armed — all for
         a routine page-navigation reconnect. With p.conn already
         pointing at the new conn, the stale handler sees
         me.conn !== conn and only cleans up its own presence. */
      const staleConn = p.conn && p.conn !== conn ? p.conn : null;
      room = r; me = p;
      this.connRoom.set(conn, r);
      p.conn = conn; p.connected = true;
      if (staleConn) { try { staleConn.close(4000); } catch (e) {} }
      /* ninefix65-C: lobby host disconnected while nobody else was
         connected (close handler had no one to hand host to), then
         a new player joins — the room had no connected host and
         could never start. Hand host to the joining player, same
         semantics as the close-handler transfer. */
      if (!r.started && !p.host) {
        const hostSeat = r.players.find((q) => q.host && !q.isBot);
        if (hostSeat && !hostSeat.connected) {
          hostSeat.host = false;
          p.host = true;
          p.ready = true;
        }
      }
      r.touchedAt = Date.now();
      if (r.game) r.game.onReconnect(p.seat);
      if (p._takeoverTimer) { clearTimeout(p._takeoverTimer); p._takeoverTimer = null; }
      conn.send(Object.assign({ type: "room_joined", code: r.code, board: r.board, size: r.size,
        seat: p.seat, token: p.token, host: p.host, public: !!r.public,
        hasPassword: !!r.pwHash }, extra || {}));
      conn.send(this.stateFor(r, p.seat));
      // Page navigation (lobby->night->day) reconnects: resend the
      // current private night prompt / speech turn / vote to this seat.
      if (r.game) { const ev = r.game.promptFor(p.seat); if (ev) conn.send(ev); }
      // Re-send private role on reconnect (owner only).
      if (r.started && p.role) {
        const ev = { type: "your_role", seat: p.seat, role: p.role };
        const mates = r.game ? r.game.wolfTeammates(p.seat)
          : wolfTeammatesFor(p, r.players);
        if (mates) ev.wolfTeammates = mates;
        if (r.game && r.game.familyMateFor(p))
          ev.familyMate = r.game.familyMateFor(p);
        conn.send(ev);
      }
      if (opts && opts.reconnect) {
        /* ninefix90-C: coalesced per seat (see
           broadcastSeatPresence); room_joined + own state above
           already went to the reconnecting player directly. */
        this.broadcastSeatPresence(r, p, true);
      } else {
        this.broadcast(r, { type: "presence", seat: p.seat, connected: true }, p.seat);
        this.broadcastState(r);
      }
    };

    const bindSpectator = (r, name) => {
      room = r; this.connRoom.set(conn, r);
      me = { seat: 0, spectator: true, name: cleanDisplayName(name, "觀眾"), conn };
      r.spectators.push(me);
      r.touchedAt = Date.now();
      conn.send({ type: "room_joined", code: r.code, board: r.board, size: r.size,
        seat: 0, spectator: true, host: false, public: !!r.public,
        hasPassword: !!r.pwHash });
      const st = this.stateFor(r, 0); st.spectator = true; conn.send(st);
      this.broadcastSpectatorState(r); /* ninefix89-C: coalesced */
    };
    conn.on("message", (text) => {
      /* ninefix80-C: count the RAW frame before parsing. The
         3000/10s bound lived in dispatch(), so frames that never
         reached dispatch — bad_json (up to the 1 MiB frame cap,
         parsed here and again in the index facade) and
         bad_message — earned a reply + parse CPU unboundedly
         (probe: 6000 bad_json = 6000 replies, 0 dispatch hits,
         while 6000 pings capped at 3000). Excess drops silently,
         like dispatch excess. _frameCounted is set by the index
         facade, which counts before ITS parse (kick_player never
         reaches this handler) — one frame, one hit. */
      if (!conn._frameCounted && this.rawMessageLimited(conn)) return;
      let msg;
      try { msg = JSON.parse(text); } catch (e) { err("bad_json"); return; }
      if (!msg || typeof msg.type !== "string") { err("bad_message"); return; }
      try { this.dispatch(msg, { conn, err, bind, bindSpectator, rawCounted: true, get room() { return room; }, get me() { return me; },
        setRoom: (r, p) => { room = r; me = p; } }); }
      catch (e) { err("server_error"); }
    });

    conn.on("close", () => {
      this.presence.delete(conn); this.connRoom.delete(conn); this.joinFails.delete(conn);
      this.removeQueueForConn(conn, "disconnect");
      if (!room || !me) return;
      if (me.spectator) {
        room.spectators = (room.spectators || []).filter((s) => s !== me);
        this.broadcastSpectatorState(room); /* ninefix89-C: coalesced */
        return;
      }
      if (me.conn !== conn) return;
      me.conn = null;
      me.connected = false;
      me.speaking = false;
      room.touchedAt = Date.now();
      if (room.started && room.game) {
        // Grace period before bot takeover so page navigation
        // (lobby->night->day) reconnecting within seconds keeps the
        // human's pending action instead of a bot playing it.
        const grace = this.config.takeoverGraceMs == null ? 20000 : this.config.takeoverGraceMs;
        const seat = me.seat, rm = room, pl = me;
        if (grace <= 0) room.game.onDisconnect(seat);
        else {
          pl._takeoverTimer = setTimeout(() => {
            pl._takeoverTimer = null;
            if (!pl.connected && rm.game) { rm.game.onDisconnect(seat); this.broadcastState(rm); }
          }, grace);
          if (pl._takeoverTimer.unref) pl._takeoverTimer.unref();
        }
      } else if (me.host) {
        // Lobby host left: hand host to next connected human.
        me.host = false;
        const next = room.players.find((p) => !p.isBot && p.connected);
        if (next) { next.host = true; next.ready = true; }
      }
      /* ninefix90-C: presence + voice-leave + state, coalesced
         per seat under reconnect/close churn (leading edge
         immediate, so a lone disconnect — incl. the host
         transfer above — still lands at once). */
      this.broadcastSeatPresence(room, me, false);
    });
  }

  /* ninefix65-C: 30 room creations / min / IP (fake/unit conns
     without clientIp are not limited here; the global room cap in
     createRoom still applies). */
  roomCreateLimited(conn) {
    const ip = conn && typeof conn.clientIp === "string" && conn.clientIp
      ? conn.clientIp : null;
    if (!ip) return false;
    const now = Date.now(), cutoff = now - 60000;
    const list = (this.roomCreates.get(ip) || []).filter((t) => t > cutoff);
    if (list.length >= 30) { this.roomCreates.set(ip, list); return true; }
    list.push(now);
    this.roomCreates.set(ip, list);
    if (this.roomCreates.size > 10000) {
      for (const [k, v] of this.roomCreates) {
        const kept = v.filter((t) => t > cutoff);
        if (kept.length) this.roomCreates.set(k, kept);
        else this.roomCreates.delete(k);
      }
    }
    return false;
  }

  /* ninefix68-C: room-code enumeration bound. Failed join /
     spectate / reconnect lookups were unlimited (per-conn dispatch
     cap only, and conns churn), so the 6-char code space could be
     swept to find private rooms to password-guess / public rooms
     to grief. Only failures count; 120/min/IP is far above venue
     typos. Unit conns without clientIp are unaffected. */
  lookupRateLimited(conn) {
    const ip = conn && typeof conn.clientIp === "string" && conn.clientIp
      ? conn.clientIp : null;
    if (!ip) return false;
    const cutoff = Date.now() - 60000;
    const list = (this.roomLookupFails.get(ip) || [])
      .filter((t) => t > cutoff);
    this.roomLookupFails.set(ip, list);
    return list.length >= 120;
  }
  noteLookupFailure(conn) {
    const ip = conn && typeof conn.clientIp === "string" && conn.clientIp
      ? conn.clientIp : null;
    if (!ip) return;
    const now = Date.now(), cutoff = now - 60000;
    const list = (this.roomLookupFails.get(ip) || [])
      .filter((t) => t > cutoff);
    list.push(now);
    this.roomLookupFails.set(ip, list);
    if (this.roomLookupFails.size > 10000) {
      for (const [k, v] of this.roomLookupFails) {
        const kept = v.filter((t) => t > cutoff);
        if (kept.length) this.roomLookupFails.set(k, kept);
        else this.roomLookupFails.delete(k);
      }
    }
  }

  /* 私房密碼閘：連錯 5 次鎖 60 秒（4 位密碼防 brute force） */
  gatedPassword(conn, room, password) {
    /* ninefix63-D: key by client IP + room code when the connection
       layer supplies conn.clientIp, so reconnecting does not reset
       the 5-try lock (4-digit password brute force). Fake/unit conns
       without clientIp keep the per-conn key. */
    const key = conn && typeof conn.clientIp === "string" && conn.clientIp
      ? "ip:" + conn.clientIp + ":" + room.code : conn;
    const rec = this.joinFails.get(key);
    if (rec && rec.until > Date.now()) return "too_many_attempts";
    const pwErr = this.checkRoomPassword(room, password);
    if (pwErr === "wrong_password") {
      const next = { count: (rec ? rec.count : 0) + 1, until: 0 };
      if (next.count >= 5) { next.until = Date.now() + 60000; next.count = 0; }
      this.joinFails.set(key, next);
      if (this.joinFails.size > 10000) { /* bound memory under attack */
        const now = Date.now();
        for (const [k, v] of this.joinFails) {
          if (!v.until || v.until <= now) this.joinFails.delete(k);
        }
      }
    } else if (!pwErr) this.joinFails.delete(key);
    return pwErr;
  }

  /* ninefix65-C: global per-conn message bound. Individual
     channels had limits, but unknown_type/ping/invite_decline
     floods each earned a reply + JSON work unboundedly. Voice
     mesh bursts are the heaviest legit sender (600/10s cap
     there); 3000/10s leaves ample headroom. Excess is dropped
     silently — replying would keep the amplification.
     ninefix80-C: factored out so the raw-frame entry points
     (handleConnection, index facade) count BEFORE JSON.parse;
     dispatch() still counts direct callers. */
  rawMessageLimited(conn) {
    const now = Date.now();
    const hits = conn._dispatchHits || (conn._dispatchHits = []);
    /* ninefix80-C: hits are appended in time order, so prune the
       expired prefix by binary search + splice instead of a full
       filter() copy per frame — at the 3000 cap the filter itself
       cost ~0.5ms/frame, so excess flood frames stayed expensive
       even when dropped. */
    const cutoff = now - 10000;
    let lo = 0, hi = hits.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (hits[mid] <= cutoff) lo = mid + 1; else hi = mid;
    }
    if (lo) hits.splice(0, lo);
    if (hits.length >= 3000) return true;
    hits.push(now);
    return false;
  }

  /* ninefix81-C: queue_status / queue_leave sub-limit. The
     queue_status fallback returns the same queueCounts() payload
     (all 40 boards + a full queue scan + prune) that 79C bounded
     to 120/min/IP on GET /api/matchmaking/queues, and both
     handlers resolve auth/guest tokens and scan matchQueue — but
     on WS they only paid the 3000/10s raw-frame budget, i.e.
     18,000/min/conn (probe: 6000 queue_status = 3000 replies,
     3000 queueCounts calls, 7.8 MiB egress in one 10s window),
     a 150x bypass of the HTTP bound from a single conn. The
     frontend sends queue_status only to reclaim after a reconnect
     and queue_leave on a tap, so the directory/history standard
     120/min/conn, shared by both, is generous. */
  queueReadLimited(conn) {
    const now = Date.now();
    conn._queueReadHits = (conn._queueReadHits || [])
      .filter((t) => now - t < 60000);
    if (conn._queueReadHits.length >= 120) return true;
    conn._queueReadHits.push(now);
    return false;
  }

  /* ninefix82-C: invite-respond sub-limit. room_invite_accept /
     room_invite_decline had NO sub-limit (only the 3000/10s
     raw-frame budget = 18,000/min/conn), and each bogus attempt
     resolved the auth token (JWT verify + DB lookup) then called
     respondRoomInvite once per candidate identity — every call
     pruneRoomInvites()-scans the whole invites map. The legacy
     invite_decline was the same shape: its 10/min identity bound
     is only counted AFTER the prune + hasPending full-map scans,
     and only when a pending invite exists, so no-pending floods
     never counted at all. Probe at a 5,000-entry invites map
     (15-min keep window; ~34 identities at the 10/min WS invite
     cap fill it): 6000 bogus room_invite_decline = 3000 replies,
     6000 prune scans, 30M entries scanned, ~2.4s event-loop CPU
     in one 10s window from ONE conn (invite_decline: 3000
     replies, ~2.6s) — four conns saturate the process. The HTTP
     accept/decline twins already pay the 30/min/user social
     write pool, and the frontend sends these only on a tap, so
     30/min/conn shared by all three is generous. Counted at
     handler entry, before any token resolve or map scan. */
  inviteRespondLimited(conn) {
    const now = Date.now();
    conn._inviteRespondHits = (conn._inviteRespondHits || [])
      .filter((t) => now - t < 60000);
    if (conn._inviteRespondHits.length >= 30) return true;
    conn._inviteRespondHits.push(now);
    return false;
  }

  /* ninefix88-C: lobby toggle sub-limit. Same-value repeats were
     already silent (63D ready, 66C host_mute), but ALTERNATING the
     value bypassed both guards: every flip fanned a full
     broadcastState (a fresh stateFor per player + per spectator)
     to the whole room, bounded only by the 3000/10s raw-frame
     budget. Probe (12 players + 20 spectators): 3000 alternating
     ready flips from ONE guest conn = 96,000 room_state sends,
     ~338 MiB egress, 0 limited; host_mute alternating was the
     same plus 3000 mic_control broadcasts (~345 MiB). The
     frontend sends ready/host_mute only on a tap, so 30 ready
     flips/min/seat and 60 host_mute flips/min/seat (a host may
     mute + unmute a full 12P room) are generous. Counted on the
     seat object, so reconnecting does not reset the budget; only
     real state changes count, same-value repeats stay free. */
  toggleLimited(me, key, limitPerMin) {
    const now = Date.now();
    me[key] = (me[key] || []).filter((t) => now - t < 60000);
    if (me[key].length >= limitPerMin) return true;
    me[key].push(now);
    return false;
  }

  dispatch(msg, ctx) {
    const { conn, err } = ctx;
    if (!(ctx && ctx.rawCounted) && this.rawMessageLimited(conn)) return;
    switch (msg.type) {
      case "ping": conn.send({ type: "pong" }); return;
      case "create_room": {
        if (ctx.me) return err("already_in_room");
        if (this.roomCreateLimited(conn)) {
          return err("room_create_rate_limited"); /* ninefix65-C */
        }
        const r = this.createRoom(msg.board, msg.name, msg.avatar,
          msg.public === true && !msg.password, msg.password || null,
          msg.sheriff, this.resolveUserId(msg.authToken), msg.effect, msg.outfit, msg.pet);
        if (r.error) return err(r.error);
        this.removeQueueForConn(conn, "entered_room");
        ctx.bind(r.room, r.player);
        return;
      }
      case "quick_match": {
        if (ctx.me) return err("already_in_room");
        if (this.roomCreateLimited(conn)) {
          return err("room_create_rate_limited"); /* ninefix65-C */
        }
        const r = this.quickMatch(msg.board, msg.name, msg.avatar, msg.sheriff,
          this.resolveUserId(msg.authToken), msg.effect, msg.outfit, msg.pet);
        if (r.error) return err(r.error);
        this.removeQueueForConn(conn, "entered_room");
        ctx.bind(r.room, r.player, { matched: !!r.matched, quickMatch: true });
        return;
      }
      case "spectate_room": {
        if (ctx.me) return err("already_in_room");
        if (this.lookupRateLimited(conn)) {
          return err("room_lookup_rate_limited"); /* ninefix68-C */
        }
        const room = this.rooms.get(String(msg.code || "").toUpperCase());
        if (!room) { this.noteLookupFailure(conn); return err("room_not_found"); }
        if ((room.spectators || []).length >= 100) {
          return err("spectator_full"); /* ninefix64-D: broadcast fan-out cap */
        }
        const pwErr = this.gatedPassword(conn, room, msg.password);
        if (pwErr) return err(pwErr);
        this.removeQueueForConn(conn, "entered_room");
        ctx.bindSpectator(room, msg.name);
        return;
      }
      case "join_room": {
        if (ctx.me) return err("already_in_room");
        if (this.lookupRateLimited(conn)) {
          return err("room_lookup_rate_limited"); /* ninefix68-C */
        }
        const room = this.rooms.get(String(msg.code || "").toUpperCase());
        if (!room) { this.noteLookupFailure(conn); return err("room_not_found"); }
        if (room && room.pwHash) {
          const pwErr = this.gatedPassword(conn, room, msg.password);
          if (pwErr) return err(pwErr);
        }
        const r = this.joinRoom(msg.code, msg.name, msg.avatar, msg.password,
          this.resolveUserId(msg.authToken), msg.effect, msg.outfit, msg.pet);
        if (r.error) return err(r.error);
        this.removeQueueForConn(conn, "entered_room");
        ctx.bind(r.room, r.player);
        return;
      }
      case "reconnect": {
        if (ctx.me) return err("already_in_room");
        if (this.lookupRateLimited(conn)) {
          return err("room_lookup_rate_limited"); /* ninefix68-C */
        }
        if (!this.rooms.has(String(msg.code || "").toUpperCase())) {
          this.noteLookupFailure(conn);
          return err("room_not_found");
        }
        const r = this.reconnect(msg.code, msg.token);
        if (r.error) return err(r.error);
        /* ninefix76-C: reclaiming a disconnected seat while the
           same account is connected in another seat would recreate
           the dual-seat identity leak; the seat stays disconnected
           (prev-token grace still covers a retry once the other
           seat leaves). */
        if (r.player.userId &&
            this.seatedConnectedUser(r.player.userId, r.player)) {
          return err("already_in_room");
        }
        /* Seat-token holder may bind their registered account late
           (e.g. logged in after joining); never rebind to another,
           and never bind an account already seated connected
           elsewhere (ninefix76-C dual-seat via guest seat). */
        if (!r.player.userId) {
          const uid = this.resolveUserId(msg.authToken);
          if (uid && !this.seatedConnectedUser(uid, r.player)) {
            r.player.userId = uid;
          }
        }
        /* ninefix70-C: re-equipping between sessions updates the
           seat on reconnect (bind broadcastState shows everyone). */
        if (msg.effect !== undefined) {
          r.player.effect = cleanEffect(msg.effect); if(msg.outfit!==undefined)r.player.outfit=cleanOutfit(msg.outfit); if(msg.pet!==undefined)r.player.pet=cleanPet(msg.pet);
        }
        /* ninefix70-C: a homepage rename between sessions updates
           the seat name on reconnect the same way (the seat kept
           the join-time name forever otherwise). */
        if (typeof msg.name === "string" && msg.name.trim()) {
          r.player.name = cleanDisplayName(msg.name, r.player.name);
        }
        this.removeQueueForConn(conn, "entered_room");
        ctx.bind(r.room, r.player, undefined,
          { reconnect: true }); /* ninefix90-C */
        return;
      }
    }
    if (msg.type === "presence_hello") {
      /* ninefix65-C: hello flood bound per conn (each hello can mint
         a binding/profile and triggers queue reclaim scans). Page
         navigation re-hellos on a fresh conn, so 30/min/conn is
         generous. */
      const helloNow = Date.now();
      conn._helloHits = (conn._helloHits || [])
        .filter((t) => helloNow - t < 60000);
      if (conn._helloHits.length >= 30) {
        return err("presence_rate_limited");
      }
      conn._helloHits.push(helloNow);
      const pid = String(msg.playerId || "");
      if (!/^[A-Za-z0-9_-]{6,64}$/.test(pid)) return err("bad_player_id");
      /* Guild channel membership is server-verified when the host
         provides resolveGuild(authToken): a client-claimed guildId
         is ignored, so nobody can read/post in a guild they are not
         a member of. Without the resolver (unit tests) the claimed
         guild is kept for legacy local/demo channels. */
      let guildId = String(msg.guildId || "").slice(0, 64) || null;
      let guildName = String(msg.guildName || "").slice(0, 40) || null;
      if (typeof this.config.resolveGuild === "function") {
        let verified = null;
        try { verified = this.config.resolveGuild(msg.authToken); }
        catch (e) { verified = null; }
        guildId = verified ? String(verified.id).slice(0, 64) : null;
        guildName = verified ? String(verified.name).slice(0, 40) : null;
      }
      /* Batch 5C: bind presence to the verified account when a valid
         authToken is presented. The claimed playerId stays for legacy
         local-id invites/directory, but friends online status and
         account invites key off userId only (server-verified). */
      const userId = this.resolveUserId(msg.authToken);
      /* ninefix64-D: presence-token binding (see constructor). A
         token-capable client always sends the field (null on first
         hello); the server issues + binds then, and presence_ok
         returns the token to this conn only for localStorage. */
      const tokenCapable = Object.prototype.hasOwnProperty
        .call(msg, "presenceToken");
      const presented = typeof msg.presenceToken === "string" &&
        /^pt_[A-Za-z0-9_-]{43}$/.test(msg.presenceToken)
        ? msg.presenceToken : null;
      const presentedHash = presented
        ? crypto.createHash("sha256").update(presented).digest("hex")
        : null;
      let binding = this.presenceBindings.get(pid) || null;
      if (binding &&
          Date.now() - binding.updatedAt > 30 * 24 * 3600 * 1000) {
        this.presenceBindings.delete(pid); binding = null;
      }
      let issuedToken = null;
      if (binding) {
        const hashOk = presentedHash && presentedHash.length ===
            binding.hash.length &&
          crypto.timingSafeEqual(Buffer.from(presentedHash),
            Buffer.from(binding.hash));
        if (hashOk) {
          binding.updatedAt = Date.now();
          if (userId && !binding.userId) binding.userId = userId;
          issuedToken = presented;
        } else if (userId && binding.userId === userId) {
          /* Verified account owner lost the device token: reissue. */
          issuedToken = "pt_" + crypto.randomBytes(32).toString("base64url");
          binding.hash = crypto.createHash("sha256")
            .update(issuedToken).digest("hex");
          binding.updatedAt = Date.now();
        } else {
          return err("presence_id_taken");
        }
      } else if (tokenCapable) {
        /* ninefix65-C: NEVER evict a live binding to make room. The
           old capMap eviction let an attacker mint 20k fresh
           playerIds, evict the victim's binding, then claim the
           victim's playerId and read their DM history. Fail closed:
           prune expired bindings, and if still full, refuse the new
           binding (presence still works unbound-legacy style only
           when the client did not ask for a token — token-capable
           clients get an explicit error, never a silent downgrade
           that a later claim could exploit). */
        if (this.presenceBindings.size >= 20000) {
          const cutoff = Date.now() - 30 * 24 * 3600 * 1000;
          for (const [k, v] of this.presenceBindings) {
            if (v.updatedAt < cutoff) this.presenceBindings.delete(k);
          }
        }
        if (this.presenceBindings.size >= 20000) {
          return err("presence_capacity");
        }
        /* ninefix66-C: minting fresh bindings is how the 20k table
           fills and locks every new player out (fail-closed above).
           Bound new-binding mints per IP (120/min is far above a
           venue NAT of first-time hellos); existing bindings and
           unit conns without clientIp are unaffected. */
        if (conn && typeof conn.clientIp === "string" && conn.clientIp) {
          const mintNow = Date.now(), mintCutoff = mintNow - 60000;
          const mints = (this.bindingMints.get(conn.clientIp) || [])
            .filter((t) => t > mintCutoff);
          if (mints.length >= 120) {
            this.bindingMints.set(conn.clientIp, mints);
            return err("presence_rate_limited");
          }
          mints.push(mintNow);
          this.bindingMints.set(conn.clientIp, mints);
          if (this.bindingMints.size > 10000) {
            for (const [k, v] of this.bindingMints) {
              const kept = v.filter((t) => t > mintCutoff);
              if (kept.length) this.bindingMints.set(k, kept);
              else this.bindingMints.delete(k);
            }
          }
        }
        issuedToken = "pt_" + crypto.randomBytes(32).toString("base64url");
        this.presenceBindings.set(pid, {
          hash: crypto.createHash("sha256").update(issuedToken)
            .digest("hex"),
          userId: userId || null, updatedAt: Date.now() });
      }
      this.presence.set(conn, {
        playerId: pid,
        userId,
        name: cleanDisplayName(msg.name, "玩家"), /* ninefix66-C */
        avatar: /^(ajie|a0[1-9]|a10)$/.test(String(msg.avatar || "")) ? String(msg.avatar) : null,
        effect: cleanEffect(msg.effect), outfit: cleanOutfit(msg.outfit), pet: cleanPet(msg.pet),
        guildId,
        guildName,
        /* ninefix74-C: rate limits live in presenceRates keyed by
           identity — re-hello (64D) and extra conns alike share
           one budget, so neither resets it. */
      });
      this.chatProfiles.delete(pid); /* ninefix64-D: refresh order */
      this.chatProfiles.set(pid, { name: this.presence.get(conn).name,
        avatar: this.presence.get(conn).avatar,
        effect: this.presence.get(conn).effect, /* ninefix70-C */
        lastSeen: Date.now() });
      this.capChatMap(this.chatProfiles, 10000, /* ninefix67-C */
        (k, p) => !p || !p.lastSeen);
      conn.send(Object.assign({ type: "presence_ok", playerId: pid,
        userId, verified: !!userId },
        issuedToken ? { presenceToken: issuedToken } : {}));
      /* Batch 7A/9C: reconnecting owner reclaims a dormant restored
         queue entry — queue_state (or queue_matched) follows.
         Registered identity first; a guest token reclaims its own
         entry even if the client has since logged in. */
      if (!ctx.me) {
        const r = userId
          ? this.reclaimQueue(conn, ctx.bind, userId) : null;
        if (!r) this.reclaimGuestQueue(conn, ctx.bind,
          msg.guestQueueToken);
      }
      return;
    }
    if (msg.type === "invite_directory" ||
        msg.type === "chat_directory") {
      /* ninefix68-C: both directory calls scan presence (and
         chat_directory every stored DM pair) — at the 3000/10s
         dispatch cap one conn could force ~15M scan steps per
         10s. 120/min/conn is far above any polling cadence. */
      const dirNow = Date.now();
      conn._directoryHits = (conn._directoryHits || [])
        .filter((t) => dirNow - t < 60000);
      if (conn._directoryHits.length >= 120) {
        return err("directory_rate_limited");
      }
      conn._directoryHits.push(dirNow);
      if (msg.type === "chat_directory") {
        conn.send(this.chatDirectoryFor(conn));
        return;
      }
    }
    if (msg.type === "invite_directory") {
      /* ninefix64-D: guild membership comes from the caller's verified
         presence, never a client-claimed guildId (anyone could list a
         guild's online members by naming it). */
      const mePr = this.verifyPresenceGuild(conn); /* ninefix65-C */
      conn.send(this.directoryFor(conn, msg.friendIds,
        mePr ? mePr.guildId : null));
      return;
    }
    if (msg.type === "guild_chat_history" ||
        msg.type === "chat_history") {
      /* ninefix73-C: history replies are the largest read payloads
         (100 DM msgs / 50 guild msgs + presence scan) but had no
         per-conn bound — at the 3000/10s dispatch cap one conn
         pulled ~13MB/s of egress (probe: 500 req = 21.5MiB).
         Directory got 120/min in 68C; history is only fetched when
         a conversation opens, so the same bound is generous. */
      const histNow = Date.now();
      conn._historyHits = (conn._historyHits || [])
        .filter((t) => histNow - t < 60000);
      if (conn._historyHits.length >= 120) {
        return err("history_rate_limited");
      }
      conn._historyHits.push(histNow);
      if (msg.type === "guild_chat_history") {
        conn.send(this.guildHistoryFor(conn));
      } else {
        conn.send(this.chatHistoryFor(conn, msg.toPlayerId));
      }
      return;
    }
    if (msg.type === "guild_chat") {
      const r = this.postGuildChat(conn, msg.text);
      if (r.error) return err(r.error);
      return;
    }
    if (msg.type === "player_chat") {
      const r = this.postPlayerChat(conn, msg);
      if (r.error) return err(r.error);
      return;
    }
    if (msg.type === "queue_join") {
      if (ctx.me) return err("already_in_room");
      /* ninefix66-C: board-switch re-joins each rewrite the queue
         row in the DB; bound to 30/min/conn (legit switching is a
         handful). Duplicate same-board joins count too. */
      const qNow = Date.now();
      conn._queueJoinHits = (conn._queueJoinHits || [])
        .filter((t) => qNow - t < 60000);
      if (conn._queueJoinHits.length >= 30) {
        return err("queue_rate_limited");
      }
      conn._queueJoinHits.push(qNow);
      const r = this.joinQueue(conn, ctx.bind, msg);
      if (r.error) return err(r.error);
      return;
    }
    if (msg.type === "queue_leave") {
      if (this.queueReadLimited(conn)) { /* ninefix81-C */
        return err("queue_rate_limited");
      }
      const leaveUid = this.resolveUserId(msg.authToken);
      const entry = this.matchQueue.find((e) => e.conn === conn) ||
        (leaveUid
          ? this.matchQueue.find((e) => e.userId === leaveUid) : null) ||
        this.findQueueByGuestHash(
          this.guestQueueTokenHash(msg.guestQueueToken));
      if (!entry) return err("not_queued");
      const board = entry.board;
      this.removeQueueEntry(entry, "cancel");
      conn.send({ type: "queue_left", board,
        queued: this.liveQueueGroup(entry.key).length });
      return;
    }
    if (msg.type === "queue_status") {
      if (this.queueReadLimited(conn)) { /* ninefix81-C */
        return err("queue_rate_limited");
      }
      const entry = this.matchQueue.find((e) => e.conn === conn);
      if (entry) { conn.send(this.queueStateFor(entry, true)); return; }
      /* ninefix65-C: a seated conn must not reclaim a queue entry —
         reclaim binds this conn into a second room, orphaning the
         first seat as forever-connected (no bot takeover, room
         never swept). presence_hello already guarded this. */
      if (ctx.me) {
        conn.send({ type: "queue_counts", counts: this.queueCounts() });
        return;
      }
      /* Batch 7A/9C reclaim: verified owner (authToken) or guest
         token holder sees / revives their restored queue entry
         after a server restart. */
      const uid = this.resolveUserId(msg.authToken);
      const r = (uid ? this.reclaimQueue(conn, ctx.bind, uid) : null) ||
        this.reclaimGuestQueue(conn, ctx.bind, msg.guestQueueToken);
      if (r && !r.matched && r.liveElsewhere) {
        conn.send(this.queueStateFor(r.entry));
      } else if (!r) {
        conn.send({ type: "queue_counts", counts: this.queueCounts() });
      }
      /* r.matched: queue_matched + room_joined already sent;
         otherwise reclaim broadcast the queue_state. */
      return;
    }
    if (msg.type === "room_invite_accept" ||
        msg.type === "room_invite_decline") {
      if (this.inviteRespondLimited(conn)) { /* ninefix82-C */
        return err("invite_rate_limited");
      }
      const mePr = this.presence.get(conn);
      /* ninefix66-C: try every identity this conn can prove —
         invites are addressed to the verified userId when known,
         but a presence hello without authToken only carried the
         legacy playerId, so accept failed even with a valid
         authToken in this very message. */
      const myIds = [...new Set([
        this.resolveUserId(msg.authToken),
        mePr && mePr.userId, mePr && mePr.playerId,
      ].filter(Boolean))];
      if (!myIds.length) return err("no_presence");
      const accept = msg.type === "room_invite_accept";
      let r = { error: "invite_not_found" };
      for (const id of myIds) {
        r = this.respondRoomInvite(msg.inviteId, id, accept,
          mePr ? mePr.name : null);
        if (!r.error || r.error !== "invite_not_found") break;
      }
      if (r.error) return err(r.error);
      conn.send(Object.assign(
        { type: accept ? "invite_accepted" : "invite_declined" },
        this.roomInviteView(r.invite)));
      return;
    }
    if (msg.type === "invite_decline") {
      if (this.inviteRespondLimited(conn)) { /* ninefix82-C */
        return err("invite_rate_limited");
      }
      const mePr = this.presence.get(conn);
      /* ninefix65-C: was callable with no presence at all, unlimited,
         spraying invite_declined at any playerId. Require presence,
         a matching pending stored invite, and the same 10/min bound
         as room_invite. */
      if (!mePr) return err("no_presence");
      this.pruneRoomInvites(); /* ninefix66-C: expired != pending */
      {
        const myIds0 = [mePr.userId, mePr.playerId].filter(Boolean);
        const hasPending = [...this.roomInvites.values()].some((inv) =>
          inv.status === "pending" && myIds0.includes(inv.toId) &&
          (inv.fromId === String(msg.toPlayerId || "") ||
            this.connsForPlayer(inv.fromId)
              .some((c) => this.presence.get(c) &&
                this.presence.get(c).playerId ===
                  String(msg.toPlayerId || ""))));
        if (!hasPending) return err("invite_not_found");
        const declineNow = Date.now();
        const rate = this.presenceRateState(mePr); /* ninefix74-C */
        rate.declines = rate.declines
          .filter((t) => declineNow - t < 60000);
        if (rate.declines.length >= 10) {
          return err("invite_rate_limited");
        }
        rate.declines.push(declineNow);
      }
      /* Legacy decline (no inviteId): also close any matching pending
         stored invite so the inviter's outgoing list is truthful. */
      if (mePr) {
        const myIds = [mePr.userId, mePr.playerId].filter(Boolean);
        for (const inv of this.roomInvites.values()) {
          if (inv.status === "pending" && myIds.includes(inv.toId) &&
              (inv.fromId === String(msg.toPlayerId || "") ||
               this.connsForPlayer(inv.fromId)
                 .some((c) => this.presence.get(c) &&
                   this.presence.get(c).playerId ===
                     String(msg.toPlayerId || "")))) {
            inv.status = "declined"; inv.respondedAt = Date.now();
            this.persistInvite(inv);
          }
        }
      }
      for (const c of this.connsForPlayer(String(msg.toPlayerId || "")))
        c.send({ type: "invite_declined", fromName: mePr ? mePr.name : "玩家",
          fromPlayerId: mePr ? mePr.playerId : null });
      return;
    }
    const room = ctx.room, me = ctx.me;
    if (!room || !me) return err("not_in_room");
    if (me.spectator && msg.type !== "leave") return err("spectator_only");
    room.touchedAt = Date.now();
    switch (msg.type) {
      case "ready": {
        if (room.started) return err("game_started");
        const ready = msg.ready !== false;
        if (me.ready !== ready) { /* ninefix63-D: no state flood on repeats */
          /* ninefix88-C: alternating flips each broadcastState to
             the whole room — bound real changes per seat. A
             limited flip leaves the state untouched, so the room
             view stays truthful and the tap can be retried. */
          if (this.toggleLimited(me, "_readyToggleHits", 30)) {
            return err("ready_rate_limited");
          }
          me.ready = ready;
          this.broadcastState(room);
        }
        return;
      }
      case "dodge_role": {
        if (room.started) return err("game_started");
        const role = msg.role == null ? null : String(msg.role);
        if (role !== null && !DECKS[room.board].includes(role)) return err("bad_role");
        /* 2027-01-01 迴避改制：保證派牌唔派中，迴避同一身份人數唔可以
           多過牌堆非該身份張數，否則數學上無解；滿咗拒絕，client 清預留唔扣卡。 */
        if (role !== null) {
          const deck = DECKS[room.board];
          const capacity = deck.length - deck.filter((r) => r === role).length;
          const others = room.players.filter((p) => p !== me && !p.isBot && p.dodgeRole === role).length;
          if (others >= capacity) return err("dodge_full");
        }
        me.dodgeRole = role;
        conn.send({ type: "dodge_role_set", role });
        return;
      }
      case "start": {
        const r = this.startGame(room, me.seat);
        if (r.error) return err(r.error);
        return;
      }
      case "host_mute": {
        if (!me.host) return err("host_only");
        const target = room.players.find((q) => q.seat === msg.seat && !q.isBot);
        if (!target) return err("bad_target");
        if (target.seat === me.seat) return err("bad_target");
        /* ninefix66-C: repeat host_mute with the same value fanned
           mic_control + full broadcastState to room+spectators
           unboundedly (ready already had this guard). */
        if (target.hostMuted === (msg.muted !== false)) return;
        /* ninefix88-C: same alternating-flip fan-out as ready,
           plus a mic_control broadcast per flip. */
        if (this.toggleLimited(me, "_hostMuteToggleHits", 60)) {
          return err("host_mute_rate_limited");
        }
        target.hostMuted = msg.muted !== false;
        if (target.hostMuted) { target.muted = true; target.speaking = false; }
        this.broadcast(room, { type: "mic_control", seat: target.seat,
          hostMuted: target.hostMuted, micAllowed: this.micAllowed(room, target),
          bySeat: me.seat });
        this.broadcastState(room);
        return;
      }
      case "host_speech_next": {
        if (!me.host) return err("host_only");
        if (!room.game || !TURN_PHASES.includes(room.game.phase)) return err("not_speech");
        const cur = room.game.currentSpeaker();
        if (cur === null) return err("not_speech");
        room.game.speechDone(cur, true);
        this.broadcastState(room);
        return;
      }
      case "night_action": {
        if (!room.game) return err("not_started");
        const r = room.game.submitNightAction(me.seat, msg.action || {}, false);
        if (r.error) return err(r.error);
        conn.send({ type: "action_ok", kind: (msg.action || {}).kind || null });
        return;
      }
      case "shot_action": {
        if (!room.game) return err("not_started");
        const r = room.game.submitShot(me.seat, msg.target, false);
        if (r.error) return err(r.error);
        conn.send({ type: "action_ok", kind: "shot" });
        return;
      }
      case "speech_done": {
        if (!room.game) return err("not_started");
        const r = room.game.speechDone(me.seat, false);
        if (r.error) return err(r.error);
        return;
      }
      case "vote": {
        if (!room.game) return err("not_started");
        const r = room.game.submitVote(me.seat, msg.target, false);
        if (r.error) return err(r.error);
        conn.send({ type: "vote_ok", target: msg.target });
        return;
      }
      case "action": {
        // Generic action channel: {type:"action", action:"sheriff_signup", ...}
        const action = String(msg.action || "");
        const known = ["sheriff_signup", "sheriff_withdraw", "sheriff_vote",
          "badge_transfer", "wolf_boom", "knight_duel", "end_speech",
          "speech_done", "vote", "speech_direction", "day_choice"];
        if (!known.includes(action)) return err("unknown_action");
        return this.dispatch(Object.assign({}, msg, { type: action }), ctx);
      }
      case "sheriff_signup": {
        if (!room.game) return err("not_started");
        const r = room.game.submitSheriffSignup(me.seat, msg.run === true, false);
        if (r.error) return err(r.error);
        conn.send({ type: "action_ok", kind: "sheriff_signup" });
        this.broadcastState(room);
        return;
      }
      case "sheriff_withdraw": {
        if (!room.game) return err("not_started");
        const r = room.game.submitSheriffWithdraw(me.seat, false);
        if (r.error) return err(r.error);
        conn.send({ type: "action_ok", kind: "sheriff_withdraw" });
        return;
      }
      case "sheriff_vote": {
        if (!room.game) return err("not_started");
        const r = room.game.submitSheriffVote(me.seat, msg.target, false);
        if (r.error) return err(r.error);
        conn.send({ type: "action_ok", kind: "sheriff_vote" });
        return;
      }
      case "badge_transfer": {
        if (!room.game) return err("not_started");
        const r = room.game.submitBadgeTransfer(me.seat, msg.target, false);
        if (r.error) return err(r.error);
        conn.send({ type: "action_ok", kind: "badge_transfer" });
        return;
      }
      case "wolf_boom": {
        if (!room.game) return err("not_started");
        const r = room.game.submitWolfBoom(me.seat, msg.target || 0, false);
        if (r.error) return err(r.error);
        conn.send({ type: "action_ok", kind: "wolf_boom" });
        return;
      }
      case "knight_duel": {
        if (!room.game) return err("not_started");
        const r = room.game.submitKnightDuel(me.seat, msg.target, false);
        if (r.error) return err(r.error);
        conn.send({ type: "action_ok", kind: "knight_duel" });
        return;
      }
      case "end_speech": {
        if (!room.game) return err("not_started");
        const r = room.game.speechDone(me.seat, false);
        if (r.error) return err(r.error);
        return;
      }
      case "speech_direction": {
        if (!room.game) return err("not_started");
        const r = room.game.submitSpeechDirection(me.seat, msg.direction, false);
        if (r.error) return err(r.error);
        conn.send({ type: "action_ok", kind: "speech_direction" });
        return;
      }
      case "day_choice": {
        // 白天選擇通道：王子發動/唔發動、狼女/聖徒方向帶走、
        // 復仇者刺殺目標 (target)。
        if (!room.game) return err("not_started");
        /* ninefix84-C: forward msg.target — the revenge （復仇者）
           day-choice is the only kind keyed by a target seat, and
           dropping it here made every human revenge assassination
           arrive at the engine as target 0 （放棄）: the skill was
           consumed, nobody died, and the solo-win line could never
           be taken by a real player. Engine tests called
           submitDayChoice directly, so the dispatch drop was
           invisible. The engine still validates the target
           (integer, alive, not self) before applying. */
        const r = room.game.submitDayChoice(me.seat,
          { kind: msg.kind, activate: msg.activate,
            direction: msg.direction, target: msg.target }, false);
        if (r.error) return err(r.error);
        conn.send({ type: "action_ok", kind: "day_choice" });
        this.broadcastState(room);
        return;
      }
      case "wolf_chat": {
        /* ninefix70-C: in-game is voice-only (Leung) — the wolf
           night text channel is blocked server-side too, not just
           hidden in the UI, so a modified client cannot type.
           Lobby/settlement room chat, friend DM and guild chat are
           separate paths and stay open. */
        return err("chat_not_available");
      }
      case "chat": {
        /* ninefix65-C: public chat is lobby/settlement only (the
           only frontend sender is settlement.html). Mid-game it let
           dead/night players broadcast role information to the whole
           room + spectators, bypassing mic policy entirely. */
        if (room.started && room.game && room.game.phase !== "ended") {
          return err("chat_not_available");
        }
        /* ninefix64-D: rate limit + control-char strip (63 residual:
           unbounded broadcast flood + newline spoofing). */
        if (me._lastChatAt && Date.now() - me._lastChatAt < 400) {
          return err("chat_rate_limited");
        }
        const text = cleanChatText(msg.text, 500, false); /* ninefix68-C */
        if (!text) return;
        me._lastChatAt = Date.now();
        this.broadcast(room, { type: "chat", seat: me.seat, name: me.name,
          effect: cleanEffect(me.effect), text }); /* ninefix70-C */
        return;
      }
      case "voice": {
        // WebRTC mesh signalling relay. offer/answer/ice go to one seat;
        // mute/speaking/ready/leave are room broadcasts.
        const kind = msg.kind;
        if (!["offer", "answer", "ice", "mute", "speaking", "ready", "leave"].includes(kind)) {
          return err("bad_voice_kind");
        }
        /* ninefix63-D: cap signalling payload (SDP/ICE are a few KB;
           a 1 MiB frame must not be relayed verbatim). Checked
           before any state change or budget spend (ninefix92-C):
           an oversized mute frame used to flip me.muted and then
           error without relaying, leaving stateFor disagreeing
           with the last relay the room saw. */
        if (msg.data != null) {
          let dataBytes = 0;
          try { dataBytes = JSON.stringify(msg.data).length; }
          catch (e) { return err("bad_voice_data"); }
          if (dataBytes > 32768) return err("voice_data_too_large");
        }
        const targeted = kind === "offer" || kind === "answer" ||
          kind === "ice";
        if (targeted &&
            !room.players.find((p) => p.seat === msg.toSeat && !p.isBot)) {
          return err("bad_voice_target");
        }
        /* ninefix64-D: signalling flood bound. Mesh join legitimately
           bursts (offer+ICE per peer), so the targeted cap stays
           generous: 600 messages / 10s / seat.
           ninefix92-C: broadcast kinds (mute/speaking/ready/leave)
           shared that 600 cap, but each one fans out to every
           player + spectator — probe (12P + 20 spectators): one
           seat alternating speaking x600 = 600 relays to every
           resident, 18,600 resident relays, ~2.0 MiB per 10s
           window, sustained indefinitely, and the shared budget
           then starved the seat's own ICE. Legit broadcast rate
           is far lower (speaking analyser tick 150ms, change-only
           => <=67/10s; mute/ready/leave are human actions), so
           broadcast kinds get their own 120/10s/seat budget,
           counted on the seat before mutating mic state: a
           limited toggle changes nothing and relays nothing, so
           the room's speaking lamp never goes stale against
           stateFor, and a broadcast flood can no longer burn
           the targeted signalling budget (or vice versa). */
        const vNow = Date.now();
        if (targeted) {
          me._voiceHits = (me._voiceHits || [])
            .filter((t) => vNow - t < 10000);
          if (me._voiceHits.length >= 600) {
            return err("voice_rate_limited");
          }
          me._voiceHits.push(vNow);
        } else {
          me._voiceBroadcastHits = (me._voiceBroadcastHits || [])
            .filter((t) => vNow - t < 10000);
          if (me._voiceBroadcastHits.length >= 120) {
            return err("voice_rate_limited");
          }
          me._voiceBroadcastHits.push(vNow);
        }
        /* ninefix66-C: capture mic state BEFORE mutating it — the
           old code read micBefore after the mute toggle, so it
           always equalled the new state and broadcastState never
           fired for mute changes (stale muted flags for the room). */
        const micBefore = !!me.muted + "/" + !!me.speaking;
        if (kind === "mute") {
          me.muted = msg.muted !== false;
          if (!me.muted && !this.micAllowed(room, me)) {
            me.muted = true; me.speaking = false;
            conn.send({ type: "mic_control", seat: me.seat, hostMuted: !!me.hostMuted,
              micAllowed: false, forced: true });
          }
        }
        /* ninefix65-C: speaking can only be true while mic-allowed
           (was spoofable at night / while dead / host-muted). The
           muted flag is not required: clients report speaking from
           the analyser before the mute toggle round-trips. */
        if (kind === "speaking") {
          me.speaking = !!msg.speaking && this.micAllowed(room, me);
        }
        if (!this.micAllowed(room, me)) me.speaking = false;
        const relay = { type: "voice", kind, fromSeat: me.seat,
          /* ninefix65-C: broadcast kinds carry no payload — a 32KB
             data blob on mute/speaking was fanned out to every
             player + spectator. SDP/ICE data is targeted-only. */
          data: (kind === "offer" || kind === "answer" ||
            kind === "ice") ? (msg.data || null) : null,
          muted: !!me.muted, speaking: !!me.speaking };
        if (targeted) { /* target validated above (ninefix92-C) */
          relay.toSeat = msg.toSeat;
          this.sendTo(room, msg.toSeat, relay);
        } else {
          this.broadcast(room, relay, me.seat);
          if ((kind === "mute" || kind === "speaking") &&
              micBefore !== !!me.muted + "/" + !!me.speaking &&
              !(me._lastMicBroadcastAt &&
                Date.now() - me._lastMicBroadcastAt < 250)) {
            me._lastMicBroadcastAt = Date.now(); /* ninefix64-D throttle */
            this.broadcastState(room); /* ninefix63-D: change only */
          }
        }
        return;
      }
      case "room_invite": {
        if (room.started) return err("game_started");
        if (room.players.length >= room.size) return err("room_full");
        const mePr = this.presence.get(conn);
        if (!mePr) return err("no_presence");
        const toId = String(msg.toPlayerId || "");
        if (!toId || toId === mePr.playerId) return err("bad_target");
        const targets = this.connsForPlayer(toId);
        if (!targets.length) return err("invite_offline");
        if (targets.some((c) => this.connRoom.get(c) === room)) return err("already_in_room");
        const now = Date.now();
        const rate = this.presenceRateState(mePr); /* ninefix74-C */
        rate.invites = rate.invites.filter((t) => now - t < 60000);
        if (rate.invites.length >= 10) return err("invite_rate_limited");
        rate.invites.push(now);
        /* Stored expiring invite (batch 5C): target may accept/decline
           by inviteId over WS or HTTP; push carries board + expiry. */
        const targetPr = targets.map((c) => this.presence.get(c))
          .filter(Boolean)[0];
        const inv = this.createRoomInvite({
          fromId: mePr.userId || mePr.playerId, fromName: me.name,
          toId: (targetPr && targetPr.userId) || toId,
          toName: targetPr ? targetPr.name : null,
          code: room.code, board: room.board, size: room.size,
          humans: room.players.filter((q) => !q.isBot).length });
        conn.send({ type: "invite_sent", toPlayerId: toId,
          inviteId: inv.id, expiresAt: inv.expiresAt });
        return;
      }
      case "leave": {
        conn.close(1000);
        return;
      }
      default: return err("unknown_type");
    }
  }
}

module.exports = { RoomManager, EQUIPPED_EFFECTS, cleanEffect };
