(function (root) {
  "use strict";

  function safeInteger(value, label) {
    if (!Number.isSafeInteger(value) || value < 0)
      throw new RangeError(label + " must be a non-negative safe integer.");
    return value;
  }

  function installWimlibIoAdapter(bridge) {
    if (!bridge ||
        typeof bridge.readSourceAt !== "function" ||
        typeof bridge.writeAt !== "function" ||
        typeof bridge.truncate !== "function" ||
        typeof bridge.flush !== "function" ||
        typeof bridge.close !== "function" ||
        typeof bridge.abort !== "function") {
      throw new TypeError("A complete LaunchBox WIM storage bridge is required.");
    }

    let state = "open";
    let closePromise = null;
    let abortPromise = null;

    function ensureOpen() {
      if (state !== "open")
        throw new Error("WIM I/O adapter is " + state + ".");
    }

    const adapter = {
      async readAt(offset, length) {
        ensureOpen();
        safeInteger(offset, "Read offset");
        safeInteger(length, "Read length");
        if (length > 8 * 1024 * 1024)
          throw new RangeError("WIM read exceeds the 8 MiB transfer limit.");
        const bytes = await bridge.readSourceAt(offset, length);
        if (!(bytes instanceof Uint8Array) || bytes.byteLength !== length)
          throw new Error("WIM source returned an incomplete read.");
        return bytes;
      },

      async writeAt(offset, bytes) {
        ensureOpen();
        safeInteger(offset, "Write offset");
        if (!(bytes instanceof Uint8Array))
          throw new TypeError("WIM writes must use Uint8Array data.");
        if (bytes.byteLength > 8 * 1024 * 1024)
          throw new RangeError("WIM write exceeds the 8 MiB transfer limit.");
        await bridge.writeAt(offset, bytes);
      },

      async truncate(size) {
        ensureOpen();
        safeInteger(size, "Output size");
        await bridge.truncate(size);
      },

      async flush() {
        ensureOpen();
        await bridge.flush();
      },

      close() {
        if (closePromise) return closePromise;
        ensureOpen();
        state = "closing";
        closePromise = Promise.resolve().then(() => bridge.close()).then(
          result => {
            state = "closed";
            return result;
          },
          error => {
            state = "failed";
            throw error;
          }
        );
        return closePromise;
      },

      abort(reason) {
        if (abortPromise) return abortPromise;
        if (state === "closed") return Promise.resolve();
        state = "aborted";
        abortPromise = Promise.resolve(bridge.abort(reason)).catch(error => {
          state = "failed";
          throw error;
        });
        return abortPromise;
      },

      get state() {
        return state;
      }
    };

    const frozen = Object.freeze(adapter);
    root.LaunchBoxWimIO = frozen;
    root.LaunchBoxWimIOLastError = "";
    return frozen;
  }

  root.installLaunchBoxWimIoAdapter = installWimlibIoAdapter;
})(typeof globalThis !== "undefined" ? globalThis : self);
