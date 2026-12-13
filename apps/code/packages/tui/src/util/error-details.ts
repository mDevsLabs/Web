export function errorDetails(input: { title: string; error: string; context?: string; diagnosticRef?: string }) {
  const text = [
    input.title,
    ...(input.context ? [input.context] : []),
    `Erreur : ${input.error}`,
    ...(input.diagnosticRef ? [`Référence : ${input.diagnosticRef}`] : []),
  ].join("\n")
  return {
    text,
    prompt: [
      "Analysez pourquoi ce composant mAI Code a échoué dans le projet courant.",
      text,
      ...(input.diagnosticRef
        ? [
            `Recherchez l’entrée de journal serveur correspondant à la référence ${input.diagnosticRef} et examinez sa cause d’origine. Si les journaux serveur ne sont pas accessibles depuis cette session, indiquez-le et demandez l’entrée correspondante ; ne déduisez pas la cause à partir de la seule référence.`,
          ]
        : []),
      "Vérifiez la configuration locale et globale de mAI Code, le comportement au démarrage ou au chargement, les variables d’environnement ou identifiants requis, les dépendances et les journaux. Identifiez la cause racine et proposez un correctif. N’exposez aucun secret.",
    ].join("\n\n"),
  }
}
