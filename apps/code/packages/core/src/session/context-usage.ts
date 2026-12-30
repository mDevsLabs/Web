export * as SessionContextUsage from "./context-usage.js"

import type { ToolDefinition } from "@mdevs/mai-ai/effect"
import type { Entry } from "@mdevs/mai-schema/config"
import type { Instruction } from "@mdevs/mai-schema/instruction"
import type { SessionContextUsage as SCU } from "@mdevs/mai-schema/session-context-usage"
import { Global } from "@mdevs/mai-util/global"
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm"
import { Effect, Option, type Schema } from "effect"
import type { BlobStore } from "../blob-store.js"
import { CodeModeInstructions } from "../codemode/instructions.js"
import { Config } from "../config.js"
import { DatabaseBatch } from "../database/batch.js"
import { Database } from "../database/database.js"
import { Instructions } from "../instructions/index.js"
import { Location } from "../location.js"
import { Model } from "../model.js"
import { IdentityPlugin } from "../plugin/identity.js"
import { OptimizePlugin } from "../plugin/optimize.js"
import { SessionBlob } from "./blob.js"
import { SessionCompaction } from "./compaction.js"
import { SessionContext } from "./context.js"
import {
  type GlobalPaths,
  bucketForSource,
  estimateTokens,
  isGlobalAgentsPath,
  promptCharsPerToken,
} from "./context-usage-classify.js"
import { attributeEpoch, projectMessages } from "./context-usage/attribute.js"
import {
  FALLBACK_MODEL,
  decodeCodeMode,
  decodeModelJson,
  decodeNativeWindow,
  isFileEntry,
  isMessageID,
  isNative,
  isToolFileRef,
  nonNeg,
  safeJson,
  stubMsg,
  toModelRef,
  toolsLen,
  type Db,
  type Input,
  type RawDraft,
  type RawInput,
  type ResolvedPrompt,
  type Slice,
  type StepEvent,
} from "./context-usage/helpers.js"
import { SessionErrors } from "./error.js"
import { SessionHistory } from "./history.js"
import type { SessionMessage } from "./message.js"
import type { SessionSchema } from "./schema.js"
import { InstructionBlobTable, InstructionStateTable, SessionMessageTable, SessionTable } from "./sql.js"
import { SessionStored } from "./stored.js"
import { SessionSystemPrompt } from "./system-prompt.js"

export type { Input, RawInput } from "./context-usage/helpers.js"

const resolvePrompt = Effect.fnUntraced(function* (
  sessionID: SessionSchema.ID,
  model: Model.Ref | undefined,
  directory: string,
  workspaceID: string | undefined,
  rawValues: Readonly<Record<string, Schema.Json>>,
  keep: boolean,
  paths: GlobalPaths,
): Effect.fn.Return<ResolvedPrompt> {
  const sc = Option.getOrUndefined(yield* Effect.serviceOption(SessionContext.Service))
  const loc = Option.getOrUndefined(yield* Effect.serviceOption(Location.Service))
  const mounted = Boolean(sc && loc && loc.directory === directory && loc.workspaceID === workspaceID)
  const catalog = Option.getOrUndefined(yield* Effect.serviceOption(Model.Service))
  const info = model && catalog ? yield* catalog.get(model.providerID, model.id) : undefined
  const modelName = info?.name ?? model?.id
  const sel = mounted ? yield* sc!.select(sessionID).pipe(Effect.orElseSucceed(() => undefined)) : undefined

  let values = rawValues
  if (sel && Object.keys(values).length === 0) {
    const adm = yield* Instructions.read(sel.instructions).pipe(
      Effect.flatMap(Instructions.diff),
      Effect.orElseSucceed(() => undefined),
    )
    if (adm) {
      const pairs = Object.entries(adm.delta).flatMap(([k, h]) =>
        h !== "removed" && Object.hasOwn(adm.blobs, h) ? ([[k, adm.blobs[h]!]] as const) : [],
      )
      values = Object.fromEntries(pairs)
    }
  }

  const toolNames = sel
    ? sel.tools.definitions.map((t) => t.name)
    : Object.hasOwn(values, "core/codemode")
      ? ["execute"]
      : []
  const rawBase = sel?.agent.info.system ?? SessionSystemPrompt.make(toolNames)
  const baseText =
    sel?.agent.info.system || !model
      ? rawBase
      : OptimizePlugin.apply(rawBase, { id: model.id, name: modelName, family: info?.family }, toolNames)
  const baseSrc = sel?.agent.info.system
    ? `agent/${sel.agent.id}`
    : baseText !== rawBase
      ? "core/system-model"
      : "core/system"
  const system: Slice[] = []
  const add = (wire: string, source: string, label: string, category: SCU.BucketID, text: string, ref: SCU.ItemRef) => {
    const tokens = estimateTokens(text.length, promptCharsPerToken(source))
    system.push({ wire, source, label, category, chars: text.length, tokens, ref, ...(keep ? { text } : {}) })
  }
  if (baseText) {
    const label = sel?.agent.info.system
      ? `Agent prompt: ${sel.agent.id}`
      : baseText !== rawBase && model
        ? `Model system prompt (${model.id})`
        : "Base harness prompt"
    add("system[0]", baseSrc, label, "baseline", baseText, { kind: "system", source: baseSrc })
  }
  if (model && modelName) {
    const idText = IdentityPlugin.identity({ name: modelName, ref: model })
    const ref: SCU.ItemRef = { kind: "system", source: "plugin/identity" }
    add(`system[${system.length}]`, "plugin/identity", "Model identity", "baseline", idText, ref)
  }

  const slot = system.length
  const pushInstr = (key: string, text: string) => {
    if (!text) return
    const wire = `system[${slot}] · ${key}`
    if (key === "core/instructions" || key === "core/cwd-instructions") {
      for (const block of text.split(/\n\n(?=Instructions from: )/).filter(Boolean)) {
        const line = block.split("\n", 1)[0] ?? ""
        const file = line.startsWith("Instructions from: ") ? line.slice(19).trim() : ""
        const cat: SCU.BucketID = file && isGlobalAgentsPath(file, paths) ? "agents_global" : "agents_local"
        add(wire, key, file || key, cat, block, { kind: "instruction", source: key, ...(file ? { name: file } : {}) })
      }
      return
    }
    const label = key.startsWith("api/") ? key.slice(4) : key.replace(/^core\//, "")
    const ref: SCU.ItemRef = { kind: "instruction", source: key, ...(key.startsWith("api/") ? { name: label } : {}) }
    add(wire, key, label, bucketForSource(key), text, ref)
  }

  if (sel) {
    for (const part of Instructions.renderInitial(sel.instructions, values)) pushInstr(part.key, part.text)
  } else {
    for (const key of Object.keys(values).toSorted()) {
      const val = values[key]
      if (val === undefined) continue
      if (key === "core/codemode") {
        const rendered = Option.map(decodeCodeMode(val), CodeModeInstructions.render)
        if (Option.isSome(rendered)) {
          pushInstr(key, rendered.value)
          continue
        }
      }
      if (key === "core/instructions" || key === "core/cwd-instructions") {
        const files = Array.isArray(val) ? val.filter(isFileEntry) : isFileEntry(val) ? [val] : []
        if (files.length > 0) {
          pushInstr(key, files.map((f) => `Instructions from: ${f.path}\n${f.content}`).join("\n\n"))
          continue
        }
      }
      pushInstr(key, typeof val === "string" ? val : safeJson(val))
    }
  }

  const defs: readonly ToolDefinition[] = sel?.tools.definitions ?? []
  const tools = defs.flatMap((t): SCU.PromptPart[] => {
    const text = safeJson({ name: t.name, description: t.description, inputSchema: t.inputSchema })
    if (!text) return []
    const tokens = estimateTokens(text.length, 3.5)
    return [{ label: t.name, source: `tool/${t.name}`, chars: text.length, tokens, ...(keep ? { text } : {}) }]
  })
  return { source: sel ? "live" : "estimated", system, tools }
})

const loadInstructionBlobs = Effect.fnUntraced(function* (db: Db, initial: Instruction.Values | null | undefined) {
  const entries = initial ? Object.entries(initial) : []
  const byHash = new Map<string, Schema.Json>()
  for (const batch of DatabaseBatch.batches([...new Set(entries.map(([, h]) => h))], 1)) {
    const q = db
      .select({ hash: InstructionBlobTable.hash, value: InstructionBlobTable.value })
      .from(InstructionBlobTable)
    for (const r of yield* q.where(inArray(InstructionBlobTable.hash, batch)).all().pipe(Effect.orDie))
      if (r.value !== null) byHash.set(r.hash, r.value)
  }
  const out: Record<string, Schema.Json> = {}
  for (const [k, h] of entries) if (byHash.has(h)) out[k] = byHash.get(h)!
  return out as Readonly<Record<string, Schema.Json>>
})

const loadToolBlobMeta = Effect.fnUntraced(function* (db: Db, msgs: readonly SessionMessage.MediaInfo[]) {
  const hashes = new Set<BlobStore.Hash>()
  for (const m of msgs) {
    if (m.type !== "assistant") continue
    for (const p of m.content)
      if (p.type === "tool" && (p.state.status === "completed" || p.state.status === "error"))
        for (const c of p.state.content ?? []) if (isToolFileRef(c)) hashes.add(SessionStored.refHash(c.uri))
  }
  return yield* SessionBlob.loadMeta(db, hashes, { referencedOnly: false })
})

const hydrateRecentText = Effect.fnUntraced(function* (
  db: Db,
  sessionID: SessionSchema.ID,
  firstSeq: number,
  cmp: SessionMessage.CompactionCompleted,
) {
  const keepID = cmp.metadata?.keepID
  if (!isMessageID(keepID)) return cmp
  const recent = yield* SessionHistory.recentText(db, sessionID, keepID, firstSeq, (db, rows) =>
    SessionHistory.decodeMessageRowsWithRefs(db, rows).pipe(Effect.map((messages) => messages.map(stubMsg))),
  )
  if (recent === undefined) return cmp
  return { ...cmp, metadata: { ...cmp.metadata, recent } }
})

const resolveWindowLimits = Effect.fnUntraced(function* (modelRef: Model.Ref | undefined) {
  const models = modelRef ? Option.getOrUndefined(yield* Effect.serviceOption(Model.Service)) : undefined
  const info = modelRef && models ? yield* models.get(modelRef.providerID, modelRef.id) : undefined
  const limit = info ? nonNeg(SessionCompaction.inputWindow(info.limit)) : 0
  if (!info || limit <= 0) return { limit: 0 }
  const cfg = Option.getOrUndefined(yield* Effect.serviceOption(Config.Service))
  let buffer: SessionCompaction.Settings["buffer"]
  if (cfg) {
    for (const e of (yield* cfg.entries()) as readonly Entry[])
      if (e.type === "document" && e.info.compaction?.buffer !== undefined) buffer = e.info.compaction.buffer
  }
  const ceiling = SessionCompaction.calculateCeiling(info.limit, buffer)
  if (!Number.isFinite(ceiling)) return { limit }
  const compactionTrigger = Math.max(0, Math.min(limit, Math.round(ceiling)))
  return { limit, compactionTrigger, reserve: Math.max(0, limit - compactionTrigger) }
})

const loadAndPrepare = Effect.fnUntraced(function* (sessionID: SessionSchema.ID, includeText: boolean) {
  const { db } = yield* Database.Service
  const g = Option.getOrUndefined(yield* Effect.serviceOption(Global.Service))
  const paths: GlobalPaths = { home: g?.home ?? "", config: g?.config ?? "" }

  const header = yield* db
    .select({
      directory: SessionTable.directory,
      workspaceID: SessionTable.workspace_id,
      model: SessionTable.model,
      epochStart: InstructionStateTable.epoch_start,
      initialValues: InstructionStateTable.initial_values,
    })
    .from(SessionTable)
    .leftJoin(InstructionStateTable, eq(InstructionStateTable.session_id, SessionTable.id))
    .where(eq(SessionTable.id, sessionID))
    .get()
    .pipe(Effect.orDie)
  if (!header) return yield* new SessionErrors.NotFoundError({ sessionID })

  const byS = eq(SessionMessageTable.session_id, sessionID)
  const modelCol = sql<string | null>`json_extract(${SessionMessageTable.data}, '$.model')`
  const nativeCol = sql<number>`coalesce(json_extract(${SessionMessageTable.data}, '$.native.messages'), json_extract(${SessionMessageTable.data}, '$.providerContext')) is not null`
  const completedComp = and(
    byS,
    eq(SessionMessageTable.type, "compaction"),
    sql`json_extract(${SessionMessageTable.data}, '$.status') = 'completed'`,
  )
  const maxRow = yield* db
    .select({ maxSeq: sql<number | null>`max(${SessionMessageTable.seq})` })
    .from(SessionMessageTable)
    .where(byS)
    .get()
    .pipe(Effect.orDie)
  const watermark = maxRow?.maxSeq
  const hi = watermark !== null && watermark !== undefined ? lte(SessionMessageTable.seq, watermark) : undefined
  const [lastAsst, compRows] =
    hi === undefined
      ? [undefined, []]
      : yield* Effect.all(
          [
            db
              .select({ model: modelCol })
              .from(SessionMessageTable)
              .where(and(byS, hi, eq(SessionMessageTable.type, "assistant")))
              .orderBy(desc(SessionMessageTable.seq))
              .limit(1)
              .get()
              .pipe(Effect.orDie),
            db
              .select({ seq: SessionMessageTable.seq, model: modelCol, isNative: nativeCol })
              .from(SessionMessageTable)
              .where(and(completedComp, hi))
              .orderBy(desc(SessionMessageTable.seq))
              .all()
              .pipe(Effect.orDie),
          ],
          { concurrency: "unbounded" },
        )

  const model =
    (lastAsst?.model ? Option.getOrUndefined(decodeModelJson(lastAsst.model)) : undefined) ??
    (header.model ? toModelRef(header.model) : undefined)
  const sameModel = (m: Model.Ref | undefined) => !model || (m?.providerID === model.providerID && m.id === model.id)
  const canReplay = (m: SessionMessage.MediaInfo) =>
    !(m.type === "compaction" && SessionHistory.isNativeCompaction(m)) ||
    (sameModel(m.model) && Option.isSome(decodeNativeWindow(m.native.messages)))
  const bounds = [
    ...compRows
      .filter((r) => !r.isNative || sameModel(r.model ? Option.getOrUndefined(decodeModelJson(r.model)) : undefined))
      .map((r) => r.seq),
    undefined,
  ]

  let active: Array<{ seq: number; message: SessionMessage.MediaInfo }> = []
  for (const bound of bounds) {
    if (hi === undefined) break
    const where = bound === undefined ? and(byS, hi) : and(byS, gte(SessionMessageTable.seq, bound), hi)
    const rows = yield* db
      .select()
      .from(SessionMessageTable)
      .where(where)
      .orderBy(asc(SessionMessageTable.seq))
      .all()
      .pipe(Effect.orDie)
    const decoded = yield* SessionHistory.decodeMessageRowsWithRefs(db, rows)
    if (bound !== undefined && (!decoded[0] || !canReplay(decoded[0]))) continue
    active = rows.map((row, i) => ({ seq: row.seq, message: decoded[i]! }))
    break
  }
  const first = active[0]
  if (first?.message.type === "compaction" && first.message.status === "completed")
    active[0] = { ...first, message: yield* hydrateRecentText(db, sessionID, first.seq, first.message) }

  const native = active.findLast((e) => isNative(e.message))
  const epochStart = header.epochStart ?? Number.POSITIVE_INFINITY
  const visible = active.filter(
    (e) =>
      !(e.message.type === "system" && native && e.seq < native.seq) &&
      !(e.message.type === "system" && e.message.metadata?.notice === "instructions" && e.seq < epochStart) &&
      canReplay(e.message),
  )

  const [rawValues, toolBlobs] = yield* Effect.all(
    [
      loadInstructionBlobs(db, header.initialValues),
      loadToolBlobMeta(
        db,
        visible.map((e) => e.message),
      ),
    ],
    { concurrency: "unbounded" },
  )
  const prompt = yield* resolvePrompt(
    sessionID,
    model,
    header.directory,
    header.workspaceID ?? undefined,
    rawValues,
    includeText,
    paths,
  )
  const items = projectMessages(visible, model ?? FALLBACK_MODEL, toolBlobs, paths)
  const lastStep = items.findLast((e): e is StepEvent => e.kind === "step")
  return {
    sessionID,
    throughSeq: nonNeg(maxRow?.maxSeq),
    compactionCount: compRows.length,
    model,
    prompt,
    items,
    measuredPrompt: lastStep?.prompt ?? 0,
  }
})

export const get = Effect.fn("SessionContextUsage.get")(function* (
  input: Input,
): Effect.fn.Return<SCU.Info, SessionErrors.NotFoundError | SessionErrors.MessageDecodeError, Database.Service> {
  const p = yield* loadAndPrepare(input.sessionID, input.includeText === true)
  const limits = yield* resolveWindowLimits(p.model)
  const attr = attributeEpoch(p.items, p.prompt, input.topItems ?? 12)
  const system = p.prompt.system.map(({ label, source, chars, tokens, text }) => ({
    label,
    source,
    chars,
    tokens,
    ...(text !== undefined ? { text } : {}),
  }))
  const window: SCU.Window = {
    measured: attr.lastStep?.prompt ?? 0,
    ...limits,
    lastOutput: attr.lastStep?.output ?? 0,
    lastReasoning: attr.lastStep?.reasoning ?? 0,
    ...(p.model ? { model: p.model } : {}),
  }
  return {
    sessionID: p.sessionID,
    throughSeq: p.throughSeq,
    compacted: p.compactionCount > 0,
    compactionCount: p.compactionCount,
    estimatedTotal: attr.estimatedTotal,
    window,
    cache: attr.cache,
    media: attr.media,
    prompt: { source: p.prompt.source, system, tools: p.prompt.tools },
    buckets: attr.buckets,
    steps: attr.steps,
  }
})

/** Returns a lightweight, wire-ordered provider request index without embedding message bodies. */
export const raw = Effect.fn("SessionContextUsage.raw")(function* (
  input: RawInput,
): Effect.fn.Return<SCU.RawInfo, SessionErrors.NotFoundError | SessionErrors.MessageDecodeError, Database.Service> {
  const keep = input.includePrompt === true
  const p = yield* loadAndPrepare(input.sessionID, keep)
  const parts: SCU.RawPart[] = []
  let offsetTokens = 0
  const push = (draft: RawDraft) => {
    const tokens = nonNeg(draft.tokens)
    parts.push({ index: parts.length, ...draft, chars: nonNeg(draft.chars), tokens, offsetTokens })
    offsetTokens += tokens
  }
  for (const s of p.prompt.system)
    push({
      slot: "system",
      wire: s.wire,
      role: "system",
      category: s.category,
      title: s.label,
      chars: s.chars,
      tokens: s.tokens,
      ref: s.ref,
      ...(keep && s.text !== undefined ? { text: s.text } : {}),
    })
  if (p.prompt.tools.length > 0) {
    const n = p.prompt.tools.length
    const text = keep
      ? `[${p.prompt.tools
          .map((t) => t.text)
          .filter(Boolean)
          .join(",")}]`
      : undefined
    const chars = text !== undefined ? text.length : toolsLen(p.prompt.tools)
    push({
      slot: "tools",
      wire: "tools.definitions[]",
      role: "tools",
      category: "cm_catalog",
      title: `Tool definitions (${n})`,
      chars,
      tokens: estimateTokens(chars, 3.5),
      meta: `${n} ${n === 1 ? "tool" : "tools"}`,
      ref: { kind: "tools" },
      ...(text !== undefined ? { text } : {}),
    })
  }
  for (const it of p.items) if (it.kind === "wire") push(it.part)
  return {
    sessionID: p.sessionID,
    throughSeq: p.throughSeq,
    source: p.prompt.source,
    ...(p.model ? { model: p.model } : {}),
    measuredPrompt: p.measuredPrompt,
    parts,
  }
})
