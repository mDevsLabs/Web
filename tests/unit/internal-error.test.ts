import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  internalServerError,
  internalServerErrorJson,
  internalServerErrorResponse,
} from "@/api-errors";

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

  it("passe par `c.json` côté Hono", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const c = {
        json: (body: unknown, status: number) => ({ body, status }),
      };
      const result = internalServerErrorJson(c, "login", new Error("boom")) as {
        body: { error?: string };
        status: number;
      };
      expect(result.status).toBe(500);
      expect(result.body.error).toBe("Erreur interne du serveur.");
    } finally {
      log.mockRestore();
    }
  });
});

describe("Erreurs internes — aucun handler ne relaie le message brut", () => {
  it.each([
    ["auth.ts", ["/register", "/login", "/verify-login", "/resend-code"]],
    ["storage.ts", []],
    ["web.ts", []],
  ])("%s n'expose plus err.message ni le corps amont", (file) => {
    const source = read(file);
    expect(source).not.toContain("details: err?.message");
    expect(source).not.toContain("details: uploadResult.error?.slice(0, 300)");
    expect(source).not.toContain('error: err?.message || "Erreur serveur."');
  });

  it("les routes d'authentification passent par le helper", () => {
    const auth = read("auth.ts");
    for (const contexte of [
      "register",
      "login",
      "verify-login",
      "resend-code",
      "verify-code",
      "verify-new-email",
      "confirm-delete-account",
      "api-keys",
    ]) {
      expect(auth).toContain(`internalServerErrorJson(c, "${contexte}"`);
    }
  });

  it("le contournement de maintenance renvoie un requestId", () => {
    const route = read("app/api/maintenance/bypass/route.ts");
    expect(route).toContain("internalServerErrorResponse");
    expect(route).not.toContain("error.message : String(error)");
  });
});
