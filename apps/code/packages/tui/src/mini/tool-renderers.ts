// Per-tool display rules shared across `mai run` output paths.
//
// Each known tool (shell, edit, write, subagent, etc.) has a ToolRule that controls
// four display hooks:
//
//   view       → visibility policy for progress/final scrollback entries and
//                whether completed finals can render as structured snapshots
//   run        → inline summary for the non-interactive `run` command output
//   scroll     → text formatting for start/progress/final scrollback entries
//   snap       → structured snapshot (code block, diff, task card) for rich
//                scrollback entries
//
// Tools not in TOOL_RULES get fallback formatting.
import os from "os"
import stripAnsi from "strip-ansi"
import type { SessionMessageAssistantTool } from "@mdevs/mai-client/promise"
import { Locale } from "../util/locale"
import {
  canonicalToolName,
  finiteNumber,
  primitiveInputSummary,
  toolDisplayMetadata,
  webSearchProviderLabel,
} from "../util/tool-display"
import { formatPath } from "../util/path-format"
import { isRecord } from "../util/record"
import { parseTodos, todoMarker } from "../util/todo"
import type { ToolSnapshot } from "./types"

export { canonicalToolName } from "../util/tool-display"

export type ToolView = {
  output: boolean
  final: boolean
  snap?: "code" | "diff" | "structured"
}

export type ToolPhase = "start" | "progress" | "final"

export type ToolDict = Record<string, unknown>

export type PatchFile = {
  status?: string
  file?: string
  from?: string
  patch?: string
  deletions?: number
}

export type ToolInput = ToolDict & {
  id?: string
  path?: string
  pattern?: string
  url?: string
  query?: string
  agent?: string
  description?: string
  name?: string
  operation?: string
  line?: number
  character?: number
  content?: string
  command?: string
  workdir?: string
  questions?: Array<{ question?: string }>
  diff?: string
}

export type ToolMetadata = ToolDict & {
  name?: string
  count?: number
  matches?: number
  diff?: string
  provider?: unknown
  files?: PatchFile[]
  answers?: string[][]
  exit?: number
}

export type ToolFrame = {
  directory?: string
  raw: string
  name: string
  input: ToolDict
  meta: ToolDict
  state: ToolDict
  status: string
  error: string
  output: string
  time: {
    start?: number
    end?: number
  }
}

export type ToolInline = {
  icon: string
  title: string
  description?: string
  mode?: "inline" | "block"
  body?: string
}

export type ToolProps = {
  input: ToolInput
  metadata: ToolMetadata
  frame: ToolFrame
}

export type ToolName =
  | "invalid"
  | "shell"
  | "write"
  | "edit"
  | "patch"
  | "batch"
  | "subagent"
  | "todowrite"
  | "question"
  | "read"
  | "glob"
  | "grep"
  | "list"
  | "lsp"
  | "webfetch"
  | "websearch"
  | "skill"

export type ToolRule = {
  view: ToolView
  run: (props: ToolProps) => ToolInline
  scroll?: Partial<Record<ToolPhase, (props: ToolProps) => string>>
  snap?: (props: ToolProps) => ToolSnapshot | undefined
}

export type ToolRegistry = Record<ToolName, ToolRule>

export type AnyToolRule = ToolRule

export function dict(v: unknown): ToolDict {
  return isRecord(v) ? { ...v } : {}
}

export function props(frame: ToolFrame): ToolProps {
  return {
    input: frame.input,
    metadata: frame.meta,
    frame,
  }
}

export function text(v: unknown): string {
  return typeof v === "string" ? v : ""
}

export function toolOutputText(name: string, content: ReadonlyArray<{ type: string; text?: string }> | undefined) {
  if (!content) return ""
  // V2 shell content appends model-only status after the user-visible command output.
  if (canonicalToolName(name) === "shell") return content.find((item) => item.type === "text")?.text ?? ""
  const joined = content.flatMap((item) => (item.type === "text" && item.text ? [item.text] : [])).join("\n")
  if (canonicalToolName(name) === "read") return readDisplayText(joined) ?? joined
  return joined
}

/** Read's model content is a JSON page envelope; unwrap the human-facing text. */
export function readDisplayText(text: string): string | undefined {
  if (!text.startsWith("{")) return undefined
  const parsed = (() => {
    try {
      return JSON.parse(text) as unknown
    } catch {
      return undefined
    }
  })()
  const envelope = dict(parsed)
  if (typeof envelope.content === "string" && (envelope.type === "text-page" || envelope.encoding === "utf8"))
    return envelope.content
  if (!Array.isArray(envelope.entries)) return undefined
  return envelope.entries
    .flatMap((entry): string[] => {
      if (typeof entry === "string") return [entry]
      const path = dict(entry).path
      return typeof path === "string" ? [path] : []
    })
    .join("\n")
}

export function normalizeInput(name: string, value: unknown) {
  const input = dict(value)
  const path = typeof input.path === "string" ? input.path : text(input.filePath)
  const agent = typeof input.agent === "string" ? input.agent : text(input.subagent_type)
  return {
    ...input,
    ...(["read", "write", "edit", "lsp"].includes(name) && path ? { path } : {}),
    ...(name === "subagent" && agent ? { agent } : {}),
  }
}

export function normalizeFile(value: unknown): PatchFile | undefined {
  const file = dict(value)
  const name = text(file.file) || text(file.relativePath) || text(file.filePath)
  if (!name) return
  const legacy = text(file.type)
  const status =
    text(file.status) ||
    (legacy === "add"
      ? "added"
      : legacy === "delete"
        ? "deleted"
        : legacy === "update"
          ? "modified"
          : legacy === "move"
            ? "moved"
            : legacy)
  const patch = typeof file.patch === "string" ? file.patch : undefined
  const deletions = finiteNumber(file.deletions)
  return {
    ...file,
    file: name,
    ...(status === "moved" && text(file.filePath) ? { from: text(file.filePath) } : {}),
    ...(status ? { status } : {}),
    ...(patch === undefined ? {} : { patch }),
    ...(deletions === undefined ? {} : { deletions }),
  }
}

export function normalizeMetadata(name: string, value: unknown) {
  const metadata = dict(value)
  const files = list(metadata.files).flatMap((item) => {
    const file = normalizeFile(item)
    return file ? [file] : []
  })
  const sessionID = text(metadata.sessionID) || text(metadata.sessionId)
  return {
    ...metadata,
    ...(["edit", "patch"].includes(name) && Array.isArray(metadata.files) ? { files } : {}),
    ...(name === "subagent" && sessionID ? { sessionID } : {}),
  }
}

export function normalizeTool(tool: SessionMessageAssistantTool): SessionMessageAssistantTool {
  const name = canonicalToolName(tool.name)
  if (tool.state.status === "streaming") return { ...tool, name }
  return {
    ...tool,
    name,
    state: {
      ...tool.state,
      input: normalizeInput(name, tool.state.input),
      metadata: normalizeMetadata(name, toolDisplayMetadata(tool.state)),
    },
  } as SessionMessageAssistantTool
}

export function list<T>(v: unknown): T[] {
  if (!Array.isArray(v)) {
    return []
  }

  return v
}

export function span(frame: ToolFrame): string {
  const start = frame.time.start
  const end = frame.time.end
  if (start === undefined || end === undefined || end <= start) {
    return ""
  }

  return Locale.duration(end - start)
}

export function fail(ctx: ToolFrame): string {
  const error = toolError(ctx)
  if (error) {
    return `✖ échec de ${ctx.name} : ${error}`
  }

  return `✖ échec de ${ctx.name}`
}

export function toolError(ctx: ToolFrame): string {
  if (ctx.error) {
    return ctx.error
  }

  const state = text(ctx.state.error).trim()
  if (state) {
    return state
  }

  return ctx.raw.trim()
}

export function fallbackStart(ctx: ToolFrame): string {
  const extra = primitiveInputSummary(ctx.input)
  if (!extra) {
    return `⚙ ${ctx.name}`
  }

  return `⚙ ${ctx.name} ${extra}`
}

export function fallbackFinal(ctx: ToolFrame): string {
  if (ctx.status === "error") {
    return fail(ctx)
  }

  if (ctx.status && ctx.status !== "completed") {
    return ctx.raw.trim()
  }

  const time = span(ctx)
  if (!time) {
    return `${ctx.name} terminé`
  }

  return `${ctx.name} terminé · ${time}`
}

export function toolPath(input?: string, opts: { home?: boolean; directory?: string } = {}): string {
  return formatPath(input, {
    base: opts.directory ?? process.cwd(),
    home: opts.home ? os.homedir() : undefined,
    forwardSlashes: true,
  })
}

export function displayPath(p: ToolProps, input?: string, opts: { home?: boolean } = {}) {
  return toolPath(input, { ...opts, directory: p.frame.directory })
}

export function fallbackInline(ctx: ToolFrame): ToolInline {
  const title = Object.keys(ctx.input).length > 0 ? JSON.stringify(ctx.input) : "Inconnu"

  return {
    icon: "⚙",
    title: `${ctx.name} ${title}`,
  }
}

export function count(n: number, label: string): string {
  return `${n} ${label}${n === 1 ? "" : "s"}`
}

export function runGlob(p: ToolProps): ToolInline {
  const root = p.input.path ?? ""
  const title = `Glob « ${p.input.pattern ?? ""} »`
  const suffix = root ? `dans ${displayPath(p, root)}` : ""
  const matches = p.metadata.count
  const description =
    matches === undefined ? suffix : `${suffix}${suffix ? " · " : ""}${count(matches, "correspondance")}`
  return {
    icon: "✱",
    title,
    ...(description && { description }),
  }
}

export function runGrep(p: ToolProps): ToolInline {
  const root = p.input.path ?? ""
  const title = `Grep « ${p.input.pattern ?? ""} »`
  const suffix = root ? `dans ${displayPath(p, root)}` : ""
  const matches = p.metadata.matches
  const description =
    matches === undefined ? suffix : `${suffix}${suffix ? " · " : ""}${count(matches, "correspondance")}`
  return {
    icon: "✱",
    title,
    ...(description && { description }),
  }
}

export function runList(p: ToolProps): ToolInline {
  const dir = text(dict(p.input).path)
  return {
    icon: "→",
    title: dir ? `Liste ${displayPath(p, dir)}` : "Liste",
  }
}

export function runRead(p: ToolProps): ToolInline {
  const file = displayPath(p, p.input.path)
  const description = primitiveInputSummary(p.frame.input, ["path"]) || undefined
  return {
    icon: "→",
    title: `Lecture ${file}`,
    ...(description && { description }),
  }
}

export function runWrite(p: ToolProps): ToolInline {
  return {
    icon: "←",
    title: `Écriture ${displayPath(p, p.input.path)}`,
    mode: "block",
    body: p.frame.status === "completed" ? p.frame.output : undefined,
  }
}

export function runWebfetch(p: ToolProps): ToolInline {
  const url = p.input.url ?? ""
  return {
    icon: "%",
    title: url ? `WebFetch ${url}` : "WebFetch",
  }
}

export function runEdit(p: ToolProps): ToolInline {
  const file = list<PatchFile>(p.metadata.files)[0]
  return {
    icon: "←",
    title: `Modification ${displayPath(p, p.input.path)}`,
    mode: "block",
    body: file?.patch ?? p.metadata.diff,
  }
}

export function runWebSearch(p: ToolProps): ToolInline {
  const title = webSearchProviderLabel(p.metadata.provider)
  return {
    icon: "◈",
    title: p.input.query ? `${title} « ${p.input.query} »` : title,
  }
}

export function runTask(p: ToolProps): ToolInline {
  const kind = Locale.titlecase(p.input.agent || "inconnu")
  const desc = p.input.description
  const icon = p.frame.status === "error" ? "✗" : p.frame.status === "running" ? "•" : "✓"
  return {
    icon,
    title: desc || `Sous-agent ${kind}`,
    description: desc ? `Agent ${kind}` : undefined,
  }
}

export function runSkill(p: ToolProps): ToolInline {
  const name = p.metadata.name ?? p.input.id ?? ""
  return {
    icon: "→",
    title: `Compétence « ${name} »`,
  }
}

export function runPatch(p: ToolProps): ToolInline {
  const files = p.metadata.files?.length ?? 0
  if (files === 0) {
    return {
      icon: "%",
      title: "Patch",
    }
  }

  return {
    icon: "%",
    title: `Patch ${files} fichier${files === 1 ? "" : "s"}`,
  }
}

export function runTodo(p: ToolProps): ToolInline {
  return {
    icon: "#",
    title: "Tâches",
    mode: "block",
    body: parseTodos(p.frame.input.todos)
      .map((item) => `${todoMarker(item.status)} ${item.content}`)
      .join("\n"),
  }
}

export function runQuestion(p: ToolProps): ToolInline {
  const total = list(p.frame.input.questions).length
  return {
    icon: "→",
    title: `${total} question${total === 1 ? "" : "s"} posée${total === 1 ? "" : "s"}`,
  }
}

export function runInvalid(p: ToolProps): ToolInline {
  return {
    icon: "✗",
    title: "Outil invalide",
    mode: "block",
    body: p.frame.status === "completed" ? p.frame.output : undefined,
  }
}

export function runBatch(p: ToolProps): ToolInline {
  const calls = list(dict(p.input).tool_calls).length
  return {
    icon: "#",
    title: calls > 0 ? `Lot de ${calls} outil${calls === 1 ? "" : "s"}` : "Lot",
    mode: "block",
    body: p.frame.status === "completed" ? p.frame.output : undefined,
  }
}

export function lspTitle(
  input: {
    operation?: string
    path?: string
    line?: number
    character?: number
  },
  opts: { home?: boolean; directory?: string } = {},
): string {
  const op = input.operation || "requête"
  const file = input.path ? toolPath(input.path, opts) : ""
  const line = typeof input.line === "number" ? input.line : undefined
  const char = typeof input.character === "number" ? input.character : undefined
  const pos = line !== undefined && char !== undefined ? `:${line}:${char}` : ""
  if (!file) {
    return `LSP ${op}`
  }

  return `LSP ${op} ${file}${pos}`
}

export function runLsp(p: ToolProps): ToolInline {
  return {
    icon: "→",
    title: lspTitle(p.input, { directory: p.frame.directory }),
  }
}

export function patchTitle(file: PatchFile, directory?: string): string {
  if (file.status === "added") {
    return `# Créé ${toolPath(file.file, { directory })}`
  }
  if (file.status === "deleted") {
    return `# Supprimé ${toolPath(file.file, { directory })}`
  }
  if (file.status === "moved") {
    return `# Déplacé ${toolPath(file.from, { directory })} -> ${toolPath(file.file, { directory })}`
  }

  return `# Modifié ${toolPath(file.file, { directory })}`
}

export function snapWrite(p: ToolProps): ToolSnapshot | undefined {
  const file = p.input.path || ""
  const content = p.input.content || ""
  if (!file && !content) {
    return undefined
  }

  return {
    kind: "code",
    title: `# Écrit ${displayPath(p, file)}`,
    content,
    file,
  }
}

export function snapEdit(p: ToolProps): ToolSnapshot | undefined {
  const item = list<PatchFile>(p.metadata.files)[0]
  const file = item?.file || p.input.path || ""
  const diff = item?.patch || p.metadata.diff || ""
  if (!file || !diff.trim()) {
    return undefined
  }

  return {
    kind: "diff",
    items: [
      {
        title: `# Modifié ${displayPath(p, file)}`,
        diff,
        file,
      },
    ],
  }
}

export function snapPatch(p: ToolProps): ToolSnapshot | undefined {
  const files = list<PatchFile>(p.frame.meta.files)
  if (files.length === 0) {
    return undefined
  }

  const items = files.flatMap((file) => {
    if (!file || typeof file !== "object") {
      return []
    }

    const diff = typeof file.patch === "string" ? file.patch : ""
    if (!diff.trim()) {
      return []
    }

    const name = file.file
    return [
      {
        title: patchTitle(file, p.frame.directory),
        diff,
        file: name,
        deletions: typeof file.deletions === "number" ? file.deletions : 0,
      },
    ]
  })

  if (items.length !== files.length) {
    return undefined
  }

  return {
    kind: "diff",
    items,
  }
}

export function snapTask(p: ToolProps): ToolSnapshot {
  const kind = Locale.titlecase(p.input.agent || "general")
  const desc = p.input.description
  const rows = [desc].filter((item): item is string => Boolean(item))

  return {
    kind: "task",
    title: `# Sous-agent ${kind}`,
    rows,
    tail: "",
  }
}

export function snapTodo(p: ToolProps): ToolSnapshot {
  return {
    kind: "todo",
    items: parseTodos(p.frame.input.todos),
  }
}

export function snapQuestion(p: ToolProps): ToolSnapshot {
  const answers = list<unknown[]>(p.frame.meta.answers)
  const items = list<{ question?: string }>(p.frame.input.questions).map((item, i) => {
    const answer = list<string>(answers[i]).filter((entry) => typeof entry === "string")
    return {
      question: item.question || `Question ${i + 1}`,
      answer: answer.length > 0 ? answer.join(", ") : "(aucune réponse)",
    }
  })

  return {
    kind: "question",
    items,
    tail: "",
  }
}

export function scrollBashStart(p: ToolProps): string {
  const cmd = p.input.command ?? ""
  const wd = p.input.workdir ?? ""
  const formatted = wd && wd !== "." ? displayPath(p, wd, { home: true }) : ""
  const dir = formatted === "." ? "" : formatted
  if (cmd && !dir) {
    return `$ ${cmd}`
  }

  if (!cmd) {
    return dir ? `${dir}$` : ""
  }

  return `${dir}$ ${cmd}`
}

export function scrollBashProgress(p: ToolProps): string {
  const out = stripAnsi(p.frame.raw)
  const cmd = (p.input.command ?? "").trim()
  const fmt = (text: string) => {
    const body = text.replace(/^\n+/, "").replace(/\n+$/, "")
    return body ? `\n${body}` : ""
  }

  if (!cmd) {
    return out.replace(/\n+$/, "")
  }

  const wdRaw = (p.input.workdir ?? "").trim()
  const wd = wdRaw ? displayPath(p, wdRaw, { home: true }) : ""
  const lines = out.split("\n")
  const first = (lines[0] || "").trim()
  const second = (lines[1] || "").trim()

  if (wd && (first === wd || first === wdRaw) && second === cmd) {
    return fmt(lines.slice(2).join("\n"))
  }

  if (first === cmd || first === `$ ${cmd}`) {
    return fmt(lines.slice(1).join("\n"))
  }

  if (wd && (first === `${wd} ${cmd}` || first === `${wdRaw} ${cmd}`)) {
    return fmt(lines.slice(1).join("\n"))
  }

  return fmt(out)
}

export function scrollShellFinal(p: ToolProps): string {
  if (p.frame.status === "error") {
    return fail(p.frame)
  }

  const code = p.metadata.exit
  const time = span(p.frame)
  if (code === undefined) {
    if (!time) {
      return "shell terminé"
    }

    return `shell terminé · ${time}`
  }

  return `shell terminé (code ${code})${time ? ` · ${time}` : ""}`
}

export function scrollReadStart(p: ToolProps): string {
  const file = displayPath(p, p.input.path)
  const extra = primitiveInputSummary(p.frame.input, ["path"])
  const tail = extra ? ` ${extra}` : ""
  return `→ Lecture ${file}${tail}`.trim()
}

export function scrollWriteStart(_: ToolProps): string {
  return ""
}

export function scrollEditStart(_: ToolProps): string {
  return ""
}

export function scrollPatchStart(_: ToolProps): string {
  return ""
}

export function patchLine(file: PatchFile, directory?: string): string {
  if (file.status === "added") {
    return `+ Créé ${toolPath(file.file, { directory })}`
  }

  if (file.status === "deleted") {
    return `- Supprimé ${toolPath(file.file, { directory })}`
  }
  if (file.status === "moved") {
    return `→ Déplacé ${toolPath(file.from, { directory })} → ${toolPath(file.file, { directory })}`
  }

  return `~ Modifié ${toolPath(file.file, { directory })}`
}

export function scrollPatchFinal(p: ToolProps): string {
  if (p.frame.status === "error") {
    return fail(p.frame)
  }

  const files = list<PatchFile>(p.frame.meta.files)
  if (files.length === 0) {
    const time = span(p.frame)
    if (!time) {
      return "patch"
    }

    return `patch · ${time}`
  }

  const showModified = !files.some((file) => file?.status && file.status !== "modified")
  const shown = files.filter((file) => showModified || file.status !== "modified")
  const rows = shown.slice(0, 6).map((file) => patchLine(file, p.frame.directory))
  if (shown.length > 6) {
    rows.push(`… et ${shown.length - 6} de plus`)
  }

  if (rows.length > 0) {
    return rows.join("\n")
  }

  return patchLine(files[0]!, p.frame.directory)
}

export function scrollTaskStart(_: ToolProps): string {
  return ""
}

export function taskResult(output: string): string | undefined {
  if (!output.trim()) {
    return undefined
  }

  const match = output.match(/<task_result>\s*([\s\S]*?)\s*<\/task_result>/)
  if (match) {
    return match[1].trim() || undefined
  }

  const next = output
    .split("\n")
    .filter((line) => !line.startsWith("task_id:"))
    .join("\n")
    .trim()
  return next || undefined
}

export function scrollTaskFinal(p: ToolProps): string {
  if (p.frame.status === "error") {
    return fail(p.frame)
  }

  const kind = Locale.titlecase(p.input.agent || "general")
  const row = p.input.description
  if (!row) {
    return `# Sous-agent ${kind}`
  }

  return `# Sous-agent ${kind}\n${row}`
}

export function scrollTodoStart(_: ToolProps): string {
  return ""
}

export function scrollQuestionStart(_: ToolProps): string {
  return ""
}

export function scrollQuestionFinal(p: ToolProps): string {
  const q = p.input.questions ?? []
  const a = p.metadata.answers ?? []
  const time = span(p.frame)
  if (q.length === 0) {
    if (!time) {
      return "0 question"
    }

    return `0 question · ${time}`
  }

  const rows: string[] = []
  for (const [i, item] of q.slice(0, 4).entries()) {
    const prompt = item.question
    const reply = a[i] ?? []
    rows.push(`? ${prompt || `Question ${i + 1}`}`)
    rows.push(`  ${reply.length > 0 ? reply.join(", ") : "(aucune réponse)"}`)
  }

  if (q.length > 4) {
    rows.push(`… et ${q.length - 4} de plus`)
  }

  return rows.join("\n")
}

export function scrollLspStart(p: ToolProps): string {
  return `→ ${lspTitle(p.input, { directory: p.frame.directory })}`
}

export function scrollSkillStart(p: ToolProps): string {
  return `→ Compétence « ${p.metadata.name ?? p.input.id ?? ""} »`
}

export function scrollGlobStart(p: ToolProps): string {
  const pattern = p.input.pattern ?? ""
  const head = pattern ? `✱ Glob « ${pattern} »` : "✱ Glob"
  const dir = p.input.path ?? ""
  if (!dir) {
    return head
  }

  return `${head} dans ${displayPath(p, dir)}`
}

export function scrollGlobFinal(p: ToolProps): string {
  return toolError(p.frame) || fail(p.frame)
}

export function scrollGrepStart(p: ToolProps): string {
  const pattern = p.input.pattern ?? ""
  const head = pattern ? `✱ Grep « ${pattern} »` : "✱ Grep"
  const dir = p.input.path ?? ""
  if (!dir) {
    return head
  }

  return `${head} dans ${displayPath(p, dir)}`
}

export function scrollListStart(p: ToolProps): string {
  const dir = text(dict(p.input).path)
  if (!dir) {
    return "→ Liste"
  }

  return `→ Liste ${displayPath(p, dir)}`
}

export function scrollWebfetchStart(p: ToolProps): string {
  const url = p.input.url ?? ""
  if (!url) {
    return "% WebFetch"
  }

  return `% WebFetch ${url}`
}

export function scrollWebSearchStart(p: ToolProps): string {
  const title = webSearchProviderLabel(p.metadata.provider)
  const query = p.input.query ?? ""
  if (!query) {
    return `◈ ${title}`
  }

  return `◈ ${title} « ${query} »`
}
