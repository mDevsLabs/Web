import "server-only";

import { resolveAccount } from "@/lib/integrations/account";
import { packCredential } from "@/lib/integrations/credential-envelope";
import {
  getIntegrationProvider,
  type IntegrationDescriptor,
} from "@/lib/integrations/providers";
import {
  getPrimaryConnection,
  markConnectionRevoked,
  storeConnection,
} from "@/lib/integrations/repository";
import {
  hasControlCharacter,
  validateTokenFields,
} from "@/lib/integrations/token-fields";
import { isEncryptionConfigured } from "@/lib/mcp/encryption";

export type TokenConnectionErrorCode =
  "not_found" | "invalid_request" | "service_unavailable";

export type ConnectIntegrationTokenResult =
  | {
      ok: true;
      accountLabel: string | null;
      descriptor: IntegrationDescriptor;
    }
  | {
      ok: false;
      code: TokenConnectionErrorCode;
      message: string;
    };

/**
 * Valide un jeton personnel auprès du fournisseur puis l'enregistre chiffré
 * pour le compte mAI. Partagé entre `/api/integration/[provider]/token` et
 * `/api/code/plugins/[id]`.
 */
export async function connectIntegrationWithToken(params: {
  fields?: unknown;
  provider: string;
  token: string;
  userId: string;
}): Promise<ConnectIntegrationTokenResult> {
  const descriptor = getIntegrationProvider(params.provider);
  if (!descriptor) {
    return {
      code: "not_found",
      message: `Connecteur inconnu : « ${params.provider} ».`,
      ok: false,
    };
  }
  if (descriptor.authMode !== "token") {
    return {
      code: "invalid_request",
      message: `${descriptor.label} se connecte par consentement OAuth, pas par jeton.`,
      ok: false,
    };
  }
  if (!isEncryptionConfigured()) {
    return {
      code: "service_unavailable",
      message:
        "Le coffre de secrets n'est pas configuré sur cette instance : MCP_ENCRYPTION_KEY doit être posée sur le serveur.",
      ok: false,
    };
  }

  const token = params.token.trim();
  if (!token) {
    return {
      code: "invalid_request",
      message: "Jeton manquant.",
      ok: false,
    };
  }
  const minLength = descriptor.token?.minLength ?? 8;
  const maxLength = descriptor.token?.maxLength ?? 500;
  if (token.length < minLength || token.length > maxLength) {
    return {
      code: "invalid_request",
      message: `Le jeton doit contenir entre ${minLength} et ${maxLength} caractères.`,
      ok: false,
    };
  }
  if (hasControlCharacter(token) || token.startsWith("mai-cred.v1.")) {
    return {
      code: "invalid_request",
      message: "Jeton refusé.",
      ok: false,
    };
  }

  const fields = validateTokenFields(
    descriptor.token?.fields ?? [],
    params.fields
  );
  if (!fields.ok) {
    return {
      code: "invalid_request",
      message: fields.error,
      ok: false,
    };
  }

  const stored =
    descriptor.token?.fields && descriptor.token.fields.length > 0
      ? packCredential(token, fields.fields)
      : token;

  const identity = await resolveAccount(descriptor, stored);
  if (!identity) {
    return {
      code: "invalid_request",
      message: descriptor.token?.fields?.length
        ? `Jeton refusé par ${descriptor.label}. Vérifiez les champs et que le jeton est actif.`
        : `Jeton refusé par ${descriptor.label}. Vérifiez qu'il est valide et actif.`,
      ok: false,
    };
  }

  await storeConnection({
    accessToken: stored,
    accountEmail: identity.accountEmail,
    accountLabel: identity.accountLabel,
    expiresAt: null,
    provider: descriptor.id,
    providerAccountId: identity.providerAccountId,
    refreshToken: null,
    scopes: "",
    userId: params.userId,
  });

  return {
    accountLabel: identity.accountLabel,
    descriptor,
    ok: true,
  };
}

export type DisconnectIntegrationResult =
  | {
      ok: true;
      message: string;
      revoked: boolean;
    }
  | {
      ok: false;
      code: "not_found";
      message: string;
    };

/** Révoque la connexion principale d'un fournisseur pour un utilisateur. */
export async function disconnectIntegrationProvider(params: {
  provider: string;
  userId: string;
}): Promise<DisconnectIntegrationResult> {
  const descriptor = getIntegrationProvider(params.provider);
  if (!descriptor) {
    return {
      code: "not_found",
      message: `Connecteur inconnu : « ${params.provider} ».`,
      ok: false,
    };
  }

  const row = await getPrimaryConnection({
    provider: descriptor.id,
    userId: params.userId,
  });
  if (!row) {
    return {
      message: `${descriptor.label} n'est pas connecté sur ce compte.`,
      ok: true,
      revoked: false,
    };
  }

  await markConnectionRevoked({ connectionId: row.id, userId: params.userId });
  return {
    message: `${descriptor.label} déconnecté d'ici. Révoquez aussi le jeton depuis votre compte ${descriptor.label} si nécessaire.`,
    ok: true,
    revoked: true,
  };
}
