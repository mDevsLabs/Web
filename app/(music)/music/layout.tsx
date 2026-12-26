import { redirect } from "next/navigation";
import { connection } from "next/server";
import { type ReactNode, Suspense } from "react";
import { MusicShell } from "@/components/music/music-shell";
import { requireUser } from "@/lib/auth/require-user";
import { EconomyProvider } from "@/lib/resources/economy";

export const metadata = {
  description:
    "Écoutez les musiques conçues par mAI, créez vos playlists, mix et partages en parallèle de mAI.",
  icons: {
    icon: "/music.png",
  },
  title: "Music | mAI",
};

async function MusicGate({ children }: { children: ReactNode }) {
  await connection();
  const session = await requireUser();
  if (!session) {
    redirect("/site?connexion=1&redirectUrl=/music");
  }
  return (
    <EconomyProvider>
      <MusicShell>{children}</MusicShell>
    </EconomyProvider>
  );
}

export default function MusicLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <MusicGate>{children}</MusicGate>
    </Suspense>
  );
}
