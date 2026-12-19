// Prépare la CLI `mai` (`apps/code/packages/cli`) pour l'embarquement dans mAI Desktop (build/cli-<arch>).
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(desktopRoot, "../..");
const codeRoot = path.join(repoRoot, "apps/code");
const codeCliDir = path.join(codeRoot, "packages/cli");

const desktopPkg = JSON.parse(readFileSync(path.join(desktopRoot, "package.json"), "utf8"));
const codePkg = JSON.parse(readFileSync(path.join(codeRoot, "package.json"), "utf8"));
const codeCliPkg = JSON.parse(readFileSync(path.join(codeCliDir, "package.json"), "utf8"));
const upstreamMeta = JSON.parse(readFileSync(path.join(codeRoot, "UPSTREAM.json"), "utf8"));

for (const [name, ver] of [
  ["apps/code", codePkg.version],
  ["apps/code/packages/cli", codeCliPkg.version],
]) {
  if (ver !== desktopPkg.version) {
    throw new Error(
      `La version de ${name} (${ver}) doit correspondre à celle de mAI Desktop (${desktopPkg.version}).`
    );
  }
}

const arch = process.argv[2] || process.arch;
if (!["x64", "arm64"].includes(arch)) {
  throw new Error(`Architecture non prise en charge pour mAICLI / CLI : ${arch}`);
}
const osTarget = { win32: "win", darwin: "mac", linux: "linux" }[process.platform];
if (!osTarget) {
  throw new Error(`Plateforme non prise en charge pour mAICLI / CLI : ${process.platform}`);
}
const cliPlatform = { win32: "windows", darwin: "darwin", linux: "linux" }[process.platform];
const targetKey = `${cliPlatform}-${arch}`;
const cliPackageDirName = `cli-${targetKey}${arch === "x64" ? "-baseline" : ""}`;
const cliExeName = process.platform === "win32" ? "mai.exe" : "mai";

function resolveBunExecutable() {
  for (const dir of (process.env.PATH || "").split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(dir, process.platform === "win32" ? "bun.exe" : "bun");
    if (existsSync(candidate)) return candidate;
  }
  const homeCandidate = path.join(
    process.env.HOME || "",
    ".bun",
    "bin",
    process.platform === "win32" ? "bun.exe" : "bun"
  );
  if (existsSync(homeCandidate)) return homeCandidate;
  return "bun";
}

const bunExe = resolveBunExecutable();
const cliEnv = {
  ...process.env,
  MAI_CODE_CHANNEL: "prod",
  MAI_CODE_VERSION: desktopPkg.version,
  MAI_CODE_TARGET: arch === "x64" ? `${targetKey}-baseline` : targetKey,
};

function runBun(args, cwd, label, env = cliEnv) {
  console.log(`[prepare-code] ${label}...`);
  const res = spawnSync(bunExe, args, { cwd, env, stdio: "inherit" });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`Échec de « ${label} » (code ${res.status}).`);
  }
}

// 1. Compiler le binaire natif `mai` dans apps/code/packages/cli/dist (embarqué Desktop et publication npm @mdevs/cli)
runBun(
  ["run", "script/build.ts", "--skip-install", "--skip-web-ui", "--skip-ripgrep"],
  codeCliDir,
  `Compilation CLI mai (${targetKey})`,
  cliEnv
);

const codeCliDist = path.join(codeCliDir, "dist");
let compiledCliBin = path.join(codeCliDist, cliPackageDirName, "bin", cliExeName);
if (!existsSync(compiledCliBin)) {
  const fallback = path.join(codeCliDist, `cli-${targetKey}`, "bin", cliExeName);
  if (existsSync(fallback)) compiledCliBin = fallback;
}
if (!existsSync(compiledCliBin)) {
  throw new Error(`Binaire CLI introuvable après compilation sous ${codeCliDist}.`);
}

// Publier dans apps/code/packages/cli/dist/bin et stage build/cli-<arch>
const codeCliBinDir = path.join(codeCliDist, "bin");
mkdirSync(codeCliBinDir, { recursive: true });
cpSync(compiledCliBin, path.join(codeCliBinDir, cliExeName));
if (process.platform !== "win32") chmodSync(path.join(codeCliBinDir, cliExeName), 0o755);

const cliDest = path.join(desktopRoot, `build/cli-${arch}`);
const buildRoot = path.resolve(desktopRoot, "build");
if (path.dirname(path.resolve(cliDest)) !== buildRoot) {
  throw new Error("Destination CLI hors du dossier de build.");
}
rmSync(cliDest, { recursive: true, force: true });
mkdirSync(path.join(cliDest, "bin"), { recursive: true });
cpSync(compiledCliBin, path.join(cliDest, "bin", cliExeName));
if (process.platform !== "win32") chmodSync(path.join(cliDest, "bin", cliExeName), 0o755);
writeFileSync(
  path.join(cliDest, "cli-version.json"),
  JSON.stringify(
    {
      builtAt: new Date().toISOString(),
      target: targetKey,
      upstreamCommit: upstreamMeta.commit,
      upstreamTag: upstreamMeta.tag,
      version: codeCliPkg.version,
    },
    null,
    2
  ) + "\n",
  "utf8"
);

console.log(`[prepare-code] mAI CLI (${osTarget}/${arch} v${desktopPkg.version}) prête pour mAI Desktop.`);
