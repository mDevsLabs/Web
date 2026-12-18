"use client";

import { useRouter } from "next/navigation";
import { useMemo } from "react";
import useSWR from "swr";
import { PluginIcon } from "@/lib/plugins/core/icon";
import type { PluginIconRef } from "@/lib/plugins/core/types";
import type { UserPluginView } from "@/lib/plugins/core/user-plugin-input";
import { cn, fetcher } from "@/lib/utils";

type UserPluginsResponse = { plugins: UserPluginView[] };

function iconOf(icon: string): PluginIconRef {
  if (icon.startsWith("/")) {
    return { src: icon, type: "image" };
  }
  return { name: icon, type: "lucide" };
}

export function PersonalPlugins({ searchQuery }: { searchQuery: string }) {
  const router = useRouter();
  const { data } = useSWR<UserPluginsResponse>("/api/user-plugins", fetcher);
  const query = searchQuery.trim().toLowerCase();
  const plugins = useMemo(() => {
    const rows = data?.plugins ?? [];
    if (!query) {
      return rows;
    }
    return rows.filter((plugin) =>
      `${plugin.name} ${plugin.description} ${plugin.kind}`
        .toLowerCase()
        .includes(query)
    );
  }, [data, query]);

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-foreground">Mes plugins</h3>
      {data ? null : (
        <p className="text-sm text-muted-foreground">Chargement…</p>
      )}
      {data && plugins.length === 0 ? (
        <div className="surface-muted text-sm text-muted-foreground">
          Aucun plugin personnel. Créez-en un à partir d&apos;un serveur MCP ou
          d&apos;une application OAuth.
        </div>
      ) : null}
      {data && plugins.length > 0 ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {plugins.map((plugin) => (
            <button
              className="surface-card flex min-h-11 cursor-pointer items-center gap-3 p-3 text-left transition-colors hover:border-border"
              key={plugin.id}
              onClick={() => router.push(`/tools/plugins/custom/${plugin.id}`)}
              type="button"
            >
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-border/60 bg-background">
                <PluginIcon className="size-5" icon={iconOf(plugin.icon)} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">
                  {plugin.name}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {plugin.kind === "oauth" ? "OAuth" : "Serveur MCP"} · v
                  {plugin.version}
                </span>
              </span>
              <span
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  plugin.isEnabled ? "bg-success" : "bg-muted-foreground/40"
                )}
              />
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
