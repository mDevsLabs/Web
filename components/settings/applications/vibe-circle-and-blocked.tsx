"use client";

import { BanIcon, Loader2Icon, LockIcon, SearchIcon } from "@mdevs/icons";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  type BlockedAccountRow,
  type MutedAccountRow,
  VibeModerationAccountsGrid,
} from "./vibe-section-moderation";

type CircleUser = {
  display_name?: string | null;
  id: number | string;
  username: string;
};

type CircleMember = {
  username: string;
};

export function VibeCircleAndBlockedSections({
  blockedAccounts,
  circleActionLoading,
  circleMembers,
  circleSearchQuery,
  circleSearchResults,
  defaultVibeAudience,
  isSearchingCircle,
  mutedAccounts,
  onAddToCircle,
  onChangeAudience,
  onChangeSearchQuery,
  onRemoveFromCircle,
  onUnblock,
  onUnmute,
}: {
  blockedAccounts: BlockedAccountRow[];
  circleActionLoading: boolean;
  circleMembers: CircleMember[];
  circleSearchQuery: string;
  circleSearchResults: CircleUser[];
  defaultVibeAudience: "public" | "followers" | "circle";
  isSearchingCircle: boolean;
  mutedAccounts: MutedAccountRow[];
  onAddToCircle: (username: string) => void;
  onChangeAudience: (value: "public" | "followers" | "circle") => void;
  onChangeSearchQuery: (value: string) => void;
  onRemoveFromCircle: (username: string) => void;
  onUnblock: (userId: string, username?: string) => void | Promise<void>;
  onUnmute: (username?: string) => void | Promise<void>;
}) {
  return (
    <>
      <div
        className="surface-card flex flex-col gap-4 p-5 scroll-mt-24"
        id="vibe-circle"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold text-foreground">
            <LockIcon className="size-4 text-primary" />
            <span>Cercle Privé</span>
          </div>
          <span className="chip text-[11px]">
            {circleMembers.length} membre
            {circleMembers.length > 1 ? "s" : ""}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          Partagez des publications exclusives visibles uniquement par les
          personnes sélectionnées.
        </p>

        <div className="flex flex-col gap-1.5">
          <Label
            className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider"
            htmlFor="vibe-default-audience"
          >
            Audience par défaut des nouvelles publications
          </Label>
          <Select
            onValueChange={(value) =>
              onChangeAudience(value as "public" | "followers" | "circle")
            }
            value={defaultVibeAudience}
          >
            <SelectTrigger
              className="w-full text-xs"
              id="vibe-default-audience"
              size="sm"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="public">Publique (Tout le monde)</SelectItem>
              <SelectItem value="followers">Abonnés uniquement</SelectItem>
              <SelectItem value="circle">Cercle Privé uniquement</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-2 pt-2">
          <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            Ajouter un utilisateur au Cercle Privé
          </label>
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <input
              className="field-input text-xs w-full pl-8 pr-3 py-1.5 rounded-lg border border-border/70 bg-card text-foreground placeholder:text-muted-foreground"
              onChange={(e) => onChangeSearchQuery(e.target.value)}
              placeholder="Rechercher par pseudonyme (@pseudo)…"
              type="text"
              value={circleSearchQuery}
            />
            {isSearchingCircle && (
              <Loader2Icon className="absolute right-3 top-1/2 -translate-y-1/2 size-3.5 animate-spin text-muted-foreground" />
            )}
          </div>

          {circleSearchResults.length > 0 && (
            <div className="rounded-xl border border-border/60 bg-card p-2 flex flex-col gap-1 shadow-md">
              {circleSearchResults.slice(0, 5).map((u) => {
                const alreadyIn = circleMembers.some(
                  (m) => m.username === u.username
                );
                return (
                  <div
                    className="flex items-center justify-between p-2 rounded-lg hover:bg-muted/30 transition-colors"
                    key={u.id}
                  >
                    <div className="flex items-center gap-2">
                      <span className="flex size-6 items-center justify-center rounded-full bg-primary/10 text-primary text-[10px] font-bold uppercase">
                        {u.username[0]}
                      </span>
                      <div className="flex flex-col">
                        <span className="text-xs font-semibold text-foreground">
                          {u.display_name || u.username}
                        </span>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          @{u.username}
                        </span>
                      </div>
                    </div>
                    {alreadyIn ? (
                      <span className="text-[11px] text-muted-foreground font-medium">
                        Déjà membre
                      </span>
                    ) : (
                      <button
                        className="rounded-lg bg-primary/10 text-primary px-2.5 py-1 text-[11px] font-semibold hover:bg-primary/20 transition-colors cursor-pointer"
                        disabled={circleActionLoading}
                        onClick={() => onAddToCircle(u.username)}
                        type="button"
                      >
                        Ajouter
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-2">
            {circleMembers.length === 0 ? (
              <span className="text-xs text-muted-foreground italic">
                Aucun membre dans le cercle privé.
              </span>
            ) : (
              circleMembers.map((m) => (
                <span
                  className="inline-flex items-center gap-1.5 rounded-full bg-muted/60 border border-border/60 px-2.5 py-1 text-xs text-foreground"
                  key={m.username}
                >
                  <span>@{m.username}</span>
                  <button
                    aria-label={`Retirer @${m.username}`}
                    className="text-muted-foreground hover:text-destructive transition-colors cursor-pointer"
                    onClick={() => onRemoveFromCircle(m.username)}
                    type="button"
                  >
                    ×
                  </button>
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      <div
        className="surface-card flex flex-col gap-4 p-5 scroll-mt-24"
        id="vibe-blocked"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold text-foreground">
            <BanIcon className="size-4 text-primary" />
            <span>Comptes bloqués &amp; masqués sur Vibe</span>
          </div>
          <span className="chip text-[11px]">
            {blockedAccounts.length} bloqué
            {blockedAccounts.length > 1 ? "s" : ""} · {mutedAccounts.length}{" "}
            masqué{mutedAccounts.length > 1 ? "s" : ""}
          </span>
        </div>

        <VibeModerationAccountsGrid
          blockedAccounts={blockedAccounts}
          mutedAccounts={mutedAccounts}
          onUnblock={onUnblock}
          onUnmute={onUnmute}
        />
      </div>
    </>
  );
}
