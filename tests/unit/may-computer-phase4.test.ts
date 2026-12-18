import { describe, expect, it, vi } from "vitest";
import {
  computerBrowserAction,
  containsCredentialOrPaymentIntent,
  validatePublicBrowserUrl,
} from "@/lib/may/computer/browser";
import { InstaboxVmClient } from "@/lib/may/computer/instabox-client";

vi.mock("@/lib/db/queries/connection", () => ({
  dbReady: vi.fn(async () => ({
    insert: () => ({
      values: () => ({
        catch: async () => {},
      }),
    }),
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [],
        }),
      }),
    }),
    update: () => ({
      set: () => ({
        where: async () => {},
      }),
    }),
  })),
}));

describe("Phase 4 — Navigateur invisible et sécurité web publique", () => {
  it("bloque les adresses privées, locales, métadonnées cloud et IP de l'hôte VM", async () => {
    expect((await validatePublicBrowserUrl("http://127.0.0.1:8080")).ok).toBe(
      false
    );
    expect(
      (
        await validatePublicBrowserUrl(
          "http://169.254.169.254/latest/meta-data"
        )
      ).ok
    ).toBe(false);
    expect((await validatePublicBrowserUrl("http://localhost:3000")).ok).toBe(
      false
    );
    expect(
      (await validatePublicBrowserUrl("http://internal.service.local")).ok
    ).toBe(false);
  });

  it("refuse toute tentative de connexion, création de compte, identifiant ou paiement", () => {
    const auth = containsCredentialOrPaymentIntent({
      fields: { "#password": "secret123", "#username": "alice" },
      url: "https://example.com/login",
    });
    expect(auth.kind).toBe("auth");
    expect(auth.reason).toContain("connecteurs mAI");

    const pay = containsCredentialOrPaymentIntent({
      fields: { "#card-number": "4111111111111111" },
      url: "https://shop.example.com/checkout",
    });
    expect(pay.kind).toBe("payment");
  });

  it("arrête proprement sur CAPTCHA sans jamais tenter de contournement", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/v1/machines")) {
        return new Response(
          JSON.stringify([
            { id: "vm-shared", name: "mai-may-computer", status: "running" },
          ]),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          exitCode: 0,
          stderr: "",
          stdout: JSON.stringify({
            authFormDetected: false,
            captchaDetected: true,
            finalUrl: "https://example.com/",
            links: [],
            ok: true,
            paymentFormDetected: false,
            text: "Please verify you are human",
            title: "Just a moment...",
          }),
        }),
        { status: 200 }
      );
    });

    const client = new InstaboxVmClient({
      apiKey: "ibk_test",
      fetch: mockFetch as unknown as typeof fetch,
    });

    const res = await computerBrowserAction({
      action: "open",
      client,
      sessionId: "sess-1",
      url: "https://example.com",
      userId: "user-1",
    });
    expect(res.ok).toBe(false);
    expect(res.captchaDetected).toBe(true);
    expect(res.message).toContain("CAPTCHA");
  });
});
