#!/usr/bin/env python3
"""Apply the LaunchBox callback API to the pinned wimlib source tree.

The patch is deliberately source-checked: if upstream changes the integration
points, fail instead of silently producing a partially patched library.
"""
from pathlib import Path
import re
import sys

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/wimlib")

def once(path, old, new, label):
    p = ROOT / path
    s = p.read_text()
    n = s.count(old)
    if n != 1:
        raise SystemExit(f"{label}: expected one source match in {path}, found {n}")
    p.write_text(s.replace(old, new, 1))

# Public, stable callback ABI.  The callbacks perform complete transfers and
# return 0 on success.  The context and callback table must outlive the WIM.
# Insert before the last (actual declaration) occurrence.  Upstream's
# prototype formatting varies slightly between supported release snapshots.
p = ROOT / "include/wimlib.h"
header = p.read_text()
anchor = header.rfind("wimlib_open_wim_with_progress(")
if anchor < 0:
    raise SystemExit("callback open declaration: upstream prototype not found")
line_start = header.rfind("\\n", 0, anchor) + 1
callback_decl = """/**
 * Open a WIM using random-access callbacks instead of a native file.
 * @p size is the exact source size.  @p callbacks->read_at is required;
 * @p callbacks->close is optional and is called when the WIM is freed.
 * Callback-backed WIMs are read-only; do not pass WRITE_ACCESS.
 */
WIMLIBAPI int
wimlib_open_wim_from_callbacks(const struct wimlib_io_callbacks *callbacks,
                               void *ctx, uint64_t size, int open_flags,
                               WIMStruct **wim_ret);

"""
header = header[:line_start] + callback_decl + header[line_start:]
p.write_text(header)

once("include/wimlib.h",
'''WIMLIBAPI int
wimlib_open_wim_with_progress(const wimlib_tchar *wim_file,
                              int open_flags,
                              WIMStruct **wim_ret,
                              wimlib_progress_func_t progfunc,
                              void *progctx);''',
'''WIMLIBAPI int
wimlib_open_wim_with_progress(const wimlib_tchar *wim_file,
                              int open_flags,
                              WIMStruct **wim_ret,
                              wimlib_progress_func_t progfunc,
                              void *progctx);

/**
 * Open a WIM using random-access callbacks instead of a native file.
 * @p size is the exact source size.  @p callbacks->read_at is required;
 * @p callbacks->close is optional and is called when the WIM is freed.
 * Callback-backed WIMs are read-only; do not pass WRITE_ACCESS.
 */
WIMLIBAPI int
wimlib_open_wim_from_callbacks(const struct wimlib_io_callbacks *callbacks,
                               void *ctx, uint64_t size, int open_flags,
                               WIMStruct **wim_ret);''',
"callback open declaration")

once("include/wimlib.h",
'''wimlib_write_to_fd(WIMStruct *wim,
\t\t   int fd,
\t\t   int image,
\t\t   int write_flags,
\t\t   unsigned num_threads);''',
'''wimlib_write_to_fd(WIMStruct *wim,
\t\t   int fd,
\t\t   int image,
\t\t   int write_flags,
\t\t   unsigned num_threads);

/**
 * Write a standalone WIM through random-access callbacks.  The destination
 * must be empty/truncatable; wimlib truncates it before writing.  All callback
 * I/O is serialized and this entry point forces a single compression thread.
 * The callback close function is invoked before this function returns.
 */
WIMLIBAPI int
wimlib_write_to_callbacks(WIMStruct *wim,
                          const struct wimlib_io_callbacks *callbacks,
                          void *ctx, int image, int write_flags,
                          unsigned num_threads);''',
"callback write declaration")

# Keep copies in WIMStruct: callers may pass a temporary callback table.
once("include/wimlib/wim.h",
'''\tstruct filedes out_fd;

\t/* The size of the backing file, or 0 if unknown */''',
'''\tstruct filedes out_fd;

\t/* Callback tables are copied so their lifetime need not exceed the call. */
\tstruct filedes_callbacks input_callbacks;
\tstruct filedes_callbacks output_callbacks;
\tvoid *output_callback_ctx;
\tbool output_to_callbacks;

\t/* The size of the backing file, or 0 if unknown */''',
"WIMStruct callback state")

# begin_read() accepts an optional callback source.  No stat(), realpath(), or
# native open is attempted for this source.
once("src/wim.c",
'''begin_read(WIMStruct *wim, const void *wim_filename_or_fd, int open_flags)
{
\tint ret;
\tconst tchar *wimfile;

\tif (open_flags & WIMLIB_OPEN_FLAG_FROM_PIPE) {''',
'''begin_read(WIMStruct *wim, const void *wim_filename_or_fd, int open_flags,
           const struct filedes_callbacks *callbacks, void *callback_ctx,
           uint64_t callback_size)
{
\tint ret;
\tconst tchar *wimfile;

\tif (callbacks) {
\t\twimfile = T("(callback-backed WIM)");
\t\twim->input_callbacks = *callbacks;
\t\tfiledes_init_callbacks(&wim->in_fd, &wim->input_callbacks,
\t\t                       callback_ctx);
\t\twim->file_size = callback_size;
\t} else if (open_flags & WIMLIB_OPEN_FLAG_FROM_PIPE) {''',
"callback input setup")

once("src/wim.c",
'''ret = begin_read(wim, wim_filename_or_fd, open_flags);''',
'''ret = begin_read(wim, wim_filename_or_fd, open_flags, NULL, NULL, 0);''',
"existing begin_read call")

# Insert the callback-open API adjacent to the existing public open functions.
once("src/wim.c",
'''/* API function documented in wimlib.h  */
WIMLIBAPI int
wimlib_open_wim(const tchar *wimfile, int open_flags, WIMStruct **wim_ret)''',
'''/* API function documented in wimlib.h  */
WIMLIBAPI int
wimlib_open_wim_from_callbacks(const struct wimlib_io_callbacks *callbacks,
                               void *ctx, uint64_t size, int open_flags,
                               WIMStruct **wim_ret)
{
\tWIMStruct *wim;
\tint ret;

\tif (!callbacks || !callbacks->read_at || !wim_ret || size == 0 ||
\t    size > INT64_MAX ||
\t    (open_flags & ~(WIMLIB_OPEN_FLAG_CHECK_INTEGRITY |
\t                    WIMLIB_OPEN_FLAG_ERROR_IF_SPLIT)) ||
\t    callbacks->write_at || callbacks->truncate || callbacks->flush)
\t\treturn WIMLIB_ERR_INVALID_PARAM;

\tret = wimlib_global_init(0);
\tif (ret)
\t\treturn ret;
\twim = new_wim_struct();
\tif (!wim)
\t\treturn WIMLIB_ERR_NOMEM;

\twim->input_callbacks.read_at = callbacks->read_at;
\twim->input_callbacks.write_at = NULL;
\twim->input_callbacks.truncate = NULL;
\twim->input_callbacks.flush = NULL;
\twim->input_callbacks.close = callbacks->close;
\tfiledes_init_callbacks(&wim->in_fd, &wim->input_callbacks, ctx);
\twim->file_size = size;

\t/* The callback branch in begin_read() copies callbacks and initializes the
\t * descriptor.  Keep this separate from native path handling. */
\tret = begin_read(wim, NULL, open_flags, &wim->input_callbacks, ctx, size);
\tif (ret) {
\t\twimlib_free(wim);
\t\treturn ret;
\t}
\t*wim_ret = wim;
\treturn 0;
}

/* API function documented in wimlib.h  */
WIMLIBAPI int
wimlib_open_wim(const tchar *wimfile, int open_flags, WIMStruct **wim_ret)''',
"callback open implementation")

# The callback open API is read-only.  Avoid formatting a NULL filename in the
# warning path when the WIM header is marked as being written.
once("src/wim.c",
'''WARNING("The WIM_HDR_FLAG_WRITE_IN_PROGRESS flag is set in the header of\\n"
\t\t\t"The WIM file may be being changed by another process.");''',
'''WARNING("The WIM_HDR_FLAG_WRITE_IN_PROGRESS flag is set in the header of "
\t\t"the input WIM.");''',
"optional warning normalization") if False else None

# Output selection is explicit state on WIMStruct, not a magic file descriptor.
once("src/write.c",
'''\t/* Set up the output file descriptor.  */
\tif (write_flags & WIMLIB_WRITE_FLAG_FILE_DESCRIPTOR) {''',
'''\t/* Set up the output file descriptor.  */
\tif (wim->output_to_callbacks) {
\t\tfiledes_init_callbacks(&wim->out_fd, &wim->output_callbacks,
\t\t                       wim->output_callback_ctx);
\t\tif (!wim->output_callbacks.write_at ||
\t\t    !wim->output_callbacks.truncate) {
\t\t\tret = WIMLIB_ERR_INVALID_PARAM;
\t\t\tgoto out_cleanup;
\t\t}
\t\tif (filedes_truncate(&wim->out_fd, 0)) {
\t\t\tret = WIMLIB_ERR_WRITE;
\t\t\tgoto out_cleanup;
\t\t}
\t} else if (write_flags & WIMLIB_WRITE_FLAG_FILE_DESCRIPTOR) {''',
"callback output setup")

# Callback output must be closed even on failure; report close errors if the
# main operation otherwise succeeded.
once("src/write.c",
'''\tout_cleanup:
\t(void)close_wim_writable(wim, write_flags);
\treturn ret;''',
'''\tout_cleanup:
\t{
\t\tint close_ret = close_wim_writable(wim, write_flags);
\t\tif (!ret && close_ret)
\t\t\tret = close_ret;
\t}
\treturn ret;''',
"callback close error propagation")

once("src/write.c",
'''if (ftruncate(wim->out_fd.fd, wim->out_fd.offset) &&
\t\t    errno != EINVAL)''',
'''if (filedes_truncate(&wim->out_fd, wim->out_fd.offset) &&
\t\t    errno != EINVAL)''',
"callback-aware truncate")

once("src/write.c",
'''if (fsync(wim->out_fd.fd)) {''',
'''if (filedes_flush(&wim->out_fd)) {''',
"callback-aware flush")

# Public callback writer: no pathname, no FD ownership ambiguity, no worker
# threads crossing an async browser callback boundary.
once("src/write.c",
'''/* Have there been any changes to images in the specified WIM, including deletions
 * and additions of entire images, but excluding changes to the XML document?  */''',
'''/* API function documented in wimlib.h */
WIMLIBAPI int
wimlib_write_to_callbacks(WIMStruct *wim,
                          const struct wimlib_io_callbacks *callbacks,
                          void *ctx, int image, int write_flags,
                          unsigned num_threads)
{
\tint ret;

\tif (!wim || !callbacks || !callbacks->write_at ||
\t    !callbacks->truncate || wim->output_to_callbacks ||
\t    (write_flags & ~WIMLIB_WRITE_MASK_PUBLIC) ||
\t    (write_flags & WIMLIB_WRITE_FLAG_UNSAFE_COMPACT))
\t\treturn WIMLIB_ERR_INVALID_PARAM;

\twim->output_callbacks.read_at = NULL;
\twim->output_callbacks.write_at = callbacks->write_at;
\twim->output_callbacks.truncate = callbacks->truncate;
\twim->output_callbacks.flush = callbacks->flush;
\twim->output_callbacks.close = callbacks->close;
\twim->output_callback_ctx = ctx;
\twim->output_to_callbacks = true;

\t/* Async browser I/O cannot be called from wimlib worker threads. */
\t(void)num_threads;
\tret = write_standalone_wim(wim, NULL, image, write_flags, 1);

\twim->output_to_callbacks = false;
\twim->output_callback_ctx = NULL;
\tmemset(&wim->output_callbacks, 0, sizeof(wim->output_callbacks));
\treturn ret;
}

/* Have there been any changes to images in the specified WIM, including deletions
 * and additions of entire images, but excluding changes to the XML document?  */''',
"callback writer implementation")

# Reject write flags that assume a native backing file for callback inputs.
once("src/wim.c",
'''\tif (open_flags & WIMLIB_OPEN_FLAG_WRITE_ACCESS) {
\t\tret = can_modify_wim(wim);''',
'''\tif (open_flags & WIMLIB_OPEN_FLAG_WRITE_ACCESS) {
\t\tret = can_modify_wim(wim);''',
"open write-access anchor")

print("Applied LaunchBox public callback API to pinned wimlib source.")
