import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { getPagePublieeParToken } from "@/lib/db/queries/pages";

// Le tag dépend du jeton : révoquer ou renouveler un lien n'invalide que cette
// page publique, jamais les autres partages.
export function pageShareTag(token: string): string {
  return `page-share:${token}`;
}

/**
 * Contenu public d'une page partagée.
 *
 * La lecture est mise en cache une minute : une page partagée peut être lue
 * plusieurs fois sans réveiller Neon à chaque visite. La création, la
 * rotation et la révocation appellent `revalidateTag` avec ce même tag.
 */
export async function getPageSharePublique(token: string) {
  "use cache";
  cacheLife({ expire: 3600, revalidate: 60 });
  cacheTag(pageShareTag(token), "page-shares");
  return getPagePublieeParToken(token);
}
