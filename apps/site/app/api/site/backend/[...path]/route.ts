import { type NextRequest, NextResponse } from "next/server";
import {
  resolveSiteBackendPath,
  stripSessionToken,
} from "@/lib/backend-relay";
import { isSameOrigin } from "@/lib/request-origin";
import {
  clearSessionCookie,
  readSessionCookie,
  setSessionCookie,
} from "@/lib/session-cookie";

/**
 * Relais BFF du backend mAI pour le site (`/api/site/backend/**`).
 *
 * Le site appelait le backend directement depuis le navigateur avec un JWT
 * copié dans `localStorage` et dans des cookies lisibles : la protection
 * HttpOnly était perdue. Le relais lit le cookie httpOnly, fabrique l'en-tête
 * `Authorization` côté serveur, pose le cookie quand l'amont émet un jeton, et
 * retire ce jeton du corps avant qu'il ne reparte vers le renderer.
 */

export const runtime = "nodejs";

const MAI_API_BASE =
  process.env.NEXT_PUBLIC_MAI_API_URL?.replace(/\/$/, "") ||
  "https://mai.val.run";

const UPSTREAM_TIMEOUT_MS = 30_000;
const MAX_BODY_BYTES = 16 * 1024 * 1024;

function refuse(message: string, status: number): NextResponse {
  return NextResponse.json(
    { error: { message } },
    { headers: { "Cache-Control": "private, no-store" }, status }
  );
}

async function relay(
  request: NextRequest,
  segments: readonly string[],
  method: "GET" | "POST"
): Promise<Response> {
  const decision = resolveSiteBackendPath(segments);
  if (!decision) {
    return refuse("Cette route du site n'est pas accessible.", 404);
  }

  if (method === "POST" && !isSameOrigin(request)) {
    return refuse("Origine de la requête refusée.", 403);
  }

  // Déconnexion : la session EST le cookie httpOnly, il n'y a rien à relayer.
  if (decision.path === "/logout") {
    await clearSessionCookie();
    return NextResponse.json({ success: true });
  }

  const token = await readSessionCookie();
  if (decision.auth === "session" && !token) {
    return refuse("Connectez-vous pour continuer.", 401);
  }

  const headers = new Headers({ Accept: "application/json" });
  if (decision.auth === "session" && token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let body: BodyInit | null = null;
  if (method === "POST") {
    const contentType = request.headers.get("content-type") ?? "";
    if (contentType.includes("multipart/form-data")) {
      const declared = Number(request.headers.get("content-length") ?? "0");
      if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
        return refuse("Le contenu envoyé est trop volumineux.", 413);
      }
      // `FormData` impose de NE PAS fixer `Content-Type` : le runtime ajoute
      // la frontière multipart avec ses propres paramètres.
      body = await request.formData();
    } else {
      const buffer = await request.arrayBuffer();
      if (buffer.byteLength > MAX_BODY_BYTES) {
        return refuse("Le contenu envoyé est trop volumineux.", 413);
      }
      if (buffer.byteLength > 0) {
        body = buffer;
        headers.set("Content-Type", contentType || "application/json");
      }
    }
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${MAI_API_BASE}${decision.path}`, {
      body,
      cache: "no-store",
      headers,
      method,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    return refuse("Le service mAI est momentanément injoignable.", 502);
  }

  const text = await upstream.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }

  if (payload === null) {
    // Réponse non JSON : relayée telle quelle (aucun jeton ne s'y trouve).
    return new Response(text, {
      headers: {
        "Content-Type":
          upstream.headers.get("content-type") ?? "text/plain; charset=utf-8",
      },
      status: upstream.status,
    });
  }

  // Une réponse d'authentification qui porte un jeton POSE le cookie httpOnly,
  // et le jeton est retiré du corps avant de repartir.
  const rawToken = (payload as { token?: unknown }).token;
  if (typeof rawToken === "string" && rawToken.length > 0) {
    await setSessionCookie(rawToken);
  }

  return NextResponse.json(stripSessionToken(payload), {
    headers: { "Cache-Control": "private, no-store" },
    status: upstream.status,
  });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
): Promise<Response> {
  const { path } = await context.params;
  return relay(request, path ?? [], "GET");
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
): Promise<Response> {
  const { path } = await context.params;
  return relay(request, path ?? [], "POST");
}
