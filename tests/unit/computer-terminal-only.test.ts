import { describe, expect, it } from "vitest";
import { computerInputBodySchema } from "@/lib/may/computer/live-schemas";
import { normalizeTerminalCwd } from "@/lib/may/computer/terminal";

describe("Contrôle Ordinateur — Terminal uniquement", () => {
  it("accepte uniquement les commandes terminal dans computerInputBodySchema", () => {
    const valid = computerInputBodySchema.safeParse({
      input: { action: "terminal", command: "ls -la", cwd: "/workspace/src" },
    });
    expect(valid.success).toBe(true);

    const clickRejected = computerInputBodySchema.safeParse({
      input: { action: "clickAt", x: 100, y: 200 },
    });
    expect(clickRejected.success).toBe(false);

    const openRejected = computerInputBodySchema.safeParse({
      input: { action: "open", url: "https://example.com" },
    });
    expect(openRejected.success).toBe(false);
  });

  it("confine strictement le cwd normalisé dans /workspace", () => {
    expect(normalizeTerminalCwd()).toBe("/workspace");
    expect(normalizeTerminalCwd("/workspace/app/src")).toBe(
      "/workspace/app/src"
    );
    expect(normalizeTerminalCwd("/workspace/a/../b")).toBe("/workspace/b");
    expect(normalizeTerminalCwd("/workspace/../../etc")).toBe("/workspace/etc");
    expect(normalizeTerminalCwd("/etc/passwd")).toBe("/workspace");
  });
});
