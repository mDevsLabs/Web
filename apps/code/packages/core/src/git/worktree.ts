import type { AppProcess } from "@mdevs/mai-util/process"
import { Effect } from "effect"
import { AbsolutePath } from "../schema.js"
import { resolvePath, spawnGit } from "./helpers.js"
import { type Repository, Worktree, WorktreeError } from "./types.js"

export function createGitWorktreeOps({
  discover,
  proc,
}: {
  discover: (input: AbsolutePath) => Effect.Effect<Repository | undefined>
  proc: AppProcess.Interface
}) {
  const worktreeRun = Effect.fnUntraced(function* (
    operation: "create" | "remove" | "list",
    repository: Repository,
    args: string[],
    worktreeDirectory?: AbsolutePath,
    cwd = repository.worktree,
  ) {
    const result = yield* proc
      .run(spawnGit(cwd, args, { stdin: "ignore" }))
      .pipe(
        Effect.mapError(
          (cause) => new WorktreeError({ operation, directory: worktreeDirectory, message: cause.message, cause }),
        ),
      )
    if (result.exitCode === 0) return result.stdout.toString("utf8")
    const message = result.stderr.toString("utf8").trim() || result.stdout.toString("utf8").trim() || "Git failed"
    return yield* new WorktreeError({
      operation,
      directory: worktreeDirectory,
      message,
      forceRequired: operation === "remove" && /contains modified or untracked files|is dirty/i.test(message),
    })
  })

  const create = Effect.fn("Git.worktree.create")(function* (input: {
    repository: Repository
    directory: AbsolutePath
    ref?: string
  }) {
    yield* worktreeRun(
      "create",
      input.repository,
      ["worktree", "add", "--detach", "--", input.directory, input.ref ?? "HEAD"],
      input.directory,
    )
    const repository = yield* discover(input.directory)
    if (repository) return repository
    return yield* new WorktreeError({
      operation: "create",
      directory: input.directory,
      message: "Created worktree could not be opened",
    })
  })

  const remove = Effect.fn("Git.worktree.remove")(function* (input: {
    repository: Repository
    directory: AbsolutePath
    force: boolean
  }) {
    yield* worktreeRun(
      "remove",
      input.repository,
      ["worktree", "remove", ...(input.force ? ["--force"] : []), input.directory],
      input.directory,
      input.repository.commonDirectory,
    )
  })

  const list = Effect.fn("Git.worktree.list")(function* (repository: Repository) {
    return (yield* worktreeRun("list", repository, ["worktree", "list", "--porcelain"]))
      .split("\n")
      .filter((line) => line.startsWith("worktree "))
      .map(
        (line, index) =>
          new Worktree({
            directory: AbsolutePath.make(resolvePath(repository.worktree, line.slice("worktree ".length).trim())),
            kind: index === 0 ? "main" : "linked",
          }),
      )
  })

  return { create, list, remove }
}
