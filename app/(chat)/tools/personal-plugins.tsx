"use client";

import { useRouter } from "next/navigation";
import { useMemo } from "react";
import useSWR from "swr";
import { IntegrationLogo } from "@/lib/integrations/logo";
import { getIntegrationProvider } from "@/lib/integrations/providers";
import { PluginIcon } from "@/lib/plugins/core/icon";
import type { PluginIconRef } from "@/lib/plugins/core/types";
import type { UserPluginView } from "@/lib/plugins/core/user-plugin-input";
import type { CatalogAppEntry } from "@/lib/tools-platform/registry";
import { cn, fetcher } from "@/lib/utils";

type UserPluginsResponse = { plugins: UserPluginView[] };
type AppsResponse = { apps: CatalogAppEntry[] };

type UnifiedPersonalPluginItem = {
  active: boolean;
  description: string;
  href: string;
  icon: PluginIconRef;
  id: string;
  kindLabel: string;
  name: string;
  statusLabel: string;
  version: string;
};

function iconOf(icon: string): PluginIconRef {
  if (icon.startsWith("/")) {
    return { src: icon, type: "image" };
  }
  return { name: icon, type: "lucide" };
}

function communityStatusLabel(app: CatalogAppEntry): string {
  if (app.reviewStatus === "published" && app.visibility === "public") {
    return "Publié";
  }
  if (app.reviewStatus === "pending_review") {
    return "En revue";
  }
  if (app.reviewStatus === "rejected") {
    return "Refusé";
  }
  if (app.visibility === "unlisted") {
    return "Non répertorié";
  }
  return "Personnel";
}

function inferConnectorForPersonalPlugin(name: string, kindLabel: string) {
  if (kindLabel !== "OAuth") return;
  const lower = name.toLowerCase();
  for (const id of [
    "google",
    "github",
    "canva",
    "cloudflare",
    "notion",
    "vercel",
    "discord",
  ]) {
    if (lower.includes(id)) {
      return getIntegrationProvider(id);
    }
  }
}

export function PersonalPlugins({ searchQuery }: { searchQuery: string }) {
  const router = useRouter();
  const { data } = useSWR<UserPluginsResponse>("/api/user-plugins", fetcher);
  const { data: appsData } = useSWR<AppsResponse>("/api/apps", fetcher);

  const query = searchQuery.trim().toLowerCase();
  const items = useMemo<UnifiedPersonalPluginItem[]>(() => {
    const ownedApps = (appsData?.apps ?? []).filter((app) => app.isOwner);
    const appByLegacyPluginId = new Map<string, CatalogAppEntry>();
    for (const app of ownedApps) {
      if (app.legacyUserPluginId) {
        appByLegacyPluginId.set(app.legacyUserPluginId, app);
      }
    }

    const result: UnifiedPersonalPluginItem[] = [];
    for (const plugin of data?.plugins ?? []) {
      const linked = appByLegacyPluginId.get(plugin.id);
      result.push({
        active: plugin.isEnabled,
        description: plugin.description,
        href: `/tools/plugins/custom/${plugin.id}`,
        icon: iconOf(plugin.icon),
        id: `up:${plugin.id}`,
        kindLabel: plugin.kind === "oauth" ? "OAuth" : "Serveur MCP",
        name: plugin.name,
        statusLabel: linked ? communityStatusLabel(linked) : "Personnel",
        version: plugin.version,
      });
    }

    for (const app of ownedApps) {
      if (app.legacyUserPluginId) {
        continue;
      }
      if (!app.appId) {
        continue;
      }
      result.push({
        active: app.enabled || app.installed,
        description: app.description,
        href: `/tools/plugins/custom/app-${app.appId}`,
        icon: app.icon,
        id: `app:${app.appId}`,
        kindLabel: "Service web",
        name: app.name,
        statusLabel: communityStatusLabel(app),
        version: app.version,
      });
    }

    if (!query) {
      return result;
    }
    return result.filter((item) =>
      `${item.name} ${item.description} ${item.kindLabel} ${item.statusLabel}`
        .toLowerCase()
        .includes(query)
    );
  }, [appsData, data, query]);

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-foreground">Mes plugins</h3>
      {data ? null : (
        <p className="text-sm text-muted-foreground">Chargement…</p>
      )}
      {data && items.length === 0 ? (
        <div className="surface-muted text-sm text-muted-foreground">
          Aucun plugin personnel. Créez un plugin (service web, connecteur
          externe ou OAuth) et publiez-le dans la communauté si vous le
          souhaitez.
        </div>
      ) : null}
      {data && items.length > 0 ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {items.map((item) => (
            <button
              className="surface-card flex min-h-11 cursor-pointer items-center gap-3 p-3 text-left transition-colors hover:border-border"
              key={item.id}
              onClick={() => router.push(item.href)}
              type="button"
            >
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-border/60 bg-background">
                {(() => {
                  const matchedConnector = inferConnectorForPersonalPlugin(
                    item.name,
                    item.kindLabel
                  );
                  return matchedConnector && item.icon.type !== "image" ? (
                    <IntegrationLogo
                      className="size-5"
                      descriptor={matchedConnector}
                    />
                  ) : (
                    <PluginIcon
                      className="size-5"
                      icon={item.icon}
                      monochrome={matchedConnector?.monochrome}
                    />
                  );
                })()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">
                  {item.name}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {item.kindLabel} · v{item.version} · {item.statusLabel}
                </span>
              </span>
              <span
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  item.active ? "bg-success" : "bg-muted-foreground/40"
                )}
              />
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
