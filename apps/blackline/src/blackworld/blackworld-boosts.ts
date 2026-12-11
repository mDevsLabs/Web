import type { Profile } from '../types.ts';

export interface ActivePassBoost {
  id: string;
  kind: string;
  label: string;
  value: number;
  expiresAt: number;
}

export function getActiveBoosts(profile: Profile, nowMs = Date.now()): ActivePassBoost[] {
  const list = profile.blackworld?.activeBoosts ?? [];
  return list.filter((b) => b.expiresAt > nowMs);
}

export function activeBoostBonus(profile: Profile | undefined, kind: string, nowMs = Date.now()): number {
  if (!profile) return 0;
  let total = 0;
  for (const b of getActiveBoosts(profile, nowMs)) {
    if (b.kind === kind) total += b.value;
  }
  return total;
}
