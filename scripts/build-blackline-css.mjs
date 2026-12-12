#!/usr/bin/env node
/**
 * ============================================================================
 * RE-ANCRAGE DES FEUILLES CSS BLACKLINE SOUS `.blackline-root`
 * ============================================================================
 *
 * Lit toutes les feuilles produites dans `apps/blackline/dist/assets/*.css`
 * (hors `main-*.css` réservée au mode autonome) et :
 *  1. Ré-ancre `mount-*.css` → `components/blackline/blackline.css` (route critique) ;
 *  2. Ré-ancre chaque feuille différée (téléphone `@mdevs/ui` & session BlackWorld)
 *     → `public/blackline/assets/<nom>.css` (atomiquement) + copies stables
 *       `components/blackline/blackline-phone.css` et `blackline-blackworld.css`.
 */

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import postcss from "postcss";

const RACINE = resolve(import.meta.dirname, "..");
const JEU = resolve(RACINE, "apps/blackline");
const PORTEUR = ".blackline-root";
const PREFIXE_KEYFRAMES = "blackline-";
const SORTIE_BUILD = resolve(JEU, "dist/assets");
const PUBLIC_ASSETS = resolve(RACINE, "public/blackline/assets");
const DIST_FONT = resolve(JEU, "dist/fonts/blackline.woff");
const SORTIE_CRITIQUE = resolve(RACINE, "components/blackline/blackline.css");
const SORTIE_TELEPHONE = resolve(
  RACINE,
  "components/blackline/blackline-phone.css"
);
const SORTIE_BLACKWORLD = resolve(
  RACINE,
  "components/blackline/blackline-blackworld.css"
);

const CLASSES_ETAT = new Set([
  ".left-handed",
  ".no-screen-effects",
  ".portrait-blocked",
  ".reduced-motion",
  ".touch-device",
]);

const EXCEPTIONS = [
  {
    motif: /^::view-transition-(old|new)\(root\)$/,
    raison: "pseudo-élément du document : l'ancrer le rendrait inerte.",
  },
];

const DECLARATIONS_BODY = {};
const AT_RULES_SANS_SELECTEUR = new Set(["keyframes", "font-face", "property"]);
const DOCUMENT = /(?:^|[\s>+~,])(html|body|:root)(?=$|[\s>+~.:[,{])/;

function resolvePublicFontUrl() {
  const manifestPath = resolve(RACINE, "public/blackline/manifest.json");
  if (existsSync(manifestPath)) {
    try {
      const m = JSON.parse(readFileSync(manifestPath, "utf8"));
      const f = Array.isArray(m?.fonts)
        ? m.fonts.find((x) => typeof x === "string" && x.includes("blackline"))
        : null;
      if (f) return f;
    } catch {
      // ignore and fall through to dist hash
    }
  }
  if (existsSync(DIST_FONT)) {
    const hash = createHash("sha256")
      .update(readFileSync(DIST_FONT))
      .digest("hex")
      .slice(0, 8);
    return `/blackline/fonts/blackline-${hash}.woff`;
  }
  return "/blackline/fonts/blackline.woff";
}

function normaliser(selecteur) {
  let sortie = "";
  let espace = false;
  let chaine = null;
  const caracteres = selecteur[Symbol.iterator]();

  for (const c of caracteres) {
    if (chaine) {
      sortie += c;
      if (c === "\\") {
        const echappe = caracteres.next();
        if (!echappe.done) sortie += echappe.value;
      } else if (c === chaine) {
        chaine = null;
      }
      continue;
    }
    if (c === '"' || c === "'") {
      chaine = c;
      sortie += c;
      espace = false;
      continue;
    }
    if (/\s/.test(c)) {
      espace = true;
      continue;
    }
    if (espace && sortie) sortie += " ";
    espace = false;
    sortie += c;
  }

  return sortie;
}

function decouperSelecteurs(liste) {
  const sortie = [];
  let courant = "";
  let profondeur = 0;
  let chaine = null;

  for (let i = 0; i < liste.length; i++) {
    const c = liste[i];
    if (chaine) {
      courant += c;
      if (c === "\\") {
        courant += liste[i + 1] ?? "";
        i++;
      } else if (c === chaine) {
        chaine = null;
      }
      continue;
    }
    if (c === '"' || c === "'") {
      chaine = c;
      courant += c;
      continue;
    }
    if (c === "(" || c === "[") profondeur++;
    if (c === ")" || c === "]") profondeur--;
    if (c === "," && profondeur === 0) {
      sortie.push(courant);
      courant = "";
      continue;
    }
    courant += c;
  }
  sortie.push(courant);

  return sortie.map(normaliser).filter(Boolean);
}

function dejaAncre(selecteur) {
  return new RegExp(`^${PORTEUR}(?![\\w-])`).test(selecteur);
}

function decouperTete(selecteur) {
  let profondeur = 0;
  let chaine = null;

  for (let i = 0; i < selecteur.length; i++) {
    const c = selecteur[i];
    if (chaine) {
      if (c === "\\") i++;
      else if (c === chaine) chaine = null;
      continue;
    }
    if (c === '"' || c === "'") {
      chaine = c;
      continue;
    }
    if (c === "(" || c === "[") {
      profondeur++;
      continue;
    }
    if (c === ")" || c === "]") {
      profondeur--;
      continue;
    }
    if (
      profondeur === 0 &&
      (/\s/.test(c) || c === ">" || c === "+" || c === "~")
    ) {
      return [selecteur.slice(0, i), selecteur.slice(i).trim()];
    }
  }

  return [selecteur, ""];
}

function ancrerTete(tete) {
  if (tete === "html" || tete === "body" || tete === ":root") return PORTEUR;
  if (tete.startsWith("html")) return `${PORTEUR}${tete.slice(4)}`;
  const [classe, ...suite] = tete.split(/(?=[.:#[])/);
  if (CLASSES_ETAT.has(classe)) {
    const reste = suite.join("");
    return `${PORTEUR}${classe}${reste}`;
  }
  if (dejaAncre(tete)) return tete;
  return `${PORTEUR} ${tete}`;
}

function ancrer(selecteur) {
  const s = normaliser(selecteur);
  if (dejaAncre(s)) return s;
  if (EXCEPTIONS.some((e) => e.motif.test(s))) return s;
  const [tete, reste] = decouperTete(s);
  const ancree = ancrerTete(tete);
  return !reste || reste === "body" ? ancree : `${ancree} ${reste}`;
}

function ancrerListe(liste) {
  const ancres = decouperSelecteurs(liste).map(ancrer);
  return [...new Set(ancres)];
}

function dansKeyframes(regle) {
  for (let parent = regle.parent; parent; parent = parent.parent) {
    if (parent.type === "atrule" && AT_RULES_SANS_SELECTEUR.has(parent.name)) {
      return true;
    }
  }
  return false;
}

function echouer(messages) {
  console.error("✗ blackline CSS NON généré — la portée serait incomplète :");
  for (const message of messages) console.error(`  ${message}`);
  process.exit(1);
}

function reancrerCss(sourcePath, policePublique) {
  const racine = postcss.parse(readFileSync(sourcePath, "utf8"), {
    from: sourcePath,
  });
  const echecs = [];
  const renommages = new Map();

  racine.walkAtRules("keyframes", (atRule) => {
    const avant = atRule.params.trim();
    if (avant.startsWith(PREFIXE_KEYFRAMES)) return;
    const apres = `${PREFIXE_KEYFRAMES}${avant}`;
    renommages.set(avant, apres);
    atRule.params = apres;
  });

  if (renommages.size > 0) {
    racine.walkDecls((decl) => {
      for (const [avant, apres] of renommages) {
        const motif = new RegExp(`(^|[\\s,])${avant}(?=[\\s,!]|$)`, "g");
        if (motif.test(decl.value)) {
          decl.value = decl.value.replace(
            motif,
            (_correspondance, prefixe) => `${prefixe}${apres}`
          );
        }
      }
    });
  }

  const rewriteUrls = (decl) => {
    if (decl.prop === "--md-font") {
      // Préfère Inter déjà chargé par Next.js (`--font-sans`), avec repli sur le chunk différé du téléphone.
      decl.value = decl.value.replace(
        /(["']?)Inter\1/,
        'var(--font-sans, "Inter"), "Inter"'
      );
    }
    if (decl.prop !== "src" && !decl.value.includes("url(")) {
      return;
    }
    decl.value = decl.value
      .replace(
        /url\((['"]?)(?:\.\.\/|\.\/)?fonts\/blackline(?:-[a-f0-9]+)?\.woff(['"]?)\)/g,
        (_correspondance, prefixe, suffixe) =>
          `url(${prefixe}${policePublique}${suffixe})`
      )
      .replace(
        /url\((['"]?)(?:\.\.\/|\.\/)?(?:assets\/|fonts\/)?(inter-variable[^)'"]+\.woff2)(['"]?)\)/g,
        (_correspondance, prefixe, nomFichier, suffixe) =>
          `url(${prefixe}/blackline/assets/${nomFichier}${suffixe})`
      );
  };

  racine.walkDecls(rewriteUrls);

  let reglesAncrees = 0;
  let selecteursAncrees = 0;
  let declarationsConverties = 0;

  racine.walkRules((regle) => {
    if (dansKeyframes(regle)) return;
    const origine = decouperSelecteurs(regle.selector);
    const ancres = ancrerListe(regle.selector);

    if (origine.includes("body")) {
      regle.walkDecls((decl) => {
        const remplacement = DECLARATIONS_BODY[decl.prop];
        if (remplacement) {
          decl.value = remplacement;
          declarationsConverties++;
        }
      });
    }

    regle.walkDecls((decl) => {
      if (
        decl.prop === "position" &&
        decl.value.trim().toLowerCase() === "fixed"
      ) {
        decl.value = "absolute";
        declarationsConverties++;
      }
    });

    const indentation = (regle.raws.before ?? "\n").split("\n").pop() ?? "";
    regle.selector = ancres.join(`,\n${indentation}`);
    reglesAncrees++;
    selecteursAncrees += ancres.length;

    for (const selecteur of ancres) {
      if (
        !(
          dejaAncre(selecteur) ||
          EXCEPTIONS.some((e) => e.motif.test(selecteur))
        )
      ) {
        echecs.push(
          `${sourcePath}:${regle.source.start.line} : « ${selecteur} » n'a pas été ancré`
        );
      }
    }
  });

  racine.walkRules((regle) => {
    if (dansKeyframes(regle)) return;
    for (const selecteur of decouperSelecteurs(regle.selector)) {
      if (DOCUMENT.test(selecteur)) {
        echecs.push(
          `${sourcePath}:${regle.source.start.line} : sélecteur document résiduel « ${selecteur} »`
        );
      }
    }
  });

  racine.walkAtRules("font-face", (atRule) => {
    atRule.walkDecls(rewriteUrls);
  });

  if (echecs.length > 0) echouer(echecs);

  return {
    css: racine.toString().trim(),
    reglesAncrees,
    selecteursAncrees,
    declarationsConverties,
    renommagesCount: renommages.size,
  };
}

function writeAtomic(targetPath, content) {
  mkdirSync(dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.tmp-${process.pid}`;
  writeFileSync(tmpPath, content);
  renameSync(tmpPath, targetPath);
}

if (!existsSync(SORTIE_BUILD)) {
  echouer([
    `build Vite absent : ${SORTIE_BUILD}`,
    "Lancez d'abord `node scripts/build-blackline.mjs`.",
  ]);
}

const fichiersCss = readdirSync(SORTIE_BUILD)
  .filter((nom) => nom.endsWith(".css") && !/^main(?:-[^.]+)?\.css$/.test(nom))
  .sort();

const fichierCritique =
  fichiersCss.find((nom) => /^mount(?:-[^.]+)?\.css$/.test(nom)) ??
  fichiersCss[0];
if (!fichierCritique) {
  echouer([`aucune feuille CSS d'entrée dans ${SORTIE_BUILD}`]);
}

const policePublique = resolvePublicFontUrl();
const ENTETE = `/* ============================================================================
 * BLACKLINE — FEUILLE DE STYLE RE-ANCRÉE SOUS .blackline-root
 * ============================================================================
 * FICHIER GÉNÉRÉ — NE PAS ÉDITER À LA MAIN.
 * Script : scripts/build-blackline-css.mjs
 * ============================================================================ */

`;

const critiqueResult = reancrerCss(
  resolve(SORTIE_BUILD, fichierCritique),
  policePublique
);
writeAtomic(SORTIE_CRITIQUE, `${ENTETE}${critiqueResult.css}\n`);
console.log(
  `✓ components/blackline/blackline.css (${fichierCritique}) — ${critiqueResult.reglesAncrees} règles, ${critiqueResult.selecteursAncrees} sélecteurs, ${critiqueResult.declarationsConverties} fixed→absolute`
);

const phoneParts = [];
const bwParts = [];

for (const nom of fichiersCss) {
  if (nom === fichierCritique) continue;
  const res = reancrerCss(resolve(SORTIE_BUILD, nom), policePublique);
  const full = `${ENTETE}${res.css}\n`;
  if (existsSync(PUBLIC_ASSETS)) {
    writeAtomic(resolve(PUBLIC_ASSETS, nom), full);
  }
  if (
    nom.startsWith("bw-phone") ||
    res.css.includes("--md-icon-color") ||
    res.css.includes(".bw-phone-layer")
  ) {
    phoneParts.push(res.css);
  } else {
    bwParts.push(res.css);
  }
  console.log(
    `  ✓ feuille différée ${nom} — ${res.reglesAncrees} règles ré-ancrées sous .blackline-root`
  );
}

if (phoneParts.length > 0) {
  writeAtomic(SORTIE_TELEPHONE, `${ENTETE}${phoneParts.join("\n\n")}\n`);
}
if (bwParts.length > 0) {
  writeAtomic(SORTIE_BLACKWORLD, `${ENTETE}${bwParts.join("\n\n")}\n`);
}
