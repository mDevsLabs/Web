import path from "node:path"
import type { FSUtil } from "@mdevs/mai-util/fs-util"
import { Effect, Option } from "effect"
import { packIndexObjectIDs } from "./helpers.js"
import { OperationError, type Repository, type RepositoryOptions, looseObjectLimit, packCountLimit } from "./types.js"

export function createGitObjectsOps({
  fs,
  repositoryOperation,
}: {
  fs: FSUtil.Interface
  repositoryOperation: (
    operationName: OperationError["operation"],
    repository: Repository,
    args: string[],
    options?: RepositoryOptions,
  ) => Effect.Effect<{ text: string; stderr: string; truncated: boolean }, OperationError>
}) {
  const looseObjects = Effect.fnUntraced(function* (objects: string) {
    const fanout = (yield* fs.readDirectory(objects).pipe(Effect.orElseSucceed(() => []))).filter((entry) =>
      /^[0-9a-f]{2}$/.test(entry),
    )
    const listed = yield* Effect.forEach(
      fanout,
      (prefix) =>
        fs.readDirectory(path.join(objects, prefix)).pipe(
          Effect.orElseSucceed(() => []),
          Effect.map((entries) =>
            entries
              .filter((entry) => /^[0-9a-f]{38}$|^[0-9a-f]{62}$/.test(entry))
              .map((entry) => ({ oid: prefix + entry, file: path.join(objects, prefix, entry) })),
          ),
        ),
      { concurrency: 16 },
    )
    return listed.flat()
  })

  // Packs with a .keep marker or a promisor file belong to someone else's policy and are left alone.
  const localPacks = Effect.fnUntraced(function* (directory: string) {
    const entries = new Set(yield* fs.readDirectory(directory).pipe(Effect.orElseSucceed(() => [])))
    return [...entries].flatMap((entry) => {
      if (!entry.startsWith("pack-") || !entry.endsWith(".pack")) return []
      const pack = entry.slice(0, -".pack".length)
      return entries.has(`${pack}.idx`) && !entries.has(`${pack}.keep`) && !entries.has(`${pack}.promisor`)
        ? [pack]
        : []
    })
  })

  const packIndex = Effect.fnUntraced(function* (repository: Repository, file: string) {
    const bytes = yield* fs.readFile(file).pipe(
      Effect.mapError(
        (cause) =>
          new OperationError({
            operation: "pack",
            directory: repository.gitDirectory,
            message: `Failed to read ${file}`,
            cause,
          }),
      ),
    )
    const parsed = packIndexObjectIDs(bytes)
    if (parsed) return parsed
    const result = yield* repositoryOperation("pack", repository, ["show-index"], { stdin: bytes })
    return result.text.split("\n").flatMap((line) => {
      const oid = line.split(" ")[1]
      return oid ? [oid] : []
    })
  })

  /**
   * pack-objects writes tmp_* files and renames them; leftovers mean a killed
   * process. A pack without its index is unreadable to Git, so removing one is
   * lossless; the age cutoff skips a pack whose index is still being renamed.
   */
  const sweepTemporaryPacks = Effect.fnUntraced(function* (directory: string) {
    const cutoff = Date.now() - 60 * 60 * 1000
    const entries = yield* fs.readDirectory(directory).pipe(Effect.orElseSucceed(() => []))
    const indexed = new Set(entries.filter((entry) => entry.endsWith(".idx")).map((entry) => entry.slice(0, -4)))
    yield* Effect.forEach(
      entries.filter(
        (entry) =>
          entry.startsWith("tmp_") ||
          (entry.startsWith("pack-") && entry.endsWith(".pack") && !indexed.has(entry.slice(0, -5))),
      ),
      (entry) =>
        fs.stat(path.join(directory, entry)).pipe(
          Effect.flatMap((info) =>
            (Option.getOrUndefined(info.mtime)?.getTime() ?? 0) < cutoff
              ? fs.remove(path.join(directory, entry), { force: true })
              : Effect.void,
          ),
          Effect.ignore,
        ),
      { discard: true },
    )
  })

  // Cross-process exclusion: concurrent packing would stay lossless but duplicate work and objects.
  const withPackLock = <A, E, R>(repository: Repository, effect: Effect.Effect<A, E, R>) => {
    const file = path.join(repository.gitDirectory, "mai-pack.lock")
    return Effect.gen(function* () {
      const stale = yield* fs.stat(file).pipe(
        Effect.map((info) => (Option.getOrUndefined(info.mtime)?.getTime() ?? 0) < Date.now() - 60 * 60 * 1000),
        Effect.orElseSucceed(() => false),
      )
      if (stale) yield* fs.remove(file, { force: true }).pipe(Effect.ignore)
      const acquired = yield* fs.writeFileString(file, String(process.pid), { flag: "wx" }).pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      )
      if (!acquired) return
      yield* effect.pipe(Effect.ensuring(fs.remove(file, { force: true }).pipe(Effect.ignore)))
    })
  }

  /**
   * Snapshot trees have no refs, so Git's own repack and prune would treat every
   * snapshot as garbage. Packing instead hands pack-objects an explicit list of
   * every loose object (and, when combining, every object in the old packs), checks
   * the new index lists all of them, and only then deletes the loose copies and
   * the combined packs. Nothing is pruned, and objects are never delegated to the
   * source repository through alternates.
   */
  const packObjects = Effect.fn("Git.objects.pack")(function* (
    repository: Repository,
    options?: { readonly looseObjectLimit?: number; readonly packCountLimit?: number },
  ) {
    const objects = path.join(repository.gitDirectory, "objects")
    const packDirectory = path.join(objects, "pack")
    const loose = yield* looseObjects(objects)
    const packs = yield* localPacks(packDirectory)
    const combinePacks = packs.length >= (options?.packCountLimit ?? packCountLimit)
    if (loose.length < (options?.looseObjectLimit ?? looseObjectLimit) && !combinePacks) return
    yield* withPackLock(
      repository,
      Effect.gen(function* () {
        yield* sweepTemporaryPacks(packDirectory)
        const combined = combinePacks
          ? yield* Effect.forEach(packs, (pack) =>
              packIndex(repository, path.join(packDirectory, `${pack}.idx`)).pipe(
                Effect.map((oids) => ({ pack, oids })),
              ),
            )
          : []
        const objectIds = [...new Set([...loose.map((item) => item.oid), ...combined.flatMap((item) => item.oids)])]
        if (!objectIds.length) return
        const newPacks = (yield* repositoryOperation(
          "pack",
          repository,
          [
            "-c",
            "pack.threads=2",
            "-c",
            "pack.windowMemory=64m",
            "pack-objects",
            "-q",
            "--non-empty",
            path.join(packDirectory, "pack"),
          ],
          { stdin: objectIds.join("\n") + "\n" },
        )).text
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
        const packedIds = new Set(
          (yield* Effect.forEach(newPacks, (name) =>
            packIndex(repository, path.join(packDirectory, `pack-${name}.idx`)),
          )).flat(),
        )
        const missing = objectIds.filter((oid) => !packedIds.has(oid))
        if (missing.length)
          return yield* new OperationError({
            operation: "pack",
            directory: repository.gitDirectory,
            message: `Packed ${packedIds.size} objects but ${missing.length} are missing; nothing was removed`,
          })
        // Deletion is quick and must not stop halfway, which could strand a pack without its index.
        yield* Effect.uninterruptible(
          Effect.gen(function* () {
            yield* Effect.forEach(loose, (item) => fs.remove(item.file, { force: true }).pipe(Effect.ignore), {
              concurrency: 16,
              discard: true,
            })
            const newPackNames = new Set(newPacks.map((name) => `pack-${name}`))
            yield* Effect.forEach(
              combined.filter((item) => !newPackNames.has(item.pack)),
              (item) =>
                // The index goes first so readers never see an index without its pack.
                Effect.forEach(
                  [".idx", ".pack", ".rev", ".bitmap", ".mtimes"],
                  (extension) =>
                    fs
                      .remove(path.join(packDirectory, `${item.pack}${extension}`), { force: true })
                      .pipe(Effect.ignore),
                  { discard: true },
                ),
              { discard: true },
            )
          }),
        )
      }),
    )
  })

  return { pack: packObjects }
}
