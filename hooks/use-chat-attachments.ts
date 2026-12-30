import {
  type ChangeEvent,
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import { planAttachmentBatch } from "@/lib/chat/attachment-budget";
import { apiEndpoints } from "@/lib/client/api-endpoints";
import { MAI_PENDING_ATTACHMENT_KEY } from "@/lib/constants";
import type { Attachment } from "@/lib/types";

export const MAX_FILES_PER_MESSAGE = 4;
export const MAX_TOTAL_SIZE_BYTES = 50 * 1024 * 1024; // 50 Mo

export interface UseChatAttachmentsOptions {
  attachments: Attachment[];
  hasStrictCaps: boolean;
  hasVisionSupport: boolean;
  setAttachments: Dispatch<SetStateAction<Attachment[]>>;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
}

export type UploadFailure = {
  /** Message d'erreur explicite, en français (jamais un refus silencieux). */
  message: string;
  /** Nom du fichier dont l'envoi a échoué. */
  name: string;
};

export function useChatAttachments({
  attachments,
  setAttachments,
  hasVisionSupport,
  hasStrictCaps,
  textareaRef,
}: UseChatAttachmentsOptions) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadedBytesRef = useRef(0);
  const uploadedFileSizesRef = useRef(new Map<string, number>());
  // Budget PARTAGÉ : fichiers confirmés, octets confirmés, et réservations des
  // envois EN VOL. Les réservations sont posées avant le premier `await`, donc
  // deux sélections simultanées ne voient pas le même état confirmé.
  const committedFilesRef = useRef(0);
  const reservedFilesRef = useRef(0);
  const reservedBytesRef = useRef(0);
  // BUG-22 : compteur de lots en vol + jeton de génération invalidé par la
  // purge modèle ou la réinitialisation à l'envoi.
  const uploadGenerationRef = useRef(0);
  const activeBatchesRef = useRef(0);
  const [uploadQueue, setUploadQueue] = useState<string[]>([]);
  // Échecs d'envoi VISIBLES : un fichier dont l'envoi échoue ne doit pas
  // disparaître comme s'il avait été retiré volontairement (issue #47). Il
  // reste affiché avec son message d'erreur jusqu'au retrait explicite.
  const [uploadFailures, setUploadFailures] = useState<UploadFailure[]>([]);

  // Handoff Cloud -> Chat via sessionStorage
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(MAI_PENDING_ATTACHMENT_KEY);
      if (!raw) return;
      sessionStorage.removeItem(MAI_PENDING_ATTACHMENT_KEY);
      const parsed = JSON.parse(raw) as Attachment;
      if (parsed?.url && parsed?.name) {
        setAttachments((curr) => {
          if (curr.some((a) => a.url === parsed.url)) return curr;
          return [...curr, parsed];
        });
        if (typeof parsed.size === "number") {
          uploadedFileSizesRef.current.set(parsed.url, parsed.size);
          uploadedBytesRef.current += parsed.size;
        }
        committedFilesRef.current += 1;
        toast.success(`Fichier Cloud importé : ${parsed.name}`);
      }
    } catch {}
  }, [setAttachments]);

  // Vider les pièces jointes si le modèle sélectionné ne supporte pas les fichiers
  useEffect(() => {
    if (!hasStrictCaps) return;
    if (
      !hasVisionSupport &&
      (attachments.length > 0 || activeBatchesRef.current > 0)
    ) {
      uploadGenerationRef.current += 1;
      activeBatchesRef.current = 0;
      setAttachments([]);
      setUploadQueue([]);
      uploadedBytesRef.current = 0;
      uploadedFileSizesRef.current.clear();
      committedFilesRef.current = 0;
      reservedFilesRef.current = 0;
      reservedBytesRef.current = 0;
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      toast.error(
        "Pièces jointes retirées : ce modèle ne prend pas en charge les fichiers/images."
      );
    }
  }, [hasVisionSupport, hasStrictCaps, attachments.length, setAttachments]);

  const uploadFile = useCallback(
    async (file: File): Promise<Attachment | undefined> => {
      const formData = new FormData();
      formData.append("file", file);

      const recordFailure = (message: string) => {
        toast.error(message);
        setUploadFailures((current) => [
          ...current.filter((entry) => entry.name !== file.name),
          { message, name: file.name },
        ]);
      };

      try {
        const response = await fetch(apiEndpoints.fileUpload(), {
          body: formData,
          method: "POST",
        });

        if (response.ok) {
          const data = await response.json();
          const { url, pathname, contentType, library } = data;

          if (
            library?.saved === false &&
            library?.reason === "quota_exceeded"
          ) {
            toast.info(
              "Image importée, mais votre quota Bibliothèque est plein (non enregistrée dans la Bibliothèque)."
            );
          }

          return {
            contentType,
            name: file.name || pathname || "fichier",
            pathname,
            size: file.size,
            url,
          };
        }
        // L'enveloppe d'erreur unifiée porte `message` (et parfois `error`) :
        // lire le bon champ, sinon l'utilisateur ne voit jamais la cause
        // explicite renvoyée par le serveur (stockage absent, quota…).
        const payload = await response.json().catch(() => null);
        recordFailure(
          extractApiErrorMessage(payload) || "Échec de l'envoi du fichier"
        );
      } catch {
        recordFailure(
          "Impossible de téléverser le fichier, veuillez réessayer !"
        );
      }
    },
    []
  );

  const uploadFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) {
        return;
      }

      // Décision SYNCHRONE sous budget partagé : les places et octets sont
      // réservés avant le premier await, donc deux sélections simultanées ne
      // peuvent pas dépasser 4 fichiers / 50 Mo.
      const plan = planAttachmentBatch(files, {
        maxBytes: MAX_TOTAL_SIZE_BYTES,
        maxFiles: MAX_FILES_PER_MESSAGE,
        reservedBytes: reservedBytesRef.current,
        reservedFiles: reservedFilesRef.current,
        usedBytes: uploadedBytesRef.current,
        usedFiles: committedFilesRef.current,
      });

      if (plan.rejectedBySlots > 0) {
        toast.error(
          `Maximum ${MAX_FILES_PER_MESSAGE} fichiers par message. ${
            plan.rejectedBySlots
          } fichier(s) ignoré(s).`
        );
      }
      if (plan.rejectedByBytes > 0) {
        toast.error(
          `${plan.rejectedByBytes} fichier(s) dépassent la limite de 50 Mo par message.`
        );
      }
      const accepted = plan.acceptedIndexes
        .map((index) => files[index])
        .filter((file): file is File => Boolean(file));
      if (accepted.length === 0) {
        return;
      }

      const acceptedBytes = plan.acceptedBytes;
      const batchGeneration = uploadGenerationRef.current;
      const batchNames = accepted.map((file) => file.name);
      reservedFilesRef.current += accepted.length;
      reservedBytesRef.current += acceptedBytes;
      activeBatchesRef.current += 1;

      setUploadQueue((prev) => [...prev, ...batchNames]);
      try {
        const results = await Promise.all(
          accepted.map(async (file) => ({
            attachment: await uploadFile(file),
            file,
          }))
        );
        // BUG-22 : si le modèle a été changé ou l'envoi déjà effectué entre-temps,
        // ignorer ce lot périmé au lieu de ré-injecter les fichiers.
        if (batchGeneration !== uploadGenerationRef.current) {
          return;
        }
        const successfullyUploaded = results.flatMap(({ attachment, file }) => {
          if (!attachment) {
            return [];
          }
          uploadedFileSizesRef.current.set(attachment.url, file.size);
          uploadedBytesRef.current += file.size;
          committedFilesRef.current += 1;
          return [attachment];
        });

        if (successfullyUploaded.length > 0) {
          setAttachments((currentAttachments) => [
            ...currentAttachments,
            ...successfullyUploaded,
          ]);
        }
      } catch {
        if (batchGeneration === uploadGenerationRef.current) {
          toast.error("Échec lors du téléversement des fichiers");
        }
      } finally {
        if (batchGeneration === uploadGenerationRef.current) {
          reservedFilesRef.current = Math.max(
            0,
            reservedFilesRef.current - accepted.length
          );
          reservedBytesRef.current = Math.max(
            0,
            reservedBytesRef.current - acceptedBytes
          );
          activeBatchesRef.current = Math.max(0, activeBatchesRef.current - 1);
          setUploadQueue((prev) => {
            if (activeBatchesRef.current === 0) return [];
            const remaining = [...prev];
            for (const name of batchNames) {
              const idx = remaining.indexOf(name);
              if (idx !== -1) remaining.splice(idx, 1);
            }
            return remaining;
          });
        }
      }
    },
    [setAttachments, uploadFile]
  );

  const handleFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      if (!hasVisionSupport && hasStrictCaps) {
        toast.error(
          "Ce modèle ne prend pas en charge l'importation de fichiers."
        );
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
        return;
      }

      const files = Array.from(event.target.files || []);
      try {
        await uploadFiles(files);
      } finally {
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }
    },
    [hasStrictCaps, hasVisionSupport, uploadFiles]
  );

  const handleCloudAttachments = useCallback(
    (newAttachments: Attachment[]) => {
      if (!hasVisionSupport && hasStrictCaps) {
        toast.error(
          "Ce modèle ne prend pas en charge l'importation de fichiers."
        );
        return;
      }

      const plan = planAttachmentBatch(
        newAttachments.map((attachment) => ({
          size: typeof attachment.size === "number" ? attachment.size : 0,
        })),
        {
          maxBytes: MAX_TOTAL_SIZE_BYTES,
          maxFiles: MAX_FILES_PER_MESSAGE,
          reservedBytes: reservedBytesRef.current,
          reservedFiles: reservedFilesRef.current,
          usedBytes: uploadedBytesRef.current,
          usedFiles: committedFilesRef.current,
        }
      );
      const accepted = plan.acceptedIndexes
        .map((index) => newAttachments[index])
        .filter((attachment): attachment is Attachment => Boolean(attachment));

      if (plan.rejectedBySlots > 0) {
        toast.error(
          `Maximum ${MAX_FILES_PER_MESSAGE} fichiers par message. ${
            plan.rejectedBySlots
          } fichier(s) ignoré(s).`
        );
      }
      if (plan.rejectedByBytes > 0) {
        toast.error(
          `${plan.rejectedByBytes} fichier(s) Cloud dépassent la limite de 50 Mo par message.`
        );
      }
      if (accepted.length === 0) {
        return;
      }

      for (const attachment of accepted) {
        if (typeof attachment.size === "number") {
          uploadedFileSizesRef.current.set(attachment.url, attachment.size);
        }
      }
      uploadedBytesRef.current += plan.acceptedBytes;
      committedFilesRef.current += accepted.length;
      setAttachments((curr) => [...curr, ...accepted]);
    },
    [hasStrictCaps, hasVisionSupport, setAttachments]
  );

  const handlePaste = useCallback(
    async (event: ClipboardEvent) => {
      if (!hasVisionSupport && hasStrictCaps) {
        const itemsCheck = event.clipboardData?.items;
        if (itemsCheck) {
          const hasImages = Array.from(itemsCheck).some((i) =>
            i.type.startsWith("image/")
          );
          if (hasImages) {
            event.preventDefault();
            toast.error(
              "Ce modèle ne prend pas en charge les images. Changez de modèle pour coller des fichiers."
            );
            return;
          }
        }
        return;
      }
      const items = event.clipboardData?.items;
      if (!items) return;

      const imageItems = Array.from(items).filter((item) =>
        item.type.startsWith("image/")
      );
      if (imageItems.length === 0) return;

      event.preventDefault();
      const imageFiles = imageItems
        .map((item) => item.getAsFile())
        .filter((file): file is File => file !== null);
      await uploadFiles(imageFiles);
    },
    [hasStrictCaps, hasVisionSupport, uploadFiles]
  );

  useEffect(() => {
    const textarea = textareaRef?.current;
    if (!textarea) return;

    const onPaste = (e: ClipboardEvent) => handlePaste(e);
    textarea.addEventListener("paste", onPaste);
    return () => {
      textarea.removeEventListener("paste", onPaste);
    };
  }, [handlePaste, textareaRef]);

  const removeAttachment = useCallback(
    (indexToRemove: number) => {
      const removed = attachments[indexToRemove];
      if (removed) {
        const size = uploadedFileSizesRef.current.get(removed.url);
        if (typeof size === "number") {
          uploadedBytesRef.current = Math.max(
            0,
            uploadedBytesRef.current - size
          );
          uploadedFileSizesRef.current.delete(removed.url);
        }
        committedFilesRef.current = Math.max(0, committedFilesRef.current - 1);
      }
      setAttachments((current) =>
        current.filter((_, i) => i !== indexToRemove)
      );
    },
    [attachments, setAttachments]
  );

  // Retrait explicite d'un échec d'envoi : seul l'utilisateur décide de
  // masquer un fichier dont l'envoi a échoué.
  const dismissUploadFailure = useCallback((name: string) => {
    setUploadFailures((current) =>
      current.filter((entry) => entry.name !== name)
    );
  }, []);

  const resetUploadedBytes = useCallback(() => {
    uploadGenerationRef.current += 1;
    activeBatchesRef.current = 0;
    uploadedBytesRef.current = 0;
    uploadedFileSizesRef.current.clear();
    committedFilesRef.current = 0;
    reservedFilesRef.current = 0;
    reservedBytesRef.current = 0;
    setUploadQueue([]);
  }, []);

  return {
    dismissUploadFailure,
    fileInputRef,
    handleCloudAttachments,
    handleFileChange,
    removeAttachment,
    resetUploadedBytes,
    uploadFailures,
    uploadQueue,
  };
}
