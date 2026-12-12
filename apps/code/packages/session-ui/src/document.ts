import type { FileDiffInfo, SessionMessageInfo, SessionStatus } from "@mdevs/mai-client/promise"

export type SessionDocument = {
  sessionID: string
  messages: SessionMessageInfo[]
  status: SessionStatus
  diffs: FileDiffInfo[]
}
