import "server-only";
import packageJson from "@/package.json";

const SEMVER_PATTERN =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/**
 * Version applicative lue depuis le package.json racine.
 *
 * Les liens de téléchargement sont construits avec cette valeur : une version
 * illisible ne doit jamais produire une URL silencieusement fausse.
 */
export function getAppVersion(): string {
  const version = packageJson.version;
  if (!SEMVER_PATTERN.test(version)) {
    throw new Error("Version package.json invalide pour les téléchargements.");
  }
  return version;
}
