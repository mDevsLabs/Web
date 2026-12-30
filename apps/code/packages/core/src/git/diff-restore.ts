import path from "node:path"
import type { FileDiff } from "@mdevs/mai-schema/file-diff"
import type { FSUtil } from "@mdevs/mai-util/fs-util"
import { Effect } from "effect"
import { RelativePath } from "../schema.js"
import { VcsPatch } from "../vcs/patch.js"
import { canBatchRestore, isNotDirectory, literalPathspec, nuls, pathGroups } from "./helpers.js"
import { OperationError, type Repository, type RepositoryOptions, type TreeID, argumentBudget } from "./types.js"

export function createGitDiffRestoreOps({
  fs,
  locked,
  repositoryOperation,
  withTemporaryIndex,
}: {
  fs: FSUtil.Interface
  locked: <A, E, R>(repository: Repository, effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  repositoryOperation: (
    operationName: OperationError["operation"],
    repository: Repository,
    args: string[],
    options?: RepositoryOptions,
  ) => Effect.Effect<{ text: string; stderr: string; truncated: boolean }, OperationError>
  withTemporaryIndex: <A, E, R>(
    repository: Repository,
    use: (index: string) => Effect.Effect<A, E, R>,
  ) => Effect.Effect<{ value: A; installed: string | undefined }, E | OperationError, R>
}) {
  const treeFiles = Effect.fn("Git.tree.files")(function* (input: {
    repository: Repository
    from: TreeID
    to: TreeID
  }) {
    // Undo needs both paths of a rename, not only its destination.
    return nuls(
      (yield* repositoryOperation("list_files", input.repository, [
        "diff",
        "--name-only",
        "--no-renames",
        "-z",
        input.from,
        input.to,
      ])).text,
    ).map((file) => RelativePath.make(file))
  })

  const diffGroup = Effect.fnUntraced(function* (
    input: { repository: Repository; from: TreeID; to: TreeID; context?: number; paths?: readonly RelativePath[] },
    patchBudget: number,
  ) {
    const args = ["--no-renames", input.from, input.to, "--", ...(input.paths ?? [])]
    // Patch headers have no -z form: unquoted paths keep chunksByFile matching non-ASCII names.
    const [names, numbers, patch] = yield* Effect.all(
      [
        repositoryOperation("diff", input.repository, ["--literal-pathspecs", "diff", "--name-status", "-z", ...args]),
        repositoryOperation("diff", input.repository, ["--literal-pathspecs", "diff", "--numstat", "-z", ...args]),
        patchBudget > 0
          ? repositoryOperation(
              "diff",
              input.repository,
              [
                "--literal-pathspecs",
                "-c",
                "core.quotepath=false",
                "diff",
                "--no-ext-diff",
                `--unified=${input.context ?? 3}`,
                ...args,
              ],
              { maxOutputBytes: patchBudget },
            )
          : Effect.succeed({ text: "", stderr: "", truncated: true }),
      ],
      { concurrency: 3 },
    )
    const statuses = nuls(names.text)
    const files = statuses.flatMap((code, index) => {
      const file = statuses[index + 1]
      if (index % 2 !== 0 || !file) return []
      return [
        {
          file: RelativePath.make(file),
          status: code.startsWith("A") ? "added" : code.startsWith("D") ? "deleted" : "modified",
        } as const,
      ]
    })
    const stats = new Map(
      nuls(numbers.text).flatMap((line) => {
        const [additions, deletions, ...file] = line.split("\t")
        if (!additions || !deletions || file.length === 0) return []
        return [
          [
            file.join("\t"),
            additions === "-" || deletions === "-"
              ? { binary: true, additions: 0, deletions: 0 }
              : { binary: false, additions: Number(additions), deletions: Number(deletions) },
          ] as const,
        ]
      }),
    )
    const patches = VcsPatch.chunksByFile(patch, (index) => files[index]?.file)
    return {
      diffs: files.map((entry) => {
        const stat = stats.get(entry.file)
        return {
          ...entry,
          additions: stat?.additions ?? 0,
          deletions: stat?.deletions ?? 0,
          patch: stat?.binary ? "" : (patches.get(entry.file) ?? VcsPatch.emptyPatch(entry.file)),
        } satisfies FileDiff.Info
      }),
      patchBytes: Buffer.byteLength(patch.text),
      truncated: patch.truncated,
    }
  })

  const treeDiff = Effect.fn("Git.tree.diff")(function* (input: {
    repository: Repository
    from: TreeID
    to: TreeID
    context?: number
    paths?: readonly RelativePath[]
    maxTotalPatchBytes?: number
  }) {
    if (input.paths?.length === 0) return []
    const groups = input.paths ? pathGroups(input.paths) : [undefined]
    const diffs: FileDiff.Info[] = []
    let patchBudget = input.maxTotalPatchBytes ?? VcsPatch.MAX_TOTAL_PATCH_BYTES
    for (const paths of groups) {
      const group = yield* diffGroup({ ...input, paths }, patchBudget)
      diffs.push(...group.diffs)
      patchBudget = group.truncated ? 0 : patchBudget - group.patchBytes
    }
    return diffs
  })

  const hasEntry = Effect.fnUntraced(function* (repository: Repository, tree: TreeID, file: RelativePath) {
    const text = (yield* repositoryOperation("restore", repository, [
      "ls-tree",
      "-z",
      tree,
      "--",
      literalPathspec(file),
    ])).text.replace(/\0$/, "")
    if (!text) return false
    if (!/^\d+\s+\w+\s+[0-9a-f]+\t/.test(text))
      return yield* new OperationError({
        operation: "restore",
        directory: repository.worktree,
        message: `Invalid tree entry for ${file}`,
      })
    return true
  })

  const removePath = (repository: Repository, file: RelativePath) =>
    fs.remove(path.join(repository.worktree, file), { recursive: true, force: true }).pipe(
      // `force` only ignores ENOENT. ENOTDIR means an ancestor is now a file (a restored file that had become a
      // directory), so the path is already gone.
      Effect.catchIf(isNotDirectory, () => Effect.void),
      Effect.mapError(
        (cause) =>
          new OperationError({
            operation: "restore",
            directory: repository.worktree,
            message: `Failed to remove ${file}`,
            cause,
          }),
      ),
    )

  const pathsInTree = Effect.fnUntraced(function* (
    repository: Repository,
    tree: TreeID,
    files: readonly RelativePath[],
  ) {
    const pathspecs = files.map(literalPathspec)
    const fits = pathspecs.reduce((length, pathspec) => length + pathspec.length + 1, 0) <= argumentBudget
    const result = yield* repositoryOperation(
      "restore",
      repository,
      fits ? ["ls-tree", "-z", tree, "--", ...pathspecs] : ["ls-tree", "-r", "-t", "-z", "--full-tree", tree],
    )
    const listed = yield* Effect.forEach(nuls(result.text), (record) => {
      const match = /^\d+ \w+ [0-9a-f]+\t(.*)$/s.exec(record)
      if (match) return Effect.succeed(RelativePath.make(match[1]!))
      return Effect.fail(
        new OperationError({
          operation: "restore",
          directory: repository.worktree,
          message: `Invalid tree entry: ${record}`,
        }),
      )
    })
    return new Set(listed)
  })

  /** Batched paths cost one ls-tree and one checkout per source tree instead of two processes per file. */
  const restore = Effect.fn("Git.tree.restore")(
    (input: { repository: Repository; files: ReadonlyMap<RelativePath, TreeID> }) =>
      locked(
        input.repository,
        Effect.gen(function* () {
          if (!input.files.size) return
          if (!canBatchRestore([...input.files.keys()]))
            return yield* Effect.forEach(
              input.files,
              ([file, tree]) =>
                Effect.gen(function* () {
                  if (!(yield* hasEntry(input.repository, tree, file))) return yield* removePath(input.repository, file)
                  yield* withTemporaryIndex(input.repository, (index) =>
                    repositoryOperation("restore", input.repository, ["checkout", tree, "--", literalPathspec(file)], {
                      index,
                    }),
                  )
                }),
              { discard: true },
            )
          const groups = new Map<TreeID, RelativePath[]>()
          input.files.forEach((tree, file) => groups.set(tree, [...(groups.get(tree) ?? []), file]))
          const plan = yield* Effect.forEach(groups, ([tree, files]) =>
            pathsInTree(input.repository, tree, files).pipe(
              Effect.map((present) => ({
                tree,
                present: files.filter((file) => present.has(file)),
                absent: files.filter((file) => !present.has(file)),
              })),
            ),
          )
          // Checkouts go first, so one failing removal cannot stop the other files from being restored.
          const checkouts = plan.filter((item) => item.present.length)
          if (checkouts.length)
            yield* withTemporaryIndex(input.repository, (index) =>
              Effect.forEach(
                checkouts,
                (item) =>
                  repositoryOperation(
                    "restore",
                    input.repository,
                    ["checkout", item.tree, "--pathspec-from-file=-", "--pathspec-file-nul"],
                    { stdin: item.present.map(literalPathspec).join("\0") + "\0", index },
                  ),
                { discard: true },
              ),
            )
          yield* Effect.forEach(
            plan.flatMap((item) => item.absent),
            (file) => removePath(input.repository, file),
            { concurrency: 16, discard: true },
          )
        }),
      ),
  )

  return { diff: treeDiff, files: treeFiles, restore }
}
