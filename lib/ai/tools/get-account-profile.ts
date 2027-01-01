import { tool } from "ai";
import { z } from "zod";
import type { MaiUser } from "@/lib/auth/session";

/**
 * Outil natif de lecture des informations publiques sûres du profil mAI.
 * Ne retourne jamais de mot de passe, hachage, jeton ni secret.
 */

function maskPhone(raw: string | null | undefined): string | null {
  if (!raw?.trim()) {
    return null;
  }
  const clean = raw.trim();
  if (clean.length <= 4) {
    return "••••";
  }
  return `${"•".repeat(Math.max(2, clean.length - 4))}${clean.slice(-4)}`;
}

export function getAccountProfileTool({
  maiUser,
}: {
  maiUser: Pick<MaiUser, "avatarUrl" | "phone" | "tier" | "username">;
}) {
  return tool({
    description:
      "Consulte les informations sûres du compte mAI de l'utilisateur connecté : nom de profil / nom d'utilisateur, présence d'une photo de profil, forfait actuel et numéro de téléphone masqué. Utilise-le quand l'utilisateur demande quel est son pseudo, son forfait ou son profil.",
    execute: async () => ({
      hasAvatar: Boolean(maiUser.avatarUrl?.trim()),
      phoneMasked: maskPhone(maiUser.phone),
      tier: maiUser.tier || "free",
      username: maiUser.username,
    }),
    inputSchema: z.object({}),
  });
}
