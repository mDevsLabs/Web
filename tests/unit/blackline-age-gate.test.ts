import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * L'écran de confirmation d'âge de BLACKLINE (16+, PEGI 16) reste PUR.
 *
 * Depuis l'ajout de « Ne plus demander », la confirmation peut être retenue
 * dans le `localStorage` de l'appareil — mais c'est l'HÔTE
 * (`blackline-host.tsx`) qui écrit, et seulement après une acceptation
 * explicite. Le composant, lui, ne doit toujours rien lire ni écrire : c'est
 * ce qui rend son comportement testable et auditable sans navigateur.
 *
 * Ce test lit le SOURCE du composant : c'est la seule façon de vérifier
 * qu'aucune écriture n'a lieu, sans exécuter la page.
 */
describe("confirmation d'âge de Blackline", () => {
  const AGE_GATE = join(process.cwd(), "components/blackline/age-gate.tsx");
  const source = readFileSync(AGE_GATE, "utf8");

  /**
   * Le SOURCE SANS SES COMMENTAIRES NI SES CHAÎNES.
   *
   * Le composant DOCUMENTE ce qu'il ne fait pas (« jamais sur votre compte »,
   * « localStorage » dans l'en-tête) : ces phrases contiennent les jetons que
   * le test interdit. Tester le texte brut confondrait la documentation avec
   * le code exécutable.
   */
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|\s)\/\/[^\n]*/g, " ")
    .replace(/`(?:[^`\\]|\\.)*`/g, "``")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/'(?:[^'\\]|\\.)*'/g, "''");

  it("ne persiste rien : ni stockage, ni cookie, ni requête", () => {
    for (const motif of [
      "localStorage",
      "sessionStorage",
      "document.cookie",
      "indexedDB",
      "fetch(",
      "XMLHttpRequest",
    ]) {
      expect(code, `l'écran d'âge écrit « ${motif} »`).not.toContain(motif);
    }
    // La mémorisation appartient à l'hôte : l'importer ici rouvrirait la porte.
    expect(code).not.toContain("age-confirmation");
  });

  it("affiche le logo officiel PEGI 16", () => {
    expect(source).toContain("/images/blackline/pegi-16.jpg");
    expect(source).toContain('alt="Classification PEGI 16"');
  });

  it("annonce la classification et le comportement par défaut", () => {
    expect(source).toContain("PEGI 16");
    expect(source).toContain("16 ans");
    expect(source).toMatch(/chaque\s+lancement/i);
  });

  it("propose « Ne plus demander », désactivé par défaut", () => {
    expect(source).toContain("Ne plus demander sur cet appareil");
    expect(source).toContain("sur cet appareil");
    expect(source).toContain("useState(false)");
  });

  it("ne ferme pas sur Échap", () => {
    expect(source).toContain("Escape");
  });
});
