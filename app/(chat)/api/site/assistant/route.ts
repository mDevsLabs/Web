import { createOpenAI } from "@ai-sdk/openai";
import { stepCountIs, streamText, tool } from "ai";
import { z } from "zod";
import { getInternalModelId } from "@/lib/ai/internal-models";
import { getClientIp } from "@/lib/net/client-ip";
import {
  createThinkSplitter,
  stripThinkTags,
} from "@/lib/search/summary-stream";
import {
  buildSiteAssistantSystemPrompt,
  getSiteDocsSummary,
  getSiteDownloadsSummary,
  getSiteModelsSummary,
  getSiteNewsSummary,
  getSitePricingSummary,
  readSitePageContent,
  searchSiteEntries,
} from "@/lib/site/assistant-context";
import { getSupportStatus } from "@/lib/site/support-status";

export const maxDuration = 60;

/**
 * mAI Assistant public sur `/site`.
 *
 * - 100 % temporaire : aucune lecture ni écriture en base de données de chat.
 * - Appelle exclusivement l'API OpenRouter avec l'identifiant `site_assistant`
 *   configuré en base (`InternalModelConfig`).
 * - Limite anti-abus : 30 requêtes par minute et par adresse IP.
 * - Réflexion strictement masquée : aucun texte de raisonnement n'est envoyé ;
 *   seuls des statuts d'action lisibles (`Réflexion…`, `Lecture de la page…`)
 *   transitent dans le flux SSE.
 */

const SITE_ASSISTANT_OVERLOAD_ERROR =
  "Nos serveurs sont actuellement surchargés.";

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_PER_IP = 30;
const ipBuckets = new Map<string, number[]>();

function checkIpRateLimit(ip: string): boolean {
  const now = Date.now();
  const key = ip || "unknown";
  const previous = ipBuckets.get(key) ?? [];
  const recent = previous.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX_PER_IP) {
    ipBuckets.set(key, recent);
    return false;
  }
  recent.push(now);
  ipBuckets.set(key, recent);
  if (ipBuckets.size > 5000) {
    for (const [entryKey, timestamps] of ipBuckets) {
      if (timestamps.every((ts) => now - ts >= RATE_LIMIT_WINDOW_MS)) {
        ipBuckets.delete(entryKey);
      }
    }
  }
  return true;
}

const requestSchema = z.object({
  currentPath: z.string().max(180).optional(),
  messages: z
    .array(
      z.object({
        content: z.string().min(1).max(4000),
        role: z.enum(["user", "assistant"]),
      })
    )
    .min(1)
    .max(24),
});

type AssistantSseEvent =
  | {
      id: string;
      kind:
        | "docs"
        | "downloads"
        | "models"
        | "news"
        | "pricing"
        | "reading_page"
        | "searching"
        | "status"
        | "thinking";
      label: string;
      status: "done" | "running";
      type: "action";
    }
  | { delta: string; type: "text-delta" }
  | { message: string; type: "error" }
  | { type: "done" };

function encodeEvent(event: AssistantSseEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export async function POST(request: Request) {
  const clientIp = getClientIp(request.headers);
  if (!checkIpRateLimit(clientIp)) {
    return Response.json(
      {
        error:
          "Trop de requêtes envoyées. Patientez quelques secondes avant de réessayer.",
      },
      { status: 429 }
    );
  }

  let parsed: z.infer<typeof requestSchema>;
  try {
    parsed = requestSchema.parse(await request.json());
  } catch {
    return Response.json(
      { error: "Requête invalide pour mAI Assistant." },
      { status: 400 }
    );
  }

  const lastMessage = parsed.messages.at(-1);
  if (lastMessage?.role !== "user") {
    return Response.json(
      { error: "Le dernier message doit provenir de l'utilisateur." },
      { status: 400 }
    );
  }

  const openrouterApiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!openrouterApiKey) {
    return Response.json(
      { error: SITE_ASSISTANT_OVERLOAD_ERROR },
      { status: 503 }
    );
  }

  const modelId = await getInternalModelId("site_assistant");
  const openrouter = createOpenAI({
    apiKey: openrouterApiKey,
    baseURL: "https://openrouter.ai/api/v1",
    headers: {
      "HTTP-Referer": "https://mai.mdevslabs.com",
      "X-Title": "mAI Assistant",
    },
  });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: AssistantSseEvent) => {
        try {
          controller.enqueue(encoder.encode(encodeEvent(event)));
        } catch {
          // Flux fermé côté client.
        }
      };

      let thinkingStarted = false;
      let thinkingClosed = false;
      const closeThinking = () => {
        if (thinkingStarted && !thinkingClosed) {
          thinkingClosed = true;
          send({
            id: "thinking",
            kind: "thinking",
            label: "Réflexion",
            status: "done",
            type: "action",
          });
        }
      };

      const startThinking = () => {
        if (!thinkingStarted) {
          thinkingStarted = true;
          send({
            id: "thinking",
            kind: "thinking",
            label: "Réflexion",
            status: "running",
            type: "action",
          });
        }
      };

      let actionSeq = 0;
      const runTrackedAction = async <T>(
        kind: Exclude<
          Extract<AssistantSseEvent, { type: "action" }>["kind"],
          "thinking"
        >,
        label: string,
        fn: () => Promise<T> | T
      ): Promise<T> => {
        actionSeq += 1;
        const id = `act-${actionSeq}`;
        send({ id, kind, label, status: "running", type: "action" });
        try {
          return await fn();
        } finally {
          send({ id, kind, label, status: "done", type: "action" });
        }
      };

      const tools = {
        consulter_actualites: tool({
          description:
            "Liste les actualités et annonces récentes de mAI (filtrage optionnel par mot-clé).",
          execute: async ({ query }) =>
            runTrackedAction("news", "Lecture des actualités", () =>
              getSiteNewsSummary(query, 12)
            ),
          inputSchema: z.object({
            query: z.string().max(120).optional(),
          }),
        }),
        consulter_docs: tool({
          description:
            "Recherche dans la documentation publique de mAI et renvoie les sections pertinentes.",
          execute: async ({ query }) =>
            runTrackedAction("docs", "Lecture de la documentation", () =>
              getSiteDocsSummary(query, 12)
            ),
          inputSchema: z.object({
            query: z.string().max(120).optional(),
          }),
        }),
        consulter_modeles: tool({
          description:
            "Consulte le catalogue des modèles publics présentés sur /site/models.",
          execute: async ({ query }) =>
            runTrackedAction("models", "Consultation des modèles", () =>
              getSiteModelsSummary(query)
            ),
          inputSchema: z.object({
            query: z.string().max(120).optional(),
          }),
        }),
        consulter_statut: tool({
          description: "Vérifie le statut actuel des services mAI.",
          execute: async () =>
            runTrackedAction("status", "Vérification du statut", async () => {
              const status = await getSupportStatus().catch(() => null);
              return status
                ? {
                    name: status.page.name,
                    services: status.services.map((s) => ({
                      name: s.name,
                      status: s.status,
                    })),
                    status: status.page.status,
                    updatedAt: status.updatedAt,
                  }
                : { status: "UNKNOWN" };
            }),
          inputSchema: z.object({}),
        }),
        consulter_tarifs: tool({
          description:
            "Consulte le détail exact des forfaits Free, Plus, Pro et Max (prix et quotas).",
          execute: async () =>
            runTrackedAction("pricing", "Consultation des tarifs", () =>
              getSitePricingSummary()
            ),
          inputSchema: z.object({}),
        }),
        consulter_telechargements: tool({
          description:
            "Consulte les versions et plateformes disponibles pour mAI Desktop.",
          execute: async () =>
            runTrackedAction("downloads", "Lecture des téléchargements", () =>
              getSiteDownloadsSummary()
            ),
          inputSchema: z.object({}),
        }),
        lire_page_site: tool({
          description:
            "Lit le contenu structuré d'une page précise du site (ex. /site/pricing, /site/news/<slug>, /site/docs, /site/models, /site/downloads, /site/support, /site/changelog).",
          execute: async ({ path }) =>
            runTrackedAction("reading_page", `Lecture de la page ${path}`, () =>
              readSitePageContent(path)
            ),
          inputSchema: z.object({
            path: z.string().min(1).max(200),
          }),
        }),
        rechercher_site: tool({
          description:
            "Recherche un mot-clé dans l'index global du site (pages, docs, actualités, modèles, notes de version).",
          execute: async ({ query }) =>
            runTrackedAction(
              "searching",
              `Recherche de « ${query.slice(0, 40)} »`,
              () => searchSiteEntries(query, 10)
            ),
          inputSchema: z.object({
            query: z.string().min(1).max(120),
          }),
        }),
      };

      const splitter = createThinkSplitter();
      let hasText = false;
      let streamFailed = false;
      try {
        startThinking();
        const result = streamText({
          abortSignal: request.signal,
          messages: parsed.messages.map((m) => ({
            content: m.content,
            role: m.role,
          })),
          model: openrouter.chat(modelId),
          stopWhen: stepCountIs(5),
          system: buildSiteAssistantSystemPrompt(parsed.currentPath),
          tools,
        });

        for await (const part of result.fullStream) {
          if (part.type === "error") {
            streamFailed = true;
            break;
          }
          if (part.type === "reasoning-delta") {
            // La réflexion reste strictement masquée : seul le statut est affiché.
            startThinking();
          } else if (part.type === "text-delta" && part.text) {
            const pieces = splitter.push(part.text);
            for (const piece of pieces) {
              if (piece.kind === "reasoning") {
                startThinking();
                continue;
              }
              const clean = stripThinkTags(piece.delta);
              if (clean) {
                hasText = true;
                closeThinking();
                send({ delta: clean, type: "text-delta" });
              }
            }
          }
        }

        if (!streamFailed) {
          for (const piece of splitter.flush()) {
            if (piece.kind === "text") {
              const clean = stripThinkTags(piece.delta);
              if (clean) {
                hasText = true;
                closeThinking();
                send({ delta: clean, type: "text-delta" });
              }
            }
          }
        }

        closeThinking();
        if (streamFailed || !hasText) {
          send({
            message: SITE_ASSISTANT_OVERLOAD_ERROR,
            type: "error",
          });
        } else {
          send({ type: "done" });
        }
      } catch {
        closeThinking();
        send({
          message: SITE_ASSISTANT_OVERLOAD_ERROR,
          type: "error",
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream; charset=utf-8",
    },
  });
}
