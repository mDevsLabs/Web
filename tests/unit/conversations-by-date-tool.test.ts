import { describe, expect, it } from "vitest";
import { getAccountProfileTool } from "@/lib/ai/tools/get-account-profile";
import { formatLocalToday } from "@/lib/ai/tools/get-conversations-by-date";

describe("outils IA de compte", () => {
  it("retourne un profil sûr avec téléphone masqué et sans secret", async () => {
    const toolDef = getAccountProfileTool({
      maiUser: {
        avatarUrl: "https://example.com/a.png",
        phone: "+33612345678",
        tier: "pro",
        username: "mathias",
      },
    });
    const output = await toolDef.execute?.(
      {},
      {
        abortSignal: new AbortController().signal,
        context: {},
        messages: [],
        toolCallId: "test-call",
      }
    );
    expect(output).toEqual({
      hasAvatar: true,
      phoneMasked: "••••••••5678",
      tier: "pro",
      username: "mathias",
    });
  });

  it("formate la date locale courante en AAAA-MM-JJ", () => {
    expect(formatLocalToday("Europe/Paris")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
