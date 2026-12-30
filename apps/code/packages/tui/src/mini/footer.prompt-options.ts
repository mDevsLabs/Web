// Prompt composer and its state machine for direct interactive mode.
//
// createPromptState() wires keymap command layers, history navigation, and
// `@` autocomplete for files, subagents, and project references.
// It produces a PromptState that RunPromptBody renders as a slim single-line
// composer while the footer view renders any active menus below it.
/** @jsxImportSource @opentui/solid */
import { useRenderer, useTerminalDimensions } from "@opentui/solid"
import fuzzysort from "fuzzysort"
import path from "path"
import { pathToFileURL } from "node:url"
import { createMemo, createResource, type Accessor } from "solid-js"
import { stringWidth } from "../util/string-width"
import { EXIT_COMMANDS } from "./prompt.shared"
import { getSlashAliases } from "../util/slash-aliases"
import { parseFileLineRange, stripFileLineRange } from "../prompt/parse"
import { FOOTER_COMPACT_WIDTH, createFooterMenuState } from "./footer.menu"
import type { RunPromptPart } from "./types"

import {
  footerPromptLayout,
  type Auto,
  type MenuMode,
  type PromptInput,
  type PromptOption,
  type SlashOption,
} from "./footer.prompt-view"

export type PromptOptionsContext = {
  input: PromptInput
  renderer: ReturnType<typeof useRenderer>
  term: ReturnType<typeof useTerminalDimensions>
  query: Accessor<string>
  visible: Accessor<boolean>
  mode: Accessor<MenuMode>
  lines: Accessor<number>
  statusRows: Accessor<number>
  shell: Accessor<boolean>
  images: Accessor<Extract<RunPromptPart, { type: "file" }>[]>
}

export function createPromptOptions(ctx: PromptOptionsContext) {
  const { input, renderer, term, query, visible, mode, lines, statusRows, shell, images } = ctx

  const width = createMemo(() => Math.max(0, input.width() - (input.width() < FOOTER_COMPACT_WIDTH ? 2 : 4)))
  const agents = createMemo<Auto[]>(() => {
    return input
      .agents()
      .filter((item) => !item.hidden && item.mode !== "primary")
      .map((item) => ({
        kind: "mention",
        display: "@" + item.name,
        value: item.id,
        part: {
          type: "agent",
          name: item.id,
          source: {
            start: 0,
            end: 0,
            value: "",
          },
        },
      }))
  })
  const references = createMemo<Auto[]>(() => {
    return input.references().map((item) => ({
      kind: "mention",
      display: "@" + item.name,
      value: item.name,
      description: item.description ?? (item.source.type === "git" ? item.source.repository : item.source.path),
      part: {
        type: "file",
        mime: "application/x-directory",
        filename: item.name,
        url: pathToFileURL(item.path).href,
        source: {
          type: "file",
          path: item.name,
          text: {
            start: 0,
            end: 0,
            value: "",
          },
        },
      },
    }))
  })
  const [fileResults] = createResource(
    () => parseFileLineRange(query()).base,
    async (base) => {
      if (!visible() || mode() !== "mention") {
        return []
      }

      return input.findFiles(base)
    },
    { initialValue: [] as string[] },
  )
  // The line range comes from the current query, not the one the lookup ran
  // for, so a pending lookup never offers a stale `#line`.
  const fileOptions = createMemo(() => {
    const next = parseFileLineRange(query())
    return fileResults().map((item): Auto => {
      const url = pathToFileURL(path.resolve(input.directory(), item))
      let filename = item
      if (next.lineRange && !item.endsWith("/")) {
        filename = `${item}#${next.lineRange.startLine}${next.lineRange.endLine === undefined ? "-" : next.lineRange.endLine !== next.lineRange.startLine ? `-${next.lineRange.endLine}` : ""}`
        url.searchParams.set("start", String(next.lineRange.startLine))
        if (next.lineRange.endLine !== undefined) {
          url.searchParams.set("end", String(next.lineRange.endLine))
        }
      }

      return {
        kind: "mention",
        display: "@" + filename,
        value: filename,
        directory: item.endsWith("/"),
        part: {
          type: "file",
          mime: item.endsWith("/") ? "application/x-directory" : "text/plain",
          filename,
          url: url.href,
          source: {
            type: "file",
            path: item,
            text: {
              start: 0,
              end: 0,
              value: "",
            },
          },
        },
      }
    })
  })
  const files = createMemo(() =>
    fileOptions().map((item) => {
      const parts = item.value.split("/")
      const paths = parts
        .slice(0, item.directory ? -1 : undefined)
        .map((_, index) => "@" + parts.slice(index).join("/"))
      return { ...item, display: paths.find((value) => stringWidth(value) <= width()) ?? paths.at(-1) ?? item.display }
    }),
  )
  const mentionOptions = createMemo(() => [...agents(), ...files(), ...references()])
  const slashOptions = createMemo<SlashOption[]>(() => {
    const builtins = [
      {
        kind: "slash",
        action: "editor" as const,
        name: "editor",
        aliases: getSlashAliases("editor"),
        display: "/editor",
        description: "composer dans votre éditeur externe",
      } satisfies SlashOption,
      {
        kind: "slash",
        action: "settings" as const,
        name: "settings",
        aliases: getSlashAliases("settings"),
        display: "/settings",
        description: "configurer la sortie de transcription Mini",
      } satisfies SlashOption,
      {
        kind: "slash",
        name: "usage",
        aliases: getSlashAliases("usage"),
        display: "/usage",
        description: "afficher l’utilisation (IA, images, audio, stockage)",
      } satisfies SlashOption,
      ...(!input.authenticated?.()
        ? [
            {
              kind: "slash",
              name: "login",
              aliases: getSlashAliases("login"),
              display: "/login",
              description: "se connecter ou vérifier la session mAI",
            } satisfies SlashOption,
          ]
        : [
            {
              kind: "slash",
              name: "logout",
              aliases: getSlashAliases("logout"),
              display: "/logout",
              description: "se déconnecter du compte mAI",
            } satisfies SlashOption,
          ]),
      {
        kind: "slash",
        name: "new",
        aliases: getSlashAliases("new"),
        display: "/new",
        description: "démarrer une nouvelle session",
      } satisfies SlashOption,
      {
        kind: "slash",
        name: "compact",
        aliases: getSlashAliases("compact"),
        display: "/compact",
        description: "compacter le contexte ancien pour libérer de l’espace",
      } satisfies SlashOption,
      {
        kind: "slash",
        name: "exit",
        aliases: EXIT_COMMANDS.filter((name) => name !== "exit"),
        display: "/exit",
        description: "fermer mAICLI (quit, sortie, partir…)",
      } satisfies SlashOption,
    ]
    const hidden = new Set(builtins.map((item) => item.name))
    return [
      ...(input.commands() ?? [])
        .filter((item) => !hidden.has(item.name))
        .map(
          (item) =>
            ({
              kind: "slash",
              name: item.name,
              aliases: getSlashAliases(item.name),
              display: `/${item.name}${item.source === "mcp" ? ":mcp" : ""}`,
              description: item.description,
            }) satisfies SlashOption,
        ),
      ...builtins,
    ].sort((a, b) => a.display.localeCompare(b.display))
  })
  const options = createMemo<PromptOption[]>(() => {
    const mixed: PromptOption[] = mode() === "slash" ? slashOptions() : mentionOptions()
    if (!query()) {
      return mixed
    }

    const next = stripFileLineRange(query())
    if (mode() === "mention") {
      return [
        ...fuzzysort.go(next, agents(), { keys: ["value", "display", "description"] }).map((item) => item.obj),
        ...files(),
        ...fuzzysort.go(next, references(), { keys: ["value", "display", "description"] }).map((item) => item.obj),
      ]
    }

    const q = next.toLowerCase()
    return fuzzysort
      .go(next, mixed, {
        keys: [
          (item) => (item.kind === "mention" ? item.value : item.name).trimEnd(),
          "display",
          (item) => (item.kind === "slash" ? (item.aliases?.join(" ") ?? "") : ""),
          "description",
        ],
      })
      .map((item) => {
        const obj = item.obj
        if (obj.kind !== "slash" || obj.name === q) return obj
        const matched = obj.aliases?.find((alias) => alias.startsWith(q))
        return matched ? { ...obj, display: `/${matched}` } : obj
      })
  })
  const layout = createMemo(() => {
    term()
    return footerPromptLayout(
      renderer.terminalHeight,
      lines(),
      visible() ? Math.max(1, options().length) : 0,
      statusRows(),
      input.imagePreview === true && !input.mono() && !shell() && images().length > 0,
    )
  })
  const menu = createFooterMenuState({ count: () => options().length, limit: () => Math.max(1, layout().menu) })

  return { width, agents, references, files, mentionOptions, slashOptions, options, layout, menu }
}
