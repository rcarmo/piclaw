/* Synthetic one-device NVML v1 ABI for the disposable compiled smoke root. */
#include <stdint.h>

struct memory_v1 {
    uint64_t total;
    uint64_t free;
    uint64_t used;
};

static char device;
int nvmlInit_v2(void) { return 0; }
int nvmlShutdown(void) { return 0; }
int nvmlDeviceGetCount_v2(uint32_t *count) { *count = 1; return 0; }
int nvmlDeviceGetHandleByIndex_v2(uint32_t index, void **handle) {
    if (index != 0) return 2;
    *handle = &device;
    return 0;
}
int nvmlDeviceGetMemoryInfo(void *handle, struct memory_v1 *memory) {
    if (handle != &device) return 2;
    *memory = (struct memory_v1){4096, 3072, 1024};
    return 0;
}
