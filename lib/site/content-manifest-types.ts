/**
 * Types partagés du manifeste précompilé du contenu éditorial du Site et du
 * journal des versions (`lib/site/content-manifest.generated.json`).
 *
 * Précompiler ces contenus au build supprime toute lecture `node:fs` et tout
 * parsing Markdown/YAML synchrone à l'exécution (compatible Cloudflare Workers
 * sans disque runtime, et coût CPU nul au démarrage à froid).
 */

import type { DocMetadata } from "@/lib/site/text-utils";

export type ManifestNewsVisibility = "featured" | "standard" | "hidden";

export type ManifestNewsAttachment = {
  detail?: string;
  fileName: string;
  label: string;
  url: string;
};

export type ManifestNewsArticle = {
  attachment?: ManifestNewsAttachment;
  category?: string;
  content: string;
  date: string;
  description: string;
  image?: string;
  imageType?: "image" | "video";
  label?: string;
  pinned: boolean;
  slug: string;
  title: string;
  visibility?: ManifestNewsVisibility;
};

export type ManifestChangelogEntry = {
  bgColor: string;
  color: string;
  date: string;
  description: string;
  icon: string;
  project: string;
  title: string;
  type: string;
  version: string;
};

export type ManifestChangelogsByProject = {
  mAI: ManifestChangelogEntry[];
  mAIRaw?: string;
  mSearch: ManifestChangelogEntry[];
  mSearchRaw?: string;
};

export type ManifestRootChangelogVersion = {
  html: string;
  id: string;
  text: string;
  version: string;
};

export type GeneratedSiteContentManifest = {
  articles: ManifestNewsArticle[];
  changelogs: ManifestChangelogsByProject;
  docs: DocMetadata[];
  generatedAt: string;
  modelReadmes: Record<string, string>;
  rootChangelogVersions: ManifestRootChangelogVersion[];
};
