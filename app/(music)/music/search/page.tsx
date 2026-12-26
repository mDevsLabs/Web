import { Suspense } from "react";
import { MusicSearchClient } from "@/components/music/music-search-client";

export default async function MusicSearchPage() {
  return (
    <Suspense fallback={null}>
      <MusicSearchClient />
    </Suspense>
  );
}
