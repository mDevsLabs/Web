// Gestionnaire de versions du monorepo : chaque paquet porte sa version dans son
// propre package.json, il n'existe donc pas de fichier central à faire autorité.
// Les écritures remplacent uniquement la valeur du champ « version », afin de
// préserver le formatage et les fins de ligne (LF ou CRLF) de chaque fichier.

import type { Dirent } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import type * as readline from "node:readline/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { c, isBackOrCancel, waitEnter } from "./admin-shared.ts";

const monorepoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const namePattern = /^ {2}"name": "([^"]*)"/m;
const versionPattern = /^([ \t]*"version"[ \t]*:[ \t]*)"([^"]*)"/m;

export type PackageVersion = {
  /** Chemin absolu du package.json. */
  file: string;
  /** Chemin affiché, relatif à la racine du monorepo. */
  label: string;
  /** Nom du paquet, ou son chemin si le champ « name » est absent. */
  name: string;
  /** Version lue, ou null si le champ est absent. */
  version: string | null;
};

export type VersionUpdateResult = {
  updated: string[];
  unchanged: string[];
  errors: string[];
};

/** Valide une version avant toute écriture (la même grammaire que release-version.mjs). */
export function isValidVersion(version: string): boolean {
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(
    version.trim()
  );
}

const IGNORED_DIRS = new Set([
  ".git",
  ".next",
  ".turbo",
  ".venv",
  "build",
  "dist",
  "node_modules",
  "out",
  "patches",
  "public",
  "resources",
  "vendor",
]);

async function collectGroupPackages(baseDir: string, files: string[]) {
  let entries: Dirent[];
  try {
    entries = await readdir(baseDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || IGNORED_DIRS.has(entry.name)) continue;
    const pkgDir = join(baseDir, entry.name);
    files.push(join(pkgDir, "package.json"));
    // Découvrir également les sous-paquets imbriqués (ex. apps/code/packages/*).
    const nestedPackagesDir = join(pkgDir, "packages");
    let nestedEntries: Dirent[];
    try {
      nestedEntries = await readdir(nestedPackagesDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const nested of nestedEntries) {
      if (!nested.isDirectory() || IGNORED_DIRS.has(nested.name)) continue;
      files.push(join(nestedPackagesDir, nested.name, "package.json"));
    }
  }
}

async function discoverPackageFiles(): Promise<string[]> {
  const files = [join(monorepoRoot, "package.json")];
  await collectGroupPackages(join(monorepoRoot, "apps"), files);
  await collectGroupPackages(join(monorepoRoot, "packages"), files);
  return [...new Set(files)];
}

/** Liste les paquets du monorepo avec la version actuellement déclarée. */
export async function listPackageVersions(): Promise<PackageVersion[]> {
  const packages: PackageVersion[] = [];
  for (const file of await discoverPackageFiles()) {
    let raw: string;
    try {
      raw = await readFile(file, "utf8");
    } catch {
      // Un dossier sans package.json n'est pas un paquet.
      continue;
    }
    const label = relative(monorepoRoot, file) || "package.json (racine)";
    packages.push({
      file,
      label,
      name: namePattern.exec(raw)?.[1] ?? label,
      version: versionPattern.exec(raw)?.[2] ?? null,
    });
  }
  return packages.sort((a, b) => a.label.localeCompare(b.label, "fr"));
}

async function writePackageVersion(file: string, version: string) {
  const raw = await readFile(file, "utf8");
  if (!versionPattern.test(raw)) return false;
  const updated = raw.replace(
    versionPattern,
    (_match, prefix: string) => `${prefix}"${version}"`
  );
  await writeFile(file, updated, "utf8");
  return true;
}

/** Applique une version à tous les paquets trouvés. */
export async function applyVersionToAll(
  version: string
): Promise<VersionUpdateResult> {
  const target = version.trim();
  if (!isValidVersion(target)) {
    throw new Error(`Version invalide : « ${version} ».`);
  }
  const result: VersionUpdateResult = {
    updated: [],
    unchanged: [],
    errors: [],
  };
  for (const pkg of await listPackageVersions()) {
    if (pkg.version === target) {
      result.unchanged.push(pkg.label);
      continue;
    }
    try {
      const written = await writePackageVersion(pkg.file, target);
      if (written) result.updated.push(pkg.label);
      else result.unchanged.push(pkg.label);
    } catch (error) {
      result.errors.push(
        `${pkg.label} : ${error instanceof Error ? error.message : error}`
      );
    }
  }
  return result;
}

/** Applique une version à un seul paquet, désigné par son numéro ou son nom. */
export async function applyVersionToPackage(
  selector: string,
  version: string
): Promise<{ pkg: PackageVersion; updated: boolean } | null> {
  const target = version.trim();
  if (!isValidVersion(target)) {
    throw new Error(`Version invalide : « ${version} ».`);
  }
  const packages = await listPackageVersions();
  const key = selector.trim().toLowerCase();
  const index = Number(key);
  const pkg =
    Number.isInteger(index) && index >= 1 && index <= packages.length
      ? packages[index - 1]
      : packages.find(
          (item) =>
            item.name.toLowerCase() === key || item.label.toLowerCase() === key
        );
  if (!pkg) return null;
  if (pkg.version === target) return { pkg, updated: false };
  const written = await writePackageVersion(pkg.file, target);
  return { pkg, updated: written };
}

async function printVersions() {
  const packages = await listPackageVersions();
  console.log(
    `\n${c.bold}Versions actuelles (${packages.length} paquet(s))${c.reset}`
  );
  for (const [index, pkg] of packages.entries()) {
    const version = pkg.version ?? `${c.red}absente${c.reset}`;
    console.log(
      `  ${String(index + 1).padStart(2)}  ${c.cyan}${pkg.name}${c.reset}  ${c.dim}${pkg.label}${c.reset}  ${version}`
    );
  }
}

function printResult(version: string, result: VersionUpdateResult) {
  if (result.updated.length) {
    console.log(
      `\n ${c.brightGreen}[OK] ${result.updated.length} paquet(s) mis en version ${version}${c.reset}`
    );
    for (const label of result.updated)
      console.log(`    ${c.dim}${label}${c.reset}`);
  }
  if (result.unchanged.length) {
    console.log(
      ` ${c.dim}[INFO] ${result.unchanged.length} paquet(s) déjà à jour ou sans champ « version ».${c.reset}`
    );
  }
  if (result.errors.length) {
    console.error(` ${c.red}[ERREUR] Échecs :${c.reset}`);
    for (const error of result.errors) console.error(`    ${error}`);
  }
}

/** Console interactive des versions, appelée depuis l'option 18 du menu admin. */
export async function runVersionManager(rl: readline.Interface) {
  console.log(`\n${c.cyan}Versions des paquets du monorepo${c.reset}`);
  while (true) {
    console.log(`\n  ${c.bold}1${c.reset}  Voir les versions actuelles`);
    console.log(
      `  ${c.bold}2${c.reset}  Appliquer une version à tous les paquets`
    );
    console.log(`  ${c.bold}3${c.reset}  Modifier un seul paquet`);
    console.log(`  ${c.bold}0${c.reset}  Retour au menu principal`);
    const choice = (await rl.question(`\n${c.brightCyan}Versions › ${c.reset}`))
      .trim()
      .toLowerCase();

    if (isBackOrCancel(choice)) break;

    if (["1", "l", "list", "voir", "v", "versions"].includes(choice)) {
      await printVersions();
      await waitEnter(rl);
      continue;
    }

    if (["2", "a", "all", "tous", "tout"].includes(choice)) {
      const version = (
        await rl.question("\nNouvelle version pour tous les paquets : ")
      ).trim();
      if (!isValidVersion(version)) {
        console.error(
          ` ${c.red}[ATTENTION] Version invalide : « ${version} » (attendu : x.y.z).${c.reset}`
        );
        await waitEnter(rl);
        continue;
      }
      printResult(version, await applyVersionToAll(version));
      await waitEnter(rl);
      continue;
    }

    if (["3", "u", "un", "single", "one"].includes(choice)) {
      await printVersions();
      const selector = (
        await rl.question("\nNuméro ou nom du paquet à modifier : ")
      ).trim();
      if (isBackOrCancel(selector)) continue;
      const version = (await rl.question("Nouvelle version : ")).trim();
      if (!isValidVersion(version)) {
        console.error(
          ` ${c.red}[ATTENTION] Version invalide : « ${version} » (attendu : x.y.z).${c.reset}`
        );
        await waitEnter(rl);
        continue;
      }
      const result = await applyVersionToPackage(selector, version);
      if (!result) {
        console.error(
          ` ${c.red}[ATTENTION] Paquet introuvable : « ${selector} ».${c.reset}`
        );
      } else if (result.updated) {
        console.log(
          `\n ${c.brightGreen}[OK] ${result.pkg.name} passe en version ${version}.${c.reset}`
        );
      } else {
        console.log(
          `\n ${c.dim}[INFO] ${result.pkg.name} est déjà en version ${version} ou n'a pas de champ « version ».${c.reset}`
        );
      }
      await waitEnter(rl);
      continue;
    }

    console.log(
      ` ${c.red}[ATTENTION] Choix invalide : « ${choice} ».${c.reset}`
    );
  }
}

async function runCli() {
  const args = process.argv.slice(2);
  if (args.includes("--list") || args.length === 0) {
    await printVersions();
    return;
  }
  if (args.includes("--check")) {
    const packages = await listPackageVersions();
    const withVersion = packages.filter((pkg) => pkg.version !== null);
    const codeRoot = withVersion.find(
      (pkg) => pkg.label === "apps/code/package.json"
    );
    const rootPkg = withVersion.find(
      (pkg) =>
        pkg.label === "package.json" || pkg.label === "package.json (racine)"
    );
    const codePkgs = withVersion.filter((pkg) =>
      pkg.label.startsWith("apps/code/")
    );
    const mismatched = codeRoot
      ? codePkgs.filter((pkg) => pkg.version !== codeRoot.version)
      : [];
    console.log(
      `Paquets découverts : ${packages.length} (racine: ${rootPkg?.version ?? "?"}, apps/code: ${codeRoot?.version ?? "?"})`
    );
    if (mismatched.length > 0) {
      console.error("Désalignement détecté dans apps/code :");
      for (const pkg of mismatched) {
        console.error(
          `  - ${pkg.label} : ${pkg.version} (attendu ${codeRoot?.version})`
        );
      }
      process.exitCode = 1;
    }
    return;
  }
  if (args[0] === "--set" && args[1]) {
    printResult(args[1], await applyVersionToAll(args[1]));
    return;
  }
  console.error(
    "Usage : tsx scripts/admin-versions.ts [--list | --check | --set <x.y.z>]"
  );
  process.exitCode = 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  void runCli().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
