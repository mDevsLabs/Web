import type { Data } from "@mdevs/mai-client/solid"
import type { LocationRef, MaiCodeClient, ProjectListOutput, WorktreeDirectory } from "@mdevs/mai-client/promise"
import type { IconName } from "./registries.js"

/**
 * A server the app lists. One ref per id that follows the live connection: read `client`, `data` and `url` from it
 * each time, as a restarted or re-authenticated server gets a new controller under the same id.
 */
export interface ServerRef {
  /** Host key: "sidecar", an http URL, or `${plugin}:${id}` for servers a plugin contributes. */
  readonly id: string
  /** Display name; the id when the server has none. */
  readonly name: string
  /** The server's base URL. */
  readonly url: string
  /** The HTTP basic password the user configured; undefined when there is none. */
  readonly password?: string
  /** The server's API client. */
  readonly client: MaiCodeClient
  /** The server's synced data (sessions, projects, …). Reactive. */
  readonly data: Data
  /** The app's own local server, or a loopback http connection to its port. */
  readonly local: boolean
  /** The app's own server, the desktop sidecar. */
  readonly builtin: boolean
  /** The server's version works with this app; false after a health check found it incompatible. */
  readonly compatible: boolean
  /** The event connection to this server is up. */
  readonly connected: boolean
}

/** A session owned by an open shell tab, mounted or not. */
export interface SessionRef {
  /** `${server id}\n${session id}`: unique across servers. Key per-session state by it. */
  readonly key: string
  /** The session's id on its server. */
  readonly id: string
  /** The key of the shell tab that owns the session. */
  readonly tab: string
  /** The session's server. */
  readonly server: ServerRef
  /** The server is still creating the session. */
  readonly pending: boolean
  /**
   * Where the session runs. Undefined until the server reports it, and again while it is unknown, e.g. after the
   * server re-authenticates. Layout reads return nothing meanwhile; layout writes wait for it.
   */
  readonly location: LocationRef | undefined
}

/** A project as the sidebar lists it, with the worktrees found on disk and the user's local name and icon. */
export type Project = Omit<ProjectListOutput[number], "canonical"> & {
  /** The project's root directory. */
  worktree: string
  /** The project's worktrees. */
  worktrees: WorktreeDirectory[]
}

/** A file's content as the server read it. */
export type FileContent = {
  /**
   * How to read `content`.
   * - `text`: `content` is the text.
   * - `binary`: `bytes` holds the raw bytes, `content` is base64 when `encoding` says so, or empty when only `size` is known.
   */
  type: "text" | "binary"
  /** The text, or the base64 bytes of a binary file. */
  content: string
  /** The raw bytes of a binary file, when kept without base64 encoding. */
  bytes?: Uint8Array
  /** A unified diff of the file's uncommitted change, when there is one. */
  diff?: string
  /** The same change, parsed. */
  patch?: {
    /** The file's name before the change. */
    oldFileName: string
    /** The file's name after the change. */
    newFileName: string
    /** The header of the old side. */
    oldHeader?: string
    /** The header of the new side. */
    newHeader?: string
    /** The changed regions. */
    hunks: Array<{
      /** First line of the hunk in the old file. */
      oldStart: number
      /** Lines of the hunk in the old file. */
      oldLines: number
      /** First line of the hunk in the new file. */
      newStart: number
      /** Lines of the hunk in the new file. */
      newLines: number
      /** The hunk's lines, each prefixed with " ", "+" or "-". */
      lines: string[]
    }>
    /** The diff's index line. */
    index?: string
  }
  /** `base64` when `content` holds encoded bytes. */
  encoding?: "base64"
  /** The file's MIME type, when the server knows it. */
  mimeType?: string
  /** On-disk size when the bytes themselves are not retained. */
  size?: number
  /** A URL the server streams the file from with range requests, set instead of `bytes` for images, audio and video. */
  url?: string
}

/** A range of lines in a file, or in one side of its diff. */
export interface LineRange {
  /** The first line. */
  start: number
  /** The last line. */
  end: number
  /**
   * The diff side `start` is on. Omit it for the file itself.
   * - `additions`: the new side.
   * - `deletions`: the old side.
   */
  side?: "additions" | "deletions"
  /** The diff side `end` is on, when it differs from `side`. */
  endSide?: "additions" | "deletions"
}

/** One file of the session's workspace as the file model holds it. */
export interface FileState {
  /** The workspace-relative path. */
  path: string
  /** The file's name. */
  name: string
  /** The content has loaded at least once. */
  loaded?: boolean
  /** A load is in flight. */
  loading?: boolean
  /** The last load found no such file. */
  notFound?: boolean
  /** The last load's error message. */
  error?: string
  /** The loaded content. */
  content?: FileContent
}

/** An entry of the workspace file tree. */
export interface FileNode {
  /** The entry's name. */
  name: string
  /** The workspace-relative path. */
  path: string
  /** The absolute path. */
  absolute: string
  /**
   * What the entry is.
   * - `file`: a file.
   * - `directory`: a directory.
   */
  type: "file" | "directory"
  /** Ignored by the workspace's ignore files. */
  ignored: boolean
}

/** The session screen's workspace files: content, view state and the file tree, of the routed session. */
export interface Files {
  /** The workspace root directory. */
  readonly root: string
  /** The per-file view state (selection, scroll) has loaded. Reactive. */
  ready(): boolean
  /**
   * Normalizes a path, URL or `file://` link to a workspace-relative path. A path outside the root stays absolute.
   *
   * @param path - Any path or link to a file.
   */
  resolve(path: string): string
  /**
   * Whether a normalized path is absolute, and so outside the workspace.
   *
   * @param path - A path from `resolve`.
   */
  absolute(path: string): boolean
  /**
   * The file's state; undefined until `sync` first loads it. Reactive.
   *
   * @param path - A workspace-relative path.
   */
  get(path: string): FileState | undefined
  /**
   * The last load found no such file. Unlike `get`, it does not touch the content cache.
   *
   * @param path - A workspace path.
   */
  missing(path: string): boolean
  /**
   * Loads the file's content, once unless forced, and asks the server to watch a workspace file for changes.
   *
   * @param path - A workspace path.
   * @param options - Load options.
   */
  sync(
    path: string,
    options?: {
      /** Reloads even when the content has loaded. Defaults to false. */
      readonly force?: boolean
      /** Suppresses the error toast when the load fails. Defaults to false. */
      readonly silent?: boolean
    },
  ): Promise<void>
  /**
   * Stops the server watch `sync` started, for a file whose tab closed.
   *
   * @param path - A workspace path.
   */
  unwatch(path: string): void
  /**
   * Whether a file exists, checked by listing its directory without reading the file.
   *
   * @param path - A workspace-relative or absolute path.
   * @returns False when the file is missing or its directory cannot be listed.
   */
  exists(path: string): Promise<boolean>
  /**
   * Searches the workspace by fuzzy path.
   *
   * @param query - The search text.
   * @param options - Search options.
   * @returns Matching workspace-relative paths, best first.
   */
  search(
    query: string,
    options?: {
      /**
       * What to match. Defaults to `file`.
       * - `file`: files only.
       * - `any`: files and directories.
       */
      readonly kind?: "file" | "any"
      /** The most results to return. Defaults to the server's limit. */
      readonly limit?: number
      /** Aborts the search, which then rejects. A search that fails otherwise resolves with no results. */
      readonly signal?: AbortSignal
    },
  ): Promise<string[]>
  /** The selected line range per file, kept with the session's view state. */
  readonly selection: {
    /**
     * The file's selected range: null when the selection was cleared, undefined when none is stored. Reactive.
     *
     * @param path - A workspace path.
     */
    get(path: string): LineRange | null | undefined
    /**
     * Selects a range, or clears the selection with null.
     *
     * @param path - A workspace path.
     * @param range - The range to select.
     */
    set(path: string, range: LineRange | null): void
  }
  /** The scroll offset per file, kept with the session's view state. */
  readonly scroll: {
    /**
     * The file's stored scroll offset.
     *
     * @param path - A workspace path.
     */
    get(path: string): {
      /** Vertical offset in CSS pixels; undefined when none is stored. */
      readonly top?: number
      /** Horizontal offset in CSS pixels; undefined when none is stored. */
      readonly left?: number
    }
    /**
     * Stores the file's scroll offset. An offset left out keeps its stored value.
     *
     * @param path - A workspace path.
     * @param value - The offsets to store.
     */
    set(
      path: string,
      value: {
        /** Vertical offset in CSS pixels. */
        readonly top?: number
        /** Horizontal offset in CSS pixels. */
        readonly left?: number
      },
    ): void
  }
  /** The workspace file tree, loaded one directory at a time. */
  readonly tree: {
    /**
     * The loaded entries of a directory; empty until `sync` loads it. Reactive.
     *
     * @param path - A workspace-relative directory; "" for the root.
     */
    list(path: string): readonly FileNode[]
    /**
     * A directory's tree state; undefined before anything touched it. Reactive.
     *
     * @param path - A workspace-relative directory.
     */
    state(path: string):
      | {
          /** The directory is expanded. */
          expanded: boolean
          /** Its entries have loaded. */
          loaded?: boolean
          /** A load is in flight. */
          loading?: boolean
          /** The last load's error message. */
          error?: string
        }
      | undefined
    /**
     * Loads a directory's entries, once unless forced.
     *
     * @param path - A workspace-relative directory.
     * @param options - Load options.
     */
    sync(
      path: string,
      options?: {
        /** Lists the directory again even when it has loaded. Defaults to false. */
        readonly force?: boolean
      },
    ): Promise<void>
    /**
     * Expands a directory.
     *
     * @param path - A workspace-relative directory.
     * @param options - Expand options.
     */
    expand(
      path: string,
      options?: {
        /** False expands without loading its entries. Defaults to true. */
        readonly list?: boolean
      },
    ): void
    /**
     * Collapses a directory.
     *
     * @param path - A workspace-relative directory.
     */
    collapse(path: string): void
  }
}

/** A line comment the user left on a workspace file, before it is sent. */
export interface Comment {
  /** The comment's id. */
  id: string
  /** When it was made, in milliseconds since the epoch. */
  time: number
  /** The workspace path of the file. */
  file: string
  /** The lines it is about. */
  selection: LineRange
  /** The comment text. */
  comment: string
}

/** The session screen's line comments, by file, of the routed session's next prompt. */
export interface Comments {
  /**
   * The comments on one file, or on every file. Reactive.
   *
   * @param file - A workspace path; omit it for all comments.
   */
  list(file?: string): readonly Comment[]
  /**
   * Adds a comment and focuses it.
   *
   * @param input - The comment without its id and time.
   * @returns The comment with its id and time.
   */
  add(input: Omit<Comment, "id" | "time">): Comment
  /**
   * Replaces a comment's text. An unknown id does nothing.
   *
   * @param id - The comment's id.
   * @param comment - The new text.
   */
  update(id: string, comment: string): void
  /**
   * Removes a comment. An unknown id does nothing.
   *
   * @param id - The comment's id.
   */
  remove(id: string): void
  /** The comment a view should reveal and edit, e.g. the one just added. */
  readonly focus: {
    /** The focused comment, or null. Reactive. */
    current(): {
      /** The comment's file. */
      readonly file: string
      /** The comment's id. */
      readonly id: string
    } | null
    /**
     * Focuses a comment, or clears the focus with null.
     *
     * @param value - The comment's file and id.
     */
    set(
      value: {
        /** The comment's file. */
        readonly file: string
        /** The comment's id. */
        readonly id: string
      } | null,
    ): void
  }
  /** The comment views mark as current. */
  readonly active: {
    /** The current comment, or null. Reactive. */
    current(): {
      /** The comment's file. */
      readonly file: string
      /** The comment's id. */
      readonly id: string
    } | null
    /**
     * Marks a comment as current, or clears the mark with null.
     *
     * @param value - The comment's file and id.
     */
    set(
      value: {
        /** The comment's file. */
        readonly file: string
        /** The comment's id. */
        readonly id: string
      } | null,
    ): void
  }
}

/** A workspace file attached to the composer, with an optional line selection and comment. */
export interface ComposerFile {
  /** The part kind. */
  type: "file"
  /** The workspace path. */
  path: string
  /** The selected text, when only part of the file is attached. */
  selection?: {
    /** First selected line. */
    startLine: number
    /** Last selected line. */
    endLine: number
    /** First selected character on `startLine`. */
    startChar: number
    /** Character after the selection on `endLine`. */
    endChar: number
  }
  /** Text the chip previews. */
  preview?: string
  /** The user's comment on the attachment. */
  comment?: string
  /** The id that `Composer.update` and `detach` take. */
  commentID?: string
  /**
   * The view the comment was made in.
   * - `review`: the review panel.
   * - `file`: a file tab.
   */
  commentOrigin?: "review" | "file"
}

/**
 * A reference to something other than workspace lines, such as an element picked in a page, with an optional comment.
 * The model reads "The user referenced <subject>." when `comment` is empty, otherwise
 * "The user made the following comment regarding <subject>: <comment>".
 */
export interface ComposerNote {
  /** The part kind. */
  type: "note"
  /** The plugin that attached it. Opening the chip routes `Links.open({ href, origin })` to its LinkHandler. */
  origin: string
  /** The id that `Composer.update` and `detach` take. */
  commentID: string
  /** Chip text naming the subject, e.g. `button#save`. */
  label: string
  /** Primary heading while `comment` is empty, e.g. `button#save`. Defaults to `label`; ignored with a comment. */
  title?: string
  /** Plain-text footer with or without a comment, e.g. `Browser annotation`. Defaults to `label` when omitted. */
  subtitle?: string
  /**
   * Chip icon. The name stays with the draft and the sent message; one of the plugin's own icons draws while the
   * plugin is active.
   */
  icon: IconName
  /** What the comment is about, for the model. Quote untrusted text such as page content. */
  subject: string
  /** The user's comment. An empty string attaches the subject without a comment. */
  comment: string
  /** The link opening the chip routes, with `origin`. */
  href?: string
  /**
   * Replaces `subject` and `href` while the note stays in this app process, for references only this process
   * can resolve (e.g. a page element ref). A stored draft and a sent message restored by revert or fork drop it.
   */
  live?: {
    /** The subject while the note stays in this process. */
    readonly subject: string
    /** The link while the note stays in this process. */
    readonly href?: string
  }
}

/**
 * Text the user quoted from something the plugin shows, such as terminal output, with an optional comment. It
 * renders like a quote from the session timeline, under the source's icon and label. The model reads "From <subject>:"
 * and the text as a blockquote, each line prefixed with `> `, then the comment below it when there is one, all before
 * the user's message.
 */
export interface ComposerQuote {
  /** The part kind. */
  type: "quote"
  /** The id that `Composer.update`, `detach` and `focus` take. */
  commentID: string
  /** The quoted text, as plain text. */
  text: string
  /** The user's comment on the quote. Omit it to let the user add one from the chip. */
  comment?: string
  /** Where the text came from. It stays with the draft and the sent message. */
  source: {
    /** Chip text while the quote has no comment, e.g. `Terminal`. */
    readonly label: string
    /** Chip icon; one of the plugin's own icons draws while the plugin is active. */
    readonly icon: IconName
    /** Where the text came from, for the model's `From <subject>:` line, e.g. `the terminal`. Not localized. */
    readonly subject: string
  }
}

/**
 * Positions a quote's optional comment editor beside its source, in viewport pixels. Called after the first editor
 * measurement, on scroll and resize, and when reactive values it reads change. The editor holds its opening bottom
 * edge as its input grows upward. Return undefined when the source is unavailable to use the composer tile instead.
 * Never persisted.
 *
 * @param size - The current editor width and its frozen opening height; never called with an unmeasured zero height.
 * @example
 * const anchor: ComposerQuoteAnchor = (size) => ({ top: 200, left: 400 - size.width / 2 })
 */
export type ComposerQuoteAnchor = (size: {
  /** Current editor width in pixels. */
  width: number
  /** Measured opening height in pixels, unchanged as the input grows. */
  height: number
}) =>
  | {
      /** Physical distance from the viewport's top edge, in pixels. Clamped to the viewport. */
      top: number
      /** Physical distance from the viewport's left edge, in pixels. Clamped to the viewport. */
      left: number
    }
  | undefined

/** Optional placement for a newly attached quote's comment editor. */
export interface ComposerFocusOptions {
  /** Positions the editor beside its source instead of its tile. Omit for tile placement. */
  anchor?: ComposerQuoteAnchor
}

/** A model the composer sends a prompt with, as the model picker names it. */
export interface ComposerModel {
  /** The provider's id, e.g. `anthropic`. */
  providerID: string
  /** The model's id within its provider, e.g. `claude-sonnet-4-5`. */
  modelID: string
  /** The model's variant, e.g. `high`. Undefined for the model's default. */
  variant?: string
}

/**
 * How `Composer.send` delivers an attached part now.
 * - `send`: the session is idle, so the part starts its next step.
 * - `steer`: the session is working, and the part reaches it at its next step.
 * - `queue`: the session is working, and the part waits until it goes idle.
 */
export type ComposerDelivery = "send" | "steer" | "queue"

/**
 * The session screen's composer: the routed session's next prompt, with its text, its attached parts and the model it
 * is sent with. Nothing here sends the prompt; the user does, or `send` sends one attached part when the user asks. A write to the draft (`insert`, `setText`, `attach`,
 * `update`, `detach`) made before the session's stored draft loads waits for it, then applies to the session routed
 * when it was made, in call order with the other draft writes; the stored draft is never replaced.
 */
export interface Composer {
  /**
   * The prompt's text, as plain text: a mention reads as its `@` text, and attachments and attached parts are left
   * out. In shell mode, the shell command. Empty until the session's draft loads, and in a subagent's session, which
   * has no composer. Reactive.
   *
   * @example
   * const empty = () => screen.composer.text().trim() === ""
   */
  text(): string
  /**
   * Inserts plain text into the prompt as typing would, at the cursor the user last left in it, else at the end, and
   * moves the cursor after it. Selected text is not replaced. The text is not parsed: `@path` stays text rather than a
   * mention, and line breaks stay line breaks. Focus stays where it is; call `focus` to move it. Before the session's
   * draft loads, it waits and applies in call order. Does nothing in a subagent's session, which has no composer, or
   * for empty text.
   *
   * @param text - The text to insert.
   *
   * @example
   * screen.composer.insert(`Explain ${path}`)
   */
  insert(text: string): void
  /**
   * Replaces the prompt's text, mentions included, and moves the cursor to the end. Attachments and attached parts
   * stay. Before the session's draft loads, it waits and applies in call order. Does nothing in a subagent's session,
   * which has no composer.
   *
   * @param text - The new text. Empty clears the text.
   */
  setText(text: string): void
  /**
   * The model the next prompt is sent with: the user's choice for the routed session, else the session's agent
   * default, else the app's default. Undefined while the model catalog loads, when no connected provider offers the
   * choice, and in a subagent's session, which has no composer. Reactive.
   */
  model(): ComposerModel | undefined
  /**
   * Selects the model for the routed session's next prompts, as picking it in the model picker does: it becomes the
   * session's choice and the first recent model. Without `variant`, the model keeps the variant the picker would show
   * for it. Returns false, and changes nothing, while the model catalog loads, when no connected provider offers the
   * model, when the model has no such variant, and in a subagent's session.
   *
   * @param model - The model, and optionally its variant.
   */
  setModel(model: ComposerModel): boolean
  /**
   * Selects a variant of the current model, as the composer's variant control does. Returns false, and changes
   * nothing, when there is no current model, when the model has no such variant, and in a subagent's session.
   *
   * @param variant - The variant. Undefined selects the model's default.
   */
  setVariant(variant: string | undefined): boolean
  /**
   * Attaches a file, a note or a quote to the next prompt. Focus stays where it is; call `focus` to move it. Before
   * the session's draft loads, it waits and applies in call order.
   *
   * @param part - The part to attach.
   */
  attach(part: ComposerFile | ComposerNote | ComposerQuote): void
  /**
   * Whether the composer takes quotes now. False in a subagent's session, which has no composer, and while the
   * composer runs shell commands. Reactive.
   *
   * @example
   * if (screen.composer.quotable()) screen.composer.attach(quote)
   */
  quotable(): boolean
  /**
   * Moves focus to the prompt, at its cursor. With the `commentID` of an attached quote, opens that quote's comment
   * editor instead. While the composer is not shown, such as on a narrow screen showing a panel, the prompt keeps
   * its focus and the comment editor opens once the composer shows.
   *
   * @param commentID - The attached quote whose comment editor to open. Omit it to focus the prompt.
   * @param options - Optional placement beside the quote's source. Omit to anchor to its composer tile.
   */
  focus(commentID?: string, options?: ComposerFocusOptions): void
  /**
   * Changes an attached part. Files, notes and quotes alike; a note or a quote takes only `comment`. Before the
   * session's draft loads, it waits and applies in call order.
   *
   * @param id - The part's `commentID`.
   * @param patch - The fields to change.
   */
  update(
    id: string,
    patch: {
      /** The new comment. */
      readonly comment?: string
      /** The new preview, for a file. */
      readonly preview?: string
    },
  ): void
  /**
   * Removes an attached part. Before the session's draft loads, it waits and applies in call order.
   *
   * @param id - The part's `commentID`.
   */
  detach(id: string): void
  /**
   * How `send` delivers an attached part now: `send` while the session is idle, and while it works the user's
   * follow-up behavior setting (`steer` or `queue`), as Enter in the composer does. Show it as the label of your
   * editor's send action. Undefined while nothing can be sent: in a subagent's session, which has no composer, while
   * the model catalog loads, and while another send is in flight. Reactive.
   *
   * @example
   * const label = () => ctx.t(`comment.${screen.composer.delivery() ?? "send"}`)
   */
  delivery(): ComposerDelivery | undefined
  /**
   * Sends the attached file comment, note or quote with this `commentID` now, as a prompt of its own that carries
   * its comment and nothing else from the draft, delivered as `delivery` says. Use it for an editor's "Steer comment"
   * action, after `attach` or `update`. Once the session takes it, the part leaves the composer; when the
   * send fails, the part stays attached and the app shows the error. Before the session's draft loads, it waits and
   * applies in call order with the draft writes, so it finds a part an `attach` just before it added. Does nothing
   * when no attached part has this `commentID`, or while `delivery` is undefined.
   *
   * @param commentID - The attached part's `commentID`.
   *
   * @example
   * screen.composer.attach(note)
   * screen.composer.send(note.commentID)
   */
  send(commentID: string): void
  /**
   * Whether keyboard focus is in the prompt now. Not reactive: read it where you act, such as in `Command.run`.
   *
   * @example
   * run: () => (screen.composer.focused() ? send() : false)
   */
  focused(): boolean
}

/** A running subagent or background shell command of the session. */
export interface BackgroundTask {
  /** The task's id. */
  id: string
  /**
   * What runs.
   * - `shell`: a shell command.
   * - `subagent`: a subagent.
   */
  type: "shell" | "subagent"
  /** The task's display label. */
  label: string
  /** The subagent's name, for `subagent` tasks. */
  agent?: string
}

/**
 * A routed session on the session screen: its identity and data, and nothing that acts on whichever session is
 * routed. Slot inputs and panel renders receive it, and `Sessions.current` returns it. One frozen object per routed
 * session and directory: a new one each time a session is routed, each time the routed session moves to another
 * directory, and once its shell tab is known. `key`, `id`, `tab`, `server`, `directory` and `visit` never change on
 * one object, and the other fields read this session's own data, never the route's. A render receives each new
 * object through its reactive input instead of remounting, so read `input.session` or `props.session` where you use
 * it rather than copying it. Key per-session state by `key`, which a move keeps. The workspace files, comments and
 * composer follow the route instead, so they belong to the screen: see `Screen`.
 */
export interface MountedSession extends SessionRef {
  /** This routing visit: a new object each time the session is routed, e.g. after Home and back; a move keeps it. */
  readonly visit: object
  /**
   * This session's project. `sandboxes` includes worktrees found on disk; `name` and `icon` carry the user's local
   * overrides. Reactive.
   */
  readonly project: Project | undefined
  /**
   * The sidebar project whose worktree or a sandbox is this session's directory, with the user's local name and
   * icon. Undefined when no listed project is opened there, e.g. for a session in a project subfolder. Reactive.
   */
  readonly listedProject:
    | {
        /** The project's root directory. */
        readonly worktree: string
        /** The user's local name for the project. */
        readonly name?: string
        /** The project's icon. */
        readonly icon?: Project["icon"]
      }
    | undefined
  /** The session's workspace directory. When the session moves, the next object carries the new one. */
  readonly directory: string
  /** The session runs in the project root rather than a worktree. Reactive. */
  readonly local: boolean
  /** Running subagents and background shell commands of the session; empty once another session is routed. */
  readonly background: readonly BackgroundTask[]
}

/**
 * The session screen: the app's view that shows the routed session, and stays the same object while it routes A, then
 * B, then A again. It follows the route on purpose: its files, comments and composer are the screen's workspace models,
 * and every action through them targets the session routed at that moment. Read it where you act, or pass it to the
 * views that render inside it; a `MountedSession` you keep never acts on another session.
 */
export interface SessionScreen {
  /** The routed workspace's files. */
  readonly file: Files
  /** The line comments of the routed session's next prompt. */
  readonly comment: Comments
  /** The routed session's composer. */
  readonly composer: Composer
}

/** The session screen, while it routes the mounted session. */
export interface Screen {
  /**
   * The mounted session screen: the same object for as long as it stays mounted, whichever session it routes. Defined
   * exactly when `Sessions.current()` is, after the screen's first render; undefined on Home, on a draft,
   * while the route has left the mounted screen, and before the app interface mounts. Panel callbacks and session
   * slots receive a non-null screen directly. Reactive.
   */
  current(): SessionScreen | undefined
}

/** The sessions of open shell tabs. */
export interface Sessions {
  /** Sessions owned by open shell tabs. Empty until the app interface mounts. Reactive. */
  list(): readonly SessionRef[]
  /**
   * The routed, mounted session: a new object each time a session is routed. Undefined on Home, on a draft, and
   * before the app interface mounts and during the screen's first render. Defined exactly when `Screen.current()`
   * is, after that first render. Panel and session-slot inputs are available during render directly.
   * Reactive.
   */
  current(): MountedSession | undefined
}
