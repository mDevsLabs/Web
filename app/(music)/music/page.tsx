import { MusicHomeClient } from "@/components/music/music-home-client";
import { requireUser } from "@/lib/auth/require-user";
import { getMusicHomeData } from "@/lib/music/queries";

/**
 * Page d'accueil mAI Music : précharge le catalogue et les playlists côté
 * serveur (SSR) pour un rendu immédiat sans temps mort ni double aller-retour.
 */
export default async function MusicHomePage() {
  const session = await requireUser();
  const initialData = session
    ? await getMusicHomeData(session.userId).catch(() => undefined)
    : undefined;

  return <MusicHomeClient initialData={initialData} />;
}
