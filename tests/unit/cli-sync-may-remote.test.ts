import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { sanitizeChildProcessEnv } from "@/apps/code/packages/core/src/security/child-env-sanitize";
import {
  isProjectScopedConfigPath,
  isWorkspaceExplicitlyTrusted,
  trustWorkspaceExplicitly,
} from "@/apps/code/packages/core/src/security/workspace-trust";
import {
  LocalRemoteRunCoordinator,
  listConfinedDirectory,
  readConfinedFile,
} from "@/apps/code/packages/server/src/remote-runner";
import { LocalRelayVerifier } from "@/apps/code/packages/server/src/security/remote-verify";
import {
  computeMaxConcurrentRuns,
  MAX_CONCURRENT_RUNS_HARD_CAP,
  MAX_DEVICES_PER_ACCOUNT,
  SUPPORTED_CLI_TARGETS,
  SYNCED_DIFF_RETENTION_DAYS,
  truncateUtf8WithNotice,
} from "@/lib/code/bridge-config";
import { signRelayRequest } from "@/lib/code/device-signature";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { force: true, recursive: true });
    }
  }
});

describe("Phases 1 à 6 — Concurrence, conflits, checkpoints, explorateur confiné et workspace-trust", () => {
  it("respecte les constantes produit (5 appareils, 90 j rétention, 12 cibles OS, troncature explicite)", () => {
    expect(MAX_DEVICES_PER_ACCOUNT).toBe(5);
    expect(SYNCED_DIFF_RETENTION_DAYS).toBe(90);
    expect(SUPPORTED_CLI_TARGETS).toHaveLength(12);
    expect(
      computeMaxConcurrentRuns({ cpuCount: 64, totalRamMb: 128_000 })
    ).toBe(MAX_CONCURRENT_RUNS_HARD_CAP);
    expect(computeMaxConcurrentRuns({ cpuCount: 2, totalRamMb: 4096 })).toBe(1);

    const truncated = truncateUtf8WithNotice("a".repeat(500), 100);
    expect(truncated.truncated).toBe(true);
    expect(Buffer.byteLength(truncated.text, "utf8")).toBeLessThanOrEqual(100);
    expect(truncated.text).toContain("tronqué");
  });

  it("nettoie le JWT mAI et les secrets de l'environnement des sous-processus shell (SEC-1)", () => {
    const cleaned = sanitizeChildProcessEnv({
      MAI_CODE_PASSWORD: "pwd",
      MAI_CODE_SERVER_PASSWORD: "spwd",
      MAI_DEVICE_PRIVATE_KEY: "priv",
      MAI_RELAY_SECRET: "rel",
      MAI_SESSION_TOKEN: "eyJ.secret.jwt",
      PATH: "/usr/bin",
    });
    expect(cleaned.PATH).toBe("/usr/bin");
    expect(cleaned.MAI_SESSION_TOKEN).toBeUndefined();
    expect(cleaned.MAI_CODE_PASSWORD).toBeUndefined();
    expect(cleaned.MAI_DEVICE_PRIVATE_KEY).toBeUndefined();
    expect(cleaned.MAI_RELAY_SECRET).toBeUndefined();
  });

  it("refuse les configs projet non approuvées et interdit toute confiance projet en run distant (SEC-1)", () => {
    const tmp = makeTempDir("mai-trust-");
    const globalDir = path.join(tmp, "global");
    const dataDir = path.join(tmp, "data");
    const repoDir = path.join(tmp, "repo");
    fs.mkdirSync(globalDir, { recursive: true });
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(repoDir, { recursive: true });

    expect(
      isProjectScopedConfigPath(path.join(repoDir, "mai.json"), { globalDir })
    ).toBe(true);
    expect(
      isProjectScopedConfigPath(path.join(globalDir, "mai.json"), { globalDir })
    ).toBe(false);

    expect(isWorkspaceExplicitlyTrusted(repoDir, dataDir)).toBe(false);
    trustWorkspaceExplicitly(repoDir, dataDir);
    expect(isWorkspaceExplicitlyTrusted(repoDir, dataDir)).toBe(true);
    // Run distant : jamais de confiance projet
    expect(
      isWorkspaceExplicitlyTrusted(repoDir, dataDir, { isRemoteRun: true })
    ).toBe(false);
  });

  it("vérifie les requêtes de relais côté serveur local et coupe immédiatement à la révocation (SEC-2)", () => {
    const verifier = new LocalRelayVerifier("secret-local-123");
    const now = Date.now();
    const signed = signRelayRequest({
      body: '{"prompt":"bonjour"}',
      method: "POST",
      nonce: "nonce-local-1234567890",
      path: "/api/remote/runs",
      relaySecret: "secret-local-123",
      timestampMs: now,
    });

    expect(
      verifier.verify({
        body: '{"prompt":"bonjour"}',
        method: "POST",
        nonceHeader: signed.headers["X-Mai-Nonce"],
        nowMs: now,
        path: "/api/remote/runs",
        signatureHeader: signed.headers["X-Mai-Relay-Signature"],
        timestampHeader: signed.headers["X-Mai-Timestamp"],
      }).ok
    ).toBe(true);

    verifier.revoke();
    const afterRevoke = verifier.verify({
      body: '{"prompt":"bonjour"}',
      method: "POST",
      nonceHeader: "nonce-local-autre-987654",
      nowMs: now + 1000,
      path: "/api/remote/runs",
      signatureHeader: signed.headers["X-Mai-Relay-Signature"],
      timestampHeader: String(now + 1000),
    });
    expect(afterRevoke.ok).toBe(false);
  });

  it("gère la concurrence, la file, les conflits même dossier, les approbations bornées et le checkpoint pré-run (CLI-D31, D32, D33, D37)", () => {
    const dir = makeTempDir("mai-run-");
    const targetFile = path.join(dir, "index.ts");
    fs.writeFileSync(targetFile, "export const v = 1;\n");

    const coord = new LocalRemoteRunCoordinator(2);
    const r1 = coord.admitRun({
      chatId: "c1",
      directory: dir,
      mode: "agent",
      runId: "run-1",
    });
    expect(r1.started).toBe(true);
    expect(r1.parallelSameFolderWarning).toBe(false);

    const r2 = coord.admitRun({
      chatId: "c2",
      directory: dir,
      mode: "agent",
      runId: "run-2",
    });
    expect(r2.started).toBe(true);
    expect(r2.parallelSameFolderWarning).toBe(true);
    expect(r2.parallelRunIds).toEqual(["run-1"]);

    // Troisième run mis en file visible (plafond 2)
    const r3 = coord.admitRun({
      chatId: "c3",
      directory: dir,
      mode: "agent",
      runId: "run-3",
    });
    expect(r3.started).toBe(false);
    expect(r3.queuedPosition).toBe(1);

    // Détection de conflit de fichier entre run-1 et run-2 sur le même dossier
    expect(
      coord.recordFileTouch("run-1", targetFile).conflictWithRunIds
    ).toEqual([]);
    expect(
      coord.recordFileTouch("run-2", targetFile).conflictWithRunIds
    ).toEqual(["run-1"]);

    // Approbation de session bornée à (conversationId, toolType)
    coord.grantSessionToolApproval("c1", "edit");
    expect(coord.hasSessionToolApproval("c1", "edit")).toBe(true);
    expect(coord.hasSessionToolApproval("c1", "shell")).toBe(false);
    expect(coord.hasSessionToolApproval("c2", "edit")).toBe(false);

    // Checkpoint pré-run + détection de conflit avant annulation (CLI-D37)
    coord.beginCheckpoint("c1", "run-1", dir);
    coord.captureBeforeEdit("c1", targetFile);
    fs.writeFileSync(targetFile, "export const v = 2;\n");
    coord.finalizeCheckpointAfterRun("c1");

    // Modification externe après la fin du run -> conflit signalé, pas d'écrasement silencieux
    fs.writeFileSync(targetFile, "export const v = 3;\n");
    const blockedRevert = coord.revertLastRun("c1");
    expect(blockedRevert.ok).toBe(false);
    if (!blockedRevert.ok) {
      expect(blockedRevert.code).toBe("conflict");
      expect(blockedRevert.conflictFiles).toContain("index.ts");
    }
    expect(fs.readFileSync(targetFile, "utf8")).toBe("export const v = 3;\n");

    // Restauration forcée explicite rétablit l'état pré-run
    const forced = coord.revertLastRun("c1", { forceOnConflict: true });
    expect(forced.ok).toBe(true);
    expect(fs.readFileSync(targetFile, "utf8")).toBe("export const v = 1;\n");
  });

  it("applique l'explorateur lecture seule confiné (.gitignore, cachés, .env noms seuls — CLI-D36/D29/D30)", () => {
    const dir = makeTempDir("mai-explorer-");
    fs.writeFileSync(path.join(dir, ".gitignore"), "secret-ignored.txt\n");
    fs.writeFileSync(path.join(dir, "visible.ts"), "export const ok = true;");
    fs.writeFileSync(path.join(dir, ".hidden"), "hidden");
    fs.writeFileSync(path.join(dir, "secret-ignored.txt"), "ignored");
    fs.writeFileSync(
      path.join(dir, ".env"),
      "SECRET_TOKEN=ne-jamais-lire\nPUBLIC_FLAG=1\n"
    );

    const listed = listConfinedDirectory({
      approvedRoots: [dir],
      directory: dir,
    });
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      const names = listed.entries.map((e) => e.name);
      expect(names).toContain("visible.ts");
      expect(names).toContain(".env");
      expect(names).not.toContain(".hidden");
      expect(names).not.toContain("secret-ignored.txt");
    }

    const envRead = readConfinedFile({
      approvedRoots: [dir],
      directory: dir,
      relativeFile: ".env",
    });
    expect(envRead.ok).toBe(true);
    if (envRead.ok) {
      expect(envRead.envProtected).toBe(true);
      expect(envRead.content).toBeNull();
      expect(envRead.variableNames).toEqual(["PUBLIC_FLAG", "SECRET_TOKEN"]);
    }

    const normalRead = readConfinedFile({
      approvedRoots: [dir],
      directory: dir,
      relativeFile: "visible.ts",
    });
    expect(normalRead.ok).toBe(true);
    if (normalRead.ok) {
      expect(normalRead.content).toContain("ok = true");
    }
  });
});
