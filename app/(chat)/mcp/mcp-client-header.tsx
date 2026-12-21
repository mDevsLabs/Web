"use client";

import {
  ActivityIcon,
  BookOpenIcon,
  CpuIcon,
  ServerIcon,
  SettingsIcon,
  StoreIcon,
  WrenchIcon,
} from "@mdevs/icons";
import type { ReactNode } from "react";
import { PageBackButton } from "@/components/chat/page-back-button";
import { STORE_CONNECTORS } from "@/components/mcp/mcp-types";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type McpClientTab =
  "store" | "servers" | "library" | "tutorial" | "logs" | "settings";

export function McpClientHeader({
  actionsToolbar,
  activeTab,
  embedded,
  onSelectTab,
  serversCount,
  templatesCount,
  totalCalls,
}: {
  actionsToolbar: ReactNode;
  activeTab: McpClientTab;
  embedded: boolean;
  onSelectTab: (tab: McpClientTab) => void;
  serversCount: number;
  templatesCount: number;
  totalCalls: number;
}) {
  return (
    <header
      className={
        embedded
          ? "hidden"
          : "sticky top-0 z-20 flex min-w-0 flex-col gap-4 border-b border-border/40 bg-background/95 backdrop-blur-md px-4 py-3 sm:px-6"
      }
    >
      <div
        className={`flex flex-wrap items-center gap-3 ${embedded ? "justify-end" : "justify-between"}`}
      >
        {embedded ? null : (
          <>
            <div className="flex items-center gap-3">
              <PageBackButton
                fallbackHref="/tools?tab=plugins"
                label="Retour aux serveurs MCP"
              />
              <div className="flex items-center gap-2.5">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <CpuIcon className="size-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-lg font-bold tracking-tight sm:text-xl">
                      Model Context Protocol (MCP)
                    </h1>
                    <Badge
                      className="text-[10px] font-semibold"
                      variant="secondary"
                    >
                      Standard ouvert Anthropic
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Connectez vos bases de données, APIs et outils locaux
                    directement à l'IA
                  </p>
                </div>
              </div>
            </div>
            {actionsToolbar}
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex max-w-full items-center overflow-x-auto rounded-lg border border-border/50 bg-muted/20 p-0.5 text-xs [&>button]:shrink-0">
          <button
            className={cn(
              "rounded-md px-3 py-1.5 text-xs font-medium transition-colors flex items-center gap-1.5",
              activeTab === "store"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
            onClick={() => onSelectTab("store")}
            type="button"
          >
            <StoreIcon className="size-3.5 text-primary" />
            <span>Store ({STORE_CONNECTORS.length})</span>
          </button>
          <button
            className={cn(
              "rounded-md px-3 py-1.5 text-xs font-medium transition-colors flex items-center gap-1.5",
              activeTab === "servers"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
            onClick={() => onSelectTab("servers")}
            type="button"
          >
            <ServerIcon className="size-3.5" />
            <span>Serveurs ({serversCount})</span>
          </button>
          <button
            className={cn(
              "rounded-md px-3 py-1.5 text-xs font-medium transition-colors flex items-center gap-1.5",
              activeTab === "library"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
            onClick={() => onSelectTab("library")}
            type="button"
          >
            <WrenchIcon className="size-3.5 text-warning" />
            <span>Bibliothèque ({templatesCount})</span>
          </button>
          <button
            className={cn(
              "rounded-md px-3 py-1.5 text-xs font-medium transition-colors flex items-center gap-1.5",
              activeTab === "tutorial"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
            onClick={() => onSelectTab("tutorial")}
            type="button"
          >
            <BookOpenIcon className="size-3.5 text-info" />
            <span>Tutoriel</span>
          </button>
          <button
            className={cn(
              "rounded-md px-3 py-1.5 text-xs font-medium transition-colors flex items-center gap-1.5",
              activeTab === "logs"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
            onClick={() => onSelectTab("logs")}
            type="button"
          >
            <ActivityIcon className="size-3.5 text-success" />
            <span>Journal ({totalCalls})</span>
          </button>
          <button
            className={cn(
              "rounded-md px-3 py-1.5 text-xs font-medium transition-colors flex items-center gap-1.5",
              activeTab === "settings"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
            onClick={() => onSelectTab("settings")}
            type="button"
          >
            <SettingsIcon className="size-3.5 text-muted-foreground" />
            <span>Paramètres</span>
          </button>
        </div>
      </div>
    </header>
  );
}
