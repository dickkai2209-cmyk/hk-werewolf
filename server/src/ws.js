"use strict";
/* Minimal RFC6455 WebSocket server on Node built-ins only.
   Supports: handshake, masked client frames, 16/64-bit lengths,
   fragmented message reassembly, ping->pong, close handshake.
   Text messages only for app payload (JSON); binary is rejected. */
const crypto = require("crypto");
const { EventEmitter } = require("events");

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_PAYLOAD = 1024 * 1024; // 1 MiB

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
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentOpcode = null;
    this.closed = false;
    this.isAlive = true;
    socket.on("data", (chunk) => this._onData(chunk));
    socket.on("close", () => this._emitClose());
    socket.on("error", () => this._emitClose());
  }
  _emitClose() {
    if (this.closed) return;
    this.closed = true;
    this.emit("close");
  }
  send(obj) {
    if (this.closed || this.socket.destroyed) return false;
    const text = typeof obj === "string" ? obj : JSON.stringify(obj);
    try { this.socket.write(encodeFrame(0x1, Buffer.from(text, "utf8"))); return true; }
    catch (e) { return false; }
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
    this.buffer = Buffer.concat([this.buffer, chunk]);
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
          try { this.socket.write(encodeFrame(0x8, payload.slice(0, 2))); this.socket.end(); } catch (e) {}
        }
        this._emitClose();
        return;
      }
      if (opcode === 0x9) { // ping -> pong, same payload
        try { this.socket.write(encodeFrame(0xA, payload)); } catch (e) {}
        continue;
      }
      if (opcode === 0xA) { this.isAlive = true; continue; }
      if (opcode === 0x0) { // continuation
        if (this.fragmentOpcode === null) { this._fail(1002); return; }
        this.fragments.push(payload);
        const total = this.fragments.reduce((s, b) => s + b.length, 0);
        if (total > MAX_PAYLOAD) { this._fail(1009); return; }
        if (fin) {
          const full = Buffer.concat(this.fragments);
          const op = this.fragmentOpcode;
          this.fragments = []; this.fragmentOpcode = null;
          this._deliver(op, full);
        }
        continue;
      }
      if (opcode === 0x1 || opcode === 0x2) {
        if (!fin) { this.fragmentOpcode = opcode; this.fragments = [payload]; continue; }
        this._deliver(opcode, payload);
        continue;
      }
      this._fail(1002); return;
    }
  }
  _deliver(opcode, payload) {
    if (opcode !== 0x1) { this._fail(1003); return; } // text only
    this.emit("message", payload.toString("utf8"));
  }
  _parseFrame() {
    const buf = this.buffer;
    if (buf.length < 2) return null;
    const fin = (buf[0] & 0x80) !== 0;
    if (buf[0] & 0x70) return { error: 1002 }; /* ninefix63-D: RSV, no ext */
    const opcode = buf[0] & 0x0f;
    const masked = (buf[1] & 0x80) !== 0;
    let len = buf[1] & 0x7f;
    let offset = 2;
    if (!masked) return { error: 1002 }; // RFC6455: client frames MUST be masked
    if (len === 126) {
      if (buf.length < offset + 2) return null;
      len = buf.readUInt16BE(offset); offset += 2;
    } else if (len === 127) {
      if (buf.length < offset + 8) return null;
      const big = buf.readBigUInt64BE(offset); offset += 8;
      if (big > BigInt(MAX_PAYLOAD)) return { error: 1009 };
      len = Number(big);
    }
    if (len > MAX_PAYLOAD) return { error: 1009 };
    if (buf.length < offset + 4 + len) return null;
    const mask = buf.slice(offset, offset + 4); offset += 4;
    const payload = Buffer.from(buf.slice(offset, offset + len));
    for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
    this.buffer = buf.slice(offset + len);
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
    if (!key || String(req.headers.upgrade || "").toLowerCase() !== "websocket") {
      socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      "Sec-WebSocket-Accept: " + acceptKey(key) + "\r\n\r\n"
    );
    socket.setNoDelay(true);
    const conn = new WsConnection(socket);
    if (head && head.length) conn._onData(head);
    onConnection(conn, req);
  });
}

module.exports = { attachWebSocket, WsConnection, acceptKey, encodeFrame };
