import "server-only";

import { and, eq, isNull } from "drizzle-orm";
import { revokeGitHubInstallationCache } from "@/lib/connectors/github/app-auth";
import { purgeUserConnectorIndex } from "@/lib/connectors/index/store";
import { getConnectorDefinition } from "@/lib/connectors/registry";
import { dbReady } from "@/lib/db/queries/connection";
import { maiAppSessionApproval } from "@/lib/db/schema";
import { resolveAccount } from "@/lib/integrations/account";
import {
  getConnectionById,
  listActiveConnectionsForProvider,
  normalizeAccountAlias,
  promoteNextPrimaryConnection,
} from "@/lib/integrations/accounts";
import { packCredential } from "@/lib/integrations/credential-envelope";
import {
  getIntegrationProvider,
  type IntegrationDescriptor,
} from "@/lib/integrations/providers";
import {
  getPrimaryConnection,
  markConnectionRevoked,
  readAccessToken,
  storeConnection,
} from "@/lib/integrations/repository";
import {
  hasControlCharacter,
  validateTokenFields,
} from "@/lib/integrations/token-fields";
import { isEncryptionConfigured } from "@/lib/mcp/encryption";
import { safeFetchText } from "@/lib/web/safe-fetch";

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
  displayAlias?: string | null;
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
  const definition = getConnectorDefinition(descriptor.id);
  const allowsToken = definition
    ? definition.authModes.includes("token")
    : descriptor.authMode === "token";
  if (!allowsToken) {
    return {
      code: "invalid_request",
      message: `${descriptor.label} se connecte par consentement OAuth, pas par jeton.`,
      ok: false,
    };
  }
  if (!isEncryptionConfigured()) {
    return {
      code: "service_unavailable",
      message: "La connexion sécurisée est momentanément indisponible.",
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

  const displayAlias = normalizeAccountAlias(params.displayAlias);
  await storeConnection({
    accessToken: stored,
    accountEmail: identity.accountEmail,
    accountLabel: identity.accountLabel,
    ...(displayAlias === null ? {} : { displayAlias }),
    expiresAt: null,
    provider: descriptor.id,
    providerAccountId: identity.providerAccountId,
    refreshToken: null,
    scopes: "",
    userId: params.userId,
  });

  return {
    accountLabel: displayAlias ?? identity.accountLabel,
    descriptor,
    ok: true,
  };
}

export type DisconnectIntegrationResult =
  | {
      deletedIndexItems?: number;
      ok: true;
      message: string;
      revoked: boolean;
      revokedAtProvider?: boolean;
    }
  | {
      ok: false;
      code: "not_found";
      message: string;
    };

/** Révoque un compte (par `connectionId`, ou le principal). Ne purge l'index complet que si plus aucun compte actif ne subsiste. */
export async function disconnectIntegrationProvider(params: {
  connectionId?: string | null;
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

  const row = params.connectionId
    ? await getConnectionById({
        connectionId: params.connectionId,
        provider: descriptor.id,
        userId: params.userId,
      })
    : await getPrimaryConnection({
        provider: descriptor.id,
        userId: params.userId,
      });
  if (!row) {
    const purged = await purgeUserConnectorIndex({
      provider: descriptor.id,
      userId: params.userId,
    }).catch(() => ({ deletedItems: 0 }));
    return {
      deletedIndexItems: purged.deletedItems,
      message: `${descriptor.label} n'est pas connecté sur ce compte.`,
      ok: true,
      revoked: false,
      revokedAtProvider: false,
    };
  }

  let revokedAtProvider = false;
  if (row.authKind === "oauth" && descriptor.id === "google") {
    const token = await readAccessToken(row).catch(() => null);
    if (token) {
      const res = await safeFetchText(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`,
        {
          allowedProtocols: ["https:"],
          maxBytes: 4096,
          maxRedirects: 0,
          method: "POST",
          timeoutMs: 5000,
        }
      ).catch(() => ({ ok: false }));
      revokedAtProvider = res.ok;
    }
  }
  if (row.installationId) {
    await revokeGitHubInstallationCache(row.installationId).catch(() => {});
  }

  await markConnectionRevoked({ connectionId: row.id, userId: params.userId });
  await promoteNextPrimaryConnection({
    provider: descriptor.id,
    userId: params.userId,
  });
  const remaining = await listActiveConnectionsForProvider({
    provider: descriptor.id,
    userId: params.userId,
  });

  // Invalidation des approbations de session et purge de l'index uniquement
  // lorsqu'aucun autre compte actif ne subsiste pour ce connecteur.
  let deletedIndexItems = 0;
  if (remaining.length === 0) {
    const db = await dbReady().catch(() => null);
    if (db) {
      await db
        .update(maiAppSessionApproval)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(maiAppSessionApproval.userId, params.userId),
            eq(maiAppSessionApproval.appKey, `native:${descriptor.pluginId}`),
            isNull(maiAppSessionApproval.revokedAt)
          )
        )
        .catch(() => {});
    }
    const purged = await purgeUserConnectorIndex({
      provider: descriptor.id,
      userId: params.userId,
    }).catch(() => ({ deletedItems: 0 }));
    deletedIndexItems = purged.deletedItems;
  }

  const label = row.displayAlias ?? row.accountLabel ?? descriptor.label;
  return {
    deletedIndexItems,
    message:
      remaining.length > 0
        ? `Compte « ${label} » déconnecté (${remaining.length} autre(s) compte(s) ${descriptor.label} encore actif(s)).`
        : revokedAtProvider
          ? `${descriptor.label} déconnecté, jeton révoqué côté ${descriptor.label} et index supprimé.`
          : `${descriptor.label} déconnecté et index supprimé. Révoquez aussi l'accès depuis votre compte ${descriptor.label} si nécessaire.`,
    ok: true,
    revoked: true,
    revokedAtProvider,
  };
}
