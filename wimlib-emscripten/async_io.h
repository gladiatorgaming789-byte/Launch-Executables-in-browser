#ifndef LAUNCHBOX_WIMLIB_ASYNC_IO_H
#define LAUNCHBOX_WIMLIB_ASYNC_IO_H

#include <stddef.h>
#include <stdint.h>

/*
 * Async random-access I/O boundary for the Emscripten wimlib port.
 *
 * Offsets are represented as double only at the JS ABI boundary because
 * JavaScript Number exactly represents every integer through 2^53 - 1.
 * The public C API retains uint64_t and rejects unsafe offsets.
 *
 * Every operation is bounded by LAUNCHBOX_WIM_IO_MAX_TRANSFER.  Callers must
 * split larger operations into chunks; this keeps JS/WASM copies bounded.
 */

#define LAUNCHBOX_WIM_IO_MAX_TRANSFER (8u * 1024u * 1024u)

#ifdef __cplusplus
extern "C" {
#endif

int launchbox_wim_io_read_at(uint64_t offset, void *buffer, size_t length);
int launchbox_wim_io_write_at(uint64_t offset, const void *buffer, size_t length);
int launchbox_wim_io_truncate(uint64_t size);
int launchbox_wim_io_flush(void);
int launchbox_wim_io_close(void);
const char *launchbox_wim_io_last_error(void);

#ifdef __cplusplus
}
#endif

#endif
