import path from "node:path";
import { NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { listUserCliDevices } from "@/lib/code/device-registry";
import { isSensitiveBlockedPath } from "@/lib/code/path-policy-pure";
import { requireRemoteControlAccess } from "@/lib/code/remote-gate";
import { relaySignedDeviceRequest } from "@/lib/code/remote-relay";

type DirectoryCandidate = {
  name: string;
  path: string;
};

type RemoteDirListPayload = {
  base?: string;
  directories?: DirectoryCandidate[];
  home?: string;
  parent?: string | null;
  truncated?: boolean;
};

function normalizeDirPath(raw: string): string {
  return raw.replaceAll("\\", "/").replace(/\/+$/, "") || "/";
}

function buildOfflineSuggestions(
  roots: ReadonlyArray<{ canonicalPath: string }>,
  query: string
): DirectoryCandidate[] {
  const seen = new Set<string>();
  const suggestions: DirectoryCandidate[] = [];
  const lowerQuery = query.trim().toLowerCase();

  const pushCandidate = (candidatePath: string) => {
    const normalized = normalizeDirPath(candidatePath);
    if (!normalized || seen.has(normalized)) return;
    if (isSensitiveBlockedPath(normalized).blocked) return;
    const baseName = normalized.split("/").filter(Boolean).at(-1) ?? normalized;
    if (
      lowerQuery &&
      !normalized.toLowerCase().includes(lowerQuery) &&
      !baseName.toLowerCase().includes(lowerQuery)
    ) {
      return;
    }
    seen.add(normalized);
    suggestions.push({ name: baseName, path: normalized });
  };

  for (const root of roots) {
    const norm = normalizeDirPath(root.canonicalPath);
    pushCandidate(norm);
    const parent = normalizeDirPath(path.posix.dirname(norm));
    if (parent && parent !== norm && parent !== "/") {
      pushCandidate(parent);
    }
  }

  return suggestions.slice(0, 50);
}

/**
 * GET /api/code/devices/[id]/directories?base=...&q=...
 * Permet à mAI Web de rechercher et parcourir les noms de sous-dossiers non
 * sensibles sur l'appareil CLI afin de demander leur autorisation sans devoir
 * saisir le chemin complet manuellement.
 *
 * Sécurité :
 * - Ne retourne jamais de contenu de fichier ni de dossier caché/interdit (CLI-D28).
 * - Toute demande créée ensuite depuis le Web reste soumise à la validation
 *   locale obligatoire sur l'appareil (`pending_device_approval`, CLI-D8).
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }

  // R-05 : même garde serveur que `files` et les routes `remote/*` (flag
  // `cli.remoteControl` + forfait payant autoritatif en base).
  const gate = await requireRemoteControlAccess({
    user: auth.user,
    userId: auth.userId,
  });
  if (!gate.allowed) {
    return gate.response;
  }

  const { id: deviceId } = await context.params;
  const { searchParams } = new URL(request.url);
  const requestedBase = searchParams.get("base")?.trim() ?? "";
  const query = searchParams.get("q")?.trim().slice(0, 120) ?? "";

  if (requestedBase) {
    const blocked = isSensitiveBlockedPath(requestedBase);
    if (blocked.blocked) {
      return errorResponse("access_denied", {
        message:
          blocked.reason ??
          "Ce dossier est protégé par la politique de sécurité.",
        status: 403,
      });
    }
  }

  try {
    const devices = await listUserCliDevices(auth.userId);
    const device = devices.find((d) => d.id === deviceId);
    if (!device) {
      return errorResponse("not_found", {
        message: "Appareil introuvable ou révoqué.",
        status: 404,
      });
    }

    if (device.status !== "offline" && device.hasTunnel) {
      const qs = new URLSearchParams();
      if (requestedBase) qs.set("base", requestedBase);
      if (query) qs.set("q", query);
      const suffix = qs.toString() ? `?${qs.toString()}` : "";

      const relayed = await relaySignedDeviceRequest<RemoteDirListPayload>({
        auditAction: "remote.directories.browse",
        deviceId,
        method: "GET",
        path: `/api/remote/directories/list${suffix}`,
        userId: auth.userId,
      });

      if (relayed.ok) {
        const safeDirs = (relayed.data.directories ?? []).filter(
          (entry) =>
            entry &&
            typeof entry.path === "string" &&
            !isSensitiveBlockedPath(entry.path).blocked
        );
        return NextResponse.json(
          {
            base: relayed.data.base ?? requestedBase ?? "",
            directories: safeDirs.slice(0, 100),
            home: relayed.data.home ?? null,
            mode: "live" as const,
            parent:
              relayed.data.parent &&
              !isSensitiveBlockedPath(relayed.data.parent).blocked
                ? relayed.data.parent
                : null,
            truncated: Boolean(relayed.data.truncated),
          },
          { headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    const suggestions = buildOfflineSuggestions(device.roots, query);
    return NextResponse.json(
      {
        base: requestedBase,
        directories: suggestions,
        home: null,
        mode: "suggestions" as const,
        parent: null,
        truncated: false,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/code/devices/[id]/directories", error);
    return errorResponse("internal_error", {
      message: "Impossible de rechercher les dossiers sur cet appareil.",
    });
  }
}
