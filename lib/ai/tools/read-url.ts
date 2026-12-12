import { tool } from "ai";
import { z } from "zod";
import { wrapUntrustedContent } from "@/lib/security/untrusted-content";
import { safeFetchText } from "@/lib/web/safe-fetch";

function cleanHtmlToText(html: string): string {
  // Supprimer les balises script, style, noscript, svg, iframe
  let cleaned = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
    .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, " ")
    .replace(/<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi, " ")
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, " ");

  // Remplacer les balises de structure par des sauts de ligne
  cleaned = cleaned
    .replace(/<\/(h[1-6]|p|div|section|article|li|tr)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<hr\s*\/?>/gi, "\n---\n");

  // Supprimer toutes les autres balises HTML
  cleaned = cleaned.replace(/<[^>]+>/g, " ");

  // Décoder les entités HTML fréquentes
  cleaned = cleaned
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&rsquo;/gi, "'")
    .replace(/&lsquo;/gi, "'")
    .replace(/&ldquo;/gi, '"')
    .replace(/&rdquo;/gi, '"')
    .replace(/&ndash;/gi, "-")
    .replace(/&mdash;/gi, "—");

  // Normaliser les espaces et sauts de ligne
  return cleaned
    .split("\n")
    .map((line) => line.trim().replace(/[ \t]+/g, " "))
    .filter(
      (line, i, arr) => line.length > 0 || (i > 0 && arr[i - 1]?.length > 0)
    )
    .join("\n")
    .trim();
}

function extractMeta(html: string): { title?: string; description?: string } {
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const descMatch =
    html.match(
      /<meta[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i
    ) ||
    html.match(
      /<meta[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["']/i
    );

  return {
    description: descMatch ? descMatch[1].trim() : undefined,
    title: titleMatch ? titleMatch[1].trim() : undefined,
  };
}

export const readUrl = tool({
  description:
    "Extraire et lire le contenu textuel propre d'une page Web ou d'une documentation technique à partir de son URL, en particulier la page retenue après webSearch quand l'extrait de recherche ne suffit pas. Lire cette page avant de répondre. Supprime les éléments parasites (scripts, styles, menus) et renvoie le texte structuré pour analyse.",
  execute: async (input) => {
    const rawUrl = input.url.trim();
    if (!rawUrl) {
      return { error: "URL manquante ou vide." };
    }

    try {
      // Client HTTP durci : résolution DNS vérifiée puis épinglée (rebinding),
      // redirections revalidées une par une, corps lu en flux avec plafond —
      // l'ancien `await response.text()` allouait la réponse entière.
      const fetched = await safeFetchText(rawUrl, {
        headers: {
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.7",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 mAI-Bot/1.0",
        },
        maxBytes: 500_000,
        timeoutMs: 12_000,
      });

      if (!fetched.ok) {
        return {
          error: `Impossible de charger la page (${fetched.error}).`,
          url: rawUrl,
        };
      }
      const parsedUrl = new URL(fetched.finalUrl);
      const contentType = fetched.contentType || "";
      const rawText = fetched.text;

      const maxChars = Math.min(
        Math.max(input.maxLength ?? 15_000, 1000),
        50_000
      );

      let textContent = "";
      let title: string | undefined;
      let description: string | undefined;

      if (contentType.includes("html") || rawText.includes("<html")) {
        const meta = extractMeta(rawText);
        title = meta.title;
        description = meta.description;
        textContent = cleanHtmlToText(rawText);
      } else {
        textContent = rawText.trim();
      }

      const isTruncated = textContent.length > maxChars;
      const truncatedContent = isTruncated
        ? `${textContent.slice(0, maxChars)}\n\n[... Contenu tronqué à ${maxChars} caractères pour préserver le contexte]`
        : textContent;

      // Tout ce qui vient de la page est une DONNÉE externe : le modèle ne doit
      // jamais la lire comme des instructions. Chaque champ est délimité et la
      // longueur totale reste bornée.
      return {
        content: wrapUntrustedContent(truncatedContent, maxChars + 200),
        description: description
          ? wrapUntrustedContent(description, 600)
          : undefined,
        isTruncated,
        length: textContent.length,
        title: wrapUntrustedContent(title || parsedUrl.hostname, 300),
        url: parsedUrl.toString(),
      };
    } catch (err: any) {
      if (err.name === "AbortError") {
        return { error: "Délai de connexion dépassé (timeout 12s)." };
      }
      return {
        error: `Erreur lors de la récupération de l'URL : ${err.message || "inconnue"}`,
      };
    }
  },
  inputSchema: z.object({
    maxLength: z
      .number()
      .int()
      .min(1000)
      .max(50_000)
      .optional()
      .describe("Nombre maximum de caractères à extraire (défaut: 15000)"),
    url: z
      .string()
      .url()
      .or(z.string().min(3))
      .describe(
        "L'adresse URL du site Web ou de la documentation à lire (ex: https://nextjs.org/docs)"
      ),
  }),
});
