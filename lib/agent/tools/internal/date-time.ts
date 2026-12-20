import { z } from "zod";
import { requireAgentToolMetadata } from "@/lib/agent/tools/catalog";
import { defineTool } from "@/lib/agent/tools/define-tool";
import { toolFailure, toolSuccess } from "@/lib/agent/types";
import {
  DEFAULT_PLANNING_TIMEZONE,
  isValidIANATimezone,
} from "@/lib/planning/recurrence";
import { getIsoWeek } from "@/lib/tools/shared-utils";

/** Date, heure exacte, semaine ISO et conversion de fuseau horaire (Agent & Plan). */
export const dateTimeTool = defineTool({
  ...requireAgentToolMetadata("date_time"),
  execute: async (input) => {
    const targetTz =
      input.timezone && isValidIANATimezone(input.timezone)
        ? input.timezone
        : DEFAULT_PLANNING_TIMEZONE;
    const base = input.isoDate ? new Date(input.isoDate) : new Date();
    if (!Number.isFinite(base.getTime())) {
      return toolFailure("invalid_date", "Date ISO invalide.");
    }
    return toolSuccess({
      formattedFr: new Intl.DateTimeFormat("fr-FR", {
        dateStyle: "full",
        timeStyle: "medium",
        timeZone: targetTz,
      }).format(base),
      isoUtc: base.toISOString(),
      isoWeek: getIsoWeek(base),
      timezone: targetTz,
    });
  },
  schema: z.object({
    isoDate: z.string().optional(),
    timezone: z.string().max(64).optional(),
  }),
  summarize: (data) => {
    if (data && typeof data === "object" && "formattedFr" in data) {
      return String((data as { formattedFr: unknown }).formattedFr);
    }
    return "Date et heure obtenues";
  },
});
