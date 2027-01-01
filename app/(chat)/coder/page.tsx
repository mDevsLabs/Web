import { redirect } from "next/navigation";

/**
 * Route héritée `/coder` (et son alias `/code`).
 *
 * Dans mAI 1.0.0, mAI Code n'est plus présenté comme une application
 * indépendante : ses capacités locales sont intégrées aux modes Agent et Plan
 * sur mAI Desktop. Toute visite vers `/coder` ou `/code` redirige vers le mode
 * Agent avec l'indicateur `source=code` afin d'afficher un encart explicatif
 * sur le Web.
 */
export default function CoderRedirectPage() {
  redirect("/?mode=agent&source=code");
}
