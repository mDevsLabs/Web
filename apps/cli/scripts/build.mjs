#!/usr/bin/env node

/**
 * Compile le binaire natif autonome `mai` depuis `apps/code/packages/cli`
 * vers `apps/cli/dist/bin/mai(.exe)` et vérifie `--version` / `--help`.
 *
 * Options :
 *   --target <os-arch>   Cible `apps/code` explicite (ex. linux-x64, darwin-arm64)
 *   --skip-install       Ne réinstalle pas les binaires natifs cross-platform
 *   --skip-web-ui        N'embarque pas le bundle Web UI dans le binaire CLI
 *   --skip-ripgrep       Ne télécharge pas ripgrep (utilise PATH ou cache existant)
 *   --smoke-only         Vérifie seulement un binaire déjà compilé dans dist/bin
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_CLI_ROOT = path.resolve(HERE, "..");
const REPO_ROOT = path.resolve(APP_CLI_ROOT, "../..");
const CODE_ROOT = path.resolve(REPO_ROOT, "apps/code");
const CODE_CLI_DIR = path.join(CODE_ROOT, "packages/cli");

const args = process.argv.slice(2);
const smokeOnly = args.includes("--smoke-only");
const skipInstall = args.includes("--skip-install");
const skipWebUi = args.includes("--skip-web-ui") || !args.includes("--with-web-ui");
const skipRipgrep = args.includes("--skip-ripgrep");
const targetIndex = args.indexOf("--target");
const explicitTarget =
  targetIndex !== -1 && args[targetIndex + 1]
    ? args[targetIndex + 1].trim()
    : process.env.MAI_CODE_TARGET?.trim();

const appCliPkg = JSON.parse(fs.readFileSync(path.join(APP_CLI_ROOT, "package.json"), "utf8"));
const upstreamMeta = JSON.parse(fs.readFileSync(path.join(CODE_ROOT, "UPSTREAM.json"), "utf8"));
const isWinTarget = (explicitTarget || process.platform).startsWith("win");
const exeName = isWinTarget ? "mai.exe" : "mai";
const distBinDir = path.join(APP_CLI_ROOT, "dist", "bin");
const distBinary = path.join(distBinDir, exeName);

function resolveBunExecutable() {
  const entries = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  const name = process.platform === "win32" ? "bun.exe" : "bun";
  for (const dir of entries) {
    const candidate = path.join(dir, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  const fallback = path.join(process.env.HOME || "", ".bun", "bin", name);
  if (fs.existsSync(fallback)) return fallback;
  return "bun";
}

function hostTargetName() {
  const plat = process.platform;
  const arch = process.arch;
  return `${plat}-${arch}`;
}

function runSmoke(binaryPath) {
  const versionRes = spawnSync(binaryPath, ["--version"], { encoding: "utf8", timeout: 15_000 });
  if (versionRes.status !== 0) {
    throw new Error(`Échec de ${binaryPath} --version : ${versionRes.stderr || versionRes.error?.message}`);
  }
  const helpRes = spawnSync(binaryPath, ["--help"], { encoding: "utf8", timeout: 15_000 });
  if (helpRes.status !== 0) {
    throw new Error(`Échec de ${binaryPath} --help : ${helpRes.stderr || helpRes.error?.message}`);
  }
  const helpOut = helpRes.stdout || "";
  if (!helpOut.includes("mAI Code") || !helpOut.includes("login") || !helpOut.includes("usage")) {
    throw new Error(`L'aide du binaire CLI compilé ne correspond pas à la surface mAI attendue :\n${helpOut}`);
  }
  if (/opencode/i.test(helpOut)) {
    throw new Error("Fuite de chaîne 'opencode' détectée dans l'aide publique du binaire mai.");
  }
  console.log(`[apps/cli] Vérification binaire réussie : ${binaryPath} (${versionRes.stdout.trim()})`);
}

if (!smokeOnly) {
  const bunExe = resolveBunExecutable();
  const buildOutRoot = path.join(APP_CLI_ROOT, "dist", ".native-build");
  fs.rmSync(buildOutRoot, { recursive: true, force: true });
  fs.rmSync(distBinDir, { recursive: true, force: true });
  fs.mkdirSync(distBinDir, { recursive: true });

  const buildArgs = ["run", "script/build.ts", `--outdir=${buildOutRoot}`];
  if (!explicitTarget) buildArgs.push("--single");
  if (skipInstall) buildArgs.push("--skip-install");
  if (skipWebUi) buildArgs.push("--skip-web-ui");
  if (skipRipgrep) buildArgs.push("--skip-ripgrep");

  const env = {
    ...process.env,
    MAI_CODE_VERSION: appCliPkg.version,
    MAI_CODE_CHANNEL: "prod",
    ...(explicitTarget ? { MAI_CODE_TARGET: explicitTarget } : {}),
  };

  console.log(`[apps/cli] Compilation du binaire natif mai (${explicitTarget || hostTargetName()})...`);
  const result = spawnSync(bunExe, buildArgs, {
    cwd: CODE_CLI_DIR,
    env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`La compilation du binaire natif mai a échoué (code ${result.status}).`);
  }

  const targetDirName = `cli-${explicitTarget || hostTargetName()}`;
  let compiledBinary = path.join(buildOutRoot, targetDirName, "bin", exeName);
  if (!fs.existsSync(compiledBinary)) {
    const entries = fs.readdirSync(buildOutRoot, { withFileTypes: true }).filter((d) => d.isDirectory());
    for (const entry of entries) {
      const candidate = path.join(buildOutRoot, entry.name, "bin", exeName);
      if (fs.existsSync(candidate)) {
        compiledBinary = candidate;
        break;
      }
    }
  }
  if (!fs.existsSync(compiledBinary)) {
    throw new Error(`Binaire compilé introuvable après build sous ${buildOutRoot}.`);
  }

  fs.copyFileSync(compiledBinary, distBinary);
  if (!isWinTarget) fs.chmodSync(distBinary, 0o755);
  fs.rmSync(buildOutRoot, { recursive: true, force: true });

  fs.writeFileSync(
    path.join(APP_CLI_ROOT, "dist", "version.json"),
    JSON.stringify(
      {
        version: appCliPkg.version,
        upstreamTag: upstreamMeta.tag,
        upstreamCommit: upstreamMeta.commit,
        target: explicitTarget || hostTargetName(),
        builtAt: new Date().toISOString(),
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
}

const canExecuteOnHost = !explicitTarget || explicitTarget.startsWith(`${process.platform}-${process.arch}`);
if (canExecuteOnHost) {
  runSmoke(distBinary);
} else {
  console.log(`[apps/cli] Binaire cross-compilé généré : ${distBinary} (smoke ignoré sur hôte ${process.platform}-${process.arch})`);
}
