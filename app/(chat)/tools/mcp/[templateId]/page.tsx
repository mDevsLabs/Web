import type { Metadata } from "next";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { RouteSkeleton } from "@/components/common/route-skeleton";
import { tierMeetsMinimum } from "@/lib/auth/plan";
import { getMaiUser } from "@/lib/auth/session";
import {
  getMcpServerByTemplateId,
  getMcpServerSecrets,
} from "@/lib/db/queries";
import {
  getMcpOAuthStatus,
  isMcpOAuthTemplateSupported,
  type McpOAuthConnectionStatus,
} from "@/lib/mcp/oauth";
import { getMcpTemplate } from "@/lib/mcp-templates/catalog";
import McpDetailClient from "./mcp-detail-client";

export const metadata: Metadata = {
  description:
    "Fiche détaillée d'un serveur MCP mAI : outils, authentification, configuration.",
  title: "Connexion MCP | mAI",
};

async function McpDetailContent({
  params,
  searchParams,
}: {
  params: Promise<{ templateId: string }>;
  searchParams?: Promise<{ connected?: string; error?: string }>;
}) {
  await io();
  const [{ templateId }, resolvedSearch] = await Promise.all([
    params,
    searchParams ??
      Promise.resolve({} as { connected?: string; error?: string }),
  ]);
  const nativePlugin: Record<string, string> = {
    notion: "notion",
    stripe: "stripe",
  };
  const pluginId = nativePlugin[templateId];
  if (pluginId) {
    redirect(`/tools/plugins/${pluginId}`);
  }
  const manifest = getMcpTemplate(templateId);

  if (!manifest) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-24 text-center">
        <h1 className="text-xl font-bold">Connexion MCP introuvable</h1>
        <p className="text-sm text-muted-foreground">
          Ce serveur n'existe pas ou a été retiré du catalogue.
        </p>
        <a
          className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
          href="/tools?tab=plugins"
        >
          Retour aux connexions MCP
        </a>
      </div>
    );
  }

  const user = await getMaiUser();
  const userId = user ? user.id || user.email : null;
  const locked = !tierMeetsMinimum(user?.tier, manifest.minTier);

  let installed = false;
  let enabled = false;
  let installedServerId: string | null = null;
  let configuredFields: string[] = [];
  let oauthStatus: McpOAuthConnectionStatus | null = null;
  const installError: string | null =
    manifest.activation === "requires_oauth_flow" ||
    (manifest.authType === "oauth2" &&
      !isMcpOAuthTemplateSupported(manifest.id))
      ? "Cette intégration n'est pas encore disponible."
      : manifest.activation === "requires_vetted_stdio"
        ? "Cette intégration n'est pas encore disponible."
        : null;
  if (userId) {
    const server = await getMcpServerByTemplateId({
      templateId: manifest.id,
      userId,
    }).catch(() => null);
    if (server) {
      installed = true;
      enabled = server.isEnabled;
      installedServerId = server.id;
      // ÉTAT de configuration uniquement : les clés renseignées, jamais leurs
      // valeurs (elles restent chiffrées dans mcp_server_secret).
      const secrets = await getMcpServerSecrets({
        serverId: server.id,
        userId,
      }).catch(() => []);
      configuredFields = secrets.map((secret) => secret.key);
      if (manifest.authType === "oauth2") {
        oauthStatus = await getMcpOAuthStatus({
          serverId: server.id,
          userId,
        }).catch(() => null);
      }
    }
  }

  const initialError =
    typeof resolvedSearch.error === "string" && resolvedSearch.error.trim()
      ? resolvedSearch.error.trim()
      : null;
  const initialConnected = resolvedSearch.connected === "1";

  return (
    <McpDetailClient
      configuredFields={configuredFields}
      enabled={enabled}
      initialConnected={initialConnected}
      initialError={initialError}
      installError={installError}
      installed={installed}
      installedServerId={installedServerId}
      locked={locked}
      manifest={manifest}
      oauthStatus={oauthStatus}
    />
  );
}

// Page dédiée d'un modèle MCP (URL stable, serveur) : le même modèle
// d'expérience que la page de détail des Plugins. Accessible en lien direct,
// avec bouton retour fonctionnel. Aucun secret n'est lu ici : seul l'ÉTAT de
// configuration (quel champ est renseigné ou état OAuth) est calculé côté serveur.
export default function McpDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ templateId: string }>;
  searchParams?: Promise<{ connected?: string; error?: string }>;
}) {
  return (
    <Suspense fallback={<RouteSkeleton cards={2} />}>
      <McpDetailContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
