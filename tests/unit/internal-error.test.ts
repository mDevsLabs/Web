import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  internalServerError,
  internalServerErrorResponse,
} from "@/lib/api/internal-error";

/**
 * BUG-M34 — les handlers renvoyaient `err.message` brut, les 300 premiers
 * caractères du corps S3 (`details`) et le message amont You.com. Ces messages
 * nomment des tables, des colonnes, des buckets et l'état d'une clé, et
 * partaient jusque sur des endpoints anonymes.
 */

function read(relative: string): string {
  return readFileSync(path.join(process.cwd(), relative), "utf8");
}

describe("Erreurs internes — charge utile générique", () => {
  it("renvoie un message générique et un requestId, sans le détail", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const payload = internalServerError(
        "register",
        new Error(
          'relation "users" does not exist at postgres://user:secret@host/db'
        )
      );
      expect(payload.error).toBe("Erreur interne du serveur.");
      expect(payload.requestId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
      );
      expect(JSON.stringify(payload)).not.toContain("postgres://");
      expect(JSON.stringify(payload)).not.toContain("relation");
      // L'erreur complète est journalisée, avec le même requestId.
      expect(log).toHaveBeenCalledTimes(1);
      const logged = String(log.mock.calls[0][1]);
      expect(logged).toContain("relation");
      expect(String(log.mock.calls[0][0])).toContain(payload.requestId);
    } finally {
      log.mockRestore();
    }
  });

  it("produit une Response JSON générique au statut demandé", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const response = internalServerErrorResponse(
        "upload-file (S3)",
        new Error("SignatureDoesNotMatch: bucket=secret-bucket"),
        503
      );
      expect(response.status).toBe(503);
      const body = await response.json();
      expect(body.error).toBe("Erreur interne du serveur.");
      expect(body.requestId).toBeTruthy();
      expect(JSON.stringify(body)).not.toContain("secret-bucket");
    } finally {
      log.mockRestore();
    }
  });
});

describe("Erreurs internes — aucun handler ne relaie le message brut", () => {
  it("le contournement de maintenance renvoie un requestId", () => {
    const route = read("app/api/maintenance/bypass/route.ts");
    expect(route).toContain("internalServerErrorResponse");
    expect(route).not.toContain("error.message : String(error)");
  });
});
