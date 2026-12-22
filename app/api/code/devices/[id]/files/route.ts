import { NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import {
  MAX_EXPLORER_ENTRIES,
  MAX_EXPLORER_FILE_BYTES,
} from "@/lib/code/bridge-config";
import {
  hasHiddenPathSegment,
  isSecretEnvFile,
  isSensitiveBlockedPath,
} from "@/lib/code/path-policy-pure";
import { requireRemoteControlAccess } from "@/lib/code/remote-gate";
import { relaySignedDeviceRequest } from "@/lib/code/remote-relay";

/**
 * GET /api/code/devices/[id]/files?directory=...&file=...
 * Explorateur de fichiers Web en lecture seule (CLI-D36) :
 * - borné par les racines autorisées, la denylist sensible (CLI-D28),
 *   les fichiers cachés / .gitignore (CLI-D29) et `.env` (CLI-D30) ;
 * - cap de taille par fichier (512 Ko), cap d'entrées (250), aucun export en
 *   masse, aucune édition.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }

  const gate = await requireRemoteControlAccess({
    user: auth.user,
    userId: auth.userId,
  });
  if (!gate.allowed) {
    return gate.response;
  }

  const { id: deviceId } = await context.params;
  const { searchParams } = new URL(request.url);
  const directory = searchParams.get("directory")?.trim() ?? "";
  const relativeFile = searchParams.get("file")?.trim() ?? "";

  if (!directory) {
    return errorResponse("invalid_request", {
      message: "Le dossier cible (`directory`) est requis.",
    });
  }

  const dirSensitive = isSensitiveBlockedPath(directory);
  if (dirSensitive.blocked) {
    return errorResponse("access_denied", {
      message:
        dirSensitive.reason ??
        "Ce dossier est interdit par la politique de sécurité.",
      status: 403,
    });
  }

  if (relativeFile) {
    if (
      relativeFile.includes("..") ||
      relativeFile.startsWith("/") ||
      hasHiddenPathSegment(relativeFile)
    ) {
      return errorResponse("access_denied", {
        message:
          "Accès refusé : les traversées de chemin et fichiers cachés ne sont pas autorisés dans l'explorateur Web.",
        status: 403,
      });
    }
    if (isSecretEnvFile(relativeFile)) {
      // CLI-D30 : seuls les noms de variables peuvent être retournés, jamais le contenu.
      const envRes = await relaySignedDeviceRequest<{
        variableNames?: string[];
      }>({
        auditAction: "remote.explorer.env_names",
        deviceId,
        method: "GET",
        path: `/api/remote/files/env-names?directory=${encodeURIComponent(directory)}&file=${encodeURIComponent(relativeFile)}`,
        targetDirectory: directory,
        userId: auth.userId,
      });
      if (!envRes.ok) {
        return errorResponse("service_unavailable", {
          message: envRes.message,
          status: envRes.status,
        });
      }
      return NextResponse.json(
        {
          content: null,
          envProtected: true,
          message:
            "Le contenu des fichiers .env n'est jamais lu ni affiché ; seuls les noms de variables sont visibles.",
          readOnly: true,
          variableNames: envRes.data.variableNames ?? [],
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  try {
    const queryPath = relativeFile
      ? `/api/remote/files/read?directory=${encodeURIComponent(directory)}&file=${encodeURIComponent(relativeFile)}&maxBytes=${MAX_EXPLORER_FILE_BYTES}`
      : `/api/remote/files/list?directory=${encodeURIComponent(directory)}&maxEntries=${MAX_EXPLORER_ENTRIES}`;

    const res = await relaySignedDeviceRequest({
      auditAction: relativeFile
        ? "remote.explorer.read"
        : "remote.explorer.list",
      deviceId,
      method: "GET",
      path: queryPath,
      targetDirectory: directory,
      userId: auth.userId,
    });

    if (!res.ok) {
      return errorResponse("service_unavailable", {
        details: { code: res.code },
        message: res.message,
        status: res.status,
      });
    }

    return NextResponse.json(
      {
        ...res.data,
        readOnly: true,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/code/devices/[id]/files", error);
    return errorResponse("internal_error", {
      message: "Impossible de consulter les fichiers de cet appareil.",
    });
  }
}
