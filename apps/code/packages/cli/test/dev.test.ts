import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, test } from "bun:test"

const CLI_DIR = path.resolve(import.meta.dir, "..")

async function runCli(args: readonly string[], env: Record<string, string>) {
  const proc = Bun.spawn([process.execPath, "run", "src/index.ts", ...args], {
    cwd: CLI_DIR,
    env: { ...process.env, ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return { stdout, stderr, exitCode }
}

describe("mai dev commands & upstream status", () => {
  test("mai dev status et mai dev commands fonctionnent hors ligne", async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "mai-cli-dev-"))
    const repo = path.join(tmp, "repo")
    const env = {
      HOME: tmp,
      XDG_CONFIG_HOME: path.join(tmp, "config"),
      XDG_DATA_HOME: path.join(tmp, "data"),
      XDG_STATE_HOME: path.join(tmp, "state"),
    }

    try {
      execFileSync("git", ["init", repo], { encoding: "utf8" })
      execFileSync("git", ["-C", repo, "checkout", "-b", "main"], { encoding: "utf8" })
      writeFileSync(path.join(repo, "README.md"), "# mAI Code\n", "utf8")
      execFileSync("git", ["-C", repo, "add", "."], { encoding: "utf8" })
      execFileSync(
        "git",
        ["-C", repo, "-c", "user.name=Dev", "-c", "user.email=dev@mai.local", "commit", "-m", "init"],
        { encoding: "utf8" },
      )

      const statusRes = await runCli(["dev", "status", "--dir", repo, "--format", "json", "--prompt"], env)
      expect(statusRes.exitCode).toBe(0)
      const statusPayload = JSON.parse(statusRes.stdout) as {
        state: { branch: string; conflicts: unknown[] }
        prompt: string
      }
      expect(statusPayload.state.branch).toBe("main")
      expect(statusPayload.state.conflicts).toEqual([])
      expect(statusPayload.prompt).toContain("Synchronisation upstream → mAICLI")

      const addRes = await runCli(
        [
          "dev",
          "commands",
          "--dir",
          repo,
          "--add",
          "echo cli-dev-ok",
          "--label",
          "Ping Dev",
          "--pin",
          "--format",
          "json",
        ],
        env,
      )
      expect(addRes.exitCode).toBe(0)
      const listPayload = JSON.parse(addRes.stdout) as Array<{ id: string; label: string }>
      const added = listPayload.find((c) => c.label === "Ping Dev")
      expect(added).toBeDefined()

      const runRes = await runCli(["dev", "commands", "--dir", repo, "--run", added!.id, "--format", "json"], env)
      expect(runRes.exitCode).toBe(0)
      const runPayload = JSON.parse(runRes.stdout) as { exitCode: number; stdout: string }
      expect(runPayload.exitCode).toBe(0)
      expect(runPayload.stdout.trim()).toBe("cli-dev-ok")
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }, 90_000)
})
