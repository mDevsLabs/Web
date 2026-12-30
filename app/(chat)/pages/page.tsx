import { redirect } from "next/navigation";

/**
 * Les Pages sont désormais unifiées dans l'espace Projets & Pages (`/projects`).
 * Cette route redirige en conservant les paramètres éventuels (`q`, `projectId`)
 * pour ne casser aucun favori ou lien interne existant.
 */
export default async function PagesRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = await searchParams;
  const params = new URLSearchParams();
  params.set("tab", "pages");
  if (typeof resolved.q === "string" && resolved.q.trim()) {
    params.set("q", resolved.q.trim());
  }
  if (typeof resolved.projectId === "string" && resolved.projectId.trim()) {
    params.set("project", resolved.projectId.trim());
  }
  redirect(`/projects?${params.toString()}`);
}
