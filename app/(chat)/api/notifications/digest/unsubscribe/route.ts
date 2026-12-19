import { upsertUserNotificationPrefs } from "@/lib/db/queries/notifications";
import { verifyDigestUnsubscribeToken } from "@/lib/notifications/digest";

/**
 * Désinscription en un clic du digest e-mail opt-in, authentifiée par jeton
 * HMAC-SHA256 signé (accessible depuis un client mail sans cookie de session).
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token")?.trim() || "";
  const userId = verifyDigestUnsubscribeToken(token);

  if (!userId) {
    return new Response(
      "<!doctype html><html lang='fr'><meta charset='utf-8'><title>Lien invalide — mAI</title><body><main style='font-family:Inter,-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;max-width:480px;margin:48px auto;padding:16px;'><h1>Lien de désinscription invalide</h1><p>Ce lien a expiré ou n'est pas valide. Vous pouvez modifier vos préférences dans mAI &rarr; Paramètres &rarr; Notifications.</p></main></body></html>",
      {
        headers: {
          "Cache-Control": "no-store",
          "Content-Type": "text/html; charset=utf-8",
        },
        status: 400,
      }
    );
  }

  await upsertUserNotificationPrefs(userId, { emailDigestFrequency: "off" });

  return new Response(
    "<!doctype html><html lang='fr'><meta charset='utf-8'><title>Désinscription confirmée — mAI</title><body><main style='font-family:Inter,-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;max-width:480px;margin:48px auto;padding:16px;'><h1>Récapitulatif e-mail désactivé</h1><p>Vous ne recevrez plus de récapitulatif de notifications par e-mail. Vous pouvez le réactiver à tout moment dans vos paramètres mAI.</p></main></body></html>",
    {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/html; charset=utf-8",
      },
      status: 200,
    }
  );
}
