import { describe, expect, it } from "vitest";
import { AGENT_TOOL_IDS } from "@/lib/agent/tools/catalog";
import {
  buildMessageToolAnchorId,
  resolveToolDisplayInfo,
  summarizeMessageToolCalls,
  TOOL_FRIENDLY_NAMES,
} from "@/lib/ai/tools/display";
import { TOOL_IDS } from "@/lib/ai/tools/ids";

describe("Visibilité et libellés des outils IA", () => {
  it("couvre tous les outils natifs du Chat dans TOOL_FRIENDLY_NAMES", () => {
    for (const id of TOOL_IDS) {
      expect(
        TOOL_FRIENDLY_NAMES[id],
        `Libellé manquant pour ${id}`
      ).toBeTruthy();
      const info = resolveToolDisplayInfo(id);
      expect(info.label.trim().length).toBeGreaterThan(0);
    }
  });

  it("couvre tous les outils du catalogue Agent en français", () => {
    for (const id of AGENT_TOOL_IDS) {
      const info = resolveToolDisplayInfo(id);
      expect(info.label, `Libellé manquant pour l'outil Agent ${id}`).not.toBe(
        id
      );
      expect(info.category).toBe("agent");
    }
  });

  it("résout les outils MCP hachés et les plugins connecteurs", () => {
    const mcp = resolveToolDisplayInfo("mcp_0123456789abcdef_list_issues");
    expect(mcp).toEqual({
      category: "mcp",
      label: "MCP : list issues",
    });

    const weather = resolveToolDisplayInfo("getWeather");
    expect(weather.category).toBe("plugin");
    expect(weather.label).toContain("Météo");
  });

  it("agrège les appels d'outils d'un message avec ordre, compteurs et ancres", () => {
    const summary = summarizeMessageToolCalls("msg-42", [
      { text: "Analyse en cours", type: "text" },
      { state: "output-available", toolCallId: "c1", type: "tool-webSearch" },
      { state: "output-available", toolCallId: "c2", type: "tool-readUrl" },
      {
        output: { error: "Timeout" },
        state: "output-available",
        toolCallId: "c3",
        type: "tool-webSearch",
      },
      {
        state: "input-available",
        toolCallId: "c4",
        toolName: "mcp_0123456789abcdef_search_code",
        type: "dynamic-tool",
      },
      {
        state: "input-streaming",
        toolCallId: "c5",
        type: "tool-generate_image",
      },
    ]);

    expect(summary).toHaveLength(4);
    expect(summary[0]).toMatchObject({
      anchorIds: [
        buildMessageToolAnchorId("msg-42", 1),
        buildMessageToolAnchorId("msg-42", 3),
      ],
      count: 2,
      label: "Recherche Web",
      rawToolId: "webSearch",
      status: "error",
    });
    expect(summary[1]).toMatchObject({
      count: 1,
      label: "Lecture de page Web",
      status: "done",
    });
    expect(summary[2]).toMatchObject({
      category: "mcp",
      count: 1,
      label: "MCP : search code",
      status: "running",
    });
    expect(summary[3]).toMatchObject({
      category: "agent",
      count: 1,
      label: "Génération d'image",
      status: "running",
    });
  });
});
