# job

## GET /api/experimental/job (expérimental)

List active and unconsumed background jobs, optionally filtered by owning session, descendants, or kind.

Paramètres :

- `sessionID?: string` Filter to background jobs owned by this session.
- `kind?: "shell" | "subagent" | "image" | "video" | "codemode"` Filter by background job kind.
- `status?: "running" | "completed" | "error" | "cancelled"` Filter by job status (running, completed, error, or cancelled).
- `descendants?: "true" | "false"` When sessionID is set, also include background jobs owned by child and nested subagent sessions.

Renvoie : `{ data: Job.Info[] }`

## POST /api/experimental/job/{id}/cancel (expérimental)

Cancel a running background job, interrupting the work it started. Cancelling a job that already finished does nothing. With quiet=true, no cancellation notice is queued because the caller reports it itself.

Paramètres :

- `quiet?: "true" | "false"` When true, cancel without queuing a cancellation notice because the caller reports it itself.

Renvoie : rien

## Types

- `Job.CodeMode`: `{ kind: "codemode"; id: string; sessionID: string; status: "running" | "completed" | "error" | "cancelled"; title?: string; time: Job.Time; progress?: Job.Progress }`
- `Job.Image`: `{ kind: "image"; id: string; sessionID: string; status: "running" | "completed" | "error" | "cancelled"; title?: string; time: Job.Time; progress?: Job.Progress; path: string; model: string }`
- `Job.Info`: `Job.Shell | Job.Subagent | Job.Image | Job.Video | Job.CodeMode`
- `Job.Progress`: `{ progress?: number; total?: number; message?: string; phase?: string; etaSeconds?: number; previews?: string[] }`
- `Job.Shell`: `{ kind: "shell"; id: string; sessionID: string; status: "running" | "completed" | "error" | "cancelled"; title?: string; time: Job.Time; progress?: Job.Progress; shellID: string; command: string; persistent?: boolean }`
- `Job.Subagent`: `{ kind: "subagent"; id: string; sessionID: string; status: "running" | "completed" | "error" | "cancelled"; title?: string; time: Job.Time; progress?: Job.Progress; childSessionID: string; agent: string; description: string }`
- `Job.Time`: `{ started: number; completed?: number }`
- `Job.Video`: `{ kind: "video"; id: string; sessionID: string; status: "running" | "completed" | "error" | "cancelled"; title?: string; time: Job.Time; progress?: Job.Progress; path: string }`
