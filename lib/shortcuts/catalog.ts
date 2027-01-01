/**
 * Catalogue canonique des raccourcis clavier de la suite mAI.
 *
 * Pur et client-safe : partagé entre le gestionnaire global
 * (`SuiteCommandBarHost`), la barre de commande (`SuiteCommandBar`), la modale
 * d'aide (`ShortcutsHelpDialog`), les infobulles de navigation et les tests
 * unitaires. Une seule source de vérité garantit l'absence de doublon et de
 * conflit avec les raccourcis critiques du navigateur (Ctrl+T, Ctrl+W, Ctrl+R,
 * Ctrl+L, Ctrl+P, Ctrl+F, Ctrl+N…).
 */

export type ShortcutCategory = "edition" | "navigation" | "search";

export type ShortcutAction =
  | { href: string; kind: "navigate" }
  | { kind: "open_command_bar" }
  | { kind: "open_help" }
  | { kind: "contextual" };

export interface ShortcutDefinition {
  action: ShortcutAction;
  /** Autorisé même quand le focus est dans un champ texte (ex. Ctrl+K, Ctrl+/). */
  allowInEditable: boolean;
  category: ShortcutCategory;
  description: string;
  id: string;
  /** Touche normalisée en minuscule (ex. "k", "p", ",", "/"). */
  key: string;
  label: string;
  /** Exige Ctrl (Windows/Linux) ou ⌘ (macOS). */
  mod: true;
  /** Exige Shift en complément de Ctrl/⌘ pour éviter les conflits navigateur. */
  shift?: boolean;
}

export const SHORTCUT_CATEGORY_LABELS: Record<ShortcutCategory, string> = {
  edition: "Édition & Interface",
  navigation: "Navigation rapide",
  search: "Commande & Aide",
};

export const SHORTCUT_CATALOG: readonly ShortcutDefinition[] = [
  // Commande & Aide
  {
    action: { kind: "open_command_bar" },
    allowInEditable: true,
    category: "search",
    description:
      "Ouvrir la barre de commande universelle et rechercher dans le compte",
    id: "command-bar",
    key: "k",
    label: "Barre de commande",
    mod: true,
  },
  {
    action: { kind: "open_help" },
    allowInEditable: false,
    category: "search",
    description: "Afficher la liste de tous les raccourcis clavier",
    id: "shortcuts-help",
    key: "/",
    label: "Aide des raccourcis",
    mod: true,
  },

  // Navigation rapide (Ctrl/⌘ + Shift + lettre pour éviter les conflits navigateur)
  {
    action: { href: "/", kind: "navigate" },
    allowInEditable: false,
    category: "navigation",
    description: "Démarrer une nouvelle discussion dans mAI",
    id: "nav-new-chat",
    key: "n",
    label: "Nouvelle discussion",
    mod: true,
    shift: true,
  },
  {
    action: { href: "/projects", kind: "navigate" },
    allowInEditable: false,
    category: "navigation",
    description: "Accéder aux Projets, dossiers partagés et Pages",
    id: "nav-projects",
    key: "p",
    label: "Projets & Pages",
    mod: true,
    shift: true,
  },
  {
    action: { href: "/projects?tab=pages&newPage=1", kind: "navigate" },
    allowInEditable: false,
    category: "navigation",
    description: "Créer rapidement une nouvelle Page Markdown",
    id: "nav-new-page",
    key: "g",
    label: "Nouvelle Page",
    mod: true,
    shift: true,
  },
  {
    action: { href: "/library", kind: "navigate" },
    allowInEditable: false,
    category: "navigation",
    description: "Ouvrir la Bibliothèque de fichiers, images et audios",
    id: "nav-library",
    key: "l",
    label: "Bibliothèque",
    mod: true,
    shift: true,
  },
  {
    action: { href: "/planning", kind: "navigate" },
    allowInEditable: false,
    category: "navigation",
    description: "Gérer les tâches et envois planifiés",
    id: "nav-planning",
    key: "a",
    label: "Planification",
    mod: true,
    shift: true,
  },
  {
    action: { href: "/may", kind: "navigate" },
    allowInEditable: false,
    category: "navigation",
    description: "Ouvrir le fil personnel May",
    id: "nav-may",
    key: "m",
    label: "May",
    mod: true,
    shift: true,
  },
  {
    action: { href: "/search", kind: "navigate" },
    allowInEditable: false,
    category: "navigation",
    description: "Ouvrir le moteur de recherche web mAI Search",
    id: "nav-web-search",
    key: "s",
    label: "mAI Search",
    mod: true,
    shift: true,
  },
  {
    action: { href: "/recherche", kind: "navigate" },
    allowInEditable: false,
    category: "navigation",
    description: "Rechercher dans tout le contenu du compte",
    id: "nav-account-search",
    key: "f",
    label: "Rechercher dans mon compte",
    mod: true,
    shift: true,
  },
  {
    action: { href: "/tools", kind: "navigate" },
    allowInEditable: false,
    category: "navigation",
    description: "Ouvrir le catalogue Outils (Plugins, MCP et Skills)",
    id: "nav-tools",
    key: "t",
    label: "Outils",
    mod: true,
    shift: true,
  },
  {
    action: { href: "/settings", kind: "navigate" },
    allowInEditable: false,
    category: "navigation",
    description: "Ouvrir les paramètres du compte et des notifications",
    id: "nav-settings",
    key: ",",
    label: "Paramètres",
    mod: true,
  },

  // Édition & Interface (gérés par leurs composants respectifs, documentés ici)
  {
    action: { kind: "contextual" },
    allowInEditable: true,
    category: "edition",
    description: "Afficher ou réduire la barre latérale",
    id: "toggle-sidebar",
    key: "b",
    label: "Barre latérale",
    mod: true,
  },
  {
    action: { kind: "contextual" },
    allowInEditable: true,
    category: "edition",
    description: "Enregistrer immédiatement la Page en cours d'édition",
    id: "save-page",
    key: "s",
    label: "Enregistrer la Page",
    mod: true,
  },
] as const;

export const SHORTCUT_BY_ID: ReadonlyMap<string, ShortcutDefinition> = new Map(
  SHORTCUT_CATALOG.map((item) => [item.id, item])
);

export const SHORTCUT_BY_HREF: ReadonlyMap<string, ShortcutDefinition> =
  new Map(
    SHORTCUT_CATALOG.flatMap((item) =>
      item.action.kind === "navigate" ? [[item.action.href, item] as const] : []
    )
  );

/**
 * Détermine si la cible d'un événement clavier est un champ de saisie ou un
 * éditeur riche afin de ne jamais perturber l'écriture utilisateur.
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") {
    return false;
  }
  const el = target as {
    closest?: (selector: string) => unknown;
    isContentEditable?: boolean;
    tagName?: string;
  };
  const tag = el.tagName?.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") {
    return true;
  }
  if (el.isContentEditable) {
    return true;
  }
  if (
    typeof el.closest === "function" &&
    el.closest(
      '[contenteditable="true"], .cm-editor, .ProseMirror, [data-terminal-input="true"]'
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Routes publiques/authentification sur lesquelles les raccourcis de navigation
 * vers l'espace applicatif sont neutralisés (Ctrl+K et Ctrl+/ restent actifs).
 */
export function isAppNavigationShortcutAllowed(pathname: string): boolean {
  if (!pathname) {
    return true;
  }
  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/register") ||
    pathname.startsWith("/site") ||
    pathname.startsWith("/p/")
  ) {
    return false;
  }
  return true;
}

export interface KeyboardEventLike {
  altKey?: boolean;
  ctrlKey?: boolean;
  defaultPrevented?: boolean;
  key: string;
  metaKey?: boolean;
  shiftKey?: boolean;
  target?: EventTarget | null;
}

/**
 * Résout un raccourci global actif (hors raccourcis contextuels gérés par
 * leurs propres composants comme `Ctrl+B` ou `Ctrl+S`).
 */
export function matchGlobalShortcut(
  event: KeyboardEventLike,
  pathname = "/"
): ShortcutDefinition | null {
  if (event.defaultPrevented || event.altKey) {
    return null;
  }
  const hasMod = Boolean(event.ctrlKey || event.metaKey);
  if (!hasMod) {
    return null;
  }

  const normalizedKey = event.key.toLowerCase();
  const hasShift = Boolean(event.shiftKey);
  const editable = isEditableTarget(event.target ?? null);
  const canNavigate = isAppNavigationShortcutAllowed(pathname);

  for (const shortcut of SHORTCUT_CATALOG) {
    if (shortcut.action.kind === "contextual") {
      continue;
    }
    const expectsShift = Boolean(shortcut.shift);
    // Sur clavier AZERTY, `/` nécessite Shift (`Shift+:`). On accepte donc
    // `Ctrl+/` avec ou sans `shiftKey` dès lors que `event.key === "/"`.
    const shiftMatches =
      shortcut.key === "/" ? true : hasShift === expectsShift;
    if (!shiftMatches || normalizedKey !== shortcut.key) {
      continue;
    }
    if (editable && !shortcut.allowInEditable) {
      return null;
    }
    if (shortcut.action.kind === "navigate" && !canNavigate) {
      return null;
    }
    return shortcut;
  }

  return null;
}

/**
 * Formate un raccourci en libellé lisible selon la plateforme.
 */
export function formatShortcutKeys(
  shortcut: Pick<ShortcutDefinition, "key" | "shift">,
  isApple = false
): string {
  const keyLabel =
    shortcut.key === ","
      ? ","
      : shortcut.key === "/"
        ? "/"
        : shortcut.key.toUpperCase();
  if (isApple) {
    return shortcut.shift ? `⌘⇧${keyLabel}` : `⌘${keyLabel}`;
  }
  return shortcut.shift ? `Ctrl+Shift+${keyLabel}` : `Ctrl+${keyLabel}`;
}
