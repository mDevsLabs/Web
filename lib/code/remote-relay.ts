import "server-only";

import { randomBytes } from "node:crypto";
import { MIN_REMOTE_PROTOCOL_VERSION } from "@/lib/code/bridge-config";
import {
  computeEffectivePresence,
  getOwnedDeviceWithTunnelSecret,
  recordCliRemoteAudit,
} from "@/lib/code/device-registry";
import { signRelayRequest } from "@/lib/code/device-signature";
import { isPathConfinedToRootsLexical } from "@/lib/code/path-policy-pure";
import {
  assertSafeTunnelOrigin,
  isTunnelVaultConfigured,
  redactTunnelArtifacts,
} from "@/lib/code/tunnel-vault";

/**
 * Relais serveur authentifié mAI Web → OpenTunnel → Appareil local (SEC-2, SEC-4).
 *
 * Le navigateur n'a jamais connaissance de l'URL OpenTunnel ni du secret de
 * relais : chaque requête passe ici, vérifie l'isolation utilisateur/appareil,
 * la présence réelle, la compatibilité protocole et le confinement des racines,
 * puis signe la requête avec HMAC-SHA256 + nonce anti-rejeu.
 */

export type RelayCallResult<T = Record<string, unknown>> =
  | { ok: true; status: number; data: T }
  | {
      ok: false;
      status: number;
      code:
        | "device_not_found"
        | "device_offline"
        | "protocol_incompatible"
        | "root_required"
        | "path_forbidden"
        | "tunnel_unavailable"
        | "relay_error";
      message: string;
      canForkToCloud?: boolean;
    };

export async function relaySignedDeviceRequest<
  T = Record<string, unknown>,
>(params: {
  userId: string;
  deviceId: string;
  chatId?: string | null;
  runId?: string | null;
  targetDirectory?: string | null;
  method: "GET" | "POST";
  path: string;
  body?: Record<string, unknown>;
  auditAction: string;
  timeoutMs?: number;
}): Promise<RelayCallResult<T>> {
  const owned = await getOwnedDeviceWithTunnelSecret({
    deviceId: params.deviceId,
    userId: params.userId,
  });

  if (!owned) {
    await recordCliRemoteAudit({
      action: params.auditAction,
      chatId: params.chatId,
      deviceId: params.deviceId,
      result: "denied",
      runId: params.runId,
      surface: "web",
      userId: params.userId,
    });
    return {
      code: "device_not_found",
      message: "Appareil introuvable ou révoqué.",
      ok: false,
      status: 404,
    };
  }

  if (owned.device.protocolVersion < MIN_REMOTE_PROTOCOL_VERSION) {
    return {
      code: "protocol_incompatible",
      message:
        "La version du CLI sur cet appareil est trop ancienne pour le contrôle à distance. Lancez « mai update » sur cet appareil.",
      ok: false,
      status: 426,
    };
  }

  const presence = computeEffectivePresence(owned.device);
  if (presence === "offline") {
    return {
      canForkToCloud: true,
      code: "device_offline",
      message: `L'appareil « ${owned.device.name} » est actuellement hors ligne. Vous pouvez attendre sa reconnexion ou créer une nouvelle conversation Cloud liée.`,
      ok: false,
      status: 503,
    };
  }

  if (!owned.tunnelUrl || !owned.relaySecret) {
    const vaultReady = isTunnelVaultConfigured();
    const reason = vaultReady
      ? owned.device.tunnelUrlEncrypted && !owned.tunnelUrl
        ? "tunnel_decrypt_mismatch"
        : owned.device.relaySecretEncrypted && !owned.relaySecret
          ? "relay_secret_decrypt_mismatch"
          : owned.tunnelUrl
            ? "relay_secret_missing"
            : "tunnel_not_registered"
      : "vault_unconfigured";
    await recordCliRemoteAudit({
      action: `${params.auditAction}:tunnel_unavailable`,
      chatId: params.chatId,
      deviceId: params.deviceId,
      metadata: { reason },
      result: "error",
      runId: params.runId,
      surface: "web",
      userId: params.userId,
    });
    const message = vaultReady
      ? reason === "tunnel_decrypt_mismatch" ||
        reason === "relay_secret_decrypt_mismatch"
        ? "Le tunnel sécurisé de cet appareil a été enregistré avec une autre clé d'environnement. Redémarrez mAICLI ou lancez « mai login » puis « mai service restart »."
        : "Le tunnel sécurisé de cet appareil n'est pas actif. Lancez « mai service set remote true » puis « mai service restart » (ou redémarrez mAICLI)."
      : "Le coffre de chiffrement des tunnels distants n'est pas configuré sur cette instance.";
    return {
      canForkToCloud: true,
      code: "tunnel_unavailable",
      message,
      ok: false,
      status: 503,
    };
  }

  const approvedRoots = owned.roots.map((r) => r.canonicalPath);
  if (params.targetDirectory) {
    if (approvedRoots.length === 0) {
      return {
        code: "root_required",
        message:
          "Aucun dossier autorisé n'est configuré sur cet appareil. Ajoutez une racine sur l'appareil avec « mai dossiers ajouter <chemin> ».",
        ok: false,
        status: 403,
      };
    }
    const confinement = isPathConfinedToRootsLexical({
      approvedRoots,
      targetPath: params.targetDirectory,
    });
    if (!confinement.allowed) {
      await recordCliRemoteAudit({
        action: `${params.auditAction}:path_blocked`,
        chatId: params.chatId,
        deviceId: params.deviceId,
        metadata: { reason: confinement.reason },
        result: "denied",
        runId: params.runId,
        surface: "web",
        userId: params.userId,
      });
      return {
        code: "path_forbidden",
        message:
          confinement.reason ??
          "Ce dossier est hors des racines autorisées ou interdit par sécurité.",
        ok: false,
        status: 403,
      };
    }
  }

  const serializedBody =
    params.method === "POST" ? JSON.stringify(params.body ?? {}) : "";
  const timestampMs = Date.now();
  const nonce = randomBytes(18).toString("base64url");
  const signed = signRelayRequest({
    body: serializedBody,
    method: params.method,
    nonce,
    path: params.path,
    relaySecret: owned.relaySecret,
    timestampMs,
  });

  let safeTunnelOrigin: string;
  try {
    safeTunnelOrigin = await assertSafeTunnelOrigin(owned.tunnelUrl);
  } catch {
    await recordCliRemoteAudit({
      action: `${params.auditAction}:tunnel_ssrf_blocked`,
      chatId: params.chatId,
      deviceId: params.deviceId,
      result: "denied",
      runId: params.runId,
      surface: "web",
      userId: params.userId,
    });
    return {
      code: "tunnel_unavailable",
      message:
        "L'adresse du tunnel de cet appareil a été refusée par sécurité.",
      ok: false,
      status: 503,
    };
  }

  try {
    const response = await fetch(`${safeTunnelOrigin}${params.path}`, {
      body: params.method === "POST" ? serializedBody : undefined,
      headers: {
        Accept: "application/json",
        ...(params.method === "POST"
          ? { "Content-Type": "application/json" }
          : {}),
        ...signed.headers,
      },
      method: params.method,
      redirect: "manual",
      signal: AbortSignal.timeout(params.timeoutMs ?? 20_000),
    });

    if (response.status >= 300 && response.status < 400) {
      await recordCliRemoteAudit({
        action: `${params.auditAction}:redirect_blocked`,
        chatId: params.chatId,
        deviceId: params.deviceId,
        metadata: { status: response.status },
        result: "denied",
        runId: params.runId,
        surface: "web",
        userId: params.userId,
      });
      return {
        code: "tunnel_unavailable",
        message: "Redirection inattendue refusée sur le tunnel distant.",
        ok: false,
        status: 502,
      };
    }

    const MAX_RELAY_RESPONSE_BYTES = 2 * 1024 * 1024;
    const rawBody = await response.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_RELAY_RESPONSE_BYTES) {
      await recordCliRemoteAudit({
        action: `${params.auditAction}:response_too_large`,
        chatId: params.chatId,
        deviceId: params.deviceId,
        metadata: {
          bytes: Buffer.byteLength(rawBody, "utf8"),
          status: response.status,
        },
        result: "denied",
        runId: params.runId,
        surface: "web",
        userId: params.userId,
      });
      return {
        code: "relay_error",
        message:
          "La réponse de l'appareil dépasse la taille maximale autorisée.",
        ok: false,
        status: 502,
      };
    }
    let data = {} as T;
    if (rawBody.trim()) {
      try {
        data = JSON.parse(rawBody) as T;
      } catch {
        data = {} as T;
      }
    }
    await recordCliRemoteAudit({
      action: params.auditAction,
      chatId: params.chatId,
      deviceId: params.deviceId,
      metadata: {
        autoApproveMode: owned.device.autoApproveMode,
        status: response.status,
      },
      result: response.ok ? "allowed" : "error",
      runId: params.runId,
      surface: "web",
      userId: params.userId,
    });

    if (!response.ok) {
      const msg =
        typeof (data as { message?: unknown }).message === "string"
          ? redactTunnelArtifacts((data as { message: string }).message)
          : "L'appareil a renvoyé une erreur lors de l'exécution distante.";
      return {
        code: "relay_error",
        message: msg,
        ok: false,
        status: response.status,
      };
    }

    return { data, ok: true, status: response.status };
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : String(error);
    await recordCliRemoteAudit({
      action: params.auditAction,
      chatId: params.chatId,
      deviceId: params.deviceId,
      metadata: { error: redactTunnelArtifacts(rawMsg) },
      result: "error",
      runId: params.runId,
      surface: "web",
      userId: params.userId,
    });
    return {
      canForkToCloud: true,
      code: "tunnel_unavailable",
      message:
        "Impossible de joindre l'appareil via le tunnel sécurisé. Vérifiez qu'il est allumé et connecté.",
      ok: false,
      status: 503,
    };
  }
}

/**
 * Ouvre un flux SSE signé serveur mAI → appareil et le relaie au navigateur
 * sans jamais exposer l'URL du tunnel (SEC-4 / CLI-D10).
 */
export async function openSignedDeviceEventStream(params: {
  userId: string;
  deviceId: string;
  runId: string;
  lastEventId?: string | null;
  epoch?: string | null;
  signal: AbortSignal;
}): Promise<
  | { ok: true; upstream: Response }
  | { ok: false; status: number; code: string; message: string }
> {
  const owned = await getOwnedDeviceWithTunnelSecret({
    deviceId: params.deviceId,
    userId: params.userId,
  });
  if (!owned) {
    return {
      code: "device_not_found",
      message: "Appareil introuvable ou révoqué.",
      ok: false,
      status: 404,
    };
  }
  if (computeEffectivePresence(owned.device) === "offline") {
    return {
      code: "device_offline",
      message: "L'appareil est hors ligne.",
      ok: false,
      status: 503,
    };
  }
  if (!owned.tunnelUrl || !owned.relaySecret) {
    return {
      code: "tunnel_unavailable",
      message: "Tunnel distant indisponible.",
      ok: false,
      status: 503,
    };
  }

  const qs = new URLSearchParams();
  if (params.epoch) {
    qs.set("epoch", params.epoch);
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const streamPath = `/api/remote/runs/${encodeURIComponent(params.runId)}/stream${suffix}`;
  const signed = signRelayRequest({
    body: "",
    method: "GET",
    nonce: randomBytes(18).toString("base64url"),
    path: streamPath,
    relaySecret: owned.relaySecret,
    timestampMs: Date.now(),
  });

  let safeStreamOrigin: string;
  try {
    safeStreamOrigin = await assertSafeTunnelOrigin(owned.tunnelUrl);
  } catch {
    return {
      code: "tunnel_unavailable",
      message: "Adresse de tunnel distant refusée par sécurité.",
      ok: false,
      status: 503,
    };
  }

  try {
    const upstream = await fetch(`${safeStreamOrigin}${streamPath}`, {
      headers: {
        Accept: "text/event-stream",
        ...(params.lastEventId ? { "Last-Event-ID": params.lastEventId } : {}),
        ...signed.headers,
      },
      method: "GET",
      redirect: "manual",
      signal: params.signal,
    });
    if (
      (upstream.status >= 300 && upstream.status < 400) ||
      !upstream.ok ||
      !upstream.body
    ) {
      return {
        code: "tunnel_unavailable",
        message: "Flux en direct indisponible sur l'appareil.",
        ok: false,
        status: 502,
      };
    }
    return { ok: true, upstream };
  } catch {
    return {
      code: "tunnel_unavailable",
      message: "Connexion interrompue avec l'appareil.",
      ok: false,
      status: 503,
    };
  }
}
