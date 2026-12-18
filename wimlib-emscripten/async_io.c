#include "async_io.h"

#include <errno.h>
#include <emscripten.h>
#include <limits.h>
#include <stdint.h>

#define JS_SAFE_INTEGER_MAX UINT64_C(9007199254740991)

EM_ASYNC_JS(int, lb_js_read_at, (double offset, double buffer_ptr, int length), {
  const io = globalThis.LaunchBoxWimIO;
  if (!io || typeof io.readAt !== "function")
    return -1;
  try {
    const bytes = await io.readAt(offset, length);
    if (!(bytes instanceof Uint8Array) || bytes.byteLength !== length)
      throw new Error("readAt returned an invalid byte count");
    HEAPU8.set(bytes, buffer_ptr);
    return length;
  } catch (error) {
    globalThis.LaunchBoxWimIOLastError =
      error && error.message ? String(error.message) : String(error);
    return -1;
  }
});

EM_ASYNC_JS(int, lb_js_write_at, (double offset, int buffer_ptr, int length), {
  const io = globalThis.LaunchBoxWimIO;
  if (!io || typeof io.writeAt !== "function")
    return -1;
  try {
    // Copy before awaiting: Asyncify may suspend while the caller reuses memory.
    const bytes = HEAPU8.slice(buffer_ptr, buffer_ptr + length);
    await io.writeAt(offset, bytes);
    return length;
  } catch (error) {
    globalThis.LaunchBoxWimIOLastError =
      error && error.message ? String(error.message) : String(error);
    return -1;
  }
});

EM_ASYNC_JS(int, lb_js_truncate, (double size), {
  const io = globalThis.LaunchBoxWimIO;
  if (!io || typeof io.truncate !== "function")
    return -1;
  try {
    await io.truncate(size);
    return 0;
  } catch (error) {
    globalThis.LaunchBoxWimIOLastError =
      error && error.message ? String(error.message) : String(error);
    return -1;
  }
});

EM_ASYNC_JS(int, lb_js_flush, (), {
  const io = globalThis.LaunchBoxWimIO;
  if (!io || typeof io.flush !== "function")
    return -1;
  try {
    await io.flush();
    return 0;
  } catch (error) {
    globalThis.LaunchBoxWimIOLastError =
      error && error.message ? String(error.message) : String(error);
    return -1;
  }
});

EM_ASYNC_JS(int, lb_js_close, (), {
  const io = globalThis.LaunchBoxWimIO;
  if (!io || typeof io.close !== "function")
    return -1;
  try {
    await io.close();
    return 0;
  } catch (error) {
    globalThis.LaunchBoxWimIOLastError =
      error && error.message ? String(error.message) : String(error);
    return -1;
  }
});

EM_JS(const char *, lb_js_last_error, (), {
  const message = globalThis.LaunchBoxWimIOLastError || "I/O operation failed";
  return stringToNewUTF8(message);
});

static int validate_range(uint64_t offset, size_t length)
{
  if (offset > JS_SAFE_INTEGER_MAX ||
      (uint64_t)length > JS_SAFE_INTEGER_MAX - offset) {
    errno = EOVERFLOW;
    return -1;
  }
  if (length > LAUNCHBOX_WIM_IO_MAX_TRANSFER) {
    errno = EINVAL;
    return -1;
  }
  if (length > INT_MAX) {
    errno = EINVAL;
    return -1;
  }
  return 0;
}

int launchbox_wim_io_read_at(uint64_t offset, void *buffer, size_t length)
{
  if ((!buffer && length) || validate_range(offset, length))
    return -1;
  if (length == 0)
    return 0;
  int result = lb_js_read_at((double)offset, (double)(uintptr_t)buffer, (int)length);
  if (result != (int)length) {
    errno = EIO;
    return -1;
  }
  return result;
}

int launchbox_wim_io_write_at(uint64_t offset, const void *buffer, size_t length)
{
  if ((!buffer && length) || validate_range(offset, length))
    return -1;
  if (length == 0)
    return 0;
  int result = lb_js_write_at((double)offset, (int)(uintptr_t)buffer, (int)length);
  if (result != (int)length) {
    errno = EIO;
    return -1;
  }
  return result;
}

int launchbox_wim_io_truncate(uint64_t size)
{
  if (size > JS_SAFE_INTEGER_MAX) {
    errno = EOVERFLOW;
    return -1;
  }
  if (lb_js_truncate((double)size) != 0) {
    errno = EIO;
    return -1;
  }
  return 0;
}

int launchbox_wim_io_flush(void)
{
  if (lb_js_flush() != 0) {
    errno = EIO;
    return -1;
  }
  return 0;
}

int launchbox_wim_io_close(void)
{
  if (lb_js_close() != 0) {
    errno = EIO;
    return -1;
  }
  return 0;
}

const char *launchbox_wim_io_last_error(void)
{
  return lb_js_last_error();
}

/* Translate the byte-count API above to wimlib's 0-on-success callback ABI. */
int launchbox_wim_callback_read_at(void *ctx, uint64_t offset,
                                   void *buffer, size_t length)
{
  (void)ctx;
  return launchbox_wim_io_read_at(offset, buffer, length) == (int)length ? 0 : -1;
}

int launchbox_wim_callback_write_at(void *ctx, uint64_t offset,
                                    const void *buffer, size_t length)
{
  (void)ctx;
  return launchbox_wim_io_write_at(offset, buffer, length) == (int)length ? 0 : -1;
}

int launchbox_wim_callback_truncate(void *ctx, uint64_t size)
{
  (void)ctx;
  return launchbox_wim_io_truncate(size);
}

int launchbox_wim_callback_flush(void *ctx)
{
  (void)ctx;
  return launchbox_wim_io_flush();
}

int launchbox_wim_callback_close(void *ctx)
{
  (void)ctx;
  return launchbox_wim_io_close();
}
