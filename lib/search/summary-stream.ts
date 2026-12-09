/**
 * Protocole de la synthèse mAI Search.
 *
 * La route renvoyait un texte brut : les sources réellement envoyées au modèle
 * n'atteignaient jamais l'interface, et la réponse ne pouvait pas être mise en
 * forme autrement qu'en Markdown. Ce module définit un petit flux SSE
 * (`sources`, `text-delta`, `error`, `done`) et les fonctions pures qui
 * collectent les sources, afin que le serveur et le client partagent la même
 * définition.
 *
 * Aucun import `server-only` : le parseur est utilisé dans le navigateur.
 */

import { sanitizeExternalHttpUrl } from "@/lib/search/url-safety";

/**
 * Modèle souverain imposé pour toutes les synthèses mAI Search (synthèse globale
 * et tiroir conversationnel par source), afin de garantir un résultat homogène
 * sans exposer de sélecteur hétérogène dans l'interface de recherche.
 */
export const MAI_SEARCH_SUMMARY_MODEL_ID = "mai-2.5-omni";

export type SummarySourceType =
  | "web"
  | "news"
  | "image"
  | "video"
  | "target"
  | "github"
  | "arxiv";

/**
 * Origine d'une source : un article d'encyclopédie n'est pas une page web.
 *
 * Le champ est informatif : il permet à l'interface d'afficher « Wikipédia »
 * à côté d'une source, et au prompt de dire « article d'encyclopédie » plutôt
 * que « page web ». Il ne change rien à la collecte.
 */
export type SummarySourceOrigin = "wikipedia" | "web" | "github" | "arxiv";

/** Libellés affichés à côté d'une source dans la synthèse. */
export const SUMMARY_ORIGIN_LABELS: Record<SummarySourceOrigin, string> = {
  arxiv: "Sciences",
  github: "GitHub",
  web: "Web",
  wikipedia: "Wikipédia",
};

export type SummarySource = {
  domain: string;
  id: string;
  /** Métadonnées utiles à la lecture : auteurs, catégorie, étoiles, date. */
  meta?: string;
  origin?: SummarySourceOrigin;
  /** Extrait envoyé au modèle ; absent des sources reconstruites côté client. */
  snippet?: string;
  title: string;
  type: SummarySourceType;
  url: string;
};

export type SummaryStreamEvent =
  | { type: "sources"; sources: SummarySource[] }
  | { type: "reasoning-delta"; delta: string }
  | { type: "text-delta"; delta: string }
  | { type: "error"; message: string }
  | { type: "done" };

export type ThinkPiece = {
  delta: string;
  kind: "reasoning" | "text";
};

const THINK_OPEN = "<think>";
const THINK_CLOSE = "</think>";

function partialTagSuffix(buffer: string, tag: string): number {
  const lower = buffer.toLowerCase();
  const needle = tag.toLowerCase();
  const max = Math.min(buffer.length, needle.length - 1);
  for (let size = max; size > 0; size -= 1) {
    if (needle.startsWith(lower.slice(lower.length - size))) {
      return size;
    }
  }
  return 0;
}

function indexOfTag(buffer: string, tag: string): number {
  return buffer.toLowerCase().indexOf(tag.toLowerCase());
}

/**
 * Sépare la réflexion écrite dans le texte (`<think>…</think>`) de la réponse.
 *
 * Le fournisseur mélange parfois les deux dans le même flux de contenu. Tant
 * que la balise n'est pas complète, le fragment est retenu : un chunk peut
 * couper `<think>` au milieu.
 */
export function createThinkSplitter(): {
  flush: () => ThinkPiece[];
  push: (delta: string) => ThinkPiece[];
} {
  let pending = "";
  let inThink = false;

  const drain = (final: boolean): ThinkPiece[] => {
    const pieces: ThinkPiece[] = [];
    while (pending.length > 0) {
      if (!inThink) {
        const open = indexOfTag(pending, THINK_OPEN);
        if (open === -1) {
          const hold = final ? 0 : partialTagSuffix(pending, THINK_OPEN);
          const emit = pending.slice(0, pending.length - hold);
          pending = pending.slice(pending.length - hold);
          if (emit) {
            pieces.push({ delta: emit, kind: "text" });
          }
          break;
        }
        if (open > 0) {
          pieces.push({ delta: pending.slice(0, open), kind: "text" });
        }
        pending = pending.slice(open + THINK_OPEN.length);
        inThink = true;
        continue;
      }

      const close = indexOfTag(pending, THINK_CLOSE);
      if (close === -1) {
        const hold = final ? 0 : partialTagSuffix(pending, THINK_CLOSE);
        const emit = pending.slice(0, pending.length - hold);
        pending = pending.slice(pending.length - hold);
        if (emit) {
          pieces.push({ delta: emit, kind: "reasoning" });
        }
        break;
      }
      if (close > 0) {
        pieces.push({ delta: pending.slice(0, close), kind: "reasoning" });
      }
      pending = pending.slice(close + THINK_CLOSE.length);
      inThink = false;
    }
    return pieces;
  };

  return {
    flush: () => drain(true),
    push: (delta: string) => {
      if (!delta) {
        return [];
      }
      pending += delta;
      return drain(false);
    },
  };
}

/** Réponse visible, une fois les balises de réflexion retirées. */
export function stripThinkTags(text: string): string {
  const splitter = createThinkSplitter();
  const pieces = [...splitter.push(text), ...splitter.flush()];
  return pieces
    .filter((piece) => piece.kind === "text")
    .map((piece) => piece.delta)
    .join("");
}

/**
 * Ajoute un delta sans le répéter.
 *
 * Certains fournisseurs renvoient le texte cumulé à chaque chunk, d'autres
 * un suffixe. Les deux formes doivent produire la même chaîne.
 */
export function mergeStreamText(current: string, delta: string): string {
  if (!delta) {
    return current;
  }
  if (current && delta.length > current.length && delta.startsWith(current)) {
    return delta;
  }
  return current + delta;
}

type SourceInput = {
  meta?: unknown;
  origin?: unknown;
  title?: unknown;
  url?: unknown;
  source?: unknown;
  snippet?: unknown;
  type?: unknown;
};

const MAX_SOURCES = 12;

/** Nombre de sources réellement rédigées par la synthèse. */
export const MAX_SUMMARY_SOURCES = 8;

const SUMMARY_TYPES = new Set<SummarySourceType>([
  "arxiv",
  "github",
  "image",
  "news",
  "target",
  "video",
  "web",
]);

const SUMMARY_ORIGINS = new Set<SummarySourceOrigin>([
  "arxiv",
  "github",
  "web",
  "wikipedia",
]);

function normalizeDomain(url: string, fallback?: unknown): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return typeof fallback === "string" ? fallback.trim() : "";
  }
}

export function toSummarySource(
  input: SourceInput,
  type: SummarySourceType
): SummarySource | null {
  const url = typeof input.url === "string" ? input.url.trim() : "";
  if (!url || !/^https?:\/\//i.test(url)) {
    return null;
  }
  const domain = normalizeDomain(url, input.source);
  const title =
    (typeof input.title === "string" && input.title.trim()) || domain || url;
  // Le type porté par le résultat lui-même (GitHub, arXiv) prime sur le type
  // par défaut : c'est lui qui distingue une prépublication d'une page web
  // dans la liste et dans le prompt.
  const effectiveType: SummarySourceType =
    typeof input.type === "string" &&
    SUMMARY_TYPES.has(input.type as SummarySourceType)
      ? (input.type as SummarySourceType)
      : type;
  // Une origine inconnue vaut « web » : c'est le cas par défaut historique,
  // et inventer une origine serait pire que de ne pas en donner.
  const origin: SummarySourceOrigin =
    typeof input.origin === "string" &&
    SUMMARY_ORIGINS.has(input.origin as SummarySourceOrigin)
      ? (input.origin as SummarySourceOrigin)
      : effectiveType === "github" || effectiveType === "arxiv"
        ? effectiveType
        : "web";
  const meta =
    typeof input.meta === "string" && input.meta.trim()
      ? input.meta.trim().slice(0, 200)
      : undefined;
  const snippet =
    typeof input.snippet === "string" && input.snippet.trim()
      ? input.snippet.trim().slice(0, 600)
      : undefined;
  return {
    domain,
    id: url,
    ...(meta ? { meta } : {}),
    origin,
    ...(snippet ? { snippet } : {}),
    title: title.slice(0, 240),
    type: effectiveType,
    url,
  };
}

function pushUnique(
  target: SummarySource[],
  source: SummarySource | null
): boolean {
  if (!source) {
    return false;
  }
  if (target.length >= MAX_SOURCES) {
    return false;
  }
  if (target.some((item) => item.url === source.url)) {
    return false;
  }
  target.push(source);
  return true;
}

/**
 * Sources réellement données au modèle :
 * - la cible elle-même dans le tiroir ;
 * - les résultats web du premier tour ;
 * - les résultats des appels `webSearch` exécutés pendant la génération.
 */
export function collectSummarySources(params: {
  // Corps client non fiable : chaque élément est vérifié avant lecture.
  arxiv?: readonly unknown[];
  github?: readonly unknown[];
  initial?: readonly unknown[];
  target?: SourceInput | null;
  toolResults?: unknown[];
}): SummarySource[] {
  const sources: SummarySource[] = [];
  if (params.target) {
    pushUnique(sources, toSummarySource(params.target, "target"));
  }
  for (const item of params.initial ?? []) {
    if (item && typeof item === "object") {
      pushUnique(sources, toSummarySource(item as SourceInput, "web"));
    }
  }
  for (const item of params.github ?? []) {
    if (item && typeof item === "object") {
      pushUnique(sources, toSummarySource(item as SourceInput, "github"));
    }
  }
  for (const item of params.arxiv ?? []) {
    if (item && typeof item === "object") {
      pushUnique(sources, toSummarySource(item as SourceInput, "arxiv"));
    }
  }
  for (const raw of params.toolResults ?? []) {
    const output = (raw as { output?: unknown } | null)?.output;
    const results = (output as { results?: unknown } | null)?.results;
    if (!Array.isArray(results)) {
      continue;
    }
    for (const item of results) {
      if (item && typeof item === "object") {
        pushUnique(sources, toSummarySource(item as SourceInput, "web"));
      }
    }
  }
  return sources;
}

/**
 * Choisit les sources réellement rédigées par la synthèse.
 *
 * Les huit premières sources ne sont pas nécessairement les plus utiles : un
 * moteur web remplit la liste à lui seul et évince Wikipédia, GitHub ou une
 * prépublication. La sélection fait donc tourner les origines présentes — web,
 * encyclopédie, GitHub, Sciences — au lieu de prendre un préfixe. L'ordre de
 * la liste rendue est aussi celui des numéros `[Source n]` du prompt.
 */
export function selectSummarySources(
  sources: readonly SummarySource[],
  max = MAX_SUMMARY_SOURCES
): SummarySource[] {
  if (max <= 0 || sources.length === 0) {
    return [];
  }
  const order: SummarySourceOrigin[] = ["web", "wikipedia", "github", "arxiv"];
  const groups = new Map<SummarySourceOrigin, SummarySource[]>();
  for (const origin of order) {
    groups.set(origin, []);
  }
  for (const source of sources) {
    const origin = source.origin ?? "web";
    const group = groups.get(origin) ?? groups.get("web");
    group?.push(source);
  }

  const selected: SummarySource[] = [];
  let progress = true;
  while (selected.length < max && progress) {
    progress = false;
    for (const origin of order) {
      const next = groups.get(origin)?.shift();
      if (!next) {
        continue;
      }
      selected.push(next);
      progress = true;
      if (selected.length >= max) {
        break;
      }
    }
  }
  return selected;
}

export function encodeSummaryEvent(event: SummaryStreamEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

/**
 * Ajoute des sources découvertes en cours de route SANS renuméroter celles
 * déjà envoyées au modèle. La sélection initiale fixe les numéros `[Source n]`
 * du texte : la recomposer après coup ferait pointer les citations vers
 * d'autres lignes.
 */
export function mergeSummarySources(
  initial: SummarySource[],
  extra: SummarySource[]
): SummarySource[] {
  const seen = new Set(initial.map((source) => source.url));
  const merged = [...initial];
  for (const source of extra) {
    if (merged.length >= MAX_SUMMARY_SOURCES) break;
    if (!source.url || seen.has(source.url)) continue;
    seen.add(source.url);
    merged.push(source);
  }
  return merged;
}

export function expandCitationIndices(rawInner: string): number[] {
  const indices: number[] = [];
  const seen = new Set<number>();
  const push = (n: number) => {
    if (Number.isInteger(n) && n >= 1 && !seen.has(n)) {
      seen.add(n);
      indices.push(n);
    }
  };

  // Découpe séquentielle qui préserve l'ordre entre plages (« 1 à 6 », « 1-3 »)
  // et numéros isolés (« 4, 6 et 5 »).
  const tokenPattern = /(\d+)\s*(?:à|au|-|–|—)\s*(\d+)|(\d+)/gi;
  for (const match of rawInner.matchAll(tokenPattern)) {
    if (match[1] && match[2]) {
      const start = Number(match[1]);
      const end = Number(match[2]);
      if (start <= end && end - start <= 25) {
        for (let i = start; i <= end; i += 1) {
          push(i);
        }
      } else {
        push(start);
        push(end);
      }
    } else if (match[3]) {
      push(Number(match[3]));
    }
  }
  return indices;
}

/**
 * Indices (1-based) réellement cités par une synthèse.
 *
 * La liste des sources consultées et celle des sources citées ne sont pas la
 * même chose : l'interface peut ainsi distinguer ce qui a servi de preuve de
 * ce qui a seulement été lu. À appeler sur le texte AVANT
 * `formatSummarySourceCitations`, qui remplace les marqueurs.
 */
export function collectCitedSourceIndices(text: string): Set<number> {
  const cited = new Set<number>();
  if (!text) {
    return cited;
  }
  const pattern = /\[\s*Sources?\s+([^\]]+?)\s*\](?!\()/gi;
  for (const match of text.matchAll(pattern)) {
    for (const index of expandCitationIndices(match[1] ?? "")) {
      cited.add(index);
    }
  }
  return cited;
}

function sanitizeLinkTitle(rawTitle: string, fallback: string): string {
  const cleaned = rawTitle
    .replace(/[[\]\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || fallback;
}

/**
 * Transforme les citations `[Source 1]`, `[Sources 1 et 2]` en liens Markdown
 * numérotés : `([1 · Titre](https://...))`. Le numéro est celui de la liste
 * des sources, ce qui rend la citation vérifiable d'un coup d'œil.
 */
export function formatSummarySourceCitations(
  text: string,
  sources: readonly SummarySource[]
): string {
  if (!text || sources.length === 0) {
    return text;
  }
  return text.replace(
    /\[\s*Sources?\s+([^\]]+?)\s*\](?!\()/gi,
    (fullMatch, inner: string) => {
      const indices = expandCitationIndices(inner);
      if (indices.length === 0) {
        return fullMatch;
      }
      const links: string[] = [];
      for (const index of indices) {
        const source = sources[index - 1];
        if (!source?.url) {
          continue;
        }
        const title = sanitizeLinkTitle(
          source.title || source.domain,
          `Source ${index}`
        );
        // F-31 : l'URL entrait telle quelle dans `[titre](url)`. Une parenthèse
        // fermante terminait le lien (`https://x/a)b`) et le reste du texte
        // devenait du Markdown interprété, contrôlé par la source.
        // On normalise en URL HTTP(S) et on encode les parenthèses.
        const safeUrl = sanitizeExternalHttpUrl(source.url);
        if (!safeUrl) {
          continue;
        }
        const markdownUrl = safeUrl
          .replace(/\(/g, "%28")
          .replace(/\)/g, "%29");
        links.push(`[${index} · ${title}](${markdownUrl})`);
      }
      if (links.length === 0) {
        return fullMatch;
      }
      return `(${links.join(", ")})`;
    }
  );
}

/**
 * Lit le flux SSE de la synthèse. Tolérant aux fragments : un chunk réseau peut
 * couper une ligne JSON au milieu, on ne désérialise que les lignes complètes.
 */
export async function readSummaryStream(
  response: Response,
  onEvent: (event: SummaryStreamEvent) => void
): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) {
    return;
  }
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        for (const line of block.split("\n")) {
          if (!line.startsWith("data:")) {
            continue;
          }
          const payload = line.slice(5).trim();
          if (!payload) {
            continue;
          }
          try {
            onEvent(JSON.parse(payload) as SummaryStreamEvent);
          } catch {
            // Une ligne illisible est ignorée : le reste du flux reste utile.
          }
        }
        boundary = buffer.indexOf("\n\n");
      }
    }
  } finally {
    reader.releaseLock();
  }
}
