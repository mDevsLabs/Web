import type { LanguageModel } from "ai";

/**
 * Simulateurs IA locaux (zéro appel réseau) utilisés par le mode Aperçu Dev
 * (`isDevNoAiEnabled()`).
 *
 * Permet de tester tous les visuels (streaming Markdown, blocs de code, titres,
 * synthèse de recherche, génération d'images, lecteur audio, traduction) sans
 * jamais consommer de crédit ni contacter OpenRouter, CometAPI ou DeepL.
 */

const MOCK_USAGE = {
  inputTokens: { cacheRead: 0, cacheWrite: 0, noCache: 0, total: 0 },
  outputTokens: { reasoning: 0, text: 0, total: 0 },
};

function extractLastUserSnippet(prompt: unknown): string {
  if (!Array.isArray(prompt)) {
    return "";
  }
  for (let i = prompt.length - 1; i >= 0; i--) {
    const entry = prompt[i] as { content?: unknown; role?: unknown };
    if (entry?.role !== "user") {
      continue;
    }
    if (typeof entry.content === "string") {
      return entry.content.trim().slice(0, 140);
    }
    if (Array.isArray(entry.content)) {
      const text = entry.content
        .map((part) => {
          if (typeof part === "string") {
            return part;
          }
          if (
            part &&
            typeof part === "object" &&
            typeof (part as { text?: unknown }).text === "string"
          ) {
            return (part as { text: string }).text;
          }
          return "";
        })
        .join(" ")
        .trim();
      if (text) {
        return text.slice(0, 140);
      }
    }
  }
  return "";
}

function buildDevMarkdownResponse(modelId: string, prompt: unknown): string {
  const snippet = extractLastUserSnippet(prompt);
  const quotedSnippet = snippet
    ? `> **Message reçu :** ${snippet.replace(/\n+/g, " ")}\n\n`
    : "";

  return [
    "### Mode Aperçu Dev — IA simulée",
    "",
    quotedSnippet +
      `Aucune requête externe n'a été envoyée (modèle demandé : \`${modelId}\`).`,
    "",
    "- **Navigation complète** : toutes les vues et fonctionnalités sont accessibles sans connexion.",
    "- **Rendu visuel** : Markdown, listes, citations et blocs de code fonctionnent comme en production.",
    "- **Zéro coût** : OpenRouter, CometAPI et DeepL sont interceptés localement.",
    "",
    "```ts",
    "// Pour réactiver les vrais appels IA en local :",
    "// MAI_DEV_AI_LIVE=true pnpm dev",
    "```",
  ].join("\n");
}

/**
 * Crée un `LanguageModel` AI SDK v3 100 % local qui ne fait aucun appel réseau.
 */
export function createDevNoAiLanguageModel(
  modelId: string,
  options?: { kind?: "chat" | "title" }
): LanguageModel {
  const isTitle = options?.kind === "title";

  return {
    defaultObjectGenerationMode: "tool",
    doGenerate: async ({ prompt }: { prompt: unknown }) => ({
      content: [
        {
          text: isTitle
            ? "Aperçu visuel (Mode Dev)"
            : buildDevMarkdownResponse(modelId, prompt),
          type: "text",
        },
      ],
      finishReason: "stop",
      usage: MOCK_USAGE,
      warnings: [],
    }),
    doStream: async ({ prompt }: { prompt: unknown }) => {
      const text = isTitle
        ? "Aperçu visuel (Mode Dev)"
        : buildDevMarkdownResponse(modelId, prompt);
      const chunks = text.match(/\S+\s*|\n+/g) ?? [text];

      return {
        stream: new ReadableStream({
          async start(controller) {
            controller.enqueue({ id: "dev-t1", type: "text-start" });
            for (const chunk of chunks) {
              controller.enqueue({
                delta: chunk,
                id: "dev-t1",
                type: "text-delta",
              });
              await new Promise((resolve) => setTimeout(resolve, 6));
            }
            controller.enqueue({ id: "dev-t1", type: "text-end" });
            controller.enqueue({
              finishReason: "stop",
              type: "finish",
              usage: MOCK_USAGE,
            });
            controller.close();
          },
        }),
      };
    },
    modelId: `dev-no-ai:${modelId}`,
    provider: "dev-no-ai",
    specificationVersion: "v3",
    supportedUrls: {},
  } as unknown as LanguageModel;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Génère une image SVG locale en data URL pour tester l'interface Images sans
 * jamais appeler CometAPI.
 */
export function createDevNoAiImageDataUrl(params: {
  height: number;
  modelId: string;
  prompt: string;
  width: number;
}): string {
  const w = Math.max(256, Math.min(2048, Math.round(params.width || 1024)));
  const h = Math.max(256, Math.min(2048, Math.round(params.height || 1024)));
  const safePrompt = escapeXml(params.prompt.trim().slice(0, 72) || "Aperçu");
  const safeModel = escapeXml(params.modelId || "dev-no-ai");
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    "<defs>",
    '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">',
    '<stop offset="0%" stop-color="#18181b"/>',
    '<stop offset="100%" stop-color="#27272a"/>',
    "</linearGradient>",
    "</defs>",
    `<rect width="${w}" height="${h}" fill="url(#bg)"/>`,
    `<rect x="32" y="32" width="${w - 64}" height="${h - 64}" rx="24" fill="none" stroke="#52525b" stroke-width="2" stroke-dasharray="10 8"/>`,
    `<text x="50%" y="44%" text-anchor="middle" fill="#fafafa" font-family="system-ui, sans-serif" font-size="32" font-weight="600">Mode Aperçu Dev — Image simulée</text>`,
    `<text x="50%" y="52%" text-anchor="middle" fill="#d4d4d8" font-family="system-ui, sans-serif" font-size="20">${safePrompt}</text>`,
    `<text x="50%" y="60%" text-anchor="middle" fill="#a1a1aa" font-family="monospace" font-size="16">${safeModel} · ${w}×${h}</text>`,
    "</svg>",
  ].join("");

  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

/**
 * Génère un fichier WAV PCM 16-bit mono valide (0,4 s de silence doux) en
 * mémoire pour tester le lecteur Audio sans appeler OpenRouter Speech.
 */
export function createDevNoAiAudioDataUrl(): string {
  const sampleRate = 8000;
  const durationSeconds = 0.4;
  const numSamples = Math.floor(sampleRate * durationSeconds);
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buffer.writeUInt16LE(2, 32); // block align
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  // Les octets audio restent à 0 (silence propre, lisible par tous les navigateurs).

  return `data:audio/wav;base64,${buffer.toString("base64")}`;
}
