#!/usr/bin/env node
/**
 * Lance Next.js en développement tout en assurant la compatibilité avec
 * l'option `--host` (standard dans Vite et d'autres outils d'outillage web).
 *
 * Par défaut, le CLI Next.js ne reconnaît que `-H` et `--hostname`. Ce script
 * intercepte `--host` (avec ou sans argument) et le convertit en `--hostname`
 * avant de déléguer l'exécution au binaire Next.js officiel.
 *
 * Syntaxes gérées :
 *   - `--host` (sans argument) -> `--hostname 0.0.0.0`
 *   - `--host 0.0.0.0` ou `--host <ip>` -> `--hostname <ip>`
 *   - `--host=<ip>` -> `--hostname <ip>`
 */

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
// Node exécute ce module TypeScript par suppression de types (Node >= 22.18) :
// la vérification des permissions `.env` n'a qu'une implémentation, testée par
// `tests/unit/env-permissions.test.ts`.
import { warnOnInsecureEnvFiles } from "../lib/security/env-permissions.ts";

/**
 * Traduit les arguments CLI pour remplacer `--host` par `--hostname`.
 *
 * @param {string[]} rawArgs
 * @returns {string[]}
 */
export function translateArgs(rawArgs) {
  const result = [];
  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (arg === "--host") {
      const nextArg = rawArgs[i + 1];
      if (nextArg !== undefined && !nextArg.startsWith("-")) {
        result.push("--hostname", nextArg);
        i++;
      } else {
        result.push("--hostname", "0.0.0.0");
      }
    } else if (arg.startsWith("--host=")) {
      const value = arg.slice("--host=".length).trim();
      result.push("--hostname", value || "0.0.0.0");
    } else {
      result.push(arg);
    }
  }
  return result;
}

/**
 * Résout l'hôte réel d'écoute et les arguments Next.js pour le lancement dev.
 * S-09 : sans `--host` ni `--hostname`, impose `127.0.0.1` par défaut.
 *
 * @param {string[]} rawArgs
 * @returns {{ boundHost: string; forwardedArgs: string[] }}
 */
export function resolveDevLaunch(rawArgs = []) {
  const forwardedArgs = translateArgs(rawArgs);
  let hasHostname = false;
  let boundHost = "127.0.0.1";
  for (let i = 0; i < forwardedArgs.length; i++) {
    const arg = forwardedArgs[i];
    if (arg === "--hostname" || arg === "-H") {
      hasHostname = true;
      const nextArg = forwardedArgs[i + 1];
      if (nextArg !== undefined && !nextArg.startsWith("-")) {
        boundHost = nextArg;
        i++;
      }
    } else if (arg.startsWith("--hostname=")) {
      hasHostname = true;
      boundHost = arg.slice("--hostname=".length).trim() || "0.0.0.0";
    }
  }
  if (!hasHostname) {
    forwardedArgs.push("--hostname", "127.0.0.1");
  }
  return { boundHost, forwardedArgs };
}

/**
 * Exécute Next.js dev avec les arguments traduits.
 *
 * @param {string[]} rawArgs
 */
export function runDevServer(rawArgs = []) {
  const require = createRequire(import.meta.url);
  const nextBin = require.resolve("next/dist/bin/next");
  const { boundHost, forwardedArgs } = resolveDevLaunch(rawArgs);

  // Secret JWT éphémère partagé entre tous les workers Next.js (proxy, RSC,
  // Server Actions, routes API) en développement local lorsque `MAI_JWT_SECRET`
  // et `JWT_SECRET` ne sont pas définis dans `.env.local`. Ignoré dès que l'une
  // de ces variables existe, et strictement interdit hors `NODE_ENV=development`.
  const devEphemeralJwtSecret =
    process.env.MAI_DEV_EPHEMERAL_JWT_SECRET?.trim() ||
    randomBytes(32).toString("hex");

  const child = spawn(process.execPath, [nextBin, "dev", ...forwardedArgs], {
    env: {
      ...process.env,
      MAI_DEV_BIND_HOST: boundHost,
      MAI_DEV_EPHEMERAL_JWT_SECRET: devEphemeralJwtSecret,
    },
    stdio: "inherit",
  });

  const forwardSignal = (signal) => {
    if (!child.killed) {
      child.kill(signal);
    }
  };

  process.on("SIGINT", () => forwardSignal("SIGINT"));
  process.on("SIGTERM", () => forwardSignal("SIGTERM"));

  child.on("exit", (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
    } else {
      process.exit(code ?? 0);
    }
  });

  return child;
}

const currentFilePath = path
  .normalize(fileURLToPath(import.meta.url))
  .toLowerCase();
const executedFilePath = process.argv[1]
  ? path.normalize(path.resolve(process.argv[1])).toLowerCase()
  : "";

if (currentFilePath === executedFilePath) {
  // Avertissement seulement : un `.env` en 644 est lisible par tous les
  // comptes du poste (DATABASE_URL, MCP_ENCRYPTION_KEY, CRON_SECRET).
  warnOnInsecureEnvFiles(process.cwd());
  runDevServer(process.argv.slice(2));
}
