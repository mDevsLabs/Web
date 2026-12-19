import "server-only";

export {
  attribuerSucces,
  chargerCoach,
  chargerContexteSucces,
  chargerStatistiquesQuizzly,
  choisirAnnee,
  type DonneesStatistiquesQuizzly,
  enregistrerMatieres,
  enregistrerModeleQuizzly,
  enregistrerPreferencesQuizzly,
  equiperCadre,
  equiperInsigne,
  equiperTitre,
  lireSelectionMatiereProfil,
  progressionPasse,
  type QueteVue,
  type ResultatQuiz,
  type ResumeQuizzly,
  resumeQuizzly,
} from "./queries/profile-and-stats";
export {
  acheterArticle,
  enregistrerSignalement,
  idsOuverts,
  listerArticlesPersonnalises,
  listerQuetes,
  reclamerQuete,
} from "./queries/quests-shop-reports";
export {
  ouvrirOuReprendreTentative,
  soumettreQuiz,
  traiterReponseQuestion,
} from "./queries/quiz-attempts";
