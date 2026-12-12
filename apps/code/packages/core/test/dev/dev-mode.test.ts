import { execFileSync } from "node:child_process"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect, test } from "bun:test"
import {
  abortUpstreamMerge,
  executeSavedCommand,
  getDevUpstreamStatus,
  pullUpstream,
  readSavedCommands,
  removeSavedCommand,
  resolveUpstreamConflict,
  upsertSavedCommand,
} from "../../src/dev/dev-mode.js"
import { buildUpstreamConflictPrompt, parseConflictHunks } from "../../src/dev/upstream-conflicts.js"

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Test Dev",
      GIT_AUTHOR_EMAIL: "dev@mai.local",
      GIT_COMMITTER_NAME: "Test Dev",
      GIT_COMMITTER_EMAIL: "dev@mai.local",
    },
  }).trim()
}

describe("dev-mode upstream sync & saved commands", () => {
  test("parseConflictHunks extrait correctement plusieurs blocs 2-voies et 3-voies", () => {
    const sample = [
      "const a = 1",
      "<<<<<<< HEAD",
      'const brand = "mAI Code"',
      "||||||| base",
      'const brand = "Base"',
      "=======",
      'const brand = "UpstreamBrand"',
      ">>>>>>> upstream/dev",
      "const b = 2",
      "<<<<<<< HEAD",
      "const lang = 'fr'",
      "=======",
      "const lang = 'en'",
      ">>>>>>> upstream/dev",
    ].join("\n")

    const hunks = parseConflictHunks(sample)
    expect(hunks).toHaveLength(2)
    expect(hunks[0]).toMatchObject({
      index: 1,
      ours: 'const brand = "mAI Code"',
      base: 'const brand = "Base"',
      theirs: 'const brand = "UpstreamBrand"',
    })
    expect(hunks[1]).toMatchObject({
      index: 2,
      ours: "const lang = 'fr'",
      theirs: "const lang = 'en'",
    })
  })

  test("détecte un vrai conflit pull upstream, génère le prompt IA et résout en ours/custom", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "mai-dev-upstream-"))
    const upstreamBare = path.join(root, "upstream.git")
    const upstreamWork = path.join(root, "upstream-work")
    const forkWork = path.join(root, "fork-work")

    try {
      git(root, "init", "--bare", upstreamBare)
      git(root, "clone", upstreamBare, upstreamWork)
      git(upstreamWork, "checkout", "-b", "dev")
      await fs.writeFile(path.join(upstreamWork, "brand.ts"), 'export const appName = "Base"\n', "utf8")
      await fs.writeFile(path.join(upstreamWork, "feature.ts"), "export const v = 1\n", "utf8")
      git(upstreamWork, "add", ".")
      git(upstreamWork, "commit", "-m", "base")
      git(upstreamWork, "push", "-u", "origin", "dev")

      git(root, "clone", upstreamBare, forkWork)
      git(forkWork, "checkout", "-b", "dev", "origin/dev")
      await fs.writeFile(
        path.join(forkWork, "UPSTREAM.json"),
        JSON.stringify({ upstreamRepo: upstreamBare, tag: "v2.5.1", commit: "abc123" }),
        "utf8",
      )
      await fs.writeFile(path.join(forkWork, "brand.ts"), 'export const appName = "mAI Code"\n', "utf8")
      git(forkWork, "add", ".")
      git(forkWork, "commit", "-m", "fork mai branding")

      // Divertir l'upstream pour provoquer un conflit sur brand.ts et une addition propre sur feature.ts
      await fs.writeFile(path.join(upstreamWork, "brand.ts"), 'export const appName = "UpstreamBrand"\n', "utf8")
      await fs.writeFile(path.join(upstreamWork, "feature.ts"), "export const v = 2\n", "utf8")
      git(upstreamWork, "add", ".")
      git(upstreamWork, "commit", "-m", "upstream change")
      git(upstreamWork, "push", "origin", "dev")

      const syncResult = await pullUpstream(forkWork, {
        remoteName: "upstream",
        remoteUrl: upstreamBare,
        branch: "dev",
      })

      expect(syncResult.status).toBe("conflicted")
      expect(syncResult.state.mergeInProgress).toBe(true)
      expect(syncResult.state.conflicts).toHaveLength(1)
      expect(syncResult.state.conflicts[0]!.path).toBe("brand.ts")
      expect(syncResult.state.conflicts[0]!.ours).toContain("mAI Code")
      expect(syncResult.state.conflicts[0]!.theirs).toContain("UpstreamBrand")
      expect(syncResult.prompt).toContain("Synchronisation upstream → mAI Code")
      expect(syncResult.prompt).toContain("brand.ts")

      const customPrompt = buildUpstreamConflictPrompt({
        repoDir: forkWork,
        branch: "dev",
        upstreamRepo: upstreamBare,
        targetRef: "upstream/dev",
        conflicts: syncResult.state.conflicts,
      })
      expect(customPrompt).toContain("Invariants obligatoires de mAI Code")

      // Résoudre avec stratégie personnalisée combinant les deux
      const afterResolve = await resolveUpstreamConflict(forkWork, {
        filePath: "brand.ts",
        strategy: "custom",
        content: 'export const appName = "mAI Code"\n',
      })
      expect(afterResolve.conflicts).toHaveLength(0)

      // Annuler puis retester `ours` sur un nouveau pull
      await abortUpstreamMerge(forkWork)
      const secondSync = await pullUpstream(forkWork, {
        remoteName: "upstream",
        remoteUrl: upstreamBare,
        branch: "dev",
      })
      expect(secondSync.status).toBe("conflicted")
      const afterOurs = await resolveUpstreamConflict(forkWork, {
        filePath: "brand.ts",
        strategy: "ours",
      })
      expect(afterOurs.conflicts).toHaveLength(0)
      const finalStatus = await getDevUpstreamStatus(forkWork, { remote: "upstream", branch: "dev" })
      expect(finalStatus.mergeInProgress).toBe(true)
      expect(await fs.readFile(path.join(forkWork, "brand.ts"), "utf8")).toContain("mAI Code")
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  })

  test("gère les commandes sauvegardées (lecture, ajout, épingle, suppression, exécution)", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "mai-dev-cmds-"))
    const storeFile = path.join(root, "dev-commands.json")
    try {
      const initial = await readSavedCommands(storeFile, root)
      expect(initial.length).toBeGreaterThanOrEqual(2)

      const added = await upsertSavedCommand(storeFile, root, {
        label: "Echo Dev",
        command: "printf 'mai-dev-ok'",
        pinned: true,
      })
      const created = added.find((item) => item.label === "Echo Dev")
      expect(created).toBeDefined()

      const run = await executeSavedCommand({
        id: created!.id,
        command: created!.command,
        cwd: root,
      })
      expect(run.exitCode).toBe(0)
      expect(run.stdout).toBe("mai-dev-ok")

      const remaining = await removeSavedCommand(storeFile, root, created!.id)
      expect(remaining.some((item) => item.id === created!.id)).toBe(false)
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  })
})
