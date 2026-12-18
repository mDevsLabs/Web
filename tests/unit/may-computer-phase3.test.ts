import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db/queries/connection", () => ({
  dbReady: vi.fn(async () => ({
    select: () => ({
      from: () => ({
        where: () => ({
          orderBy: () => ({
            limit: async () => [],
          }),
        }),
      }),
    }),
  })),
}));

import {
  detectExecutableSignature,
  inspectFileBytesPolicy,
  normalizeWorkspacePath,
} from "@/lib/may/computer/files";
import { InstaboxVmClient } from "@/lib/may/computer/instabox-client";
import {
  sanitizeJournalSummary,
  sanitizeVisitedSite,
} from "@/lib/may/computer/journal";
import { ensureDiskHeadroomForWrite } from "@/lib/may/computer/storage";

describe("Phase 3 — Validation fichiers, exécutables et chemins", () => {
  it("normalise les chemins /workspace et bloque toute traversée .. ou chemin hors espace", () => {
    expect(normalizeWorkspacePath("rapport.csv")).toBe("rapport.csv");
    expect(normalizeWorkspacePath("/workspace/data/out.json")).toBe(
      "data/out.json"
    );
    expect(normalizeWorkspacePath("../etc/passwd")).toBeNull();
    expect(normalizeWorkspacePath("/etc/passwd")).toBeNull();
    expect(normalizeWorkspacePath("a/../../secret")).toBeNull();
    expect(normalizeWorkspacePath("foo\0bar.txt")).toBeNull();
  });

  it("refuse les exécutables ELF, PE/MZ, Mach-O, Wasm, shebang shell et extensions dangereuses", () => {
    expect(
      detectExecutableSignature(new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x02]))
    ).toBeTruthy();
    expect(
      detectExecutableSignature(new Uint8Array([0x4d, 0x5a, 0x90, 0x00]))
    ).toBeTruthy();
    expect(
      detectExecutableSignature(new Uint8Array([0xfe, 0xed, 0xfa, 0xcf]))
    ).toBeTruthy();
    expect(
      detectExecutableSignature(new Uint8Array([0x00, 0x61, 0x73, 0x6d]))
    ).toBeTruthy();
    expect(
      detectExecutableSignature(Buffer.from("#!/bin/bash\nrm -rf /\n"))
    ).toBeTruthy();

    expect(
      inspectFileBytesPolicy({
        bytes: Buffer.from("hello"),
        filename: "payload.exe",
      }).ok
    ).toBe(false);
    expect(
      inspectFileBytesPolicy({
        bytes: Buffer.from("echo hi"),
        filename: "run.sh",
      }).ok
    ).toBe(false);
    expect(
      inspectFileBytesPolicy({
        bytes: Buffer.from("<svg onload=alert(1)/>"),
        filename: "bad.svg",
      }).ok
    ).toBe(false);

    // Accepte un CSV ou PDF légitime
    const csv = inspectFileBytesPolicy({
      bytes: Buffer.from("col1,col2\n1,2\n"),
      filename: "export.csv",
    });
    expect(csv.ok).toBe(true);
  });

  it("masque les secrets éventuels dans le journal et ne garde que le domaine public", () => {
    expect(
      sanitizeJournalSummary("Clé ibk_super_secret_123 utilisée sur page")
    ).not.toContain("ibk_super_secret_123");
    expect(sanitizeVisitedSite("https://example.org/docs/page?token=abc")).toBe(
      "example.org"
    );
    expect(sanitizeVisitedSite("file:///etc/passwd")).toBeNull();
  });
});

describe("Phase 3 — Budget disque 20 Go et marge de sécurité 2 Go", () => {
  it("refuse une écriture si la marge de 2 Go ne peut pas être préservée après nettoyage", async () => {
    // Disque presque plein : 18.5 Go utilisés / 20 Go total -> seulement 1.5 Go libres (< 2 Go)
    const mockFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            exitCode: 0,
            stderr: "",
            stdout: [
              "DISK_TOTAL=21474836480",
              "DISK_USED=19864223744",
              "DISK_FREE=1610612736",
              "RAM_TOTAL=8589934592",
              "RAM_FREE=4294967296",
              "CPU_CORES=4",
              "LOAD_1M=0.5",
              "CONTAINERS=1",
            ].join("\n"),
          }),
          { status: 200 }
        )
    );

    const client = new InstaboxVmClient({
      apiKey: "ibk_test",
      fetch: mockFetch as unknown as typeof fetch,
    });

    const res = await ensureDiskHeadroomForWrite({
      client,
      neededBytes: 1024 * 1024,
      vmId: "vm-shared",
    });
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain("saturé");
  });

  it("autorise l'écriture si la marge >= 2 Go reste respectée", async () => {
    const mockFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            exitCode: 0,
            stderr: "",
            stdout: [
              "DISK_TOTAL=21474836480",
              "DISK_USED=10737418240",
              "DISK_FREE=10737418240",
              "RAM_TOTAL=8589934592",
              "RAM_FREE=4294967296",
              "CPU_CORES=4",
              "LOAD_1M=0.5",
              "CONTAINERS=1",
            ].join("\n"),
          }),
          { status: 200 }
        )
    );

    const client = new InstaboxVmClient({
      apiKey: "ibk_test",
      fetch: mockFetch as unknown as typeof fetch,
    });

    const res = await ensureDiskHeadroomForWrite({
      client,
      neededBytes: 50 * 1024 * 1024,
      vmId: "vm-shared",
    });
    expect(res.allowed).toBe(true);
  });
});
