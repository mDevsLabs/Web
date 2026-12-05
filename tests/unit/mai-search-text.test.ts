import { describe, expect, it } from "vitest";
import {
  cleanSearchSnippet,
  cleanSearchText,
  decodeHtmlEntities,
  formatRelativeAge,
} from "@/lib/search/text";

describe("nettoyage des extraits de recherche", () => {
  it("retire les balises d'un flux Google News encodé deux fois", () => {
    const raw =
      '&lt;a href="https://news.google.com/rss/articles/CBMi"&gt;Sondage 2027&lt;/a&gt;' +
      "&lt;ol&gt;&lt;li&gt;Premier tour&lt;/li&gt;&lt;/ol&gt;";
    const cleaned = cleanSearchText(raw);
    expect(cleaned).toBe("Sondage 2027 Premier tour");
    expect(cleaned).not.toContain("<");
    expect(cleaned).not.toContain("href");
  });

  it("décode les entités nommées et numériques", () => {
    expect(decodeHtmlEntities("&amp;lt;b&amp;gt;")).toBe("<b>");
    expect(cleanSearchText("Caf&eacute; &#8212; cr&egrave;me")).toContain(
      "Café"
    );
    expect(cleanSearchText("Caf&eacute;")).not.toContain("&");
  });

  it("supprime les URL nues et les attributs orphelins", () => {
    const cleaned = cleanSearchText(
      'Voir target="_blank" rel="noopener" https://exemple.test/article pour la suite'
    );
    expect(cleaned).toBe("Voir pour la suite");
  });

  it("normalise les espaces laissés par les balises", () => {
    expect(cleanSearchText("  un   <b>deux</b>\n\n trois ")).toBe(
      "un deux trois"
    );
  });

  it("borne l'extrait sur une frontière de mot", () => {
    const snippet = cleanSearchSnippet(
      "Un résumé suffisamment long pour devoir être coupé proprement sans casser un mot",
      40
    );
    expect(snippet.length).toBeLessThanOrEqual(41);
    expect(snippet.endsWith("…")).toBe(true);
    expect(snippet).not.toMatch(/ [a-z]$/);
  });
});

describe("âge relatif d'une actualité", () => {
  const now = Date.parse("2026-12-05T12:00:00.000Z");

  it("formate les heures et les jours", () => {
    expect(formatRelativeAge("2026-12-05T09:00:00.000Z", now)).toBe(
      "il y a 3 h"
    );
    expect(formatRelativeAge("2026-12-02T12:00:00.000Z", now)).toBe(
      "il y a 3 j"
    );
  });

  it("ignore une date illisible", () => {
    expect(formatRelativeAge("pas une date", now)).toBe("");
    expect(formatRelativeAge(undefined, now)).toBe("");
  });
});
