import { redirect } from "next/navigation";

/**
 * Route héritée `/settings/applications`.
 * Redirige vers l'espace central mAI Tools (`/tools`).
 */
export default function ApplicationsSettingsRedirectPage() {
  redirect("/tools");
}
