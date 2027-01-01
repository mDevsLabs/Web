import "server-only";

import { randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import {
  CURRENT_REMOTE_PROTOCOL_VERSION,
  computeMaxConcurrentRuns,
  DEVICE_ONLINE_STALE_MS,
  type DeviceAutoApproveMode,
  type DeviceAvailabilityMode,
  type DevicePresenceStatus,
  MAX_DEVICES_PER_ACCOUNT,
  MIN_REMOTE_PROTOCOL_VERSION,
} from "@/lib/code/bridge-config";
import { revokeCliDeviceSessions } from "@/lib/code/cli-session-service";
import { computePublicKeyFingerprint } from "@/lib/code/device-signature";
import { validateApprovedRootCandidateLexical } from "@/lib/code/path-policy-pure";
import {
  assertSafeTunnelOrigin,
  decryptTunnelSecret,
  encryptTunnelSecret,
  isTunnelVaultConfigured,
  redactTunnelArtifacts,
} from "@/lib/code/tunnel-vault";
import { dbReady } from "@/lib/db/queries/connection";
import {
  type CliDevice,
  type CliDeviceCapabilities,
  type CliDeviceRoot,
  cliDevice,
  cliDeviceRoot,
  cliRemoteAudit,
} from "@/lib/db/schema";

/**
 * Registre autoritaire des appareils CLI, présence économe en CU, racines
 * autorisées et journal d'audit distant (Phase 2 — CLI-D5 à D8, D24 à D28, D34).
 *
 * Invariant SEC-4 : aucune fonction publique destinée au Web ne retourne jamais
 * `tunnelUrlEncrypted`, l'URL brute du tunnel ni `relaySecretEncrypted`.
 */

export type PublicCliDeviceRoot = {
  id: string;
  canonicalPath: string;
  label: string | null;
  status: "pending_device_approval" | "approved" | "revoked";
  requestedFrom: "cli" | "web";
  approvedAt: string | null;
  createdAt: string;
};

export type PublicCliDevice = {
  id: string;
  name: string;
  fingerprintShort: string;
  platform: string;
  arch: string;
  cliVersion: string;
  protocolVersion: number;
  protocolCompatible: boolean;
  updateRecommended: boolean;
  availabilityMode: DeviceAvailabilityMode;
  serviceInstalled: boolean;
  status: DevicePresenceStatus;
  autoApproveMode: DeviceAutoApproveMode;
  capabilities: CliDeviceCapabilities;
  hasTunnel: boolean;
  lastSeenAt: string;
  createdAt: string;
  roots: PublicCliDeviceRoot[];
};

export function computeEffectivePresence(
  device: Pick<
    CliDevice,
    "status" | "lastSeenAt" | "revokedAt" | "availabilityMode"
  >,
  nowMs = Date.now()
): DevicePresenceStatus {
  if (device.revokedAt) {
    return "offline";
  }
  const ageMs = nowMs - device.lastSeenAt.getTime();
  if (ageMs > DEVICE_ONLINE_STALE_MS) {
    return "offline";
  }
  if (device.status === "online") {
    return device.availabilityMode === "cli_open_only"
      ? "cli_open_only"
      : "online";
  }
  if (device.status === "cli_open_only") {
    return "cli_open_only";
  }
  return "offline";
}

function toPublicRoot(row: CliDeviceRoot): PublicCliDeviceRoot {
  return {
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    canonicalPath: row.canonicalPath,
    createdAt: row.createdAt.toISOString(),
    id: row.id,
    label: row.label ?? null,
    requestedFrom: row.requestedFrom as "cli" | "web",
    status: row.status as "pending_device_approval" | "approved" | "revoked",
  };
}

export function toPublicCliDevice(
  row: CliDevice,
  roots: CliDeviceRoot[],
  nowMs = Date.now()
): PublicCliDevice {
  return {
    arch: row.arch,
    autoApproveMode: row.autoApproveMode as DeviceAutoApproveMode,
    availabilityMode: row.availabilityMode as DeviceAvailabilityMode,
    capabilities: row.capabilities ?? {},
    cliVersion: row.cliVersion,
    createdAt: row.createdAt.toISOString(),
    fingerprintShort: `${row.fingerprint.slice(0, 12)}…`,
    hasTunnel: Boolean(
      decryptTunnelSecret(row.tunnelUrlEncrypted) &&
        decryptTunnelSecret(row.relaySecretEncrypted)
    ),
    id: row.id,
    lastSeenAt: row.lastSeenAt.toISOString(),
    name: row.name,
    platform: row.platform,
    protocolCompatible: row.protocolVersion >= MIN_REMOTE_PROTOCOL_VERSION,
    protocolVersion: row.protocolVersion,
    roots: roots.filter((r) => r.status !== "revoked").map(toPublicRoot),
    serviceInstalled: row.serviceInstalled,
    status: computeEffectivePresence(row, nowMs),
    updateRecommended: row.protocolVersion < CURRENT_REMOTE_PROTOCOL_VERSION,
  };
}

export async function recordCliRemoteAudit(params: {
  userId: string;
  deviceId?: string | null;
  chatId?: string | null;
  runId?: string | null;
  action: string;
  surface: "web" | "cli" | "acp";
  result: "allowed" | "denied" | "error";
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const db = await dbReady();
    const sanitizedMeta: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(params.metadata ?? {})) {
      if (/secret|token|password|tunnel|key/i.test(k)) continue;
      sanitizedMeta[k] =
        typeof v === "string" ? redactTunnelArtifacts(v).slice(0, 400) : v;
    }
    await db.insert(cliRemoteAudit).values({
      action: params.action.slice(0, 64),
      chatId: params.chatId ?? null,
      deviceId: params.deviceId ?? null,
      metadata: sanitizedMeta,
      result: params.result,
      runId: params.runId ?? null,
      surface: params.surface,
      userId: params.userId,
    });
  } catch {
    // L'audit ne doit jamais bloquer une révocation ou couper le flux principal.
  }
}

export type RegisterDeviceResult =
  | {
      ok: true;
      device: PublicCliDevice;
      relaySecret?: string;
      reassociated: boolean;
    }
  | {
      ok: false;
      code: "device_limit_reached" | "device_owned_by_other_account";
      limit: number;
      activeCount: number;
      message: string;
    };

/**
 * Enregistre ou rapproche un appareil CLI par empreinte Ed25519 (CLI-D5, D24, D25).
 *
 * - Rapprochement par empreinte : pas de doublon à chaque login.
 * - Un seul compte par appareil (CLI-D24) : si l'empreinte appartenait à un
 *   autre compte, l'ancien rattachement et ses sessions sont révoqués puis
 *   l'appareil passe proprement sur le nouveau compte (sans racine autorisée).
 * - Plafond strict de 5 appareils actifs par compte (CLI-D25) : au-delà, le
 *   login local reste utilisable mais le distant est refusé avec message clair.
 */
export async function registerOrUpdateCliDevice(params: {
  userId: string;
  publicKeyPem: string;
  name: string;
  platform: string;
  arch?: string;
  cliVersion: string;
  protocolVersion?: number;
  serviceInstalled?: boolean;
  availabilityMode?: DeviceAvailabilityMode;
  autoApproveMode?: DeviceAutoApproveMode;
  cpuCount?: number;
  totalRamMb?: number;
  tunnelUrl?: string | null;
}): Promise<RegisterDeviceResult> {
  const db = await dbReady();
  const now = new Date();
  const fingerprint = computePublicKeyFingerprint(params.publicKeyPem);
  const maxConcurrentRuns = computeMaxConcurrentRuns({
    cpuCount: params.cpuCount,
    totalRamMb: params.totalRamMb,
  });

  const capabilities: CliDeviceCapabilities = {
    arch: params.arch ?? "x64",
    cpuCount: params.cpuCount,
    maxConcurrentRuns,
    modes: ["agent", "plan", "chat"],
    serviceSupported: true,
    totalRamMb: params.totalRamMb,
  };

  const [existing] = await db
    .select()
    .from(cliDevice)
    .where(eq(cliDevice.fingerprint, fingerprint))
    .limit(1);

  const activeDevices = await db
    .select({ id: cliDevice.id })
    .from(cliDevice)
    .where(
      and(eq(cliDevice.userId, params.userId), isNull(cliDevice.revokedAt))
    );

  const alreadyOwnedActive =
    existing && existing.userId === params.userId && !existing.revokedAt;

  if (!alreadyOwnedActive && activeDevices.length >= MAX_DEVICES_PER_ACCOUNT) {
    await recordCliRemoteAudit({
      action: "device.register",
      metadata: {
        activeCount: activeDevices.length,
        limit: MAX_DEVICES_PER_ACCOUNT,
      },
      result: "denied",
      surface: "cli",
      userId: params.userId,
    });
    return {
      activeCount: activeDevices.length,
      code: "device_limit_reached",
      limit: MAX_DEVICES_PER_ACCOUNT,
      message: `Limite de ${MAX_DEVICES_PER_ACCOUNT} appareils enregistrés atteinte sur votre compte. Le mode local reste utilisable ; révoquez un appareil depuis les réglages mAI Web ou « mai appareils révoquer » pour activer le contrôle à distance sur celui-ci.`,
      ok: false,
    };
  }

  // Sécurité : ne jamais révoquer ni transférer un appareil actif appartenant
  // à un autre compte sur la seule présentation d'une clé publique non signée.
  if (existing && existing.userId !== params.userId && !existing.revokedAt) {
    await recordCliRemoteAudit({
      action: "device.register:cross_account_blocked",
      deviceId: existing.id,
      result: "denied",
      surface: "cli",
      userId: params.userId,
    });
    return {
      activeCount: activeDevices.length,
      code: "device_owned_by_other_account",
      limit: MAX_DEVICES_PER_ACCOUNT,
      message:
        "Cet appareil est déjà actif sur un autre compte mAI. Révoquez-le d'abord depuis le compte précédent avant de le rattacher ici.",
      ok: false,
    };
  }

  let relaySecretPlain: string | undefined;
  let relaySecretEncrypted: string | null | undefined;
  let tunnelUrlEncrypted: string | null | undefined;

  if (isTunnelVaultConfigured()) {
    if (
      !existing ||
      existing.userId !== params.userId ||
      existing.revokedAt ||
      !existing.relaySecretEncrypted
    ) {
      relaySecretPlain = randomBytes(32).toString("base64url");
      relaySecretEncrypted = encryptTunnelSecret(relaySecretPlain);
    } else {
      // L'appelant vient de prouver sa propriété via Bearer JWT sur
      // `POST /api/code/devices` : on resynchronise le secret existant
      // (ou on en émet un neuf s'il est devenu indéchiffrable) afin que
      // `device-state.json` ne reste jamais désynchronisé après changement
      // d'environnement (dev / preview / prod).
      const decryptedExisting = decryptTunnelSecret(
        existing.relaySecretEncrypted
      );
      if (decryptedExisting) {
        relaySecretPlain = decryptedExisting;
      } else {
        relaySecretPlain = randomBytes(32).toString("base64url");
        relaySecretEncrypted = encryptTunnelSecret(relaySecretPlain);
      }
    }
    if (params.tunnelUrl) {
      const validOrigin = await assertSafeTunnelOrigin(params.tunnelUrl);
      tunnelUrlEncrypted = encryptTunnelSecret(validOrigin);
    }
  }

  const effectiveAvailability: DeviceAvailabilityMode = params.serviceInstalled
    ? (params.availabilityMode ?? "background_service")
    : "cli_open_only";

  if (existing) {
    const switchingAccount = existing.userId !== params.userId;
    if (switchingAccount) {
      // CLI-D24 : changer de compte coupe les sessions et supprime les racines
      // de l'ancien compte sur cet appareil.
      await revokeCliDeviceSessions({
        deviceId: existing.id,
        userId: existing.userId,
      });
      await db
        .delete(cliDeviceRoot)
        .where(eq(cliDeviceRoot.deviceId, existing.id));
    }

    const [updated] = await db
      .update(cliDevice)
      .set({
        arch: params.arch ?? existing.arch,
        autoApproveMode: params.autoApproveMode ?? existing.autoApproveMode,
        availabilityMode: effectiveAvailability,
        capabilities,
        cliVersion: params.cliVersion,
        lastSeenAt: now,
        name: switchingAccount ? params.name : existing.name,
        platform: params.platform,
        protocolVersion:
          params.protocolVersion ?? CURRENT_REMOTE_PROTOCOL_VERSION,
        publicKey: params.publicKeyPem,
        revokedAt: null,
        serviceInstalled: params.serviceInstalled ?? existing.serviceInstalled,
        status:
          effectiveAvailability === "background_service"
            ? "online"
            : "cli_open_only",
        updatedAt: now,
        userId: params.userId,
        ...(relaySecretEncrypted === undefined ? {} : { relaySecretEncrypted }),
        ...(tunnelUrlEncrypted === undefined ? {} : { tunnelUrlEncrypted }),
      })
      .where(eq(cliDevice.id, existing.id))
      .returning();

    const roots = await db
      .select()
      .from(cliDeviceRoot)
      .where(eq(cliDeviceRoot.deviceId, updated.id));

    await recordCliRemoteAudit({
      action: switchingAccount ? "device.rebind_account" : "device.register",
      deviceId: updated.id,
      metadata: { cliVersion: updated.cliVersion, platform: updated.platform },
      result: "allowed",
      surface: "cli",
      userId: params.userId,
    });

    return {
      device: toPublicCliDevice(updated, roots),
      ok: true,
      reassociated: true,
      relaySecret: relaySecretPlain,
    };
  }

  const [created] = await db
    .insert(cliDevice)
    .values({
      arch: params.arch ?? "x64",
      autoApproveMode: params.autoApproveMode ?? "off",
      availabilityMode: effectiveAvailability,
      capabilities,
      cliVersion: params.cliVersion,
      fingerprint,
      lastSeenAt: now,
      name: params.name.trim().slice(0, 80) || "Appareil mAI",
      platform: params.platform,
      protocolVersion:
        params.protocolVersion ?? CURRENT_REMOTE_PROTOCOL_VERSION,
      publicKey: params.publicKeyPem,
      relaySecretEncrypted: relaySecretEncrypted ?? null,
      serviceInstalled: Boolean(params.serviceInstalled),
      status:
        effectiveAvailability === "background_service"
          ? "online"
          : "cli_open_only",
      tunnelUrlEncrypted: tunnelUrlEncrypted ?? null,
      userId: params.userId,
    })
    .returning();

  await recordCliRemoteAudit({
    action: "device.register",
    deviceId: created.id,
    metadata: { cliVersion: created.cliVersion, platform: created.platform },
    result: "allowed",
    surface: "cli",
    userId: params.userId,
  });

  return {
    device: toPublicCliDevice(created, []),
    ok: true,
    reassociated: false,
    relaySecret: relaySecretPlain,
  };
}

export async function listUserCliDevices(
  userId: string
): Promise<PublicCliDevice[]> {
  const db = await dbReady();
  const devices = await db
    .select()
    .from(cliDevice)
    .where(and(eq(cliDevice.userId, userId), isNull(cliDevice.revokedAt)))
    .orderBy(desc(cliDevice.lastSeenAt));

  if (devices.length === 0) {
    return [];
  }

  const allRoots = await db
    .select()
    .from(cliDeviceRoot)
    .where(eq(cliDeviceRoot.userId, userId));

  const rootsByDevice = new Map<string, CliDeviceRoot[]>();
  for (const r of allRoots) {
    const arr = rootsByDevice.get(r.deviceId) ?? [];
    arr.push(r);
    rootsByDevice.set(r.deviceId, arr);
  }

  const nowMs = Date.now();
  return devices.map((d) =>
    toPublicCliDevice(d, rootsByDevice.get(d.id) ?? [], nowMs)
  );
}

export async function getOwnedDeviceWithTunnelSecret(params: {
  userId: string;
  deviceId: string;
}): Promise<{
  device: CliDevice;
  roots: CliDeviceRoot[];
  tunnelUrl: string | null;
  relaySecret: string | null;
} | null> {
  const db = await dbReady();
  const [device] = await db
    .select()
    .from(cliDevice)
    .where(
      and(
        eq(cliDevice.id, params.deviceId),
        eq(cliDevice.userId, params.userId),
        isNull(cliDevice.revokedAt)
      )
    )
    .limit(1);

  if (!device) {
    return null;
  }

  const roots = await db
    .select()
    .from(cliDeviceRoot)
    .where(
      and(
        eq(cliDeviceRoot.deviceId, device.id),
        eq(cliDeviceRoot.userId, params.userId),
        eq(cliDeviceRoot.status, "approved")
      )
    );

  return {
    device,
    relaySecret: decryptTunnelSecret(device.relaySecretEncrypted),
    roots,
    tunnelUrl: decryptTunnelSecret(device.tunnelUrlEncrypted),
  };
}

export async function recordDeviceHeartbeat(params: {
  userId: string;
  deviceId: string;
  status: DevicePresenceStatus;
  cliVersion?: string;
  protocolVersion?: number;
  serviceInstalled?: boolean;
  autoApproveMode?: DeviceAutoApproveMode;
  tunnelUrl?: string | null;
}): Promise<
  | {
      ok: true;
      revoked: boolean;
      availabilityMode: DeviceAvailabilityMode;
      pendingRoots: PublicCliDeviceRoot[];
      updateRequired: boolean;
    }
  | { ok: false; message: string }
> {
  const db = await dbReady();
  const [device] = await db
    .select()
    .from(cliDevice)
    .where(
      and(
        eq(cliDevice.id, params.deviceId),
        eq(cliDevice.userId, params.userId)
      )
    )
    .limit(1);

  if (!device) {
    return { message: "Appareil introuvable.", ok: false };
  }
  if (device.revokedAt) {
    return {
      availabilityMode: device.availabilityMode as DeviceAvailabilityMode,
      ok: true,
      pendingRoots: [],
      revoked: true,
      updateRequired: false,
    };
  }

  let tunnelUrlEncrypted = device.tunnelUrlEncrypted;
  if (params.tunnelUrl === null) {
    tunnelUrlEncrypted = null;
  } else if (
    typeof params.tunnelUrl === "string" &&
    params.tunnelUrl.trim() &&
    isTunnelVaultConfigured()
  ) {
    tunnelUrlEncrypted = encryptTunnelSecret(
      await assertSafeTunnelOrigin(params.tunnelUrl)
    );
  }

  const now = new Date();
  await db
    .update(cliDevice)
    .set({
      autoApproveMode: params.autoApproveMode ?? device.autoApproveMode,
      cliVersion: params.cliVersion ?? device.cliVersion,
      lastSeenAt: now,
      protocolVersion: params.protocolVersion ?? device.protocolVersion,
      serviceInstalled: params.serviceInstalled ?? device.serviceInstalled,
      status: params.status,
      tunnelUrlEncrypted,
      updatedAt: now,
    })
    .where(eq(cliDevice.id, device.id));

  const pendingRows = await db
    .select()
    .from(cliDeviceRoot)
    .where(
      and(
        eq(cliDeviceRoot.deviceId, device.id),
        eq(cliDeviceRoot.status, "pending_device_approval")
      )
    );

  return {
    availabilityMode: device.availabilityMode as DeviceAvailabilityMode,
    ok: true,
    pendingRoots: pendingRows.map(toPublicRoot),
    revoked: false,
    updateRequired:
      (params.protocolVersion ?? device.protocolVersion) <
      MIN_REMOTE_PROTOCOL_VERSION,
  };
}

export async function updateCliDeviceSettings(params: {
  userId: string;
  deviceId: string;
  name?: string;
  availabilityMode?: DeviceAvailabilityMode;
  surface: "web" | "cli";
}): Promise<PublicCliDevice | null> {
  const db = await dbReady();
  const [device] = await db
    .select()
    .from(cliDevice)
    .where(
      and(
        eq(cliDevice.id, params.deviceId),
        eq(cliDevice.userId, params.userId),
        isNull(cliDevice.revokedAt)
      )
    )
    .limit(1);

  if (!device) {
    return null;
  }

  // CLI-D34 : --auto/--yolo ne peut JAMAIS être modifié via cet endpoint Web.
  const nextAvailability =
    params.availabilityMode === "background_service" && !device.serviceInstalled
      ? "cli_open_only"
      : (params.availabilityMode ??
        (device.availabilityMode as DeviceAvailabilityMode));

  const [updated] = await db
    .update(cliDevice)
    .set({
      availabilityMode: nextAvailability,
      name: params.name?.trim().slice(0, 80) || device.name,
      updatedAt: new Date(),
    })
    .where(eq(cliDevice.id, device.id))
    .returning();

  const roots = await db
    .select()
    .from(cliDeviceRoot)
    .where(eq(cliDeviceRoot.deviceId, device.id));

  await recordCliRemoteAudit({
    action: "device.update",
    deviceId: device.id,
    metadata: {
      availabilityMode: nextAvailability,
      renamed: Boolean(params.name),
    },
    result: "allowed",
    surface: params.surface,
    userId: params.userId,
  });

  return toPublicCliDevice(updated, roots);
}

export async function revokeCliDevice(params: {
  userId: string;
  deviceId: string;
  surface: "web" | "cli";
}): Promise<boolean> {
  const db = await dbReady();
  const now = new Date();
  const updated = await db
    .update(cliDevice)
    .set({
      relaySecretEncrypted: null,
      revokedAt: now,
      status: "offline",
      tunnelUrlEncrypted: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(cliDevice.id, params.deviceId),
        eq(cliDevice.userId, params.userId),
        isNull(cliDevice.revokedAt)
      )
    )
    .returning({ id: cliDevice.id });

  if (updated.length === 0) {
    return false;
  }

  await revokeCliDeviceSessions({
    deviceId: params.deviceId,
    userId: params.userId,
  });

  await recordCliRemoteAudit({
    action: "device.revoke",
    deviceId: params.deviceId,
    result: "allowed",
    surface: params.surface,
    userId: params.userId,
  });

  return true;
}

export async function addOrRequestDeviceRoot(params: {
  userId: string;
  deviceId: string;
  rawPath: string;
  label?: string;
  surface: "web" | "cli";
}): Promise<
  | { ok: true; root: PublicCliDeviceRoot }
  | { ok: false; message: string; status: number }
> {
  const validation = validateApprovedRootCandidateLexical(params.rawPath);
  if (!validation.valid || !validation.canonicalPath) {
    return {
      message: validation.reason ?? "Chemin de racine interdit.",
      ok: false,
      status: 400,
    };
  }

  const db = await dbReady();
  const [device] = await db
    .select({ id: cliDevice.id })
    .from(cliDevice)
    .where(
      and(
        eq(cliDevice.id, params.deviceId),
        eq(cliDevice.userId, params.userId),
        isNull(cliDevice.revokedAt)
      )
    )
    .limit(1);

  if (!device) {
    return {
      message: "Appareil introuvable ou révoqué.",
      ok: false,
      status: 404,
    };
  }

  const now = new Date();
  // CLI-D8 : depuis le Web, la demande reste en attente de validation locale
  // sur l'appareil (jamais ajoutée à distance sans validation locale).
  const initialStatus =
    params.surface === "cli" ? "approved" : "pending_device_approval";

  const [saved] = await db
    .insert(cliDeviceRoot)
    .values({
      approvedAt: initialStatus === "approved" ? now : null,
      canonicalPath: validation.canonicalPath,
      deviceId: params.deviceId,
      label: params.label?.trim().slice(0, 80) ?? null,
      requestedFrom: params.surface,
      status: initialStatus,
      userId: params.userId,
    })
    .onConflictDoUpdate({
      set: {
        approvedAt: initialStatus === "approved" ? now : null,
        label: params.label?.trim().slice(0, 80) ?? null,
        requestedFrom: params.surface,
        revokedAt: null,
        status: initialStatus,
      },
      target: [cliDeviceRoot.deviceId, cliDeviceRoot.canonicalPath],
    })
    .returning();

  await recordCliRemoteAudit({
    action:
      initialStatus === "approved" ? "root.approve" : "root.request_from_web",
    deviceId: params.deviceId,
    metadata: { canonicalPath: validation.canonicalPath },
    result: "allowed",
    surface: params.surface,
    userId: params.userId,
  });

  return { ok: true, root: toPublicRoot(saved) };
}

export async function approvePendingRootOnDevice(params: {
  userId: string;
  deviceId: string;
  rootId: string;
}): Promise<PublicCliDeviceRoot | null> {
  const db = await dbReady();
  const now = new Date();
  const [updated] = await db
    .update(cliDeviceRoot)
    .set({ approvedAt: now, status: "approved" })
    .where(
      and(
        eq(cliDeviceRoot.id, params.rootId),
        eq(cliDeviceRoot.deviceId, params.deviceId),
        eq(cliDeviceRoot.userId, params.userId),
        eq(cliDeviceRoot.status, "pending_device_approval")
      )
    )
    .returning();

  if (!updated) {
    return null;
  }

  await recordCliRemoteAudit({
    action: "root.approve_pending",
    deviceId: params.deviceId,
    metadata: { canonicalPath: updated.canonicalPath },
    result: "allowed",
    surface: "cli",
    userId: params.userId,
  });

  return toPublicRoot(updated);
}

export async function revokeDeviceRoot(params: {
  userId: string;
  deviceId: string;
  rootId: string;
  surface: "web" | "cli";
}): Promise<boolean> {
  const db = await dbReady();
  const now = new Date();
  const updated = await db
    .update(cliDeviceRoot)
    .set({ revokedAt: now, status: "revoked" })
    .where(
      and(
        eq(cliDeviceRoot.id, params.rootId),
        eq(cliDeviceRoot.deviceId, params.deviceId),
        eq(cliDeviceRoot.userId, params.userId)
      )
    )
    .returning({ id: cliDeviceRoot.id });

  if (updated.length === 0) {
    return false;
  }

  await recordCliRemoteAudit({
    action: "root.revoke",
    deviceId: params.deviceId,
    metadata: { rootId: params.rootId },
    result: "allowed",
    surface: params.surface,
    userId: params.userId,
  });

  return true;
}
