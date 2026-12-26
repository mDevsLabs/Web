/**
 * Agrégats purs des statistiques Quizzly.
 *
 * Une seule ligne par quiz existe dans `QuizzlyQuizProgress` : les
 * statistiques portent donc sur la dernière tentative de chaque quiz, sans
 * historique de chronomètre. Aucun accès base ni rendu ici.
 */

import type { LeagueId } from "@/lib/quizzly/leagues";
import { semaineIso } from "@/lib/quizzly/rules";

export type LigneProgression = {
  completedAt: Date;
  correctCount: number;
  jour: string;
  matiereId: string;
  matiereLabel: string;
  passed: boolean;
  quizId: string;
  titre: string;
  totalCount: number;
};

export type KpisQuizzly = {
  bonnesReponses: number;
  matieres: number;
  parfaits: number;
  precision: number;
  quizReussis: number;
  quizTentes: number;
  totalReponses: number;
};

export type MatiereStatistique = {
  id: string;
  label: string;
  precision: number;
  quizReussis: number;
  quizTentes: number;
};

export type ActiviteJour = {
  bonnesReponses: number;
  jour: string;
  label: string;
  quiz: number;
};

export type RecordsQuizzly = {
  meilleurQuiz: {
    quizId: string;
    score: number;
    titre: string;
    total: number;
  } | null;
  meilleurePrecision: {
    precision: number;
    quizId: string;
    titre: string;
  } | null;
  meilleureSemaine: {
    bonnesReponses: number;
    semaine: string;
  } | null;
  serieRecord: number;
};

export type StatistiquesQuizzly = {
  activite: ActiviteJour[];
  kpis: KpisQuizzly;
  matieres: MatiereStatistique[];
  records: RecordsQuizzly;
};

type Entree = {
  aujourdhui: string;
  lignes: readonly LigneProgression[];
  ligue: LeagueId;
  niveau: number;
  serieRecord: number;
  sujets: readonly string[];
  xp: number;
};

function entierPositif(valeur: number): number {
  return Number.isFinite(valeur) ? Math.max(0, Math.floor(valeur)) : 0;
}

export function tauxPrecision(correct: number, total: number): number {
  const bonnes = entierPositif(correct);
  const toutes = entierPositif(total);
  if (toutes <= 0) {
    return 0;
  }
  return Math.round((Math.min(bonnes, toutes) / toutes) * 100);
}

export function decalerJour(jour: string, delta: number): string {
  const [annee, mois, quantieme] = jour.split("-").map(Number);
  const date = new Date(Date.UTC(annee, mois - 1, quantieme));
  if (Number.isNaN(date.getTime())) {
    return jour;
  }
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

function labelJour(jour: string): string {
  return `${jour.slice(8, 10)}/${jour.slice(5, 7)}`;
}

function somme(lignes: readonly LigneProgression[]): {
  bonnes: number;
  parfaits: number;
  reussis: number;
  total: number;
} {
  let bonnes = 0;
  let parfaits = 0;
  let reussis = 0;
  let total = 0;
  for (const ligne of lignes) {
    const correct = entierPositif(ligne.correctCount);
    const toutes = entierPositif(ligne.totalCount);
    bonnes += Math.min(correct, toutes);
    total += toutes;
    if (ligne.passed) {
      reussis += 1;
    }
    if (toutes > 0 && correct === toutes) {
      parfaits += 1;
    }
  }
  return { bonnes, parfaits, reussis, total };
}

export function calculerStatistiques(entree: Entree): StatistiquesQuizzly {
  const lignes = [...entree.lignes].sort(
    (a, b) => b.completedAt.getTime() - a.completedAt.getTime()
  );
  const global = somme(lignes);
  const kpis: KpisQuizzly = {
    bonnesReponses: global.bonnes,
    matieres: new Set(entree.sujets).size,
    parfaits: global.parfaits,
    precision: tauxPrecision(global.bonnes, global.total),
    quizReussis: global.reussis,
    quizTentes: lignes.length,
    totalReponses: global.total,
  };

  const parMatiere = new Map<
    string,
    {
      bonnes: number;
      label: string;
      reussis: number;
      tentes: number;
      total: number;
    }
  >();
  for (const ligne of lignes) {
    const cle = ligne.matiereId || "autres";
    const actuel = parMatiere.get(cle) ?? {
      bonnes: 0,
      label: ligne.matiereLabel || cle,
      reussis: 0,
      tentes: 0,
      total: 0,
    };
    actuel.tentes += 1;
    actuel.reussis += ligne.passed ? 1 : 0;
    actuel.bonnes += Math.min(
      entierPositif(ligne.correctCount),
      entierPositif(ligne.totalCount)
    );
    actuel.total += entierPositif(ligne.totalCount);
    parMatiere.set(cle, actuel);
  }
  const matieres: MatiereStatistique[] = [...parMatiere.entries()]
    .map(([id, valeur]) => ({
      id,
      label: valeur.label,
      precision: tauxPrecision(valeur.bonnes, valeur.total),
      quizReussis: valeur.reussis,
      quizTentes: valeur.tentes,
    }))
    .sort(
      (a, b) =>
        b.quizTentes - a.quizTentes || a.label.localeCompare(b.label, "fr")
    );

  const parJour = new Map<string, { bonnes: number; quiz: number }>();
  for (const ligne of lignes) {
    const actuel = parJour.get(ligne.jour) ?? { bonnes: 0, quiz: 0 };
    actuel.quiz += 1;
    actuel.bonnes += Math.min(
      entierPositif(ligne.correctCount),
      entierPositif(ligne.totalCount)
    );
    parJour.set(ligne.jour, actuel);
  }
  const activite: ActiviteJour[] = [];
  for (let delta = -27; delta <= 0; delta += 1) {
    const jour = decalerJour(entree.aujourdhui, delta);
    const valeur = parJour.get(jour);
    activite.push({
      bonnesReponses: valeur?.bonnes ?? 0,
      jour,
      label: labelJour(jour),
      quiz: valeur?.quiz ?? 0,
    });
  }

  let meilleurQuiz: RecordsQuizzly["meilleurQuiz"] = null;
  let meilleurePrecision: RecordsQuizzly["meilleurePrecision"] = null;
  for (const ligne of lignes) {
    const total = entierPositif(ligne.totalCount);
    const score = Math.min(entierPositif(ligne.correctCount), total);
    if (
      total > 0 &&
      (!meilleurQuiz ||
        score > meilleurQuiz.score ||
        (score === meilleurQuiz.score && total < meilleurQuiz.total))
    ) {
      meilleurQuiz = {
        quizId: ligne.quizId,
        score,
        titre: ligne.titre,
        total,
      };
    }
    const precision = tauxPrecision(score, total);
    if (
      total > 0 &&
      (!meilleurePrecision || precision > meilleurePrecision.precision)
    ) {
      meilleurePrecision = {
        precision,
        quizId: ligne.quizId,
        titre: ligne.titre,
      };
    }
  }

  const parSemaine = new Map<string, number>();
  for (const ligne of lignes) {
    const semaine = semaineIso(ligne.jour);
    parSemaine.set(
      semaine,
      (parSemaine.get(semaine) ?? 0) +
        Math.min(
          entierPositif(ligne.correctCount),
          entierPositif(ligne.totalCount)
        )
    );
  }
  let meilleureSemaine: RecordsQuizzly["meilleureSemaine"] = null;
  for (const [semaine, bonnesReponses] of parSemaine) {
    if (!meilleureSemaine || bonnesReponses > meilleureSemaine.bonnesReponses) {
      meilleureSemaine = { bonnesReponses, semaine };
    }
  }

  return {
    activite,
    kpis,
    matieres,
    records: {
      meilleurQuiz,
      meilleurePrecision,
      meilleureSemaine,
      serieRecord: entierPositif(entree.serieRecord),
    },
  };
}

export function libelleSemaine(semaine: string): string {
  const trouve = /^(\d{4})-W(\d{2})$/.exec(semaine);
  return trouve ? `Semaine ${Number(trouve[2])} · ${trouve[1]}` : semaine;
}

export function maxActivite(activite: readonly ActiviteJour[]): number {
  return Math.max(1, ...activite.map((jour) => jour.bonnesReponses));
}

/** Contexte commun aux succès, dérivé des mêmes lignes que les statistiques. */
export function contexteDepuisStatistiques(
  entree: Pick<Entree, "ligue" | "niveau" | "serieRecord" | "sujets" | "xp">,
  lignes: readonly LigneProgression[]
): {
  bonnesReponses: number;
  ligue: LeagueId;
  matieresSuivies: number;
  niveau: number;
  quizParfaits: number;
  quizReussis: number;
  serieRecord: number;
  totalReponses: number;
  xp: number;
} {
  const global = somme(lignes);
  const matieresPratiquees = new Set(
    lignes
      .filter((ligne) => ligne.totalCount > 0 && ligne.matiereId)
      .map((ligne) => ligne.matiereId)
  ).size;
  const sujetsDeclares = new Set(entree.sujets.filter(Boolean)).size;
  // `subjects: []` signifie « toutes les matières actives » : on compte alors
  // les matières distinctes réellement pratiquées pour débloquer « trois-matieres ».
  const matieresSuivies =
    sujetsDeclares === 0
      ? matieresPratiquees
      : Math.max(sujetsDeclares, matieresPratiquees);
  return {
    bonnesReponses: global.bonnes,
    ligue: entree.ligue,
    matieresSuivies,
    niveau: entierPositif(entree.niveau),
    quizParfaits: global.parfaits,
    quizReussis: global.reussis,
    serieRecord: entierPositif(entree.serieRecord),
    totalReponses: global.total,
    xp: entierPositif(entree.xp),
  };
}
