"use client";

import { useParams, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import type { UserPluginView } from "@/lib/plugins/core/user-plugin-input";
import type { AppManifest } from "@/lib/tools-platform/manifest";
import { fetcher } from "@/lib/utils";
import type { CommunityAppInitial } from "../../../plugin-designer-sections";
import { UserPluginForm } from "../../../user-plugin-form";

type LinkedPublishResponse = {
  app: {
    category: string;
    description: string;
    icon: AppManifest["icon"];
    id: string;
    latestVersion: string;
    legacyUserPluginId: string | null;
    name: string;
    reviewNote: string | null;
    reviewStatus: "draft" | "pending_review" | "published" | "rejected";
    shareToken: string | null;
    slug: string;
    visibility: "private" | "unlisted" | "public";
  } | null;
  manifest: AppManifest | null;
};

type AppVersionsResponse = {
  app: {
    category: string;
    description: string;
    icon: AppManifest["icon"];
    id: string;
    latestVersion: string;
    legacyUserPluginId: string | null;
    name: string;
    reviewNote: string | null;
    reviewStatus: "draft" | "pending_review" | "published" | "rejected";
    shareToken: string | null;
    slug: string;
    visibility: "private" | "unlisted" | "public";
  };
  versions: Array<{
    manifest: AppManifest;
    version: string;
  }>;
};

export function UserPluginEditor() {
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const rawId = params.id ?? "";
  const isAppRoute = rawId.startsWith("app-");
  const appId = isAppRoute ? rawId.slice(4) : null;

  const { data: pluginData, isLoading: loadingPlugin } = useSWR<{
    plugin: UserPluginView;
  }>(!isAppRoute && rawId ? `/api/user-plugins/${rawId}` : null, fetcher);

  const { data: linkedData, isLoading: loadingLinked } =
    useSWR<LinkedPublishResponse>(
      !isAppRoute && rawId ? `/api/user-plugins/${rawId}/publish` : null,
      fetcher
    );

  const { data: appData, isLoading: loadingApp } = useSWR<AppVersionsResponse>(
    appId ? `/api/apps/${appId}` : null,
    fetcher
  );

  useEffect(() => {
    const error = search.get("error");
    if (error) {
      toast.error(error);
    }
    if (search.get("connected") === "1") {
      toast.success("Plugin connecté.");
    }
  }, [search]);

  if (isAppRoute) {
    if (loadingApp) {
      return (
        <p className="px-4 py-10 text-sm text-muted-foreground">Chargement…</p>
      );
    }
    if (!appData?.app) {
      return (
        <p className="px-4 py-10 text-sm text-muted-foreground">
          Plugin introuvable.
        </p>
      );
    }
    const communityInitial: CommunityAppInitial = {
      appId: appData.app.id,
      category: appData.app.category,
      description: appData.app.description,
      icon: appData.app.icon,
      latestVersion: appData.app.latestVersion,
      legacyUserPluginId: appData.app.legacyUserPluginId,
      manifest: appData.versions[0]?.manifest ?? null,
      name: appData.app.name,
      reviewNote: appData.app.reviewNote,
      reviewStatus: appData.app.reviewStatus,
      shareToken: appData.app.shareToken,
      slug: appData.app.slug,
      visibility: appData.app.visibility,
    };
    return <UserPluginForm initialCommunityApp={communityInitial} />;
  }

  if (loadingPlugin || loadingLinked) {
    return (
      <p className="px-4 py-10 text-sm text-muted-foreground">Chargement…</p>
    );
  }
  if (!pluginData?.plugin) {
    return (
      <p className="px-4 py-10 text-sm text-muted-foreground">
        Plugin introuvable.
      </p>
    );
  }

  const linkedCommunity: CommunityAppInitial | null = linkedData?.app
    ? {
        appId: linkedData.app.id,
        category: linkedData.app.category,
        description: linkedData.app.description,
        icon: linkedData.app.icon,
        latestVersion: linkedData.app.latestVersion,
        legacyUserPluginId: linkedData.app.legacyUserPluginId,
        manifest: linkedData.manifest,
        name: linkedData.app.name,
        reviewNote: linkedData.app.reviewNote,
        reviewStatus: linkedData.app.reviewStatus,
        shareToken: linkedData.app.shareToken,
        slug: linkedData.app.slug,
        visibility: linkedData.app.visibility,
      }
    : null;

  return (
    <UserPluginForm
      initial={pluginData.plugin}
      initialCommunityApp={linkedCommunity}
    />
  );
}
