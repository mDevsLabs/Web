import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import type * as readline from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { isBackOrCancel, waitEnter } from "./admin-shared";
import { renderAdminHeader, tui } from "./admin-tui";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

export type VerifyProfile = "all" | "lint" | "typecheck" | "tests" | "db";

interface VerifyAction {
  args: string[];
  cmd: string;
  description: string;
  label: string;
  profile: VerifyProfile;
}

const BUN_BIN = process.platform === "win32" ? "bun.exe" : "bun";
const NODE_BIN = process.execPath;
const PNPM_BIN = process.platform === "win32" ? "pnpm.cmd" : "pnpm";

export const VERIFY_PROFILES: readonly VerifyAction[] = [
  {
    args: ["run", "verify"],
    cmd: BUN_BIN,
    description:
      "Pipeline complet (scripts/verify.mjs : Biome, typecheck monorepo, tests Vitest + apps/code, build Vibe — plafond RAM 2,5 Go)",
    label: "Vérification complète (bun verify)",
    profile: "all",
  },
  {
    args: ["run", "check"],
    cmd: PNPM_BIN,
    description: "Lint et formatage Biome / Ultracite sur la racine",
    label: "Lint & format (Biome)",
    profile: "lint",
  },
  {
    args: [
      "--max-old-space-size=1536",
      path.join(ROOT_DIR, "node_modules/typescript/bin/tsc"),
      "--noEmit",
      "--singleThreaded",
    ],
    cmd: NODE_BIN,
    description: "Vérification stricte des types TypeScript (mAI Web Next.js)",
    label: "Typecheck TypeScript (racine)",
    profile: "typecheck",
  },
  {
    args: [
      path.join(ROOT_DIR, "node_modules/vitest/vitest.mjs"),
      "run",
      "--maxWorkers=2",
    ],
    cmd: NODE_BIN,
    description: "Suite de tests unitaires Vitest (max 2 workers)",
    label: "Tests unitaires Vitest",
    profile: "tests",
  },
  {
    args: ["run", "db:check"],
    cmd: PNPM_BIN,
    description:
      "Vérification de cohérence du schéma et des migrations Drizzle",
    label: "Cohérence migrations Drizzle (db:check)",
    profile: "db",
  },
];

export function resolveVerifyProfile(arg?: string): VerifyProfile | null {
  if (!arg) return "all";
  const cleaned = arg.trim().toLowerCase().replace(/^--/, "");
  if (["all", "full", "complet"].includes(cleaned)) return "all";
  if (["lint", "check", "biome"].includes(cleaned)) return "lint";
  if (["typecheck", "types", "tsc"].includes(cleaned)) return "typecheck";
  if (["test", "tests", "unit", "vitest"].includes(cleaned)) return "tests";
  if (["db", "schema", "migrations", "db:check"].includes(cleaned)) return "db";
  return null;
}

function executeProfile(profile: VerifyProfile, dryRun = false): number {
  const action = VERIFY_PROFILES.find((p) => p.profile === profile);
  if (!action) {
    console.error(tui.err(`Profil de vérification inconnu : ${profile}`));
    return 1;
  }

  console.log(renderAdminHeader(`Qualité · ${action.label}`));
  console.log(tui.dim(`  ${action.description}`));
  console.log(tui.dim(`  Commande : ${action.cmd} ${action.args.join(" ")}\n`));

  if (dryRun) {
    console.log(
      tui.ok("  [dry-run] Commande validée, aucune exécution lancée.")
    );
    return 0;
  }

  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  if (profile === "db" && !childEnv.POSTGRES_URL && !childEnv.DATABASE_URL) {
    childEnv.POSTGRES_URL = "postgres://dummy:dummy@localhost:5432/dummy";
  }

  const startedAt = Date.now();
  const res = spawnSync(action.cmd, action.args, {
    cwd: ROOT_DIR,
    env: childEnv,
    stdio: "inherit",
  });
  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);

  if (res.error) {
    console.error(
      tui.err(`\n✗ Impossible de lancer ${action.cmd} : ${res.error.message}`)
    );
    return 1;
  }

  const exitCode = res.status ?? (res.signal ? 128 : 1);
  if (exitCode !== 0) {
    console.error(
      tui.err(
        `\n✗ ${action.label} a échoué (code ${exitCode}) après ${elapsedSec} s.`
      )
    );
    return exitCode;
  }

  console.log(tui.ok(`\n✓ ${action.label} réussi en ${elapsedSec} s.`));
  return 0;
}

export async function runVerifyManager(
  rl?: readline.Interface,
  params: readonly string[] = []
): Promise<void> {
  const dryRun = params.includes("--dry-run");
  const filteredParams = params.filter((p) => p !== "--dry-run");

  if (filteredParams.length > 0 || !rl) {
    const profile = resolveVerifyProfile(filteredParams[0]);
    if (!profile) {
      console.error(
        tui.err(
          "Usage : bun admin verify [all | lint | typecheck | tests | db] [--dry-run]"
        )
      );
      process.exitCode = 1;
      return;
    }
    const code = executeProfile(profile, dryRun);
    if (code !== 0) {
      process.exitCode = code;
    }
    return;
  }

  let running = true;
  while (running) {
    console.log(renderAdminHeader("Qualité & Vérifications (bun verify)"));
    for (const [index, item] of VERIFY_PROFILES.entries()) {
      console.log(
        `  ${tui.bold(String(index + 1))}  ${item.label}\n     ${tui.dim(item.description)}`
      );
    }
    console.log(`  ${tui.dim("0")}  Retour`);

    const raw = (await rl.question("\nVerify › ")).trim().toLowerCase();
    if (isBackOrCancel(raw) || raw === "0") {
      running = false;
      continue;
    }
    const idx = Number.parseInt(raw, 10);
    const chosen =
      Number.isInteger(idx) && idx >= 1 && idx <= VERIFY_PROFILES.length
        ? VERIFY_PROFILES[idx - 1].profile
        : resolveVerifyProfile(raw);

    if (!chosen) {
      console.log(tui.warn(`Choix invalide : « ${raw} ».`));
      continue;
    }

    executeProfile(chosen, false);
    await waitEnter(rl);
  }
}

function readGitSafe(args: string[]): string {
  const res = spawnSync("git", args, {
    cwd: ROOT_DIR,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return res.status === 0 ? res.stdout.trim() : "";
}

/**
 * Diagnostic rapide du dépôt et de l'environnement (aucune valeur secrète
 * n'est jamais affichée, uniquement présence / absence).
 */
export async function runDiagnosticManager(
  rl?: readline.Interface
): Promise<void> {
  const branch =
    readGitSafe(["rev-parse", "--abbrev-ref", "HEAD"]) || "inconnu";
  const shortSha = readGitSafe(["rev-parse", "--short", "HEAD"]) || "—";
  const dirtyLines = readGitSafe(["status", "--porcelain"])
    .split("\n")
    .filter(Boolean);
  const freeMb = Math.round(os.freemem() / (1024 * 1024));
  const totalMb = Math.round(os.totalmem() / (1024 * 1024));

  const envChecks: Array<{ key: string; label: string; required?: boolean }> = [
    {
      key: "DATABASE_URL",
      label: "Base de données principale",
      required: true,
    },
    { key: "MAI_JWT_SECRET", label: "Signature JWT sessions", required: true },
    { key: "MCP_ENCRYPTION_KEY", label: "Coffre de secrets (MCP / OAuth)" },
    { key: "OPENROUTER_API_KEY", label: "Clé passerelle modèles IA" },
    { key: "REDIS_URL", label: "Cache / révocation distribuée" },
  ];

  console.log(renderAdminHeader("Diagnostic rapide du dépôt & environnement"));
  console.log(`  ${tui.bold("Branche Git")}     : ${branch} (${shortSha})`);
  console.log(
    `  ${tui.bold("Arbre local")}     : ${
      dirtyLines.length === 0
        ? tui.ok("propre")
        : tui.warn(`${dirtyLines.length} fichier(s) modifié(s) ou non suivi(s)`)
    }`
  );
  console.log(
    `  ${tui.bold("Mémoire libre")}   : ${freeMb} Mo / ${totalMb} Mo (${
      freeMb < 2048
        ? tui.warn("sous 2 Go — privilégier contrôles ciblés")
        : tui.ok("OK")
    })`
  );
  console.log(
    `  ${tui.bold("Runtime")}         : Node ${process.version} (${os.platform()} ${os.arch()})`
  );
  console.log(
    `\n  ${tui.bold("Variables d'environnement (présence uniquement)")} :`
  );
  for (const item of envChecks) {
    const present = Boolean(
      process.env[item.key]?.trim() ||
        (item.key === "DATABASE_URL" && process.env.POSTGRES_URL?.trim())
    );
    const badge = present
      ? tui.ok("✓ configurée")
      : item.required
        ? tui.err("✗ absente")
        : tui.dim("○ non définie");
    console.log(`    ${item.key.padEnd(22)} ${badge}  ${tui.dim(item.label)}`);
  }

  if (rl) {
    await waitEnter(rl);
  }
}
