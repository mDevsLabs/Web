/**
 * ============================================================================
 * API VIBE — BACKEND LOCAL (app/(chat)/api/vibe/[...path]/route.ts)
 * ============================================================================
 *
 * ARCHITECTURE
 *
 * Cette route sert l'app Hono locale (`lib/vibe/server/api/local-app.ts`),
 * dans le même processus : zéro réseau sortant, même base Neon (`backend/`).
 *
 * L'IDENTITÉ
 *
 * Le navigateur n'a plus de secret Vibe : l'hôte lit son cookie httpOnly,
 * résout l'utilisateur dans `users`, signe un jeton Vibe de 60 s
 * (`mintLocalVibeToken`) et l'injecte dans l'en-tête `Authorization`. Le
 * backend porté vérifie ce jeton exactement comme avant — la falsification
 * reste impossible, l'autorité est simplement passée côté mAI.
 *
 * Les autres en-têtes du client (`Accept`, `x-web-search`, `Content-Type`…)
 * sont transmis : les handlers en dépendent (négociation JSON/SSE, options).
 */
import { type NextRequest, NextResponse } from "next/server";
import { logError } from "@/lib/api/error-response";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import { vibeBackend } from "@/lib/vibe/server/api/local-app";
import { mintLocalVibeToken } from "@/lib/vibe/server/api/local-auth";
import { decideVibeRelayPath } from "@/lib/vibe/server/relay-policy";

export const maxDuration = 120;

/**
 * Pas de `runtime` ni de `dynamic` ici : ces configs de segment sont refusées
 * avec `cacheComponents`. Le runtime Node.js est celui par défaut (neon/jose et
 * streaming Node), et la route reste dynamique car elle lit la requête
 * (cookie, en-têtes, corps) à chaque appel.
 */

/** Méthodes servies. Les autres n'ont jamais existé côté Vibe. */
const ALLOWED_METHODS = new Set(["DELETE", "GET", "PATCH", "POST", "PUT"]);

/**
 * Plafond du corps.
 *
 * Ce n'est pas une politique de forfait : c'est la borne mémoire d'une
 * fonction serveurless qui matérialise le corps avant de le confier au
 * routeur. Elle reste au-dessus du plafond média le plus élevé (1 Go n'est
 * de toute façon jamais atteignable dans une requête Vercel).
 */
import { BODY_LIMITS } from "@/lib/api/bounded-body";

const MAX_MEDIA_BODY_BYTES = 64 * 1024 * 1024;
const MAX_JSON_BODY_BYTES = BODY_LIMITS.IMPORT_OR_WEBHOOK;

/** En-têtes du client qui ne doivent pas être recopiés vers l'app locale. */
const DROP_HEADERS = new Set([
  "authorization",
  "connection",
  "content-length",
  "cookie",
  "host",
  "transfer-encoding",
]);

function localUrl(path: string, search: string): string {
  return `http://vibe.local${path}${search}`;
}

/**
 * Lit le corps morceau par morceau et s'arrête DÈS le dépassement.
 *
 * `Content-Length` est une déclaration du client : absent en chunked, et
 * falsifiable sinon. L'ancien code appelait `arrayBuffer()` / `formData()`
 * d'abord et ne comparait la taille qu'ensuite — le corps entier était donc
 * déjà matérialisé en mémoire quand la limite se déclenchait.
 */
async function readBoundedBody(
  request: NextRequest,
  maxBytes: number
): Promise<{ ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false }> {
  const stream = request.body;
  if (!stream) {
    return { ok: true, bytes: new Uint8Array(0) };
  }
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value || value.byteLength === 0) {
        continue;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        // Le reste n'est ni lu ni conservé.
        await reader.cancel().catch(() => undefined);
        return { ok: false };
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Lecteur déjà annulé ou relâché.
    }
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes };
}

async function handle(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (!ALLOWED_METHODS.has(method)) {
    return NextResponse.json(
      {
        code: "invalid_request",
        error: `Méthode non prise en charge : ${method}.`,
      },
      { status: 405 }
    );
  }

  // Protection CSRF sur toutes les mutations Vibe authentifiées par cookie.
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const { path } = await context.params;
  // Décision sur le chemin BRUT : Next décode `params.path`, donc `%2F` y
  // serait déjà redevenu `/` et la garde serait franchie avant d'être lue.
  const decision = decideVibeRelayPath(
    request.nextUrl.pathname,
    request.nextUrl.basePath
  );
  if (!decision.ok) {
    if (decision.reason === "unsafe_segment") {
      logError(
        "API Vibe — segment de chemin refusé",
        new Error(path?.join("/") ?? request.nextUrl.pathname)
      );
    }
    return NextResponse.json(
      {
        code:
          decision.reason === "unsafe_segment"
            ? "invalid_request"
            : "not_found",
        error:
          decision.reason === "unsafe_segment"
            ? "Chemin de requête invalide."
            : "Cette route Vibe n'est pas accessible.",
      },
      { status: decision.reason === "unsafe_segment" ? 400 : 404 }
    );
  }

  const identity = await mintLocalVibeToken();
  if (!identity) {
    return NextResponse.json(
      { code: "auth_required", error: "Connectez-vous pour utiliser Vibe." },
      { status: 401 }
    );
  }

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!DROP_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });
  headers.set("Authorization", `Bearer ${identity.token}`);

  const contentType = request.headers.get("content-type");
  const isMultipart = contentType?.includes("multipart/form-data") ?? false;
  const maxBodyBytes = isMultipart ? MAX_MEDIA_BODY_BYTES : MAX_JSON_BODY_BYTES;

  let body: BodyInit | undefined;
  if (method !== "GET" && method !== "HEAD") {
    // SEC-38 : plafond par famille (JSON borné à 2 Mo, multipart média à 64 Mo).
    const read = await readBoundedBody(request, maxBodyBytes);
    if (!read.ok) {
      return NextResponse.json(
        {
          code: "payload_too_large",
          error: "Le contenu envoyé est trop volumineux.",
        },
        { status: 413 }
      );
    }
    if (read.bytes.byteLength > 0) {
      if (isMultipart) {
        try {
          body = await new Response(read.bytes, {
            headers: { "content-type": contentType ?? "" },
          }).formData();
        } catch {
          return NextResponse.json(
            {
              code: "invalid_request",
              error: "Formulaire multipart invalide.",
            },
            { status: 400 }
          );
        }
        // FormData impose de NE PAS fixer Content-Type (frontière recalculée).
        headers.delete("content-type");
      } else {
        body = read.bytes;
        headers.set("Content-Type", contentType ?? "application/json");
      }
    }
  }

  let response: Response;
  try {
    response = await vibeBackend.fetch(
      new Request(localUrl(decision.path, request.nextUrl.search), {
        body,
        headers,
        method,
      })
    );
  } catch (error) {
    logError(`API Vibe locale ${method} ${decision.path}`, error);
    return NextResponse.json(
      {
        code: "vibe_backend_error",
        error: "Le service Vibe a rencontré une erreur. Réessayez.",
      },
      { status: 500 }
    );
  }

  // SSE : le corps doit rester un flux, sinon la messagerie instantanée se
  // figerait jusqu'à la fin de la connexion.
  const isStream = response.headers
    .get("content-type")
    ?.includes("text/event-stream");

  if (isStream && response.body) {
    return new Response(response.body, {
      headers: {
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "Content-Type":
          response.headers.get("content-type") ?? "text/event-stream",
        "X-Accel-Buffering": "no",
      },
      status: response.status,
    });
  }

  const upstreamCacheControl = response.headers.get("cache-control");
  return new Response(response.body, {
    headers: {
      "Cache-Control": upstreamCacheControl || "no-store",
      "Content-Type":
        response.headers.get("content-type") ??
        "application/json; charset=utf-8",
    },
    status: response.status,
  });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
) {
  return await handle(request, context);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
) {
  return await handle(request, context);
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
) {
  return await handle(request, context);
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
) {
  return await handle(request, context);
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
) {
  return await handle(request, context);
}
