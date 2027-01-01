import "server-only";

import {
  findActiveUsersByGitHubInstallationId,
  getGitHubInstallationAccessToken,
} from "@/lib/connectors/github/app-auth";
import { ensureFreshOAuthConnectionToken } from "@/lib/connectors/oauth-refresh";
import { getConnectorRefreshConfig } from "@/lib/connectors/provider-oauth-config";
import { isEncryptionConfigured } from "@/lib/mcp/encryption";
import { getActivePluginAccountRef } from "@/lib/plugins/core/server";
import type { PluginSecretResolver } from "@/lib/plugins/core/types";
import { getConnectionByRef } from "./accounts";
import { unpackCredential } from "./credential-envelope";
import {
  getIntegrationProvider,
  type IntegrationProviderId,
} from "./providers";
import { readAccessToken } from "./repository";

/**
 * Lecture du jeton d'un compte connecté :
 *  - `token` : jeton personnel statique stocké chiffré ;
 *  - `oauth` : rafraîchissement atomique à la demande via `ensureFreshOAuthConnectionToken` ;
 *  - `github_app` : génération d'un jeton d'installation éphémère (jamais persisté en clair).
 */

export type AccessTokenOutcome = {
  /** `null` quand aucune connexion utilisable n'existe : le plugin conseille, sans lever. */
  accessToken: string | null;
  /** Mode d'authentification de la ligne active (`token`, `oauth`, `github_app`). */
  authKind?: string;
  /** La ligne est indéchiffrable ou corrompue. */
  revoked: boolean;
  scopes: string;
};

const NOT_CONNECTED: AccessTokenOutcome = {
  accessToken: null,
  revoked: false,
  scopes: "",
};

export async function accessTokenForProvider(params: {
  accountRef?: string | null;
  provider: IntegrationProviderId;
  userId: string;
}): Promise<AccessTokenOutcome> {
  if (!isEncryptionConfigured()) {
    throw new Error(
      "Les intégrations externes sont momentanément indisponibles."
    );
  }
  const descriptor = getIntegrationProvider(params.provider);
  if (!descriptor) {
    return NOT_CONNECTED;
  }
  const row = await getConnectionByRef({
    accountRef: params.accountRef,
    provider: params.provider,
    userId: params.userId,
  });
  if (!row) {
    return NOT_CONNECTED;
  }
  if (row.authKind === "github_app" && row.installationId) {
    // R-01e (défense en profondeur) : n'émettre un jeton d'installation que si
    // cette ligne est l'UNIQUE propriétaire actif de l'installation en base.
    let activeOwners: Array<{ id: string; userId: string }>;
    try {
      activeOwners = await findActiveUsersByGitHubInstallationId(
        row.installationId
      );
    } catch (error) {
      console.warn(
        `[integrations] Refus émission jeton GitHub App (vérification propriété indisponible) installation=${row.installationId}`,
        error instanceof Error ? error.message : ""
      );
      return {
        accessToken: null,
        authKind: "github_app",
        revoked: true,
        scopes: row.scopes,
      };
    }
    const distinctUsers = new Set(activeOwners.map((owner) => owner.userId));
    if (distinctUsers.size !== 1 || !distinctUsers.has(params.userId)) {
      console.warn(
        `[integrations] Refus émission jeton GitHub App : propriété non unique pour installation=${row.installationId} (owners=${distinctUsers.size})`
      );
      return {
        accessToken: null,
        authKind: "github_app",
        revoked: true,
        scopes: row.scopes,
      };
    }

    const inst = await getGitHubInstallationAccessToken(row.installationId);
    if (!inst) {
      return {
        accessToken: null,
        authKind: "github_app",
        revoked: true,
        scopes: row.scopes,
      };
    }
    return {
      accessToken: inst.token,
      authKind: "github_app",
      revoked: false,
      scopes: row.scopes,
    };
  }
  if (row.authKind === "oauth") {
    const refreshed = await ensureFreshOAuthConnectionToken({
      config: getConnectorRefreshConfig(row.provider),
      row,
    });
    if (!refreshed.accessToken) {
      return {
        accessToken: null,
        authKind: "oauth",
        revoked: refreshed.needsReconnect,
        scopes: row.scopes,
      };
    }
    return {
      accessToken: refreshed.accessToken,
      authKind: "oauth",
      revoked: false,
      scopes: row.scopes,
    };
  }
  const accessToken = await readAccessToken(row);
  if (!accessToken) {
    return {
      accessToken: null,
      authKind: row.authKind,
      revoked: true,
      scopes: row.scopes,
    };
  }
  return {
    accessToken,
    authKind: row.authKind,
    revoked: false,
    scopes: row.scopes,
  };
}

const SECRET_SUFFIXES = new Set([
  "access_token",
  "auth_kind",
  "fields",
  "refresh_token",
]);

function parseAuthKey(
  key: string
): { id: IntegrationProviderId; suffix: string } | null {
  const dot = key.lastIndexOf(".");
  if (dot <= 0) {
    return null;
  }
  const suffix = key.slice(dot + 1);
  if (!SECRET_SUFFIXES.has(suffix)) {
    return null;
  }
  const id = key.slice(0, dot);
  if (!getIntegrationProvider(id)) {
    return null;
  }
  return { id: id as IntegrationProviderId, suffix };
}

export function createIntegrationSecretResolver(params: {
  accountRef?: string | null;
  userId: string;
}): PluginSecretResolver {
  return async (request) => {
    if (request.kind !== "auth") {
      return;
    }
    const matched = parseAuthKey(request.key);
    if (!matched) {
      return;
    }
    const resolvedRef =
      params.accountRef ?? getActivePluginAccountRef() ?? undefined;
    const provider = matched.id;
    if (matched.suffix === "auth_kind") {
      const row = await getConnectionByRef({
        accountRef: resolvedRef,
        provider,
        userId: params.userId,
      });
      return row?.authKind ?? undefined;
    }
    if (matched.suffix === "fields") {
      const row = await getConnectionByRef({
        accountRef: resolvedRef,
        provider,
        userId: params.userId,
      });
      const raw = row ? await readAccessToken(row) : null;
      if (!raw) {
        return;
      }
      return JSON.stringify(unpackCredential(raw).fields);
    }
    if (matched.suffix === "refresh_token") {
      throw new Error(
        "Le refresh token n'est jamais exposé à un outil : seul le porteur d'accès est délivré."
      );
    }
    const outcome = await accessTokenForProvider({
      accountRef: resolvedRef,
      provider,
      userId: params.userId,
    });
    if (!outcome.accessToken) {
      return;
    }
    return unpackCredential(outcome.accessToken).token || undefined;
  };
}
