## Localisation

- Ne codez JAMAIS en dur dans le code de production des chaînes anglaises visibles par l'utilisateur. Utilisez TOUJOURS une clé i18n pour les valeurs par défaut des composants, les textes visibles, les textes indicatifs, les libellés accessibles, les infobulles, les boîtes de dialogue, les notifications, les états vides et les erreurs affichées.
- Le développement de fonctionnalités n'ajoute que des chaînes sources anglaises. Laissez les clés des autres langues absentes pour que le repli anglais s'applique à l'exécution ; les traductions arrivent séparément, après relecture linguistique.
- Affichez les textes qui dépendent d'un nombre avec `plural(baseKey, count, params)`. Ne sélectionnez ni ne passez jamais les variantes `.zero`, `.one`, `.two`, `.few`, `.many` ou `.other` à `t(...)` ; `pluralForm(...)` est réservé aux composants qui animent des formes grammaticales précises.
- Lorsque vous migrez un texte existant vers l'i18n, préservez le texte anglais à l'octet près, sauf si la tâche demande explicitement de le changer.
- Ne modifiez JAMAIS un texte anglais ou une clé anglaise existants pour faciliter une traduction. L'anglais est un texte source volontaire, rédigé par des concepteurs ; adaptez autour de lui les traductions et la mécanique i18n.
- Utilisez `tDynamic(...)` lorsqu'un texte source anglais généré à l'exécution possède des équivalents à clés dans d'autres langues. Ne branchez pas le code des fonctionnalités sur la langue active.
- Ne traduisez pas uniquement à partir des connaissances d'un modèle. Vérifiez la terminologie et la grammaire avec les données de locales et de pluriels Unicode CLDR, les guides de style et la terminologie de localisation de Microsoft, les recommandations et interfaces localisées d'Apple, les guides de style de Mozilla, Mozilla Pontoon et le corpus de localisation de Firefox sur `github.com/mozilla-l10n/firefox-l10n`.
- Pour la terminologie destinée aux développeurs, préférez l'usage établi dans la communauté de la langue cible aux traductions littérales. Recoupez les localisations maintenues de Firefox, KDE et VS Code, avec au moins deux corpus indépendants si possible. Conservez les anglicismes et acronymes établis au lieu d'inventer des termes inconnus.
- Traduisez des phrases d'interface entières dans leur contexte plutôt que de substituer des mots d'un glossaire. Contrôlez la cohérence des notions récurrentes et examinez chaque valeur restée identique à l'anglais ; ne la conservez que s'il s'agit volontairement d'un nom de produit, de fournisseur ou d'outil, d'une URL, d'un élément de code, d'une touche de clavier, d'un acronyme, d'un nom de ressource ou d'un emprunt établi.
- Consignez les corpus utilisés et signalez dans les notes de relecture toute terminologie incertaine ou régionale.
- Consultez également l'autorité linguistique ou le dictionnaire officiel de la langue visée (par exemple la RAE ou Fundéu, FranceTerme, Duden, le TDK, Kotus, Språkrådet, le Rada Języka Polskiego ou PWN, les académies de langue russe et arabe, l'orthographe ukrainienne, les dictionnaires du ministère de l'Éducation de Taïwan ou la Société royale de Thaïlande). Considérez le dictionnaire anglais comme la référence sémantique et préservez les variables, les identifiants de code, les noms de produits et les libellés de clavier.

## État

- Modélisez les cycles de vie des composants par des machines à états explicites plutôt que par des combinaisons de booléens, d'options ou d'indicateurs. Un composant qui accepte une valeur contrôlée garde une seule source de vérité, avec un mode explicite `controlled | uncontrolled` dans sa machine, et conserve la compatibilité de son API publique de propriétés. Précédent : `src/hooks/list-machine.ts`.

## Stabilité de la chronologie

- Les composants et styles partagés doivent garder stables les chronologies défilantes et virtualisées : un sélecteur `:has()` portant sur un élément susceptible de contenir une liste se termine à l'élément `:has()`, `:has()` ne sélectionne jamais sur `style`, et le code qui déplace le focus dans un conteneur défilant passe `preventScroll: true`, sauf si le lecteur doit voir ce contrôle immédiatement.

## Typographie

- Utilisez les métriques typographiques partagées au lieu de recopier les interlignes des exports de maquettes : `--line-height-tight` vaut `12px`, `--line-height-compact` `16px` et `--line-height-base` `20px`.
- Le texte Inter en `13px` doit utiliser au moins l'interligne compact de `16px`. Une boîte de ligne pleine de `13px` peut rogner `g`, `j`, `p`, `q` et `y` lorsque le texte ou un parent tronque ou masque le débordement.
- Réservez `line-height: 1` et `leading-none` aux glyphes non textuels, aux icônes ou aux éléments d'affichage examinés volontairement. Ne compensez pas le texte par des transformations, des marges négatives ou des astuces de découpe.
- `TextShimmer` hérite des métriques de police. Placez les surcharges typographiques sur son parent lorsqu'elles doivent primer sur les valeurs par défaut du composant.
- Utilisez `var(--font-family-sans)` ou `var(--font-family-mono)` et leurs alias, jamais une famille écrite en dur, et n'ajoutez jamais de fichiers de police ni de règles `@font-face` dans les feuilles de style des composants.
