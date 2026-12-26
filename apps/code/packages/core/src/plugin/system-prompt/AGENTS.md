# Prompts système

La plupart des prompts de ce répertoire remplacent le prompt de base `packages/core/src/session/runner/prompt/system.txt` (voir `packages/core/src/plugin/optimize.ts` ; `anthropic.txt`, `meta.txt` et `kimi.txt` s'y ajoutent à la fin, et `meta-ember.txt` s'insère après sa première ligne).

Lorsque vous mettez à jour des instructions générales dans `system.txt` ou dans l'un des prompts de remplacement d'ici (règles `# Harness`, `<system-update>`, `<background-result>`, `${MAI_CODE_TOOL_GUIDANCE}` ou `# Working in codebases`), mettez aussi à jour les autres prompts de remplacement de ce répertoire pour qu'ils restent cohérents.
