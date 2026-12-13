// Analyse des transcriptions, patchs, questions et diagnostics de session.
import { PatchDiff } from "../../component/patch-diff"
import { usePathFormatter } from "../../context/path-format"
import { useTheme, useThemes } from "../../context/theme"
import { filetype } from "../../util/filetype"
import { isRecord } from "../../util/record"
import { finiteNumber, toolDisplayContent } from "../../util/tool-display"
import { use } from "./render-context"
import { BlockTool, type ToolProps } from "./tools"
import { type SessionMessageInfo, type SessionInfo } from "@mdevs/mai-client"
import { withTimestampedFallback } from "@mdevs/mai-util/session-title-fallback"
import { createMemo, Index, Show } from "solid-js"

export function stringValue(value: unknown) {
  return typeof value === "string" ? value : undefined
}

export function recordValue(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined
}

export function formatSessionTranscript(
  session: SessionInfo,
  messages: SessionMessageInfo[],
  thinking: boolean,
  tools = true,
) {
  const body = messages.flatMap((message) => {
    if (message.type === "user") return [`## Utilisateur\n\n${message.text}`]
    if (message.type === "shell")
      return [`## Shell\n\n\`\`\`\n$ ${message.command}\n${message.output?.output ?? ""}\n\`\`\``]
    if (message.type !== "assistant") return []
    const content = message.content.flatMap((item) => {
      if (item.type === "text") return [item.text]
      if (item.type === "reasoning") return thinking ? [`_Réflexion :_\n\n${item.text}`] : []
      if (!tools) return []
      const input = typeof item.state.input === "string" ? item.state.input : JSON.stringify(item.state.input, null, 2)
      const output =
        item.state.status === "error"
          ? item.state.error.message
          : item.state.status === "streaming"
            ? ""
            : toolDisplayContent(item.state)
                .flatMap((entry) => (entry.type === "text" ? [entry.text] : [entry.name ?? entry.uri]))
                .join("\n")
      return [`**Outil : ${item.name}**\n\n**Entrée :**\n\`\`\`json\n${input}\n\`\`\`\n\n${output}`]
    })
    if (content.length === 0) return []
    return [`## Assistant\n\n${content.join("\n\n")}`]
  })
  return `# ${withTimestampedFallback(session)}\n\n**ID de session :** ${session.id}\n**Créée le :** ${new Date(session.time.created).toLocaleString("fr-FR")}\n**Mise à jour le :** ${new Date(session.time.updated).toLocaleString("fr-FR")}\n\n---\n\n${body.join("\n\n---\n\n")}\n`
}

// Files a patch, or a Code Mode script, changed: one block per change with its diff, or its counts when the diff is
// missing (a deleted file, or a script's change past the size cap). A change without counts shows only its path.
// Blocks are kept by position, so a running script's stay put as its changes arrive.
// A script's error and permission request stay on its own row, so its changes take no part.
export function PatchedFiles(props: { files: ReturnType<typeof parseScriptChanges>; part?: ToolProps["part"] }) {
  const ctx = use()
  const theme = useTheme()
  const { currentSyntax: syntax } = useThemes()
  const pathFormatter = usePathFormatter()
  const view = createMemo(() => {
    if (ctx.config.diffs?.view === "unified") return "unified"
    if (ctx.config.diffs?.view === "split") return "split"
    return ctx.width > 120 ? "split" : "unified"
  })

  return (
    <box flexDirection="column" gap={1}>
      <Index each={props.files}>
        {(file) => (
          <BlockTool
            path={{
              label: file().type === "add" ? "# Created" : file().type === "delete" ? "# Deleted" : "← Patched",
              value: pathFormatter.format(file().relativePath),
            }}
            part={props.part}
          >
            <Show
              when={file().type !== "delete" && file().patch.includes("@@")}
              fallback={
                <Show when={changeCounts(file())}>
                  {(counts) => (
                    <text>
                      <Show when={counts().additions}>
                        {(text) => <span style={{ fg: theme.diff.text.added }}>{text()}</span>}
                      </Show>
                      <Show when={counts().additions && counts().deletions}> </Show>
                      <Show when={counts().deletions}>
                        {(text) => <span style={{ fg: theme.diff.text.removed }}>{text()}</span>}
                      </Show>
                      {counts().unit}
                    </text>
                  )}
                </Show>
              }
            >
              <box paddingLeft={1} paddingRight={1}>
                <PatchDiff
                  diff={file().patch}
                  hunkFg={theme.diff.text.hunkHeader}
                  view={view()}
                  filetype={filetype(file().relativePath)}
                  syntaxStyle={syntax()}
                  showLineNumbers={true}
                  width="100%"
                  wrapMode={ctx.diffWrapMode()}
                  fg={theme.text.base}
                  addedBg={theme.diff.background.added}
                  removedBg={theme.diff.background.removed}
                  contextBg={theme.diff.background.context}
                  addedSignColor={theme.diff.highlight.added}
                  removedSignColor={theme.diff.highlight.removed}
                  lineNumberFg={theme.diff.lineNumber.text}
                  lineNumberBg={theme.diff.background.context}
                  addedLineNumberBg={theme.diff.lineNumber.background.added}
                  removedLineNumberBg={theme.diff.lineNumber.background.removed}
                />
              </box>
            </Show>
          </BlockTool>
        )}
      </Index>
    </box>
  )
}

/**
 * The line counts a change shows without its diff: "+2 lines", "-40 lines", "+5 -1 lines". Nothing where they are
 * unknown or zero, so a change without counts shows only its path.
 */
export function changeCounts(file: { additions?: number; deletions?: number }) {
  const additions = file.additions ?? 0
  const deletions = file.deletions ?? 0
  if (additions === 0 && deletions === 0) return undefined
  return {
    additions: additions > 0 ? `+${additions}` : "",
    deletions: deletions > 0 ? `-${deletions}` : "",
    unit: additions + deletions === 1 ? " line" : " lines",
  }
}

// A script's changes, like a patch's files, but a change may have no patch and, where nothing could be derived
// without reading the file, no counts.
export function parseScriptChanges(value: unknown) {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const file = recordValue(item)
    const status = stringValue(file?.status)
    const type =
      status === "added" ? "add" : status === "deleted" ? "delete" : status === "modified" ? "update" : undefined
    const relativePath = stringValue(file?.file)
    if (!file || !type || !relativePath) return []
    return [
      {
        type,
        relativePath,
        filePath: relativePath,
        patch: stringValue(file.patch) ?? "",
        additions: finiteNumber(file.additions),
        deletions: finiteNumber(file.deletions),
        movePath: undefined as string | undefined,
      },
    ]
  })
}

export function parseApplyPatchFiles(value: unknown) {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const file = recordValue(item)
    if (!file) return []
    const status = stringValue(file.status)
    const type =
      stringValue(file.type) ??
      (status === "added" ? "add" : status === "deleted" ? "delete" : status === "modified" ? "update" : undefined)
    const relativePath = stringValue(file.file) ?? stringValue(file.relativePath)
    const filePath = stringValue(file.filePath) ?? relativePath
    const patch = stringValue(file.patch)
    const additions = finiteNumber(file.additions)
    const deletions = finiteNumber(file.deletions)
    if (
      !type ||
      !relativePath ||
      !filePath ||
      patch === undefined ||
      additions === undefined ||
      deletions === undefined
    )
      return []
    return [{ type, relativePath, filePath, patch, additions, deletions, movePath: stringValue(file.movePath) }]
  })
}

export function parseQuestions(value: unknown) {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const question = stringValue(recordValue(item)?.question)
    return question ? [{ question }] : []
  })
}

export function parseQuestionAnswers(value: unknown) {
  if (!Array.isArray(value)) return
  return value.map((answer) =>
    Array.isArray(answer) ? answer.filter((item): item is string => typeof item === "string") : [],
  )
}

export function parseDiagnostics(value: unknown, filePath: string) {
  const diagnostics = recordValue(value)?.[filePath]
  if (!Array.isArray(diagnostics)) return []
  return diagnostics
    .flatMap((item) => {
      const diagnostic = recordValue(item)
      const start = recordValue(recordValue(diagnostic?.range)?.start)
      const line = finiteNumber(start?.line)
      const character = finiteNumber(start?.character)
      const message = stringValue(diagnostic?.message)
      if (diagnostic?.severity !== 1 || line === undefined || character === undefined || !message) return []
      return [{ range: { start: { line, character } }, message }]
    })
    .slice(0, 3)
}
