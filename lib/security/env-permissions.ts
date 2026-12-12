/**
 * PERMISSIONS DES FICHIERS D'ENVIRONNEMENT.
 *
 * Un `.env` / `.env.local` en `644` est lisible par TOUS les comptes locaux du
 * poste : `DATABASE_URL`, `MCP_ENCRYPTION_KEY`, `CRON_SECRET` et les clés de
 * fournisseurs d'IA y sont en clair. Le mode attendu est `600` (`chmod 600`).
 *
 * La vérification est un AVERTISSEMENT, jamais un refus : un poste Windows ne
 * porte pas de mode POSIX, et `statSync` y renvoie des bits qui ne signifient
 * pas la même chose. Le contrôle ne s'exécute donc que sur POSIX.
 *
 * Ce module est importé par `scripts/dev.mjs` (Node exécute le TypeScript par
 * suppression de types) et par les tests unitaires — une seule implémentation,
 * donc un seul comportement.
 */
import { readdirSync, statSync } from "node:fs";
import path from "node:path";

/** Bits de groupe et d'« autres » : tout ce qui est ouvert au-delà du propriétaire. */
export const GROUP_OTHER_MASK = 0o077;

/** Vrai si le mode POSIX laisse lire/écrire/exécuter à autrui. */
export function isEnvModeInsecure(mode: number): boolean {
  return (mode & GROUP_OTHER_MASK) !== 0;
}

/** Fichiers `.env*` d'un dossier dont le mode est trop ouvert. */
export function findInsecureEnvFiles(dir: string): string[] {
  if (process.platform === "win32") {
    return [];
  }
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !/^\.env(\.|$)/.test(entry.name)) {
      continue;
    }
    const chemin = path.join(dir, entry.name);
    try {
      if (isEnvModeInsecure(statSync(chemin).mode)) {
        found.push(chemin);
      }
    } catch {
      // Un fichier disparu entre le listage et le stat n'est pas un problème.
    }
  }
  return found;
}

/**
 * Journalise un avertissement actionnable pour chaque fichier trop ouvert.
 *
 * N'affiche jamais le contenu : seulement le chemin et la commande de
 * correction, car la sortie peut finir dans un journal partagé.
 */
export function warnOnInsecureEnvFiles(dir: string = process.cwd()): string[] {
  const fichiers = findInsecureEnvFiles(dir);
  for (const fichier of fichiers) {
    console.warn(
      `[env] ${path.basename(fichier)} est lisible par le groupe ou tous les utilisateurs. ` +
        `Corrigez avec : chmod 600 ${fichier}`
    );
  }
  return fichiers;
}
