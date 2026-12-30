/**
 * Politique pure (sans `node:fs` ni `node:path`) de confinement des chemins,
 * denylist des dossiers sensibles (CLI-D28), fichiers cachés (CLI-D29) et
 * protection des fichiers `.env` (CLI-D30).
 *
 * Ce module est volontairement exempt de tout import système de fichiers afin
 * que les routes API Next.js (exécutées en serverless dans le Cloud) ne
 * déclenchent jamais le traçage complet du dépôt par le bundler (`path.resolve`
 * / `fs.realpathSync`). La canonicalisation physique des liens symboliques reste
 * assurée localement par `lib/code/path-policy.ts`.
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

const WINDOWS_DRIVE_PREFIX_RE = /^([A-Za-z]:)(\/|$)/;
const WINDOWS_DRIVE_ROOT_RE = /^[A-Za-z]:\/$/;

export function normalizePosixLikePath(rawPath: string): string {
  return rawPath.replaceAll("\\", "/").replaceAll(/\/+/g, "/");
}

function collapseSegments(segments: string[], preserveLeadingDotDot: boolean) {
  const stack: string[] = [];
  for (const segment of segments) {
    if (!segment || segment === ".") {
      continue;
    }
    if (segment === "..") {
      if (stack.length > 0 && stack.at(-1) !== "..") {
        stack.pop();
      } else if (preserveLeadingDotDot) {
        stack.push("..");
      }
      continue;
    }
    stack.push(segment);
  }
  return stack;
}

/**
 * Normalise lexicalement un chemin POSIX ou Windows sans toucher au système
 * de fichiers hôte (résout `.`, `..`, antislashs et doublons de `/`).
 */
export function normalizeLexicalPath(rawPath: string): string {
  const normalized = normalizePosixLikePath(rawPath.trim());
  if (!normalized) {
    return "";
  }

  const winMatch = WINDOWS_DRIVE_PREFIX_RE.exec(normalized);
  if (winMatch?.[1]) {
    const driveRoot = `${winMatch[1].toUpperCase()}/`;
    const rest = normalized.slice(winMatch[1].length);
    const stack = collapseSegments(rest.split("/"), false);
    return `${driveRoot}${stack.join("/")}`;
  }

  if (normalized.startsWith("/")) {
    const stack = collapseSegments(normalized.split("/"), false);
    return `/${stack.join("/")}`;
  }

  const stack = collapseSegments(normalized.split("/"), true);
  return stack.join("/");
}

export function isAbsoluteLexicalPath(normalizedPath: string): boolean {
  return (
    normalizedPath.startsWith("/") ||
    WINDOWS_DRIVE_PREFIX_RE.test(normalizedPath)
  );
}

function isFilesystemRootLexical(normalizedPath: string): boolean {
  return normalizedPath === "/" || WINDOWS_DRIVE_ROOT_RE.test(normalizedPath);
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
  const trimmed = normalizePosixLikePath(filePath).replace(/\/+$/, "");
  const slashIndex = trimmed.lastIndexOf("/");
  const base = (
    slashIndex === -1 ? trimmed : trimmed.slice(slashIndex + 1)
  ).toLowerCase();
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
 * Valide un chemin relatif de fichier demandé dans l'explorateur Web distant
 * (CLI-D28 / CLI-D29 / CLI-D30).
 *
 * Particularité importante : les fichiers `.env` / `.env.*` (hors dossiers
 * parents cachés) sont routés vers l'endpoint `env-names` afin d'exposer
 * uniquement les noms de variables sans valeur. L'ordre des contrôles évite
 * qu'un `.env` soit rejeté à tort comme fichier caché avant ce routage.
 */
export function validateExplorerRelativeFile(
  relativeFile: string
):
  | { allowed: true; envProtected: boolean }
  | { allowed: false; reason: string } {
  const trimmed = relativeFile.trim();
  if (!trimmed || trimmed.includes("\0")) {
    return { allowed: false, reason: "Chemin de fichier invalide." };
  }
  const normalized = normalizePosixLikePath(trimmed);
  if (
    normalized.startsWith("/") ||
    WINDOWS_DRIVE_PREFIX_RE.test(normalized) ||
    normalized.split("/").some((segment) => segment === "..")
  ) {
    return {
      allowed: false,
      reason:
        "Accès refusé : les traversées de chemin ne sont pas autorisées dans l'explorateur Web.",
    };
  }

  const sensitive = isSensitiveBlockedPath(normalized);
  if (sensitive.blocked) {
    return {
      allowed: false,
      reason:
        sensitive.reason ??
        "Ce fichier est interdit par la politique de sécurité.",
    };
  }

  if (isSecretEnvFile(normalized)) {
    const segments = normalized.split("/").filter(Boolean);
    const parentSegments = segments.slice(0, -1);
    if (
      parentSegments.some(
        (segment) =>
          segment.startsWith(".") && segment !== "." && segment !== ".."
      )
    ) {
      return {
        allowed: false,
        reason:
          "Accès refusé : les fichiers situés dans des dossiers cachés ne sont pas autorisés dans l'explorateur Web.",
      };
    }
    return { allowed: true, envProtected: true };
  }

  if (hasHiddenPathSegment(normalized)) {
    return {
      allowed: false,
      reason:
        "Accès refusé : les fichiers et dossiers cachés ne sont pas autorisés dans l'explorateur Web.",
    };
  }

  return { allowed: true, envProtected: false };
}

/**
 * Vérification lexicale côté serveur Cloud (sans `node:fs`) qu'une cible
 * absolue reste dans une racine autorisée et hors denylist sensible.
 * L'appareil local revalide systématiquement les liens symboliques via
 * `isPathConfinedToRoots` (`lib/code/path-policy.ts`).
 */
export function isPathConfinedToRootsLexical(params: {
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

  const canonicalTarget = normalizeLexicalPath(params.targetPath);
  if (!isAbsoluteLexicalPath(canonicalTarget)) {
    return {
      allowed: false,
      canonicalTarget,
      reason: "Le chemin cible doit être absolu.",
    };
  }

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
    const canonicalRoot = normalizeLexicalPath(root);
    if (!isAbsoluteLexicalPath(canonicalRoot)) {
      continue;
    }
    const rootSensitive = isSensitiveBlockedPath(canonicalRoot);
    if (rootSensitive.blocked) {
      continue;
    }
    const isSame = canonicalTarget === canonicalRoot;
    const prefix = canonicalRoot.endsWith("/")
      ? canonicalRoot
      : `${canonicalRoot}/`;
    const isInside = canonicalTarget.startsWith(prefix);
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
 * Validation lexicale côté serveur Cloud d'un candidat de racine autorisée
 * (CLI-D8 / CLI-D28), sans accès au système de fichiers du conteneur.
 */
export function validateApprovedRootCandidateLexical(
  candidatePath: string,
  homeDir?: string
): { valid: boolean; canonicalPath?: string; reason?: string } {
  const trimmed = candidatePath.trim();
  if (!trimmed || trimmed.includes("\0")) {
    return { valid: false, reason: "Chemin de dossier invalide." };
  }

  const canonicalPath = normalizeLexicalPath(trimmed);
  if (!isAbsoluteLexicalPath(canonicalPath)) {
    return {
      reason: "Le dossier autorisé doit être un chemin absolu.",
      valid: false,
    };
  }

  if (isFilesystemRootLexical(canonicalPath)) {
    return {
      reason:
        "Impossible d'autoriser la racine complète du disque. Choisissez un dossier de projets précis.",
      valid: false,
    };
  }

  if (homeDir) {
    const canonicalHome = normalizeLexicalPath(homeDir);
    if (canonicalPath === canonicalHome) {
      return {
        reason:
          "Impossible d'autoriser tout le dossier personnel. Autorisez un sous-dossier dédié à vos projets.",
        valid: false,
      };
    }
  }

  const sensitive = isSensitiveBlockedPath(canonicalPath);
  if (sensitive.blocked) {
    return { reason: sensitive.reason, valid: false };
  }

  return { canonicalPath, valid: true };
}
