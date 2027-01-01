import { readFileSync } from "node:fs";
import path from "node:path";
import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";
import {
  mayComputerFile,
  mayComputerIncident,
  mayComputerJournalEntry,
  mayComputerQueueEntry,
  mayComputerSession,
  mayComputerWorkspace,
} from "@/lib/db/schema/may-computer";
import { toSafeComputerErrorMessage } from "@/lib/may/computer/broker";
import {
  MAY_COMPUTER_VM_SAFETY_RESERVE_BYTES,
  MAY_COMPUTER_VM_TOTAL_BYTES,
  MAY_COMPUTER_WORKSPACE_QUOTA_BYTES,
} from "@/lib/may/computer/constants";
import { parseVmTelemetryOutput } from "@/lib/may/computer/health";
import {
  InstaboxClientError,
  InstaboxVmClient,
} from "@/lib/may/computer/instabox-client";

const ROOT = path.resolve(import.meta.dirname, "../..");

describe("Phase 1 — Schéma DB et migration 0134_may_computer", () => {
  it("utilise userId en text sans FK vers l'ancienne table User uuid", () => {
    for (const table of [
      mayComputerWorkspace,
      mayComputerFile,
      mayComputerSession,
      mayComputerQueueEntry,
      mayComputerJournalEntry,
    ]) {
      const cfg = getTableConfig(table);
      const userIdCol = cfg.columns.find((c) => c.name === "userId");
      expect(userIdCol?.dataType).toBe("string");
      expect(userIdCol?.columnType).toBe("PgText");
      expect(cfg.foreignKeys).toSatisfy((fks: unknown[]) =>
        (fks as Array<{ reference: () => { foreignTable: unknown } }>).every(
          (fk) => {
            const name = getTableConfig(
              fk.reference().foreignTable as typeof mayComputerWorkspace
            ).name;
            return name !== "User";
          }
        )
      );
    }
    expect(getTableConfig(mayComputerIncident).name).toBe(
      "MayComputerIncident"
    );
  });

  it("enregistre 0134_may_computer dans _journal.json et check-db-schema.mjs", () => {
    const journal = JSON.parse(
      readFileSync(
        path.join(ROOT, "lib/db/migrations/meta/_journal.json"),
        "utf8"
      )
    ) as { entries: Array<{ tag: string; when: number }> };
    const idx = journal.entries.findIndex(
      (entry) => entry.tag === "0134_may_computer"
    );
    expect(idx).toBeGreaterThan(0);
    expect(journal.entries[idx]?.when).toBeGreaterThan(
      journal.entries[idx - 1]?.when ?? 0
    );

    const migrationSql = readFileSync(
      path.join(ROOT, "lib/db/migrations/0134_may_computer.sql"),
      "utf8"
    );
    expect(migrationSql).toContain(
      'CREATE TABLE IF NOT EXISTS "MayComputerWorkspace"'
    );
    expect(migrationSql).toContain(
      'CREATE TABLE IF NOT EXISTS "MayComputerIncident"'
    );

    const schemaCheck = readFileSync(
      path.join(ROOT, "scripts/check-db-schema.mjs"),
      "utf8"
    );
    for (const tbl of [
      "MayComputerWorkspace",
      "MayComputerFile",
      "MayComputerSession",
      "MayComputerQueueEntry",
      "MayComputerJournalEntry",
      "MayComputerIncident",
    ]) {
      expect(schemaCheck).toContain(`"${tbl}"`);
    }
  });

  it("respecte les constantes 20 Go partagés, 2 Go de marge et 1 Go par utilisateur", () => {
    expect(MAY_COMPUTER_VM_TOTAL_BYTES).toBe(20 * 1024 * 1024 * 1024);
    expect(MAY_COMPUTER_VM_SAFETY_RESERVE_BYTES).toBe(2 * 1024 * 1024 * 1024);
    expect(MAY_COMPUTER_WORKSPACE_QUOTA_BYTES).toBe(1 * 1024 * 1024 * 1024);
  });
});

describe("Phase 1 — Client InstaboxVmClient", () => {
  it("envoie X-API-Key et Idempotency-Key sur suspend/resume mais jamais sur exec", async () => {
    const calls: Array<{
      headers: Record<string, string>;
      method: string;
      url: string;
      body?: string;
    }> = [];

    const mockFetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const headersObj = Object.fromEntries(
          new Headers(init?.headers).entries()
        );
        calls.push({
          body: typeof init?.body === "string" ? init.body : undefined,
          headers: headersObj,
          method: init?.method ?? "GET",
          url: String(input),
        });
        if (String(input).endsWith("/exec")) {
          return new Response(
            JSON.stringify({ exitCode: 0, stderr: "", stdout: "ok" }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }
    );

    const client = new InstaboxVmClient({
      apiKey: "ibk_test_secret",
      baseUrl: "https://api.instabox.sh",
      fetch: mockFetch as unknown as typeof fetch,
    });

    await client.resumeMachine("vm-123", "idem-resume-1");
    await client.exec("vm-123", { argv: ["echo", "hello"] });
    await client.suspendMachine("vm-123", "idem-suspend-1");

    expect(calls).toHaveLength(3);
    expect(calls[0].headers["x-api-key"]).toBe("ibk_test_secret");
    expect(calls[0].headers["idempotency-key"]).toBe("idem-resume-1");

    expect(calls[1].headers["x-api-key"]).toBe("ibk_test_secret");
    expect(calls[1].headers["idempotency-key"]).toBeUndefined();
    expect(JSON.parse(calls[1].body ?? "{}")).toEqual({
      argv: ["echo", "hello"],
      timeoutSeconds: 320,
    });

    expect(calls[2].headers["idempotency-key"]).toBe("idem-suspend-1");
  });

  it("refuse cmd et argv simultanément sur exec et n'expose jamais de méthodes delete/create VM", async () => {
    const client = new InstaboxVmClient({
      apiKey: "ibk_test_secret",
      baseUrl: "https://api.instabox.sh",
      fetch: vi.fn() as unknown as typeof fetch,
    });

    await expect(
      client.exec("vm-1", { argv: ["ls"], cmd: "ls" } as never)
    ).rejects.toThrow();

    expect(
      (client as unknown as Record<string, unknown>).deleteMachine
    ).toBeUndefined();
    expect(
      (client as unknown as Record<string, unknown>).createMachine
    ).toBeUndefined();
  });

  it("réessaie sur 503 puis renvoie une erreur typée sur 401", async () => {
    let attempts = 0;
    const retryFetch = vi.fn(async () => {
      attempts += 1;
      if (attempts < 2) {
        return new Response("unavailable", { status: 503 });
      }
      return new Response(
        JSON.stringify([
          { id: "vm-shared", name: "mai-may-computer", status: "running" },
        ]),
        { status: 200 }
      );
    });

    const client = new InstaboxVmClient({
      apiKey: "ibk_test_secret",
      fetch: retryFetch as unknown as typeof fetch,
    });
    const machines = await client.listMachines();
    expect(machines).toHaveLength(1);
    expect(attempts).toBe(2);

    const unauthClient = new InstaboxVmClient({
      apiKey: "ibk_bad",
      fetch: vi.fn(
        async () => new Response("denied", { status: 401 })
      ) as unknown as typeof fetch,
    });
    await expect(unauthClient.listMachines()).rejects.toBeInstanceOf(
      InstaboxClientError
    );
  });
});

describe("Phase 1 — Télémétrie santé VM et filtrage erreurs", () => {
  it("parse correctement la télémétrie disque/RAM/CPU/conteneurs", () => {
    const parsed = parseVmTelemetryOutput(
      [
        "DISK_TOTAL=21474836480",
        "DISK_USED=10737418240",
        "DISK_FREE=10737418240",
        "RAM_TOTAL=8589934592",
        "RAM_FREE=4294967296",
        "CPU_CORES=4",
        "LOAD_1M=0.75",
        "CONTAINERS=2",
      ].join("\n")
    );
    expect(parsed).toEqual({
      activeContainers: 2,
      cpuCores: 4,
      diskFreeBytes: 10_737_418_240,
      diskTotalBytes: 21_474_836_480,
      diskUsedBytes: 10_737_418_240,
      load1m: 0.75,
      ramFreeBytes: 4_294_967_296,
      ramTotalBytes: 8_589_934_592,
    });
  });

  it("masque tout détail d'infrastructure ou clé API dans les erreurs rendues", () => {
    expect(
      toSafeComputerErrorMessage(
        new Error(
          "Instabox socket failed with ibk_secret123 on 169.254.169.254"
        )
      )
    ).toBe("L'ordinateur de May n'a pas pu terminer cette action.");
  });
});
