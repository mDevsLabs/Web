/**
 * Catalogue pur des succès Quizzly et évaluation depuis les statistiques.
 *
 * Aucune dépendance à la base ni au rendu : le serveur décide des déblocages,
 * l'interface se contente d'afficher la progression et la date enregistrée.
 */

import { LEAGUES, type LeagueId } from "@/lib/quizzly/leagues";

export type CategorieSucces =
  "exploration" | "maitrise" | "progression" | "serie" | "volume";

export type MesureSucces =
  | "bonnes_reponses"
  | "cours_importes"
  | "examens_reussis"
  | "ligue"
  | "matieres"
  | "niveau"
  | "precision"
  | "quiz_parfaits"
  | "quiz_reussis"
  | "serie"
  | "srs_revisions"
  | "xp";

export type SuccesDefinition = {
  categorie: CategorieSucces;
  cible: number;
  description: string;
  id: string;
  /** Nombre minimal de réponses avant que la précision soit jugée. */
  minimumReponses?: number;
  mesure: MesureSucces;
  titre: string;
};

export type ContexteSucces = {
  bonnesReponses: number;
  coursImportes?: number;
  examensReussis?: number;
  ligue: LeagueId;
  matieresSuivies: number;
  niveau: number;
  quizParfaits: number;
  quizReussis: number;
  serieRecord: number;
  srsRevisions?: number;
  totalReponses: number;
  xp: number;
};

export type SuccesVue = {
  categorie: CategorieSucces;
  cible: number;
  debloque: boolean;
  debloqueLe: string | null;
  description: string;
  id: string;
  progression: number;
  titre: string;
};

export type SuccesDebloque = {
  description: string;
  id: string;
  titre: string;
  unlockedAt: string;
};

export const CATALOGUE_SUCCES: readonly SuccesDefinition[] = [
  {
    categorie: "volume",
    cible: 1,
    description: "Valider son premier quiz.",
    id: "premier-pas",
    mesure: "quiz_reussis",
    titre: "Premier pas",
  },
  {
    categorie: "volume",
    cible: 5,
    description: "Valider cinq quiz.",
    id: "cinq-quiz",
    mesure: "quiz_reussis",
    titre: "Sur la lancée",
  },
  {
    categorie: "volume",
    cible: 10,
    description: "Valider dix quiz.",
    id: "dix-quiz",
    mesure: "quiz_reussis",
    titre: "Dix sur dix",
  },
  {
    categorie: "volume",
    cible: 25,
    description: "Valider vingt-cinq quiz.",
    id: "vingt-cinq-quiz",
    mesure: "quiz_reussis",
    titre: "Habitué des révisions",
  },
  {
    categorie: "volume",
    cible: 50,
    description: "Valider cinquante quiz.",
    id: "cinquante-quiz",
    mesure: "quiz_reussis",
    titre: "Marathonien",
  },
  {
    categorie: "maitrise",
    cible: 1,
    description: "Réussir un quiz sans aucune erreur.",
    id: "sans-faute",
    mesure: "quiz_parfaits",
    titre: "Sans faute",
  },
  {
    categorie: "maitrise",
    cible: 5,
    description: "Réussir cinq quiz sans aucune erreur.",
    id: "sans-faute-cinq",
    mesure: "quiz_parfaits",
    titre: "Précision chirurgicale",
  },
  {
    categorie: "maitrise",
    cible: 90,
    description: "Atteindre 90 % de bonnes réponses sur au moins 20 réponses.",
    id: "precision-quatre-vingt-dix",
    mesure: "precision",
    minimumReponses: 20,
    titre: "Quatre-vingt-dix",
  },
  {
    categorie: "serie",
    cible: 3,
    description: "Réviser trois jours de suite.",
    id: "serie-trois",
    mesure: "serie",
    titre: "Trois jours",
  },
  {
    categorie: "serie",
    cible: 7,
    description: "Réviser sept jours de suite.",
    id: "serie-sept",
    mesure: "serie",
    titre: "Une semaine entière",
  },
  {
    categorie: "serie",
    cible: 30,
    description: "Réviser trente jours de suite.",
    id: "serie-trente",
    mesure: "serie",
    titre: "Inébranlable",
  },
  {
    categorie: "progression",
    cible: 5,
    description: "Atteindre le niveau 5.",
    id: "niveau-cinq",
    mesure: "niveau",
    titre: "Niveau 5",
  },
  {
    categorie: "progression",
    cible: 10,
    description: "Atteindre le niveau 10.",
    id: "niveau-dix",
    mesure: "niveau",
    titre: "Niveau 10",
  },
  {
    categorie: "progression",
    cible: 1000,
    description: "Cumuler 1 000 XP.",
    id: "xp-mille",
    mesure: "xp",
    titre: "Mille XP",
  },
  {
    categorie: "exploration",
    cible: 3,
    description: "Suivre au moins trois matières.",
    id: "trois-matieres",
    mesure: "matieres",
    titre: "Curieux de tout",
  },
  {
    categorie: "progression",
    cible: 2,
    description: "Atteindre la ligue Argent.",
    id: "ligue-argent",
    mesure: "ligue",
    titre: "Ligue Argent",
  },
  {
    categorie: "volume",
    cible: 100,
    description: "Valider cent quiz au total.",
    id: "cent-quiz",
    mesure: "quiz_reussis",
    titre: "Centurion",
  },
  {
    categorie: "maitrise",
    cible: 15,
    description: "Réussir quinze quiz sans aucune erreur.",
    id: "sans-faute-quinze",
    mesure: "quiz_parfaits",
    titre: "Perfectionniste",
  },
  {
    categorie: "volume",
    cible: 500,
    description: "Donner cinq cents bonnes réponses.",
    id: "cinq-cents-reponses",
    mesure: "bonnes_reponses",
    titre: "Esprit vif",
  },
  {
    categorie: "volume",
    cible: 1000,
    description: "Donner mille bonnes réponses.",
    id: "mille-bonnes-reponses",
    mesure: "bonnes_reponses",
    titre: "Encyclopédie",
  },
  {
    categorie: "progression",
    cible: 3000,
    description: "Cumuler 3 000 XP.",
    id: "xp-trois-mille",
    mesure: "xp",
    titre: "Trois mille XP",
  },
  {
    categorie: "progression",
    cible: 10_000,
    description: "Cumuler 10 000 XP.",
    id: "xp-dix-mille",
    mesure: "xp",
    titre: "Dix mille XP",
  },
  {
    categorie: "serie",
    cible: 60,
    description: "Réviser soixante jours de suite.",
    id: "serie-soixante",
    mesure: "serie",
    titre: "Deux mois d'élan",
  },
  {
    categorie: "serie",
    cible: 100,
    description: "Réviser cent jours de suite.",
    id: "serie-cent",
    mesure: "serie",
    titre: "Flamme éternelle",
  },
  {
    categorie: "progression",
    cible: 15,
    description: "Atteindre le niveau 15.",
    id: "niveau-quinze",
    mesure: "niveau",
    titre: "Niveau 15",
  },
  {
    categorie: "exploration",
    cible: 6,
    description: "Pratiquer au moins six matières distinctes.",
    id: "six-matieres",
    mesure: "matieres",
    titre: "Polyvalent",
  },
  {
    categorie: "exploration",
    cible: 1,
    description: "Générer un quiz depuis un cours personnel.",
    id: "cours-importe",
    mesure: "cours_importes",
    titre: "Cours sur mesure",
  },
  {
    categorie: "maitrise",
    cible: 25,
    description: "Réviser 25 cartes espacées FSRS.",
    id: "srs-assidu",
    mesure: "srs_revisions",
    titre: "Mémoire d'éléphant",
  },
  {
    categorie: "maitrise",
    cible: 1,
    description: "Réussir un examen blanc ou quiz de rattrapage.",
    id: "examen-valide",
    mesure: "examens_reussis",
    titre: "Prêt pour l'épreuve",
  },
  {
    categorie: "progression",
    cible: 3,
    description: "Atteindre la ligue Or.",
    id: "ligue-or",
    mesure: "ligue",
    titre: "Ligue Or",
  },
  {
    categorie: "progression",
    cible: 5,
    description: "Atteindre la ligue Diamant.",
    id: "ligue-diamant",
    mesure: "ligue",
    titre: "Ligue Diamant",
  },
];

export function succesParId(id: string): SuccesDefinition | null {
  return CATALOGUE_SUCCES.find((succes) => succes.id === id) ?? null;
}

function valeurMesure(
  succes: SuccesDefinition,
  contexte: ContexteSucces
): number {
  switch (succes.mesure) {
    case "bonnes_reponses":
      return contexte.bonnesReponses;
    case "cours_importes":
      return contexte.coursImportes ?? 0;
    case "examens_reussis":
      return contexte.examensReussis ?? 0;
    case "quiz_reussis":
      return contexte.quizReussis;
    case "quiz_parfaits":
      return contexte.quizParfaits;
    case "serie":
      return contexte.serieRecord;
    case "srs_revisions":
      return contexte.srsRevisions ?? 0;
    case "niveau":
      return contexte.niveau;
    case "xp":
      return contexte.xp;
    case "matieres":
      return contexte.matieresSuivies;
    case "ligue":
      return LEAGUES.indexOf(contexte.ligue) + 1;
    case "precision": {
      if (contexte.totalReponses <= 0) {
        return 0;
      }
      if (
        succes.minimumReponses !== undefined &&
        contexte.totalReponses < succes.minimumReponses
      ) {
        return 0;
      }
      return Math.round(
        (contexte.bonnesReponses / contexte.totalReponses) * 100
      );
    }
  }
}

export function progressionSucces(
  succes: SuccesDefinition,
  contexte: ContexteSucces
): number {
  return Math.max(0, Math.min(succes.cible, valeurMesure(succes, contexte)));
}

export function succesSatisfait(
  succes: SuccesDefinition,
  contexte: ContexteSucces
): boolean {
  return progressionSucces(succes, contexte) >= succes.cible;
}

/** Identifiants de tous les succès satisfaits par le contexte fourni. */
export function evaluerSucces(contexte: ContexteSucces): string[] {
  return CATALOGUE_SUCCES.filter((succes) =>
    succesSatisfait(succes, contexte)
  ).map((succes) => succes.id);
}

/** Tous les succès avec leur état, y compris ceux encore verrouillés. */
export function etatsSucces(
  contexte: ContexteSucces,
  debloques: ReadonlyMap<string, string | Date>
): SuccesVue[] {
  return CATALOGUE_SUCCES.map((succes) => {
    const date = debloques.get(succes.id);
    return {
      categorie: succes.categorie,
      cible: succes.cible,
      debloque: date !== undefined,
      debloqueLe:
        date instanceof Date
          ? date.toISOString()
          : typeof date === "string"
            ? date
            : null,
      description: succes.description,
      id: succes.id,
      progression: date ? succes.cible : progressionSucces(succes, contexte),
      titre: succes.titre,
    };
  });
}

/** Trois succès à mettre en avant sur la carte de partage. */
export function succesPourCarte(succes: readonly SuccesVue[]): SuccesVue[] {
  const debloques = succes.filter((entree) => entree.debloque);
  return [...debloques, ...succes.filter((entree) => !entree.debloque)].slice(
    0,
    3
  );
}

export function categorieSucces(id: string): CategorieSucces | null {
  return succesParId(id)?.categorie ?? null;
}
