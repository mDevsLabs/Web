/** @jsxImportSource @opentui/solid */
import type { FileDiffInfo } from "@mdevs/mai-client"
import { Plugin } from "@mdevs/mai-plugin/tui"
import { TextAttributes, type RGBA } from "@opentui/core"
import { useTerminalDimensions } from "@opentui/solid"
import { For, Show } from "solid-js"
import type { DiffSource } from "../../config"
import { useTheme } from "../../context/theme"
import { EmptyBorder } from "../../ui/border"
import { DialogHeader, DialogLayout } from "../../ui/dialog"

export type DiffMode = DiffSource
export type DiffView = "split" | "unified"

export type DiffFile = {
  readonly file: string
  readonly patch?: string
  readonly additions: number
  readonly deletions: number
  readonly status: "added" | "deleted" | "modified"
}

export const normalizeDiffs = (diffs: readonly FileDiffInfo[]): DiffFile[] =>
  diffs.map((item) => ({
    file: item.file,
    patch: item.patch,
    additions: item.additions,
    deletions: item.deletions,
    status: item.status,
  }))

export function storedView(value: unknown): DiffView | undefined {
  if (value === "split" || value === "unified") return value
}

export const DIFF_SOURCES = {
  branch: { label: "Tout", description: "Branche + local" },
  committed: { label: "Commité", description: "Commits branche" },
  working: { label: "Non commité", description: "Modifs locales" },
  turn: { label: "Dernier tour", description: "Tour de session" },
} satisfies Record<DiffMode, { label: string; description: string }>

export const VCS_SOURCES = ["branch", "committed", "working"] as const

export const needsBase = (mode: DiffMode) => mode === "branch" || mode === "committed"

/** A half-row of base background between cards: the card's color over its width, the pane surface in the insets. */
export function CardGap(props: { glyph: "▄" | "▀"; card: RGBA; surface: RGBA; inset: number }) {
  const theme = useTheme()
  const half = (color: RGBA, width?: number) => (
    <box
      height={1}
      flexShrink={0}
      {...(width === undefined ? { flexGrow: 1 } : { width })}
      border={[props.glyph === "▄" ? "top" : "bottom"]}
      borderColor={color}
      backgroundColor={theme.background.base}
      customBorderChars={{ ...EmptyBorder, horizontal: props.glyph }}
    />
  )
  return (
    <box height={1} flexShrink={0} flexDirection="row">
      {/* A zero-width inset still claims a cell, which would notch flush cards. */}
      <Show when={props.inset > 0}>{half(props.surface, props.inset)}</Show>
      {half(props.card)}
      <Show when={props.inset > 0}>{half(props.surface, props.inset)}</Show>
    </box>
  )
}

export function DiffViewerHelpDialog(props: {
  context: Plugin.Context
  single: boolean
  fullscreen: boolean
  tree: boolean
}) {
  const dimensions = useTerminalDimensions()
  const theme = props.context.theme.surface("dialog")
  const shortcut =
    (...ids: string[]) =>
    () =>
      ids
        .map((id) => props.context.keymap.shortcuts(id)[0])
        .filter(Boolean)
        .join(" / ")
  const groups = [
    {
      title: "Relecture",
      rows: [
        { shortcut: () => props.context.keymap.shortcuts("diff.next_file").join(" / "), label: "Fichier suivant" },
        {
          shortcut: () => props.context.keymap.shortcuts("diff.previous_file").join(" / "),
          label: "Fichier précédent",
        },
        {
          shortcut: shortcut("diff.mark_reviewed"),
          label: props.single ? "Relire + suivant / rouvrir" : "Relire + replier / rouvrir",
        },
        { shortcut: shortcut("diff.next_hunk", "diff.previous_hunk"), label: "Modification suivante / précédente" },
        { shortcut: () => "clic droit", label: "Menu du fichier (en-tête ou arborescence)" },
      ],
    },
    {
      title: "Défilement",
      rows: [
        { shortcut: shortcut("diff.down", "diff.up"), label: "Bas / haut" },
        { shortcut: shortcut("diff.half_page.down", "diff.half_page.up"), label: "Demi-page bas / haut" },
        { shortcut: shortcut("diff.page.down", "diff.page.up"), label: "Page bas / haut" },
        { shortcut: shortcut("diff.first", "diff.last"), label: "Début / fin" },
      ],
    },
    {
      title: "Affichage",
      rows: [
        { shortcut: shortcut("diff.toggle_view"), label: "Scindé / unifié" },
        { shortcut: shortcut("diff.single_patch"), label: "Tous les fichiers / fichier unique" },
        ...(props.tree
          ? [{ shortcut: shortcut("diff.toggle_file_tree"), label: "Afficher / masquer l’arborescence" }]
          : []),
        { shortcut: shortcut("diff.switch_source"), label: "Changer la source du diff" },
        ...(props.fullscreen
          ? [{ shortcut: shortcut("diff.toggle_fullscreen"), label: "Plein écran / vue scindée" }]
          : []),
        { shortcut: () => props.context.keymap.shortcuts("diff.close").join(" / "), label: "Fermer le diff" },
      ],
    },
  ]

  return (
    <DialogLayout
      header={
        <DialogHeader
          title="Raccourcis du diff"
          closeLabel="esc fermer"
          onClose={() => props.context.ui.dialog.clear()}
        />
      }
    >
      <scrollbox
        id="diff-help-scroll"
        focused
        height={Math.max(
          1,
          Math.min(
            dimensions().height - 6,
            groups.reduce((height, group) => height + group.rows.length + 2, -1),
          ),
        )}
        horizontalScrollbarOptions={{ visible: false }}
        verticalScrollbarOptions={{ visible: false }}
      >
        <box gap={1}>
          <For each={groups}>
            {(group) => (
              <box flexShrink={0}>
                <text fg={theme.text.base} attributes={TextAttributes.BOLD}>
                  {group.title}
                </text>
                <For each={group.rows}>
                  {(row) => (
                    <box flexDirection="row" gap={2}>
                      <text fg={theme.text.base} width={17} flexShrink={0}>
                        {row.shortcut() || "non assigné"}
                      </text>
                      <text fg={theme.text.muted} flexGrow={1} minWidth={0}>
                        {row.label}
                      </text>
                    </box>
                  )}
                </For>
              </box>
            )}
          </For>
        </box>
      </scrollbox>
    </DialogLayout>
  )
}
