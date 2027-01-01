/**
 * Descripteurs client-safe des fournisseurs OAuth d'authentification mAI.
 *
 * Strictement séparé du catalogue des connecteurs plugins : aucun import
 * `server-only`, aucune lecture d'environnement et aucune référence aux secrets
 * ou jetons de connecteurs.
 */

export const AUTH_OAUTH_PROVIDER_IDS = [
  "google",
  "github",
  "discord",
  "notion",
  "vercel",
] as const;

export type AuthOAuthProviderId = (typeof AUTH_OAUTH_PROVIDER_IDS)[number];
export type AuthLoginMethod = "email" | AuthOAuthProviderId;

export type AuthOAuthProviderMeta = {
  id: AuthOAuthProviderId;
  label: string;
  logoPath: string;
  /** `true` pour les marques monochromes rendues par masque CSS + `currentColor`. */
  monochrome: boolean;
};

export const AUTH_OAUTH_PROVIDERS: readonly AuthOAuthProviderMeta[] = [
  {
    id: "google",
    label: "Google",
    logoPath: "/plugins/google.svg",
    monochrome: false,
  },
  {
    id: "github",
    label: "GitHub",
    logoPath: "/plugins/github.svg",
    monochrome: true,
  },
  {
    id: "discord",
    label: "Discord",
    logoPath: "/plugins/discord.svg",
    monochrome: false,
  },
  {
    id: "notion",
    label: "Notion",
    logoPath: "/plugins/notion.svg",
    monochrome: true,
  },
  {
    id: "vercel",
    label: "Vercel",
    logoPath: "/plugins/vercel.svg",
    monochrome: true,
  },
];

const PROVIDERS_BY_ID: ReadonlyMap<string, AuthOAuthProviderMeta> = new Map(
  AUTH_OAUTH_PROVIDERS.map((meta) => [meta.id, meta])
);

export function isAuthOAuthProviderId(
  value: string | null | undefined
): value is AuthOAuthProviderId {
  return typeof value === "string" && PROVIDERS_BY_ID.has(value);
}

export function getAuthOAuthProviderMeta(
  id: AuthOAuthProviderId
): AuthOAuthProviderMeta {
  const meta = PROVIDERS_BY_ID.get(id);
  if (!meta) {
    throw new Error(`Fournisseur OAuth inconnu : ${id}`);
  }
  return meta;
}

/**
 * Codes d'erreur sûrs véhiculés par `?oauthError=<code>`.
 * Aucun message arbitraire issu de la query string n'est jamais affiché.
 */
export const AUTH_OAUTH_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  access_denied: "L'autorisation a été refusée ou annulée.",
  account_blocked: "Ce compte ne peut pas être connecté pour le moment.",
  already_linked_other_user:
    "Ce compte externe est déjà lié à un autre compte mAI.",
  conflict: "Conflit détecté lors de la liaison du compte. Réessayez.",
  email_not_verified:
    "Un compte mAI existe déjà avec cette adresse e-mail, mais ce fournisseur ne certifie pas qu'elle est vérifiée. Connectez-vous par e-mail puis liez ce fournisseur depuis Paramètres → Profil.",
  exchange_failed: "Échec de l'échange d'authentification avec le fournisseur.",
  identity_failed:
    "Impossible de récupérer votre identité vérifiée auprès du fournisseur.",
  invalid_state:
    "La session de connexion OAuth a expiré ou ne correspond pas. Réessayez.",
  missing_email:
    "Ce fournisseur n'a transmis aucune adresse e-mail. Elle est requise pour créer un compte mAI.",
  origin_mismatch:
    "Cette origine n'est pas autorisée pour le retour OAuth. Lancez la connexion depuis le domaine principal.",
  provider_already_linked:
    "Un compte de ce fournisseur est déjà lié à votre profil mAI.",
  provider_unavailable:
    "Ce mode de connexion n'est pas encore configuré sur cette instance.",
  rate_limited:
    "Trop de tentatives de connexion. Veuillez patienter quelques instants.",
  reauth_required:
    "Veuillez confirmer votre mot de passe actuel et/ou votre code 2FA avant de lier ce compte.",
  service_unavailable:
    "Le service d'authentification OAuth est momentanément indisponible.",
  session_mismatch:
    "Votre session active ne correspond plus à la demande de liaison. Recommencez.",
  terms_required:
    "Veuillez accepter les conditions d'utilisation pour continuer.",
  totp_reauth_required:
    "Veuillez saisir votre code de double authentification (2FA) avant de lier ce compte.",
  unknown_provider: "Fournisseur d'authentification inconnu.",
  verify_account_mismatch:
    "Le compte externe utilisé ne correspond pas au compte mAI en cours de vérification.",
  verify_session_expired:
    "Votre session de vérification a expiré. Veuillez recommencer la connexion.",
};

export function resolveAuthOAuthErrorMessage(
  code: string | null | undefined
): string | null {
  if (!code) {
    return null;
  }
  return AUTH_OAUTH_ERROR_MESSAGES[code] ?? null;
}
