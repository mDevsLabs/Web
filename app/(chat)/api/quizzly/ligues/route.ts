import { errorResponse } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import {
  assurerSiege,
  cloreLiguesEchues,
  lireCohorte,
} from "@/lib/quizzly/league-store";
import { portraitsPour } from "@/lib/quizzly/portraits";
import { listerArticlesPersonnalises } from "@/lib/quizzly/queries";

export async function GET() {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  try {
    await cloreLiguesEchues();
    await assurerSiege(session.userId);
    const cohorte = await lireCohorte(session.userId);
    if (!cohorte) {
      return errorResponse("database_error", {
        message: "La ligue n'a pas de siège pour cette semaine.",
      });
    }
    const [portraits, customShopItems] = await Promise.all([
      portraitsPour(cohorte.lignes.map((ligne) => ligne.userId)),
      listerArticlesPersonnalises(),
    ]);
    return Response.json(
      {
        clotureAt: cohorte.clotureAt,
        customShopItems,
        league: cohorte.league,
        lignes: cohorte.lignes.map((ligne) => {
          const portrait = portraits.get(ligne.userId);
          return {
            avatarUrl: portrait?.avatarUrl ?? null,
            displayName: portrait?.displayName ?? "Élève",
            equippedBadge: ligne.equippedBadge,
            equippedFrame: ligne.equippedFrame,
            equippedTitle: ligne.equippedTitle,
            me: ligne.userId === session.userId,
            rank: ligne.rank,
            userId: ligne.userId,
            username: portrait?.username ?? "",
            weeklyXp: ligne.weeklyXp,
          };
        }),
        liguePrecedente: cohorte.liguePrecedente,
        ligueSuivante: cohorte.ligueSuivante,
        moi: cohorte.moi,
        shieldActif: cohorte.shieldActif,
        weekKey: cohorte.weekKey,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("GET /api/quizzly/ligues", error);
    return errorResponse("database_error");
  }
}
