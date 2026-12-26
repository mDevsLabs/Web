import { describe, expect, it } from "vitest";
import { deriveInitialChatTitle } from "@/lib/chat/initial-title";
import { applyOptimisticChatToPages } from "@/lib/chat/optimistic-history";

describe("Historique immédiat des conversations", () => {
  it("dérive un titre lisible propre à partir du premier message", () => {
    expect(deriveInitialChatTitle("   # Résumer   mon\nprojet  ")).toBe(
      "Résumer mon projet"
    );
    expect(deriveInitialChatTitle("")).toBe("Nouvelle discussion");
    expect(deriveInitialChatTitle("a".repeat(120)).length).toBeLessThanOrEqual(
      72
    );
  });

  it("insère immédiatement la conversation en tête de page 0 sans doublon", () => {
    const t1 = new Date("2026-12-24T10:00:00.000Z");
    const first = applyOptimisticChatToPages(
      undefined,
      { id: "chat-1", mode: "agent", title: "Analyser le dépôt" },
      t1
    );
    expect(first).toHaveLength(1);
    expect(first[0].chats).toHaveLength(1);
    expect(first[0].chats[0].id).toBe("chat-1");
    expect(first[0].chats[0].title).toBe("Analyser le dépôt");

    // Un second appel sur le même id ne crée jamais de doublon.
    const dedup = applyOptimisticChatToPages(
      first,
      { id: "chat-1", mode: "agent", title: "Analyser le dépôt" },
      t1
    );
    expect(dedup[0].chats).toHaveLength(1);
  });
});
