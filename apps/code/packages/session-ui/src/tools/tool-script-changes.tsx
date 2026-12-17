import { type FileFact } from "../timeline/facts"
import { type FileRun } from "./file-runs"
// Current Session tool presentation grouped by visual family.
import {
  type Accessor,
  Component,
  createMemo,
  createContext,
  Match,
  Show,
  Switch,
  Index,
  useContext,
  type JSX,
} from "solid-js"
import { Dynamic } from "solid-js/web"
import { useI18n } from "@mdevs/mai-ui/context/i18n"
import { FileIcon } from "@mdevs/mai-ui/file-icon"
import { DiffChanges } from "@mdevs/mai-ui/diff-changes"
import { getFilename } from "@mdevs/mai-util/path"
import { changedFileDiff } from "../components/apply-patch-file"
import type { FileDiffInfo, SessionMessageAssistantTool } from "@mdevs/mai-client/promise"
import { currentToolMetadata, currentToolOutput } from "../message/current-tool-state"
import { stripAnsi } from "./ansi"

import { displayDirectory, samePatchFile, ToolProps, ExecuteOutputRow } from "./tool-base"

export type ScriptOutputPlacement = {
  afterChanges: (partID: string) => boolean
  outputAfter: (fileID: string) => SessionMessageAssistantTool | undefined
}

export const ScriptOutputContext = createContext<ScriptOutputPlacement>({
  afterChanges: () => false,
  outputAfter: () => undefined,
})

export const ScriptOutputProvider = ScriptOutputContext.Provider

// What a script returned, shown as its Output row. A failure shows on its failing row instead.
export function scriptOutputText(
  status: string | undefined,
  output: string | undefined,
  metadata: ToolProps["metadata"],
) {
  if (status === "error" || metadata.error === true) return ""

  return stripAnsi(output ?? "")
    .replace(/\r\n?/g, "\n")
    .trim()
}

/** A file group holding a script's changes: each run in order, direct calls drawn as their own group. */
export function FileChangeRuns(props: {
  runs: readonly FileRun[]
  tools: (tools: Accessor<SessionMessageAssistantTool[]>) => JSX.Element
  render: Component<ToolProps>
  fileOpen?: (key: string) => boolean | undefined
  onFileOpenChange?: (key: string, open: boolean) => void
  onSizeChange?: () => void
}) {
  return (
    <Index each={props.runs}>
      {(run) => {
        const tools = createMemo(() => {
          const value = run()

          return value.type === "tools" ? value.tools : undefined
        })

        const files = createMemo(() => {
          const value = run()

          return value.type === "script" ? value.files : undefined
        })

        return (
          <Show
            when={tools()}
            fallback={
              <Show when={files()}>
                {(list) => (
                  <ScriptChanges
                    files={list()}
                    render={props.render}
                    fileOpen={props.fileOpen}
                    onFileOpenChange={props.onFileOpenChange}
                    onSizeChange={props.onSizeChange}
                  />
                )}
              </Show>
            }
          >
            {(list) => props.tools(list)}
          </Show>
        )
      }}
    </Index>
  )
}

// A change's part id: the fact id less its message.
export function scriptChangePartID(file: FileFact) {
  return file.id.slice(file.id.indexOf(":") + 1)
}

// A script change as the patch view draws it, or undefined for one it can't: no diff, past the size cap, binary, a
// copy or a delete.
export function scriptChangeDiff(file: FileFact): FileDiffInfo | undefined {
  const value = {
    file: file.path,
    patch: file.patch,
    additions: file.additions ?? 0,
    deletions: file.deletions ?? 0,
    status: file.change ?? "modified",
  }

  return changedFileDiff(value) ? value : undefined
}

export type ScriptChangeRun = { type: "patch"; files: FileFact[] } | { type: "counts"; file: FileFact }

// Changes with a diff that follow one another share one group, as a patch's files do; each other change stands alone.
export function scriptChangeRuns(files: readonly FileFact[]): ScriptChangeRun[] {
  const runs: ScriptChangeRun[] = []

  for (const file of files) {
    const last = runs.at(-1)

    if (!scriptChangeDiff(file)) runs.push({ type: "counts", file })
    else if (last?.type === "patch") last.files.push(file)
    else runs.push({ type: "patch", files: [file] })
  }

  return runs
}

/**
 * The changes a script made, in order. Changes with a diff that follow one another share one group, a row per file, as
 * a patch's files do: a script that changes a file more than once lists it once per change, and the group draws each
 * of those diffs under the file's one row. A change without a diff shows what it did as a patch's file header does.
 * Each file opens by the id of its first change.
 */
export function ScriptChanges(props: {
  files: readonly FileFact[]
  render: Component<ToolProps>
  fileOpen?: (key: string) => boolean | undefined
  onFileOpenChange?: (key: string, open: boolean) => void
  onSizeChange?: () => void
}) {
  const placement = useContext(ScriptOutputContext)

  // The Output row of a script whose last change this is, when its changes are drawn right after it.
  const outputAfter = (file: FileFact) => {
    const script = placement.outputAfter(file.id)

    return script
      ? scriptOutputText(script.state.status, currentToolOutput(script), currentToolMetadata(script))
      : undefined
  }

  const runs = createMemo(() => scriptChangeRuns(props.files))

  // One wrapper, as a direct patch's files share one, so the turn's gap falls around the list and not between changes.
  return (
    <div data-component="tool-part-wrapper" data-script-changes="">
      <Index each={runs()}>
        {(run) => {
          const group = createMemo(() => {
            const value = run()

            return value.type === "patch" ? value.files : undefined
          })

          const single = createMemo(() => {
            const value = run()

            return value.type === "counts" ? value.file : undefined
          })

          return (
            <Show
              when={group()}
              fallback={<Show when={single()}>{(file) => <ScriptChangeCounts file={file()} />}</Show>}
            >
              {(files) => (
                <ScriptChangeGroup
                  files={files()}
                  render={props.render}
                  fileOpen={props.fileOpen}
                  onFileOpenChange={props.onFileOpenChange}
                  onSizeChange={props.onSizeChange}
                />
              )}
            </Show>
          )
        }}
      </Index>
      <Show when={props.files.at(-1) && outputAfter(props.files.at(-1)!)}>
        {(value) => (
          <div data-component="execute-tool-calls" data-execute-layout="flat" data-script-output="">
            <ExecuteOutputRow output={value()} flat />
          </div>
        )}
      </Show>
    </div>
  )
}

// Changes with a diff that follow one another, drawn as one patch's files are: a row per file, its diffs under it.
export function ScriptChangeGroup(props: {
  files: readonly FileFact[]
  render: Component<ToolProps>
  fileOpen?: (key: string) => boolean | undefined
  onFileOpenChange?: (key: string, open: boolean) => void
  onSizeChange?: () => void
}) {
  const diffs = createMemo(
    () =>
      props.files.flatMap((file) => {
        const diff = scriptChangeDiff(file)

        return diff ? [diff] : []
      }),
    [],
    {
      // A progress report reads each change again; the same diffs keep their parsed views.
      equals: (previous, next) =>
        previous.length === next.length && previous.every((value, index) => samePatchFile(value, next[index]!)),
    },
  )

  // A file's row opens by the id of its first change, so a later change to it keeps the row as it was.
  const key = (path: string) => props.files.find((file) => file.path === path)?.id ?? path

  return (
    <div
      data-script-change="patch"
      data-timeline-part-id={scriptChangePartID(props.files[0]!)}
      data-timeline-part-ids={props.files.length > 1 ? props.files.map(scriptChangePartID).join(",") : undefined}
    >
      <Dynamic
        component={props.render}
        tool="patch"
        input={{}}
        metadata={{ files: diffs() }}
        status="completed"
        fileOpen={props.fileOpen && ((path: string) => props.fileOpen?.(key(path)))}
        onFileOpenChange={
          props.onFileOpenChange && ((path: string, open: boolean) => props.onFileOpenChange?.(key(path), open))
        }
        deferContent
        virtualizeDiff={false}
        onContentRendered={props.onSizeChange}
      />
    </div>
  )
}

// A change without a diff, shown as a patch's file header shows what it did.
export function ScriptChangeCounts(props: { file: FileFact }) {
  const i18n = useI18n()

  return (
    <div
      data-component="file-counts"
      data-type={props.file.change}
      data-timeline-part-id={scriptChangePartID(props.file)}
    >
      <FileIcon node={{ path: props.file.path, type: "file" }} />
      <span data-slot="file-counts-name">
        <Show when={props.file.path.includes("/")}>
          <span data-slot="file-counts-directory">{`\u202A${displayDirectory(props.file.path)}\u202C`}</span>
        </Show>
        <span data-slot="file-counts-filename">{getFilename(props.file.path)}</span>
      </span>
      <Switch>
        <Match when={props.file.change === "added"}>
          <span data-component="diff-changes" data-appearance="standard">
            <span data-slot="diff-changes-additions">{i18n.t("ui.patch.action.created")}</span>
          </span>
        </Match>
        <Match when={props.file.change === "deleted"}>
          <span data-component="diff-changes" data-appearance="standard">
            <span data-slot="diff-changes-deletions">{i18n.t("ui.patch.action.deleted")}</span>
          </span>
        </Match>
        <Match when={(props.file.additions ?? 0) + (props.file.deletions ?? 0) > 0}>
          <DiffChanges
            appearance="standard"
            markEmpty
            changes={{ additions: props.file.additions ?? 0, deletions: props.file.deletions ?? 0 }}
          />
        </Match>
      </Switch>
    </div>
  )
}
