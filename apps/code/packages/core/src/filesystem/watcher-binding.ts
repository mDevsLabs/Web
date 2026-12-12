import { createRequire } from "node:module"

declare const MAI_CODE_LIBC: string | undefined

// Lazy: on workerd import.meta.url is undefined and the watcher is never
// loaded, so createRequire must not run at module scope.
export default function load() {
  const require = createRequire(import.meta.url)
  const libc = typeof MAI_CODE_LIBC === "undefined" ? undefined : MAI_CODE_LIBC
  return require(
    process.env.MAI_CODE_PARCEL_WATCHER_PATH ??
      `@parcel/watcher-${process.platform}-${process.arch}${process.platform === "linux" ? `-${libc || "glibc"}` : ""}`,
  )
}
