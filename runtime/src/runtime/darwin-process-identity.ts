import { dlopen, FFIType, ptr } from "bun:ffi";

const symbols = {
  sysctlbyname: { args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.u64], returns: FFIType.i32 },
  proc_pidinfo: { args: [FFIType.i32, FFIType.i32, FFIType.u64, FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
} as const;
let library: ReturnType<typeof dlopen<typeof symbols>> | undefined;
function kernel() {
  if (process.platform !== "darwin") throw Error("macOS process identity is unavailable");
  return (library ??= dlopen("/usr/lib/libSystem.B.dylib", symbols)).symbols;
}

const bootSessionKey = Buffer.from("kern.bootsessionuuid\0", "ascii");
export const isDarwinBootId = (id: unknown): id is string => typeof id === "string" &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id) && id !== "00000000-0000-0000-0000-000000000000";

/** A kernel boot UUID, not the wall-clock timestamp from kern.boottime. */
export function readDarwinBootId(): string {
  const value = Buffer.alloc(37);
  const size = new BigUint64Array([37n]);
  if (kernel().sysctlbyname(ptr(bootSessionKey), ptr(value), ptr(size), null, 0n) !== 0 || size[0] !== 37n || value[36] !== 0)
    throw Error("Cannot verify macOS boot session UUID");
  const uuid = value.toString("ascii", 0, 36).toLowerCase();
  if (!isDarwinBootId(uuid))
    throw Error("Cannot verify macOS boot session UUID");
  return uuid;
}

/** XNU proc_info_private.h: PROC_PIDUNIQIDENTIFIERINFO (17) returns a
 * 56-byte proc_uniqidentifierinfo; the uint64 process ID is at offset 16.
 * It is unique within a boot, even when the OS reuses a PID. Check the full
 * response length and use no weaker identity if the OS denies the query. */
export function readDarwinProcessStart(pid: number): string {
  const info = Buffer.alloc(56);
  if (!Number.isSafeInteger(pid) || pid <= 0 || pid > 0x7fffffff ||
      kernel().proc_pidinfo(pid, 17, 0n, ptr(info), info.length) !== info.length)
    throw Error("Cannot verify macOS process identity");
  const identity = info.readBigUInt64LE(16);
  if (identity === 0n) throw Error("Cannot verify macOS process identity");
  return `darwin:${identity}`;
}
