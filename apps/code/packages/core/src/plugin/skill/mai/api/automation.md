# automation

## GET /api/experimental/automation (expérimental)

List automations, oldest first.

Paramètres :

- `sessionID?: string` Only automations created by this Session.
- `directory?: string` Only automations in the project that owns this directory.

Renvoie : `{ data: Automation.Info[] }`

## POST /api/experimental/automation (expérimental)

Create an automation that sends a prompt, runs a Code Mode program, or runs a shell command at a time, every interval, or on a cron. Creating an MCP event watch requires the automation_create tool in a local session; a session ID over HTTP is not a watch authorization.

Corps :

- `sessionID?: string`
- `directory?: string` Where it runs when there is no Session. Defaults to the server user's home folder.
- `name: string` A short label shown in lists.
- `trigger: Automation.Trigger`
- `action: Automation.ActionInput`
- `expires?: string` When it stops for good: an instant, a wall-clock time in tz, or "in 8 hours".
- `timeout?: string` Max run duration for code and shell only, like "10 minutes" (no limit if unset).
- `state?: unknown` Initial JSON state (`input.state` for code actions). Defaults to `null`.

Renvoie : `{ data: Automation.Info }`

## GET /api/experimental/automation/{automationID} (expérimental)

Read one automation.

Renvoie : `{ data: Automation.Info }`

## PATCH /api/experimental/automation/{automationID} (expérimental)

Update an automation in place, keeping its id, session, run count, and omitted fields. A new trigger or expires reactivates a done automation (a paused one stays paused), and runs in progress finish with the old settings. Updating an MCP event watch requires the automation_update tool in a local session.

Corps :

- `name?: string` A short label shown in lists.
- `trigger?: Automation.Trigger`
- `action?: Automation.ActionInput`
- `expires?: string | false` When it stops for good: an instant, a wall-clock time in tz, "in 8 hours", or false to remove.
- `timeout?: string | false` Max run duration for code and shell only, like "10 minutes", or false to remove.
- `state?: unknown`

Renvoie : `{ data: Automation.Info }`

## DELETE /api/experimental/automation/{automationID} (expérimental)

Delete an automation.

Renvoie : rien

## POST /api/experimental/automation/{automationID}/pause (expérimental)

Stop an automation from running until it is resumed.

Renvoie : `{ data: Automation.Info }`

## POST /api/experimental/automation/{automationID}/resume (expérimental)

Resume a paused automation. A missed `at` runs once; repeating timers resume at their next slot. Event watches request replay from their saved cursor.

Renvoie : `{ data: Automation.Info }`

## POST /api/experimental/automation/{automationID}/run (expérimental)

Run an active timer automation once now. Its schedule stays as it was, so it still runs at its next slot. Event automations run only when their event arrives.

Renvoie : `{ data: Automation.Info }`

## Types

- `Automation.ActionInput`: `Automation.PromptActionInput | Automation.CodeActionInput | Automation.ShellActionInput` What it does: { type: "prompt", prompt, to? } sends a prompt; { type: "code", code, args? } runs Code Mode; { type: "shell", command } runs a fixed shell command.
- `Automation.CodeActionInput`: `{ type: "code"; code: string; args?: unknown }`
- `Automation.Info`: `{ id, name, projectID, sessionID, directory, trigger, tz, action, expires, status, nextDueAt, runCount, lastRunAt, lastOutcome, lastOutput, timeout, running, state, time }`
- `Automation.PromptActionInput`: `{ type: "prompt"; prompt: string; to?: Automation.Target }`
- `Automation.ShellActionInput`: `{ type: "shell"; command: string }`
- `Automation.Target`: `{ session: string; subagent?: unknown; model?: unknown } | { subagent: string; session?: unknown; model?: string }`
- `Automation.Trigger`: `Automation.Trigger.At | Automation.Trigger.Every | Automation.Trigger.Cron | Automation.Trigger.Event` When it runs: { type: "at", at: "in 20 minutes" | "2026-10-27T09:00" }, { type: "every", every: "1 hour" } or { type: "cron", cron: "0 9 * * 1-5" }, each with an optional tz. Or { type: "event", server, event, args? } for an event from a connected MCP server.
- `Automation.Trigger.At`: `{ type: "at"; at: string; tz?: string }`
- `Automation.Trigger.Cron`: `{ type: "cron"; cron: string; tz?: string }`
- `Automation.Trigger.Event`: `{ type: "event"; server: string; event: string; args?: Record<string, unknown> }`
- `Automation.Trigger.Every`: `{ type: "every"; every: string; tz?: string }`
