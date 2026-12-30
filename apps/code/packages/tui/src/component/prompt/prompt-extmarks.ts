// Extmark restoration and synchronization helpers for the TUI prompt composer.
import { produce, unwrap, type SetStoreFunction } from "solid-js/store"
import { preserveMentionlessPromptAttachments } from "../../prompt/attachment"
import {
  keepPromptMedia,
  type ChipData,
  type PromptFile,
  type PromptInfo,
  type PromptPartRef,
} from "../../prompt/history"
import { readKeptAttachments, videoFilePath } from "./local-attachment"
import type { PromptRefs } from "./prompt-commands"

export type PromptStoreState = {
  prompt: PromptInfo
  mode: "normal" | "shell"
  extmarkToPart: Map<number, PromptPartRef>
  interrupt: number
  placeholder: number
}

export function createPromptExtmarks(deps: {
  refs: PromptRefs
  setStore: SetStoreFunction<PromptStoreState>
  statePath: string
  localServer?: boolean
  styleIds: {
    file: number
    agent: number
    skill: number
    paste: number
  }
}) {
  const { refs, setStore, statePath, localServer, styleIds } = deps

  // A kept image goes back to its bytes, as pasted, so its preview and deduplication see it again. Its path names its
  // content, so the bytes go to the files of that path in whatever prompt the composer holds once they are read.
  function readKeptImages(prompt: PromptInfo) {
    const images = (prompt.files ?? []).filter(
      (file) => file.uri.startsWith("file:") && file.path && Bun.file(file.path).type.startsWith("image/"),
    )
    if (images.length === 0) return
    void readKeptAttachments(images, true, undefined).then((read) => {
      const bytes = new Map(read.files.map((file) => [file.path, file.uri]))
      setStore("prompt", "files", (files) =>
        files?.map((file) => {
          const uri = file.uri.startsWith("file:") ? bytes.get(file.path) : undefined
          return uri ? { ...file, uri } : file
        }),
      )
    })
  }

  // A local server's unmentioned `file://` video, such as one an undo restored, gets its path at once, so history and the
  // stash keep the file and sending reads it again and notices when it is gone. An `@` mention keeps the server's read,
  // as an `@` image does.
  function localizeVideos(prompt: PromptInfo) {
    if (localServer !== true) return
    const local = (file: PromptFile) =>
      file.path || file.mention?.text.startsWith("@") ? undefined : videoFilePath(file.uri)
    if (!prompt.files?.some(local)) return
    // A new array, so the entry the prompt came from is left as it was.
    setStore("prompt", "files", (files) =>
      files?.map((file) => {
        const value = local(file)
        return value ? { ...file, path: value } : file
      }),
    )
  }

  function restoreExtmarksFromPrompt(prompt: PromptInfo) {
    refs.input.extmarks.clear()
    setStore("extmarkToPart", new Map())

    const parts = [
      ...(prompt.files ?? []).map((part, index) => ({
        mention: part.mention,
        ref: { type: "file" as const, index },
        styleId: styleIds.file,
        data: { file: unwrap(part) },
      })),
      ...(prompt.agents ?? []).map((part, index) => ({
        mention: part.mention,
        ref: { type: "agent" as const, index },
        styleId: styleIds.agent,
        data: { agent: unwrap(part) },
      })),
      ...(prompt.skills ?? []).map((part, index) => ({
        mention: part.mention,
        ref: { type: "skill" as const, index },
        styleId: styleIds.skill,
        data: { skill: unwrap(part) },
      })),
      ...prompt.pasted.map((part, index) => ({
        mention: part.source,
        ref: { type: "pasted" as const, index },
        styleId: styleIds.paste,
        data: { pasted: part.text, label: part.source.text },
      })),
    ]

    parts.forEach(({ mention, ref, styleId, data }) => {
      if (mention?.text) {
        const extmarkId = refs.input.extmarks.create({
          start: mention.start,
          end: mention.end,
          virtual: true,
          styleId,
          typeId: refs.promptPartTypeId,
          data,
        })
        setStore("extmarkToPart", (map: Map<number, PromptPartRef>) => {
          const newMap = new Map(map)
          newMap.set(extmarkId, ref)
          return newMap
        })
      }
    })
    localizeVideos(prompt)
    keepPromptMedia(prompt, statePath)
    readKeptImages(prompt)
  }

  // Undo restores a deleted chip's mark, with its data, after its part left the prompt.
  function rebindChip(prompt: PromptInfo, data: ChipData | undefined): PromptPartRef | undefined {
    const copy = <T extends { mention?: object }>(part: T) => ({
      ...part,
      mention: part.mention && { ...part.mention },
    })
    // A second chip for an attached file moves the first part's mention instead of adding one.
    if (data?.file && !prompt.files?.some((file) => file.uri === data.file?.uri))
      return { type: "file", index: (prompt.files ??= []).push(copy(data.file)) - 1 }
    if (data?.agent) return { type: "agent", index: (prompt.agents ??= []).push(copy(data.agent)) - 1 }
    if (data?.skill) return { type: "skill", index: (prompt.skills ??= []).push(copy(data.skill)) - 1 }
  }

  function syncExtmarksWithPromptParts() {
    const allExtmarks = refs.input.extmarks.getAllForTypeId(refs.promptPartTypeId)
    setStore(
      produce((draft) => {
        const newMap = new Map<number, PromptPartRef>()
        const fileExtmarks = new Map<number, NonNullable<PromptInfo["files"]>[number]>()
        const files: NonNullable<PromptInfo["files"]> = []
        const agents: NonNullable<PromptInfo["agents"]> = []
        const skills: NonNullable<PromptInfo["skills"]> = []
        const pasted: PromptInfo["pasted"] = []

        for (const extmark of allExtmarks) {
          // Undo restores the extmark after its entry in the live prompt has been removed.
          if (typeof extmark.data?.pasted === "string" && typeof extmark.data?.label === "string") {
            if (refs.input.getTextRange(extmark.start, extmark.end) !== extmark.data.label) {
              refs.input.extmarks.delete(extmark.id)
              continue
            }
            newMap.set(extmark.id, { type: "pasted", index: pasted.length })
            pasted.push({
              text: extmark.data.pasted,
              source: { start: extmark.start, end: extmark.end, text: extmark.data.label },
            })
            continue
          }
          const ref = draft.extmarkToPart.get(extmark.id) ?? rebindChip(draft.prompt, extmark.data)
          if (!ref) continue
          if (ref.type === "file") {
            const part = draft.prompt.files?.[ref.index]
            if (!part?.mention) continue
            part.mention.start = extmark.start
            part.mention.end = extmark.end
            files.push(part)
            fileExtmarks.set(extmark.id, part)
            continue
          }
          if (ref.type === "agent") {
            const part = draft.prompt.agents?.[ref.index]
            if (!part?.mention) continue
            part.mention.start = extmark.start
            part.mention.end = extmark.end
            const index = agents.length
            agents.push(part)
            newMap.set(extmark.id, { type: "agent", index })
            continue
          }
          if (ref.type === "skill") {
            const part = draft.prompt.skills?.[ref.index]
            if (!part?.mention) continue
            part.mention.start = extmark.start
            part.mention.end = extmark.end
            const index = skills.length
            skills.push(part)
            newMap.set(extmark.id, { type: "skill", index })
          }
        }

        const nextFiles = preserveMentionlessPromptAttachments(draft.prompt.files, files)
        const fileIndices = new Map(nextFiles.map((file, index) => [file, index]))
        for (const [extmark, file] of fileExtmarks) {
          const index = fileIndices.get(file)
          if (index !== undefined) newMap.set(extmark, { type: "file", index })
        }

        // Each content change syncs; replace a list only when its parts changed, so typing notifies no reader.
        const same = <T>(next: T[], prev: T[] | undefined) =>
          next.length === (prev?.length ?? 0) && next.every((part, index) => part === prev?.[index])
        draft.extmarkToPart = newMap
        if (!same(nextFiles, draft.prompt.files)) draft.prompt.files = nextFiles
        if (!same(agents, draft.prompt.agents)) draft.prompt.agents = agents
        if (!same(skills, draft.prompt.skills)) draft.prompt.skills = skills
        if (!same(pasted, draft.prompt.pasted)) draft.prompt.pasted = pasted
      }),
    )
  }

  return { restoreExtmarksFromPrompt, syncExtmarksWithPromptParts }
}
