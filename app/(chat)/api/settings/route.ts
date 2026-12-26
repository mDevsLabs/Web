import { createHash } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getCachedSettings,
  invalidateSettingsCache,
  setCachedSettings,
} from "@/lib/account/settings-cache";
import { fetchUsageBundle } from "@/lib/account/usage";
import { readBoundedBody, readBoundedMultipart } from "@/lib/api/bounded-body";
import {
  errorResponse,
  extractUpstreamMessage,
  logError,
  normalizeUpstreamError,
} from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireSensitiveUser } from "@/lib/auth/require-user";
import {
  getMaiSessionToken,
  getMaiUser,
  invalidateMaiUserCache,
  setMaiSessionToken,
} from "@/lib/auth/session";
import {
  fetchRemoteImage,
  parseRemoteImageUrl,
  REMOTE_IMAGE_MAX_BYTES,
  sniffImageMime,
} from "@/lib/net/fetch-image";
import { deleteStorageObject } from "@/lib/storage/private-files";
import { safeFetchBuffer } from "@/lib/web/safe-fetch";

// Un profil ne porte que quelques champs courts ; un JSON plus volumineux est
// refusé avant tout parsing. Le multipart ajoute une marge pour les frontières.
const SETTINGS_JSON_BODY_MAX_BYTES = 16 * 1024;
const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

// Champs acceptés par `/update-profile` côté backend (cf. auth.ts). `.strict()`
// rejette toute clé inconnue : c'est lui qui empêche le relais d'un champ que le
// backend n'attend pas.
const updateProfileSchema = z
  .object({
    action: z.literal("verify_new_email").optional(),
    // Bornes strictes, alignées sur `updateUserProfile` : 0 n'a pas de sens
    // (déconnexion immédiate) et une valeur non entière n'est pas une durée.
    auto_logout_minutes: z.number().int().min(1).max(10_080).optional(),
    code: z.string().min(1).max(16).optional(),
    currentPassword: z.string().min(1).max(200).optional(),
    email: z.string().email().max(320).optional(),
    newsletter: z.boolean().optional(),
    notify_limits: z.boolean().optional(),
    password: z.string().min(1).max(200).optional(),
    phone: z.string().max(30).optional(),
    username: z.string().max(64).optional(),
  })
  .strict();

// Hachage canonique d'une source confirmée : la carte renvoie ce hachage, la
// route le recalcule — une confirmation ne vaut que pour CETTE image exacte.
function hashImageSource(rawUrl: string): string {
  let canonical = rawUrl.trim();
  try {
    canonical = new URL(rawUrl.trim()).toString();
  } catch {
    // La validation d'URL a déjà échoué avant le hachage dans ce cas.
  }
  return createHash("sha256").update(canonical).digest("hex").slice(0, 32);
}

// Allow-list du stockage d'upload (Vercel Blob, namespaces /uploads/ — cf.
// app/(chat)/api/files/upload/route.ts) : une pièce jointe proposée par le
// modèle doit nécessairement provenir de ce pipeline déjà authentifié.
function isAttachmentUploadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      !(
        host === "public.blob.vercel-storage.com" ||
        host.endsWith(".public.blob.vercel-storage.com")
      )
    ) {
      return false;
    }
    return parsed.pathname.startsWith("/uploads/");
  } catch {
    return false;
  }
}

async function readAttachmentImage(rawUrl: string): Promise<
  | { ok: true; bytes: Uint8Array; contentType: string }
  | {
      ok: false;
      status:
        | "invalid_request"
        | "unsupported_media_type"
        | "payload_too_large";
      message: string;
    }
> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return {
      message: "URL de pièce jointe invalide.",
      ok: false,
      status: "invalid_request",
    };
  }

  try {
    // `safeFetchBuffer` plutôt qu'un `fetch` nu : il épingle la résolution DNS,
    // revalide CHAQUE saut de redirection, coupe la lecture au plafond et
    // neutralise la décompression par gzip. L'allow-list d'hôte ci-dessus limite
    // déjà la destination, mais une redirection servie par le stockage pouvait
    // encore mener ailleurs — et un `fetch` nu ne revalide rien.
    const result = await safeFetchBuffer(parsed.toString(), {
      allowedContentTypes: [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif",
      ],
      maxBytes: REMOTE_IMAGE_MAX_BYTES,
      timeoutMs: 8000,
    });
    if (!result.ok) {
      return {
        message:
          result.error === "HTTP 404"
            ? "La pièce jointe n'est plus accessible."
            : "La pièce jointe n'a pas pu être relue.",
        ok: false,
        status: "invalid_request",
      };
    }
    const bytes = new Uint8Array(result.buffer);
    if (bytes.length > REMOTE_IMAGE_MAX_BYTES) {
      return {
        message: "Image trop volumineuse (max 10 Mo).",
        ok: false,
        status: "payload_too_large",
      };
    }
    // Arbitre : magic bytes réels (SVG et contenus actifs refusés ici aussi).
    const sniffed = sniffImageMime(bytes);
    if (!sniffed) {
      return {
        message:
          "Le fichier joint n'est pas une image autorisée (JPEG, PNG, WebP ou GIF).",
        ok: false,
        status: "unsupported_media_type",
      };
    }
    return { bytes, contentType: sniffed, ok: true };
  } catch (err) {
    logError("Erreur lecture pièce jointe avatar", err);
    return {
      message: "Impossible de relire la pièce jointe.",
      ok: false,
      status: "invalid_request",
    };
  }
}

// Enregistrement de l'avatar utilisateur dans Neon.
async function uploadAvatarToMai(params: {
  bytes: Uint8Array;
  contentType: string;
  filename: string;
  token: string;
  userId: string;
}): Promise<
  | { ok: true; payload: Record<string, unknown> }
  | { error: unknown; ok: false; status: number }
> {
  try {
    let avatarUrl = "";
    try {
      const { put } = await import("@vercel/blob");
      const blob = await put(
        `avatars/${params.userId}-${Date.now()}-${params.filename}`,
        Buffer.from(params.bytes),
        { access: "public", contentType: params.contentType }
      );
      avatarUrl = blob.url;
    } catch {
      avatarUrl = `data:${params.contentType};base64,${Buffer.from(params.bytes).toString("base64")}`;
    }

    const { getUserAvatarUrl, setUserAvatar } = await import(
      "@/lib/auth/server-auth"
    );
    // L'ancienne URL est lue avant l'écriture : une fois remplacée, il n'est
    // plus possible de retrouver l'objet à purger.
    const previousUrl = await getUserAvatarUrl(params.userId);
    const saved = await setUserAvatar(params.userId, avatarUrl);
    if (!saved) {
      return {
        error: { message: "Impossible d'enregistrer l'avatar." },
        ok: false,
        status: 500,
      };
    }
    if (previousUrl && previousUrl !== avatarUrl) {
      await deleteStorageObject({ url: previousUrl }).catch(() => undefined);
    }
    return { ok: true, payload: { avatarUrl, success: true } };
  } catch (err) {
    return { error: err, ok: false, status: 500 };
  }
}

// GET /api/settings : récupère le profil utilisateur et la consommation IA/images/cloud
export async function GET(req: NextRequest) {
  const token = await getMaiSessionToken();
  if (!token) {
    return errorResponse("auth_required", { message: "Non authentifié." });
  }

  const url = new URL(req.url);
  const force = url.searchParams.get("force") === "true";

  if (force) {
    invalidateSettingsCache(token);
    invalidateMaiUserCache(token);
  }

  try {
    // La session doit être résolue AVANT toute lecture du cache : un jeton
    // révoqué ou un compte bloqué ne doit plus lire les données en cache.
    const fallbackUser = await getMaiUser(token);
    if (!fallbackUser) {
      invalidateSettingsCache(token);
      return errorResponse("auth_required", { message: "Non authentifié." });
    }

    if (!force) {
      const cached = getCachedSettings(token);
      if (cached) {
        return NextResponse.json(cached, {
          headers: { "Cache-Control": "private, no-store" },
        });
      }
    }

    const result = await fetchUsageBundle({
      fallbackUser,
      sessionToken: token,
    });

    setCachedSettings(token, result);

    return NextResponse.json(result, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    logError("Erreur Settings GET", error);
    return errorResponse("internal_error", {
      message: "Le service est momentanément indisponible.",
    });
  }
}

// POST /api/settings : mise à jour du profil, upload d'avatar ou changement
// d'avatar par le tool natif (action set_avatar, validée et confirmée).
export async function POST(req: NextRequest) {
  const token = await getMaiSessionToken();
  if (!token) {
    return errorResponse("auth_required", { message: "Non authentifié." });
  }

  // Invalider le cache lors d'une mutation
  invalidateSettingsCache(token);

  // L'identité est vérifiée AVANT toute lecture du corps : un cookie présent
  // mais invalide ne doit pas faire matérialiser un upload.
  const sessionAuth = await requireSensitiveUser(token);
  if (!sessionAuth) {
    return errorResponse("auth_required", { message: "Non authentifié." });
  }

  const contentType = req.headers.get("content-type") || "";

  // Le corps JSON n'est lu QU'UNE fois. Il était lu une première fois pour
  // détecter `set_avatar`, puis une seconde pour le profil : sur un
  // `NextRequest`, la seconde lecture rejette (« Body has already been read »)
  // et le `.catch(() => null)` faisait valider `null` par Zod — d'où
  // « champ: objet attendu, null reçu » sur TOUT enregistrement de profil.
  let jsonBody: unknown = null;

  // Cas 0 : changement d'avatar par le tool natif (JSON, action set_avatar).
  if (contentType.includes("application/json")) {
    // Une seule lecture, bornée en octets avant JSON.parse.
    const lecture = await readBoundedBody(req, SETTINGS_JSON_BODY_MAX_BYTES);
    if (!lecture.ok) {
      return errorResponse(
        lecture.reason === "too_large"
          ? "payload_too_large"
          : "invalid_request",
        { message: "Corps JSON invalide ou trop volumineux." }
      );
    }
    try {
      jsonBody = JSON.parse(lecture.text) as unknown;
    } catch {
      return errorResponse("invalid_request", {
        message: "Corps JSON invalide.",
      });
    }
    if (
      jsonBody &&
      typeof jsonBody === "object" &&
      (jsonBody as Record<string, unknown>).action === "set_avatar"
    ) {
      const action = jsonBody as {
        action: string;
        imageUrl?: unknown;
        sourceHash?: unknown;
      };

      if (typeof action.imageUrl !== "string" || !action.imageUrl.trim()) {
        return errorResponse("invalid_request", {
          message: "Source d'image manquante.",
        });
      }
      if (typeof action.sourceHash !== "string" || !action.sourceHash) {
        return errorResponse("invalid_request", {
          message: "Confirmation invalide : source non identifiable.",
        });
      }
      // La confirmation ne vaut que pour la source exacte affichée dans la
      // carte : tout changement de source exige une nouvelle confirmation.
      if (hashImageSource(action.imageUrl) !== action.sourceHash) {
        return errorResponse("invalid_request", {
          message:
            "La source a changé depuis la confirmation : nouvelle confirmation requise.",
        });
      }

      let bytes: Uint8Array;
      let sniffedType: string;
      if (isAttachmentUploadUrl(action.imageUrl)) {
        const attachment = await readAttachmentImage(action.imageUrl);
        if (!attachment.ok) {
          return errorResponse(attachment.status, {
            message: attachment.message,
          });
        }
        bytes = attachment.bytes;
        sniffedType = attachment.contentType;
      } else {
        const parsed = parseRemoteImageUrl(action.imageUrl);
        if (!parsed.ok) {
          return errorResponse("invalid_request", {
            message: parsed.error.message,
          });
        }
        const remote = await fetchRemoteImage(parsed.url);
        if (!remote.ok) {
          return errorResponse("unsupported_media_type", {
            message: remote.error.message,
          });
        }
        bytes = remote.bytes;
        sniffedType = remote.contentType;
      }

      if (bytes.length > REMOTE_IMAGE_MAX_BYTES) {
        return errorResponse("payload_too_large", {
          message: "Image trop volumineuse (max 10 Mo).",
        });
      }

      const auth = await requireSensitiveUser(token);
      if (!auth) {
        return errorResponse("auth_required", { message: "Non authentifié." });
      }
      const { userId } = auth;

      const ext = sniffedType.split("/")[1] || "jpg";
      const upload = await uploadAvatarToMai({
        bytes,
        contentType: sniffedType,
        filename: `avatar.${ext}`,
        token,
        userId,
      });
      if (!upload.ok) {
        const payload = normalizeUpstreamError(
          upload.error,
          upload.status,
          extractUpstreamMessage(upload.error)
            ? { message: extractUpstreamMessage(upload.error) }
            : {}
        );
        return NextResponse.json(payload, { status: payload.status });
      }

      // Succès : la session peut porter un avatarUrl stale — on jette la copie
      // en mémoire pour que la prochaine requête relise l'amont. (Le cache du
      // tier persisté est indexé par userId et n'est pas affecté par l'avatar.)
      invalidateMaiUserCache(token);

      return NextResponse.json(upload.payload);
    }
  }

  // Cas 1 : Téléversement d'avatar (Multipart)
  if (contentType.includes("multipart/form-data")) {
    try {
      const auth = await requireSensitiveUser(token);
      if (!auth) {
        return errorResponse("auth_required", { message: "Non authentifié." });
      }
      const { userId } = auth;

      const lecture = await readBoundedMultipart(
        req,
        REMOTE_IMAGE_MAX_BYTES + MULTIPART_OVERHEAD_BYTES
      );
      if (!lecture.ok) {
        return errorResponse(
          lecture.reason === "too_large"
            ? "payload_too_large"
            : "invalid_request",
          {
            message:
              lecture.reason === "too_large"
                ? "Image trop volumineuse (max 10 Mo)."
                : "Corps multipart invalide.",
          }
        );
      }
      const avatarFile = lecture.formData.get("avatar");
      if (!avatarFile || !(avatarFile instanceof File)) {
        return errorResponse("invalid_request", {
          message: "Fichier d'avatar manquant.",
        });
      }

      if (avatarFile.size > REMOTE_IMAGE_MAX_BYTES) {
        return errorResponse("payload_too_large", {
          message: "Image trop volumineuse (max 10 Mo).",
        });
      }

      // Arbitre : magic bytes réels. Le nom et le type déclarés par le
      // navigateur ne font pas foi (SVG et contenus actifs refusés), et
      // l'extension stockée découle du type détecté, jamais du nom envoyé.
      const bytes = new Uint8Array(await avatarFile.arrayBuffer());
      const sniffed = sniffImageMime(bytes);
      if (!sniffed) {
        return errorResponse("unsupported_media_type", {
          message: "Format non pris en charge (JPEG, PNG, WebP ou GIF).",
        });
      }
      const ext = sniffed.split("/")[1] || "jpg";
      const { getUserAvatarUrl, setUserAvatar } = await import(
        "@/lib/auth/server-auth"
      );
      const previousAvatarUrl = await getUserAvatarUrl(userId);
      let avatarUrl = "";
      try {
        const { put } = await import("@vercel/blob");
        const blob = await put(
          `avatars/${userId}-${Date.now()}.${ext}`,
          Buffer.from(bytes),
          { access: "public", contentType: sniffed }
        );
        avatarUrl = blob.url;
      } catch {
        const buffer = Buffer.from(bytes);
        avatarUrl = `data:${sniffed};base64,${buffer.toString("base64")}`;
      }

      const saved = await setUserAvatar(userId, avatarUrl);
      if (!saved) {
        return errorResponse("internal_error", {
          message: "Impossible d'enregistrer l'avatar.",
        });
      }
      // Purge de l'ancien objet : sans cela, chaque remplacement laissait un
      // avatar public adressable dans le stockage.
      if (previousAvatarUrl && previousAvatarUrl !== avatarUrl) {
        await deleteStorageObject({ url: previousAvatarUrl }).catch(
          () => undefined
        );
      }
      invalidateMaiUserCache(token);

      return NextResponse.json({ avatarUrl, success: true });
    } catch (err) {
      logError("Erreur upload avatar", err);
      return errorResponse("internal_error", {
        message: "Erreur lors de l'upload de l'avatar.",
      });
    }
  }

  // Cas 2 : Modification des informations du profil (JSON)
  try {
    const raw = jsonBody;
    const parsed = updateProfileSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: `Données invalides : ${parsed.error.issues
          .map(
            (issue) => `${issue.path.join(".") || "champ"}: ${issue.message}`
          )
          .join(" • ")}`,
      });
    }
    const body = parsed.data;

    // Confirmation du changement d'e-mail : session vérifiée d'abord, puis code
    // OTP consommé et adresse appliquée au compte de la session uniquement.
    if (body.action === "verify_new_email") {
      const emailAuth = await requireSensitiveUser(token);
      if (!emailAuth) {
        return errorResponse("auth_required", { message: "Non authentifié." });
      }
      // Chaque tentative d'OTP déclenche aussi une vérification coûteuse :
      // seau par COMPTE et par IP, pas seulement le compteur de tentatives.
      const emailLimited = await enforceApiRateLimit({
        action: "profile_credentials",
        request: req,
        userId: emailAuth.userId,
      });
      if (emailLimited) {
        return emailLimited;
      }
      const { confirmUserEmailChange } = await import("@/lib/auth/server-auth");
      const confirmation = await confirmUserEmailChange({
        code: body.code || "",
        email: body.email || "",
        userId: emailAuth.userId,
      });
      if (!confirmation.success) {
        return errorResponse("invalid_request", {
          message: confirmation.error,
        });
      }
      // La confirmation a incrémenté `token_version` : le jeton du navigateur
      // vient d'être périmé. Le jeton neuf rendu par le serveur le remplace,
      // sinon l'utilisateur serait déconnecté juste après avoir confirmé.
      if (confirmation.token) {
        await setMaiSessionToken(confirmation.token);
      }
      invalidateMaiUserCache(token);
      return NextResponse.json({ email: confirmation.email, success: true });
    }

    const auth = await requireSensitiveUser(token);
    if (!auth) {
      return errorResponse("auth_required", { message: "Non authentifié." });
    }
    const { userId } = auth;

    // Toute modification de profil passe par une comparaison bcrypt du mot de
    // passe actuel : le seau par compte ET par IP borne la force brute et le
    // coût CPU d'un compte authentifié.
    const credentialsLimited = await enforceApiRateLimit({
      action: "profile_credentials",
      request: req,
      userId,
    });
    if (credentialsLimited) {
      return credentialsLimited;
    }

    const { updateUserProfile } = await import("@/lib/auth/server-auth");
    const updateResult = await updateUserProfile({
      body,
      userId,
    });
    if (!updateResult.success) {
      return errorResponse("invalid_request", {
        message: updateResult.error,
      });
    }

    // Changement de mot de passe : toutes les autres sessions du compte sont
    // révoquées et le serveur renvoie un jeton neuf pour celle-ci. Sans cette
    // réécriture, la réponse porterait un jeton dont la version vient d'être
    // périmée : l'utilisateur serait déconnecté de son propre navigateur.
    if (updateResult.token) {
      await setMaiSessionToken(updateResult.token);
    }
    invalidateMaiUserCache(token);
    invalidateSettingsCache(token);
    // Changement d'e-mail : rien n'est appliqué avant la saisie du code envoyé
    // à la nouvelle adresse — l'interface attend ce statut pour l'afficher.
    return NextResponse.json({
      success: true,
      ...(updateResult.status
        ? { email: updateResult.email, status: updateResult.status }
        : {}),
    });
  } catch (err) {
    logError("Erreur update profil", err);
    return errorResponse("internal_error", {
      message: "Impossible de mettre à jour le profil pour le moment.",
    });
  }
}
