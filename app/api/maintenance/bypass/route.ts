import { type NextRequest, NextResponse } from "next/server";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { internalServerErrorResponse } from "@/lib/api/internal-error";
import { MAI_MAINTENANCE_BYPASS_COOKIE } from "@/lib/constants";
import {
  createMaintenanceBypassToken,
  isMaintenanceBypassValid,
  MaintenanceBypassNotConfiguredError,
  normalizeMaintenanceAccessCode,
} from "@/lib/maintenance/maintenance-bypass";
import { getActiveMaintenance } from "@/lib/maintenance/maintenance-service";
import { getClientIp } from "@/lib/net/client-ip";
import {
  checkMaintenanceBypassAttempt,
  RateLimitUnavailableError,
} from "@/lib/ratelimit";
import { timingSafeCompare } from "@/lib/security/timing";

/** Plafond de durée du cookie de contournement (31 jours, borné par `endAt`). */
const MAX_BYPASS_COOKIE_AGE_SECONDS = 31 * 86_400;

function resolveRedirectHomeUrl(): string {
  const base = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "");
  return base ? `${base}/` : "/";
}

/**
 * Résout la maintenance active en alignant l'identifiant avec `proxy.ts` :
 * `proxy.ts` lit l'état local (`getActiveMaintenance(false)` : Edge Config /
 * Redis / PostgreSQL) sans appel Instatus. Sans cet alignement, un code validé
 * sur `id = "instatus:..."` était rejeté par `proxy.ts` qui vérifiait sur
 * `id = "<uuid-postgres>"`.
 */
async function resolveBypassMaintenance() {
  const localMaintenance = await getActiveMaintenance(false);
  if (localMaintenance?.accessCode) {
    return localMaintenance;
  }
  return (await getActiveMaintenance(true)) ?? localMaintenance;
}

/**
 * Vérifie si la requête dispose déjà d'un cookie de contournement valide pour
 * la maintenance active (utilisé par `/maintenance` pour éviter de réafficher
 * l'écran bloqué lorsque l'accès est déjà déverrouillé).
 */
export async function GET(request: NextRequest) {
  try {
    const activeMaintenance = await resolveBypassMaintenance();
    const redirectUrl = resolveRedirectHomeUrl();
    if (!activeMaintenance) {
      return NextResponse.json(
        { bypassed: true, redirectUrl },
        { headers: { "Cache-Control": "no-store, private" } }
      );
    }
    const bypassToken = request.cookies.get(
      MAI_MAINTENANCE_BYPASS_COOKIE
    )?.value;
    const bypassed = isMaintenanceBypassValid(
      bypassToken,
      activeMaintenance.id,
      activeMaintenance.accessCode,
      activeMaintenance.bypassId
    );
    return NextResponse.json(
      {
        bypassed,
        endAt: activeMaintenance.endAt,
        maintenanceId: activeMaintenance.bypassId || activeMaintenance.id,
        redirectUrl,
      },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (error) {
    return internalServerErrorResponse("maintenance-bypass-status", error);
  }
}

/**
 * Le code n'est PLUS invalidé automatiquement après N échecs : n'importe qui
 * pouvait forcer l'invalidation et verrouiller l'accès des administrateurs
 * pendant tout l'incident (DoS). Seul le rate-limit PAR IP (et global) borne
 * les essais ; la révocation du code reste une action manuelle d'administrateur.
 */

export async function POST(request: Request) {
  try {
    // Le rate limit passe AVANT toute lecture du corps et de la maintenance :
    // une salve d'essais ne doit ni allouer de mémoire, ni réveiller Neon.
    let attempt: Awaited<ReturnType<typeof checkMaintenanceBypassAttempt>>;
    try {
      attempt = await checkMaintenanceBypassAttempt(
        getClientIp(request.headers)
      );
    } catch (error) {
      // Sans compteur partagé, l'attaque distribuée gagnerait un budget par
      // instance : le contournement refuse plutôt que de rester devinable.
      if (error instanceof RateLimitUnavailableError) {
        return NextResponse.json(
          {
            error:
              "Le service de vérification est momentanément indisponible. Réessayez plus tard.",
          },
          {
            headers: {
              "Cache-Control": "no-store, private",
              "Retry-After": "60",
            },
            status: 503,
          }
        );
      }
      throw error;
    }
    if (!attempt.allowed) {
      return NextResponse.json(
        {
          error:
            "Trop de tentatives. Réessayez plus tard ou contactez un administrateur.",
        },
        {
          headers: {
            "Cache-Control": "no-store, private",
            "Retry-After": String(attempt.retryAfterSeconds),
          },
          status: 429,
        }
      );
    }

    const bodyResult = await readBoundedJsonBody<{ code?: unknown }>(
      request,
      BODY_LIMITS.SIMPLE_ACTION,
      { fallbackOnInvalidJson: {} }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const body = bodyResult.data;
    const rawCode = typeof body?.code === "string" ? body.code.trim() : "";

    if (!rawCode) {
      return NextResponse.json(
        { error: "Veuillez renseigner un code d'accès." },
        { status: 400 }
      );
    }

    const activeMaintenance = await resolveBypassMaintenance();
    if (!activeMaintenance) {
      return NextResponse.json(
        { error: "Aucune maintenance n'est active actuellement." },
        { status: 400 }
      );
    }

    const activeCode = normalizeMaintenanceAccessCode(
      activeMaintenance.accessCode || ""
    );
    const candidateCode = normalizeMaintenanceAccessCode(rawCode);

    if (!activeCode || !timingSafeCompare(candidateCode, activeCode)) {
      return NextResponse.json(
        { error: "Code d'accès invalide pour cette maintenance." },
        { status: 401 }
      );
    }

    const canonicalBypassId =
      activeMaintenance.bypassId || activeMaintenance.id;

    let token: string;
    try {
      token = createMaintenanceBypassToken(
        canonicalBypassId,
        activeMaintenance.accessCode
      );
    } catch (error) {
      if (error instanceof MaintenanceBypassNotConfiguredError) {
        console.error(
          "[maintenance] Contournement indisponible : aucun secret de signature configuré."
        );
        return NextResponse.json(
          { error: "Contournement de maintenance indisponible." },
          { status: 503 }
        );
      }
      throw error;
    }

    const endMs = new Date(activeMaintenance.endAt).getTime();
    const nowMs = Date.now();
    // Expiration calquée sur la fin de la maintenance (minimum 60s, plafond 31j)
    const maxAgeSeconds = Math.min(
      MAX_BYPASS_COOKIE_AGE_SECONDS,
      Math.max(60, Math.floor((endMs - nowMs) / 1000))
    );
    const redirectUrl = resolveRedirectHomeUrl();

    const response = NextResponse.json(
      {
        bypass: {
          endAt: activeMaintenance.endAt,
          maintenanceId: canonicalBypassId,
          validatedAt: new Date(nowMs).toISOString(),
        },
        message: "Code validé. Accès déverrouillé avec succès !",
        redirectUrl,
        success: true,
      },
      { headers: { "Cache-Control": "no-store, private" } }
    );

    const isHttps = (() => {
      try {
        return new URL(request.url).protocol === "https:";
      } catch {
        return false;
      }
    })();

    response.cookies.set({
      httpOnly: true,
      maxAge: maxAgeSeconds,
      name: MAI_MAINTENANCE_BYPASS_COOKIE,
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production" || isHttps,
      value: token,
    });

    return response;
  } catch (error) {
    // Jamais `error.message` dans la réponse : un échec interne peut contenir
    // une chaîne de connexion ou un nom d'hôte. Le `requestId` renvoyé est le
    // seul lien entre le rapport de l'utilisateur et la trace serveur.
    return internalServerErrorResponse("maintenance-bypass", error);
  }
}
