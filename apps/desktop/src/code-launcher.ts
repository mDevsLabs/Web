// Lance mAICLI (apps/code) avec un jeton de session mAI vérifié transmis hors des logs et arguments.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { app } from "electron";

export const DEFAULT_MAI_CODE_API_BASE = "https://mai-officiel.vercel.app/api/code";

const HANDOFF_MAX_AGE_MS = 120_000;
const THIRD_PARTY_ENV_KEYS = [
  "OPENAI_API_KEY",
  "OPENAI_ORG_ID",
  "ANTHROPIC_API_KEY",
  "OPENROUTER_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "GROQ_API_KEY",
  "MISTRAL_API_KEY",
  "COHERE_API_KEY",
  "TOGETHER_API_KEY",
  "DEEPSEEK_API_KEY",
  "XAI_API_KEY",
  "PERPLEXITY_API_KEY",
  "FIREWORKS_API_KEY",
  "OPENCODE_API_KEY",
  "OPENCODE_CONFIG",
  "OPENCODE_CONFIG_DIR",
  "OPENCODE_SERVER_PASSWORD",
  "ELECTRON_RUN_AS_NODE",
] as const;

export interface CodeVersionInfo {
  builtAt?: string;
  upstreamTag?: string;
  upstreamCommit?: string;
  version: string;
}

export interface LaunchCodeOptions {
  sessionToken: string;
  workspacePath?: string;
}

export interface LaunchCodeResult {
  error?: string;
  success: boolean;
}

export function resolveCodeApiBase(
  env: Record<string, string | undefined> = process.env
): string {
  const raw =
    env.MAI_CODE_API_BASE?.trim() ||
    env.MAI_API_BASE?.trim() ||
    env.MAI_API_URL?.trim() ||
    DEFAULT_MAI_CODE_API_BASE;
  return raw.replace(/\/+$/, "");
}

export function sanitizeCodeChildEnv(
  source: Record<string, string | undefined>
): Record<string, string | undefined> {
  const cleaned: Record<string, string | undefined> = { ...source };
  for (const key of THIRD_PARTY_ENV_KEYS) {
    delete cleaned[key];
  }
  return cleaned;
}

export function resolveCodeExecutableCandidates(
  root: string,
  platform: NodeJS.Platform = process.platform
): string[] {
  if (platform === "darwin") {
    return [
      path.join(root, "mAICLI.app", "Contents", "MacOS", "mAICLI"),
      path.join(root, "mAICLI Dev.app", "Contents", "MacOS", "mAICLI Dev"),
      path.join(root, "mAI Code.app", "Contents", "MacOS", "mAI Code"),
      path.join(root, "mAI Code Dev.app", "Contents", "MacOS", "mAI Code Dev"),
    ];
  }
  if (platform === "win32") {
    return [
      path.join(root, "mAICLI.exe"),
      path.join(root, "mAICLI Dev.exe"),
      path.join(root, "mAI Code.exe"),
      path.join(root, "mAI Code Dev.exe"),
    ];
  }
  return [
    path.join(root, "app.mai.officiel.code"),
    path.join(root, "maicli"),
    path.join(root, "mai-code"),
    path.join(root, "app.mai.officiel.code.dev"),
  ];
}

export function resolveCodePayloadRoot(): string | null {
  if (app.isPackaged) {
    if (!process.resourcesPath) return null;
    return path.join(process.resourcesPath, "code");
  }
  const devRoot = path.resolve(app.getAppPath(), `build/code-${process.arch}`);
  return fs.existsSync(devRoot) ? devRoot : null;
}

export function resolveCodeExecutable(): string | null {
  const root = resolveCodePayloadRoot();
  if (!root || !fs.existsSync(root)) return null;
  for (const candidate of resolveCodeExecutableCandidates(root)) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export function readEmbeddedCodeVersion(): CodeVersionInfo | null {
  const root = resolveCodePayloadRoot();
  if (!root) return null;
  const versionFile = path.join(root, "code-version.json");
  if (!fs.existsSync(versionFile)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(versionFile, "utf8")) as CodeVersionInfo;
    return typeof parsed?.version === "string" && parsed.version.trim() ? parsed : null;
  } catch {
    return null;
  }
}

export function codeVersionError(): string | null {
  const embedded = readEmbeddedCodeVersion();
  const desktopVersion = app.getVersion();
  if (!embedded) {
    return app.isPackaged
      ? "L'application mAICLI embarquée est incomplète ou non initialisée."
      : "mAICLI n'est pas encore préparé (exécutez « pnpm --dir apps/desktop run prepare:code »).";
  }
  if (embedded.version !== desktopVersion) {
    return `Version de mAICLI incohérente (${embedded.version} vs ${desktopVersion}). Recompilez le paquet bureau.`;
  }
  return null;
}

function isTokenUsable(token: string): boolean {
  const parts = token.trim().split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as {
      exp?: unknown;
      sub?: unknown;
      email?: unknown;
      username?: unknown;
    };
    const hasIdentity =
      (typeof payload.sub === "string" && payload.sub.length > 0) ||
      (typeof payload.email === "string" && payload.email.length > 0) ||
      (typeof payload.username === "string" && payload.username.length > 0);
    if (!hasIdentity) return false;
    if (typeof payload.exp === "number" && payload.exp * 1000 <= Date.now()) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function writeHandoffTokenFile(token: string): string {
  const filePath = path.join(
    os.tmpdir(),
    `mai-code-handoff-${process.pid}-${crypto.randomUUID()}.token`
  );
  fs.writeFileSync(filePath, token, { encoding: "utf8", mode: 0o600 });
  const timer = setTimeout(() => {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // Déjà consommé ou supprimé
    }
  }, HANDOFF_MAX_AGE_MS);
  timer.unref();
  return filePath;
}

export async function launchCode(opts: LaunchCodeOptions): Promise<LaunchCodeResult> {
  if (!opts.sessionToken || !isTokenUsable(opts.sessionToken)) {
    return {
      success: false,
      error: "Connectez-vous à votre compte mAI avant d'ouvrir mAICLI.",
    };
  }

  const versionIssue = codeVersionError();
  if (versionIssue) {
    return { success: false, error: versionIssue };
  }

  const executable = resolveCodeExecutable();
  if (!executable) {
    return {
      success: false,
      error: "Binaire mAICLI introuvable dans cette installation de mAI Desktop.",
    };
  }

  let tokenFile: string | undefined;
  try {
    tokenFile = writeHandoffTokenFile(opts.sessionToken);
    const args: string[] = [`--mai-session-token-file=${tokenFile}`];
    if (opts.workspacePath && opts.workspacePath.trim()) {
      args.push(`--workspace=${path.resolve(opts.workspacePath.trim())}`);
    }

    const env = {
      ...sanitizeCodeChildEnv(process.env),
      MAI_CODE_EMBEDDED: "1",
      MAI_CODE_API_BASE: resolveCodeApiBase(process.env),
      MAI_API_BASE: resolveCodeApiBase(process.env),
      MAI_SESSION_TOKEN: opts.sessionToken,
    };

    const child = spawn(executable, args, {
      detached: true,
      env,
      stdio: "ignore",
    });
    child.on("error", () => {
      if (tokenFile) {
        try {
          fs.unlinkSync(tokenFile);
        } catch {
          // ignore
        }
      }
    });
    child.unref();
    return { success: true };
  } catch (error) {
    if (tokenFile) {
      try {
        fs.unlinkSync(tokenFile);
      } catch {
        // ignore
      }
    }
    return {
      success: false,
      error:
        error instanceof Error && error.message
          ? error.message
          : "Impossible de démarrer mAICLI.",
    };
  }
}
