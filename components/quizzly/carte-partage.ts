/**
 * Carte PNG du profil Quizzly, dessinée dans le navigateur (aucun service
 * d'image). Le format 1080 × 1350 est prêt pour les stories et les messages.
 * Les helpers de troncature sont purs et testés séparément.
 */

import type { LeagueId } from "@/lib/quizzly/leagues";
import { libelleLigue } from "@/lib/quizzly/leagues";
import { LEAGUE_COLOR } from "@/lib/quizzly/palette";
import { libelleAnnee, type SchoolYear } from "@/lib/quizzly/program";
import { libelleArticle, type ShopItem } from "@/lib/quizzly/shop";

export type CarteStats = {
  bonnesReponses: number;
  niveau: number;
  precision: number;
  quizReussis: number;
  quizTentes: number;
  serieRecord: number;
};

export type CarteRecord = {
  label: string;
  valeur: string;
};

export type CarteSucces = {
  debloque: boolean;
  titre: string;
};

export type CarteProfil = {
  avatarUrl: string | null;
  customShopItems?: ShopItem[];
  displayName: string;
  equippedBadge?: string | null;
  equippedTitle?: string | null;
  league: LeagueId;
  niveau: number;
  records: CarteRecord[];
  schoolYear: SchoolYear | string;
  stats: CarteStats;
  streakBest: number;
  streakCount: number;
  succes: CarteSucces[];
  username: string;
  xp: number;
};

const LARGEUR = 1080;
const HAUTEUR = 1350;

export function tronquerTexte(texte: string, maximum: number): string {
  const propre = texte.trim();
  const limite = Math.max(1, Math.floor(maximum));
  if (propre.length <= limite) {
    return propre;
  }
  return `${propre.slice(0, Math.max(1, limite - 1)).trimEnd()}…`;
}

export function formaterPrecision(valeur: number): string {
  const propre = Number.isFinite(valeur)
    ? Math.max(0, Math.min(100, Math.round(valeur)))
    : 0;
  return `${propre} %`;
}

export function formaterNombre(valeur: number): string {
  const propre = Number.isFinite(valeur) ? Math.max(0, Math.floor(valeur)) : 0;
  return new Intl.NumberFormat("fr-FR").format(propre).replace(/\u202f/g, " ");
}

function arrondi(
  crayon: CanvasRenderingContext2D,
  x: number,
  y: number,
  largeur: number,
  hauteur: number,
  rayon: number
): void {
  const r = Math.min(rayon, largeur / 2, hauteur / 2);
  crayon.beginPath();
  crayon.moveTo(x + r, y);
  crayon.arcTo(x + largeur, y, x + largeur, y + hauteur, r);
  crayon.arcTo(x + largeur, y + hauteur, x, y + hauteur, r);
  crayon.arcTo(x, y + hauteur, x, y, r);
  crayon.arcTo(x, y, x + largeur, y, r);
  crayon.closePath();
}

async function imageLocale(url: string): Promise<HTMLImageElement | null> {
  try {
    const reponse = await fetch(url);
    if (!reponse.ok) {
      return null;
    }
    const blob = await reponse.blob();
    const objet = URL.createObjectURL(blob);
    try {
      const image = new Image();
      await new Promise<void>((ok, ko) => {
        image.onload = () => ok();
        image.onerror = () => ko(new Error("avatar"));
        image.src = objet;
      });
      return image;
    } finally {
      URL.revokeObjectURL(objet);
    }
  } catch {
    return null;
  }
}

function anneeLisible(annee: string): string {
  const connues: SchoolYear[] = [
    "6e",
    "5e",
    "4e",
    "3e",
    "2nde",
    "1ere",
    "terminale",
  ];
  return connues.includes(annee as SchoolYear)
    ? libelleAnnee(annee as SchoolYear)
    : annee;
}

export async function dessinerCarteProfil(
  donnees: CarteProfil
): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = LARGEUR;
  canvas.height = HAUTEUR;
  const crayon = canvas.getContext("2d");
  if (!crayon) {
    return null;
  }
  await dessinerCarte(crayon, donnees);
  return new Promise((ok) => {
    canvas.toBlob((blob) => ok(blob), "image/png");
  });
}

async function dessinerCarte(
  crayon: CanvasRenderingContext2D,
  donnees: CarteProfil
): Promise<void> {
  const racine = document.querySelector(".quizzly-root");
  const style = racine ? getComputedStyle(racine) : null;
  const fond = style?.backgroundColor || "#0f1419";
  const encre = style?.color || "#f8fafc";
  const ligue = LEAGUE_COLOR[donnees.league] ?? "#c08457";
  const avatar = donnees.avatarUrl
    ? await imageLocale(donnees.avatarUrl)
    : null;

  crayon.fillStyle = fond;
  crayon.fillRect(0, 0, LARGEUR, HAUTEUR);
  const halo = crayon.createRadialGradient(540, 180, 40, 540, 220, 620);
  halo.addColorStop(0, ligue);
  halo.addColorStop(1, "rgba(0,0,0,0)");
  crayon.globalAlpha = 0.22;
  crayon.fillStyle = halo;
  crayon.fillRect(0, 0, LARGEUR, 760);
  crayon.globalAlpha = 1;

  crayon.strokeStyle = ligue;
  crayon.lineWidth = 8;
  arrondi(crayon, 28, 28, LARGEUR - 56, HAUTEUR - 56, 34);
  crayon.stroke();

  crayon.fillStyle = "rgba(0,0,0,0.2)";
  crayon.beginPath();
  crayon.arc(540, 250, 142, 0, Math.PI * 2);
  crayon.fill();
  crayon.strokeStyle = ligue;
  crayon.lineWidth = 10;
  crayon.beginPath();
  crayon.arc(540, 250, 142, 0, Math.PI * 2);
  crayon.stroke();

  crayon.save();
  crayon.beginPath();
  crayon.arc(540, 250, 124, 0, Math.PI * 2);
  crayon.clip();
  if (avatar) {
    crayon.drawImage(avatar, 416, 126, 248, 248);
  } else {
    crayon.fillStyle = "#1c232b";
    crayon.fillRect(416, 126, 248, 248);
    crayon.fillStyle = encre;
    crayon.font = "700 108px sans-serif";
    crayon.textAlign = "center";
    crayon.textBaseline = "middle";
    crayon.fillText(
      donnees.displayName.slice(0, 1).toUpperCase() || "?",
      540,
      250
    );
  }
  crayon.restore();

  if (donnees.equippedBadge) {
    const badge = tronquerTexte(
      libelleArticle(donnees.equippedBadge, donnees.customShopItems) ??
        "Insigne",
      18
    );
    crayon.font = "700 26px sans-serif";
    const largeurBadge = crayon.measureText(badge).width + 48;
    crayon.fillStyle = ligue;
    arrondi(crayon, 540 - largeurBadge / 2, 410, largeurBadge, 52, 26);
    crayon.fill();
    crayon.fillStyle = "#10151a";
    crayon.textAlign = "center";
    crayon.textBaseline = "middle";
    crayon.fillText(badge, 540, 437);
  }

  crayon.fillStyle = encre;
  crayon.textAlign = "center";
  crayon.textBaseline = "alphabetic";
  crayon.font = "700 66px sans-serif";
  crayon.fillText(tronquerTexte(donnees.displayName, 20), 540, 552);
  crayon.font = "500 34px sans-serif";
  crayon.fillStyle = ligue;
  crayon.fillText(
    tronquerTexte(donnees.username ? `@${donnees.username}` : "Quizzly", 26),
    540,
    604
  );

  if (donnees.equippedTitle) {
    crayon.font = "600 27px sans-serif";
    crayon.fillStyle = encre;
    crayon.fillText(
      tronquerTexte(
        libelleArticle(donnees.equippedTitle, donnees.customShopItems) ??
          donnees.equippedTitle,
        32
      ),
      540,
      650
    );
  }

  crayon.font = "700 40px sans-serif";
  crayon.fillStyle = encre;
  crayon.fillText(
    `${libelleLigue(donnees.league)} · Niveau ${donnees.niveau}`,
    540,
    720
  );
  crayon.font = "500 28px sans-serif";
  crayon.fillStyle = "rgba(255,255,255,0.7)";
  crayon.fillText(anneeLisible(donnees.schoolYear), 540, 762);

  const stats: { label: string; valeur: string }[] = [
    { label: "Quiz tentés", valeur: formaterNombre(donnees.stats.quizTentes) },
    {
      label: "Quiz réussis",
      valeur: formaterNombre(donnees.stats.quizReussis),
    },
    { label: "Précision", valeur: formaterPrecision(donnees.stats.precision) },
    {
      label: "Bonnes réponses",
      valeur: formaterNombre(donnees.stats.bonnesReponses),
    },
    { label: "Niveau", valeur: formaterNombre(donnees.stats.niveau) },
    {
      label: "Série record",
      valeur: formaterNombre(donnees.stats.serieRecord),
    },
  ];
  const largeurCarte = 288;
  const hauteurCarte = 118;
  const ecart = 28;
  const departX = (LARGEUR - (largeurCarte * 3 + ecart * 2)) / 2;
  stats.forEach((stat, index) => {
    const colonne = index % 3;
    const ligne = Math.floor(index / 3);
    const x = departX + colonne * (largeurCarte + ecart);
    const y = 820 + ligne * (hauteurCarte + 20);
    crayon.fillStyle = "rgba(255,255,255,0.075)";
    arrondi(crayon, x, y, largeurCarte, hauteurCarte, 20);
    crayon.fill();
    crayon.textAlign = "left";
    crayon.fillStyle = "rgba(255,255,255,0.66)";
    crayon.font = "600 22px sans-serif";
    crayon.fillText(stat.label, x + 22, y + 42);
    crayon.fillStyle = encre;
    crayon.font = "700 38px sans-serif";
    crayon.fillText(stat.valeur, x + 22, y + 90);
  });

  const records = donnees.records.slice(0, 2);
  records.forEach((record, index) => {
    const largeur = 440;
    const x = index === 0 ? departX : LARGEUR - departX - largeur;
    const y = 1100;
    crayon.fillStyle = "rgba(255,255,255,0.06)";
    arrondi(crayon, x, y, largeur, 108, 20);
    crayon.fill();
    crayon.textAlign = "left";
    crayon.fillStyle = ligue;
    crayon.font = "700 21px sans-serif";
    crayon.fillText(tronquerTexte(record.label, 28), x + 22, y + 37);
    crayon.fillStyle = encre;
    crayon.font = "700 32px sans-serif";
    crayon.fillText(tronquerTexte(record.valeur, 30), x + 22, y + 82);
  });

  const succes = donnees.succes.slice(0, 3);
  const largeurSucces = 300;
  const departSucces = (LARGEUR - (largeurSucces * 3 + 24 * 2)) / 2;
  succes.forEach((succes, index) => {
    const x = departSucces + index * (largeurSucces + 24);
    const y = 1232;
    crayon.fillStyle = succes.debloque
      ? "rgba(255,255,255,0.09)"
      : "rgba(255,255,255,0.035)";
    arrondi(crayon, x, y, largeurSucces, 62, 16);
    crayon.fill();
    crayon.textAlign = "center";
    crayon.font = "600 20px sans-serif";
    crayon.fillStyle = succes.debloque ? encre : "rgba(255,255,255,0.38)";
    crayon.fillText(
      tronquerTexte(succes.debloque ? succes.titre : "À débloquer", 24),
      x + largeurSucces / 2,
      y + 38
    );
  });

  crayon.textAlign = "center";
  crayon.fillStyle = "rgba(255,255,255,0.55)";
  crayon.font = "600 24px sans-serif";
  crayon.fillText("Quizzly · mAI", 540, 1330);
}

export async function partagerProfil(
  donnees: CarteProfil
): Promise<"downloaded" | "failed" | "shared"> {
  const blob = await dessinerCarteProfil(donnees);
  if (!blob) {
    return "failed";
  }
  const fichier = new File([blob], "quizzly-profil.png", {
    type: "image/png",
  });
  if (navigator.canShare?.({ files: [fichier] })) {
    try {
      await navigator.share({
        files: [fichier],
        title: "Mon profil Quizzly",
      });
      return "shared";
    } catch (erreur) {
      if (erreur instanceof DOMException && erreur.name === "AbortError") {
        return "failed";
      }
    }
  }
  const lien = document.createElement("a");
  const url = URL.createObjectURL(blob);
  lien.href = url;
  lien.download = "quizzly-profil.png";
  lien.click();
  URL.revokeObjectURL(url);
  return "downloaded";
}
