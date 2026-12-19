import { generateKeyPairSync, sign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("electron", () => ({
  app: { getPath: () => "/tmp" },
  shell: { openPath: async () => "" },
}));

import { verifyInstallerManifestSignature } from "@/apps/desktop/src/updater";
import { resolveEffectiveDailyImageLimit } from "@/apps/site/lib/tiers";
import { sanitizeToolPayload } from "@/lib/agent/sanitize-tool-payload";
import { intersecterFiltres } from "@/lib/chat/skills";
import { genererCodeClasse } from "@/lib/quizzly/classroom-queries";
import { genererCodeInvite } from "@/lib/quizzly/social-queries";
import { getDocumentTimestampByIndex } from "@/lib/utils";

const ROOT = path.resolve(process.cwd());

describe("Audit 2026 — régressions ciblées", () => {
  describe("C-25 : getDocumentTimestampByIndex", () => {
    const d1 = new Date("2026-01-01T00:00:00.000Z");
    const docs = [{ createdAt: d1 }] as any[];

    it("retourne la date du document pour un index valide", () => {
      expect(getDocumentTimestampByIndex(docs, 0)).toEqual(d1);
    });

    it("ne lève pas d'exception sur tableau vide, index négatif ou index === length", () => {
      expect(getDocumentTimestampByIndex([], 0)).toBeInstanceOf(Date);
      expect(getDocumentTimestampByIndex(docs, -1)).toBeInstanceOf(Date);
      expect(getDocumentTimestampByIndex(docs, docs.length)).toBeInstanceOf(
        Date
      );
      expect(getDocumentTimestampByIndex(docs, 99)).toBeInstanceOf(Date);
    });
  });

  describe("C-13 : codes d'invitation Quizzly (CSPRNG + entropie)", () => {
    it("génère des codes CLS- et LGP- de 10 caractères alphanumériques tenant dans varchar(16)", () => {
      const classCodes = new Set(
        Array.from({ length: 50 }, () => genererCodeClasse())
      );
      const leagueCodes = new Set(
        Array.from({ length: 50 }, () => genererCodeInvite("LGP"))
      );
      expect(classCodes.size).toBe(50);
      expect(leagueCodes.size).toBe(50);
      for (const code of classCodes) {
        expect(code).toMatch(/^CLS-[A-HJ-NP-Z2-9]{10}$/);
        expect(code.length).toBeLessThanOrEqual(16);
      }
      for (const code of leagueCodes) {
        expect(code).toMatch(/^LGP-[A-HJ-NP-Z2-9]{10}$/);
        expect(code.length).toBeLessThanOrEqual(16);
      }
    });
  });

  describe("C-14 : intersection fail-closed des filtres MCP", () => {
    it("rétrécit les outils par intersection et échoue fermé sur null", () => {
      expect(
        intersecterFiltres([
          { s1: ["read", "write", "delete"] },
          { s1: ["read", "write"] },
        ])
      ).toEqual({ s1: ["read", "write"] });

      expect(intersecterFiltres([{ s1: ["read"] }, { s1: null }])).toEqual({
        s1: null,
      });
    });
  });

  describe("C-15 : redaction bornée des charges utiles d'outils", () => {
    it("masque les clés sensibles imbriquées (apiKey, token, password, authorization, cookie)", () => {
      const input = {
        nested: {
          apiKey: "sk-secret",
          authorization: "Bearer abc",
          cookie: "sid=123",
          ok: "valeur",
          password: "pw",
          privateKey: "pem",
          refreshToken: "rt",
        },
        query: "bonjour",
      };
      expect(sanitizeToolPayload(input)).toEqual({
        nested: {
          apiKey: "[REDACTED]",
          authorization: "[REDACTED]",
          cookie: "[REDACTED]",
          ok: "valeur",
          password: "[REDACTED]",
          privateKey: "[REDACTED]",
          refreshToken: "[REDACTED]",
        },
        query: "bonjour",
      });
    });

    it("est appliqué à l'écriture et à la lecture des ToolExecution", () => {
      const dbSrc = readFileSync(
        path.join(ROOT, "lib/db/agent-queries.ts"),
        "utf8"
      );
      const routeSrc = readFileSync(
        path.join(ROOT, "app/(chat)/api/agent/runs/route.ts"),
        "utf8"
      );
      expect(dbSrc).toContain("input: sanitizeToolPayload(params.input)");
      expect(routeSrc).toContain("input: sanitizeToolPayload(execution.input)");
      expect(routeSrc).toContain(
        "output: sanitizeToolPayload(execution.output)"
      );
    });
  });

  describe("C-09 : vérification de signature Ed25519 du manifeste desktop", () => {
    it("valide une signature correcte et rejette tout manifeste altéré ou clé tierce", () => {
      const { privateKey, publicKey } = generateKeyPairSync("ed25519");
      const pubPem = publicKey
        .export({ format: "pem", type: "spki" })
        .toString();
      const otherPubPem = generateKeyPairSync("ed25519")
        .publicKey.export({ format: "pem", type: "spki" })
        .toString();
      const payload = JSON.stringify({ files: [] });
      const sigB64 = sign(null, Buffer.from(payload), privateKey).toString(
        "base64"
      );

      expect(verifyInstallerManifestSignature(payload, sigB64, pubPem)).toBe(
        true
      );
      expect(
        verifyInstallerManifestSignature(`${payload} `, sigB64, pubPem)
      ).toBe(false);
      expect(
        verifyInstallerManifestSignature(payload, sigB64, otherPubPem)
      ).toBe(false);
      expect(verifyInstallerManifestSignature(payload, "invalid", pubPem)).toBe(
        false
      );
    });
  });

  describe("C-20 : plafond journalier d'images canonique avec boost", () => {
    it("additionne la limite du forfait et le boost actif", async () => {
      const sqlStub = async () => [{ total_boost: 7 }];
      const limit = await resolveEffectiveDailyImageLimit(
        sqlStub,
        "42",
        "Plus"
      );
      expect(limit).toBeGreaterThanOrEqual(17);
    });
  });

  describe("C-04, C-11, C-18, C-22, C-24, C-26 : contrats structurels", () => {
    it("C-04 : les deux routes cron purge-support purgent ticket_id IS NULL et les tombstones", () => {
      for (const rel of [
        "apps/site/app/api/cron/purge-support/route.ts",
        "app/(chat)/api/site/cron/purge-support/route.ts",
      ]) {
        const src = readFileSync(path.join(ROOT, rel), "utf8");
        expect(src).toContain("WHERE ticket_id IS NULL");
        expect(src).toContain("support_storage_tombstones");
      }
    });

    it("C-11 : build.yml n'installe plus @capacitor/*@8 de manière flottante", () => {
      const src = readFileSync(
        path.join(ROOT, ".github/workflows/build.yml"),
        "utf8"
      );
      expect(src).not.toContain("pnpm add --save-dev @capacitor/");
    });

    it("C-18 : weekly-audit.yml isole issues: write dans un job minimal séparé", () => {
      const src = readFileSync(
        path.join(ROOT, ".github/workflows/weekly-audit.yml"),
        "utf8"
      );
      const [header, jobs] = src.split("jobs:");
      expect(header).not.toContain("issues: write");
      expect(jobs).toContain("notify-audit-failure:");
      expect(jobs).toContain("issues: write");
    });

    it("C-22 : updater.ts utilise un répertoire privé, O_EXCL | O_NOFOLLOW et rename atomique", () => {
      const src = readFileSync(
        path.join(ROOT, "apps/desktop/src/updater.ts"),
        "utf8"
      );
      expect(src).toContain("fs.constants.O_EXCL");
      expect(src).toContain("fs.constants.O_NOFOLLOW");
      expect(src).toContain("fs.promises.rename(tempPath, finalPath)");
      expect(src).not.toContain("fs.createWriteStream(targetPath)");
    });

    it("C-24 : sync-native.mjs gère uri.getHost() quand le chemin Android est vide", () => {
      const src = readFileSync(
        path.join(ROOT, "apps/mobile/scripts/sync-native.mjs"),
        "utf8"
      );
      expect(src).toContain("uri.getHost()");
      expect(src).toContain('route.matches("^/[a-zA-Z0-9/_-]*$")');
    });

    it("C-26 : les handlers déclarés dans l'encart d'état réel d'AI_AGENTS_API.md existent", () => {
      const doc = readFileSync(
        path.join(ROOT, "docs/1-web/AI_AGENTS_API.md"),
        "utf8"
      );
      for (const rel of [
        "app/api/code/v1/chat/completions/route.ts",
        "app/api/code/v1/models/route.ts",
        "app/(chat)/api/site/v1/images/usage/route.ts",
        "apps/site/app/api/v1/chat/completions/route.ts",
        "apps/site/app/api/v1/images/generations/route.ts",
        "apps/site/app/api/v1/images/usage/route.ts",
      ]) {
        expect(doc).toContain(rel);
        expect(existsSync(path.join(ROOT, rel))).toBe(true);
      }
    });
  });
});
