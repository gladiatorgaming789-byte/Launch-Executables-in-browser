#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "wimlib.h"
struct memory_file { uint8_t *data; size_t size, capacity; unsigned close_count, flush_count; };
static int memory_reserve(struct memory_file *f,size_t n){uint8_t *p;size_t c=f->capacity?f->capacity:4096;if(n<=f->capacity)return 0;while(c<n){if(c>SIZE_MAX/2)return -1;c*=2;}p=realloc(f->data,c);if(!p)return -1;f->data=p;f->capacity=c;return 0;}
static int memory_read_at(void *ctx,uint64_t o,void *b,size_t n){struct memory_file*f=ctx;if(o>f->size||n>f->size-(size_t)o)return -1;memcpy(b,f->data+(size_t)o,n);return 0;}
static int memory_write_at(void *ctx,uint64_t o,const void*b,size_t n){struct memory_file*f=ctx;size_t end;if(o>SIZE_MAX||n>SIZE_MAX-(size_t)o)return -1;end=(size_t)o+n;if(memory_reserve(f,end))return -1;if((size_t)o>f->size)memset(f->data+f->size,0,(size_t)o-f->size);memcpy(f->data+(size_t)o,b,n);if(end>f->size)f->size=end;return 0;}
static int memory_truncate(void *ctx,uint64_t n){struct memory_file*f=ctx;if(n>SIZE_MAX||memory_reserve(f,(size_t)n))return -1;if((size_t)n>f->size)memset(f->data+f->size,0,(size_t)n-f->size);f->size=(size_t)n;return 0;}
static int memory_flush(void *ctx){((struct memory_file*)ctx)->flush_count++;return 0;}
static int memory_close(void *ctx){((struct memory_file*)ctx)->close_count++;return 0;}
static int write_fixture_file(const char *path,const struct memory_file*f){FILE*out=fopen(path,"wb");int failed=0;if(!out)return -1;if(fwrite(f->data,1,f->size,out)!=f->size)failed=1;if(fclose(out)!=0)failed=1;return failed?-1:0;}
int main(int argc,char **argv){
 struct memory_file output={0};
 struct wimlib_io_callbacks out_cb={NULL,memory_write_at,memory_truncate,memory_flush,memory_close};
 struct wimlib_io_callbacks in_cb={memory_read_at,NULL,NULL,NULL,NULL};
 WIMStruct *created=NULL,*opened=NULL;struct wimlib_wim_info info;int ret;
 if(argc>2){fprintf(stderr,"usage: %s [fixture-output.wim]\n",argv[0]);return 64;}
 ret=wimlib_create_new_wim(WIMLIB_COMPRESSION_TYPE_NONE,&created);if(ret){fprintf(stderr,"create failed: %d\n",ret);return 1;}
 ret=wimlib_add_empty_image(created,"Callback round-trip fixture",NULL);if(ret){fprintf(stderr,"add image failed: %d (%s)\n",ret,wimlib_get_error_string(ret));wimlib_free(created);return 1;}
 ret=wimlib_write_to_callbacks(created,&out_cb,&output,WIMLIB_ALL_IMAGES,WIMLIB_WRITE_FLAG_NOT_PIPABLE|WIMLIB_WRITE_FLAG_NO_CHECK_INTEGRITY|WIMLIB_WRITE_FLAG_FSYNC,4);wimlib_free(created);
 if(ret){fprintf(stderr,"write callbacks failed: %d\n",ret);free(output.data);return 2;}
 if(output.close_count!=1||output.flush_count!=1||output.size<8||memcmp(output.data,"MSWIM",5)!=0){fprintf(stderr,"callback output lifecycle/header invalid\n");free(output.data);return 3;}
 if(argc==2&&write_fixture_file(argv[1],&output)){fprintf(stderr,"could not write fixture: %s\n",argv[1]);free(output.data);return 3;}
 ret=wimlib_open_wim_from_callbacks(&in_cb,&output,output.size,0,&opened);
 if(ret){fprintf(stderr,"callback open failed: %d (%s)\n",ret,wimlib_get_error_string(ret));free(output.data);return 4;}
 memset(&info,0,sizeof(info));ret=wimlib_get_wim_info(opened,&info);
 if(ret||info.image_count!=1||strcmp(wimlib_get_image_name(opened,1),"Callback round-trip fixture")!=0){fprintf(stderr,"callback metadata invalid: %d\n",ret);wimlib_free(opened);free(output.data);return 5;}
 wimlib_free(opened);free(output.data);puts("callback WIM create/write/close/open/read test passed");return 0;
}
