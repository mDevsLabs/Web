/**
 * Choix de fichier de la mascotte May dans Quizzly.
 *
 * Le GIF n'est demandé que lorsqu'une animation a un spectateur. Le mode
 * économie, l'onglet caché et `prefers-reduced-motion` passent `anime` à
 * false : le navigateur ne décode alors plus une boucle de plusieurs mégaoctets.
 * Le repos utilise l'avatar léger `public/may/avatar-192.webp`.
 */

export const QUIZZY_REPOS = "/may/avatar-192.webp";

const POSES_ANIMEES = new Set([
  "bad",
  "cheer",
  "freeze",
  "good",
  "hearts",
  "meh",
  "perfect",
  "streak",
  "think",
  "zero",
]);

export function sourcesQuizzy(pose: string, anime: boolean): readonly string[] {
  if (!anime || !POSES_ANIMEES.has(pose)) {
    return [QUIZZY_REPOS];
  }
  return [`/quizzly/may-${pose}-2.0.gif`, QUIZZY_REPOS];
}
