/**
 * Préférences compte Quizzly, pures et validées par Zod.
 *
 * Centralise les réglages synchronisés entre Paramètres -> Quizzly, le Coach IA,
 * le moteur de quiz, les animations, les ligues et les notifications QStash.
 */

import { z } from "zod";

export const COACH_TONES = [
  "bienveillant",
  "analytique",
  "socratique",
] as const;
export type CoachTone = (typeof COACH_TONES)[number];

export const DAILY_TARGETS = [1, 3, 5] as const;
export type DailyTarget = (typeof DAILY_TARGETS)[number];

export const LEAGUE_GOALS = ["monter", "maintenir"] as const;
export type LeagueGoal = (typeof LEAGUE_GOALS)[number];

export type QuizzlyPreferences = {
  animations: boolean;
  coachTone: CoachTone;
  dailyTarget: DailyTarget;
  leagueAlerts: boolean;
  leagueGoal: LeagueGoal;
  leagueZones: boolean;
  reminders: boolean;
};

export const DEFAULT_QUIZZLY_PREFERENCES: QuizzlyPreferences = {
  animations: true,
  coachTone: "bienveillant",
  dailyTarget: 3,
  leagueAlerts: true,
  leagueGoal: "monter",
  leagueZones: true,
  reminders: true,
};

export const quizzlyPreferencesPatchSchema = z
  .object({
    animations: z.boolean().optional(),
    coachTone: z.enum(COACH_TONES).optional(),
    dailyTarget: z
      .number()
      .int()
      .refine((v): v is DailyTarget => v === 1 || v === 3 || v === 5)
      .optional(),
    leagueAlerts: z.boolean().optional(),
    leagueGoal: z.enum(LEAGUE_GOALS).optional(),
    leagueZones: z.boolean().optional(),
    reminders: z.boolean().optional(),
  })
  .strict();

export type QuizzlyPreferencesPatch = z.infer<
  typeof quizzlyPreferencesPatchSchema
>;

export function normaliserPreferencesQuizzly(
  brut: unknown
): QuizzlyPreferences {
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) {
    return { ...DEFAULT_QUIZZLY_PREFERENCES };
  }
  const src = brut as Record<string, unknown>;
  const tone =
    typeof src.coachTone === "string" &&
    (COACH_TONES as readonly string[]).includes(src.coachTone)
      ? (src.coachTone as CoachTone)
      : DEFAULT_QUIZZLY_PREFERENCES.coachTone;
  const target =
    src.dailyTarget === 1 || src.dailyTarget === 3 || src.dailyTarget === 5
      ? (src.dailyTarget as DailyTarget)
      : DEFAULT_QUIZZLY_PREFERENCES.dailyTarget;
  const leagueGoal =
    src.leagueGoal === "maintenir" || src.leagueGoal === "monter"
      ? src.leagueGoal
      : DEFAULT_QUIZZLY_PREFERENCES.leagueGoal;

  return {
    animations:
      typeof src.animations === "boolean"
        ? src.animations
        : DEFAULT_QUIZZLY_PREFERENCES.animations,
    coachTone: tone,
    dailyTarget: target,
    leagueAlerts:
      typeof src.leagueAlerts === "boolean"
        ? src.leagueAlerts
        : DEFAULT_QUIZZLY_PREFERENCES.leagueAlerts,
    leagueGoal,
    leagueZones:
      typeof src.leagueZones === "boolean"
        ? src.leagueZones
        : DEFAULT_QUIZZLY_PREFERENCES.leagueZones,
    reminders:
      typeof src.reminders === "boolean"
        ? src.reminders
        : DEFAULT_QUIZZLY_PREFERENCES.reminders,
  };
}
