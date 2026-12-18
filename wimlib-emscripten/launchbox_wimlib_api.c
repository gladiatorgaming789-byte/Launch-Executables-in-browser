#include <stdint.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include <emscripten.h>
#include "wimlib.h"
#include "wimlib/wim.h" /* Internal WIMStruct fields for callback-backed metadata access. */
#include "async_io.h"

/*
 * A single source WIM is kept open while selected images are exported.
 * Input close is intentionally NULL: closing the read-only source must not
 * close the shared JS bridge before the destination WIM has been written.
 */
static WIMStruct *source_wim;
static uint32_t source_image_count;
#define LB_WIM_ERR_NO_SOURCE (-2147483647)

static const struct wimlib_io_callbacks source_callbacks = {
	.read_at = launchbox_wim_callback_read_at,
	.write_at = NULL,
	.truncate = NULL,
	.flush = NULL,
	.close = NULL
};

static const struct wimlib_io_callbacks output_callbacks = {
	.read_at = NULL,
	.write_at = launchbox_wim_callback_write_at,
	.truncate = launchbox_wim_callback_truncate,
	.flush = launchbox_wim_callback_flush,
	.close = launchbox_wim_callback_close
};

EMSCRIPTEN_KEEPALIVE
int lb_wim_open_source(double source_size)
{
	int ret;
	uint64_t size;
	/* JS Number can represent file offsets exactly only through 2^53 - 1. */
	if (!isfinite(source_size) || source_size <= 0 ||
	    source_size > 9007199254740991.0 ||
	    floor(source_size) != source_size)
		return WIMLIB_ERR_INVALID_PARAM;
	size = (uint64_t)source_size;
	if (source_wim) {
		wimlib_free(source_wim);
		source_wim = NULL;
	}
	source_image_count = 0;

	/*
	 * Pass the persistent global directly as wim_ret.  Opening a callback-
	 * backed WIM can suspend and resume through Emscripten Asyncify.  Keeping
	 * the output pointer in module state avoids depending on a stack-local
	 * pointer surviving that suspension boundary.
	 */
	ret = wimlib_open_wim_from_callbacks(&source_callbacks, NULL, size, 0,
					     &source_wim);
	if (ret) {
		if (source_wim) {
			wimlib_free(source_wim);
			source_wim = NULL;
		}
		return ret;
	}
	if (!source_wim)
		return WIMLIB_ERR_INVALID_PARAM;
	source_image_count = source_wim->hdr.image_count;
	return 0;
}

EMSCRIPTEN_KEEPALIVE
int lb_wim_get_image_count(void)
{
	if (!source_wim)
		return LB_WIM_ERR_NO_SOURCE;
	if (source_image_count > INT32_MAX)
		return -WIMLIB_ERR_INVALID_PARAM;
	return (int)source_image_count;
}

EMSCRIPTEN_KEEPALIVE
int lb_wim_has_source(void)
{
	return source_wim != NULL;
}

EMSCRIPTEN_KEEPALIVE
const char *lb_wim_get_image_name(int index)
{
	return source_wim ? wimlib_get_image_name(source_wim, index) : NULL;
}

EMSCRIPTEN_KEEPALIVE
const char *lb_wim_get_image_edition(int index)
{
	return source_wim ? wimlib_get_image_property(source_wim, index, "EDITIONID") : NULL;
}

EMSCRIPTEN_KEEPALIVE
const char *lb_wim_get_image_description(int index)
{
	return source_wim ? wimlib_get_image_description(source_wim, index) : NULL;
}

EMSCRIPTEN_KEEPALIVE
const char *lb_wim_get_image_architecture(int index)
{
	return source_wim ? wimlib_get_image_property(source_wim, index, "ARCH") : NULL;
}

EMSCRIPTEN_KEEPALIVE
int lb_wim_export_selected(const uint32_t *indices, uint32_t count)
{
	WIMStruct *destination = NULL;
	uint32_t source_image_count;
	enum wimlib_compression_type source_compression_type;
	int ret;
	uint32_t i, j;

	if (!source_wim || !indices || count == 0 || count > 10000)
		return WIMLIB_ERR_INVALID_PARAM;

	source_image_count = source_wim->hdr.image_count;
	source_compression_type = source_wim->compression_type;

	for (i = 0; i < count; i++) {
		if (indices[i] == 0 || indices[i] > source_image_count)
			return WIMLIB_ERR_INVALID_IMAGE;
		for (j = 0; j < i; j++)
			if (indices[j] == indices[i])
				return WIMLIB_ERR_INVALID_PARAM;
	}

	ret = wimlib_create_new_wim(
		source_compression_type,
		&destination);
	if (ret)
		return ret;

	for (i = 0; i < count; i++) {
		ret = wimlib_export_image(source_wim, (int)indices[i],
					  destination, NULL, NULL, 0);
		if (ret)
			goto out;
	}

	/*
	 * Single-threaded output is mandatory: Asyncify callbacks must never be
	 * invoked by wimlib compression worker threads.  FSYNC maps to the
	 * browser bridge's serialized flush operation.
	 */
	ret = wimlib_write_to_callbacks(destination, &output_callbacks, NULL,
					WIMLIB_ALL_IMAGES,
					WIMLIB_WRITE_FLAG_NOT_PIPABLE |
					WIMLIB_WRITE_FLAG_FSYNC, 1);
out:
	wimlib_free(destination);
	return ret;
}

EMSCRIPTEN_KEEPALIVE
int lb_wim_close_source(void)
{
	if (source_wim) {
		wimlib_free(source_wim);
		source_wim = NULL;
	}
	source_image_count = 0;
	return 0;
}
