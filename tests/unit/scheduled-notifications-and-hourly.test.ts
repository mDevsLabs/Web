import { describe, expect, it } from "vitest";
import {
  SCHEDULE_FREQUENCIES,
  scheduleRuleSchema,
} from "@/lib/agent/contracts";
import { nextOccurrenceFromRule } from "@/lib/agent/scheduler/occurrence";
import { resolveOnceDueAt } from "@/lib/agent/scheduler/once";
import {
  MAI_NOTIFICATION_TYPES,
  NOTIFICATION_TYPE_TO_PREF_KEY,
  NOTIFICATION_TYPES,
  originForNotificationType,
} from "@/lib/notifications/types";
import {
  alignLocalDateToFullHour,
  combineLocalDateAndHour,
  FULL_HOUR_OPTIONS,
  isFullHourDate,
  nextFullHourDate,
  splitLocalDateAndHour,
} from "@/lib/planning/hourly-policy";
import { parseNaturalDate } from "@/lib/planning/natural-date";

describe("Notifications de tâches planifiées (succès & erreurs)", () => {
  it("déclare les types dédiés succès et échec pour mAI Planning, May et invitations projet", () => {
    for (const type of [
      "planning_task_completed",
      "planning_task_failed",
      "may_task_completed",
      "may_task_failed",
      "project_invited",
    ] as const) {
      expect(MAI_NOTIFICATION_TYPES).toContain(type);
      expect(NOTIFICATION_TYPES).toContain(type);
      expect(originForNotificationType(type)).toBe("mai");
    }
  });

  it("sépare la préférence de succès et la préférence d'échec", () => {
    expect(NOTIFICATION_TYPE_TO_PREF_KEY.planning_task_completed).toBe(
      "planningTaskCompleted"
    );
    expect(NOTIFICATION_TYPE_TO_PREF_KEY.may_task_completed).toBe(
      "planningTaskCompleted"
    );
    expect(NOTIFICATION_TYPE_TO_PREF_KEY.planning_task_failed).toBe(
      "planningTaskFailed"
    );
    expect(NOTIFICATION_TYPE_TO_PREF_KEY.may_task_failed).toBe(
      "planningTaskFailed"
    );
  });
});

describe("Granularité horaire minimum sans minutes (cron-hourly.yml)", () => {
  it("fournit exactement 24 heures pleines (00:00 → 23:00)", () => {
    expect(FULL_HOUR_OPTIONS).toHaveLength(24);
    expect(FULL_HOUR_OPTIONS[0]).toEqual({ label: "00:00", value: 0 });
    expect(FULL_HOUR_OPTIONS[23]).toEqual({ label: "23:00", value: 23 });
  });

  it("valide strictement les dates à l'heure pleine (:00) et refuse les minutes", () => {
    expect(isFullHourDate(new Date("2026-10-01T09:00:00.000Z"), "UTC")).toBe(
      true
    );
    expect(
      isFullHourDate(new Date("2026-10-01T07:00:00.000Z"), "Europe/Paris")
    ).toBe(true);
    expect(isFullHourDate(new Date("2026-10-01T09:15:00.000Z"), "UTC")).toBe(
      false
    );
    expect(isFullHourDate(new Date("2026-10-01T09:00:30.000Z"), "UTC")).toBe(
      false
    );
  });

  it("aligne et décompose proprement une date locale en date + heure pleine", () => {
    const raw = new Date(2026, 9, 1, 14, 37, 22);
    const aligned = alignLocalDateToFullHour(raw);
    expect(aligned.getHours()).toBe(14);
    expect(aligned.getMinutes()).toBe(0);
    expect(aligned.getSeconds()).toBe(0);

    const next = nextFullHourDate(raw, 1);
    expect(next.getHours()).toBe(15);
    expect(next.getMinutes()).toBe(0);

    expect(splitLocalDateAndHour("2026-10-01T14:37")).toEqual({
      date: "2026-10-01",
      hour: 14,
    });
    expect(combineLocalDateAndHour("2026-10-01", 9)).toBe("2026-10-01T09:00");
  });

  it("refuse les durées et heures en minutes dans parseNaturalDate", () => {
    const base = new Date(2026, 2, 11, 10, 0, 0, 0);
    expect(parseNaturalDate("dans 20 minutes", base)).toBeNull();
    expect(parseNaturalDate("dans une demi-heure", base)).toBeNull();
    expect(parseNaturalDate("demain 9h30", base)).toBeNull();
    expect(parseNaturalDate("14:45", base)).toBeNull();

    const valid = parseNaturalDate("demain 9h", base);
    expect(valid).not.toBeNull();
    expect(valid?.at.getHours()).toBe(9);
    expect(valid?.at.getMinutes()).toBe(0);
  });

  it("impose les heures pleines (:00) et supporte hourly dans Agent Schedules", () => {
    expect(SCHEDULE_FREQUENCIES).toContain("hourly");

    expect(
      scheduleRuleSchema.safeParse({
        frequency: "hourly",
        kind: "recurring",
      }).success
    ).toBe(true);

    expect(
      scheduleRuleSchema.safeParse({
        frequency: "daily",
        kind: "recurring",
        time: "09:00",
      }).success
    ).toBe(true);

    expect(
      scheduleRuleSchema.safeParse({
        frequency: "daily",
        kind: "recurring",
        time: "09:30",
      }).success
    ).toBe(false);

    expect(
      scheduleRuleSchema.safeParse({
        kind: "once",
        runAt: "2026-10-01T09:15",
      }).success
    ).toBe(false);

    const from = new Date("2026-09-14T07:25:00.000Z");
    const nextHourly = nextOccurrenceFromRule(
      { frequency: "hourly", kind: "recurring", time: "00:00" },
      "Europe/Paris",
      from
    );
    expect(nextHourly?.toISOString()).toBe("2026-09-14T08:00:00.000Z");

    const invalidOnce = resolveOnceDueAt({
      now: new Date("2026-01-01T00:00:00.000Z"),
      rule: { kind: "once", runAt: "2026-10-01T09:15" },
      timezone: "Europe/Paris",
    });
    expect(invalidOnce.ok).toBe(false);
  });
});
