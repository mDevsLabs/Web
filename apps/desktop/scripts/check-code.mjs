// Hook `beforePack` d'electron-builder : garantit que le payload embarqué
// `build/cli-<arch>` (CLI mai) est complet et synchronisé.
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export default async function checkEmbeddedCli(context) {
  const arch = { 0: "ia32", 1: "x64", 2: "armv7l", 3: "arm64" }[context.arch] || process.arch;
  const platformName = context.electronPlatformName || process.platform;
  const desktopRoot = context.packager.projectDir;
  const desktopPkg = JSON.parse(readFileSync(path.join(desktopRoot, "package.json"), "utf8"));

  // Vérifier CLI mai embarquée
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
