import { z } from "zod";
import { requireAgentToolMetadata } from "@/lib/agent/tools/catalog";
import { defineTool } from "@/lib/agent/tools/define-tool";
import { toolFailure, toolSuccess } from "@/lib/agent/types";
import { convertUnitValue } from "@/lib/tools/shared-utils";

/** Convertisseur d'unités en lecture seule, utilisable en Agent et en Plan. */
export const convertUnitsTool = defineTool({
  ...requireAgentToolMetadata("convert_units"),
  execute: async (input) => {
    const res = convertUnitValue(input.value, input.from, input.to);
    if (!res.ok) {
      return toolFailure("unsupported_conversion", res.error);
    }
    return toolSuccess({
      from: input.from,
      result: Number(res.result.toFixed(6)),
      to: input.to,
      value: input.value,
    });
  },
  schema: z.object({
    from: z.string().min(1).max(16),
    to: z.string().min(1).max(16),
    value: z.number(),
  }),
  summarize: (data) => {
    if (data && typeof data === "object" && "result" in data && "to" in data) {
      const d = data as { result: unknown; to: unknown };
      return `${String(d.result)} ${String(d.to)}`;
    }
    return "Conversion effectuée";
  },
});
