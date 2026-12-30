"use client";

import {
  CalendarClockIcon,
  MonitorIcon,
  SearchIcon,
  SettingsIcon,
  StarIcon,
} from "@mdevs/icons";
import { useEffect, useState } from "react";
import { ComputerWorkspacePanel } from "@/components/computer/computer-workspace-panel";
import {
  MayAvatar,
  type MayAvatarState,
  type MayMood,
} from "@/components/may/may-avatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { MaySettingsDTO } from "@/lib/may/contracts";
import { MayHubSchedulesSection } from "./hub/schedules-section";
import {
  MayHubFavoritesSection,
  MayHubSearchSection,
  MayHubSettingsSection,
} from "./hub/secondary-sections";
import type { MayHubSection } from "./hub/types";

export type { MayHubSection } from "./hub/types";

/**
 * Fenêtre contextuelle centrale ouverte depuis la bulle animée May en haut de page.
 * Regroupe : Tâches planifiées (avec modèles & sélecteur d'heure), Recherche,
 * Favoris/épingles et Paramètres rapides.
 */
export function MayHubDialog({
  assistantName = "May",
  avatarState,
  disabled = false,
  initialSection = "schedules",
  mood,
  onExportMay,
  onJumpToDate,
  onJumpToMessage,
  onOpenChange,
  onUnpin,
  open,
  quota,
  settings,
  statusLabel,
}: {
  assistantName?: string;
  avatarState: MayAvatarState;
  disabled?: boolean;
  initialSection?: MayHubSection;
  mood?: MayMood;
  onExportMay: () => void;
  onJumpToDate: (date: string) => void;
  onJumpToMessage: (messageId: string) => void;
  onOpenChange: (open: boolean) => void;
  onUnpin: (messageId: string, kind: "pin" | "favorite") => Promise<void>;
  open: boolean;
  quota: {
    exhausted: boolean;
    limit: number;
    percent: number;
    resetAt: string;
    used: number;
  };
  settings: MaySettingsDTO;
  statusLabel: string;
}) {
  const [section, setSection] = useState<MayHubSection>(initialSection);

  useEffect(() => {
    if (open) {
      setSection(initialSection);
    }
  }, [initialSection, open]);

  const navItems: Array<{
    icon: typeof CalendarClockIcon;
    id: MayHubSection;
    label: string;
  }> = [
    { icon: CalendarClockIcon, id: "schedules", label: "Tâches planifiées" },
    { icon: MonitorIcon, id: "computer", label: "Ordinateur" },
    { icon: SearchIcon, id: "search", label: "Recherche" },
    { icon: StarIcon, id: "favorites", label: "Favoris" },
    { icon: SettingsIcon, id: "settings", label: "Paramètres" },
  ];

  const closeDialog = () => onOpenChange(false);

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="flex h-[88dvh] max-h-[92dvh] w-[95vw] max-w-[95vw] flex-col gap-0 overflow-hidden p-0 transition-all sm:max-w-6xl">
        <DialogHeader className="shrink-0 border-b border-border/50 px-5 pt-4 pb-3">
          <div className="flex items-center gap-3">
            <MayAvatar
              className="size-11 shrink-0"
              interactive
              mood={mood}
              state={avatarState}
              variant="header"
            />
            <div className="min-w-0 flex-1">
              <DialogTitle className="flex items-center gap-2 text-base">
                <span>{assistantName}</span>
                <span className="rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                  {statusLabel}
                </span>
              </DialogTitle>
              <DialogDescription className="text-xs">
                Tâches planifiées, ordinateur en direct, recherche, favoris et
                réglages rapides.
              </DialogDescription>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  className="chip cursor-pointer gap-1.5 text-xs"
                  data-active={section === item.id ? "true" : undefined}
                  key={item.id}
                  onClick={() => setSection(item.id)}
                  type="button"
                >
                  <Icon className="size-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">
          {section === "schedules" ? (
            <MayHubSchedulesSection
              assistantName={assistantName}
              disabled={disabled}
              onCloseDialog={closeDialog}
              open={open}
              timezone={settings.timezone}
            />
          ) : section === "search" ? (
            <MayHubSearchSection
              assistantName={assistantName}
              onCloseDialog={closeDialog}
              onJumpToDate={onJumpToDate}
              onJumpToMessage={onJumpToMessage}
            />
          ) : section === "favorites" ? (
            <MayHubFavoritesSection
              assistantName={assistantName}
              onCloseDialog={closeDialog}
              onJumpToMessage={onJumpToMessage}
              onUnpin={onUnpin}
              open={open}
            />
          ) : section === "computer" ? (
            <ComputerWorkspacePanel
              apiBase="/api/may/computer"
              isFree={false}
              readOnly={disabled}
              variant="dialog"
            />
          ) : (
            <MayHubSettingsSection
              assistantName={assistantName}
              onExportMay={onExportMay}
              quota={quota}
              settings={settings}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
