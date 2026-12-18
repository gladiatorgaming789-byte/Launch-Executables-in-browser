#include "async_io.h"

#include <stdint.h>
#include <stdio.h>
#include <string.h>

static int fail(const char *message)
{
  fprintf(stderr, "FAIL: %s\n", message);
  return 1;
}

int main(void)
{
  /*
   * Exercise offsets above 4 GiB without allocating a 4 GiB buffer.
   * The JS test host stores only the small ranges actually touched.
   */
  const uint64_t high_offset = UINT64_C(5) * 1024 * 1024 * 1024 + 12345;
  uint8_t input[257];
  uint8_t output[257];

  if (launchbox_wim_io_read_at(high_offset, input, sizeof(input)) !=
      (int)sizeof(input))
    return fail("asynchronous high-offset read");

  for (size_t i = 0; i < sizeof(input); ++i) {
    uint8_t expected = (uint8_t)((high_offset + i) * 31u + 7u);
    if (input[i] != expected)
      return fail("read bytes do not match deterministic source");
    input[i] ^= 0xA5u;
  }

  if (launchbox_wim_io_write_at(high_offset + 4096, input, sizeof(input)) !=
      (int)sizeof(input))
    return fail("asynchronous high-offset write");

  memset(output, 0, sizeof(output));
  if (launchbox_wim_io_read_at(high_offset + 4096, output, sizeof(output)) !=
      (int)sizeof(output))
    return fail("read-after-write");

  if (memcmp(input, output, sizeof(input)) != 0)
    return fail("read-after-write data mismatch");

  if (launchbox_wim_io_truncate(high_offset + 4096 + sizeof(input)) != 0)
    return fail("truncate");

  if (launchbox_wim_io_flush() != 0)
    return fail("flush");

  /* The wimlib filedes callback ABI is 0 on success, not a byte count. */
  if (launchbox_wim_callback_read_at(NULL, high_offset, output,
                                     sizeof(output)) != 0)
    return fail("wimlib callback read adapter");
  if (launchbox_wim_callback_write_at(NULL, high_offset + 8192, output,
                                      sizeof(output)) != 0)
    return fail("wimlib callback write adapter");
  if (launchbox_wim_callback_flush(NULL) != 0)
    return fail("wimlib callback flush adapter");
  if (launchbox_wim_callback_truncate(NULL,
          high_offset + 8192 + sizeof(output)) != 0)
    return fail("wimlib callback truncate adapter");
  if (launchbox_wim_callback_close(NULL) != 0)
    return fail("wimlib callback close adapter");

  puts("PASS: Asyncify random-access I/O and wimlib callback ABI above 4 GiB");
  return 0;
}
