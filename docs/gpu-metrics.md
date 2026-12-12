# NVIDIA GPU meters

The web HUD reads NVIDIA VRAM through NVML (`libnvidia-ml.so.1`) using Bun FFI. It does not launch `nvidia-smi` or create a CUDA context. The NVIDIA driver supplies the library; neither the CUDA toolkit nor an additional package is required.

## Sampling and availability

One lazy, unreferenced Bun worker owns the library and native buffers. All `SystemMetricsSampler` instances share its cache. A metrics request opens or renews a 60-second demand window, matching the 30-sample chart. During that window the worker samples at two-second intervals independently of HTTP polling, with at most one call in flight. When demand expires, no new calls start and the unreferenced worker stays idle for reuse. General UI-status polling does not renew demand or change GPU history. If a sample is in flight or due within 200 ms, the HUD request can wait up to 250 ms before returning available data.

A successful sample sums physical-device memory; one failed device invalidates the whole aggregate rather than publishing a misleading partial total. Device handles are reacquired each sample. The reader bounds device enumeration to 64 devices and validates byte counts and percentages before publishing them.

| Condition | Behaviour |
|---|---|
| Unsupported OS/architecture | No worker; GPU metrics unavailable. |
| Missing library, failed initialisation, permission error | Unavailable; retry after 60 seconds. |
| No card or a lost card | Release NVML state; unavailable; rediscover after 60 seconds. |
| Missing/unsupported memory-v2 API | Fall back to memory-v1; expose the accounting difference through `gpu_provider`. |
| Invalid values or incompatible native calls | Discard the sample; release state and back off. No CLI fallback. |
| Discovery or return from idle | Until a new sample arrives, the HUD can show prior history without a current reading. |
| Refresh in flight | Keep the last reading while it is under five seconds old. Its timestamp does not change. |
| Old data or a query taking five seconds | Mark current readings stale, not zero. Keep the known provider, capacity and history. |
| Native query that never returns | Keep only that single request/worker; do not create replacement workers. |
| Worker construction fails | Retry after 60 seconds. |
| Worker emits an error | Disable GPU sampling for this process; a Piclaw restart resets this circuit. CPU/RAM metrics continue. |

A late response to a query that exceeded five seconds is discarded. The worker can try again after backoff if demand resumes or continues. Shutdown sends a close request; if native code is busy, it releases NVML when it returns. The worker is unreferenced and does not keep Piclaw alive.

The worker keeps synchronous driver calls off the web-server event loop. **It is not native crash isolation**: a segfault inside a loaded library can still terminate the process, and JavaScript cannot interrupt a stuck native call. No driver reset, hot-unplug or native-crash experiment is performed by this feature. A separate long-lived process would be required for stronger isolation.

## Memory accounting

The existing `vram_*` JSON fields and HUD layout are unchanged. These values measure memory occupancy, not GPU compute utilisation.

- `gpu_provider: "nvml"`: memory-v2 allocated bytes, excluding driver-reserved memory.
- `gpu_provider: "nvml-v1"`: legacy used bytes, which include reserved memory. The HUD's existing provider tooltip exposes this fallback.
- `gpu_sampling_state` distinguishes discovery (`initialising`), a usable observation (`fresh` or `refreshing`), return from expired demand (`idle`), overdue data (`stale`) and provider failure (`unavailable`). An opted-out collector has no state.
- If a device is known but its current reading is missing, `vram_percent`, `vram_used_bytes` and `gpu_busy_percent` are null. The provider and total capacity remain available.
- `gpu_sample_times`, `gpu_busy_series`, `gpu_resident_series` and `vram_series` share one bounded timeline. Repeated reads do not add samples. Nulls mark unavailable counters, failed samples, or sampling paused after demand expired. A delayed successful sample during active demand is plotted at its actual time. The charts use these timestamps for both series.

V2 fallback is allowed only for missing symbols, `NOT_SUPPORTED`, `FUNCTION_NOT_FOUND` or `ARGUMENT_VERSION_MISMATCH`. Permission, device-loss and unknown errors do not select a different accounting method. If a later device requires v1, aggregation restarts using v1 for every device. Each aggregation pass queries physical handles once; a compatibility fallback restarts enumeration under uniform v1 semantics. MIG instances are not separately enumerated or double-counted.

The binding uses the Linux x64/arm64 NVML layouts: 24-byte v1 memory structure and 40-byte versioned v2 structure. The live smoke check was on Linux x64; arm64 and multi-GPU behaviour have synthetic coverage only.

## Validation

Synthetic tests cover loader/init failure, absent devices, lost devices, byte validation, multiple GPUs, mixed-version fallback, native buffer layout, balanced disposal, backoff, stale/late messages and worker failure. Existing system-metrics tests continue to inject a GPU reader without loading a driver.

A read-only RTX 3060 worker smoke check received 39 available samples from 40 cache reads over four seconds using one worker. The largest cached read after startup was about 0.055 ms on that host. No workload was generated and no device settings changed. This is a feasibility measurement, not a driver latency guarantee.
