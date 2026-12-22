import fs from "node:fs";
import path from "node:path";

/**
 * Politique stricte de confinement des chemins, denylist des dossiers
 * sensibles (CLI-D28), gestion des fichiers cachés / .gitignore (CLI-D29) et
 * protection absolue des fichiers `.env` (CLI-D30).
 *
 * Aucun secret ni contenu `.env` ne traverse jamais ce module.
 */

const SENSITIVE_DIR_SEGMENTS = new Set([
  ".ssh",
  ".gnupg",
  ".gpg",
  ".aws",
  ".kube",
  ".docker",
  ".password-store",
  ".1password",
  ".bitwarden",
  ".keepass",
  "keychains",
  "keyrings",
  "gnome-keyring",
  "credential manager",
  "credentials",
]);

const SENSITIVE_SUBPATH_PATTERNS: readonly RegExp[] = [
  /(^|\/)\.ssh(\/|$)/i,
  /(^|\/)\.gnupg(\/|$)/i,
  /(^|\/)\.aws(\/|$)/i,
  /(^|\/)\.kube(\/|$)/i,
  /(^|\/)\.config\/google-chrome(\/|$)/i,
  /(^|\/)\.config\/chromium(\/|$)/i,
  /(^|\/)\.config\/bravesoftware(\/|$)/i,
  /(^|\/)\.config\/microsoft-edge(\/|$)/i,
  /(^|\/)\.mozilla\/firefox(\/|$)/i,
  /(^|\/)application support\/google\/chrome(\/|$)/i,
  /(^|\/)application support\/firefox\/profiles(\/|$)/i,
  /(^|\/)application support\/bravesoftware(\/|$)/i,
  /(^|\/)application support\/microsoft edge(\/|$)/i,
  /(^|\/)application support\/1password(\/|$)/i,
  /(^|\/)application support\/bitwarden(\/|$)/i,
  /(^|\/)library\/safari(\/|$)/i,
  /(^|\/)library\/keychains(\/|$)/i,
  /(^|\/)appdata\/(local|roaming)\/google\/chrome\/user data(\/|$)/i,
  /(^|\/)appdata\/(local|roaming)\/mozilla\/firefox\/profiles(\/|$)/i,
  /(^|\/)appdata\/(local|roaming)\/bravesoftware(\/|$)/i,
  /(^|\/)appdata\/(local|roaming)\/microsoft\/edge\/user data(\/|$)/i,
  /(^|\/)appdata\/(local|roaming)\/microsoft\/(credentials|vault|protect)(\/|$)/i,
  /(^|\/)\.local\/share\/keyrings(\/|$)/i,
  /(^|\/)\.local\/share\/mai(\/|$)/i,
  /^\/(etc\/shadow|etc\/gshadow|proc|sys)(\/|$)/i,
];

const SENSITIVE_FILENAMES = new Set([
  ".npmrc",
  ".netrc",
  ".pypirc",
  ".git-credentials",
  ".htpasswd",
  "id_rsa",
  "id_ed25519",
  "id_ecdsa",
  "id_dsa",
  "known_hosts",
  "authorized_keys",
  "session.json",
  "device-key.json",
]);

const SENSITIVE_FILE_EXTENSIONS = new Set([
  ".pem",
  ".key",
  ".p12",
  ".pfx",
  ".kdbx",
  ".jks",
  ".keystore",
]);

const ENV_TEMPLATE_ALLOWLIST = new Set([
  ".env.example",
  ".env.sample",
  ".env.template",
  ".env.dist",
]);

export function normalizePosixLikePath(rawPath: string): string {
  return rawPath.replaceAll("\\", "/").replaceAll(/\/+/g, "/");
}

/**
 * Indique si un chemin désigne un dossier ou fichier de la denylist dure
 * (CLI-D28) : jamais autorisable comme racine, jamais lisible ni navigable à
 * distance, même à l'intérieur d'une racine parente.
 */
export function isSensitiveBlockedPath(targetPath: string): {
  blocked: boolean;
  reason?: string;
} {
  const normalized = normalizePosixLikePath(targetPath.trim());
  if (!normalized || normalized.includes("\0")) {
    return { blocked: true, reason: "Chemin vide ou invalide." };
  }

  for (const pattern of SENSITIVE_SUBPATH_PATTERNS) {
    if (pattern.test(normalized)) {
      return {
        blocked: true,
        reason:
          "Ce chemin appartient à la liste d'interdiction de sécurité (dossiers sensibles système, clés privées ou profils navigateur).",
      };
    }
  }

  const segments = normalized.split("/").filter(Boolean);
  for (const segment of segments) {
    if (SENSITIVE_DIR_SEGMENTS.has(segment.toLowerCase())) {
      return {
        blocked: true,
        reason: `Le dossier sensible « ${segment} » est interdit par la politique de sécurité.`,
      };
    }
  }

  const base = (segments.at(-1) ?? "").toLowerCase();
  if (SENSITIVE_FILENAMES.has(base)) {
    return {
      blocked: true,
      reason: `Le fichier sensible « ${base} » ne peut pas être lu ni synchronisé.`,
    };
  }
  for (const ext of SENSITIVE_FILE_EXTENSIONS) {
    if (base.endsWith(ext)) {
      return {
        blocked: true,
        reason: `Les fichiers de clés ou coffres (${ext}) sont bloqués par sécurité.`,
      };
    }
  }

  return { blocked: false };
}

/**
 * Détecte un fichier `.env` ou secret de projet (CLI-D30).
 * Seuls les modèles sans secrets (`.env.example`, `.env.sample`, `.env.template`)
 * restent lisibles normalement.
 */
export function isSecretEnvFile(filePath: string): boolean {
  const base = path.posix
    .basename(normalizePosixLikePath(filePath))
    .toLowerCase();
  if (!base) {
    return false;
  }
  if (ENV_TEMPLATE_ALLOWLIST.has(base)) {
    return false;
  }
  if (base === ".env" || base.startsWith(".env.")) {
    return true;
  }
  if (
    /\.secrets?(\.|$)/i.test(base) ||
    base === "secrets.json" ||
    base === "secrets.yaml" ||
    base === "secrets.yml"
  ) {
    return true;
  }
  return false;
}

/**
 * Extrait uniquement les noms de variables d'un contenu `.env`, sans jamais
 * retourner ni exposer aucune valeur (CLI-D30).
 */
export function extractEnvVariableNames(content: string): string[] {
  const names = new Set<string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const stripped = line.startsWith("export ") ? line.slice(7).trim() : line;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(stripped);
    if (match?.[1]) {
      names.add(match[1]);
    }
  }
  return [...names].sort();
}

/**
 * Indique si le chemin comporte un segment caché (commençant par `.`).
 * En navigation distante et explorateur Web (CLI-D29), les entrées cachées
 * sont masquées par défaut.
 */
export function hasHiddenPathSegment(relativePath: string): boolean {
  const normalized = normalizePosixLikePath(relativePath);
  return normalized
    .split("/")
    .filter(Boolean)
    .some(
      (segment) =>
        segment.startsWith(".") && segment !== "." && segment !== ".."
    );
}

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
