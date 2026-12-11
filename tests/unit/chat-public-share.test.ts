import { describe, expect, it } from "vitest";
import {
  generatePublicChatToken,
  hashPublicChatToken,
} from "@/lib/chat/public-share";
import {
  estChatPublic,
  PUBLIC_CHAT_TOKEN_RE,
  sanitizePublicChatMessages,
} from "@/lib/chat/public-share-policy";

describe("Lot H — Lien public lecture seule d'une conversation", () => {
  it("génère un jeton >= 32 octets, le hache en SHA-256 et n'exempte que /c/<jeton> dans proxy", () => {
    const token = generatePublicChatToken();
    expect(token).toMatch(PUBLIC_CHAT_TOKEN_RE);
    const hash = hashPublicChatToken(token);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toBe(token);

    expect(estChatPublic(`/c/${token}`)).toBe(true);
    expect(estChatPublic("/c/trop-court")).toBe(false);
    expect(estChatPublic(`/c/${token}/../admin`)).toBe(false);
    expect(estChatPublic("/chat/12345678-1234-1234-1234-123456789012")).toBe(
      false
    );
  });

  it("filtre strictement les messages système, outils internes et pièces jointes privées", () => {
    const sanitized = sanitizePublicChatMessages([
      {
        createdAt: new Date("2026-09-01T10:00:00Z"),
        id: "m0",
        parts: [{ text: "Prompt système secret", type: "text" }],
        role: "system",
      },
      {
        createdAt: new Date("2026-09-01T10:01:00Z"),
        id: "m1",
        parts: [
          { text: "Bonjour mAI", type: "text" },
          {
            type: "file",
            url: "https://private.blob/uploads/user-1/secret.pdf",
          },
        ],
        role: "user",
      },
      {
        createdAt: new Date("2026-09-01T10:02:00Z"),
        id: "m2",
        parts: [
          { input: { key: "secret" }, type: "tool-invocation" },
          { text: "Voici ma réponse publique.", type: "text" },
        ],
        role: "assistant",
      },
    ]);

    expect(sanitized).toHaveLength(2);
    expect(sanitized[0]?.text).toBe("Bonjour mAI");
    expect(sanitized[1]?.text).toBe("Voici ma réponse publique.");
    expect(JSON.stringify(sanitized)).not.toContain("secret.pdf");
    expect(JSON.stringify(sanitized)).not.toContain("Prompt système");
    expect(JSON.stringify(sanitized)).not.toContain("tool-invocation");
  });
});
