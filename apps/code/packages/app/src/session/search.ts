import { parseSessionID } from "@mdevs/mai-util/session-mention"

export function looksLikeSessionID(value: string) {
  return parseSessionID(value) !== undefined
}
