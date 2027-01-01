import { requireAgentToolMetadata } from "@/lib/agent/tools/catalog";
import { defineTool } from "@/lib/agent/tools/define-tool";
import { toolFailure, toolSuccess } from "@/lib/agent/types";
import { devToolboxSchema, runDevToolbox } from "@/lib/ai/tools/dev-toolbox";
import {
  executeMaiMusicAction,
  maiMusicInputSchema,
} from "@/lib/ai/tools/mai-music";
import {
  runUnitFormatConversion,
  unitFormatConverterSchema,
} from "@/lib/ai/tools/unit-format-converter";

export const maiMusicAgentTool = defineTool({
  ...requireAgentToolMetadata("mai_music"),
  execute: async (input, context) => {
    try {
      return toolSuccess(await executeMaiMusicAction(input, context.userId));
    } catch (err) {
      return toolFailure(
        "music_error",
        err instanceof Error ? err.message : "mAI Music indisponible."
      );
    }
  },
  schema: maiMusicInputSchema,
  summarize: (data) =>
    data && typeof data === "object" && "message" in data
      ? String((data as { message: unknown }).message)
      : "Catalogue mAI Music consulté",
});

export const unitFormatConverterAgentTool = defineTool({
  ...requireAgentToolMetadata("unit_format_converter"),
  execute: async (input) => {
    const res = runUnitFormatConversion(input);
    if ("error" in res && typeof res.error === "string") {
      return toolFailure("conversion_error", res.error);
    }
    return toolSuccess(res);
  },
  schema: unitFormatConverterSchema,
  summarize: () => "Conversion effectuée",
});

export const devToolboxAgentTool = defineTool({
  ...requireAgentToolMetadata("dev_toolbox"),
  execute: async (input) => {
    const res = runDevToolbox(input);
    if ("error" in res && typeof res.error === "string") {
      return toolFailure("dev_toolbox_error", res.error);
    }
    return toolSuccess(res);
  },
  schema: devToolboxSchema,
  summarize: () => "Outil développeur exécuté",
});
