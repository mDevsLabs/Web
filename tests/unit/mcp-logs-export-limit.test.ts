// Bornes du paramètre `limit` de l'export des journaux MCP (BUG-L22).
//
// `Number("abc")` vaut `NaN`, `Number("-1")` un négatif et `Number("1.5")` un
// décimal : sans validation stricte, ces valeurs atteignent la clause `limit`
// de Drizzle. La route refuse, la requête renormalise.
import { describe, expect, it } from "vitest";
import {
  MCP_LOG_EXPORT_LIMIT_DEFAULT,
  MCP_LOG_EXPORT_LIMIT_MAX,
  normalizeMcpLogExportLimit,
  parseMcpLogExportLimit,
} from "@/lib/mcp/log-export-limit";

function limite(raw: string | null): number | null {
  const parsed = parseMcpLogExportLimit(raw);
  return parsed.ok ? parsed.limit : null;
}

describe("parseMcpLogExportLimit", () => {
  it("applique la valeur par défaut quand le paramètre est absent", () => {
    expect(limite(null)).toBe(MCP_LOG_EXPORT_LIMIT_DEFAULT);
    expect(MCP_LOG_EXPORT_LIMIT_DEFAULT).toBe(100);
  });

  it("refuse une saisie vide, textuelle, décimale ou non positive", () => {
    for (const raw of ["", "   ", "abc", "0", "-1", "1.5", "50px", "١٠"]) {
      const parsed = parseMcpLogExportLimit(raw);
      expect(parsed.ok, `« ${JSON.stringify(raw)} » doit être refusé`).toBe(
        false
      );
      if (!parsed.ok) {
        expect(parsed.reason).toContain("limit");
      }
    }
  });

  it("accepte un entier positif et plafonne au-delà du maximum", () => {
    expect(limite("50")).toBe(50);
    expect(limite(" 50 ")).toBe(50);
    expect(limite(String(MCP_LOG_EXPORT_LIMIT_MAX))).toBe(
      MCP_LOG_EXPORT_LIMIT_MAX
    );
    expect(limite("9999")).toBe(MCP_LOG_EXPORT_LIMIT_MAX);
  });
});

describe("normalizeMcpLogExportLimit", () => {
  it("ne laisse jamais NaN, zéro, négatif ou dépassement atteindre Drizzle", () => {
    expect(normalizeMcpLogExportLimit(Number.NaN)).toBe(
      MCP_LOG_EXPORT_LIMIT_DEFAULT
    );
    expect(normalizeMcpLogExportLimit(Number.POSITIVE_INFINITY)).toBe(
      MCP_LOG_EXPORT_LIMIT_DEFAULT
    );
    expect(normalizeMcpLogExportLimit("50")).toBe(MCP_LOG_EXPORT_LIMIT_DEFAULT);
    expect(normalizeMcpLogExportLimit(0)).toBe(1);
    expect(normalizeMcpLogExportLimit(-5)).toBe(1);
    expect(normalizeMcpLogExportLimit(1.9)).toBe(1);
    expect(normalizeMcpLogExportLimit(900)).toBe(MCP_LOG_EXPORT_LIMIT_MAX);
    expect(normalizeMcpLogExportLimit(50)).toBe(50);
  });
});
