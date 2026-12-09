/**
 * Traduction d'un échec d'écriture disque en message lisible.
 *
 * `fs:writeFile` promet `{ ok: false, error }` à ses appelants : un `EACCES`
 * ou un `ENOSPC` ne doit donc jamais remonter comme exception IPC. Le code
 * errno reste exposé (l'appelant peut le distinguer), mais la pile d'appels
 * ne sort pas du processus principal.
 */

const LABELS_PAR_CODE: Record<string, string> = {
  EACCES: "Accès refusé : ce fichier ou son dossier n'autorise pas l'écriture.",
  EBUSY: "Le fichier est utilisé par un autre programme.",
  EDQUOT: "Le quota disque du compte est atteint.",
  EEXIST: "Le fichier existe déjà.",
  EFBIG: "Le fichier dépasserait la taille maximale autorisée.",
  EISDIR: "Le chemin désigne un dossier, pas un fichier.",
  EMFILE: "Trop de fichiers ouverts par l'application.",
  ENAMETOOLONG: "Le chemin du fichier est trop long.",
  ENOENT: "Le dossier de destination n'existe plus.",
  ENOSPC: "Espace disque insuffisant pour enregistrer le fichier.",
  EPERM: "Opération non autorisée sur ce fichier.",
  EROFS: "Le disque est en lecture seule.",
};

export type FsWriteFailure = {
  /** Code errno (`EACCES`, `ENOSPC`, …) quand le système en fournit un. */
  code?: string;
  /** Message français destiné à l'interface, sans pile d'appels. */
  error: string;
};

export function describeFsWriteFailure(error: unknown): FsWriteFailure {
  const errnoCode =
    error && typeof error === "object"
      ? (error as NodeJS.ErrnoException).code
      : undefined;
  const code =
    typeof errnoCode === "string" && errnoCode.trim() ? errnoCode : undefined;
  const label = code ? LABELS_PAR_CODE[code] : undefined;
  if (code && label) {
    return { code, error: `${label} (${code})` };
  }
  const detail = error instanceof Error ? error.message : String(error);
  return {
    ...(code ? { code } : {}),
    error: `Échec de l'enregistrement : ${detail}`,
  };
}
