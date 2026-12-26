import {
  labelForMood,
  MUSIC_MOODS,
  type MusicMixDTO,
  type MusicTrackDTO,
} from "./types";

/**
 * Moteur pur de génération de Mix automatiques pour mAI Music.
 *
 * Aucun appel réseau ni base : prend le catalogue publié + signaux d'écoute de
 * l'utilisateur (favoris, historique) et compose des sélections cohérentes par
 * habitudes, découvertes, ambiance ou proximité musicale (genre/mood/BPM/tags).
 */

export function scoreTrackSimilarity(
  seed: MusicTrackDTO,
  candidate: MusicTrackDTO
): number {
  if (seed.id === candidate.id) {
    return -1;
  }
  let score = 0;
  if (seed.genre.toLowerCase() === candidate.genre.toLowerCase()) {
    score += 4;
  }
  if (seed.mood.toLowerCase() === candidate.mood.toLowerCase()) {
    score += 5;
  }
  if (seed.artist.toLowerCase() === candidate.artist.toLowerCase()) {
    score += 2;
  }
  if (
    seed.bpm !== null &&
    candidate.bpm !== null &&
    Number.isFinite(seed.bpm) &&
    Number.isFinite(candidate.bpm)
  ) {
    const diff = Math.abs(seed.bpm - candidate.bpm);
    if (diff <= 10) score += 3;
    else if (diff <= 20) score += 1.5;
  }
  const seedTags = new Set(seed.tags.map((t) => t.toLowerCase()));
  for (const tag of candidate.tags) {
    if (seedTags.has(tag.toLowerCase())) {
      score += 1.5;
    }
  }
  return score;
}

export function buildSimilarTrackMix(
  seed: MusicTrackDTO,
  catalog: readonly MusicTrackDTO[],
  limit = 12
): MusicMixDTO {
  const ranked = catalog
    .filter((t) => t.id !== seed.id)
    .map((track) => ({ score: scoreTrackSimilarity(seed, track), track }))
    .sort((a, b) => b.score - a.score || b.track.playCount - a.track.playCount)
    .slice(0, Math.max(1, limit - 1))
    .map((entry) => entry.track);

  return {
    genre: seed.genre,
    id: `similar:${seed.id}`,
    kind: "similar",
    mood: seed.mood,
    subtitle: `Inspiré par « ${seed.title} » · ${seed.genre}`,
    title: `Radio · ${seed.title}`,
    tracks: [seed, ...ranked],
  };
}

export function buildAutomaticMixes(params: {
  catalog: readonly MusicTrackDTO[];
  favoriteTrackIds: ReadonlySet<string>;
  playCountByTrackId: ReadonlyMap<string, number>;
  maxTracksPerMix?: number;
}): MusicMixDTO[] {
  const { catalog, favoriteTrackIds, playCountByTrackId } = params;
  const maxTracks = params.maxTracksPerMix ?? 15;
  if (catalog.length === 0) {
    return [];
  }

  const mixes: MusicMixDTO[] = [];

  // 1. Mix « En boucle » : favoris + titres les plus réécoutés par l'utilisateur
  const onRepeatTracks = [...catalog]
    .filter(
      (t) =>
        favoriteTrackIds.has(t.id) || (playCountByTrackId.get(t.id) ?? 0) > 0
    )
    .sort((a, b) => {
      const scoreA =
        (favoriteTrackIds.has(a.id) ? 5 : 0) +
        (playCountByTrackId.get(a.id) ?? 0) * 2;
      const scoreB =
        (favoriteTrackIds.has(b.id) ? 5 : 0) +
        (playCountByTrackId.get(b.id) ?? 0) * 2;
      return scoreB - scoreA || b.playCount - a.playCount;
    })
    .slice(0, maxTracks);

  if (onRepeatTracks.length > 0) {
    mixes.push({
      id: "auto:on-repeat",
      kind: "on_repeat",
      subtitle: "Vos titres favoris et les morceaux que vous écoutez le plus",
      title: "En boucle",
      tracks: onRepeatTracks,
    });
  }

  // 2. Mix « Découverte mAI » : titres peu ou jamais écoutés par l'utilisateur
  const discoveryTracks = [...catalog]
    .sort((a, b) => {
      const seenA = playCountByTrackId.get(a.id) ?? 0;
      const seenB = playCountByTrackId.get(b.id) ?? 0;
      if (seenA !== seenB) return seenA - seenB;
      return (
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() ||
        b.playCount - a.playCount
      );
    })
    .slice(0, maxTracks);

  if (discoveryTracks.length > 0) {
    mixes.push({
      id: "auto:discovery",
      kind: "discovery",
      subtitle: "Nouvelles créations mAI à explorer selon vos écoutes",
      title: "Mix Découverte",
      tracks: discoveryTracks,
    });
  }

  // 3. Mix par ambiance (moods peuplés dans le catalogue)
  for (const moodDef of MUSIC_MOODS) {
    const matching = catalog
      .filter((t) => t.mood.toLowerCase() === moodDef.id)
      .sort((a, b) => b.playCount - a.playCount)
      .slice(0, maxTracks);
    if (matching.length > 0) {
      mixes.push({
        id: `mood:${moodDef.id}`,
        kind: "mood",
        mood: moodDef.id,
        subtitle: `${matching.length} titre${matching.length > 1 ? "s" : ""} · Ambiance ${labelForMood(moodDef.id)}`,
        title: `Mix ${moodDef.label}`,
        tracks: matching,
      });
    }
  }

  return mixes;
}
