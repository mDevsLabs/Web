import fs from "node:fs";
import path from "node:path";
import { isSensitiveBlockedPath } from "@/lib/code/path-policy-pure";

export {
  extractEnvVariableNames,
  hasHiddenPathSegment,
  isAbsoluteLexicalPath,
  isPathConfinedToRootsLexical,
  isSecretEnvFile,
  isSensitiveBlockedPath,
  normalizeLexicalPath,
  normalizePosixLikePath,
  validateApprovedRootCandidateLexical,
} from "@/lib/code/path-policy-pure";

/**
 * Politique locale de confinement des chemins avec résolution physique des
 * liens symboliques (`fs.realpathSync`). À utiliser sur l'appareil local ou en
 * test unitaire ; les routes serveur Next.js importent exclusivement
 * `@/lib/code/path-policy-pure` pour éviter tout traçage de l'arbre complet.
 */

/**
 * Résout canoniquement un chemin (en résolvant les symlinks sur le plus proche
 * ancêtre existant si la cible n'existe pas encore).
 */
export function canonicalizeLocalPath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  try {
    return fs.realpathSync(resolved);
  } catch {
    const parent = path.dirname(resolved);
    if (parent === resolved) {
      return resolved;
    }
    return path.join(canonicalizeLocalPath(parent), path.basename(resolved));
  }
}

/**
 * Vérifie qu'une cible canonicalisée reste strictement à l'intérieur d'au
 * moins une racine autorisée (et ne correspond pas à la denylist sensible).
 */
export function isPathConfinedToRoots(params: {
  targetPath: string;
  approvedRoots: readonly string[];
  allowRootDirectoryItself?: boolean;
}): {
  allowed: boolean;
  canonicalTarget?: string;
  matchedRoot?: string;
  reason?: string;
} {
  if (!params.targetPath || params.targetPath.includes("\0")) {
    return { allowed: false, reason: "Chemin invalide." };
  }

  const canonicalTarget = canonicalizeLocalPath(params.targetPath);
  const sensitive = isSensitiveBlockedPath(canonicalTarget);
  if (sensitive.blocked) {
    return { allowed: false, canonicalTarget, reason: sensitive.reason };
  }

  if (params.approvedRoots.length === 0) {
    return {
      allowed: false,
      canonicalTarget,
      reason:
        "Aucune racine autorisée n'est configurée sur cet appareil. Ajoutez un dossier autorisé avec « mai dossiers ajouter <chemin> ».",
    };
  }

  for (const root of params.approvedRoots) {
    const canonicalRoot = canonicalizeLocalPath(root);
    const rootSensitive = isSensitiveBlockedPath(canonicalRoot);
    if (rootSensitive.blocked) {
      continue;
    }
    const rel = path.relative(canonicalRoot, canonicalTarget);
    const isSame = rel === "";
    const isInside =
      rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
    if (isInside || (isSame && params.allowRootDirectoryItself !== false)) {
      return {
        allowed: true,
        canonicalTarget,
        matchedRoot: canonicalRoot,
      };
    }
  }

  return {
    allowed: false,
    canonicalTarget,
    reason:
      "Accès refusé : le chemin sort des racines autorisées (traversée ou lien symbolique hors périmètre).",
  };
}

/**
 * Valide qu'un chemin peut être déclaré comme racine autorisée (CLI-D8 / CLI-D28).
 * Interdit les racines système (`/` ou `C:\`), la racine home complète et tout
 * dossier de la denylist sensible.
 */
export function validateApprovedRootCandidate(
  candidatePath: string,
  homeDir?: string
): { valid: boolean; canonicalPath?: string; reason?: string } {
  const trimmed = candidatePath.trim();
  if (!trimmed || trimmed.includes("\0")) {
    return { valid: false, reason: "Chemin de dossier invalide." };
  }
  const canonicalPath = canonicalizeLocalPath(trimmed);
  const parsed = path.parse(canonicalPath);
  if (canonicalPath === parsed.root) {
    return {
      valid: false,
      reason:
        "Impossible d'autoriser la racine complète du disque. Choisissez un dossier de projets précis.",
    };
  }
  if (homeDir) {
    const canonicalHome = canonicalizeLocalPath(homeDir);
    if (canonicalPath === canonicalHome) {
      return {
        valid: false,
        reason:
          "Impossible d'autoriser tout le dossier personnel. Autorisez un sous-dossier dédié à vos projets.",
      };
    }
  }
  const sensitive = isSensitiveBlockedPath(canonicalPath);
  if (sensitive.blocked) {
    return { valid: false, reason: sensitive.reason };
  }
  return { valid: true, canonicalPath };
}
