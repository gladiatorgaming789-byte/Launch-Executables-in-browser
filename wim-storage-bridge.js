/* LaunchBox WIM storage bridge
 * Async, bounded-memory random-access I/O for large WIM/ESD files.
 * This is the browser-side storage layer; it deliberately does not pretend to
 * be a synchronous POSIX file descriptor. A WASM adapter must use an async
 * bridge (e.g. Asyncify/JSPI) before wimlib can call it.
 */
(function (root) {
  "use strict";

  const DEFAULT_MAX_TRANSFER = 8 * 1024 * 1024;
  const MAX_SAFE = Number.MAX_SAFE_INTEGER;

  function integer(value, label) {
    if (!Number.isSafeInteger(value) || value < 0)
      throw new RangeError(label + " must be a non-negative safe integer.");
    return value;
  }

  function asBytes(value) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value))
      return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    throw new TypeError("Storage reads must return an ArrayBuffer or byte view.");
  }

  function createIsoWimSource(isoReader, entry) {
    if (!isoReader || typeof isoReader.readRange !== "function")
      throw new TypeError("A Windows ISO reader with readRange() is required.");
    if (!entry || entry.directory || !Number.isSafeInteger(entry.size) || entry.size < 0)
      throw new TypeError("A valid non-directory ISO entry is required.");
    return Object.freeze({
      size: entry.size,
      readAt(offset, length) {
        integer(offset, "ISO WIM read offset");
        integer(length, "ISO WIM read length");
        if (offset > entry.size || length > entry.size - offset)
          throw new RangeError("WIM read is outside the ISO entry.");
        return isoReader.readRange(entry, offset, length);
      }
    });
  }

  function createWimStorageBridge(options) {
    if (!options || !options.source || typeof options.source.readAt !== "function")
      throw new TypeError("A source with an asynchronous readAt(offset, length) method is required.");

    const sourceSize = integer(options.source.size, "Source size");
    const maxTransfer = integer(options.maxTransfer || DEFAULT_MAX_TRANSFER, "Maximum transfer size");
    if (maxTransfer < 1 || maxTransfer > 64 * 1024 * 1024)
      throw new RangeError("Maximum transfer size must be between 1 byte and 64 MiB.");

    let writable = null;
    let outputHandle = options.outputHandle || null;
    let outputSize = 0;
    let closed = false;
    let failed = null;
    let writeQueue = Promise.resolve();

    const ensureOpen = () => {
      if (failed) throw failed;
      if (closed) throw new Error("The WIM storage bridge is already closed.");
    };

    async function readSourceAt(offset, length) {
      ensureOpen();
      integer(offset, "Read offset");
      integer(length, "Read length");
      if (length > maxTransfer) throw new RangeError("Read exceeds the configured transfer limit.");
      if (offset > sourceSize || length > sourceSize - offset)
        throw new RangeError("Read is outside the source file.");
      if (length === 0) return new Uint8Array(0);

      const value = asBytes(await options.source.readAt(offset, length));
      if (value.byteLength !== length)
        throw new Error("Short source read at offset " + offset + ": expected " + length + " bytes, received " + value.byteLength + ".");
      return value;
    }

    async function openOutput() {
      ensureOpen();
      if (writable) return;
      if (!outputHandle || typeof outputHandle.createWritable !== "function")
        throw new TypeError("A writable FileSystemFileHandle is required for output.");
      const candidate = await outputHandle.createWritable({ keepExistingData: false });
      if (!candidate || typeof candidate.write !== "function" ||
          typeof candidate.close !== "function" || typeof candidate.abort !== "function" ||
          typeof candidate.truncate !== "function") {
        const invalid = new Error("The browser did not provide a seekable writable file stream.");
        if (candidate && typeof candidate.abort === "function") {
          try { await candidate.abort(invalid); } catch (_) {}
        }
        throw invalid;
      }
      writable = candidate;
    }

    function enqueueWrite(operation) {
      const next = writeQueue.then(operation);
      writeQueue = next.catch(error => {
        failed = failed || error;
        throw error;
      });
      // Keep a rejection handler attached so a failed write does not cause an
      // unhandled rejection while still making the failure visible to callers.
      writeQueue.catch(() => {});
      return next;
    }

    async function writeAt(offset, input) {
      ensureOpen();
      integer(offset, "Write offset");
      const bytes = asBytes(input);
      const length = bytes.byteLength;
      if (length > maxTransfer) throw new RangeError("Write exceeds the configured transfer limit.");
      if (offset > MAX_SAFE - length) throw new RangeError("Output position exceeds JavaScript's safe integer range.");
      if (!length) return;
      // Own the bytes before waiting in the queue: WASM may reuse its memory
      // immediately after this promise is created.
      const owned = bytes.slice();
      return enqueueWrite(async () => {
        ensureOpen();
        await openOutput();
        await writable.write({ type: "write", position: offset, data: owned });
        outputSize = Math.max(outputSize, offset + owned.byteLength);
      });
    }

    async function truncate(size) {
      ensureOpen();
      integer(size, "Output size");
      return enqueueWrite(async () => {
        ensureOpen();
        await openOutput();
        await writable.truncate(size);
        outputSize = size;
      });
    }

    async function flush() {
      ensureOpen();
      await writeQueue;
    }

    async function close() {
      ensureOpen();
      await writeQueue;
      if (failed) throw failed;
      if (writable) {
        await writable.close();
        writable = null;
      }
      closed = true;
      return { sourceSize, outputSize };
    }

    async function abort(reason) {
      if (closed) return;
      closed = true;
      const why = reason instanceof Error ? reason : new Error(String(reason || "WIM operation cancelled."));
      failed = failed || why;
      try { await writeQueue; } catch (_) {}
      if (writable) {
        try { await writable.abort(why); } finally { writable = null; }
      }
    }

    return Object.freeze({
      sourceSize,
      maxTransfer,
      setOutputHandle(handle) {
        ensureOpen();
        if (writable) throw new Error("Output handle cannot be changed after writing has started.");
        if (!handle || typeof handle.createWritable !== "function")
          throw new TypeError("A writable FileSystemFileHandle is required for output.");
        outputHandle = handle;
      },
      readSourceAt,
      writeAt,
      truncate,
      flush,
      close,
      abort,
      get outputSize() { return outputSize; },
      get isClosed() { return closed; },
      get error() { return failed; }
    });
  }

  async function runWimStorageBridgeTests() {
    const checks = [];
    const assert = (condition, message) => {
      if (!condition) throw new Error(message);
      checks.push(message);
    };
    const hugeSize = 5 * 1024 * 1024 * 1024 + 123;
    const readCalls = [];
    const source = {
      size: hugeSize,
      async readAt(offset, length) {
        readCalls.push([offset, length]);
        const bytes = new Uint8Array(length);
        // Deterministic byte pattern that includes the low 32 bits of the
        // absolute position, proving offsets above 4 GiB are not truncated.
        for (let i = 0; i < length; i++) bytes[i] = (offset + i) & 255;
        return bytes;
      }
    };
    const writes = [];
    let streamClosed = false;
    let streamAborted = false;
    const outputHandle = {
      async createWritable() {
        return {
          async write(command) {
            if (!command || command.type !== "write" ||
                !Number.isSafeInteger(command.position) || command.position < 0)
              throw new Error("Invalid seek/write command.");
            writes.push({ position: command.position, data: command.data.slice() });
          },
          async truncate(size) { writes.push({ truncate: size }); },
          async close() { streamClosed = true; },
          async abort() { streamAborted = true; }
        };
      }
    };

    const deferred = createWimStorageBridge({ source, maxTransfer: 1024 });
    let deferredClosed = false;
    let deferredWrites = 0;
    let deferredAborts = 0;
    let deferredHandle = {
      async createWritable() {
        return {
          async write() { deferredWrites++; },
          async truncate() {},
          async close() { deferredClosed = true; },
          async abort() { deferredAborts++; }
        };
      }
    };
    deferred.setOutputHandle(deferredHandle);
    await deferred.writeAt(0, new Uint8Array([5, 6]));
    let replacementRejected = false;
    try { deferred.setOutputHandle(deferredHandle); } catch (error) { replacementRejected = /cannot be changed/i.test(error.message); }
    assert(replacementRejected, "Output destination cannot be swapped after writing begins.");
    await deferred.close();
    assert(deferredWrites === 1 && deferredClosed && deferredAborts === 0,
      "A deferred output handle is opened lazily and closed exactly once.");

    const bridge = createWimStorageBridge({ source, outputHandle, maxTransfer: 1024 });
    const highOffset = 4 * 1024 * 1024 * 1024 + 37;
    const read = await bridge.readSourceAt(highOffset, 16);
    assert(read.byteLength === 16 && read[0] === (highOffset & 255),
      "Reads preserve offsets above 4 GiB.");
    assert(readCalls[0][0] === highOffset,
      "Source callback receives the full 64-bit-safe offset.");

    const payload = new Uint8Array([9, 8, 7, 6]);
    await Promise.all([
      bridge.writeAt(highOffset + 20, payload),
      bridge.writeAt(12, new Uint8Array([1, 2, 3]))
    ]);
    payload.fill(0);
    await bridge.flush();
    assert(writes.length === 2 && writes[0].position === highOffset + 20 && writes[1].position === 12,
      "Concurrent random writes are serialized without losing their requested positions.");
    assert(writes[0].data[0] === 9 && writes[0].data[3] === 6,
      "Queued writes own their buffers even if the caller reuses the original memory.");
    assert(bridge.outputSize === highOffset + 24,
      "Output size tracks the highest written byte above 4 GiB.");

    let boundsRejected = false;
    try { await bridge.readSourceAt(hugeSize - 2, 4); } catch (error) { boundsRejected = error instanceof RangeError; }
    assert(boundsRejected, "Out-of-range source reads are rejected.");
    let oversizedRejected = false;
    try { await bridge.writeAt(0, new Uint8Array(1025)); } catch (error) { oversizedRejected = error instanceof RangeError; }
    assert(oversizedRejected, "Transfers above the configured chunk limit are rejected.");

    const result = await bridge.close();
    assert(result.outputSize === highOffset + 24 && streamClosed,
      "Close waits for writes and finalizes the output stream.");
    let closedRejected = false;
    try { await bridge.readSourceAt(0, 1); } catch (error) { closedRejected = /closed/i.test(error.message); }
    assert(closedRejected, "Operations after close fail predictably.");
    assert(!streamAborted, "Successful close does not abort the output.");

    return { passed: checks.length, checks };
  }

  root.LaunchBoxWimStorage = Object.freeze({
    createIsoWimSource,
    createWimStorageBridge,
    runWimStorageBridgeTests,
    DEFAULT_MAX_TRANSFER
  });
})(typeof globalThis !== "undefined" ? globalThis : self);
