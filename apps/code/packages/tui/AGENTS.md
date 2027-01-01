# Expérimentations de la TUI

- Les expérimentations d'interface temporaires et facultatives vont dans le registre `experiments` de `src/component/dialog-experiments.tsx`, avec un comportement conditionné par la clé `config.experimental` correspondante.
- Le mécanisme des expérimentations est une infrastructure permanente. Conservez le registre, la boîte de dialogue, l'enregistrement des réglages, la gestion de l'activation et le point d'entrée dans l'interface, même lorsqu'aucune expérimentation n'est active.
- Pérenniser une expérimentation consiste à retirer uniquement son entrée de registre et sa condition propre, afin de rendre le comportement inconditionnel. L'abandonner consiste à retirer son entrée, sa condition et le comportement expérimental.
- Ne supprimez pas et ne simplifiez pas l'infrastructure réutilisable des expérimentations parce que le registre est vide. Ce registre vide est volontaire et prêt pour de futures expérimentations : ce n'est pas du code mort.
