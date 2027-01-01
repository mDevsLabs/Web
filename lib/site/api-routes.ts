/**
 * Routes de l'API Site officielles (montées sous /api/site/...).
 * Centralise les chemins pour éviter les divergences entre composants clients
 * et handlers BFF.
 */

export const SITE_API_ROUTES = {
  // Forfait et consommation réelle du compte (agrégés sur Neon par l'hôte).
  accountPlan: "/api/site/v1/plan",
  accountUsage: "/api/site/v1/usage",

  // Commentaires d'articles d'actualité (lecture publique, mutations authentifiées).
  articleComment: (slug: string, commentId: string) =>
    `/api/site/news/${encodeURIComponent(slug)}/comments/${encodeURIComponent(commentId)}`,
  articleComments: (slug: string) =>
    `/api/site/news/${encodeURIComponent(slug)}/comments`,
  articleCommentVote: (slug: string, commentId: string) =>
    `/api/site/news/${encodeURIComponent(slug)}/comments/${encodeURIComponent(commentId)}/vote`,

  // Déconnexion de la session Site (cookie httpOnly).
  authLogout: "/api/site/v1/auth/logout",

  // GitHub BFF
  githubReleasesCatalog: (repo: string) =>
    `/api/site/github/releases?repo=${encodeURIComponent(repo)}&mode=catalog`,

  // Statut des services
  status: "/api/site/v1/status",

  // Support
  supportUpload: "/api/site/support/upload",
} as const;
