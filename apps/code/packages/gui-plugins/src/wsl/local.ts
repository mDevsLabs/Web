import { execFile } from "node:child_process"
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)

/** Development only: builds the Linux CLI from this checkout so WSL runs the same source. */
export async function buildLocalWslCli(input: { version: string; script: string; output: string }) {
  const directory = await mkdtemp(join(tmpdir(), "mai-wsl-cli-"))
  const root = join(dirname(input.script), "../../..")

  const build = async () => {
    // SAFETY: the repository root package.json always pins packageManager.
    const rootPkg = JSON.parse(await readFile(join(root, "package.json"), "utf8")) as { packageManager?: string }
    const target = `linux-${process.arch}`

    if (rootPkg.packageManager?.startsWith("bun@")) {
      await execFileAsync("bunx", [rootPkg.packageManager, "install", "--os=*", "--cpu=*", "--frozen-lockfile"], {
        cwd: root,
        env: process.env,
        windowsHide: true,
      })
      await execFileAsync(
        "bunx",
        [rootPkg.packageManager, input.script, "--skip-install", "--skip-web-ui", `--outdir=${directory}`],
        {
          cwd: root,
          env: { ...process.env, MAI_CODE_VERSION: input.version, MAI_CODE_TARGET: target },
          windowsHide: true,
        },
      )
    } else {
      const workspaceRoot = join(root, "../..")
      await execFileAsync("pnpm", ["install", "--os=linux", `--cpu=${process.arch}`, "--frozen-lockfile"], {
        cwd: workspaceRoot,
        env: process.env,
        windowsHide: true,
      })
      await execFileAsync("bun", ["run", input.script, "--skip-install", "--skip-web-ui", `--outdir=${directory}`], {
        cwd: root,
        env: { ...process.env, MAI_CODE_VERSION: input.version, MAI_CODE_TARGET: target },
        windowsHide: true,
      })
    }
    await copyFile(join(directory, `cli-${target}`, "bin", "mai"), input.output)

    return input.output
  }

  return build().finally(() => rm(directory, { recursive: true, force: true }))
}
