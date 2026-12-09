/**
 * Refus statique des expressions régulières à backtracking catastrophique.
 *
 * Pourquoi ce module existe : `new RegExp(pattern)` acceptait n'importe quel
 * motif utilisateur, puis l'exécutait sur 64 Ko de texte dans le fil principal.
 * Un motif comme `(a+)+$` figeait l'event loop du serveur (ReDoS) — aucun délai
 * ne peut interrompre un `exec` en cours, la seule barrière possible est donc
 * AVANT la compilation.
 *
 * Ce que la garde refuse :
 *  • un quantificateur non borné (`*`, `+`, `{n,}`) appliqué à un groupe qui
 *    contient lui-même un quantificateur — c'est la forme canonique `(a+)+` ;
 *  • les références arrière (`\1`…`\9`), dont le coût n'est pas analysable
 *    statiquement et qui reproduisent la même explosion.
 *
 * Limite assumée : un groupe quantifié à alternatives de longueurs différentes
 * (`(a|aa)+`) reste accepté — il est courant et légitime (`(foo|bar)+`), et le
 * distinguer du cas sûr demanderait une analyse d'équivalence. Le plafond de
 * 400 caractères du motif et de 64 Ko du texte borne le reste.
 */

export const REGEX_PATTERN_MAX_LENGTH = 400;

export type RegexSafetyVerdict =
  | { ok: true }
  | { ok: false; reason: string };

function reject(reason: string): RegexSafetyVerdict {
  return { ok: false, reason };
}

/** Index du `)` qui ferme le groupe ouvert à `open`, ou -1 si malformé. */
function findMatchingParen(pattern: string, open: number): number {
  let depth = 0;
  let inClass = false;
  for (let index = open; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === "\\") {
      index += 1;
      continue;
    }
    if (inClass) {
      if (char === "]") {
        inClass = false;
      }
      continue;
    }
    if (char === "[") {
      inClass = true;
      continue;
    }
    if (char === "(") {
      depth += 1;
      continue;
    }
    if (char === ")") {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return -1;
}

const UNBOUNDED_QUANTIFIER = /(?:[*+]|\{\d+,\})/;
const QUANTIFIER_AFTER_GROUP = /^\s*(?:[*+]|\{\d+,\})/;

/**
 * Vrai si le groupe `( … )` qui s'ouvre à `open` est suivi d'un quantificateur
 * non borné et contient lui-même un quantificateur : c'est un quantificateur
 * imbriqué, donc exponentiel sur une entrée non appariée.
 */
function hasNestedQuantifier(pattern: string, open: number): boolean {
  const close = findMatchingParen(pattern, open);
  if (close < 0) {
    return false;
  }
  if (!QUANTIFIER_AFTER_GROUP.test(pattern.slice(close + 1))) {
    return false;
  }
  return UNBOUNDED_QUANTIFIER.test(pattern.slice(open + 1, close));
}

export function checkRegexPatternSafety(pattern: string): RegexSafetyVerdict {
  if (pattern.length > REGEX_PATTERN_MAX_LENGTH) {
    return reject(
      `Motif regex trop long (maximum ${REGEX_PATTERN_MAX_LENGTH} caractères).`
    );
  }

  let inClass = false;
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === "\\") {
      const next = pattern[index + 1];
      if (next && /[1-9]/.test(next)) {
        return reject(
          "Références arrière (\\1, \\2…) refusées : leur coût n'est pas analysable."
        );
      }
      index += 1;
      continue;
    }
    if (inClass) {
      if (char === "]") {
        inClass = false;
      }
      continue;
    }
    if (char === "[") {
      inClass = true;
      continue;
    }
    if (char === "(" && hasNestedQuantifier(pattern, index)) {
      return reject(
        "Quantificateur imbriqué refusé (par exemple `(a+)+`) : risque de blocage du serveur."
      );
    }
  }

  return { ok: true };
}
