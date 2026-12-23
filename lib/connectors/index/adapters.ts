import "server-only";

import type { ConnectorIndexAdapter } from "./types";

/**
 * Registre paresseux des adaptateurs d'indexation par connecteur.
 * Utilise des imports dynamiques pour garder le démarrage léger.
 */
export async function getConnectorIndexAdapter(
  provider: string
): Promise<ConnectorIndexAdapter | null> {
  switch (provider) {
    case "canva":
      return (await import("@/lib/connectors/canva/index-adapter"))
        .canvaIndexAdapter;
    case "cloudflare":
      return (await import("@/lib/connectors/cloudflare/index-adapter"))
        .cloudflareIndexAdapter;
    case "discord":
      return (await import("@/lib/connectors/discord/index-adapter"))
        .discordIndexAdapter;
    case "github":
      return (await import("@/lib/connectors/github/index-adapter"))
        .githubIndexAdapter;
    case "google":
      return (await import("@/lib/connectors/google/index-adapter"))
        .googleIndexAdapter;
    case "huggingface":
      return (await import("@/lib/connectors/huggingface/index-adapter"))
        .huggingfaceIndexAdapter;
    case "linear":
      return (await import("@/lib/connectors/linear/index-adapter"))
        .linearIndexAdapter;
    case "notion":
      return (await import("@/lib/connectors/notion/index-adapter"))
        .notionIndexAdapter;
    case "supabase":
      return (await import("@/lib/connectors/supabase/index-adapter"))
        .supabaseIndexAdapter;
    case "todoist":
      return (await import("@/lib/connectors/todoist/index-adapter"))
        .todoistIndexAdapter;
    case "vercel":
      return (await import("@/lib/connectors/vercel/index-adapter"))
        .vercelIndexAdapter;
    default:
      return null;
  }
}
