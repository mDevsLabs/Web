import { describe, expect, it } from "vitest";
import { normalizeAccountAlias } from "@/lib/integrations/accounts";

describe("multi-comptes plugins — alias nommable", () => {
  it("normalise les espaces et borne la longueur de l'alias personnalisé", () => {
    expect(normalizeAccountAlias("  Google   Pro  ")).toBe("Google Pro");
    expect(normalizeAccountAlias("   ")).toBeNull();
    expect(normalizeAccountAlias(null)).toBeNull();
    expect(normalizeAccountAlias("a".repeat(100))?.length).toBe(48);
  });
});
