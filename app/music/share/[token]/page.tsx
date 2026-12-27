import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { MusicShareClient } from "@/components/music/music-share-client";
import { getSharedPlaylistByToken } from "@/lib/music/queries";

function MusicShareFallback() {
  return (
    <main
      aria-label="Chargement de la playlist partagée"
      className="mx-auto max-w-4xl space-y-6 px-4 py-8 pb-28"
      role="status"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="h-7 w-28 animate-pulse rounded-lg bg-muted" />
        <div className="h-8 w-36 animate-pulse rounded-md bg-muted" />
      </div>
      <section className="surface-card flex flex-col gap-5 sm:flex-row sm:items-center">
        <div className="size-32 shrink-0 animate-pulse rounded-2xl bg-muted sm:size-40" />
        <div className="min-w-0 flex-1 space-y-3">
          <div className="h-5 w-40 animate-pulse rounded-full bg-muted" />
          <div className="h-8 w-2/3 animate-pulse rounded-lg bg-muted" />
          <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
          <div className="flex flex-wrap gap-2 pt-1">
            <div className="h-8 w-24 animate-pulse rounded-md bg-muted" />
            <div className="h-8 w-24 animate-pulse rounded-md bg-muted" />
            <div className="h-8 w-44 animate-pulse rounded-md bg-muted" />
          </div>
        </div>
      </section>
      <section className="surface-card space-y-2 p-4">
        <div className="h-12 w-full animate-pulse rounded-lg bg-muted" />
        <div className="h-12 w-full animate-pulse rounded-lg bg-muted" />
        <div className="h-12 w-full animate-pulse rounded-lg bg-muted" />
      </section>
    </main>
  );
}

/**
 * Contenu dynamique de `/music/share/[token]` isolé sous `<Suspense>` afin de
 * préserver la coquille statique requise par `cacheComponents: true` (Next 16).
 */
async function MusicShareContent({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  await connection();
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
    notFound();
  }
  const playlist = await getSharedPlaylistByToken(token);
  if (!playlist) {
    notFound();
  }
  return <MusicShareClient playlist={playlist} shareToken={token} />;
}

export default async function MusicSharePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  return (
    <Suspense fallback={<MusicShareFallback />}>
      <MusicShareContent params={params} />
    </Suspense>
  );
}
