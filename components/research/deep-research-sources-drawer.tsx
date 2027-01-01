"use client";

import { ExternalLinkIcon, FileTextIcon } from "@mdevs/icons";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { DeepResearchJobDTO } from "@/lib/research/types";

/**
 * Tiroir/dialogue affichant les sources Deep Research séparées Web vs
 * Personnelles avec score de fiabilité explicable et date de publication.
 */
export function DeepResearchSourcesDrawer({
  sources,
}: {
  sources: DeepResearchJobDTO["sources"];
}) {
  const [open, setOpen] = useState(false);
  const webSources = sources.filter((s) => !s.isPersonal);
  const personalSources = sources.filter((s) => s.isPersonal);

  const renderGroup = (title: string, items: DeepResearchJobDTO["sources"]) => (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold text-foreground">
        {title} ({items.length})
      </h4>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Aucune source dans ce groupe.
        </p>
      ) : (
        <ul className="space-y-2">
          {items.map((s) => {
            const breakdown = s.reliabilityBreakdown as {
              label?: string;
              reason?: string;
            };
            const safeUrl =
              s.url && (s.url.startsWith("https://") || s.url.startsWith("/"))
                ? s.url
                : null;
            return (
              <li
                className="rounded-lg border border-border/60 p-2.5 text-xs"
                key={s.id}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <p className="truncate font-medium text-foreground">
                      {s.title}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {s.originKind}
                      {s.publishedAt ? ` · ${s.publishedAt.slice(0, 10)}` : ""}
                      {" · "}Fiabilité {breakdown.label ?? "Moyenne"} (
                      {Math.round(s.reliabilityScore * 100)} %)
                    </p>
                    {breakdown.reason ? (
                      <p className="text-[11px] text-muted-foreground">
                        {breakdown.reason}
                      </p>
                    ) : null}
                  </div>
                  {safeUrl ? (
                    <a
                      aria-label={`Ouvrir ${s.title}`}
                      className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      href={safeUrl}
                      rel="noopener noreferrer"
                      target={safeUrl.startsWith("/") ? undefined : "_blank"}
                    >
                      <ExternalLinkIcon className="size-3.5" />
                    </a>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  return (
    <Dialog onOpenChange={setOpen} open={open}>
      <DialogTrigger asChild>
        <Button size="sm" type="button" variant="outline">
          <FileTextIcon className="mr-1 size-3.5" />
          Sources ({sources.length})
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[80vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Sources vérifiées</DialogTitle>
        </DialogHeader>
        <div className="space-y-5">
          {renderGroup("Sources personnelles", personalSources)}
          {renderGroup("Sources web & références", webSources)}
        </div>
      </DialogContent>
    </Dialog>
  );
}
