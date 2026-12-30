// Utilitaires d'environnement pour mAI CLI (`mai`) exécuté depuis mAI Desktop.
export const DEFAULT_MAI_CODE_API_BASE = "https://mai-officiel.vercel.app/api/code";

const ALLOWED_API_HOSTS = new Set(["mai-officiel.vercel.app"]);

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
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
  "AZURE_OPENAI_API_KEY",
  "OPENCODE_API_KEY",
  "OPENCODE_CONFIG",
  "OPENCODE_CONFIG_DIR",
  "OPENCODE_SERVER_PASSWORD",
  "ELECTRON_RUN_AS_NODE",
] as const;

/**
 * SEC-21 : validation stricte (HTTPS obligatoire + allowlist d'hôtes ;
 * loopback autorisé uniquement en mode dev explicite non packagé).
 */
export function resolveCodeApiBase(
  env: Record<string, string | undefined> = process.env
): string {
  const candidate = (env.MAI_CODE_API_BASE?.trim() || env.MAI_API_BASE?.trim() || "").replace(/\/+$/, "");
  if (!candidate) return DEFAULT_MAI_CODE_API_BASE;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return DEFAULT_MAI_CODE_API_BASE;
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return DEFAULT_MAI_CODE_API_BASE;
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  const isDevUnpackaged = env.NODE_ENV === "development" || env.MAI_CODE_LOCAL === "1";
  if (isLoopback) {
    if (!isDevUnpackaged) return DEFAULT_MAI_CODE_API_BASE;
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return DEFAULT_MAI_CODE_API_BASE;
    return candidate;
  }
  if (parsed.protocol !== "https:") return DEFAULT_MAI_CODE_API_BASE;
  if (!ALLOWED_API_HOSTS.has(host)) return DEFAULT_MAI_CODE_API_BASE;
  return candidate;
}

export function sanitizeCodeChildEnv(
  source: Record<string, string | undefined>
): Record<string, string | undefined> {
  const cleaned: Record<string, string | undefined> = { ...source };
  for (const key of THIRD_PARTY_ENV_KEYS) {
    delete cleaned[key];
  }
  for (const key of Object.keys(cleaned)) {
    const upper = key.toUpperCase();
    if (
      upper.startsWith("AWS_SECRET_") ||
      upper.startsWith("AZURE_OPENAI_") ||
      upper.startsWith("GOOGLE_CLOUD_") ||
      upper.startsWith("MAI_INTERNAL_SECRET_")
    ) {
      delete cleaned[key];
    }
  }
  return cleaned;
}
