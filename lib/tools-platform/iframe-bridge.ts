import { z } from "zod";

/**
 * Pont `postMessage` typé pour les interfaces isolées des Applications de la communauté (Q22).
 *
 * Inspiré de `lib/security/sandbox.ts` :
 *  - L'iframe n'a aucun accès aux cookies, au DOM hôte ni aux secrets.
 *  - Tout message entrant doit provenir EXACTEMENT de `iframe.contentWindow`
 *    ET de l'origine HTTPS déclarée dans le manifeste (`expectedOrigin`).
 *  - Les appels d'outils déclenchés depuis l'iframe passent par l'API serveur
 *    mAI qui applique permissions, quotas et approbations.
 */

export const MAI_APP_IFRAME_SANDBOX = "allow-scripts allow-forms";

export const iframeToHostMessageSchema = z.discriminatedUnion("type", [
  z.object({
    protocol: z.literal("mai-app-bridge/1"),
    type: z.literal("mai:ready"),
  }),
  z.object({
    args: z.record(z.string(), z.unknown()).default({}),
    protocol: z.literal("mai-app-bridge/1"),
    requestId: z.string().min(1).max(64),
    toolId: z.string().min(1).max(80),
    type: z.literal("mai:invoke_action"),
  }),
]);

export type IframeToHostMessage = z.infer<typeof iframeToHostMessageSchema>;

export type HostToIframeMessage =
  | {
      protocol: "mai-app-bridge/1";
      theme: "light" | "dark";
      type: "mai:theme";
    }
  | {
      data?: unknown;
      error?: string;
      ok: boolean;
      protocol: "mai-app-bridge/1";
      requestId: string;
      type: "mai:action_result";
    };

export function validateIframeMessage(params: {
  event: MessageEvent;
  expectedOrigin: string;
  iframeWindow: Window | null;
}): IframeToHostMessage | null {
  if (!params.iframeWindow || params.event.source !== params.iframeWindow) {
    return null;
  }
  if (params.event.origin !== params.expectedOrigin) {
    return null;
  }
  const parsed = iframeToHostMessageSchema.safeParse(params.event.data);
  return parsed.success ? parsed.data : null;
}

export function extractSafeIframeOrigin(entryUrl: string): string | null {
  try {
    const parsed = new URL(entryUrl);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}
