// Prépare la CLI `mai` (`apps/code/packages/cli`) et l'application Electron `mAI Code` (`apps/code`)
// pour l'embarquement dans mAI Desktop (build/cli-<arch> et build/code-<arch>).
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(desktopRoot, "../..");
const codeRoot = path.join(repoRoot, "apps/code");
const codeDesktopDir = path.join(codeRoot, "packages/desktop");
const codeCliDir = path.join(codeRoot, "packages/cli");

const desktopPkg = JSON.parse(readFileSync(path.join(desktopRoot, "package.json"), "utf8"));
const codePkg = JSON.parse(readFileSync(path.join(codeRoot, "package.json"), "utf8"));
const codeDesktopPkg = JSON.parse(readFileSync(path.join(codeDesktopDir, "package.json"), "utf8"));
const codeCliPkg = JSON.parse(readFileSync(path.join(codeCliDir, "package.json"), "utf8"));
const upstreamMeta = JSON.parse(readFileSync(path.join(codeRoot, "UPSTREAM.json"), "utf8"));

for (const [name, ver] of [
  ["apps/code", codePkg.version],
  ["apps/code/packages/desktop", codeDesktopPkg.version],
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
  throw new Error(`Architecture non prise en charge pour mAI Code / CLI : ${arch}`);
}
const osTarget = { win32: "win", darwin: "mac", linux: "linux" }[process.platform];
if (!osTarget) {
  throw new Error(`Plateforme non prise en charge pour mAI Code / CLI : ${process.platform}`);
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
const desktopEnv = {
  ...process.env,
  MAI_CODE_CHANNEL: "prod",
  MAI_CODE_VERSION: desktopPkg.version,
  // `packages/desktop/script/utils.ts` indexe `CLI_BINARIES` sans suffixe `-baseline`.
  MAI_CODE_TARGET: targetKey,
};

function runBun(args, cwd, label, env = desktopEnv) {
  console.log(`[prepare-code] ${label}...`);
  const res = spawnSync(bunExe, args, { cwd, env, stdio: "inherit" });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`Échec de « ${label} » (code ${res.status}).`);
  }
}

// 1. Compiler le binaire natif `mai` dans apps/code/packages/cli/dist (embarqué Desktop et publication npm @mdevs/mai-cli)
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

// 2. Construire et packager en dossier (--dir) l'application mAI Code Desktop
runBun(["run", "script/build.ts"], codeDesktopDir, `Build Desktop mAI Code (${osTarget}/${arch})`);
runBun(
  [
    "x",
    "electron-builder",
    "--dir",
    `--${osTarget}`,
    `--${arch}`,
    "--publish",
    "never",
    "--config",
    "electron-builder.config.ts",
    ...(osTarget === "mac" ? ["-c.mac.identity=null"] : []),
  ],
  codeDesktopDir,
  `Packaging unpacked mAI Code (${osTarget}/${arch})`
);

const codeDistRoot = path.join(codeDesktopDir, "dist");
let sourceDir;
if (osTarget === "mac") {
  const macFolder = arch === "arm64" ? "mac-arm64" : "mac";
  const parent = path.join(codeDistRoot, macFolder);
  const appBundle = readdirSync(parent).find((entry) => entry.endsWith(".app"));
  if (!appBundle) throw new Error(`Paquet .app mAI Code absent dans ${parent}.`);
  sourceDir = path.join(parent, appBundle);
} else {
  const suffix = arch === "arm64" ? "-arm64" : "";
  sourceDir = path.join(codeDistRoot, `${osTarget}${suffix}-unpacked`);
}
if (!existsSync(sourceDir)) {
  throw new Error(`Payload mAI Code introuvable après packaging : ${sourceDir}`);
}

const codeDest = path.join(desktopRoot, `build/code-${arch}`);
if (path.dirname(path.resolve(codeDest)) !== buildRoot) {
  throw new Error("Destination mAI Code hors du dossier de build.");
}
rmSync(codeDest, { recursive: true, force: true });
mkdirSync(codeDest, { recursive: true });
cpSync(
  sourceDir,
  osTarget === "mac" ? path.join(codeDest, "mAI Code.app") : codeDest,
  { recursive: true, verbatimSymlinks: true }
);

writeFileSync(
  path.join(codeDest, "code-version.json"),
  JSON.stringify(
    {
      builtAt: new Date().toISOString(),
      upstreamCommit: upstreamMeta.commit,
      upstreamTag: upstreamMeta.tag,
      version: desktopPkg.version,
    },
    null,
    2
  ) + "\n",
  "utf8"
);

console.log(`[prepare-code] mAI Code & mAI CLI (${osTarget}/${arch} v${desktopPkg.version}) prêts pour mAI Desktop.`);
