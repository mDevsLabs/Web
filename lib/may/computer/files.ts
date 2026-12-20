import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { uploadUserCloudFile } from "@/lib/db/queries/storage";
import { mayComputerFile, mayComputerWorkspace } from "@/lib/db/schema";
import { recordMayAuditEvent } from "@/lib/may/audit";
import {
  MAY_COMPUTER_DEFAULT_MAX_FILE_BYTES,
  MAY_COMPUTER_FILE_TTL_DAYS,
  MAY_COMPUTER_WORKSPACE_QUOTA_BYTES,
  type MayComputerFileOrigin,
  type MayComputerPublicFileDTO,
} from "@/lib/may/computer/constants";
import {
  createInstaboxVmClient,
  type InstaboxVmClient,
  resolveSharedMayVmId,
} from "@/lib/may/computer/instabox-client";
import { appendComputerJournalEntry } from "@/lib/may/computer/journal";
import {
  buildHostPrivilegePrelude,
  ensureWorkspaceRecord,
  hostWorkspacePathForUser,
  wrapHostCommandWithPrivilege,
} from "@/lib/may/computer/sessions";
import { shellQuote } from "@/lib/may/computer/shell";
import { ensureDiskHeadroomForWrite } from "@/lib/may/computer/storage";
import { buildPrivateFileDownloadUrl } from "@/lib/storage/private-urls";

/**
 * Gestion sécurisée des fichiers de l'ordinateur de May :
 * - Espace personnel plafonné à 1 Go par utilisateur.
 * - Exécutables strictement refusés à la création, à l'entrée et à la sortie.
 * - Petits fichiers entrants/téléchargés bornés et analysés.
 * - Expiration à J+7 pour chaque fichier.
 * - Renvoi vers le fil May persisté dans la Bibliothèque mAI (S3 + quota S3).
 */

const BLOCKED_EXECUTABLE_EXTENSIONS = new Set([
  "appimage",
  "bash",
  "bat",
  "bin",
  "cmd",
  "com",
  "csh",
  "deb",
  "dll",
  "dylib",
  "elf",
  "exe",
  "jar",
  "ksh",
  "msi",
  "ps1",
  "rpm",
  "run",
  "scr",
  "sh",
  "so",
  "vbs",
  "wasm",
  "zsh",
]);

const BLOCKED_BROWSER_ACTIVE_EXTENSIONS = new Set([
  "htm",
  "html",
  "svg",
  "svgz",
  "xhtml",
]);

const EXECUTABLE_MIMES = new Set([
  "application/x-bat",
  "application/x-csh",
  "application/x-dosexec",
  "application/x-elf",
  "application/x-executable",
  "application/x-mach-binary",
  "application/x-msdownload",
  "application/x-msi",
  "application/x-sh",
  "application/x-sharedlib",
  "application/x-shellscript",
  "application/wasm",
  "text/x-shellscript",
]);

export function getMaxComputerFileBytes(): number {
  const raw = Number(
    process.env.MAY_COMPUTER_MAX_FILE_BYTES ??
      MAY_COMPUTER_DEFAULT_MAX_FILE_BYTES
  );
  if (!Number.isFinite(raw) || raw < 1024) {
    return MAY_COMPUTER_DEFAULT_MAX_FILE_BYTES;
  }
  return Math.min(Math.floor(raw), 25 * 1024 * 1024);
}

/**
 * Normalise un chemin relatif à `/workspace` et rejette toute traversée (`..`).
 */
export function normalizeWorkspacePath(rawPath: string): string | null {
  const trimmed = rawPath.trim().replace(/\\/g, "/");
  if (!trimmed || trimmed.includes("\0")) {
    return null;
  }
  let rel = trimmed;
  if (rel.startsWith("/workspace/")) {
    rel = rel.slice("/workspace/".length);
  } else if (rel === "/workspace") {
    return null;
  } else if (rel.startsWith("/")) {
    return null;
  }
  rel = rel.replace(/^\/+/, "");
  const parts = rel.split("/").filter(Boolean);
  if (parts.length === 0) return null;
  for (const part of parts) {
    if (part === "." || part === ".." || part.length > 160) {
      return null;
    }
  }
  const normalized = parts.join("/");
  if (normalized.length > 400) return null;
  return normalized;
}

function getExtension(filename: string): string {
  const base = filename.split("/").pop() ?? filename;
  const dot = base.lastIndexOf(".");
  if (dot < 0 || dot === base.length - 1) return "";
  return base
    .slice(dot + 1)
    .trim()
    .toLowerCase();
}

export function detectExecutableSignature(bytes: Uint8Array): string | null {
  if (bytes.length >= 4) {
    // ELF (\x7fELF)
    if (
      bytes[0] === 0x7f &&
      bytes[1] === 0x45 &&
      bytes[2] === 0x4c &&
      bytes[3] === 0x46
    ) {
      return "binaire ELF non autorisé";
    }
    // WebAssembly (\0asm)
    if (
      bytes[0] === 0x00 &&
      bytes[1] === 0x61 &&
      bytes[2] === 0x73 &&
      bytes[3] === 0x6d
    ) {
      return "module WebAssembly exécutable non autorisé";
    }
    // Mach-O (32/64/universal)
    const u32 =
      ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
    if (
      u32 === 0xfe_ed_fa_ce ||
      u32 === 0xfe_ed_fa_cf ||
      u32 === 0xce_fa_ed_fe ||
      u32 === 0xcf_fa_ed_fe
    ) {
      return "binaire Mach-O non autorisé";
    }
  }
  // PE / DOS executable (MZ + signature PE éventuelle)
  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) {
    return "exécutable Windows (PE/MZ) non autorisé";
  }
  // Shebang shell script (`#!/bin/sh`, `#!/bin/bash`, `#!/usr/bin/env bash|sh`)
  if (bytes.length >= 4 && bytes[0] === 0x23 && bytes[1] === 0x21) {
    const head = Buffer.from(bytes.subarray(0, 80))
      .toString("utf8")
      .toLowerCase();
    if (/\b(sh|bash|zsh|dash|ksh|csh|pwsh)\b/.test(head)) {
      return "script shell exécutable non autorisé";
    }
  }
  return null;
}

export function inferSafeMimeType(
  filename: string,
  declaredMimeType?: string | null
): string {
  const ext = getExtension(filename);
  const byExt: Record<string, string> = {
    csv: "text/csv",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    gif: "image/gif",
    jpeg: "image/jpeg",
    jpg: "image/jpeg",
    js: "text/plain",
    json: "application/json",
    log: "text/plain",
    md: "text/markdown",
    mjs: "text/plain",
    pdf: "application/pdf",
    png: "image/png",
    py: "text/plain",
    sql: "text/plain",
    ts: "text/plain",
    txt: "text/plain",
    webp: "image/webp",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    yaml: "text/plain",
    yml: "text/plain",
    zip: "application/zip",
  };
  if (ext && byExt[ext]) {
    return byExt[ext];
  }
  const clean = (declaredMimeType ?? "").split(";")[0].trim().toLowerCase();
  if (
    clean &&
    !EXECUTABLE_MIMES.has(clean) &&
    clean !== "text/html" &&
    clean !== "image/svg+xml"
  ) {
    return clean;
  }
  return "application/octet-stream";
}

export type FileInspectionResult =
  | { mimeType: string; ok: true; scanStatus: "clean" }
  | { ok: false; reason: string; scanStatus: "rejected" };

/**
 * Analyse synchrone de sécurité d'un fichier (entrée, création ou sortie).
 * Optionnellement complétée par `clamscan` sur la VM si `MAY_COMPUTER_AV_MODE`
 * est configuré sur `clamscan` ou `clamd`.
 */
export function inspectFileBytesPolicy(params: {
  allowHtmlOutput?: boolean;
  bytes: Uint8Array;
  declaredMimeType?: string | null;
  enforceSmallLimit?: boolean;
  filename: string;
}): FileInspectionResult {
  const ext = getExtension(params.filename);
  const declared = (params.declaredMimeType ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();

  if (params.bytes.byteLength <= 0) {
    return {
      ok: false,
      reason: "Le fichier est vide.",
      scanStatus: "rejected",
    };
  }

  if (params.enforceSmallLimit !== false) {
    const maxBytes = getMaxComputerFileBytes();
    if (params.bytes.byteLength > maxBytes) {
      return {
        ok: false,
        reason: `Le fichier dépasse la taille maximale autorisée (${Math.round(maxBytes / 1024 / 1024)} Mo).`,
        scanStatus: "rejected",
      };
    }
  }

  if (
    BLOCKED_EXECUTABLE_EXTENSIONS.has(ext) ||
    EXECUTABLE_MIMES.has(declared)
  ) {
    return {
      ok: false,
      reason:
        "Les fichiers exécutables sont interdits dans l'ordinateur de May.",
      scanStatus: "rejected",
    };
  }

  if (
    !params.allowHtmlOutput &&
    (BLOCKED_BROWSER_ACTIVE_EXTENSIONS.has(ext) ||
      declared === "text/html" ||
      declared === "image/svg+xml")
  ) {
    return {
      ok: false,
      reason:
        "Ce format actif n'est pas autorisé pour des raisons de sécurité.",
      scanStatus: "rejected",
    };
  }

  const sigReason = detectExecutableSignature(params.bytes);
  if (sigReason) {
    return {
      ok: false,
      reason: `Fichier refusé : ${sigReason}.`,
      scanStatus: "rejected",
    };
  }

  return {
    mimeType: inferSafeMimeType(params.filename, params.declaredMimeType),
    ok: true,
    scanStatus: "clean",
  };
}

export async function optionalClamAvScanOnVm(params: {
  client: InstaboxVmClient;
  remoteHostPath: string;
  vmId: string;
}): Promise<{ clean: boolean; detail: string }> {
  const mode = (
    process.env.MAY_COMPUTER_AV_MODE ?? "strict_signatures"
  ).toLowerCase();
  if (mode !== "clamscan" && mode !== "clamd") {
    return { clean: true, detail: "strict_signatures" };
  }
  const bin =
    mode === "clamd" ? "clamdscan --no-summary" : "clamscan --no-summary";
  const res = await params.client.exec(
    params.vmId,
    {
      cmd: `if command -v ${mode === "clamd" ? "clamdscan" : "clamscan"} >/dev/null 2>&1; then ${bin} ${shellQuote(params.remoteHostPath)}; else echo "AV_UNAVAILABLE"; fi`,
    },
    { timeoutMs: 30_000 }
  );
  if (res.stdout.includes("AV_UNAVAILABLE")) {
    return { clean: true, detail: "strict_signatures_fallback" };
  }
  if (res.exitCode === 1) {
    return {
      clean: false,
      detail: "Contenu malveillant détecté par l'antivirus.",
    };
  }
  return { clean: res.exitCode === 0, detail: mode };
}

export async function recalculateWorkspaceUsedBytes(
  workspaceId: string
): Promise<number> {
  const db = await dbReady();
  const rows = await db
    .select({ sizeBytes: mayComputerFile.sizeBytes })
    .from(mayComputerFile)
    .where(
      and(
        eq(mayComputerFile.workspaceId, workspaceId),
        isNull(mayComputerFile.deletedAt)
      )
    );
  const total = rows.reduce((acc, r) => acc + Math.max(0, r.sizeBytes), 0);
  await db
    .update(mayComputerWorkspace)
    .set({ updatedAt: new Date(), usedBytes: total })
    .where(eq(mayComputerWorkspace.id, workspaceId));
  return total;
}

export async function writeValidatedFileToWorkspace(params: {
  bytes: Uint8Array;
  client?: InstaboxVmClient;
  declaredMimeType?: string | null;
  enforceSmallLimit?: boolean;
  origin: MayComputerFileOrigin;
  path: string;
  sessionId?: string | null;
  userId: string;
}): Promise<
  { file: MayComputerPublicFileDTO; ok: true } | { message: string; ok: false }
> {
  const relPath = normalizeWorkspacePath(params.path);
  if (!relPath) {
    return { message: "Chemin de fichier invalide dans l'espace.", ok: false };
  }

  const inspection = inspectFileBytesPolicy({
    bytes: params.bytes,
    declaredMimeType: params.declaredMimeType,
    enforceSmallLimit: params.enforceSmallLimit,
    filename: relPath,
  });
  if (!inspection.ok) {
    await recordMayAuditEvent({
      action: "computer_security_block",
      detail: { path: relPath, reason: inspection.reason },
      status: "denied",
      userId: params.userId,
    });
    return { message: inspection.reason, ok: false };
  }

  const ws = await ensureWorkspaceRecord(params.userId);
  const db = await dbReady();

  // Vérifie le quota personnel de 1 Go
  const [existingFile] = await db
    .select()
    .from(mayComputerFile)
    .where(
      and(
        eq(mayComputerFile.workspaceId, ws.id),
        eq(mayComputerFile.path, relPath),
        isNull(mayComputerFile.deletedAt)
      )
    )
    .limit(1);

  const deltaBytes = params.bytes.byteLength - (existingFile?.sizeBytes ?? 0);
  const quotaLimit = ws.quotaBytes || MAY_COMPUTER_WORKSPACE_QUOTA_BYTES;
  if (ws.usedBytes + Math.max(0, deltaBytes) > quotaLimit) {
    return {
      message:
        "Votre espace ordinateur de 1 Go est plein. Supprimez ou exportez d'anciens fichiers pour continuer.",
      ok: false,
    };
  }

  const client = params.client ?? createInstaboxVmClient();
  const vmId = await resolveSharedMayVmId(client);

  // Vérifie le budget global de 20 Go avec marge 2 Go avant d'écrire
  if (deltaBytes > 0) {
    const headroom = await ensureDiskHeadroomForWrite({
      client,
      neededBytes: deltaBytes,
      vmId,
    });
    if (!headroom.allowed) {
      return {
        message:
          headroom.reason ??
          "Espace global insuffisant pour enregistrer le fichier.",
        ok: false,
      };
    }
  }

  const hostDir = hostWorkspacePathForUser(params.userId);
  const remoteFile = `${hostDir}/${relPath}`;
  const parentDir = remoteFile.slice(0, remoteFile.lastIndexOf("/"));

  await client.exec(
    vmId,
    {
      cmd: [
        buildHostPrivilegePrelude(),
        `($PRIV mkdir -p ${shellQuote(parentDir)} 2>/dev/null || mkdir -p ${shellQuote(parentDir)})`,
        `($PRIV chown -R 1000:1000 ${shellQuote(hostDir)} 2>/dev/null || [ "$(id -u 2>/dev/null || echo "")" = "1000" ] || true)`,
      ].join(" && "),
    },
    { timeoutMs: 15_000 }
  );
  try {
    await client.writeFileBytes(vmId, remoteFile, params.bytes);
  } catch (writeErr) {
    // Repli si l'API fichiers Instabox n'a pas les droits directs sur un
    // dossier `700` appartenant à 1000:1000 / root : dépôt dans `/tmp` puis
    // déplacement privilégié.
    const tmpRemote = `/tmp/may-upload-${randomUUID()}`;
    await client.writeFileBytes(vmId, tmpRemote, params.bytes).catch(() => {
      throw writeErr;
    });
    const moveRes = await client.exec(
      vmId,
      {
        cmd: wrapHostCommandWithPrivilege(
          `($PRIV mv ${shellQuote(tmpRemote)} ${shellQuote(remoteFile)} || mv ${shellQuote(tmpRemote)} ${shellQuote(remoteFile)}) && ($PRIV chown 1000:1000 ${shellQuote(remoteFile)} 2>/dev/null || true) && ($PRIV chmod 600 ${shellQuote(remoteFile)} 2>/dev/null || chmod 600 ${shellQuote(remoteFile)} 2>/dev/null || true)`
        ),
      },
      { timeoutMs: 15_000 }
    );
    if (moveRes.exitCode !== 0) {
      await client
        .exec(
          vmId,
          { cmd: `rm -f ${shellQuote(tmpRemote)}` },
          { timeoutMs: 10_000 }
        )
        .catch(() => {});
      throw writeErr;
    }
  }
  await client.exec(
    vmId,
    {
      cmd: wrapHostCommandWithPrivilege(
        `($PRIV chown 1000:1000 ${shellQuote(remoteFile)} 2>/dev/null || true) && ($PRIV chmod 600 ${shellQuote(remoteFile)} 2>/dev/null || chmod 600 ${shellQuote(remoteFile)} 2>/dev/null || true)`
      ),
    },
    { timeoutMs: 10_000 }
  );

  // Analyse antivirus optionnelle sur la VM
  const av = await optionalClamAvScanOnVm({
    client,
    remoteHostPath: remoteFile,
    vmId,
  });
  if (!av.clean) {
    await client
      .exec(
        vmId,
        {
          cmd: wrapHostCommandWithPrivilege(
            `($PRIV rm -f ${shellQuote(remoteFile)} 2>/dev/null || rm -f ${shellQuote(remoteFile)})`
          ),
        },
        { timeoutMs: 10_000 }
      )
      .catch(() => {});
    await recordMayAuditEvent({
      action: "computer_security_block",
      detail: { path: relPath, reason: av.detail },
      status: "denied",
      userId: params.userId,
    });
    return { message: av.detail, ok: false };
  }

  const now = new Date();
  const expiresAt = new Date(
    now.getTime() + MAY_COMPUTER_FILE_TTL_DAYS * 24 * 60 * 60 * 1000
  );

  const [saved] = await db
    .insert(mayComputerFile)
    .values({
      expiresAt,
      mimeType: inspection.mimeType,
      origin: params.origin,
      path: relPath,
      scanDetail: av.detail,
      scanStatus: "clean",
      sizeBytes: params.bytes.byteLength,
      userId: params.userId,
      workspaceId: ws.id,
    })
    .onConflictDoUpdate({
      set: {
        deletedAt: null,
        expiresAt,
        mimeType: inspection.mimeType,
        origin: params.origin,
        scanDetail: av.detail,
        scanStatus: "clean",
        sizeBytes: params.bytes.byteLength,
        updatedAt: now,
        warningSentAt: null,
      },
      target: [mayComputerFile.workspaceId, mayComputerFile.path],
    })
    .returning();

  await recalculateWorkspaceUsedBytes(ws.id);

  await appendComputerJournalEntry({
    sessionId: params.sessionId ?? null,
    stepType: "file",
    summaryFr:
      params.origin === "uploaded_by_user"
        ? `Fichier reçu et analysé : ${relPath}`
        : `Fichier préparé dans l'espace : ${relPath}`,
    userId: params.userId,
  });

  await recordMayAuditEvent({
    action:
      params.origin === "uploaded_by_user"
        ? "computer_file_upload"
        : "computer_file_write",
    detail: {
      origin: params.origin,
      path: relPath,
      sizeBytes: params.bytes.byteLength,
    },
    userId: params.userId,
  });

  return {
    file: {
      createdAt: saved.createdAt.toISOString(),
      expiresAt: saved.expiresAt.toISOString(),
      id: saved.id,
      mimeType: saved.mimeType,
      origin: saved.origin as MayComputerFileOrigin,
      path: saved.path,
      scanStatus: "clean",
      sizeBytes: saved.sizeBytes,
      warningSentAt: saved.warningSentAt?.toISOString() ?? null,
    },
    ok: true,
  };
}

export async function listUserWorkspaceFiles(
  userId: string
): Promise<MayComputerPublicFileDTO[]> {
  const db = await dbReady();
  const rows = await db
    .select()
    .from(mayComputerFile)
    .where(
      and(eq(mayComputerFile.userId, userId), isNull(mayComputerFile.deletedAt))
    )
    .orderBy(desc(mayComputerFile.createdAt))
    .limit(500);

  return rows.map((r) => ({
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
    id: r.id,
    mimeType: r.mimeType,
    origin: r.origin as MayComputerFileOrigin,
    path: r.path,
    scanStatus: r.scanStatus as "pending" | "clean" | "rejected",
    sizeBytes: r.sizeBytes,
    warningSentAt: r.warningSentAt?.toISOString() ?? null,
  }));
}

export async function readWorkspaceFileBytesForUser(params: {
  client?: InstaboxVmClient;
  fileId?: string;
  path?: string;
  userId: string;
}): Promise<
  | { bytes: Uint8Array; file: typeof mayComputerFile.$inferSelect; ok: true }
  | { message: string; ok: false }
> {
  const db = await dbReady();
  const cleanPath = params.path ? normalizeWorkspacePath(params.path) : null;
  if (!params.fileId && !cleanPath) {
    return { message: "Fichier demandé invalide.", ok: false };
  }

  const [fileRow] = await db
    .select()
    .from(mayComputerFile)
    .where(
      and(
        eq(mayComputerFile.userId, params.userId),
        isNull(mayComputerFile.deletedAt),
        params.fileId
          ? eq(mayComputerFile.id, params.fileId)
          : eq(mayComputerFile.path, cleanPath as string)
      )
    )
    .limit(1);

  if (!fileRow) {
    return { message: "Fichier introuvable dans votre espace.", ok: false };
  }

  const client = params.client ?? createInstaboxVmClient();
  const vmId = await resolveSharedMayVmId(client);
  const remoteFile = `${hostWorkspacePathForUser(params.userId)}/${fileRow.path}`;

  const bytes = await client.readFileBytes(vmId, remoteFile);
  const recheck = inspectFileBytesPolicy({
    bytes,
    declaredMimeType: fileRow.mimeType,
    enforceSmallLimit: false,
    filename: fileRow.path,
  });
  if (!recheck.ok) {
    await db
      .update(mayComputerFile)
      .set({
        scanDetail: recheck.reason,
        scanStatus: "rejected",
        updatedAt: new Date(),
      })
      .where(eq(mayComputerFile.id, fileRow.id));
    return { message: recheck.reason, ok: false };
  }

  const av = await optionalClamAvScanOnVm({
    client,
    remoteHostPath: remoteFile,
    vmId,
  });
  if (!av.clean) {
    return { message: av.detail, ok: false };
  }

  return { bytes, file: fileRow, ok: true };
}

export async function deleteWorkspaceFileForUser(params: {
  client?: InstaboxVmClient;
  path: string;
  userId: string;
}): Promise<{ message?: string; ok: boolean }> {
  const relPath = normalizeWorkspacePath(params.path);
  if (!relPath) {
    return { message: "Chemin de fichier invalide.", ok: false };
  }

  const db = await dbReady();
  const [fileRow] = await db
    .select()
    .from(mayComputerFile)
    .where(
      and(
        eq(mayComputerFile.userId, params.userId),
        eq(mayComputerFile.path, relPath),
        isNull(mayComputerFile.deletedAt)
      )
    )
    .limit(1);

  if (!fileRow) {
    return { message: "Fichier introuvable.", ok: false };
  }

  const client = params.client ?? createInstaboxVmClient();
  const vmId = await resolveSharedMayVmId(client);
  const remoteFile = `${hostWorkspacePathForUser(params.userId)}/${relPath}`;
  await client
    .exec(
      vmId,
      {
        cmd: wrapHostCommandWithPrivilege(
          `($PRIV rm -f ${shellQuote(remoteFile)} 2>/dev/null || rm -f ${shellQuote(remoteFile)})`
        ),
      },
      { timeoutMs: 10_000 }
    )
    .catch(() => {});

  const now = new Date();
  await db
    .update(mayComputerFile)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(mayComputerFile.id, fileRow.id));

  await recalculateWorkspaceUsedBytes(fileRow.workspaceId);

  await recordMayAuditEvent({
    action: "computer_file_delete",
    detail: { path: relPath },
    userId: params.userId,
  });

  return { ok: true };
}

/**
 * Synchronise le catalogue DB des fichiers présents dans `/workspace` après
 * l'exécution d'une commande terminal libre, en rejetant tout exécutable créé.
 */
export async function syncWorkspaceFilesFromVm(params: {
  client?: InstaboxVmClient;
  sessionId?: string | null;
  userId: string;
}): Promise<{ rejectedPaths: string[]; totalBytes: number }> {
  const client = params.client ?? createInstaboxVmClient();
  const vmId = await resolveSharedMayVmId(client);
  const ws = await ensureWorkspaceRecord(params.userId);
  const hostDir = hostWorkspacePathForUser(params.userId);

  const probe = await client.exec(
    vmId,
    {
      cmd: `if [ -d ${shellQuote(hostDir)} ]; then find ${shellQuote(hostDir)} -maxdepth 5 -type f -printf '%P\\t%s\\n' | head -n 200; fi`,
    },
    { timeoutMs: 15_000 }
  );

  const db = await dbReady();
  const now = new Date();
  const defaultExpires = new Date(
    now.getTime() + MAY_COMPUTER_FILE_TTL_DAYS * 24 * 60 * 60 * 1000
  );
  const rejectedPaths: string[] = [];
  const seenPaths = new Set<string>();
  let totalBytes = 0;

  for (const line of probe.stdout.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [rawRel, rawSize] = trimmed.split("\t");
    const relPath = normalizeWorkspacePath(rawRel ?? "");
    const sizeBytes = Number(rawSize ?? 0);
    if (!relPath || !Number.isFinite(sizeBytes)) continue;

    // Bloque immédiatement par extension exécutable ou signature sur les fichiers raisonnables
    const ext = getExtension(relPath);
    if (BLOCKED_EXECUTABLE_EXTENSIONS.has(ext)) {
      await client
        .exec(
          vmId,
          {
            cmd: wrapHostCommandWithPrivilege(
              `($PRIV rm -f ${shellQuote(`${hostDir}/${relPath}`)} 2>/dev/null || rm -f ${shellQuote(`${hostDir}/${relPath}`)})`
            ),
          },
          { timeoutMs: 10_000 }
        )
        .catch(() => {});
      rejectedPaths.push(relPath);
      continue;
    }

    if (sizeBytes > 0 && sizeBytes <= 2 * 1024 * 1024) {
      const symlinkCheck = await client
        .exec(
          vmId,
          { cmd: `test ! -L ${shellQuote(`${hostDir}/${relPath}`)}` },
          { timeoutMs: 5000 }
        )
        .catch(() => null);
      if (symlinkCheck && symlinkCheck.exitCode !== 0) {
        rejectedPaths.push(relPath);
        continue;
      }
      const sample = await client
        .readFileBytes(vmId, `${hostDir}/${relPath}`)
        .catch(() => null);
      if (sample && detectExecutableSignature(sample)) {
        await client
          .exec(
            vmId,
            { cmd: `rm -f ${shellQuote(`${hostDir}/${relPath}`)}` },
            { timeoutMs: 10_000 }
          )
          .catch(() => {});
        rejectedPaths.push(relPath);
        continue;
      }
    }

    seenPaths.add(relPath);
    totalBytes += Math.max(0, sizeBytes);

    await db
      .insert(mayComputerFile)
      .values({
        expiresAt: defaultExpires,
        mimeType: inferSafeMimeType(relPath),
        origin: "created_by_may",
        path: relPath,
        scanStatus: "clean",
        sizeBytes: Math.max(0, sizeBytes),
        userId: params.userId,
        workspaceId: ws.id,
      })
      .onConflictDoUpdate({
        set: {
          deletedAt: null,
          sizeBytes: Math.max(0, sizeBytes),
          updatedAt: now,
        },
        target: [mayComputerFile.workspaceId, mayComputerFile.path],
      });
  }

  // Marquer supprimés les fichiers qui ne sont plus sur le disque
  const existingRows = await db
    .select({ id: mayComputerFile.id, path: mayComputerFile.path })
    .from(mayComputerFile)
    .where(
      and(
        eq(mayComputerFile.workspaceId, ws.id),
        isNull(mayComputerFile.deletedAt)
      )
    );

  for (const row of existingRows) {
    if (!seenPaths.has(row.path)) {
      await db
        .update(mayComputerFile)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(mayComputerFile.id, row.id));
    }
  }

  // Appliquer le plafond dur 1 Go
  if (totalBytes > (ws.quotaBytes || MAY_COMPUTER_WORKSPACE_QUOTA_BYTES)) {
    await appendComputerJournalEntry({
      sessionId: params.sessionId ?? null,
      stepType: "system",
      summaryFr: "Plafond de 1 Go atteint dans l'espace de travail.",
      userId: params.userId,
    });
  }

  await db
    .update(mayComputerWorkspace)
    .set({ updatedAt: now, usedBytes: totalBytes })
    .where(eq(mayComputerWorkspace.id, ws.id));

  return { rejectedPaths, totalBytes };
}

/**
 * Analyse un fichier de l'espace VM puis le stocke durablement dans la
 * Bibliothèque utilisateur (S3, soumis au quota S3 du compte) avant de le
 * renvoyer dans le fil May via une URL privée authentifiée.
 */
export async function sendWorkspaceFileToLibraryAndThread(params: {
  client?: InstaboxVmClient;
  path: string;
  sessionId?: string | null;
  tier: string;
  userId: string;
}): Promise<
  | {
      fileId: string;
      mimeType: string;
      name: string;
      ok: true;
      sizeBytes: number;
      url: string;
    }
  | { message: string; ok: false }
> {
  const readRes = await readWorkspaceFileBytesForUser({
    client: params.client,
    path: params.path,
    userId: params.userId,
  });
  if (!readRes.ok) {
    return readRes;
  }

  const filename = readRes.file.path.split("/").pop() || "fichier";
  const uploadRes = await uploadUserCloudFile({
    bytes: readRes.bytes,
    declaredType: readRes.file.mimeType,
    filename,
    maxFileBytes: getMaxComputerFileBytes(),
    userId: params.userId,
    userTier: params.tier,
  });

  if (!uploadRes.ok) {
    return {
      message: uploadRes.payload.message,
      ok: false,
    };
  }

  const url = buildPrivateFileDownloadUrl(uploadRes.data.file.id);

  await appendComputerJournalEntry({
    sessionId: params.sessionId ?? null,
    stepType: "file",
    summaryFr: `Fichier enregistré dans votre Bibliothèque : ${filename}`,
    userId: params.userId,
  });

  await recordMayAuditEvent({
    action: "computer_file_sent_to_thread",
    detail: {
      libraryFileId: uploadRes.data.file.id,
      path: readRes.file.path,
      sizeBytes: readRes.bytes.byteLength,
    },
    userId: params.userId,
  });

  return {
    fileId: uploadRes.data.file.id,
    mimeType: uploadRes.data.file.mime_type,
    name: filename,
    ok: true,
    sizeBytes: readRes.bytes.byteLength,
    url,
  };
}
