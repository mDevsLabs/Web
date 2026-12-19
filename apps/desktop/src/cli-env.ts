// Utilitaires d'environnement pour mAI CLI (`mai`) exécuté depuis mAI Desktop.
export const DEFAULT_MAI_CODE_API_BASE = "https://mai-officiel.vercel.app/api/code";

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
