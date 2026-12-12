#!/usr/bin/env node
"use strict";

// Lanceur portable du CLI `mai`.
// Supprime toute clé API fournisseur tierce héritée du shell avant d'exécuter le
// binaire natif compilé (embarqué dans mAI Desktop / package dist) ou les sources
// Bun du monorepo en développement.

const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const THIRD_PARTY_EXACT_KEYS = new Set([
  "HF_TOKEN",
  "HUGGING_FACE_HUB_TOKEN",
  "AI_GATEWAY_API_KEY",
  "LITELLM_API_KEY",
  "REPLICATE_API_TOKEN",
  "TOGETHER_API_KEY",
  "FIREWORKS_API_KEY",
  "PERPLEXITY_API_KEY",
  "CEREBRAS_API_KEY",
  "DEEPINFRA_API_KEY",
  "COHERE_API_KEY",
  "GROQ_API_KEY",
  "MISTRAL_API_KEY",
  "DEEPSEEK_API_KEY",
  "XAI_API_KEY",
  "VENICE_API_KEY",
  "MOONSHOT_API_KEY",
  "MINIMAX_API_KEY",
  "ZHIPU_API_KEY",
  "MAI_CODE_API_KEY",
  "OPENCODE_API_KEY",
]);

const THIRD_PARTY_PREFIXES = [
  "OPENAI_",
  "ANTHROPIC_",
  "GEMINI_",
  "GOOGLE_GENERATIVE_AI_",
  "GOOGLE_VERTEX_",
  "OPENROUTER_",
  "GROQ_",
  "MISTRAL_",
  "XAI_",
  "DEEPSEEK_",
  "COHERE_",
  "TOGETHER_",
  "FIREWORKS_",
  "CEREBRAS_",
  "PERPLEXITY_",
  "HUGGINGFACE_",
  "DEEPINFRA_",
  "AZURE_OPENAI_",
  "CLOUDFLARE_AI_GATEWAY_",
  "CLOUDFLARE_WORKERS_AI_",
  "VERCEL_AI_GATEWAY_",
  "GITLAB_AI_",
  "DATABRICKS_AI_",
  "OPENCODE_API_",
];

function sanitizeChildEnv(sourceEnv) {
  const env = { ...sourceEnv };
  for (const key of Object.keys(env)) {
    if (
      THIRD_PARTY_EXACT_KEYS.has(key) ||
      THIRD_PARTY_PREFIXES.some((prefix) => key.startsWith(prefix))
    ) {
      delete env[key];
    }
  }
  return env;
}

const scriptDir = path.dirname(fs.realpathSync(__filename));
const packageRoot = path.resolve(scriptDir, "..");
const isWin = process.platform === "win32";
const exeName = isWin ? "mai.exe" : "mai";

const explicit = process.env.MAI_CODE_BIN_PATH?.trim();
const localDistBinary = path.join(packageRoot, "dist", "bin", exeName);
const codePackageDir = path.resolve(packageRoot, "../code/packages/cli");
const codeEntrypoint = path.join(codePackageDir, "src", "index.ts");

function findBundledTargetBinary() {
  const distDir = path.join(codePackageDir, "dist");
  if (!fs.existsSync(distDir)) return null;
  const plat = { darwin: "darwin", linux: "linux", win32: "windows" }[os.platform()] || os.platform();
  const arch = os.arch();
  const candidates = [
    path.join(distDir, `cli-${plat}-${arch}`, "bin", exeName),
    path.join(distDir, `cli-${plat}-${arch}-baseline`, "bin", exeName),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function findBunExecutable() {
  const pathEntries = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  const binName = isWin ? "bun.exe" : "bun";
  for (const dir of pathEntries) {
    const candidate = path.join(dir, binName);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function spawnTarget(command, args, cwd) {
  const env = sanitizeChildEnv(process.env);
  const child = childProcess.spawn(command, args, {
    stdio: "inherit",
    env,
    ...(cwd ? { cwd } : {}),
  });

  const signals = isWin
    ? ["SIGINT", "SIGTERM", "SIGHUP"]
    : ["SIGINT", "SIGTERM", "SIGHUP", "SIGUSR1"];
  const handlers = {};
  for (const sig of signals) {
    handlers[sig] = () => {
      try {
        child.kill(sig);
      } catch {}
    };
    process.on(sig, handlers[sig]);
  }

  child.on("error", (error) => {
    console.error(`[mai] Impossible de démarrer la CLI : ${error.message}`);
    process.exit(1);
  });

  child.on("exit", (code, signal) => {
    for (const sig of signals) process.removeListener(sig, handlers[sig]);
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }
    process.exit(typeof code === "number" ? code : 0);
  });
}

if (explicit && fs.existsSync(explicit)) {
  spawnTarget(explicit, process.argv.slice(2));
} else if (fs.existsSync(localDistBinary)) {
  spawnTarget(localDistBinary, process.argv.slice(2));
} else {
  const siblingBuilt = findBundledTargetBinary();
  if (siblingBuilt) {
    spawnTarget(siblingBuilt, process.argv.slice(2));
  } else {
    const bunExe = findBunExecutable();
    if (bunExe && fs.existsSync(codeEntrypoint)) {
      spawnTarget(bunExe, ["run", "--cwd", codePackageDir, codeEntrypoint, ...process.argv.slice(2)]);
    } else {
      console.error(
        [
          "[mai] Binaire natif mAI CLI introuvable.",
          "Exécutez « pnpm --dir apps/cli run build » dans le monorepo ou réinstallez mAI Desktop.",
        ].join("\n"),
      );
      process.exit(1);
    }
  }
}
