import fs from "node:fs"
import path from "node:path"
import { resolveMaiDataDir } from "@mdevs/mai-auth"

/**
 * File locale persistante de synchronisation hors ligne (SYN-4).
 *
 * Lorsque l'appareil travaille hors ligne, chaque lot de messages / étapes /
 * diffs est enregistré ici (JSONL 0600) puis rejoué de manière idempotente à
 * la reconnexion sans jamais écraser l'état Web. Tout élément non encore
 * synchronisé reste visible et signalé honnêtement à l'utilisateur.
 */

export interface QueuedSyncItem {
  readonly id: string
  readonly chatId: string
  readonly createdAt: string
  readonly payload: Record<string, unknown>
  readonly attempts: number
  readonly lastError?: string
}

export function resolveSyncQueuePath(env: Record<string, string | undefined> = process.env): string {
  return path.join(resolveMaiDataDir(env), "sync-queue.jsonl")
}

export function readPendingSyncQueue(env: Record<string, string | undefined> = process.env): QueuedSyncItem[] {
  const file = resolveSyncQueuePath(env)
  if (!fs.existsSync(file)) return []
  try {
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean)
    const items: QueuedSyncItem[] = []
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line) as QueuedSyncItem
        if (parsed && typeof parsed.id === "string" && typeof parsed.chatId === "string") {
          items.push(parsed)
        }
      } catch {
        // Ignorer une ligne tronquée
      }
    }
    return items
  } catch {
    return []
  }
}

export function enqueueOfflineSyncItem(
  item: Omit<QueuedSyncItem, "createdAt" | "attempts">,
  env: Record<string, string | undefined> = process.env,
): void {
  const file = resolveSyncQueuePath(env)
  fs.mkdirSync(path.dirname(file), { mode: 0o700, recursive: true })
  const record: QueuedSyncItem = {
    ...item,
    attempts: 0,
    createdAt: new Date().toISOString(),
  }
  fs.appendFileSync(file, `${JSON.stringify(record)}\n`, { encoding: "utf8", mode: 0o600 })
}

export function writePendingSyncQueue(
  items: readonly QueuedSyncItem[],
  env: Record<string, string | undefined> = process.env,
): void {
  const file = resolveSyncQueuePath(env)
  fs.mkdirSync(path.dirname(file), { mode: 0o700, recursive: true })
  const body = items.map((i) => JSON.stringify(i)).join("\n") + (items.length > 0 ? "\n" : "")
  fs.writeFileSync(file, body, { encoding: "utf8", mode: 0o600 })
}

export async function flushOfflineSyncQueue(options: {
  readonly apiBase: string
  readonly token: string
  readonly env?: Record<string, string | undefined>
  readonly fetchImpl?: typeof fetch
}): Promise<{ readonly flushed: number; readonly remaining: number; readonly errors: string[] }> {
  const pending = readPendingSyncQueue(options.env)
  if (pending.length === 0) return { errors: [], flushed: 0, remaining: 0 }

  const fetcher = options.fetchImpl ?? fetch
  const kept: QueuedSyncItem[] = []
  const errors: string[] = []
  let flushed = 0

  for (const item of pending) {
    try {
      const res = await fetcher(`${options.apiBase}/conversations/${encodeURIComponent(item.chatId)}/sync`, {
        body: JSON.stringify(item.payload),
        headers: {
          Authorization: `Bearer ${options.token}`,
          "Content-Type": "application/json",
        },
        method: "POST",
        signal: AbortSignal.timeout(15_000),
      })
      if (res.ok) {
        flushed += 1
        continue
      }
      const errText = `HTTP ${res.status}`
      errors.push(`Conversation ${item.chatId} : ${errText}`)
      kept.push({ ...item, attempts: item.attempts + 1, lastError: errText })
    } catch (error) {
      const msg = error instanceof Error ? error.message : "réseau indisponible"
      errors.push(`Conversation ${item.chatId} : ${msg}`)
      kept.push({ ...item, attempts: item.attempts + 1, lastError: msg })
    }
  }

  writePendingSyncQueue(kept, options.env)
  return { errors, flushed, remaining: kept.length }
}
