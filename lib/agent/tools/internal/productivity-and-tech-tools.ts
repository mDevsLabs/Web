import { requireAgentToolMetadata } from "@/lib/agent/tools/catalog";
import { defineTool } from "@/lib/agent/tools/define-tool";
import { toolFailure, toolSuccess } from "@/lib/agent/types";
import {
  dataTableAnalyzerSchema,
  runDataTableAnalyzer,
} from "@/lib/ai/tools/data-table-analyzer";
import {
  designColorToolsSchema,
  runDesignColorTools,
} from "@/lib/ai/tools/design-color-tools";
import {
  financeCalculatorSchema,
  runFinanceCalculator,
} from "@/lib/ai/tools/finance-calculator";
import {
  httpNetworkToolboxSchema,
  runHttpNetworkToolbox,
} from "@/lib/ai/tools/http-network-toolbox";
import {
  markdownToolboxSchema,
  runMarkdownToolbox,
} from "@/lib/ai/tools/markdown-toolbox";
import {
  runSchemaFormatToolbox,
  schemaFormatToolboxSchema,
} from "@/lib/ai/tools/schema-format-toolbox";

export const dataTableAnalyzerAgentTool = defineTool({
  ...requireAgentToolMetadata("data_table_analyzer"),
  execute: async (input) => {
    const res = runDataTableAnalyzer(input);
    if ("error" in res && typeof res.error === "string") {
      return toolFailure("data_table_error", res.error);
    }
    return toolSuccess(res);
  },
  schema: dataTableAnalyzerSchema,
  summarize: () => "Données tabulaires analysées",
});

export const markdownToolboxAgentTool = defineTool({
  ...requireAgentToolMetadata("markdown_toolbox"),
  execute: async (input) => {
    const res = runMarkdownToolbox(input);
    if ("error" in res && typeof res.error === "string") {
      return toolFailure("markdown_error", res.error);
    }
    return toolSuccess(res);
  },
  schema: markdownToolboxSchema,
  summarize: () => "Traitement Markdown effectué",
});

export const httpNetworkToolboxAgentTool = defineTool({
  ...requireAgentToolMetadata("http_network_toolbox"),
  execute: async (input) => {
    const res = runHttpNetworkToolbox(input);
    if ("error" in res && typeof res.error === "string") {
      return toolFailure("http_network_error", res.error);
    }
    return toolSuccess(res);
  },
  schema: httpNetworkToolboxSchema,
  summarize: () => "Analyse HTTP / réseau effectuée",
});

export const schemaFormatToolboxAgentTool = defineTool({
  ...requireAgentToolMetadata("schema_format_toolbox"),
  execute: async (input) => {
    const res = runSchemaFormatToolbox(input);
    if ("error" in res && typeof res.error === "string") {
      return toolFailure("schema_format_error", res.error);
    }
    return toolSuccess(res);
  },
  schema: schemaFormatToolboxSchema,
  summarize: () => "Validation / conversion de schéma effectuée",
});

export const designColorToolsAgentTool = defineTool({
  ...requireAgentToolMetadata("design_color_tools"),
  execute: async (input) => {
    const res = runDesignColorTools(input);
    if ("error" in res && typeof res.error === "string") {
      return toolFailure("design_color_error", res.error);
    }
    return toolSuccess(res);
  },
  schema: designColorToolsSchema,
  summarize: () => "Analyse couleur / contraste WCAG effectuée",
});

export const financeCalculatorAgentTool = defineTool({
  ...requireAgentToolMetadata("finance_calculator"),
  execute: async (input) => {
    const res = runFinanceCalculator(input);
    if ("error" in res && typeof res.error === "string") {
      return toolFailure("finance_error", res.error);
    }
    return toolSuccess(res);
  },
  schema: financeCalculatorSchema,
  summarize: () => "Calcul financier effectué",
});
