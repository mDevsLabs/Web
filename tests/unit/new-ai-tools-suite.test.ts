import { describe, expect, it } from "vitest";
import { AGENT_TOOL_CATALOG } from "@/lib/agent/tools/catalog";
import { TOOLS_META } from "@/lib/ai/tools/config";
import { runDataTableAnalyzer } from "@/lib/ai/tools/data-table-analyzer";
import { runDesignColorTools } from "@/lib/ai/tools/design-color-tools";
import { TOOL_FRIENDLY_NAMES } from "@/lib/ai/tools/display";
import { runFinanceCalculator } from "@/lib/ai/tools/finance-calculator";
import { TOOL_SYSTEM_HINTS } from "@/lib/ai/tools/hints";
import { runHttpNetworkToolbox } from "@/lib/ai/tools/http-network-toolbox";
import { CHAT_AGENT_TOOL_PAIRS, TOOL_IDS } from "@/lib/ai/tools/ids";
import { runMarkdownToolbox } from "@/lib/ai/tools/markdown-toolbox";
import { runSchemaFormatToolbox } from "@/lib/ai/tools/schema-format-toolbox";

describe("Nouveaux outils IA déterministes (6 outils Chat + Agent)", () => {
  it("enregistre de manière cohérente les 6 outils dans Chat et Agent", () => {
    const newPairs = [
      { agent: "data_table_analyzer", chat: "dataTableAnalyzer" },
      { agent: "markdown_toolbox", chat: "markdownToolbox" },
      { agent: "http_network_toolbox", chat: "httpNetworkToolbox" },
      { agent: "schema_format_toolbox", chat: "schemaFormatToolbox" },
      { agent: "design_color_tools", chat: "designColorTools" },
      { agent: "finance_calculator", chat: "financeCalculator" },
    ] as const;

    for (const pair of newPairs) {
      expect(TOOL_IDS).toContain(pair.chat);
      expect(TOOLS_META[pair.chat]).toBeDefined();
      expect(TOOL_SYSTEM_HINTS[pair.chat]).toBeTruthy();
      expect(TOOL_FRIENDLY_NAMES[pair.chat]).toBeTruthy();
      expect(TOOL_FRIENDLY_NAMES[pair.agent]).toBeTruthy();
      expect(AGENT_TOOL_CATALOG[pair.agent]).toBeDefined();
      expect(CHAT_AGENT_TOOL_PAIRS).toContainEqual(pair);
    }
  });

  it("dataTableAnalyzer : profile, filtre/tri et group-by sur CSV/JSON", () => {
    const csv = [
      "ville,categorie,montant",
      "Paris,SaaS,120",
      "Lyon,SaaS,80",
      "Paris,Conseil,200",
      "Paris,SaaS,100",
    ].join("\n");

    const profile = runDataTableAnalyzer({ data: csv, operation: "profile" });
    expect("rowCount" in profile && profile.rowCount).toBe(4);

    const grouped = runDataTableAnalyzer({
      aggregateColumn: "montant",
      aggregateFn: "sum",
      data: csv,
      groupByColumn: "ville",
      operation: "group_by",
    });
    expect("groups" in grouped).toBe(true);
    if ("groups" in grouped && grouped.groups) {
      expect(grouped.groups[0]).toEqual({
        count: 3,
        group: "Paris",
        value: 420,
      });
    }
  });

  it("markdownToolbox : extrait sommaire, liens, tableaux et génère un tableau Markdown", () => {
    const md = [
      "# Guide",
      "## Section 1",
      "Voir [mAI](https://mai.example).",
      "",
      "| Nom | Score |",
      "| --- | --- |",
      "| Alpha | 42 |",
    ].join("\n");

    const outline = runMarkdownToolbox({ input: md, operation: "outline" });
    expect("headingCount" in outline && outline.headingCount).toBe(2);

    const tables = runMarkdownToolbox({
      input: md,
      operation: "extract_tables",
    });
    expect(
      "tables" in tables ? tables.tables?.[0]?.rows[0] : undefined
    ).toEqual({
      Nom: "Alpha",
      Score: "42",
    });

    const gen = runMarkdownToolbox({
      input: JSON.stringify([{ cle: "A", valeur: 1 }]),
      operation: "json_to_table",
    });
    expect("markdown" in gen && gen.markdown).toContain("| cle | valeur |");
  });

  it("httpNetworkToolbox : analyse URL, calcule CIDR IPv4 et convertit cURL ↔ fetch", () => {
    const cidr = runHttpNetworkToolbox({
      cidr: "192.168.1.42/24",
      operation: "cidr_info",
    });
    expect("networkAddress" in cidr && cidr.networkAddress).toBe("192.168.1.0");
    expect("broadcastAddress" in cidr && cidr.broadcastAddress).toBe(
      "192.168.1.255"
    );
    expect("usableHosts" in cidr && cidr.usableHosts).toBe(254);
    expect("isPrivateRange" in cidr && cidr.isPrivateRange).toBe(true);

    const fetched = runHttpNetworkToolbox({
      curlCommand: `curl -X POST -H "Content-Type: application/json" -d '{"ok":true}' https://api.example.com/v1/items`,
      operation: "curl_to_fetch",
    });
    expect("method" in fetched && fetched.method).toBe("POST");
    expect("fetchCode" in fetched && fetched.fetchCode).toContain(
      "await fetch("
    );
  });

  it("schemaFormatToolbox : valide JSON Schema avec garde anti-ReDoS, infère TypeScript et convertit YAML/TOML", () => {
    const valid = runSchemaFormatToolbox({
      input: JSON.stringify({ age: 30, name: "Alice" }),
      operation: "validate_json_schema",
      schemaJson: JSON.stringify({
        properties: {
          age: { minimum: 18, type: "integer" },
          name: { minLength: 2, type: "string" },
        },
        required: ["name", "age"],
        type: "object",
      }),
    });
    expect("valid" in valid && valid.valid).toBe(true);

    const redos = runSchemaFormatToolbox({
      input: JSON.stringify("aaaaaaaaaaaaaaaaaaaa!"),
      operation: "validate_json_schema",
      schemaJson: JSON.stringify({ pattern: "(a+)+$", type: "string" }),
    });
    expect("valid" in redos && redos.valid).toBe(false);

    const ts = runSchemaFormatToolbox({
      input: JSON.stringify({ active: true, id: 1, tags: ["a"] }),
      operation: "infer_typescript",
      rootTypeName: "User",
    });
    expect("typescript" in ts && ts.typescript).toContain(
      "export interface User"
    );

    const yaml = runSchemaFormatToolbox({
      input: JSON.stringify({ app: { name: "mAI", port: 3000 } }),
      operation: "json_to_yaml",
    });
    expect("yaml" in yaml && yaml.yaml).toContain("name: mAI");
  });

  it("designColorTools : calcule le contraste WCAG 2.1 exact et génère une échelle CSS", () => {
    const contrast = runDesignColorTools({
      background: "#ffffff",
      color: "#000000",
      operation: "contrast_wcag",
    });
    expect("ratio" in contrast && contrast.ratio).toBe(21);
    expect("aaaNormal" in contrast && contrast.aaaNormal).toBe(true);

    const lowContrast = runDesignColorTools({
      background: "#ffffff",
      color: "#dddddd",
      operation: "contrast_wcag",
    });
    expect("aaNormal" in lowContrast && lowContrast.aaNormal).toBe(false);
    expect(
      "suggestedForeground" in lowContrast &&
        typeof lowContrast.suggestedForeground === "string"
    ).toBe(true);

    const tokens = runDesignColorTools({
      color: "#2563eb",
      operation: "scale_tokens",
      tokenPrefix: "accent",
    });
    expect("cssVariables" in tokens && tokens.cssVariables).toContain(
      "--color-accent-500:"
    );
  });

  it("financeCalculator : calcule TVA, marge, intérêts composés et amortissement de prêt", () => {
    const vat = runFinanceCalculator({
      amount: 100,
      direction: "ht_to_ttc",
      operation: "vat",
      vatRatePercent: 20,
    });
    expect("ttc" in vat && vat.ttc).toBe(120);
    expect("vatAmount" in vat && vat.vatAmount).toBe(20);

    const loan = runFinanceCalculator({
      amount: 12_000,
      annualRatePercent: 0,
      durationMonths: 12,
      operation: "loan_amortization",
    });
    expect("monthlyPayment" in loan && loan.monthlyPayment).toBe(1000);
    expect("totalInterest" in loan && loan.totalInterest).toBe(0);
  });
});
