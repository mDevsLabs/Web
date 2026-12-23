#!/usr/bin/env node

/**
 * Pipeline de vérification unifiée (`pnpm verify`) pour tout le monorepo mAI.
 *
 * Exécute strictement en séquence (jamais deux commandes lourdes en parallèle)
 * avec un plafond mémoire de 2,5 Go :
 *  1. Biome / lint (racine, apps/code, apps/vibe)
 *  2. Typecheck (racine, packages/icons, packages/ui, apps/blackline, apps/vibe,
 *     apps/desktop, apps/mobile, apps/code/packages/*)
 *  3. Tests (Vitest racine --maxWorkers=3, apps/blackline, apps/code/packages/*)
 *  4. Build (Blackline et Vibe uniquement — jamais `next build` en local)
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
  // 1. Lint & Format (Biome / Ultracite / Oxlint)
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
  {
    args: ["--dir", "apps/vibe", "run", "check"],
    cmd: PNPM_BIN,
    label: "Lint Oxlint (apps/vibe)",
  },

  // 2. Typecheck (tous dépôts et applications)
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
    args: ["--dir", "packages/icons", "run", "typecheck"],
    cmd: PNPM_BIN,
    label: "Typecheck (packages/icons)",
  },
  {
    args: ["--dir", "packages/ui", "run", "typecheck"],
    cmd: PNPM_BIN,
    label: "Typecheck (packages/ui)",
  },
  {
    args: ["--dir", "apps/blackline", "run", "typecheck"],
    cmd: PNPM_BIN,
    label: "Typecheck (apps/blackline)",
  },
  {
    args: ["--dir", "apps/vibe", "run", "typecheck"],
    cmd: PNPM_BIN,
    label: "Typecheck (apps/vibe)",
  },
  {
    args: ["--dir", "apps/desktop", "run", "typecheck"],
    cmd: PNPM_BIN,
    label: "Typecheck (apps/desktop)",
  },
  {
    args: ["--dir", "apps/mobile", "run", "typecheck"],
    cmd: PNPM_BIN,
    label: "Typecheck (apps/mobile)",
  },
  {
    args: [
      "--dir",
      "apps/code",
      "--filter",
      "./packages/*",
      "--workspace-concurrency=1",
      "--if-present",
      "run",
      "typecheck",
    ],
    cmd: PNPM_BIN,
    label: "Typecheck (apps/code/packages/*)",
  },

  // 3. Tests unitaires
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
    args: ["--dir", "apps/blackline", "run", "test"],
    cmd: PNPM_BIN,
    label: "Tests (apps/blackline)",
  },
  {
    args: [
      "--dir",
      "apps/code",
      "--filter",
      "./packages/*",
      "--workspace-concurrency=1",
      "--if-present",
      "run",
      "test",
    ],
    cmd: PNPM_BIN,
    label: "Tests (apps/code/packages/*)",
  },

  // 4. Build (Blackline et Vibe uniquement — jamais de next build en local)
  {
    args: ["--dir", "apps/blackline", "run", "build"],
    cmd: PNPM_BIN,
    label: "Build Vite + check-bundle (apps/blackline)",
  },
  {
    args: [path.join(ROOT_DIR, "scripts/build-blackline.mjs")],
    cmd: NODE_BIN,
    label: "Build intégration Blackline (public/blackline)",
  },
  {
    args: [path.join(ROOT_DIR, "scripts/build-blackline-css.mjs")],
    cmd: NODE_BIN,
    label: "Génération CSS Blackline",
  },
  {
    args: ["--dir", "apps/vibe", "run", "build"],
    cmd: PNPM_BIN,
    label: "Build Vite + tsc (apps/vibe)",
  },
  {
    args: [path.join(ROOT_DIR, "scripts/build-vibe-css.mjs")],
    cmd: NODE_BIN,
    label: "Génération CSS Vibe",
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
