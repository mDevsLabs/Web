import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildIsolatedContainerRunArgs,
  containerNameForUser,
  hostWorkspacePathForUser,
  userComputerSlug,
} from "@/lib/may/computer/sessions";

const ROOT = path.resolve(import.meta.dirname, "../..");

describe("Phase 2 — Isolation des conteneurs et image minimale", () => {
  it("génère des identifiants isolés par utilisateur sans fuite d'ID brut", () => {
    const slugA = userComputerSlug("user-alpha-123");
    const slugB = userComputerSlug("user-beta-456");
    expect(slugA).not.toBe(slugB);
    expect(slugA).toMatch(/^[0-9a-f]{16}$/);
    expect(containerNameForUser("user-alpha-123")).toBe(`may-u-${slugA}`);
    expect(hostWorkspacePathForUser("user-alpha-123")).toBe(
      `/var/lib/may-computer/workspaces/${slugA}`
    );
  });

  it("impose un conteneur Docker durci : non-root, racine RO, seul /workspace RW, zéro socket Docker, zéro secret", () => {
    const args = buildIsolatedContainerRunArgs({
      containerName: "may-u-abc",
      hostWorkspaceDir: "/var/lib/may-computer/workspaces/abc",
    });
    const joined = args.join(" ");

    expect(args).toContain("--read-only");
    expect(joined).toContain("--user 1000:1000");
    expect(args).toContain("--cap-drop=ALL");
    expect(joined).toContain("--security-opt no-new-privileges:true");
    expect(args).toContain("--pids-limit=128");
    expect(args).toContain("--memory=768m");
    expect(args).toContain("--cpus=1.0");
    expect(joined).toContain("--tmpfs /tmp:rw,noexec,nosuid,nodev,size=128m");
    expect(joined).toContain(
      "-v /var/lib/may-computer/workspaces/abc:/workspace:rw"
    );

    // Interdictions absolues
    expect(joined).not.toContain("docker.sock");
    expect(joined).not.toContain("--privileged");
    expect(joined).not.toContain("INSTABOX_API_KEY");
    expect(joined).not.toContain("DATABASE_URL");
    expect(joined).not.toContain("MAI_API_KEY");
  });

  it("Dockerfile.base installe uniquement Chromium, Python, Node.js sans sudo ni cache", () => {
    const df = readFileSync(
      path.join(ROOT, "scripts/may-computer/Dockerfile.base"),
      "utf8"
    );
    const dfBody = df
      .split("\n")
      .filter((line) => !line.trim().startsWith("#"))
      .join("\n");
    expect(dfBody).toContain("chromium");
    expect(dfBody).toContain("python3");
    expect(dfBody).toContain("playwright-core");
    expect(dfBody).toContain("USER 1000:1000");
    expect(dfBody).toContain("chmod a-s");
    expect(dfBody).not.toContain("sudo");
    expect(dfBody).toContain("rm -rf /var/lib/apt/lists/*");
  });
});
