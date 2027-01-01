"use client";

import { BanIcon, EyeOffIcon } from "@mdevs/icons";

export const SYSTEM_VOICE_SENTINEL = "__system__";
export const VIBE_SETTINGS_KEY = "vibe_settings_cache";
export const VIBE_CIRCLE_KEY = "vibe_circle_cache";
export const VIBE_ME_KEY = "vibe_me_cache";
export const VIBE_BLOCKED_KEY = "vibe_blocked_cache";
export const VIBE_MUTED_KEY = "vibe_muted_cache";

export type VibeSettingsSectionProps = {
  unifiedModel: string;
  setUnifiedModel: (m: string) => void;
  unifiedVoice: string;
  setUnifiedVoice: (v: string) => void;
  availableVoices: Array<{ id: string; name: string }>;
  userPrefData?: {
    defaultChatModel?: string | null;
    defaultAudioVoice?: string | null;
  } | null;
  mutateUserPref: () => Promise<unknown>;
};

export interface BlockedAccountRow {
  blocked_display_name?: string | null;
  blocked_user_id: string | number;
  blocked_username?: string;
  id: number | string;
}

export interface MutedAccountRow {
  id: number | string;
  muted_display_name?: string | null;
  muted_username?: string;
}

export function VibeModerationAccountsGrid({
  blockedAccounts,
  mutedAccounts,
  onUnblock,
  onUnmute,
}: {
  blockedAccounts: BlockedAccountRow[];
  mutedAccounts: MutedAccountRow[];
  onUnblock: (userId: string, username?: string) => void | Promise<void>;
  onUnmute: (username?: string) => void | Promise<void>;
}) {
  const handleUnblockVibeUser = onUnblock;
  const handleUnmuteVibeUser = onUnmute;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
      <div className="flex flex-col gap-2">
        <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
          <BanIcon className="size-3" />
          Bloqués ({blockedAccounts.length})
        </span>
        {blockedAccounts.length === 0 ? (
          <p className="text-xs text-muted-foreground italic">
            Aucun compte bloqué.
          </p>
        ) : (
          <div className="divide-y divide-border/50 rounded-xl border border-border/60 max-h-40 overflow-y-auto">
            {blockedAccounts.map((b) => (
              <div
                className="flex items-center justify-between gap-2 p-2.5"
                key={b.id}
              >
                <div className="min-w-0">
                  <p className="font-semibold text-foreground truncate">
                    {b.blocked_display_name || b.blocked_username}
                  </p>
                  <p className="text-[11px] text-muted-foreground font-mono truncate">
                    @{b.blocked_username}
                  </p>
                </div>
                <button
                  className="rounded-lg border border-border/60 px-2.5 py-1 text-[11px] font-medium hover:bg-muted/50 cursor-pointer shrink-0"
                  onClick={() =>
                    void handleUnblockVibeUser(
                      String(b.blocked_user_id),
                      b.blocked_username
                    )
                  }
                  type="button"
                >
                  Débloquer
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
          <EyeOffIcon className="size-3" />
          Masqués ({mutedAccounts.length})
        </span>
        {mutedAccounts.length === 0 ? (
          <p className="text-xs text-muted-foreground italic">
            Aucun compte masqué.
          </p>
        ) : (
          <div className="divide-y divide-border/50 rounded-xl border border-border/60 max-h-40 overflow-y-auto">
            {mutedAccounts.map((m) => (
              <div
                className="flex items-center justify-between gap-2 p-2.5"
                key={m.id}
              >
                <div className="min-w-0">
                  <p className="font-semibold text-foreground truncate">
                    {m.muted_display_name || m.muted_username}
                  </p>
                  <p className="text-[11px] text-muted-foreground font-mono truncate">
                    @{m.muted_username}
                  </p>
                </div>
                <button
                  className="rounded-lg border border-border/60 px-2.5 py-1 text-[11px] font-medium hover:bg-muted/50 cursor-pointer shrink-0"
                  onClick={() => void handleUnmuteVibeUser(m.muted_username)}
                  type="button"
                >
                  Réactiver
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
