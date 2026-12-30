import { randomUUID } from "node:crypto";
import { streamText } from "ai";
import { getInternalModelId } from "@/lib/ai/internal-models";
import { resolveModelMaxOutput } from "@/lib/ai/models";
import { fetchUserModels } from "@/lib/ai/models.server";
import { getLanguageModel } from "@/lib/ai/providers";
import { createReasoningDetailsSink } from "@/lib/ai/reasoning-details";
import {
  getModelCapabilitiesFor,
  resolveReasoningEffort,
  resolveReasoningProviderOptions,
} from "@/lib/ai/registry";
import { webSearch } from "@/lib/ai/tools/web-search";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser } from "@/lib/auth/require-user";
import { getMaiSessionToken } from "@/lib/auth/session";
import {
  reserveWeeklyTokenQuota,
  resolveEffectiveUserTier,
} from "@/lib/chat/auth";
import { buildMemoryContext, joinMemoryBlocks } from "@/lib/chat/memory";
import { recordTokenUsage } from "@/lib/db/queries/chats";
import { updateSearchQuerySummary } from "@/lib/db/queries/search-history";
import { getUserPreferences } from "@/lib/db/queries/users";
import { redactMcpError } from "@/lib/mcp/redaction";
import { extractSummarySearchResults } from "@/lib/search/summary-config";
import {
  blocsCompteSynthese,
  promptSyntheseAvecCompte,
} from "@/lib/search/summary-personal";
import {
  collectSummarySources,
  createThinkSplitter,
  encodeSummaryEvent,
  mergeSummarySources,
  type SummarySource,
  selectSummarySources,
  stripThinkTags,
} from "@/lib/search/summary-stream";
import {
  UNTRUSTED_SYSTEM_NOTICE,
  wrapUntrustedContent,
} from "@/lib/security/untrusted-content";

export const maxDuration = 120;

const EMPTY_SUMMARY =
  "Les résultats ne contiennent aucune source à synthétiser.";

function sourceNature(source: SummarySource): string {
  if (source.origin === "wikipedia") {
    return "Article d'encyclopédie (Wikipédia)";
  }
  if (source.origin === "github") {
    return "Résultat GitHub (dépôt, issue ou pull request) — source primaire du code";
  }
  if (source.origin === "arxiv") {
    return "Prépublication arXiv (Sciences) — source scientifique, non relue par les pairs";
  }
  return "Page web";
}

export interface SummaryTarget {
  snippet?: string;
  source?: string;
  title: string;
  type: "web" | "news" | "image" | "video" | "github" | "arxiv";
  url: string;
}

export type SummaryMessage = {
  content: string;
  role: "user" | "assistant" | "system";
};

export async function POST(request: Request) {
  let quotaReservation: Awaited<
    ReturnType<typeof reserveWeeklyTokenQuota>
  > | null = null;
  let quotaHandedOff = false;
  try {
    // S-03 : toute synthèse (et outil webSearch sous-jacent) exige une session
    // vérifiée et un contrôle de quota/débit avant tout appel modèle ou outil.
    const session = await requireUser();
    if (!session) {
      return errorResponse("auth_required", {
        message: "Authentification requise pour lancer une synthèse.",
      });
    }
    const sessionToken = await getMaiSessionToken();
    if (!sessionToken) {
      return errorResponse("auth_required", {
        message: "Session invalide ou expirée.",
      });
    }

    const limited = await enforceApiRateLimit({
      action: "web_search",
      request,
      userId: session.userId,
    });
    if (limited) {
      return limited;
    }

    const tierResult = await resolveEffectiveUserTier(session.user);
    if (!tierResult.ok) {
      return tierResult.response;
    }
    const effectiveTier = tierResult.tier;

    const quotaCheck = await reserveWeeklyTokenQuota({
      reserveTokens: 1024,
      resetAt: session.user.resetAt,
      tier: effectiveTier,
      tokensUsedHint: session.user.tokensUsed,
      userId: session.userId,
    });
    quotaReservation = quotaCheck;
    if (quotaCheck.response) {
      return quotaCheck.response;
    }

    const bodyResult = await readBoundedJsonBody<Record<string, unknown>>(
      request,
      BODY_LIMITS.RICH_CONTENT,
      {
        fallbackOnInvalidJson: {},
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const body = bodyResult.data as Record<string, any>;
    const query = typeof body.query === "string" ? body.query.trim() : "";
    const searchId =
      typeof body.searchId === "string" ? body.searchId : undefined;
    const length =
      body.length === "short" || body.length === "long"
        ? body.length
        : "normal";
    const searchResults = extractSummarySearchResults(body);
    const target: SummaryTarget | undefined =
      body.target && typeof body.target === "object" ? body.target : undefined;
    const incomingMessages: SummaryMessage[] = Array.isArray(body.messages)
      ? body.messages
      : [];

    if (
      !query &&
      !target?.title &&
      !target?.url &&
      incomingMessages.length === 0
    ) {
      return new Response("Requête manquante", { status: 400 });
    }

    const [preferences, memoryContext, catalogue] = await Promise.all([
      getUserPreferences(session.userId).catch(() => null),
      buildMemoryContext({
        effectiveAgentId: null,
        effectiveProjectId: null,
        isGhostMode: false,
        tier: effectiveTier,
        userId: session.userId,
      }),
      fetchUserModels({ tier: effectiveTier }).catch(() => []),
    ]);

    const modelId = await getInternalModelId("search_default");
    const matchedCatalogModel = catalogue.find(
      (candidate) =>
        candidate.id === modelId ||
        candidate.id.toLowerCase() === modelId.toLowerCase()
    );
    const capabilities = getModelCapabilitiesFor(
      modelId,
      catalogue.length > 0 ? catalogue : undefined
    );
    const effort = resolveReasoningEffort({
      capabilities,
      preferred: preferences?.reasoningLevel,
    });
    const providerOptions = effort.effort
      ? resolveReasoningProviderOptions(effort.effort)
      : undefined;

    const followUp = Boolean(target) || incomingMessages.length > 0;
    // Les sources sont collectées puis SÉLECTIONNÉES par diversité : un moteur
    // web remplit sinon les huit places et évince Wikipédia, GitHub ou arXiv.
    const initialSources = selectSummarySources(
      collectSummarySources({ initial: searchResults, target })
    );
    const summarySources = initialSources;
    if (!followUp && summarySources.length === 0) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              encodeSummaryEvent({ delta: EMPTY_SUMMARY, type: "text-delta" })
            )
          );
          controller.enqueue(
            encoder.encode(encodeSummaryEvent({ type: "done" }))
          );
          controller.close();
        },
      });
      return new Response(stream, {
        headers: {
          "Cache-Control": "no-cache, no-transform",
          "Content-Type": "text/event-stream; charset=utf-8",
        },
      });
    }

    // Le provider n'expose pas la réflexion au SDK : on la lit sur le flux
    // brut, à part du texte de la réponse.
    const reasoningSink = createReasoningDetailsSink();
    const model = getLanguageModel(modelId, {
      fournisseur: matchedCatalogModel?.fournisseur,
      reasoningSink,
      sessionToken,
      userId: session.userId,
    });

    let lengthInstruction =
      "Rédige une synthèse équilibrée en 2 paragraphes clairs avec les points clés.";
    if (length === "short") {
      lengthInstruction =
        "Rédige un résumé très court et concis en 2 ou 3 puces directes. Pas de fioritures.";
    } else if (length === "long") {
      lengthInstruction =
        "Rédige une analyse détaillée et approfondie avec des sous-titres, du contexte, des explications riches et les points à retenir.";
    }

    let systemPrompt = "";
    let userPrompt = "";

    if (target) {
      const typeLabel =
        target.type === "video"
          ? "la vidéo"
          : target.type === "image"
            ? "l'image et son contexte"
            : target.type === "news"
              ? "l'article d'actualité"
              : target.type === "github"
                ? "le résultat GitHub"
                : target.type === "arxiv"
                  ? "la prépublication arXiv"
                  : "le site web";

      systemPrompt = `Tu es Search Assistant, l'intelligence artificielle conversationnelle d'exploration et d'analyse documentaire.
Tu accompagnes l'utilisateur au sujet d'une ressource (${typeLabel}) fournie dans le message utilisateur.

${UNTRUSTED_SYSTEM_NOTICE}

Consignes de réponse et d'outils :
1. Langue : Français soigné, clair et professionnel.
2. Outil disponible : Tu disposes d'un unique outil externe : "webSearch" (recherche sur le web).
   - Utilise "webSearch" UNIQUEMENT si l'utilisateur demande des informations extérieures, des données d'actualité récente non mentionnées dans la ressource, ou une vérification factuelle approfondie.
   - N'utilise PAS "webSearch" si la question porte sur le contenu déjà résumé ou explicité dans la ressource ci-dessus.
3. Si tu utilises "webSearch", cite expressément les sources trouvées avec leurs liens cliquables en Markdown.
4. Structure toujours tes réponses avec élégance (titres, puces, emphase).`;

      const untrustedResource = [
        `Type : ${target.type}`,
        `Titre : ${target.title}`,
        `Source : ${target.source || target.url}`,
        `Adresse web : ${target.url}`,
        target.snippet ? `Contenu / Extrait : ${target.snippet}` : "",
        query ? `Contexte de recherche initial : "${query}"` : "",
      ]
        .filter(Boolean)
        .join("\n");

      userPrompt = `Élément externe à résumer :\n${wrapUntrustedContent(untrustedResource)}\n\n${lengthInstruction}\n\nRédige un résumé complet, fluide et bien structuré de cette source en français.`;
    } else {
      // Synthèse générale des résultats de recherche
      //
      // Le VOLUME affiché et le volume RÉDIGÉ sont deux choses distinctes.
      // La liste peut afficher jusqu'à 200 liens par source, mais la
      // synthèse travaille sur un sous-ensemble : au-delà d'une dizaine de
      // sources, le prompt coûte plus qu'il n'apporte, et le modèle mélange
      // les résultats. Ce plafond est donc ici, et il est indépendant du
      // volume affiché — un compte Max n'obtient pas une synthèse plus longue,
      // il obtient une liste plus longue.
      const formattedResults = summarySources
        .map((r, idx) => {
          // L'origine et les métadonnées sont annoncées au modèle : une
          // prépublication arXiv n'est pas une page web, et un dépôt GitHub
          // n'est pas un article d'actualité. Sans cette distinction, la
          // synthèse cite une source primaire comme elle citerait un blog.
          const details = r.meta ? `\nMétadonnées : ${r.meta}` : "";
          const block = `${r.title}\nType : ${sourceNature(r)}${details}\nURL: ${r.url}\nExtrait: ${r.snippet ?? ""}`;
          return `[Source ${idx + 1}]\n${wrapUntrustedContent(block)}`;
        })
        .join("\n\n");

      systemPrompt = `Tu es le moteur d'intelligence Search.
Ton rôle est de fournir un résumé clair, objectif et sourcé à partir des extraits fournis.
Langue : Français.
${lengthInstruction}
Chaque affirmation doit s'appuyer sur un extrait numéroté, cité comme [Source n]. Si les extraits ne permettent pas de l'affirmer, dis-le au lieu d'inventer.
Chaque source est précédée de sa nature : article d'encyclopédie, page web, résultat GitHub (dépôt, issue, pull request) ou prépublication arXiv (Sciences). Cite-la en conséquence : un article Wikipédia est une synthèse encyclopédique, un dépôt GitHub est une source primaire de code, un préprint arXiv n'est pas relu par les pairs.
N'utilise aucune connaissance extérieure aux extraits.

${UNTRUSTED_SYSTEM_NOTICE}`;

      userPrompt = `Recherche : ${wrapUntrustedContent(query)}\n\nInformations trouvées :\n${formattedResults}\n\nRédige la synthèse de ces informations en français.`;
    }

    const personal = blocsCompteSynthese({
      instructions: preferences?.customInstructions ?? null,
      instructionsEnabled: Boolean(preferences?.enabled),
      memory: memoryContext ? joinMemoryBlocks(memoryContext) : null,
    });
    systemPrompt = promptSyntheseAvecCompte(systemPrompt, personal);

    // `initialSources` est DÉJÀ la sélection envoyée au modèle : la liste
    // affichée et les numéros `[Source n]` désignent exactement les mêmes
    // lignes.
    const streamOptions: any = {
      maxOutputTokens: resolveModelMaxOutput(modelId),
      model,
      onFinish: async ({ usage }: { text: string; usage: any }) => {
        // Décompte précis des tokens
        const inputTokens = usage?.inputTokens ?? usage?.promptTokens ?? 0;
        const outputTokens =
          usage?.outputTokens ?? usage?.completionTokens ?? 0;
        const reasoningTokens = usage?.reasoningTokens ?? 0;
        const totalTokens =
          usage?.totalTokens ?? inputTokens + outputTokens + reasoningTokens;

        // Enregistrement direct en base de données si utilisateur connecté
        if (session?.userId && totalTokens > 0) {
          try {
            await recordTokenUsage({
              chatMode: "chat",
              inputTokens,
              model: modelId,
              outputTokens,
              reasoningTokens,
              reservedTokens: quotaReservation?.reservedTokens,
              totalTokens,
              userEmail: session.user?.email,
              userId: session.userId,
            });
            quotaReservation?.markCommitted();
          } catch (dbErr) {
            console.warn(
              "[mAI-Search-Summary] Erreur d'enregistrement local du token usage:",
              dbErr
            );
          }
        } else {
          await quotaReservation?.release();
        }

        // La synthèse et la réflexion sont écrites après la lecture du flux :
        // `onFinish` peut partir avant que les derniers deltas de réflexion
        // aient été accumulés.
      },
      ...(providerOptions ? { providerOptions } : {}),
      stopWhen: ({ steps }: any) => {
        const lastStep = steps.at(-1);
        if (lastStep?.toolCalls && lastStep.toolCalls.length > 0) {
          return false;
        }
        return steps.length >= (followUp ? 4 : 1);
      },
      system: systemPrompt,
      ...(followUp ? { tools: { webSearch } } : {}),
    };

    if (incomingMessages.length > 0) {
      // Conversation de suivi multi-tours dans le tiroir latéral
      streamOptions.messages = incomingMessages;
    } else {
      // Premier tour : prompt de résumé
      streamOptions.prompt = userPrompt;
    }

    // Flux SSE : les sources précèdent le texte, puis un second événement
    // `sources` ajoute celles découvertes par les appels `webSearch` du tour.
    const streamAbort = new AbortController();
    const onRequestAbort = () => streamAbort.abort();
    request.signal.addEventListener("abort", onRequestAbort, { once: true });
    streamOptions.abortSignal = streamAbort.signal;

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      cancel() {
        streamAbort.abort();
      },
      async start(controller) {
        const send = (event: Parameters<typeof encodeSummaryEvent>[0]) => {
          if (streamAbort.signal.aborted) {
            return;
          }
          try {
            controller.enqueue(encoder.encode(encodeSummaryEvent(event)));
          } catch {
            streamAbort.abort();
          }
        };
        send({ sources: initialSources, type: "sources" });
        const splitter = createThinkSplitter();
        let sinkSawReasoning = false;
        let reasoningText = "";
        let answerText = "";
        const noterReflexion = (delta: string) => {
          if (!delta) {
            return;
          }
          reasoningText += delta;
          send({ delta, type: "reasoning-delta" });
        };
        // Avant l'appel modèle : le collecteur peut émettre dès le premier
        // chunk, avant que le flux texte ne soit lu.
        reasoningSink.onDelta = (text) => {
          if (!text) {
            return;
          }
          sinkSawReasoning = true;
          noterReflexion(text);
        };
        const result = streamText(streamOptions);
        const emitPieces = (pieces: ReturnType<typeof splitter.push>) => {
          for (const piece of pieces) {
            if (!piece.delta) {
              continue;
            }
            if (piece.kind === "reasoning") {
              if (!sinkSawReasoning) {
                noterReflexion(piece.delta);
              }
              continue;
            }
            answerText += piece.delta;
            send({ delta: piece.delta, type: "text-delta" });
          }
        };
        try {
          for await (const part of result.fullStream) {
            if (streamAbort.signal.aborted) {
              break;
            }
            if (part.type === "reasoning-delta" && part.text) {
              if (!sinkSawReasoning) {
                noterReflexion(part.text);
              }
            } else if (part.type === "text-delta" && part.text) {
              emitPieces(splitter.push(part.text));
            }
          }
          if (streamAbort.signal.aborted) {
            await quotaReservation?.release();
            return;
          }
          emitPieces(splitter.flush());
          const answer = stripThinkTags(answerText);
          const steps = await Promise.resolve(result.steps).catch(() => []);
          // Les résultats des outils `webSearch` du tour s'AJOUTENT à la
          // sélection initiale : la renuméroter casserait les citations déjà
          // écrites dans la réponse.
          const discovered = collectSummarySources({
            initial: [],
            target: null,
            toolResults: steps.flatMap((step: any) => step.toolResults ?? []),
          });
          const finalSources = mergeSummarySources(initialSources, discovered);
          // Les sources sont écrites AVEC le texte : une synthèse historique
          // doit pouvoir résoudre ses [Source n].
          if (!target && searchId && answer && session?.userId) {
            await updateSearchQuerySummary(
              searchId,
              session.userId,
              answer,
              reasoningText,
              finalSources
            );
          }
          send({ sources: finalSources, type: "sources" });
          send({ type: "done" });
        } catch (streamError) {
          await quotaReservation?.release();
          if (streamAbort.signal.aborted) {
            return;
          }
          const requestId = randomUUID();
          console.error(
            `[mAI-Search-Summary] requestId=${requestId} Erreur de flux:`,
            redactMcpError(streamError)
          );
          send({
            message: `Erreur de génération du résumé (référence : ${requestId}).`,
            type: "error",
          });
        } finally {
          request.signal.removeEventListener("abort", onRequestAbort);
          await quotaReservation?.release();
          try {
            controller.close();
          } catch {
            // Flux déjà fermé côté client.
          }
        }
      },
    });

    quotaHandedOff = true;
    return new Response(stream, {
      headers: {
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "Content-Type": "text/event-stream; charset=utf-8",
      },
    });
  } catch (error: unknown) {
    if (!quotaHandedOff) {
      await quotaReservation?.release();
    }
    const requestId = randomUUID();
    console.error(
      `[mAI-Search-Summary] requestId=${requestId} Erreur:`,
      redactMcpError(error)
    );
    return Response.json(
      {
        error: "Erreur de génération du résumé.",
        requestId,
      },
      { status: 500 }
    );
  } finally {
    if (!quotaHandedOff) {
      await quotaReservation?.release();
    }
  }
}
