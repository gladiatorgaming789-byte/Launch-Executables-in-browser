// Node/browser host adapter for the Asyncify I/O smoke test.
"use strict";

const highOffset = 5 * 1024 * 1024 * 1024 + 12345;
const written = new Map();
let outputSize = 0;
let closed = false;

function sourceByte(offset) {
  return (Math.imul((offset + 0) >>> 0, 31) + 7) & 0xff;
}

globalThis.LaunchBoxWimIO = {
  async readAt(offset, length) {
    if (closed) throw new Error("I/O adapter is closed");
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) ||
        offset < 0 || length < 0 || offset + length > Number.MAX_SAFE_INTEGER ||
        length > 8 * 1024 * 1024)
      throw new RangeError("invalid read range");
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      const position = offset + i;
      bytes[i] = written.has(position) ? written.get(position) :
        ((Math.imul(position >>> 0, 31) + 7) & 0xff);
    }
    return bytes;
  },
  async writeAt(offset, bytes) {
    if (closed) throw new Error("I/O adapter is closed");
    if (!Number.isSafeInteger(offset) || offset < 0 ||
        offset + bytes.byteLength > Number.MAX_SAFE_INTEGER)
      throw new RangeError("invalid write range");
    for (let i = 0; i < bytes.byteLength; i++)
      written.set(offset + i, bytes[i]);
    outputSize = Math.max(outputSize, offset + bytes.byteLength);
  },
  async truncate(size) {
    if (closed) throw new Error("I/O adapter is closed");
    if (!Number.isSafeInteger(size) || size < 0)
      throw new RangeError("invalid output size");
    for (const position of written.keys())
      if (position >= size) written.delete(position);
    outputSize = size;
  },
  async flush() {
    if (closed) throw new Error("I/O adapter is closed");
  },
  async close() {
    if (closed) throw new Error("I/O adapter is already closed");
    closed = true;
  }
};

// Emscripten's generated glue calls main() automatically.  Keep this host
// assertion after the runtime exits so failures are visible to CI.
globalThis.__launchBoxWimIoTestState = {
  get outputSize() { return outputSize; },
  get writtenBytes() { return written.size; },
  get closed() { return closed; },
  highOffset
};
