#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "wimlib.h"

struct memory_file {
	uint8_t *data;
	size_t size;
	size_t capacity;
	unsigned close_count;
	unsigned flush_count;
};

static int
memory_reserve(struct memory_file *file, size_t needed)
{
	uint8_t *next;
	size_t capacity = file->capacity ? file->capacity : 4096;

	if (needed <= file->capacity)
		return 0;
	while (capacity < needed) {
		if (capacity > SIZE_MAX / 2)
			return -1;
		capacity *= 2;
	}
	next = realloc(file->data, capacity);
	if (!next)
		return -1;
	file->data = next;
	file->capacity = capacity;
	return 0;
}

static int
memory_read_at(void *ctx, uint64_t offset, void *buffer, size_t count)
{
	struct memory_file *file = ctx;
	if (offset > file->size || count > file->size - (size_t)offset)
		return -1;
	memcpy(buffer, file->data + (size_t)offset, count);
	return 0;
}

static int
memory_write_at(void *ctx, uint64_t offset, const void *buffer, size_t count)
{
	struct memory_file *file = ctx;
	size_t end;
	if (offset > SIZE_MAX || count > SIZE_MAX - (size_t)offset)
		return -1;
	end = (size_t)offset + count;
	if (memory_reserve(file, end))
		return -1;
	if ((size_t)offset > file->size)
		memset(file->data + file->size, 0, (size_t)offset - file->size);
	memcpy(file->data + (size_t)offset, buffer, count);
	if (end > file->size)
		file->size = end;
	return 0;
}

static int
memory_truncate(void *ctx, uint64_t size)
{
	struct memory_file *file = ctx;
	if (size > SIZE_MAX || memory_reserve(file, (size_t)size))
		return -1;
	if ((size_t)size > file->size)
		memset(file->data + file->size, 0, (size_t)size - file->size);
	file->size = (size_t)size;
	return 0;
}

static int
memory_flush(void *ctx)
{
	((struct memory_file *)ctx)->flush_count++;
	return 0;
}

static int
memory_close(void *ctx)
{
	struct memory_file *file = ctx;
	file->close_count++;
	return 0;
}

int
main(void)
{
	struct memory_file output = {0};
	struct wimlib_io_callbacks output_callbacks = {
		.read_at = NULL,
		.write_at = memory_write_at,
		.truncate = memory_truncate,
		.flush = memory_flush,
		.close = memory_close,
	};
	struct wimlib_io_callbacks input_callbacks = {
		.read_at = memory_read_at,
		.write_at = NULL,
		.truncate = NULL,
		.flush = NULL,
		.close = NULL,
	};
	WIMStruct *created = NULL;
	WIMStruct *opened = NULL;
	struct wimlib_wim_info info;
	int ret;

	ret = wimlib_create_new_wim(WIMLIB_COMPRESSION_TYPE_NONE, &created);
	if (ret) {
		fprintf(stderr, "wimlib_create_new_wim failed: %d\n", ret);
		return 1;
	}
	ret = wimlib_add_empty_image(created, "Callback round-trip fixture", NULL);
	if (ret) {
		fprintf(stderr, "wimlib_add_empty_image failed: %d (%s)\n",
			ret, wimlib_get_error_string(ret));
		wimlib_free(created);
		return 1;
	}

	ret = wimlib_write_to_callbacks(created, &output_callbacks, &output,
					WIMLIB_ALL_IMAGES,
					WIMLIB_WRITE_FLAG_NOT_PIPABLE |
					WIMLIB_WRITE_FLAG_NO_CHECK_INTEGRITY |
					WIMLIB_WRITE_FLAG_FSYNC, 4);
	wimlib_free(created);
	if (ret) {
		fprintf(stderr, "wimlib_write_to_callbacks failed: %d\n", ret);
		free(output.data);
		return 2;
	}
	if (output.close_count != 1 || output.flush_count != 1 || output.size < 8 ||
	    memcmp(output.data, "MSWIM", 5) != 0) {
		fprintf(stderr, "callback output lifecycle or WIM header is invalid\n");
		free(output.data);
		return 3;
	}

	ret = wimlib_open_wim_from_callbacks(&input_callbacks, &output,
					     output.size, 0, &opened);
	if (ret) {
		fprintf(stderr, "wimlib_open_wim_from_callbacks failed: %d (%s)\n", ret, wimlib_get_error_string(ret));
		free(output.data);
		return 4;
	}
	memset(&info, 0, sizeof(info));
	ret = wimlib_get_wim_info(opened, &info);
	if (ret || info.image_count != 1 ||\n\t    strcmp(wimlib_get_image_name(opened, 1),\n\t\t   "Callback round-trip fixture") != 0) {
		fprintf(stderr, "reopened callback WIM metadata is invalid: %d\n", ret);
		wimlib_free(opened);
		free(output.data);
		return 5;
	}
	wimlib_free(opened);
	free(output.data);
	puts("callback WIM create/write/close/open/read test passed");
	return 0;
}
