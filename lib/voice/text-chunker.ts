/**
 * Découpeur de flux texte phrase par phrase et nettoyeur oral pour le mode
 * d'appel vocal temps réel (zéro Markdown, zéro emoji, zéro URL brute lus à
 * voix haute).
 */

const ABBREVIATIONS = new Set([
  "av",
  "cf",
  "dr",
  "etc",
  "ex",
  "fig",
  "m",
  "mme",
  "mmes",
  "mlle",
  "mr",
  "n°",
  "p",
  "pr",
  "prof",
  "st",
  "ste",
  "vol",
]);

/**
 * Retire Markdown, blocs de code, URLs brutes et emojis afin que la synthèse
 * vocale (kokoro-js / SpeechSynthesis) lise uniquement du texte naturel.
 */
export function stripForSpeech(input: string): string {
  if (!input) return "";

  let text = input;

  // Blocs de code multi-lignes : remplacés par une brève mention orale
  text = text.replace(/```[\s\S]*?```/g, " ");
  // Code inline
  text = text.replace(/`([^`]+)`/g, "$1");
  // Images Markdown ![alt](url)
  text = text.replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1");
  // Liens Markdown [label](url) -> label
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  // URLs brutes
  text = text.replace(/https?:\/\/\S+/gi, "");
  // Titres Markdown et citations
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, "");
  text = text.replace(/^\s{0,3}>\s?/gm, "");
  // Puces / numérotations en début de ligne
  text = text.replace(/^\s*[-*+•]\s+/gm, "");
  text = text.replace(/^\s*\d+[.)]\s+/gm, "");
  // Emphases Markdown
  text = text.replace(/\*\*([^*]+)\*\*/g, "$1");
  text = text.replace(/__([^_]+)__/g, "$1");
  text = text.replace(/\*([^*]+)\*/g, "$1");
  text = text.replace(/_([^_]+)_/g, "$1");
  text = text.replace(/~~([^~]+)~~/g, "$1");
  // Séparateurs Markdown / tableaux
  text = text.replace(/\|/g, ", ");
  text = text.replace(/^[-=_]{3,}$/gm, " ");
  // Emojis et pictogrammes Unicode (y compris sélecteurs de variation)
  text = text.replace(
    /[\p{Extended_Pictographic}\p{Emoji_Presentation}]|\uFE0F|\u200D/gu,
    ""
  );
  // Espaces multiples et sauts de ligne
  text = text.replace(/\s+/g, " ").trim();
  // Ponctuation orpheline après nettoyage
  text = text.replace(/^[,;:]+\s*/, "").trim();

  return text;
}

/**
 * Découpeur incrémental : accumule les fragments streaming LLM et émet des
 * phrases prêtes à synthétiser au fil de l'eau dès qu'une borne de phrase
 * naturelle est atteinte.
 */
export class StreamingSentenceChunker {
  private buffer = "";
  private readonly minChunkChars: number;
  private readonly maxChunkChars: number;

  constructor(options?: { maxChunkChars?: number; minChunkChars?: number }) {
    this.minChunkChars = options?.minChunkChars ?? 22;
    this.maxChunkChars = options?.maxChunkChars ?? 220;
  }

  push(delta: string): string[] {
    if (!delta) return [];
    this.buffer += delta;
    const ready: string[] = [];

    while (true) {
      const splitIndex = this.findSplitIndex(this.buffer);
      if (splitIndex === -1) {
        break;
      }
      const rawChunk = this.buffer.slice(0, splitIndex + 1);
      this.buffer = this.buffer.slice(splitIndex + 1).trimStart();
      const cleaned = stripForSpeech(rawChunk);
      if (cleaned.length > 0) {
        ready.push(cleaned);
      }
    }

    return ready;
  }

  flush(): string[] {
    const cleaned = stripForSpeech(this.buffer);
    this.buffer = "";
    return cleaned.length > 0 ? [cleaned] : [];
  }

  reset(): void {
    this.buffer = "";
  }

  private findSplitIndex(buf: string): number {
    for (let i = 0; i < buf.length; i += 1) {
      const ch = buf[i];
      const next = buf[i + 1];

      // Saut de ligne fort
      if (ch === "\n" && i >= this.minChunkChars - 1) {
        return i;
      }

      // Fin de phrase (. ! ? …) suivie d'un espace ou fin de buffer long
      if (ch === "!" || ch === "?" || ch === "…" || ch === ".") {
        const atBoundary = next === " " || next === "\n" || next === "\t";
        if (!atBoundary) {
          continue;
        }
        if (ch === ".") {
          // Évite de couper les décimaux (3.14) ou abréviations courantes (M., Dr.)
          const prev = buf[i - 1];
          const afterSpace = buf[i + 2];
          if (/\d/.test(prev ?? "") && /\d/.test(afterSpace ?? "")) {
            continue;
          }
          const wordMatch = buf.slice(0, i).match(/([A-Za-zÀ-ÖØ-öø-ÿ°]+)$/);
          const lastWord = wordMatch?.[1]?.toLowerCase() ?? "";
          if (ABBREVIATIONS.has(lastWord)) {
            continue;
          }
        }
        if (i + 1 >= this.minChunkChars) {
          return i;
        }
      }

      // Virgule / deux-points / point-virgule uniquement pour débloquer un segment long
      if ((ch === ";" || ch === ":" || ch === ",") && i >= 90 && next === " ") {
        return i;
      }
    }

    // Coupe forcée sur un espace si le buffer dépasse la longueur max
    if (buf.length >= this.maxChunkChars) {
      const spaceIdx = buf.lastIndexOf(" ", this.maxChunkChars);
      if (spaceIdx > this.minChunkChars) {
        return spaceIdx;
      }
      return this.maxChunkChars - 1;
    }

    return -1;
  }
}

/** Consigne système d'oralité naturelle ajoutée lorsque `voiceMode: true`. */
export const VOICE_MODE_SYSTEM_INSTRUCTION = `
[MODE APPEL VOCAL EN TEMPS RÉEL]
Tu es actuellement en conversation vocale directe avec l'utilisateur.
Règles impératives de réponse orale :
- Réponds en phrases courtes, fluides et naturelles, adaptées à l'écoute à voix haute.
- N'utilise AUCUN Markdown (pas de **, pas de #, pas de listes à puces, pas de blocs de code, pas de tableaux).
- N'utilise AUCUN emoji ni symbole décoratif.
- Ne lis jamais d'URL brute mot à mot ; résume simplement la source si nécessaire.
- Va droit au but (1 à 3 phrases courtes par tour, sauf demande explicite de développement).
`.trim();
