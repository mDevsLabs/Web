import { del, issueSignedToken, presignUrl, put } from "@vercel/blob";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/app/(auth)/auth";
import { readBoundedMultipart } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { reserveCloudUploadQuota } from "@/lib/db/queries/storage";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import { decideCloudUpload } from "@/lib/storage/cloud-upload-policy";
import { extensionForMimeType } from "@/lib/vibe/server/api/backend/upload-policy";

const ALLOWED_UPLOAD_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
];

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 Mo / fichier (limite par message imposée côté client)
// Frontières et en-têtes du multipart, au-dessus de la taille utile du fichier.
const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

// Types exécutables par le navigateur — refusés même s'ils passent le filtre text/*|image/*
const BLOCKED_UPLOAD_TYPES = ["text/html", "text/javascript", "image/svg+xml"];

const FileSchema = z.object({
  file: z
    .instanceof(Blob)
    .refine((file) => file.size <= MAX_FILE_SIZE, {
      message: "La taille du fichier ne doit pas dépasser 50 Mo",
    })
    .refine(
      (file) => {
        if (!file.type) {
          return true; // fallback si mime manquant (certains navigateurs)
        }
        if (BLOCKED_UPLOAD_TYPES.includes(file.type)) {
          return false;
        }
        return (
          ALLOWED_UPLOAD_TYPES.includes(file.type) ||
          file.type.startsWith("image/") ||
          file.type.startsWith("text/") ||
          file.type === "application/pdf" ||
          file.type === "application/json"
        );
      },
      {
        message:
          "Type de fichier non pris en charge (image, PDF ou texte uniquement)",
      }
    ),
});

// Étapes du téléversement blob, pour nommer la cause exacte d'un échec dans les
// logs et dans le message rendu — jamais le contenu du fichier.
type UploadStep = "presignature" | "signature" | "écriture" | "enregistrement";

/**
 * Vrai si AUCUNE credentiale de stockage n'est présente. `@vercel/blob` accepte
 * un jeton de lecture/écriture, ou un couple OIDC + store : quand les trois
 * variables sont absentes, l'envoi échouerait de toute façon — mieux vaut le
 * dire explicitement que de renvoyer un 500 opaque (issue #47).
 */
function blobCredentialsMissing(): boolean {
  return (
    !process.env.BLOB_READ_WRITE_TOKEN &&
    !process.env.VERCEL_OIDC_TOKEN &&
    !process.env.BLOB_STORE_ID
  );
}

function storageUnavailableMessage(step: UploadStep | null): string {
  const stepLabel = step ? ` (étape : ${step})` : "";
  return `Le stockage de fichiers est indisponible${stepLabel}. Le fichier n'a pas été envoyé, veuillez réessayer.`;
}

export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const session = await auth();

  if (!session) {
    return errorResponse("auth_required");
  }

  // Quota et cadence sont contrôlés AVANT toute lecture du corps.
  const limited = await enforceApiRateLimit({
    action: "file_upload",
    request,
    userId: session.user.id,
  });
  if (limited) {
    return limited;
  }

  if (request.body === null) {
    return errorResponse("invalid_request", {
      message: "Le corps de la requête est vide.",
    });
  }

  try {
    const lecture = await readBoundedMultipart(
      request,
      MAX_FILE_SIZE + MULTIPART_OVERHEAD_BYTES
    );
    if (!lecture.ok) {
      return errorResponse(
        lecture.reason === "too_large"
          ? "payload_too_large"
          : "invalid_request",
        {
          message:
            lecture.reason === "too_large"
              ? "Fichier trop volumineux."
              : "Corps multipart invalide.",
        }
      );
    }
    const formData = lecture.formData;
    const file = formData.get("file") as Blob;

    if (!file) {
      return errorResponse("invalid_request", {
        message: "Aucun fichier n'a été fourni.",
      });
    }

    if (file.size > MAX_FILE_SIZE) {
      return errorResponse("payload_too_large");
    }

    const validatedFile = FileSchema.safeParse({ file });

    if (!validatedFile.success) {
      const errorMessage = validatedFile.error.issues
        .map((error) => error.message)
        .join(", ");

      return errorResponse("unsupported_media_type", {
        message: errorMessage,
      });
    }

    // F-30 : `file.type` est DÉCLARÉ par le client, donc falsifiable — un HTML
    // renommé `.png` avec `Content-Type: image/png` passait le filtre de MIME.
    // Les octets réels font foi : signature binaire des images, refus des
    // formats actifs, et repli par extension uniquement pour le texte/l'office
    // inactif. Une incohérence déclaré/réel est un refus (415).
    const fileBuffer = await file.arrayBuffer();
    const filename = (formData.get("file") as File).name;
    const decision = decideCloudUpload({
      bytes: new Uint8Array(fileBuffer),
      declaredType: file.type,
      filename,
    });
    if (!decision.ok) {
      return errorResponse("unsupported_media_type", {
        message: decision.error,
      });
    }

    // Stockage absent de l'instance : refus explicite AVANT l'envoi, plutôt
    // qu'un 500 opaque venu du SDK blob. L'échec reste récupérable : le client
    // doit afficher ce message, pas retirer le fichier en silence.
    if (blobCredentialsMissing()) {
      logError(
        `Upload refusé : stockage non configuré type=${file.type} taille=${file.size}`,
        new Error("BLOB_READ_WRITE_TOKEN / VERCEL_OIDC_TOKEN absents")
      );
      return errorResponse("service_unavailable", {
        message:
          "L'envoi de fichiers est momentanément indisponible. Le fichier n'a pas été envoyé.",
      });
    }

    // Namespace par utilisateur + suffixe unique : deux utilisateurs ne peuvent
    // pas s'écraser mutuellement les fichiers sur le blob privé. L'extension
    // vient EXCLUSIVEMENT du type binaire validé : conserver le nom fourni par
    // le client laissait déposer `charge.js` ou `page.shtml`, servi tel quel
    // depuis l'origine Blob.
    const blobKey = `uploads/${session.user.id}/${nanoid()}.${extensionForMimeType(
      decision.contentType
    )}`;

    const tierResult = await resolveEffectiveUserTier({
      email: session.user.email,
      id: session.user.id,
      tier: session.user.tier,
    });
    if (!tierResult.ok) {
      return tierResult.response;
    }

    // La réservation porte la condition de borne dans l'UPDATE : deux envois
    // concurrents ne peuvent pas tous deux franchir le quota. Elle est libérée
    // sur tout échec et persistée uniquement si l'objet est bien enregistré.
    const reservation = await reserveCloudUploadQuota({
      bytes: file.size,
      userTier: tierResult.tier,
      userId: session.user.id,
    });
    if (!reservation.ok) {
      return NextResponse.json(reservation.payload, {
        status: reservation.payload.status,
      });
    }

    let uploadedUrl: string | null = null;
    let step: UploadStep = "écriture";
    try {
      const data = await put(blobKey, fileBuffer, {
        access: "private",
        // Le type est forcé par le sniffing binaire, jamais déduit du nom ni du
        // Content-Type déclaré par le client. `contentDisposition` n'est pas
        // accepté par PutCommandOptions dans @vercel/blob 2.x : l'objet reste
        // privé et son extension ne peut plus être active (voir `blobKey`).
        contentType: decision.contentType,
      });
      uploadedUrl = data.url;
      const validUntil = Date.now() + 10 * 60 * 1000;
      step = "signature";
      const signedToken = await issueSignedToken({
        operations: ["get"],
        pathname: data.pathname,
        validUntil,
      });
      step = "presignature";
      const { presignedUrl } = await presignUrl(signedToken, {
        access: "private",
        operation: "get",
        pathname: data.pathname,
        validUntil,
      });

      // La pièce jointe est désormais imputée au compte et rattachée à une
      // ligne `cloud_files` : elle est visible et supprimable via la
      // Bibliothèque. La réservation ne doit PAS être libérée ici.
      step = "enregistrement";
      // Le type retenu est celui que la politique d'octets a validé, jamais
      // celui que le client a déclaré (F-30).
      const contentType = decision.contentType || data.contentType || "";
      const committed = await reservation.commit({
        filename: blobKey.split("/").pop() || "file",
        mimeType: contentType,
        originalName: filename,
        r2Key: `blob:${data.pathname}`,
        sizeBytes: file.size,
        url: data.url,
      });
      if (!committed) {
        throw new Error("Enregistrement de la pièce jointe impossible");
      }

      return NextResponse.json({ ...data, url: presignedUrl });
    } catch (error) {
      if (uploadedUrl) {
        await del(uploadedUrl).catch(() => {});
      }
      await reservation.release();
      // Erreur du stockage (credential, accès, indisponibilité) : échec
      // explicite et récupérable, jamais un 500 opaque ni un succès. La trace
      // nomme l'étape et le type du fichier, sans son contenu.
      logError(
        `Échec upload blob étape=${step} type=${file.type} taille=${file.size}`,
        error
      );
      return errorResponse("service_unavailable", {
        message: storageUnavailableMessage(step),
      });
    }
  } catch (error) {
    logError("Échec traitement upload", error);
    return errorResponse("internal_error", {
      message: "Impossible de traiter la requête d'envoi.",
    });
  }
}
