import { describe, expect, it, vi } from "vitest";

// BUG-M24 : `format=pdf` empruntait la branche HTML et renvoyait du
// `text/html` nommé `.html`. L'export doit produire un vrai document PDF.

vi.mock("@/lib/auth/session", () => ({
  getMaiUser: async () => ({
    email: "eleve@test.local",
    id: "user-1",
    tier: "Free",
    username: "eleve",
  }),
}));

vi.mock("@/lib/agent/channel", () => ({
  chatOwnerMatches: () => true,
}));

vi.mock("@/lib/chat/security", () => ({
  isChatUnlockedForUser: async () => true,
}));

vi.mock("@/lib/db/queries", () => ({
  getChatById: async () => ({
    id: "chat-1",
    projectId: null,
    tags: [],
    title: "Conversation de test",
    userId: "user-1",
    visibility: "private",
  }),
  getMessagesByChatId: async () => [
    {
      createdAt: new Date("2026-12-01T10:00:00Z"),
      parts: [
        { text: "Bonjour, peux-tu m'expliquer les tests ?", type: "text" },
      ],
      role: "user",
    },
    {
      createdAt: new Date("2026-12-01T10:01:00Z"),
      parts: [
        { text: "Bien sûr : un test vérifie un comportement.", type: "text" },
      ],
      role: "assistant",
    },
  ],
}));

import { GET } from "@/app/(chat)/api/chats/[id]/export/route";

describe("Export de conversation au format PDF (BUG-M24)", () => {
  it("renvoie un document PDF réel, jamais du HTML", async () => {
    const response = await GET(
      new Request("https://test.local/api/chats/chat-1/export?format=pdf"),
      { params: Promise.resolve({ id: "chat-1" }) }
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toContain(
      'filename="chat-chat-1.pdf"'
    );

    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("conserve la branche HTML pour un aperçu imprimable", async () => {
    const response = await GET(
      new Request("https://test.local/api/chats/chat-1/export?format=html"),
      { params: Promise.resolve({ id: "chat-1" }) }
    );

    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("content-disposition")).toContain(".html");
  });
});
