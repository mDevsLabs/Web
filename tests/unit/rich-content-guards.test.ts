import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildIcs } from "@/lib/ai/ics";
import { sanitizeNotificationLink } from "@/lib/notifications/link";
import {
  formatSummarySourceCitations,
  type SummarySource,
} from "@/lib/search/summary-stream";

// Gardes de rendu issues de l'audit : chacune correspond à une valeur qui
// traversait l'interface jusqu'à un `href`, une ligne ICS ou un lien Markdown.

describe("sanitizeNotificationLink (F-12)", () => {
  it("accepte un chemin interne", () => {
    expect(sanitizeNotificationLink("/chat/abc?x=1#top")).toBe(
      "/chat/abc?x=1#top"
    );
  });

  it("refuse schémas, protocol-relatif et barre inversée", () => {
    expect(sanitizeNotificationLink("javascript:alert(1)")).toBeNull();
    expect(sanitizeNotificationLink("https://evil.com")).toBeNull();
    expect(sanitizeNotificationLink("data:text/html,<script>")).toBeNull();
    expect(sanitizeNotificationLink("//evil.com")).toBeNull();
    expect(sanitizeNotificationLink("/\\evil.com")).toBeNull();
  });

  it("refuse tout ce qui n'est pas une chaîne ou contient un contrôle", () => {
    expect(sanitizeNotificationLink(null)).toBeNull();
    expect(sanitizeNotificationLink(42)).toBeNull();
    expect(sanitizeNotificationLink("/chat\u0000")).toBeNull();
    expect(sanitizeNotificationLink("/chat\r\nSet-Cookie: x")).toBeNull();
  });
});

describe("journal MCP (F-24)", () => {
  it("ne persiste aucun payload, même rédigé", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../../lib/db/queries/mcp.ts", import.meta.url)),
      "utf8"
    );
    expect(source).toContain("inputPayload: null");
    expect(source).toContain("outputPayload: null");
    expect(source).not.toContain("inputPayload: redactMcpValue");
    expect(source).not.toContain("outputPayload: redactMcpValue");
  });
});

describe("buildIcs — ATTENDEE (F-29)", () => {
  const base = {
    start: new Date("2026-12-07T10:00:00Z"),
    title: "Réunion",
  };

  it("n'injecte aucune propriété via une adresse CRLF", () => {
    const ics = buildIcs({
      ...base,
      attendees: ["a@b.com\r\nSUMMARY:Hacked"],
    });
    expect(ics).not.toContain("SUMMARY:Hacked");
    expect(ics).not.toContain("ATTENDEE");
  });

  it("conserve une adresse valide", () => {
    const ics = buildIcs({ ...base, attendees: ["a@b.com"] });
    expect(ics).toContain("ATTENDEE;CN=a@b.com:mailto:a@b.com");
  });
});

describe("formatSummarySourceCitations (F-31)", () => {
  const source = (url: string): SummarySource => ({
    domain: "example.com",
    id: "s1",
    title: "Titre",
    type: "web",
    url,
  });

  it("encode les parenthèses pour ne pas casser le lien Markdown", () => {
    const out = formatSummarySourceCitations("Voir [Source 1].", [
      source("https://example.com/a)b"),
    ]);
    expect(out).toContain("https://example.com/a%29b");
    // La parenthèse brute ne doit plus apparaître dans la cible du lien.
    expect(out).not.toContain("https://example.com/a)b");
  });

  it("écarte une URL non HTTP(S)", () => {
    const out = formatSummarySourceCitations("Voir [Source 1].", [
      source("javascript:alert(1)"),
    ]);
    expect(out).toBe("Voir [Source 1].");
  });
});
