"use strict";
/* Minimal RFC6455 WebSocket server on Node built-ins only.
   Supports: handshake, masked client frames, 16/64-bit lengths,
   fragmented message reassembly, ping->pong, close handshake.
   Text messages only for app payload (JSON); binary is rejected. */
const crypto = require("crypto");
const { EventEmitter } = require("events");

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_PAYLOAD = 1024 * 1024; // 1 MiB
/* ninefix64-D: slow-consumer cap. socket.write() returning false was
   ignored, so a client that stops reading while the room broadcasts
   (chat/voice/state) buffered unboundedly in server memory. */
const MAX_BUFFERED = 4 * 1024 * 1024;
const utf8Strict = new TextDecoder("utf-8", { fatal: true });

function acceptKey(key) {
  return crypto.createHash("sha1").update(key + GUID).digest("base64");
}

function encodeFrame(opcode, payload) {
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  header[0] = 0x80 | opcode; // FIN + opcode, server frames unmasked
  return Buffer.concat([header, payload]);
}

class WsConnection extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket;
    /* ninefix64-D: chunk list, not Buffer.concat per TCP chunk — a
       1 MiB frame trickled in 1-byte chunks used to cost O(n^2)
       copying. Bytes are consolidated once, when a frame completes. */
    this.chunks = [];
    this.buffered = 0;
    this.fragments = [];
    this.fragmentOpcode = null;
    this.fragmentBytes = 0; /* ninefix83-C: running total, see below */
    this.fragmentHits = []; /* ninefix83-C: continuation-frame bound */
    this.pingHits = []; /* ninefix65-C: ping->pong flood bound */
    this.pongHits = []; /* ninefix66-C: unsolicited pong flood bound */
    this.closed = false;
    this.isAlive = true;
    socket.on("data", (chunk) => this._onData(chunk));
    socket.on("close", () => this._emitClose());
    socket.on("error", () => this._emitClose());
  }
  _emitClose() {
    if (this.closed) return;
    this.closed = true;
    /* ninefix66-C: drop buffered bytes/fragments — a closed conn
       referenced by room/presence maps otherwise pins up to
       MAX_PAYLOAD of attacker bytes for the room's lifetime. */
    this.chunks = []; this.buffered = 0;
    this.fragments = []; this.fragmentOpcode = null;
    this.fragmentBytes = 0;
    this.emit("close");
  }
  send(obj) {
    if (this.closed || this.socket.destroyed) return false;
    if ((this.socket.writableLength || 0) > MAX_BUFFERED) {
      this.terminate(); return false; /* ninefix64-D: slow consumer */
    }
    /* ninefix65-C: stringify inside the guard — a circular/BigInt
       payload used to throw out of send() and abort the caller's
       broadcast loop for every remaining recipient. */
    let text;
    try {
      text = typeof obj === "string" ? obj : JSON.stringify(obj);
      this.socket.write(encodeFrame(0x1, Buffer.from(text, "utf8")));
      return true;
    } catch (e) { return false; }
  }
  ping() {
    if (this.closed || this.socket.destroyed) return;
    try { this.socket.write(encodeFrame(0x9, Buffer.alloc(0))); } catch (e) {}
  }
  close(code) {
    if (this.closed) return;
    try {
      const p = Buffer.alloc(2);
      p.writeUInt16BE(code || 1000, 0);
      this.socket.write(encodeFrame(0x8, p));
      this.socket.end();
    } catch (e) {}
    this._emitClose();
  }
  terminate() { try { this.socket.destroy(); } catch (e) {} this._emitClose(); }
  _fail(code) { this.close(code); try { this.socket.destroy(); } catch (e) {} }
  _onData(chunk) {
    /* ninefix63-D: never deliver messages after close/fail (a queued
       continuation frame must not complete a fragmented message). */
    if (this.closed) return;
    if (chunk && chunk.length) {
      this.chunks.push(chunk);
      this.buffered += chunk.length;
      /* ninefix66-C: a frame trickled in 1-byte TCP chunks grew the
         chunk list to ~1M entries and _take's shift() made frame
         extraction O(n^2). Consolidate periodically; bytes are
         still copied O(n) overall per consolidation round. */
      if (this.chunks.length > 1024) {
        this.chunks = [Buffer.concat(this.chunks, this.buffered)];
      }
    }
    for (;;) {
      if (this.closed) return; /* ninefix63-D */
      const frame = this._parseFrame();
      if (!frame) return;
      if (frame.error) { this._fail(frame.error); return; }
      const { fin, opcode, payload } = frame;
      /* ninefix63-D: RFC6455 — control frames must be unfragmented
         and <=125 bytes; a new data frame must not interleave with
         a fragmented message; close payload of 1 byte is invalid. */
      if (opcode >= 0x8 && (!fin || payload.length > 125)) {
        this._fail(1002); return;
      }
      if ((opcode === 0x1 || opcode === 0x2) &&
          this.fragmentOpcode !== null) { this._fail(1002); return; }
      if (opcode === 0x8 && payload.length === 1) {
        this._fail(1002); return;
      }
      if (opcode === 0x8) { // close
        if (!this.closed) {
          /* ninefix68-C: never echo a reserved/invalid close code
             (1005/1006/1015, <1000, 1004, >=5000) back on the wire —
             RFC6455 forbids sending them; answer 1000 instead. */
          let code = payload.length >= 2 ? payload.readUInt16BE(0) : 1000;
          if (!(code >= 1000 && code < 5000 &&
                ![1004, 1005, 1006, 1015].includes(code))) code = 1000;
          const p = Buffer.alloc(2);
          p.writeUInt16BE(code, 0);
          try { this.socket.write(encodeFrame(0x8, p)); this.socket.end(); } catch (e) {}
        }
        this._emitClose();
        return;
      }
      if (opcode === 0x9) { // ping -> pong, same payload
        /* ninefix65-C: browsers never send WS pings; a ping flood
           was a free pong-amplification loop. 30 per 10s is plenty. */
        const now = Date.now();
        this.pingHits = this.pingHits.filter((t) => now - t < 10000);
        if (this.pingHits.length >= 30) { this._fail(1008); return; }
        this.pingHits.push(now);
        try { this.socket.write(encodeFrame(0xA, payload)); } catch (e) {}
        continue;
      }
      if (opcode === 0xA) {
        /* ninefix66-C: pongs are not dispatched to rooms, so the
           rooms dispatch cap never saw them — bound like pings.
           Server heartbeat pings are far below 30/10s. */
        const now = Date.now();
        this.pongHits = this.pongHits.filter((t) => now - t < 10000);
        if (this.pongHits.length >= 30) { this._fail(1008); return; }
        this.pongHits.push(now);
        this.isAlive = true; continue;
      }
      if (opcode === 0x0) { // continuation
        if (this.fragmentOpcode === null) { this._fail(1002); return; }
        /* ninefix83-C: continuation frames never reach dispatch, so
           the 3000/10s raw-frame budget (which counts completed
           messages) never saw them — the same hole ping/pong were
           bounded for in 65C/66C. Even with O(1) reassembly below,
           parsing 1024 fragments x 3000 messages cost ~11s CPU per
           10s window from one conn (probe). Browsers send our small
           JSON messages unfragmented; 6000 continuations/10s is
           10x the heaviest legit sender (voice, 600/10s) even if a
           client fragmented every message. Hits are time-ordered,
           so prune the expired prefix only (no per-frame filter
           copy — that would reintroduce the quadratic). */
        const fNow = Date.now(), fCutoff = fNow - 10000;
        let fLo = 0;
        while (fLo < this.fragmentHits.length &&
            this.fragmentHits[fLo] <= fCutoff) fLo++;
        if (fLo) this.fragmentHits.splice(0, fLo);
        if (this.fragmentHits.length >= 6000) { this._fail(1008); return; }
        this.fragmentHits.push(fNow);
        /* ninefix65-C: fragment COUNT cap — millions of zero-length
           continuations stayed under the byte cap while growing the
           fragments array without bound. */
        if (this.fragments.length >= 1024) { this._fail(1009); return; }
        this.fragments.push(payload);
        /* ninefix83-C: running byte total, not a reduce() over every
           fragment so far. The reduce made reassembly O(n^2) in
           fragment count: one conn sending 3000 messages (the whole
           3000/10s raw-frame budget) each split into the allowed
           1024 fragments — 18 MiB of mostly empty frames — cost
           ~32s of event-loop CPU (probe), saturating the process
           from a single connection while every completed message
           looked legitimately within budget. */
        this.fragmentBytes += payload.length;
        if (this.fragmentBytes > MAX_PAYLOAD) { this._fail(1009); return; }
        if (fin) {
          const full = Buffer.concat(this.fragments, this.fragmentBytes);
          const op = this.fragmentOpcode;
          this.fragments = []; this.fragmentOpcode = null;
          this.fragmentBytes = 0;
          this._deliver(op, full);
        }
        continue;
      }
      if (opcode === 0x1 || opcode === 0x2) {
        if (!fin) {
          this.fragmentOpcode = opcode;
          this.fragments = [payload];
          this.fragmentBytes = payload.length;
          continue;
        }
        this._deliver(opcode, payload);
        continue;
      }
      this._fail(1002); return;
    }
  }
  _deliver(opcode, payload) {
    if (opcode !== 0x1) { this._fail(1003); return; } // text only
    /* ninefix64-D: RFC6455 text frames must be valid UTF-8; invalid
       bytes used to be replacement-char mangled into the JSON layer. */
    let text;
    try { text = utf8Strict.decode(payload); }
    catch (e) { this._fail(1007); return; }
    this.emit("message", text);
  }
  /* First n buffered bytes without consuming (n is a small header). */
  _peek(n) {
    if (this.chunks.length === 1) return this.chunks[0].slice(0, n);
    const parts = [];
    let need = n;
    for (const c of this.chunks) {
      if (need <= 0) break;
      parts.push(c.slice(0, need));
      need -= Math.min(need, c.length);
    }
    return Buffer.concat(parts);
  }
  /* Consume and return the first n buffered bytes. */
  _take(n) {
    const out = this._peek(n);
    let need = n;
    while (need > 0) {
      const c = this.chunks[0];
      if (c.length <= need) { need -= c.length; this.chunks.shift(); }
      else { this.chunks[0] = c.slice(need); need = 0; }
    }
    this.buffered -= n;
    return out;
  }
  _parseFrame() {
    if (this.buffered < 2) return null;
    const head = this._peek(Math.min(this.buffered, 14));
    const fin = (head[0] & 0x80) !== 0;
    if (head[0] & 0x70) return { error: 1002 }; /* ninefix63-D: RSV, no ext */
    const opcode = head[0] & 0x0f;
    const masked = (head[1] & 0x80) !== 0;
    let len = head[1] & 0x7f;
    let offset = 2;
    if (!masked) return { error: 1002 }; // RFC6455: client frames MUST be masked
    if (len === 126) {
      if (this.buffered < offset + 2) return null;
      len = head.readUInt16BE(offset); offset += 2;
    } else if (len === 127) {
      if (this.buffered < offset + 8) return null;
      const big = head.readBigUInt64BE(offset); offset += 8;
      if (big > BigInt(MAX_PAYLOAD)) return { error: 1009 };
      len = Number(big);
    }
    if (len > MAX_PAYLOAD) return { error: 1009 };
    /* ninefix66-C: control frames >125 bytes are invalid — fail on
       the header instead of buffering up to 1 MiB of payload first. */
    if (opcode >= 0x8 && len > 125) return { error: 1002 };
    if (this.buffered < offset + 4 + len) return null;
    const frame = this._take(offset + 4 + len);
    const mask = frame.slice(offset, offset + 4);
    const payload = Buffer.from(frame.slice(offset + 4));
    for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
    return { fin, opcode, payload };
  }
}

/* Attach to an http.Server. onConnection(conn, req) for path === wsPath. */
function attachWebSocket(httpServer, wsPath, onConnection) {
  httpServer.on("upgrade", (req, socket, head) => {
    let pathname = "/";
    try { pathname = new URL(req.url, "http://localhost").pathname; } catch (e) {}
    if (pathname !== wsPath) { socket.destroy(); return; }
    const key = req.headers["sec-websocket-key"];
    /* ninefix64-D: Sec-WebSocket-Key must be base64 of 16 bytes and
       the version, when sent, must be 13 (RFC6455 §4.2.1). */
    const keyOk = typeof key === "string" &&
      /^[A-Za-z0-9+/]{22}==$/.test(key.trim()) &&
      Buffer.from(key.trim(), "base64").length === 16;
    const ver = req.headers["sec-websocket-version"];
    if (!keyOk || (ver !== undefined && String(ver).trim() !== "13") ||
        String(req.headers.upgrade || "").toLowerCase() !== "websocket") {
      socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      /* ninefix68-C: accept over the trimmed key we validated —
         a key with surrounding whitespace otherwise produced an
         accept value the client rejects. */
      "Sec-WebSocket-Accept: " + acceptKey(key.trim()) + "\r\n\r\n"
    );
    socket.setNoDelay(true);
    const conn = new WsConnection(socket);
    /* ninefix68-C: register the app handlers BEFORE feeding any
       pipelined bytes from the upgrade head — a client that sends
       its first frame in the same packet as the handshake had that
       message emitted to nobody and silently lost. */
    onConnection(conn, req);
    if (head && head.length) conn._onData(head);
  });
}

module.exports = { attachWebSocket, WsConnection, acceptKey, encodeFrame };
