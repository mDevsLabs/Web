// Liens profonds `mai://`.
//
// Deux formes seulement :
//   mai://code
//   mai://cli
//   mai://open?path=/pages/<id>
//
// Le chemin est résolu contre l'origine de l'application et doit rester dans
// une liste blanche de premiers segments. Aucune URL absolue, aucun schéma
// `javascript:`/`file:`, aucun pourcent-encodage ni `..` n'est accepté : un
// lien reçu du système ne doit jamais devenir une navigation arbitraire.

const SEGMENTS_AUTORISES = new Set([
  "",
  "agents",
  "audio",
  "blackline",
  "chat",
  "images",
  "library",
  "may",
  "mcp",
  "pages",
  "planning",
  "projects",
  "quizzly",
  "settings",
  "site",
  "skills",
  "tools",
  "vibe",
]);

export type DeepLink =
  | { kind: "code" }
  | { kind: "cli" }
  | { kind: "route"; path: string }
  | null;

export function parseDeepLink(raw: string): DeepLink {
  let url: URL;
  try {
    url = new URL(String(raw ?? "").trim());
  } catch {
    return null;
  }
  if (url.protocol !== "mai:") {
    return null;
  }
  if (url.hostname === "code" || url.pathname === "//code") {
    // Dans mAI 1.0.0, mai://code ouvre directement le mode Agent (local)
    // intégré dans la fenêtre principale mAI Desktop.
    return { kind: "route", path: "/?mode=agent" };
  }
  if (url.hostname === "cli" || url.pathname === "//cli") {
    return { kind: "cli" };
  }
  if (url.hostname !== "open") {
    return null;
  }
  const rawPath = url.searchParams.get("path");
  if (!rawPath || rawPath.length > 2_048) {
    return null;
  }
  if (
    !rawPath.startsWith("/") ||
    rawPath.startsWith("//") ||
    rawPath.includes("..") ||
    rawPath.includes("%") ||
    /[\u0000-\u001f\u007f\\]/.test(rawPath)
  ) {
    return null;
  }
  let resolved: URL;
  try {
    resolved = new URL(rawPath, "https://mai.invalid");
  } catch {
    return null;
  }
  if (resolved.origin !== "https://mai.invalid") {
    return null;
  }
  const premier = resolved.pathname.split("/")[1] ?? "";
  if (!SEGMENTS_AUTORISES.has(premier)) {
    return null;
  }
  return {
    kind: "route",
    path: `${resolved.pathname}${resolved.search}${resolved.hash}`,
  };
}
