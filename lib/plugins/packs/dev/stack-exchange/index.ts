import { tool } from "ai";
import { z } from "zod";
import type { PluginDefinition, PluginManifest } from "../../../core/types";
import {
  contactHeaders,
  fetchPublicJson,
  sourceRef,
  truncateText,
} from "../../../shared/public-api";
import manifest from "./index.json";

// Stack Exchange API v2.3, sans clé. Les réponses sont du contenu écrit par
// des tiers : le modèle doit les citer, pas les recopier comme une vérité.
// `site` est une liste blanche : l'API accepte n'importe quel site du réseau,
// et une valeur libre ferait sortir du périmètre technique annoncé.

const BASE = "https://api.stackexchange.com/2.3";
const headers = contactHeaders("mAI-Web");
const SITES = [
  "stackoverflow",
  "superuser",
  "serverfault",
  "askubuntu",
  "softwareengineering",
  "security",
  "math",
  "stats",
  "english",
  "unix",
] as const;
const siteSchema = z.enum(SITES).default("stackoverflow");

type SeQuestion = Record<string, unknown>;

function questionView(question: SeQuestion) {
  return {
    acceptedAnswerId:
      typeof question.accepted_answer_id === "number"
        ? question.accepted_answer_id
        : null,
    answerCount:
      typeof question.answer_count === "number" ? question.answer_count : null,
    creationDate:
      typeof question.creation_date === "number"
        ? new Date(question.creation_date * 1000).toISOString()
        : null,
    isAnswered: question.is_answered === true,
    link: truncateText(question.link, 500),
    questionId:
      typeof question.question_id === "number" ? question.question_id : null,
    score: typeof question.score === "number" ? question.score : null,
    tags: Array.isArray(question.tags)
      ? question.tags
          .filter((tag): tag is string => typeof tag === "string")
          .slice(0, 8)
      : [],
    title: truncateText(question.title, 400),
    viewCount:
      typeof question.view_count === "number" ? question.view_count : null,
  };
}

export const searchStackExchange = tool({
  description:
    "Recherche des questions sur Stack Overflow et les sites Stack Exchange par mots-clés. Retourne titre, score, nombre de réponses, réponse acceptée, tags et lien. Vérifier la date et la version : une réponse ancienne peut être obsolète.",
  execute: async ({ limit, query, site, sort, tagged }) => {
    const url = new URL(`${BASE}/search/advanced`);
    url.searchParams.set("site", site);
    url.searchParams.set("q", query.trim());
    url.searchParams.set("pagesize", String(limit));
    url.searchParams.set("order", "desc");
    url.searchParams.set("sort", sort);
    url.searchParams.set("filter", "default");
    if (tagged?.trim()) url.searchParams.set("tagged", tagged.trim());

    const result = await fetchPublicJson<{
      has_more?: boolean;
      items?: SeQuestion[];
      quota_remaining?: number;
    }>(url.href, headers);
    if (!result.ok) return { error: result.error };
    const questions = (result.data.items ?? [])
      .slice(0, limit)
      .map(questionView);
    return {
      hasMore: result.data.has_more === true,
      questions,
      quotaRemaining:
        typeof result.data.quota_remaining === "number"
          ? result.data.quota_remaining
          : null,
      source: sourceRef(url.href, `Stack Exchange — ${site}`),
      total: questions.length,
    };
  },
  inputSchema: z.object({
    limit: z.number().int().min(1).max(20).default(8),
    query: z.string().trim().min(3).max(200),
    site: siteSchema,
    sort: z
      .enum(["relevance", "votes", "activity", "creation"])
      .default("relevance"),
    tagged: z
      .string()
      .trim()
      .max(60)
      .optional()
      .describe("Tag unique, ex. 'typescript'"),
  }),
});

export const getStackExchangeQuestion = tool({
  description:
    "Lit une question Stack Exchange et ses meilleures réponses (score, réponse acceptée, code). Le contenu est écrit par des tiers : le vérifier et le citer avant de l'utiliser.",
  execute: async ({ questionId, site }) => {
    const questionUrl = new URL(`${BASE}/questions/${questionId}`);
    questionUrl.searchParams.set("site", site);
    questionUrl.searchParams.set("filter", "withbody");
    const questionResult = await fetchPublicJson<{ items?: SeQuestion[] }>(
      questionUrl.href,
      headers
    );
    if (!questionResult.ok) return { error: questionResult.error };
    const question = (questionResult.data.items ?? [])[0];
    if (!question) {
      return { error: `Question Stack Exchange introuvable : ${questionId}.` };
    }

    const answersUrl = new URL(`${BASE}/questions/${questionId}/answers`);
    answersUrl.searchParams.set("site", site);
    answersUrl.searchParams.set("filter", "withbody");
    answersUrl.searchParams.set("order", "desc");
    answersUrl.searchParams.set("sort", "votes");
    answersUrl.searchParams.set("pagesize", "5");
    const answersResult = await fetchPublicJson<{
      items?: Record<string, unknown>[];
    }>(answersUrl.href, headers);
    if (!answersResult.ok) return { error: answersResult.error };

    const acceptedId =
      typeof question.accepted_answer_id === "number"
        ? question.accepted_answer_id
        : null;
    const answers = (answersResult.data.items ?? [])
      .slice(0, 5)
      .map((answer) => ({
        answerId:
          typeof answer.answer_id === "number" ? answer.answer_id : null,
        body: truncateText(answer.body, 4000),
        isAccepted:
          acceptedId !== null && Number(answer.answer_id) === acceptedId,
        score: typeof answer.score === "number" ? answer.score : null,
      }));

    return {
      answers,
      body: truncateText(question.body, 6000),
      question: questionView(question),
      source: sourceRef(
        truncateText(question.link, 500) ?? `${BASE}/questions/${questionId}`,
        `Stack Exchange — question ${questionId}`
      ),
    };
  },
  inputSchema: z.object({
    questionId: z.number().int().min(1).max(1_000_000_000),
    site: siteSchema,
  }),
});

export const stackExchangePlugin: PluginDefinition = {
  createTools: () => ({
    getStackExchangeQuestion,
    searchStackExchange,
  }),
  manifest: manifest as PluginManifest,
};
