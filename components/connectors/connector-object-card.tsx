"use client";

import {
  CalendarIcon,
  ExternalLinkIcon,
  FileTextIcon,
  GitBranchIcon,
  GitPullRequestIcon,
  GlobeIcon,
  MailIcon,
  RocketIcon,
  TagIcon,
  WorkflowIcon,
} from "@mdevs/icons";
import { cn } from "@/lib/utils";

/**
 * Cartes UI typées et achromatiques (1.0.0) pour les objets retournés par les
 * connecteurs officiels (dépôt, issue, PR, release, workflow, mail, agenda,
 * fichier Drive, page Notion, déploiement Vercel).
 */

export type ConnectorObjectCardData = {
  badges?: string[];
  kind:
    | "repository"
    | "issue"
    | "pull_request"
    | "release"
    | "workflow_run"
    | "email"
    | "calendar_event"
    | "drive_file"
    | "notion_page"
    | "vercel_deployment"
    | "discord_guild"
    | "cloudflare_zone"
    | "canva_design";
  meta?: string;
  provider: string;
  subtitle?: string;
  title: string;
  tone?: "default" | "success" | "warning" | "info" | "destructive";
  url?: string | null;
};

const KIND_LABELS: Record<ConnectorObjectCardData["kind"], string> = {
  calendar_event: "Événement",
  canva_design: "Design Canva",
  cloudflare_zone: "Zone Cloudflare",
  discord_guild: "Serveur Discord",
  drive_file: "Fichier Drive",
  email: "E-mail",
  issue: "Issue",
  notion_page: "Page Notion",
  pull_request: "Pull Request",
  release: "Release",
  repository: "Dépôt",
  vercel_deployment: "Déploiement",
  workflow_run: "Workflow",
};

function KindIcon({ kind }: { kind: ConnectorObjectCardData["kind"] }) {
  switch (kind) {
    case "repository":
      return <GitBranchIcon className="size-4 shrink-0" />;
    case "pull_request":
      return <GitPullRequestIcon className="size-4 shrink-0" />;
    case "release":
      return <TagIcon className="size-4 shrink-0" />;
    case "workflow_run":
      return <WorkflowIcon className="size-4 shrink-0" />;
    case "email":
      return <MailIcon className="size-4 shrink-0" />;
    case "calendar_event":
      return <CalendarIcon className="size-4 shrink-0" />;
    case "drive_file":
    case "notion_page":
    case "canva_design":
      return <FileTextIcon className="size-4 shrink-0" />;
    case "vercel_deployment":
      return <RocketIcon className="size-4 shrink-0" />;
    default:
      return <GlobeIcon className="size-4 shrink-0" />;
  }
}

const TONE_CLASSES: Record<
  NonNullable<ConnectorObjectCardData["tone"]>,
  string
> = {
  default: "bg-muted text-muted-foreground",
  destructive: "bg-destructive/10 text-destructive",
  info: "bg-info/10 text-info",
  success: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
};

export function ConnectorObjectCard({
  data,
  className,
}: {
  className?: string;
  data: ConnectorObjectCardData;
}) {
  const safeHref =
    typeof data.url === "string" && data.url.startsWith("https://")
      ? data.url
      : null;
  const tone = data.tone ?? "default";

  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-xl border border-border/60 bg-card/70 p-3 text-card-foreground transition-colors hover:bg-muted/40",
        className
      )}
    >
      <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/50 bg-background text-foreground">
        <KindIcon kind={data.kind} />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[10px] font-medium",
              TONE_CLASSES[tone]
            )}
          >
            {KIND_LABELS[data.kind]}
          </span>
          <span className="rounded-full border border-border/60 px-2 py-0.5 text-[10px] text-muted-foreground">
            Source personnelle · {data.provider}
          </span>
          {data.meta ? (
            <span className="text-[11px] text-muted-foreground">
              {data.meta}
            </span>
          ) : null}
        </div>
        <p className="truncate text-sm font-medium text-foreground">
          {data.title}
        </p>
        {data.subtitle ? (
          <p className="line-clamp-2 text-xs text-muted-foreground">
            {data.subtitle}
          </p>
        ) : null}
        {data.badges && data.badges.length > 0 ? (
          <div className="flex flex-wrap gap-1 pt-0.5">
            {data.badges.slice(0, 4).map((badge) => (
              <span
                className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                key={badge}
              >
                {badge}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      {safeHref ? (
        <a
          aria-label={`Ouvrir ${data.title} sur ${data.provider}`}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          href={safeHref}
          rel="noopener noreferrer"
          target="_blank"
        >
          <ExternalLinkIcon className="size-4" />
        </a>
      ) : null}
    </div>
  );
}

/** Extrait les cartes typées d'une sortie d'outil connecteur si présentes. */
export function extractConnectorCards(
  output: unknown
): ConnectorObjectCardData[] {
  if (!output || typeof output !== "object") {
    return [];
  }
  const rec = output as {
    connectorCard?: unknown;
    connectorCards?: unknown;
  };
  const raw = Array.isArray(rec.connectorCards)
    ? rec.connectorCards
    : rec.connectorCard
      ? [rec.connectorCard]
      : [];
  return raw.filter((item): item is ConnectorObjectCardData => {
    if (!item || typeof item !== "object") return false;
    const obj = item as Partial<ConnectorObjectCardData>;
    return (
      typeof obj.kind === "string" &&
      obj.kind in KIND_LABELS &&
      typeof obj.title === "string" &&
      typeof obj.provider === "string"
    );
  });
}
