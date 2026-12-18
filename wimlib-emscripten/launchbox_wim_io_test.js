"use strict";

const assert = require("node:assert/strict");
require("./launchbox_wim_io.js");

async function run() {
  const writes = [];
  let closeCount = 0;
  let abortCount = 0;
  const bridge = {
    async readSourceAt(offset, length) {
      return new Uint8Array(length).fill(offset & 0xff);
    },
    async writeAt(offset, bytes) {
      writes.push({ offset, bytes: bytes.slice() });
    },
    async truncate(size) { this.size = size; },
    async flush() {},
    async close() { closeCount++; return { outputSize: this.size || 0 }; },
    async abort() { abortCount++; }
  };

  const io = globalThis.installLaunchBoxWimIoAdapter(bridge);
  const offset = 5 * 1024 * 1024 * 1024 + 17;
  const read = await io.readAt(offset, 32);
  assert.equal(read.length, 32);
  assert.equal(read[0], offset & 0xff);

  const data = Uint8Array.from([1, 2, 3, 4]);
  await io.writeAt(offset + 4096, data);
  data.fill(0);
  assert.deepEqual(Array.from(writes[0].bytes), [1, 2, 3, 4]);

  await io.truncate(offset + 4100);
  await io.flush();
  const firstClose = io.close();
  const secondClose = io.close();
  assert.equal(firstClose, secondClose, "close is idempotent while pending");
  await firstClose;
  assert.equal(closeCount, 1);
  assert.equal(io.state, "closed");
  await assert.rejects(() => io.readAt(0, 1), /closed/i);
  await io.abort(new Error("late abort"));
  assert.equal(abortCount, 0, "closed output is not aborted");

  let failedCloseCount = 0;
  const failing = globalThis.installLaunchBoxWimIoAdapter({
    ...bridge,
    async close() { failedCloseCount++; throw new Error("disk full"); }
  });
  await assert.rejects(() => failing.close(), /disk full/);
  assert.equal(failing.state, "failed");
  assert.equal(failedCloseCount, 1);

  console.log("PASS: WIM bridge adapter validation, >4 GiB offsets, ownership, close, and failure handling");
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
