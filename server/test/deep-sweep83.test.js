"use strict";
/* ninefix83-C server deep-sweep regression: WS continuation frames
   bypassed every bound. The 3000/10s raw-frame budget counts
   completed messages, and ping/pong got their own 30/10s caps in
   65C/66C, but continuation frames were only capped per message
   (1024 fragments, 1 MiB). Reassembly also reduce()d over every
   fragment so far on each continuation — O(n^2) in fragment count.
   Probe: one conn sending 3000 messages (its whole raw budget for
   a 10s window), each split into the allowed 1024 mostly-empty
   fragments (18 MiB ingress), cost ~32s of event-loop CPU; with
   only the quadratic removed it still cost ~11s just parsing
   3M frames. Fix: running fragment byte total (O(1) per frame)
   plus a 6000 continuations/10s/conn bound (browsers send our
   small JSON unfragmented; voice, the heaviest legit sender, is
   capped at 600/10s). Excess fails the conn 1008, like ping. */
const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("events");
const { WsConnection } = require("../src/ws");

function fakeWs() {
  const sock = new EventEmitter();
  sock.destroyed = false;
  sock.writableLength = 0;
  sock.writes = [];
  sock.write = (buf) => { sock.writes.push(buf); return true; };
  sock.end = () => {};
  sock.destroy = () => { sock.destroyed = true; };
  const conn = new WsConnection(sock);
  const msgs = [];
  conn.on("message", (m) => msgs.push(m));
  return { sock, conn, msgs };
}
function frame(fin, opcode, payload) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const mask = Buffer.from([1, 2, 3, 4]);
  const masked = Buffer.from(body);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
  let head;
  if (body.length < 126) {
    head = Buffer.alloc(2); head[1] = 0x80 | body.length;
  } else if (body.length < 65536) {
    head = Buffer.alloc(4); head[1] = 0x80 | 126;
    head.writeUInt16BE(body.length, 2);
  } else {
    head = Buffer.alloc(10); head[1] = 0x80 | 127;
    head.writeBigUInt64BE(BigInt(body.length), 2);
  }
  head[0] = (fin ? 0x80 : 0) | opcode;
  return Buffer.concat([head, mask, masked]);
}
/* One text message split into n fragments: "{" + empty + "}". */
function fragmentedMessage(n) {
  const parts = [frame(false, 0x1, "{")];
  for (let i = 0; i < n - 2; i++) parts.push(frame(false, 0x0, ""));
  parts.push(frame(true, 0x0, "}"));
  return Buffer.concat(parts);
}

test("83C fragmented messages still deliver; byte total resets", () => {
  const f = fakeWs();
  f.conn._onData(frame(false, 0x1, "hel"));
  assert.strictEqual(f.conn.fragmentBytes, 3, "running total tracks");
  f.conn._onData(frame(false, 0x0, "lo "));
  assert.strictEqual(f.conn.fragmentBytes, 6);
  f.conn._onData(frame(true, 0x0, "world"));
  assert.deepStrictEqual(f.msgs, ["hello world"]);
  assert.strictEqual(f.conn.fragmentBytes, 0, "reset after delivery");
  assert.strictEqual(f.conn.closed, false);
  /* A second fragmented message on the same conn is unaffected. */
  f.conn._onData(fragmentedMessage(10));
  assert.deepStrictEqual(f.msgs, ["hello world", "{}"]);
  assert.strictEqual(f.conn.fragmentBytes, 0);
});

test("83C cumulative fragment bytes over 1 MiB still fail 1009", () => {
  const f = fakeWs();
  const chunk = Buffer.alloc(600 * 1024, 0x61);
  f.conn._onData(frame(false, 0x1, chunk));
  assert.strictEqual(f.conn.closed, false, "first 600KiB within cap");
  f.conn._onData(frame(true, 0x0, chunk));
  assert.strictEqual(f.conn.closed, true, "1.2MiB cumulative rejected");
  assert.deepStrictEqual(f.msgs, [], "oversized message not delivered");
  assert.strictEqual(f.conn.fragmentBytes, 0, "state dropped on close");
});

test("83C continuation flood bounded 6000/10s/conn", () => {
  const f = fakeWs();
  const msg = fragmentedMessage(1024); /* max fragments per message */
  const t0 = Date.now();
  for (let i = 0; i < 3000 && !f.conn.closed; i++) f.conn._onData(msg);
  const elapsed = Date.now() - t0;
  assert.strictEqual(f.conn.closed, true,
    "flood conn failed instead of parsing 3M frames");
  /* 5 full messages = 5115 continuations; the 6th trips 6000. */
  assert.strictEqual(f.msgs.length, 5,
    "only messages within the continuation budget delivered");
  assert.ok(elapsed < 5000,
    "bounded CPU (was ~32s for 3000 such messages), took " + elapsed);
  /* Legit-scale fragmentation on a fresh conn is unaffected:
     100 messages x 10 fragments = 900 continuations. */
  const g = fakeWs();
  const small = fragmentedMessage(10);
  for (let i = 0; i < 100; i++) g.conn._onData(small);
  assert.strictEqual(g.msgs.length, 100);
  assert.strictEqual(g.conn.closed, false);
});

test("83C continuation budget refills after the 10s window", () => {
  const f = fakeWs();
  f.conn.fragmentHits = new Array(6000).fill(Date.now() - 10001);
  f.conn._onData(fragmentedMessage(2));
  assert.deepStrictEqual(f.msgs, ["{}"],
    "expired hits pruned, fragmented message delivered");
  assert.strictEqual(f.conn.closed, false);
  assert.strictEqual(f.conn.fragmentHits.length, 1,
    "only the fresh continuation remains in the window");
});
