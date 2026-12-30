export * as Git from "./git.js"

import os from "node:os"
import path from "node:path"
import { Cause, Deferred, Effect, Exit, Layer, Option, Schedule } from "effect"
import { makeGlobalNode } from "@mdevs/mai-util/effect/app-node"
import { FSUtil } from "@mdevs/mai-util/fs-util"
import { AppProcess } from "@mdevs/mai-util/process"
import { KeyedMutex } from "./effect/keyed-mutex.js"
import { createGitDiffRestoreOps } from "./git/diff-restore.js"
import {
  commandFailure,
  execute,
  literalPathspec,
  nuls,
  resolvePath,
  run,
  spawnFailure,
  spawnGit,
  uniqueSuffix,
} from "./git/helpers.js"
import { createGitObjectsOps } from "./git/objects.js"
import {
  type CaptureInput,
  CommandError,
  type Interface,
  OperationError,
  Repository,
  type RepositoryOptions,
  Service,
  TreeID,
  Worktree,
  WorktreeError,
  snapshotConfig,
  snapshotConfigFile,
  snapshotConfigInclude,
  temporaryIndexPrefix,
} from "./git/types.js"
import { createGitWorktreeOps } from "./git/worktree.js"
import { AbsolutePath, RelativePath } from "./schema.js"

export {
  CommandError,
  OperationError,
  Repository,
  Service,
  TreeID,
  Worktree,
  WorktreeError,
  type CaptureInput,
  type Interface,
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const fs = yield* FSUtil.Service
    const proc = yield* AppProcess.Service
    const locks = KeyedMutex.makeUnsafe<string>()
    const locked = <A, E, R>(repository: Repository, effect: Effect.Effect<A, E, R>) =>
      locks.withLock(repository.gitDirectory)(effect)

    const discover = Effect.fn("Git.repo.discover")(function* (input: AbsolutePath) {
      const dotgit = yield* fs.up({ targets: [".git"], start: input, mode: "first" }).pipe(
        Effect.map((matches) => matches[0]),
        Effect.orElseSucceed(() => undefined),
      )
      if (!dotgit) return undefined

      const cwd = path.dirname(dotgit)
      const result = yield* run(cwd, proc, ["rev-parse", "--git-dir", "--git-common-dir", "--show-toplevel"])
      const [gitDir, commonDir, topLevel] = result.text.split(/\r?\n/)
      if (!gitDir || !commonDir) return undefined

      return new Repository({
        worktree: AbsolutePath.make(topLevel ? resolvePath(cwd, topLevel) : cwd),
        gitDirectory: AbsolutePath.make(resolvePath(cwd, gitDir)),
        commonDirectory: AbsolutePath.make(resolvePath(cwd, commonDir)),
      })
    })

    const stamp = (target: string) =>
      fs.stat(target).pipe(
        Effect.map((info) =>
          [info.type, Option.getOrUndefined(info.ino), info.size, Option.getOrUndefined(info.mtime)?.getTime()].join(
            ":",
          ),
        ),
        Effect.orElseSucceed(() => "missing"),
      )
    const readText = (target: string) => fs.readFileStringSafe(target).pipe(Effect.orElseSucceed(() => undefined))

    // Covers linked worktrees (gitdir file + commondir), HEAD and the ref it points at,
    // loose/packed/reftable refs, repository/worktree/global/XDG/system config, and the
    // cached `mai` project id, so external `git init`, a first commit or `git remote`
    // edits change the stamp.
    const fingerprint = Effect.fn("Git.repo.fingerprint")(function* (dotGit: AbsolutePath) {
      const dot = yield* fs.stat(dotGit).pipe(Effect.orElseSucceed(() => undefined))
      if (!dot || (dot.type !== "File" && dot.type !== "Directory")) return undefined
      const gitFile = dot.type === "File" ? (yield* readText(dotGit))?.match(/^gitdir:\s*(.+)$/m)?.[1]?.trim() : ""
      if (gitFile === undefined) return undefined
      const gitDir = gitFile ? yield* fs.resolve(path.resolve(path.dirname(dotGit), gitFile)) : dotGit
      const commondir = (yield* readText(path.join(gitDir, "commondir")))?.trim()
      const commonDir = commondir ? yield* fs.resolve(path.resolve(gitDir, commondir)) : gitDir
      const head = (yield* readText(path.join(gitDir, "HEAD")))?.trim()
      if (head === undefined) return undefined
      const ref = head.startsWith("ref:") ? head.slice(4).trim() : undefined

      const home = process.env.HOME || os.homedir()
      const nosystem = ["1", "true", "yes", "on"].includes((process.env.GIT_CONFIG_NOSYSTEM ?? "").toLowerCase())
      const files = [
        path.join(gitDir, "HEAD"),
        path.join(commonDir, "config"),
        path.join(commonDir, "config.worktree"),
        path.join(gitDir, "config.worktree"),
        path.join(commonDir, "packed-refs"),
        path.join(commonDir, "reftable", "tables.list"),
        path.join(commonDir, "mai"),
        ...(ref ? [path.join(commonDir, ref), path.join(gitDir, ref)] : []),
        process.env.GIT_CONFIG_GLOBAL || path.join(home, ".gitconfig"),
        path.join(process.env.XDG_CONFIG_HOME || path.join(home, ".config"), "git", "config"),
        ...(nosystem ? [] : [process.env.GIT_CONFIG_SYSTEM || "/etc/gitconfig"]),
      ]
      const stamps = yield* Effect.forEach([dotGit, ...files], stamp, { concurrency: "unbounded" })
      return [gitDir, commonDir, head, ...files, ...stamps].join("\0")
    })

    const command = (cwd: string, args: string[]) =>
      execute(cwd, proc, args).pipe(Effect.mapError((cause) => new CommandError({ args, cause })))

    const remote = Effect.fn("Git.remote.get")(function* (repository: Repository, name = "origin") {
      const args = ["remote", "get-url", name]
      const result = yield* command(repository.worktree, args)
      // Exit 2: no such remote.
      if (result.exitCode === 2) return undefined
      if (result.exitCode !== 0) return yield* new CommandError({ args, exitCode: result.exitCode })
      return result.text.trim() || undefined
    })

    const roots = Effect.fn("Git.history.rootCommits")(function* (repository: Repository) {
      const args = ["rev-list", "--max-parents=0", "HEAD"]
      const result = yield* command(repository.worktree, args)
      if (result.exitCode === 0)
        return result.text
          .split("\n")
          .map((item) => item.trim())
          .filter(Boolean)
          .toSorted()
      // `rev-parse -q --verify` exits 1 only when HEAD doesn't resolve, i.e. it is unborn.
      const verify = yield* command(repository.worktree, ["rev-parse", "-q", "--verify", "HEAD"])
      if (verify.exitCode === 1) return []
      return yield* new CommandError({ args, exitCode: result.exitCode })
    })

    const head = Effect.fn("Git.history.head")(function* (repository: Repository) {
      const result = yield* run(repository.worktree, proc, ["rev-parse", "HEAD"])
      if (result.exitCode !== 0) return undefined
      return result.text.trim() || undefined
    })

    const branch = Effect.fn("Git.history.branch")(function* (repository: Repository) {
      const result = yield* run(repository.worktree, proc, ["symbolic-ref", "--quiet", "--short", "HEAD"])
      if (result.exitCode !== 0) return undefined
      return result.text.trim() || undefined
    })

    const remoteHead = Effect.fn("Git.history.defaultRemoteBranch")(function* (
      repository: Repository,
      remoteName = "origin",
    ) {
      const result = yield* run(repository.worktree, proc, ["symbolic-ref", `refs/remotes/${remoteName}/HEAD`])
      if (result.exitCode !== 0) return undefined
      return result.text.trim().replace(new RegExp(`^refs/remotes/${remoteName}/`), "") || undefined
    })

    const operation = Effect.fnUntraced(function* (
      operation: OperationError["operation"],
      directory: AbsolutePath,
      args: string[],
    ) {
      const result = yield* execute(directory, proc, args).pipe(Effect.mapError(spawnFailure(operation, directory)))
      if (result.exitCode === 0) return
      return yield* commandFailure(operation, directory, result)
    })

    const clone = Effect.fn("Git.repo.clone")(function* (input: {
      remote: string
      directory: AbsolutePath
      branch?: string
    }) {
      yield* operation("clone", AbsolutePath.make(path.dirname(input.directory)), [
        "clone",
        "--depth",
        "100",
        ...(input.branch ? ["--branch", input.branch] : []),
        "--",
        input.remote,
        input.directory,
      ])
      const repository = yield* discover(input.directory)
      if (repository) return repository
      return yield* new OperationError({
        operation: "clone",
        directory: input.directory,
        message: "Cloned repository could not be opened",
      })
    })

    const fetch = Effect.fn("Git.sync.fetchRemotes")(function* (repository: Repository) {
      yield* operation("fetch", repository.worktree, ["fetch", "--all", "--prune"])
    })

    const fetchBranch = Effect.fn("Git.sync.fetchBranch")(function* (
      repository: Repository,
      input: { remote?: string; branch: string },
    ) {
      const remoteName = input.remote ?? "origin"
      yield* operation("fetch", repository.worktree, [
        "fetch",
        remoteName,
        `+refs/heads/${input.branch}:refs/remotes/${remoteName}/${input.branch}`,
      ])
    })

    const checkout = Effect.fn("Git.sync.checkoutRemoteBranch")(function* (
      repository: Repository,
      input: { remote?: string; branch: string },
    ) {
      const remoteName = input.remote ?? "origin"
      yield* operation("checkout", repository.worktree, [
        "checkout",
        "-B",
        input.branch,
        `${remoteName}/${input.branch}`,
      ])
    })

    const reset = Effect.fn("Git.sync.resetHard")(function* (repository: Repository, revision: string) {
      yield* operation("reset", repository.worktree, ["reset", "--hard", revision])
    })

    const repositoryArgs = (repository: Repository, args: string[]) => [
      "--git-dir",
      repository.gitDirectory,
      "--work-tree",
      repository.worktree,
      ...args,
    ]

    const repositoryRun = (
      operationName: OperationError["operation"],
      repository: Repository,
      args: string[],
      options?: RepositoryOptions,
    ) =>
      proc
        .run(
          spawnGit(repository.worktree, repositoryArgs(repository, args), {
            env: options?.index ? { ...options.env, GIT_INDEX_FILE: options.index } : options?.env,
          }),
          { stdin: options?.stdin, maxOutputBytes: options?.maxOutputBytes },
        )
        .pipe(Effect.mapError(spawnFailure(operationName, repository.worktree)))

    const repositoryOperation = Effect.fnUntraced(function* (
      operationName: OperationError["operation"],
      repository: Repository,
      args: string[],
      options?: RepositoryOptions,
    ) {
      const result = yield* repositoryRun(operationName, repository, args, options)
      const text = result.stdout.toString("utf8")
      const stderr = result.stderr.toString("utf8")
      if (result.exitCode === 0) return { text, stderr, truncated: result.stdoutTruncated }
      return yield* commandFailure(operationName, repository.worktree, { text, stderr })
    })

    /**
     * On Windows, Git exits non-zero instead of reusing a loose object that another process is finalizing at the
     * same moment. Objects are content-addressed, so one of at most two retries finds that copy in place. Only a Git
     * exit is retried, never a failure to start Git, and other platforms fail on the first attempt.
     */
    const retryConcurrentObjectWrite = <A, R>(effect: Effect.Effect<A, OperationError, R>) =>
      process.platform === "win32"
        ? effect.pipe(
            Effect.retry({
              times: 2,
              schedule: Schedule.spaced("50 millis"),
              while: (error) => error.cause === undefined,
            }),
          )
        : effect

    /**
     * A new store is initialized in a temporary sibling directory and renamed into
     * place, so processes racing to create the same store never observe or write a
     * half-initialized one; the loser discards its copy and adopts the winner's.
     */
    const create = Effect.fn("Git.repo.create")(function* (input: {
      worktree: AbsolutePath
      gitDirectory: AbsolutePath
      seed?: Repository
    }) {
      const repository = new Repository({
        worktree: input.worktree,
        gitDirectory: input.gitDirectory,
        commonDirectory: input.gitDirectory,
      })
      if (yield* fs.existsSafe(path.join(input.gitDirectory, "HEAD"))) {
        yield* initRepository({ ...input, directory: input.gitDirectory })
        return repository
      }
      const temporaryDirectory = AbsolutePath.make(`${input.gitDirectory}.init-${uniqueSuffix()}`)
      yield* Effect.gen(function* () {
        yield* initRepository({ ...input, directory: temporaryDirectory })
        const renamed = yield* fs.rename(temporaryDirectory, input.gitDirectory).pipe(Effect.exit)
        if (Exit.isSuccess(renamed) || (yield* fs.existsSafe(path.join(input.gitDirectory, "HEAD")))) return
        return yield* new OperationError({
          operation: "create",
          directory: input.gitDirectory,
          message: "Failed to move Git storage into place",
          cause: Cause.squash(renamed.cause),
        })
      }).pipe(Effect.ensuring(fs.remove(temporaryDirectory, { recursive: true, force: true }).pipe(Effect.ignore)))
      return repository
    })

    const initRepository = Effect.fnUntraced(function* (input: {
      worktree: AbsolutePath
      gitDirectory: AbsolutePath
      directory: AbsolutePath
      seed?: Repository
    }) {
      const operationError = (message: string) => (cause: unknown) =>
        new OperationError({ operation: "create", directory: input.gitDirectory, message, cause })
      yield* fs.ensureDir(input.directory).pipe(Effect.mapError(operationError("Failed to create Git storage")))
      yield* repositoryOperation(
        "create",
        new Repository({ worktree: input.worktree, gitDirectory: input.directory, commonDirectory: input.directory }),
        ["init"],
      )
      yield* Effect.gen(function* () {
        yield* fs.writeFileString(path.join(input.directory, snapshotConfigFile), snapshotConfig)
        const config = path.join(input.directory, "config")
        const current = yield* fs.readFileString(config)
        if (current.includes(snapshotConfigInclude)) return
        yield* fs.writeFileString(config, `${current.endsWith("\n") ? "\n" : "\n\n"}${snapshotConfigInclude}`, {
          flag: "a",
        })
      }).pipe(Effect.mapError(operationError("Failed to configure Git storage")))
      if (!input.seed) return
      yield* fs
        .ensureDir(path.join(input.directory, "objects", "info"))
        .pipe(Effect.mapError(operationError("Failed to configure shared Git objects")))
      yield* fs
        .writeFileString(
          path.join(input.directory, "objects", "info", "alternates"),
          path.join(input.seed.commonDirectory, "objects") + "\n",
        )
        .pipe(Effect.mapError(operationError("Failed to configure shared Git objects")))
      const index = path.join(input.directory, "index")
      yield* seedIndex(
        new Repository({ worktree: input.worktree, gitDirectory: input.directory, commonDirectory: input.directory }),
        input.seed,
        index,
      ).pipe(
        Effect.catch(() => fs.remove(index, { force: true })),
        Effect.ignore,
      )
    })

    /**
     * Both commands only read the index, so they never take `index.lock`. Two parallel processes beat one combined
     * `ls-files -m -o`, whose lstat pass is not threaded like diff-files'.
     */
    const listChanges = Effect.fnUntraced(function* (
      repository: Repository,
      scope: RelativePath,
      index?: string,
      excludeFrom?: string,
    ) {
      const list = (args: string[]) =>
        repositoryOperation("refresh", repository, args, { index }).pipe(
          // Embedded repositories are listed as `dir/`; update-index records them as gitlinks.
          Effect.map((result) => nuls(result.text).map((file) => RelativePath.make(file.replace(/\/$/, "")))),
        )
      const [tracked, untracked] = yield* Effect.all(
        [
          list(["diff-files", "--name-only", "-z", "--", literalPathspec(scope)]),
          list([
            "ls-files",
            "--others",
            ...(excludeFrom ? [`--exclude-from=${excludeFrom}`] : []),
            "--exclude-standard",
            "-z",
            "--",
            literalPathspec(scope),
          ]),
        ],
        { concurrency: 2 },
      )
      return { tracked, untracked }
    })

    const updateIndex = Effect.fnUntraced(function* (input: {
      repository: Repository
      changes: { tracked: readonly RelativePath[]; untracked: readonly RelativePath[] }
      ignores?: Repository
      maximumUntrackedFileBytes?: number
      index?: string
      excluded?: ReadonlySet<RelativePath>
    }) {
      const candidates = [...input.changes.tracked, ...input.changes.untracked]
      if (!candidates.length) return { skipped: [] }
      const excluded =
        input.excluded ??
        (input.ignores ? yield* ignored({ repository: input.ignores, paths: candidates }) : new Set<RelativePath>())
      const maximum = input.maximumUntrackedFileBytes
      const skipped = maximum
        ? (yield* Effect.forEach(
            input.changes.untracked.filter((item) => !excluded.has(item)),
            (item) =>
              fs.stat(path.join(input.repository.worktree, item)).pipe(
                Effect.map((info) => (info.type === "File" && Number(info.size) > maximum ? item : undefined)),
                Effect.orElseSucceed(() => undefined),
              ),
            { concurrency: 8 },
          )).filter((item): item is RelativePath => item !== undefined)
        : []
      const skip = new Set(skipped)
      const added = candidates.filter((item) => !excluded.has(item) && !skip.has(item))
      // Untracked paths are not in the index, so only tracked paths that are now ignored need removing.
      const removed = input.changes.tracked.filter((item) => excluded.has(item))
      // update-index takes literal paths, so large lists avoid add's quadratic pathspec matching.
      if (removed.length)
        yield* repositoryOperation("refresh", input.repository, ["update-index", "--force-remove", "-z", "--stdin"], {
          stdin: removed.join("\0") + "\0",
          index: input.index,
        })
      // update-index drops a tracked file replaced by an embedded repository; a second line for the same path,
      // in the same call, records its gitlink. For a path that already is a gitlink the repeat is a no-op.
      const embedded = (yield* Effect.forEach(
        input.changes.tracked.filter((item) => !excluded.has(item)),
        (item) =>
          fs
            .existsSafe(path.join(input.repository.worktree, item, ".git"))
            .pipe(Effect.map((found) => (found ? item : undefined))),
        { concurrency: 8 },
      )).filter((item): item is RelativePath => item !== undefined)
      if (added.length)
        yield* retryConcurrentObjectWrite(
          repositoryOperation(
            "refresh",
            input.repository,
            ["update-index", "--add", "--remove", "--replace", "-z", "--stdin"],
            { stdin: [...added, ...embedded].join("\0") + "\0", index: input.index },
          ),
        )
      return { skipped }
    })

    const ignored = Effect.fn("Git.index.ignored")(function* (input: {
      repository: Repository
      paths: readonly RelativePath[]
    }) {
      if (!input.paths.length) return new Set<RelativePath>()
      const result = yield* repositoryRun(
        "list_files",
        input.repository,
        ["check-ignore", "--no-index", "--stdin", "-z"],
        { stdin: input.paths.join("\0") + "\0" },
      )
      // Exit 1: none of the paths are ignored.
      if (result.exitCode !== 0 && result.exitCode !== 1)
        return yield* new OperationError({
          operation: "list_files",
          directory: input.repository.worktree,
          message: result.stderr.toString("utf8").trim() || "Failed to check ignored paths",
        })
      return new Set(nuls(result.stdout.toString("utf8")).map((file) => RelativePath.make(file)))
    })

    const writeTree = Effect.fn("Git.tree.write")(function* (repository: Repository, index: string) {
      const tree = (yield* retryConcurrentObjectWrite(
        repositoryOperation("write_tree", repository, ["write-tree"], { index }),
      )).text.trim()
      if (/^[0-9a-f]{40,64}$/.test(tree)) return TreeID.make(tree)
      return yield* new OperationError({
        operation: "write_tree",
        directory: repository.worktree,
        message: `Invalid tree ID: ${tree}`,
      })
    })

    const indexFile = (repository: Repository) => path.join(repository.gitDirectory, "index")
    /** Git only replaces an index by renaming a new file into place, so every write changes its inode. */
    const indexFingerprint = (file: string) =>
      fs.stat(file).pipe(
        Effect.map((info) =>
          [Option.getOrUndefined(info.ino), info.size, Option.getOrUndefined(info.mtime)?.getTime()].join(":"),
        ),
        Effect.orElseSucceed(() => undefined),
      )

    /** A copied index must keep the timestamp Git uses to detect racily clean entries. */
    const copyIndex = Effect.fnUntraced(function* (from: string, to: string) {
      const info = yield* fs.stat(from)
      yield* fs.copyFile(from, to)
      const mtime = Option.getOrUndefined(info.mtime)
      if (mtime)
        yield* fs
          .utimes(
            to,
            Option.getOrElse(info.atime, () => mtime),
            mtime,
          )
          .pipe(Effect.ignore)
    })

    /**
     * Copy the source index into the store. A split index names a shared index file in
     * its own Git directory, so those files are linked in just long enough to rewrite the
     * copy as a complete index.
     */
    const seedIndex = Effect.fnUntraced(function* (store: Repository, source: Repository, target: string) {
      yield* copyIndex(path.join(source.gitDirectory, "index"), target)
      const shared = (yield* fs.readDirectory(source.gitDirectory)).filter((entry) => entry.startsWith("sharedindex."))
      if (shared.length === 0) return
      yield* Effect.forEach(shared, (entry) => {
        const from = path.join(source.gitDirectory, entry)
        const to = path.join(store.gitDirectory, entry)
        return fs.link(from, to).pipe(Effect.catch(() => fs.copyFile(from, to)))
      }).pipe(
        Effect.andThen(repositoryOperation("refresh", store, ["update-index", "--no-split-index"], { index: target })),
        Effect.ensuring(
          Effect.forEach(shared, (entry) =>
            fs.remove(path.join(store.gitDirectory, entry), { force: true }).pipe(Effect.ignore),
          ),
        ),
      )
    })

    /**
     * Run index writes against a temporary index, then rename it over the store's
     * index. Processes never contend on `index.lock`, an interrupted or killed
     * writer cannot leave a partial index behind, and a stale lock is irrelevant.
     * Git never writes an index in place, it writes a lock file and renames it over
     * the temporary name, so a hard-linked temporary index leaves the store's index
     * untouched; a copy is the fallback when linking fails. The index is only a stat
     * cache over the object store; when writers race, the last rename wins and the
     * next capture reconciles against the worktree.
     */
    const withTemporaryIndex = <A, E, R>(repository: Repository, use: (index: string) => Effect.Effect<A, E, R>) =>
      Effect.acquireUseRelease(
        Effect.gen(function* () {
          const current = indexFile(repository)
          const index = temporaryIndex(repository)
          if (!(yield* fs.existsSafe(current))) return index
          const linked = yield* fs.link(current, index).pipe(
            Effect.as(true),
            Effect.orElseSucceed(() => false),
          )
          if (linked) return index
          yield* copyIndex(current, index).pipe(
            Effect.mapError(
              (cause) =>
                new OperationError({
                  operation: "refresh",
                  directory: repository.gitDirectory,
                  message: "Failed to prepare a temporary index",
                  cause,
                }),
            ),
          )
          return index
        }),
        (index) =>
          Effect.gen(function* () {
            const value = yield* use(index)
            const installed = yield* Effect.uninterruptible(
              Effect.gen(function* () {
                // Fingerprint before the rename, so a concurrent writer's index can never be paired with this tree.
                const fingerprint = yield* indexFingerprint(index)
                const renamed = yield* fs.rename(index, indexFile(repository)).pipe(
                  // Windows reports a transient sharing violation while another process reads the index.
                  Effect.retry({ times: 3, schedule: Schedule.spaced("20 millis") }),
                  Effect.as(true),
                  Effect.orElseSucceed(() => false),
                )
                return renamed ? fingerprint : undefined
              }),
            )
            return { value, installed }
          }),
        (index) => fs.remove(index, { force: true }).pipe(Effect.ignore),
      )

    // A clean capture returns the tree last written from the exact index it scanned.
    const lastCaptures = new Map<string, { readonly fingerprint: string; readonly tree: TreeID }>()
    const preparedStores = new Set<string>()
    const pendingCaptures = new Map<string, Deferred.Deferred<TreeID, OperationError>>()
    // Untracked files skipped for size, by path, with the stamp they had when skipped.
    const oversizedFiles = new Map<string, Map<RelativePath, string>>()

    /**
     * Changes are listed against the temporary index they are written to, never the
     * store's index, which another process may replace at any moment. Each tree is
     * therefore exactly its own index plus the worktree changes against it.
     */
    const attemptCapture = Effect.fnUntraced(function* (input: CaptureInput) {
      const sourceExclude = input.ignores ? path.join(input.ignores.commonDirectory, "info", "exclude") : undefined
      const excludeFrom = sourceExclude && (yield* fs.existsSafe(sourceExclude)) ? sourceExclude : undefined
      const result = yield* withTemporaryIndex(input.repository, (index) =>
        Effect.gen(function* () {
          const scanned = yield* indexFingerprint(index)
          const changes = yield* Effect.forEach(
            input.scopes,
            (scope) => listChanges(input.repository, scope, index, excludeFrom),
            { concurrency: "unbounded" },
          )
          const last = lastCaptures.get(input.repository.gitDirectory)
          const untracked = changes.flatMap((change) => change.untracked)
          const oversized = oversizedFiles.get(input.repository.gitDirectory)
          const stillOversized = new Set(
            oversized
              ? (yield* Effect.forEach(
                  untracked.filter((file) => oversized.has(file)),
                  (file) =>
                    oversizedStamp(input, file).pipe(
                      Effect.map((current) => (current && current === oversized.get(file) ? file : undefined)),
                    ),
                  { concurrency: 8 },
                )).filter((file): file is RelativePath => file !== undefined)
              : [],
          )
          // Paths the source ignores are listed as untracked on every scan; they leave the index unchanged.
          const excluded =
            scanned && last?.fingerprint === scanned && changes.every((change) => !change.tracked.length)
              ? input.ignores
                ? yield* ignored({
                    repository: input.ignores,
                    paths: untracked.filter((file) => !stillOversized.has(file)),
                  })
                : new Set<RelativePath>()
              : undefined
          if (last && excluded && untracked.every((file) => excluded.has(file) || stillOversized.has(file)))
            return last.tree
          const skipped = (yield* Effect.forEach(changes, (change) =>
            updateIndex({ ...input, changes: change, index, excluded }),
          )).flatMap((update) => update.skipped)
          oversizedFiles.set(
            input.repository.gitDirectory,
            new Map(
              (yield* Effect.forEach(
                skipped,
                (file) => oversizedStamp(input, file).pipe(Effect.map((value) => [file, value] as const)),
                { concurrency: 8 },
              )).filter((entry): entry is readonly [RelativePath, string] => entry[1] !== undefined),
            ),
          )
          return yield* writeTree(input.repository, index)
        }),
      )
      if (result.installed)
        lastCaptures.set(input.repository.gitDirectory, { fingerprint: result.installed, tree: result.value })
      if (!result.installed) lastCaptures.delete(input.repository.gitDirectory)
      return result.value
    })

    const oversizedStamp = (input: CaptureInput, file: RelativePath) =>
      fs.stat(path.join(input.repository.worktree, file)).pipe(
        Effect.map((info) =>
          input.maximumUntrackedFileBytes && info.type === "File" && Number(info.size) > input.maximumUntrackedFileBytes
            ? `${info.size}:${Option.getOrUndefined(info.mtime)?.getTime()}`
            : undefined,
        ),
        Effect.orElseSucceed(() => undefined),
      )

    /**
     * Callers queued behind a running capture share the next one, which starts after they all asked, so it still
     * sees every change made before each call.
     */
    const captureTree = Effect.fn("Git.tree.capture")(function* (input: CaptureInput) {
      const key = JSON.stringify([
        input.repository.gitDirectory,
        input.repository.worktree,
        input.scopes,
        input.ignores?.gitDirectory,
        input.maximumUntrackedFileBytes,
      ])
      const pending = pendingCaptures.get(key)
      if (pending) {
        const exit = yield* Effect.exit(Deferred.await(pending))
        if (Exit.isSuccess(exit) || !Cause.hasInterruptsOnly(exit.cause)) return yield* exit
      }
      const deferred = Deferred.makeUnsafe<TreeID, OperationError>()
      const release = () => {
        if (pendingCaptures.get(key) === deferred) pendingCaptures.delete(key)
      }
      return yield* Effect.uninterruptibleMask((restore) => {
        pendingCaptures.set(key, deferred)
        return restore(captureLocked(input, release)).pipe(
          Effect.onExit((exit) => {
            release()
            return Deferred.done(deferred, exit)
          }),
        )
      })
    })

    const captureLocked = (input: CaptureInput, onStart: () => void) =>
      locked(
        input.repository,
        Effect.gen(function* () {
          onStart()
          if (!preparedStores.has(input.repository.gitDirectory)) {
            preparedStores.add(input.repository.gitDirectory)
            yield* sweepTemporaryIndexes(input.repository)
            yield* ensureSnapshotConfig(input.repository)
          }
          return yield* attemptCapture(input).pipe(
            Effect.catch((error) =>
              Effect.gen(function* () {
                if (!(yield* isIndexUnreadable(input.repository))) return yield* error
                yield* Effect.logWarning("rebuilding unreadable snapshot index", {
                  directory: input.repository.gitDirectory,
                  message: error.message,
                })
                yield* rebuildIndex(input.repository, input.ignores)
                return yield* attemptCapture(input)
              }),
            ),
          )
        }),
      )

    /**
     * Only an index Git itself cannot read is rebuilt, decided by exit status rather
     * than by localized messages. Other failures, such as an unreadable worktree
     * file or a process that could not start, surface unchanged.
     */
    const isIndexUnreadable = Effect.fnUntraced(function* (repository: Repository) {
      if (!(yield* fs.existsSafe(indexFile(repository)))) return false
      return yield* repositoryOperation("refresh", repository, [
        "ls-files",
        "-z",
        "--",
        literalPathspec(".mai-probe"),
      ]).pipe(Effect.match({ onSuccess: () => false, onFailure: (error) => error.cause === undefined }))
    })

    const rebuildIndex = Effect.fnUntraced(function* (repository: Repository, source?: Repository) {
      lastCaptures.delete(repository.gitDirectory)
      const temporary = temporaryIndex(repository)
      // The source's stat cache and cache-tree spare recovery from rehashing every tracked file.
      const copied = source
        ? yield* seedIndex(repository, source, temporary).pipe(
            Effect.as(true),
            Effect.orElseSucceed(() => false),
          )
        : false
      yield* (
        copied ? fs.rename(temporary, indexFile(repository)) : fs.remove(indexFile(repository), { force: true })
      ).pipe(Effect.ignore, Effect.ensuring(fs.remove(temporary, { force: true }).pipe(Effect.ignore)))
    })

    // Stores created by earlier releases would otherwise keep their original settings; only MaiCode's include file is rewritten, never `config`.
    const ensureSnapshotConfig = Effect.fnUntraced(function* (repository: Repository) {
      const file = path.join(repository.gitDirectory, snapshotConfigFile)
      const current = yield* fs.readFileStringSafe(file).pipe(Effect.orElseSucceed(() => undefined))
      if (current === undefined || current === snapshotConfig) return
      // Concurrent Git processes must never read a partially written file.
      const temporary = `${file}.${uniqueSuffix()}`
      yield* fs
        .writeFileString(temporary, snapshotConfig)
        .pipe(
          Effect.andThen(fs.rename(temporary, file)),
          Effect.ignore,
          Effect.ensuring(fs.remove(temporary, { force: true }).pipe(Effect.ignore)),
        )
    })

    const temporaryIndex = (repository: Repository) =>
      path.join(repository.gitDirectory, `${temporaryIndexPrefix}${Date.now()}-${uniqueSuffix()}`)

    /**
     * Temporary indexes left by killed processes. Age comes from the creation time in
     * the name, because a hard-linked index keeps the store index's old mtime; live
     * captures finish long before the cutoff.
     */
    const sweepTemporaryIndexes = Effect.fnUntraced(function* (repository: Repository) {
      const cutoff = Date.now() - 60 * 60 * 1000
      const entries = yield* fs.readDirectory(repository.gitDirectory).pipe(Effect.orElseSucceed(() => []))
      yield* Effect.forEach(
        entries.filter(
          (entry) =>
            entry.startsWith(temporaryIndexPrefix) &&
            Number(entry.slice(temporaryIndexPrefix.length).split("-")[0]) < cutoff,
        ),
        (entry) => fs.remove(path.join(repository.gitDirectory, entry), { force: true }).pipe(Effect.ignore),
        { discard: true },
      )
    })

    const diffRestore = createGitDiffRestoreOps({ fs, locked, repositoryOperation, withTemporaryIndex })
    const objects = createGitObjectsOps({ fs, repositoryOperation })
    const worktree = createGitWorktreeOps({ discover, proc })

    return Service.of({
      repo: { discover, fingerprint, clone, create },
      remote: { get: remote },
      history: { head, branch, defaultRemoteBranch: remoteHead, rootCommits: roots },
      sync: { fetchRemotes: fetch, fetchBranch, checkoutRemoteBranch: checkout, resetHard: reset },
      worktree,
      index: { ignored },
      tree: { capture: captureTree, files: diffRestore.files, diff: diffRestore.diff, restore: diffRestore.restore },
      objects,
    })
  }),
)

export const node = makeGlobalNode({ service: Service, layer: layer, deps: [FSUtil.node, AppProcess.node] })
