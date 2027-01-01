#!/usr/bin/env node

/**
 * Pipeline de vérification unifiée (`pnpm verify`) alignée sur les contrôles
 * exécutés par `.github/workflows/build.yml`.
 *
 * Exécute strictement en séquence (jamais deux commandes lourdes en parallèle)
 * avec un plafond mémoire de 2,5 Go :
 *  1. Biome (racine, apps/code)
 *  2. Typecheck (racine, apps/desktop, apps/code/packages/* bun check + tsc)
 *  3. Tests (Vitest racine --maxWorkers=3, sélection CI apps/code)
 *  4. Build (Vibe uniquement — jamais `next build` en local)
 *
 * Plafond mémoire 2,5 Go (2560 Mo) :
 *  - Linux   : `flock` + `systemd-run --user --scope -p MemoryMax=2560M -p MemorySwapMax=0`
 *              (repli automatique sur `NODE_OPTIONS=--max-old-space-size=2048` sans systemd)
 *  - Windows : `node scripts/run-with-memory-limit.mjs 2560 ...` (Job Object Win32)
 *  - macOS   : `NODE_OPTIONS=--max-old-space-size=2048` + parallélisme réduit à 1
 *
 * Les exécutables Go (TypeScript 7 `tsc`, `esbuild`) ignorent `NODE_OPTIONS` :
 * on borne leur tas avec `GOMEMLIMIT`, `GOGC` et `GOMAXPROCS`, et le typecheck
 * racine tourne en `--singleThreaded` pour éviter les 4 checkers parallèles.
 */

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

const MEMORY_LIMIT_MB = 2560;
const SYSTEMD_MEMORY_MAX = `${MEMORY_LIMIT_MB}M`;
const NODE_HEAP_LIMIT_MB = 2048;
const GO_MEM_LIMIT = "2048MiB";
const GO_GC = "50";
const GO_MAX_PROCS = "2";
const LOCK_FILE = "/tmp/mai-heavy.lock";

const BUN_BIN = process.platform === "win32" ? "bun.exe" : "bun";
const PNPM_BIN = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const NODE_BIN = process.execPath;

function probeCommand(cmd, args) {
  const res = spawnSync(cmd, args, { stdio: "ignore" });
  return res.status === 0;
}

const HAS_SYSTEMD_USER =
  process.platform === "linux" &&
  probeCommand("systemd-run", ["--user", "--scope", "--quiet", "true"]);
const HAS_FLOCK =
  process.platform === "linux" && probeCommand("flock", ["--version"]);

function buildChildEnv() {
  const existingNodeOptions = process.env.NODE_OPTIONS?.trim() ?? "";
  const heapFlag = `--max-old-space-size=${NODE_HEAP_LIMIT_MB}`;
  const nodeOptions = existingNodeOptions.includes("--max-old-space-size")
    ? existingNodeOptions
    : [existingNodeOptions, heapFlag].filter(Boolean).join(" ");

  return {
    ...process.env,
    GOGC: process.env.GOGC || GO_GC,
    GOMAXPROCS: process.env.GOMAXPROCS || GO_MAX_PROCS,
    GOMEMLIMIT: process.env.GOMEMLIMIT || GO_MEM_LIMIT,
    NODE_OPTIONS: nodeOptions,
    TURBO_TASKS_AVAILABLE_PARALLELISM:
      process.env.TURBO_TASKS_AVAILABLE_PARALLELISM || "1",
  };
}

/**
 * Enveloppe une commande avec la contrainte matérielle de 2,5 Go selon l'OS.
 */
function wrapWithMemoryLimit(cmd, args) {
  if (process.platform === "win32") {
    return {
      args: [
        path.join(ROOT_DIR, "scripts", "run-with-memory-limit.mjs"),
        String(MEMORY_LIMIT_MB),
        cmd,
        ...args,
      ],
      cmd: NODE_BIN,
    };
  }

  if (process.platform === "linux" && HAS_SYSTEMD_USER) {
    const systemdArgs = [
      "--user",
      "--scope",
      "--quiet",
      "-p",
      `MemoryMax=${SYSTEMD_MEMORY_MAX}`,
      "-p",
      "MemorySwapMax=0",
      "--",
      cmd,
      ...args,
    ];
    if (HAS_FLOCK) {
      return {
        args: ["-w", "600", LOCK_FILE, "systemd-run", ...systemdArgs],
        cmd: "flock",
      };
    }
    return {
      args: systemdArgs,
      cmd: "systemd-run",
    };
  }

  if (process.platform === "linux" && HAS_FLOCK) {
    return {
      args: ["-w", "600", LOCK_FILE, cmd, ...args],
      cmd: "flock",
    };
  }

  return { args, cmd };
}

/** @type {Array<{ label: string; cmd: string; args: string[]; cwd?: string }>} */
const STEPS = [
  // 1. Lint & Format (aligné sur build.yml : quality + code-check)
  {
    args: ["run", "check"],
    cmd: PNPM_BIN,
    label: "Biome / Ultracite (racine)",
  },
  {
    args: ["--dir", "apps/code", "run", "check"],
    cmd: PNPM_BIN,
    label: "Biome (apps/code)",
  },

  // 2. Typecheck (aligné sur build.yml : quality, desktop `tsc`, code-check)
  {
    args: [
      path.join(ROOT_DIR, "node_modules/typescript/bin/tsc"),
      "--noEmit",
      "--singleThreaded",
    ],
    cmd: NODE_BIN,
    label: "Typecheck (mAI Web Next.js)",
  },
  {
    args: ["--dir", "apps/desktop", "run", "typecheck"],
    cmd: PNPM_BIN,
    label: "Typecheck (apps/desktop)",
  },
  {
    args: [
      "--filter",
      "./apps/code/packages/*",
      "--workspace-concurrency=1",
      "--if-present",
      "run",
      "typecheck",
    ],
    cmd: PNPM_BIN,
    label: "Typecheck bun (apps/code/packages/*)",
  },
  {
    args: [
      "--filter",
      "./apps/code/packages/*",
      "--workspace-concurrency=1",
      "--if-present",
      "run",
      "typecheck:tsc",
    ],
    cmd: PNPM_BIN,
    label: "Typecheck tsc (apps/code/packages/*)",
  },

  // 3. Tests unitaires (aligné sur build.yml : quality + code-check)
  {
    args: [
      path.join(ROOT_DIR, "node_modules/vitest/vitest.mjs"),
      "run",
      "--maxWorkers=3",
    ],
    cmd: NODE_BIN,
    label: "Tests unitaires Vitest (racine)",
  },
  {
    args: ["test"],
    cmd: BUN_BIN,
    cwd: path.join(ROOT_DIR, "apps/code/packages/auth"),
    label: "Tests (apps/code/packages/auth)",
  },
  {
    args: ["run", "test"],
    cmd: BUN_BIN,
    cwd: path.join(ROOT_DIR, "apps/code/packages/ai"),
    label: "Tests (apps/code/packages/ai)",
  },
  {
    args: [
      "run",
      "script/test.ts",
      "test/plugin/provider-mai.test.ts",
      "test/tool-mai.test.ts",
    ],
    cmd: BUN_BIN,
    cwd: path.join(ROOT_DIR, "apps/code/packages/core"),
    label: "Tests ciblés (apps/code/packages/core)",
  },
  {
    args: ["test", "test/mai-auth-routes.test.ts"],
    cmd: BUN_BIN,
    cwd: path.join(ROOT_DIR, "apps/code/packages/server"),
    label: "Tests ciblés (apps/code/packages/server)",
  },
  // Englobe aussi les 5 fichiers ciblés de build.yml (job code-check).
  {
    args: ["run", "test"],
    cmd: BUN_BIN,
    cwd: path.join(ROOT_DIR, "apps/code/packages/cli"),
    label: "Tests (apps/code/packages/cli)",
  },
  {
    args: [
      "test",
      "test/cli/tui/dialog-integration.test.tsx",
      "test/feature-plugins/sidebar-footer.test.tsx",
      "test/util/tool-display.test.ts",
      "test/util/presentation.test.ts",
    ],
    cmd: BUN_BIN,
    cwd: path.join(ROOT_DIR, "apps/code/packages/tui"),
    label: "Tests ciblés (apps/code/packages/tui)",
  },
  {
    args: ["run", "test"],
    cmd: BUN_BIN,
    cwd: path.join(ROOT_DIR, "apps/code/packages/ui"),
    label: "Tests (apps/code/packages/ui)",
  },

  // 4. Build (Vibe uniquement — jamais de next build en local)
  {
    args: ["--dir", "apps/vibe", "run", "build"],
    cmd: PNPM_BIN,
    label: "Build Vite + tsc (apps/vibe)",
  },
];

const env = buildChildEnv();
const modeLabel =
  process.platform === "win32"
    ? "Job Object Windows (2,5 Go)"
    : HAS_SYSTEMD_USER
      ? `systemd-run cgroup (MemoryMax=${SYSTEMD_MEMORY_MAX}, MemorySwapMax=0)`
      : `NODE_OPTIONS (--max-old-space-size=${NODE_HEAP_LIMIT_MB}) / GOMEMLIMIT=${GO_MEM_LIMIT}`;

console.log(
  `\n▸ mAI verify — ${STEPS.length} étapes séquentielles · Plafond RAM : 2,5 Go [${modeLabel}]\n`
);

const totalStart = Date.now();

for (let i = 0; i < STEPS.length; i += 1) {
  const step = STEPS[i];
  const prefix = `[${i + 1}/${STEPS.length}]`;
  console.log(`\n── ${prefix} ${step.label} ──`);

  const wrapped = wrapWithMemoryLimit(step.cmd, step.args);
  const start = Date.now();
  const result = spawnSync(wrapped.cmd, wrapped.args, {
    cwd: step.cwd ?? ROOT_DIR,
    env,
    stdio: "inherit",
  });
  const elapsedSec = ((Date.now() - start) / 1000).toFixed(1);

  if (result.error) {
    console.error(
      `\n✗ ${prefix} ${step.label} — impossible de lancer la commande : ${result.error.message}`
    );
    process.exit(1);
  }

  const exitCode = result.status ?? (result.signal ? 128 : 1);
  if (exitCode !== 0) {
    if (exitCode === 137 || result.signal === "SIGKILL") {
      console.error(
        `\n✗ ${prefix} ${step.label} interrompue par dépassement du plafond 2,5 Go (code 137) après ${elapsedSec} s.`
      );
      process.exit(137);
    }
    console.error(
      `\n✗ ${prefix} ${step.label} a échoué (code ${exitCode}) après ${elapsedSec} s.`
    );
    process.exit(exitCode);
  }

  console.log(`✓ ${prefix} ${step.label} (${elapsedSec} s)`);
}

const totalSec = ((Date.now() - totalStart) / 1000).toFixed(1);
console.log(`\n✓ Toutes les vérifications ont réussi en ${totalSec} s.\n`);
