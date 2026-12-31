import { createOpenAI } from "@ai-sdk/openai";
import { stepCountIs, streamText, tool } from "ai";
import { checkBotId } from "botid/server";
import { z } from "zod";
import { getInternalModelId } from "@/lib/ai/internal-models";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { getClientIp } from "@/lib/net/client-ip";
import { checkKeyedRateLimit } from "@/lib/ratelimit";
import { isCloudflareRuntime, isNetlifyRuntime } from "@/lib/runtime/platform";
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
  "Le service est momentanément indisponible. Réessayez dans un instant.";

/**
 * Chaîne de modèles de secours OpenRouter essayée automatiquement si le modèle
 * principal (`site_assistant`) échoue, expire ou renvoie un flux vide.
 * Uniquement des modèles gratuits : une route publique sans session ne doit
 * pas basculer sur un modèle de secours payant.
 */
const SITE_ASSISTANT_FALLBACK_MODELS: readonly string[] = [
  "google/gemma-4-31b-it:free",
];

// Réduit la durée d'occupation Fluid Compute et protège le budget LLM sur
// cette route publique (2 tentatives rapides max dans un budget global de 25 s).
const PER_MODEL_TIMEOUT_MS = 12_000;
const GLOBAL_BUDGET_MS = 25_000;
const MAX_MODEL_ATTEMPTS = 2;
const MAX_OUTPUT_TOKENS = 1024;
const MAX_TOOL_STEPS = 3;

function buildCandidateModels(primaryModelId: string): string[] {
  const candidates = [
    primaryModelId,
    process.env.SITE_ASSISTANT_FALLBACK_MODEL?.trim() || "",
    ...SITE_ASSISTANT_FALLBACK_MODELS,
  ];
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const id of candidates) {
    const trimmed = id.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    unique.push(trimmed);
  }
  return unique;
}

/**
 * Repli local déterministe (sans appel LLM) à partir des données officielles
 * du site `/site`, utilisé uniquement si tous les modèles IA échouent.
 */
function buildLocalSiteFallback(question: string): string | null {
  const q = question
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (/tarif|prix|forfait|plan|quota|token|gratuit|plus|pro|max/.test(q)) {
    const lines = getSitePricingSummary().map(
      (p) =>
        `- **${p.name}** (${p.priceEur} / ${p.priceUsd}) : IA ${p.chatQuotaLabel}, Audio ${p.audioQuotaLabel}, ${p.dailyImages}, ${p.cloudStorage}`
    );
    return `Nos modèles IA sont momentanément très sollicités, mais voici les tarifs officiels actuels :\n\n${lines.join("\n")}\n\nRetrouvez le détail complet sur [Tarifs](/site/pricing).`;
  }

  if (/telecharg|desktop|windows|macos|linux|installer|version/.test(q)) {
    const dl = getSiteDownloadsSummary();
    return `Nos modèles IA sont momentanément très sollicités. La version actuelle de **${dl.app}** est **${dl.version}**.\n\nVous pouvez la télécharger depuis [Téléchargements](/site/downloads).`;
  }

  if (/modele|ia|llm|vision|contexte/.test(q)) {
    const models = getSiteModelsSummary();
    const sample = models.models
      .slice(0, 5)
      .map((m) => `- **${m.name}** : ${m.tagline}`)
      .join("\n");
    return `Nos modèles IA sont momentanément très sollicités. Voici un aperçu du catalogue (${models.apiModelsCount} modèles API) :\n\n${sample}\n\nConsultez la liste complète sur [Modèles](/site/models).`;
  }

  const hits = searchSiteEntries(question, 4);
  if (hits.length > 0) {
    const links = hits
      .map((h) => `- [${h.title}](${h.href}) — ${h.description}`)
      .join("\n");
    return `Nos modèles IA sont momentanément très sollicités, voici les pages les plus pertinentes du site :\n\n${links}`;
  }

  return null;
}

const RATE_LIMIT_WINDOW_SECONDS = 60;
const RATE_LIMIT_MAX_PER_IP = 30;
// Plafonds globaux partagés (fail-closed) : protègent le budget fournisseur
// même en cas de rotation d'adresses IP.
const GLOBAL_SPEND_CAP_PER_MINUTE = 120;
const GLOBAL_SPEND_CAP_PER_HOUR = 1500;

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
  // 1. Protection anti-bot sur route publique (bordure Vercel + BotID).
  // Sur Cloudflare Workers et Netlify, BotID n'est pas injecté par la
  // plateforme : on court-circuite son appel pour éviter toute latence ou
  // faux refus.
  if (request.headers.get("x-is-human") === "false") {
    return Response.json(
      { error: "Requête automatisée refusée." },
      { status: 403 }
    );
  }
  if (!(isCloudflareRuntime() || isNetlifyRuntime())) {
    try {
      const botCheck = await checkBotId();
      if (botCheck.isBot) {
        return Response.json(
          { error: "Requête automatisée refusée." },
          { status: 403 }
        );
      }
    } catch (error) {
      console.warn(
        "[site-assistant] Vérification BotID indisponible, poursuite avec plafonds actifs:",
        error instanceof Error ? error.message : error
      );
    }
  }

  // 2. Limite par IP + plafonds globaux de dépense (fail-closed si Redis
  // indisponible en production ou si un plafond est atteint).
  const clientIp = getClientIp(request.headers);
  let rateCheck: Awaited<ReturnType<typeof checkKeyedRateLimit>>;
  let globalMinuteCheck: Awaited<ReturnType<typeof checkKeyedRateLimit>>;
  let globalHourCheck: Awaited<ReturnType<typeof checkKeyedRateLimit>>;
  try {
    rateCheck = await checkKeyedRateLimit({
      critical: true,
      key: `ip:${clientIp || "unknown"}`,
      limit: RATE_LIMIT_MAX_PER_IP,
      scope: "site-assistant",
      windowSeconds: RATE_LIMIT_WINDOW_SECONDS,
    });
    if (!rateCheck.allowed) {
      return Response.json(
        {
          error:
            "Trop de requêtes envoyées. Patientez quelques secondes avant de réessayer.",
        },
        {
          headers: { "Retry-After": String(rateCheck.retryAfterSeconds) },
          status: 429,
        }
      );
    }

    [globalMinuteCheck, globalHourCheck] = await Promise.all([
      checkKeyedRateLimit({
        critical: true,
        key: "site-assistant:global:1m",
        limit: GLOBAL_SPEND_CAP_PER_MINUTE,
        scope: "site-assistant-global",
        windowSeconds: 60,
      }),
      checkKeyedRateLimit({
        critical: true,
        key: "site-assistant:global:1h",
        limit: GLOBAL_SPEND_CAP_PER_HOUR,
        scope: "site-assistant-global",
        windowSeconds: 3600,
      }),
    ]);
    if (!globalMinuteCheck.allowed) {
      return Response.json(
        {
          error:
            "L'assistant public est temporairement saturé. Réessayez dans quelques instants.",
        },
        {
          headers: {
            "Retry-After": String(globalMinuteCheck.retryAfterSeconds),
          },
          status: 429,
        }
      );
    }
    if (!globalHourCheck.allowed) {
      return Response.json(
        {
          error:
            "L'assistant public a atteint son plafond horaire. Réessayez plus tard.",
        },
        {
          headers: {
            "Retry-After": String(globalHourCheck.retryAfterSeconds),
          },
          status: 429,
        }
      );
    }
  } catch (error) {
    console.error(
      "[site-assistant] Contrôle de plafond indisponible (rejet fail-closed):",
      error instanceof Error ? error.message : String(error)
    );
    return Response.json(
      { error: SITE_ASSISTANT_OVERLOAD_ERROR },
      { status: 503 }
    );
  }

  const bodyResult = await readBoundedJsonBody(
    request,
    BODY_LIMITS.SITE_ASSISTANT,
    {
      invalidJsonResponse: () =>
        Response.json(
          { error: "Requête invalide pour mAI Assistant." },
          { status: 400 }
        ),
    }
  );
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  let parsed: z.infer<typeof requestSchema>;
  try {
    parsed = requestSchema.parse(bodyResult.data);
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

  const primaryModelId = await getInternalModelId("site_assistant");
  const candidateModels = buildCandidateModels(primaryModelId);
  const openrouter = createOpenAI({
    apiKey: openrouterApiKey,
    baseURL: "https://openrouter.ai/api/v1",
    headers: {
      "HTTP-Referer": "https://mai.mdevslabs.com",
      "X-Title": "mAI Assistant",
    },
  });

  const streamAbort = new AbortController();
  const onRequestAbort = () => streamAbort.abort();
  request.signal.addEventListener("abort", onRequestAbort, { once: true });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      streamAbort.abort();
    },
    async start(controller) {
      const send = (event: AssistantSseEvent) => {
        if (streamAbort.signal.aborted) {
          return;
        }
        try {
          controller.enqueue(encoder.encode(encodeEvent(event)));
        } catch {
          streamAbort.abort();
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

      let hasText = false;
      const deadline = Date.now() + GLOBAL_BUDGET_MS;
      startThinking();

      for (const candidateModelId of candidateModels.slice(
        0,
        MAX_MODEL_ATTEMPTS
      )) {
        if (streamAbort.signal.aborted) {
          break;
        }
        const remainingMs = deadline - Date.now();
        if (remainingMs <= 1000) {
          break;
        }
        const splitter = createThinkSplitter();
        let attemptHasText = false;
        let attemptFailed = false;
        const attemptSignal = AbortSignal.any([
          streamAbort.signal,
          AbortSignal.timeout(Math.min(PER_MODEL_TIMEOUT_MS, remainingMs)),
        ]);

        try {
          const result = streamText({
            abortSignal: attemptSignal,
            maxOutputTokens: MAX_OUTPUT_TOKENS,
            messages: parsed.messages.map((m) => ({
              content: m.content,
              role: m.role,
            })),
            model: openrouter.chat(candidateModelId),
            stopWhen: stepCountIs(MAX_TOOL_STEPS),
            system: buildSiteAssistantSystemPrompt(parsed.currentPath),
            tools,
          });

          for await (const part of result.fullStream) {
            if (part.type === "error") {
              attemptFailed = true;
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
                  attemptHasText = true;
                  hasText = true;
                  closeThinking();
                  send({ delta: clean, type: "text-delta" });
                }
              }
            }
          }

          if (!attemptFailed) {
            for (const piece of splitter.flush()) {
              if (piece.kind === "text") {
                const clean = stripThinkTags(piece.delta);
                if (clean) {
                  attemptHasText = true;
                  hasText = true;
                  closeThinking();
                  send({ delta: clean, type: "text-delta" });
                }
              }
            }
          }
        } catch (err) {
          attemptFailed = true;
          console.warn(
            `[site-assistant] Échec modèle ${candidateModelId} :`,
            err instanceof Error ? err.message.slice(0, 180) : String(err)
          );
        }

        // Succès dès qu'un texte exploitable a été streamé.
        if (!attemptFailed && attemptHasText) {
          break;
        }
        // Si une partie du texte a déjà été émise avant coupure, ne pas concaténer
        // une seconde réponse contradictoire.
        if (attemptHasText) {
          break;
        }
      }

      request.signal.removeEventListener("abort", onRequestAbort);
      closeThinking();
      if (streamAbort.signal.aborted) {
        try {
          controller.close();
        } catch {
          // Flux déjà fermé côté client.
        }
        return;
      }
      if (hasText) {
        send({ type: "done" });
      } else {
        const localFallback = buildLocalSiteFallback(lastMessage.content);
        if (localFallback) {
          send({ delta: localFallback, type: "text-delta" });
          send({ type: "done" });
        } else {
          send({
            message: SITE_ASSISTANT_OVERLOAD_ERROR,
            type: "error",
          });
        }
      }
      try {
        controller.close();
      } catch {
        // Flux déjà fermé côté client.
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
