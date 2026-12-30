// Static fixtures and slash-command metadata for direct interactive demo mode.
import type { JsonValue } from "@mdevs/mai-client/promise"
import type { MiniFormRequest } from "./types"

export const KINDS = [
  "motion",
  "markdown",
  "table",
  "text",
  "reasoning",
  "shell",
  "write",
  "edit",
  "patch",
  "subagent",
  "todo",
  "question",
  "error",
  "mix",
]
export const PERMISSIONS = ["edit", "shell", "read", "subagent", "external", "doom"] as const
export const FORMS = ["question", "external"] as const

export type PermissionKind = (typeof PERMISSIONS)[number]
export type FormKind = (typeof FORMS)[number]

export function permissionKind(value: string | undefined): PermissionKind | undefined {
  const next = (value || "edit").toLowerCase()
  return PERMISSIONS.find((item) => item === next)
}

export function formKind(value: string | undefined): FormKind | undefined {
  const next = (value || "question").toLowerCase()
  return FORMS.find((item) => item === next)
}

export const SAMPLE_MARKDOWN = [
  "# Direct Mode Demo",
  "",
  "This is a realistic assistant response for direct-mode formatting checks.",
  "It mixes **bold**, _italic_, `inline code`, links, code fences, and tables in one streamed reply.",
  "",
  "## Summary",
  "",
  "- Restored the final markdown flush so the last block is committed on idle.",
  "- Switched markdown scrollback commits back to top-level block boundaries.",
  "- Added footer-level regression coverage for split-footer rendering.",
  "",
  "## Status",
  "",
  "| Area | Before | After | Notes |",
  "| --- | --- | --- | --- |",
  "| Direct mode | Missing final rows | Stable | Final markdown block now flushes on idle |",
  "| Tables | Dropped in streaming mode | Visible | Block-based commits match the working OpenTUI demo |",
  "| Tests | Partial coverage | Broader coverage | Includes a footer-level split render capture |",
  "",
  "> This sample intentionally includes a wide table so you can spot wrapping and commit bugs quickly.",
  "",
  "```ts",
  "const result = { markdown: true, tables: 2, stable: true }",
  "```",
  "",
  "## Files",
  "",
  "| File | Change |",
  "| --- | --- |",
  "| `scrollback.surface.ts` | Align markdown commit logic with the split-footer demo |",
  "| `footer.ts` | Keep active surfaces across footer-height-only resizes |",
  "| `footer.test.ts` | Capture real split-footer markdown payloads during idle completion |",
  "",
  "Next step: run `/fmt table` if you want a tighter table-only sample.",
].join("\n")

export const SAMPLE_TABLE = [
  "# Table Sample",
  "",
  "| Kind | Example | Notes |",
  "| --- | --- | --- |",
  "| Pipe | `A\\|B` | Escaped pipes should stay in one cell |",
  "| Unicode | `漢字` | Wide characters should remain aligned |",
  "| Wrap | `LongTokenWithoutNaturalBreaks_1234567890` | Useful for width stress |",
  "| Status | done | Final row should still appear after idle |",
].join("\n")

export function subagentLaunch(sessionID: string) {
  return {
    output: [
      `The subagent is working in the background (sessionID: ${sessionID}). You will receive a <background-result kind="subagent"> message when it goes idle, and again after each later round of work.`,
      "DO NOT sleep, poll, proactively check on its progress, or duplicate this subagent's work.",
      "Work on non-overlapping tasks, or briefly tell the user what you launched and end your response.",
      "To send it follow-ups or change its instructions while it runs, call subagent again with this sessionID.",
    ].join("\n"),
    metadata: { sessionID, status: "running" },
  }
}

export function demoForm(kind: FormKind): {
  title: string
  fields: MiniFormRequest["fields"]
  questions?: JsonValue[]
} {
  if (kind === "question") {
    const questions: JsonValue[] = [
      {
        header: "Layout",
        question: "Which footer view should be the reference for spacing checks?",
        options: [
          { label: "Form", description: "Inspect the canonical Form footer" },
          { label: "Prompt", description: "Return to the normal composer" },
        ],
        multiple: false,
        custom: true,
      },
      {
        header: "Checks",
        question: "Pick formatting previews",
        options: [
          { label: "Diff", description: "Emit an edit diff" },
          { label: "Subagent", description: "Emit a subagent card" },
        ],
        multiple: true,
        custom: true,
      },
    ]
    return {
      title: "Questions",
      questions,
      fields: [
        {
          key: "q0",
          title: "Layout",
          description: "Which footer view should be the reference for spacing checks?",
          type: "string",
          options: [
            { value: "Form", label: "Form", description: "Inspect the canonical Form footer" },
            { value: "Prompt", label: "Prompt", description: "Return to the normal composer" },
          ],
          custom: true,
        },
        {
          key: "q1",
          title: "Checks",
          description: "Pick formatting previews",
          type: "multiselect",
          options: [
            { value: "Diff", label: "Diff", description: "Emit an edit diff" },
            { value: "Subagent", label: "Subagent", description: "Emit a subagent card" },
          ],
          custom: true,
        },
      ],
    }
  }
  return {
    title: "MCP authorization",
    fields: [
      {
        key: "authorization",
        type: "external",
        url: "https://example.com/mai-demo",
        title: "Authorize demo MCP server",
        description: "Complete authorization in your browser",
      },
    ],
  }
}

export const DEMO_INTRO_TEXT = [
  "Demo slash commands enabled for interactive mode.",
  `- /permission [kind] (${PERMISSIONS.join(", ")})`,
  `- /form [kind] (${FORMS.join(", ")})`,
  `- /fmt <kind> (${KINDS.join(", ")})`,
  "Examples:",
  "- /permission shell",
  "- /form question",
  "- /form external",
  "- /fmt markdown",
  "- /fmt motion",
  "- /fmt table",
  "- /fmt text your custom text",
].join("\n")
