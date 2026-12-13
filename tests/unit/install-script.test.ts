import { describe, expect, it } from "vitest";
import { GET } from "@/app/install.sh/route";
import {
  INSTALL_SCRIPT_CONTENT_TYPE,
  INSTALL_SCRIPT_SH,
} from "@/lib/code/install-script";
import { estCheminStatiquePublic } from "@/lib/security/proxy-policy";

describe("Installeur cURL /install.sh", () => {
  it("est exempté de l'authentification dans proxy-policy sans ouvrir d'autres chemins", () => {
    expect(estCheminStatiquePublic("/install.sh")).toBe(true);
    expect(estCheminStatiquePublic("/install.sh/extra")).toBe(false);
  });

  it("sert un script bash valide avec bannière mAI, vérification SHA-256 et support --desktop", async () => {
    const response = GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      INSTALL_SCRIPT_CONTENT_TYPE
    );

    const body = await response.text();
    expect(body).toBe(INSTALL_SCRIPT_SH);
    expect(body.startsWith("#!/usr/bin/env bash\n")).toBe(true);
    expect(body).not.toContain("@DOLLAR@");
    expect(body).toContain("installer-manifest.json");
    expect(body).toContain("--desktop");
    expect(body).toContain("mai-code-desktop-");
    expect(body).toContain("mai-cli-linux-x64-baseline.tar.gz");
    // Contrat avec `mai uninstall` (`cleanShellConfig`)
    expect(body).toContain("# mai\\n");
    expect(body).toContain(".mai/bin");
  });
});
