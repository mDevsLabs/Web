import { eq } from "drizzle-orm";
import { type NextRequest, NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import {
  fetchGitHubInstallationDetails,
  verifyGitHubUserInstallationAccess,
} from "@/lib/connectors/github/app-auth";
import {
  buildConnectorAuthorizationUrl,
  connectorCallbackUrl,
  consumeConnectorOAuthTransaction,
  exchangeConnectorOAuthCode,
} from "@/lib/connectors/oauth-engine";
import { resolveSpecialOAuthIdentity } from "@/lib/connectors/oauth-identity";
import {
  getConnectorOAuthSpec,
  getGitHubOAuthUserSpec,
} from "@/lib/connectors/provider-oauth-config";
import { getConnectorDefinition } from "@/lib/connectors/registry";
import { isProductionEnvironment } from "@/lib/constants";
import { dbReady } from "@/lib/db/queries/connection";
import { integrationConnection } from "@/lib/db/schema";
import { resolveAccount } from "@/lib/integrations/account";
import { getIntegrationProvider } from "@/lib/integrations/providers";
import { internalUrl } from "@/lib/integrations/redirect";
import {
  IntegrationInstallationConflictError,
  storeConnection,
} from "@/lib/integrations/repository";
import {
  consumeOauthNonce,
  openNonceCookie,
  openState,
  STATE_COOKIE_MAX_AGE_S,
  sealNonceCookie,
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

  const finalizeGitHubAppInstallation = async (params: {
    installationId: string;
    userAccessToken: string;
  }) => {
    const verification = await verifyGitHubUserInstallationAccess({
      installationId: params.installationId,
      userAccessToken: params.userAccessToken,
    });
    if (!verification.ok) {
      console.warn(
        `[oauth] Refus liaison GitHub App : accès utilisateur non prouvé (installation=${params.installationId}, reason=${verification.reason}, userId=${auth.userId})`
      );
      return fail(
        "Vous n'avez pas accès à cette installation GitHub ou la vérification a échoué."
      );
    }

    const details = await fetchGitHubInstallationDetails(params.installationId);
    const repositorySelection =
      details?.repositorySelection ?? verification.repositorySelection ?? "all";
    const accountLabel =
      details?.accountLogin ??
      verification.accountLogin ??
      `Installation #${params.installationId}`;

    try {
      await storeConnection({
        accessToken: `gh-app-installation:${params.installationId}`,
        accountEmail: null,
        accountLabel,
        authKind: "github_app",
        enabledServices: ["github"],
        expiresAt: null,
        grantedScopeMeta: {
          repositorySelection,
        },
        installationId: params.installationId,
        provider: "github",
        providerAccountId: `inst:${params.installationId}`,
        refreshToken: null,
        scopes: repositorySelection,
        userId: auth.userId,
      });
    } catch (err) {
      if (err instanceof IntegrationInstallationConflictError) {
        console.warn(
          `[oauth] Refus liaison GitHub App : installation déjà liée à un autre compte (installation=${params.installationId}, userId=${auth.userId})`
        );
        return fail(
          "Cette installation GitHub est déjà associée à un autre compte mAI."
        );
      }
      throw err;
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
  };

  try {
    // 1. Retour d'installation GitHub App (R-01a : preuve d'accès utilisateur
    //    obligatoire via OAuth GitHub — jamais de liaison sur le seul state).
    if (provider === "github" && installationId) {
      if (!/^\d+$/.test(installationId) || payload.i !== "github-app") {
        console.warn(
          `[oauth] Refus callback GitHub App invalide (userId=${auth.userId})`
        );
        return fail("Paramètres d'installation GitHub invalides.");
      }

      const githubUserSpec = getGitHubOAuthUserSpec();
      if (!githubUserSpec) {
        console.warn(
          "[oauth] Refus liaison GitHub App : GITHUB_APP_CLIENT_ID/SECRET absents (fail-closed)"
        );
        return fail("Vérification GitHub App indisponible sur cette instance.");
      }

      const forwardedHost = request.headers.get("x-forwarded-host");
      const forwardedProto = request.headers.get("x-forwarded-proto");

      // Mode A : « Request user authorization (OAuth) during installation »
      // activé sur GitHub → `code` et `installation_id` arrivent ensemble.
      if (code) {
        const redirectUri = connectorCallbackUrl({
          forwardedHost,
          protocol: forwardedProto,
          provider: "github",
          requestUrl: request.url,
        });
        if (!redirectUri) {
          return fail("Adresse de retour OAuth invalide.");
        }
        const exchanged = await exchangeConnectorOAuthCode({
          code,
          redirectUri,
          spec: githubUserSpec,
        });
        if (!exchanged) {
          console.warn(
            `[oauth] Échec échange code OAuth utilisateur GitHub lors de l'installation (userId=${auth.userId})`
          );
          return fail(
            "Impossible de vérifier votre compte GitHub pour cette installation."
          );
        }
        return finalizeGitHubAppInstallation({
          installationId,
          userAccessToken: exchanged.accessToken,
        });
      }

      // Mode B (hybride 2 temps) : `code` absent → on enchaîne automatiquement
      // un flux OAuth utilisateur PKCE avec `installationId` scellé en Redis.
      const built = await buildConnectorAuthorizationUrl({
        forwardedHost,
        pendingGitHubInstallationId: installationId,
        protocol: forwardedProto,
        requestedServices: ["github"],
        requestUrl: request.url,
        returnPath: `/tools/plugins/${def.pluginId}`,
        scopes: [],
        spec: githubUserSpec,
        userId: auth.userId,
      });
      if (!built) {
        return fail(
          "Impossible d'initialiser la vérification de votre compte GitHub."
        );
      }
      const nextRes = NextResponse.redirect(built.authorizeUrl);
      nextRes.cookies.set({
        httpOnly: true,
        maxAge: STATE_COOKIE_MAX_AGE_S,
        name: stateCookieName(providerKey),
        path: `${base}/api/integration`,
        sameSite: "lax",
        secure:
          isProductionEnvironment || request.nextUrl.protocol === "https:",
        value: sealNonceCookie({
          nonce: built.nonce,
          provider: providerKey,
          userId: auth.userId,
        }),
      });
      return nextRes;
    }

    // 2. Échange OAuth 2.0 classique / PKCE (et étape 2 du flux hybride GitHub App)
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
    // R-03 : refus fail-closed si la transaction PKCE serveur est absente,
    // expirée, déjà consommée ou incohérente (aucun appel d'échange de jeton).
    if (
      !txn ||
      !timingSafeCompare(txn.userId, auth.userId) ||
      (spec.usePkce && !txn.codeVerifier)
    ) {
      console.warn(
        `[oauth] Refus callback ${provider} : transaction OAuth/PKCE absente ou expirée (userId=${auth.userId})`
      );
      return fail("Session de connexion expirée. Veuillez recommencer.");
    }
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
      codeVerifier: txn.codeVerifier,
      redirectUri,
      spec,
    });
    if (!exchanged) {
      return fail(`Échec de l'échange OAuth avec ${def.label}.`);
    }

    // Étape 2 du flux hybride GitHub App : `pendingGitHubInstallationId` provient
    // exclusivement de la transaction Redis chiffrée (jamais de la query string).
    if (provider === "github" && txn.pendingGitHubInstallationId) {
      return finalizeGitHubAppInstallation({
        installationId: txn.pendingGitHubInstallationId,
        userAccessToken: exchanged.accessToken,
      });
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
