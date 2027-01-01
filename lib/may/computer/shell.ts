/**
 * Échappement POSIX strict pour les arguments passés à `sh -lc` / `bash -lc`.
 * Helper partagé par les modules VM (évite la duplication de `shellQuote`).
 */
export function shellQuote(arg: string): string {
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}
