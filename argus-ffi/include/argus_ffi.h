#ifndef ARGUS_FFI_H
#define ARGUS_FFI_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct ArgusStoreHandle ArgusStoreHandle;

void argus_free_string(char* ptr);

char* argus_ffi_version(void);

char* argus_rank_streams_json(
    const char* streams_json,
    const char* trust_opts_json,
    const char* score_opts_json
);

char* argus_parse_m3u_json(const char* m3u_text);

ArgusStoreHandle* argus_store_open(const char* db_path);
void argus_store_close(ArgusStoreHandle* handle);

int32_t argus_store_upsert_progress(
    ArgusStoreHandle* handle,
    const char* profile_id,
    const char* media_key,
    double position_seconds,
    double duration_seconds,
    const char* device_id
);

char* argus_store_get_progress_json(
    ArgusStoreHandle* handle,
    const char* profile_id,
    const char* media_key
);

char* argus_store_list_profiles_json(ArgusStoreHandle* handle);

int32_t argus_store_upsert_profile(
    ArgusStoreHandle* handle,
    const char* id,
    const char* name,
    const char* avatar_color,
    int32_t is_kids
);

char* argus_store_export_sync_json(
    ArgusStoreHandle* handle,
    const char* profile_id
);

int32_t argus_store_import_sync_json(
    ArgusStoreHandle* handle,
    const char* profile_id,
    const char* snapshot_json
);

#ifdef __cplusplus
}
#endif

#endif
