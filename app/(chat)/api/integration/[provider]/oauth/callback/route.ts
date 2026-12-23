import { eq } from "drizzle-orm";
import { type NextRequest, NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { fetchGitHubInstallationDetails } from "@/lib/connectors/github/app-auth";
import {
  connectorCallbackUrl,
  consumeConnectorOAuthTransaction,
  exchangeConnectorOAuthCode,
} from "@/lib/connectors/oauth-engine";
import { resolveSpecialOAuthIdentity } from "@/lib/connectors/oauth-identity";
import { getConnectorOAuthSpec } from "@/lib/connectors/provider-oauth-config";
import { getConnectorDefinition } from "@/lib/connectors/registry";
import { dbReady } from "@/lib/db/queries/connection";
import { integrationConnection } from "@/lib/db/schema";
import { resolveAccount } from "@/lib/integrations/account";
import { getIntegrationProvider } from "@/lib/integrations/providers";
import { internalUrl } from "@/lib/integrations/redirect";
import { storeConnection } from "@/lib/integrations/repository";
import {
  consumeOauthNonce,
  openNonceCookie,
  openState,
  stateCookieName,
} from "@/lib/plugins/core/oauth-state";
import { timingSafeCompare } from "@/lib/security/timing";

/**
 * GET /api/integration/[provider]/oauth/callback
 * Callback OAuth 2.0 (+ PKCE) et GitHub App.
 * Protection anti-CSRF : session + cookie de double soumission signé + state
 * lié à l'utilisateur + consommation atomique du nonce Redis.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> }
) {
  const auth = await requireUser();
  if (!auth) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour finaliser la connexion.",
    });
  }

  const { provider } = await params;
  const def = getConnectorDefinition(provider);
  const descriptor = getIntegrationProvider(provider);
  if (!(def && descriptor)) {
    return errorResponse("not_found", { message: "Connecteur inconnu." });
  }

  const providerKey = `connector_${provider}`;
  const base = request.nextUrl.basePath ?? "";
  const fail = (message: string) => {
    const res = NextResponse.redirect(
      internalUrl(request.nextUrl, `/tools/plugins/${def.pluginId}`, {
        error: message,
      })
    );
    res.cookies.set({
      maxAge: 0,
      name: stateCookieName(providerKey),
      path: `${base}/api/integration`,
      value: "",
    });
    return res;
  };

  const state = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");
  const installationId = request.nextUrl.searchParams.get("installation_id");
  const providerError = request.nextUrl.searchParams.get("error");

  const rawCookie = request.cookies.get(stateCookieName(providerKey))?.value;
  const nonce = openNonceCookie(rawCookie, {
    provider: providerKey,
    userId: auth.userId,
  });
  if (!nonce) {
    return fail(
      "Session de connexion expirée ou origine différente de l'URL de retour configurée. Lancez la connexion depuis le domaine principal."
    );
  }

  const payload = openState(state, {
    nonce,
    provider: `connector:${provider}`,
  });
  if (!(payload && timingSafeCompare(auth.userId, payload.u))) {
    return fail("État de connexion incompatible. Recommencez.");
  }
  if (!(await consumeOauthNonce(payload.n))) {
    return fail("Cet état de connexion a déjà été utilisé. Recommencez.");
  }
  if (providerError) {
    return fail(`Autorisation refusée par ${def.label}.`);
  }

  try {
    // 1. Installation GitHub App
    if (
      provider === "github" &&
      installationId &&
      /^\d+$/.test(installationId)
    ) {
      const details = await fetchGitHubInstallationDetails(installationId);
      const stored = await storeConnection({
        accessToken: `gh-app-installation:${installationId}`,
        accountEmail: null,
        accountLabel:
          details?.accountLogin ?? `Installation #${installationId}`,
        expiresAt: null,
        provider: "github",
        providerAccountId: `inst:${installationId}`,
        refreshToken: null,
        scopes: details?.repositorySelection ?? "all",
        userId: auth.userId,
      });
      if (stored) {
        const db = await dbReady();
        await db
          .update(integrationConnection)
          .set({
            authKind: "github_app",
            enabledServices: ["github"],
            grantedScopeMeta: {
              repositorySelection: details?.repositorySelection ?? "all",
            },
            installationId,
            needsReconnect: false,
            updatedAt: new Date(),
          })
          .where(eq(integrationConnection.id, stored.id));
      }
      const okRes = NextResponse.redirect(
        internalUrl(request.nextUrl, `/tools/plugins/${def.pluginId}`, {
          connected: "1",
        })
      );
      okRes.cookies.set({
        maxAge: 0,
        name: stateCookieName(providerKey),
        path: `${base}/api/integration`,
        value: "",
      });
      return okRes;
    }

    // 2. Échange OAuth 2.0 classique / PKCE
    if (!code) {
      return fail("Code d'autorisation absent.");
    }
    const spec = getConnectorOAuthSpec(provider);
    if (!spec) {
      return fail(`Connexion OAuth ${def.label} non configurée.`);
    }
    const txn = await consumeConnectorOAuthTransaction({
      nonce: payload.n,
      provider,
      userId: auth.userId,
    });
    const redirectUri = connectorCallbackUrl({
      forwardedHost: request.headers.get("x-forwarded-host"),
      protocol: request.headers.get("x-forwarded-proto"),
      provider,
      requestUrl: request.url,
    });
    if (!redirectUri) {
      return fail("Adresse de retour OAuth invalide.");
    }
    const exchanged = await exchangeConnectorOAuthCode({
      code,
      codeVerifier: txn?.codeVerifier,
      redirectUri,
      spec,
    });
    if (!exchanged) {
      return fail(`Échec de l'échange OAuth avec ${def.label}.`);
    }

    let accountLabel = def.label;
    let accountEmail: string | null = null;
    let providerAccountId = `${provider}:${auth.userId}`;
    if (provider === "notion") {
      const workspaceName = exchanged.rawPayload.workspace_name;
      const workspaceId = exchanged.rawPayload.workspace_id;
      if (typeof workspaceName === "string" && workspaceName) {
        accountLabel = workspaceName;
      }
      if (typeof workspaceId === "string" && workspaceId) {
        providerAccountId = workspaceId;
      }
    } else if (provider === "vercel") {
      const teamId = exchanged.rawPayload.team_id;
      const userIdRaw = exchanged.rawPayload.user_id;
      if (typeof userIdRaw === "string" && userIdRaw) {
        providerAccountId = userIdRaw;
      }
      const identity = await resolveAccount(descriptor, exchanged.accessToken);
      if (identity) {
        accountLabel =
          typeof teamId === "string" && teamId
            ? `${identity.accountLabel ?? "Vercel"} (${teamId})`
            : (identity.accountLabel ?? "Vercel");
        accountEmail = identity.accountEmail;
        if (
          !providerAccountId ||
          providerAccountId === `${provider}:${auth.userId}`
        ) {
          providerAccountId = identity.providerAccountId;
        }
      } else if (typeof teamId === "string" && teamId) {
        accountLabel = `Vercel (${teamId})`;
      }
    } else if (
      provider === "discord" ||
      provider === "cloudflare" ||
      provider === "canva" ||
      provider === "supabase" ||
      provider === "todoist" ||
      provider === "huggingface"
    ) {
      const identity = await resolveSpecialOAuthIdentity({
        accessToken: exchanged.accessToken,
        provider,
      });
      if (identity) {
        accountLabel = identity.accountLabel ?? def.label;
        accountEmail = identity.accountEmail;
        providerAccountId = identity.providerAccountId;
      }
    } else {
      const identity = await resolveAccount(descriptor, exchanged.accessToken);
      if (identity) {
        accountLabel = identity.accountLabel ?? def.label;
        accountEmail = identity.accountEmail;
        providerAccountId = identity.providerAccountId;
      }
    }

    const enabledServices =
      txn?.requestedServices && txn.requestedServices.length > 0
        ? txn.requestedServices
        : def.services.map((s) => s.id);

    const stored = await storeConnection({
      accessToken: exchanged.accessToken,
      accountEmail,
      accountLabel,
      ...(txn?.requestedAlias ? { displayAlias: txn.requestedAlias } : {}),
      expiresAt: exchanged.expiresAt,
      provider: descriptor.id,
      providerAccountId,
      refreshToken: exchanged.refreshToken,
      scopes: exchanged.scopes.join(" "),
      userId: auth.userId,
    });
    if (stored) {
      const db = await dbReady();
      await db
        .update(integrationConnection)
        .set({
          authKind: "oauth",
          enabledServices,
          lastSyncError: null,
          needsReconnect: false,
          updatedAt: new Date(),
        })
        .where(eq(integrationConnection.id, stored.id));
    }

    const okRes = NextResponse.redirect(
      internalUrl(request.nextUrl, `/tools/plugins/${def.pluginId}`, {
        connected: "1",
      })
    );
    okRes.cookies.set({
      maxAge: 0,
      name: stateCookieName(providerKey),
      path: `${base}/api/integration`,
      value: "",
    });
    return okRes;
  } catch (error) {
    logError(`GET /api/integration/${provider}/oauth/callback`, error);
    return fail(`Impossible de finaliser la connexion ${def.label}.`);
  }
}
