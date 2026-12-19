// Hook `beforePack` d'electron-builder : garantit que les payloads embarqués
// `build/code-<arch>` (mAICLI) et `build/cli-<arch>` (CLI mai) sont complets et synchronisés.
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const EXPECTED_EXECUTABLES = {
  darwin: [
    "mAICLI.app/Contents/MacOS/mAICLI",
    "mAI Code.app/Contents/MacOS/mAI Code",
  ],
  linux: ["app.mai.officiel.code", "maicli", "mai-code"],
  win32: ["mAICLI.exe", "mAI Code.exe"],
};

export default async function checkEmbeddedCodeAndCli(context) {
  const arch = { 0: "ia32", 1: "x64", 2: "armv7l", 3: "arm64" }[context.arch] || process.arch;
  const platformName = context.electronPlatformName || process.platform;
  const desktopRoot = context.packager.projectDir;
  const desktopPkg = JSON.parse(readFileSync(path.join(desktopRoot, "package.json"), "utf8"));

  // 1. Vérifier mAICLI embarqué
  const codeDir = path.join(desktopRoot, `build/code-${arch}`);
  if (!existsSync(codeDir)) {
    throw new Error(
      `Dossier mAICLI manquant pour ${platformName}/${arch} : ${codeDir}. Lancez \`pnpm --dir apps/desktop run prepare:code\`.`
    );
  }

  const candidates = EXPECTED_EXECUTABLES[platformName] || [];
  const exeFound = candidates.some((rel) => existsSync(path.join(codeDir, rel)));
  if (!exeFound) {
    throw new Error(
      `Exécutable mAICLI introuvable dans ${codeDir} (attendu : ${candidates.join(" ou ")}).`
    );
  }

  const asarRel =
    platformName === "darwin"
      ? existsSync(path.join(codeDir, "mAICLI.app/Contents/Resources/app.asar"))
        ? "mAICLI.app/Contents/Resources/app.asar"
        : "mAI Code.app/Contents/Resources/app.asar"
      : "resources/app.asar";
  if (!existsSync(path.join(codeDir, asarRel))) {
    throw new Error(`Archive ${asarRel} manquante dans ${codeDir}.`);
  }

  const codeVersionPath = path.join(codeDir, "code-version.json");
  if (!existsSync(codeVersionPath)) {
    throw new Error(`Marqueur code-version.json absent de ${codeDir}.`);
  }
  const codeMarker = JSON.parse(readFileSync(codeVersionPath, "utf8"));
  if (codeMarker.version !== desktopPkg.version) {
    throw new Error(
      `Version mAICLI embarquée (${codeMarker.version}) divergente de mAI Desktop (${desktopPkg.version}).`
    );
  }

  // 2. Vérifier CLI mai embarquée
  const cliDir = path.join(desktopRoot, `build/cli-${arch}`);
  const cliExe = path.join(cliDir, "bin", platformName === "win32" ? "mai.exe" : "mai");
  if (!existsSync(cliExe) || statSync(cliExe).size === 0) {
    throw new Error(
      `Binaire mAI CLI introuvable ou vide : ${cliExe}. Lancez \`pnpm --dir apps/desktop run prepare:code\`.`
    );
  }

  const cliVersionPath = path.join(cliDir, "cli-version.json");
  if (!existsSync(cliVersionPath)) {
    throw new Error(`Marqueur cli-version.json absent de ${cliDir}.`);
  }
  const cliMarker = JSON.parse(readFileSync(cliVersionPath, "utf8"));
  if (cliMarker.version !== desktopPkg.version) {
    throw new Error(
      `Version mAI CLI embarquée (${cliMarker.version}) divergente de mAI Desktop (${desktopPkg.version}).`
    );
  }
}
