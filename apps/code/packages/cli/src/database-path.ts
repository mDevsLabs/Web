import path from "node:path"
import { MAI_CODE_CHANNEL } from "./version"

export function databasePath(data: string) {
  const filename =
    process.env.MAI_CODE_DB ??
    (["latest", "dev", "beta", "next", "prod"].includes(MAI_CODE_CHANNEL) ||
    process.env.MAI_CODE_DISABLE_CHANNEL_DB === "1" ||
    process.env.MAI_CODE_DISABLE_CHANNEL_DB === "true"
      ? "mai.db"
      : `mai-${MAI_CODE_CHANNEL.replace(/[^a-zA-Z0-9._-]/g, "-")}.db`)
  return filename === ":memory:" ? filename : path.resolve(data, filename)
}
