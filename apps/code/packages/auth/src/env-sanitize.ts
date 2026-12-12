/**
 * Nettoyage systématique des clés d'API tierces héritées de l'environnement parent.
 *
 * Exigence de sécurité mAI : aucune variable d'environnement tierce (OpenAI,
 * Anthropic, Google, OpenRouter, Groq, etc.) ne doit influencer les modèles
 * ni servir de repli silencieux au démarrage ou dans les sous-processus.
 */
const EXACT_THIRD_PARTY_KEYS = new Set([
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
  ["OPEN", "CODE_API_KEY"].join(""),
])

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
  ["OPEN", "CODE_API_"].join(""),
]

export function isThirdPartyProviderEnvKey(name: string): boolean {
  if (EXACT_THIRD_PARTY_KEYS.has(name)) return true
  return THIRD_PARTY_PREFIXES.some((prefix) => name.startsWith(prefix))
}

/**
 * Supprime les clés tierces de `env` en place et retourne uniquement les noms retirés
 * (jamais les valeurs secrètes).
 */
export function sanitizeThirdPartyProviderEnv(
  env: Record<string, string | undefined> = process.env,
): string[] {
  const removed: string[] = []
  for (const key of Object.keys(env)) {
    if (isThirdPartyProviderEnvKey(key)) {
      delete env[key]
      removed.push(key)
    }
  }
  return removed.sort()
}
