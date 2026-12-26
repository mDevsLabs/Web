import { describe, expect, it } from "vitest";
import {
  explainAndPreviewCron,
  runDevToolbox,
} from "@/lib/ai/tools/dev-toolbox";
import {
  convertUnitValue,
  runUnitFormatConversion,
} from "@/lib/ai/tools/unit-format-converter";

describe("Nouveaux outils IA natifs (unitFormatConverter & devToolbox)", () => {
  it("convertit exactement unités physiques, données, couleurs et JSON ↔ CSV", () => {
    const kmToM = convertUnitValue(2.5, "km", "m");
    expect("result" in kmToM && kmToM.result).toBe(2500);

    const cToF = convertUnitValue(100, "c", "f");
    expect("result" in cToF && cToF.result).toBe(212);

    const hex = runUnitFormatConversion({
      input: "#00ff80",
      operation: "color_hex",
    });
    expect("rgb" in hex && hex.rgb).toBe("rgb(0, 255, 128)");

    const csv = runUnitFormatConversion({
      input: JSON.stringify([
        { nom: "Alpha", score: 10 },
        { nom: "Beta", score: 20 },
      ]),
      operation: "json_to_csv",
    });
    expect("csv" in csv && csv.csv).toContain("nom,score");
  });

  it("bloque les regex ReDoS et évalue les motifs sûrs", () => {
    const unsafe = runDevToolbox({
      operation: "regex_test",
      pattern: "(a+)+$",
      text: "aaaaaaaaaaaaaaaaaaaaaaaa!",
    });
    expect("error" in unsafe).toBe(true);

    const safe = runDevToolbox({
      flags: "g",
      operation: "regex_test",
      pattern: "\\b[a-z]+@mai\\.fr\\b",
      text: "Contact : equipe@mai.fr et support@mai.fr",
    });
    expect("matchCount" in safe && safe.matchCount).toBe(2);
  });

  it("explique une expression CRON et calcule les prochaines occurrences UTC", () => {
    const refDate = new Date("2026-12-24T10:00:00.000Z");
    const res = explainAndPreviewCron("*/15 * * * *", 3, refDate);
    expect("nextRunsUtc" in res).toBe(true);
    if ("nextRunsUtc" in res) {
      expect(res.nextRunsUtc).toEqual([
        "2026-12-24T10:15:00.000Z",
        "2026-12-24T10:30:00.000Z",
        "2026-12-24T10:45:00.000Z",
      ]);
    }
  });
});
