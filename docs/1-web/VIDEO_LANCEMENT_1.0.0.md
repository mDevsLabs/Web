# Vidéo d'introduction — mAI 1.0.0

Six prompts autonomes de **15 secondes** pour une vidéo totale de **1 minute 30 secondes** (90 s).

## Spécifications communes

- **Durée totale** : 1 min 30 s — 6 séquences de 15 secondes.
- **Format** : 16:9, 1920 × 1080 (export 4K accepté), 24 images par seconde.
- **Direction artistique** : sobre et premium ; base achromatique (charbon profond et blanc cassé) ; seule couleur admise, le dégradé du logo mAI (rouge → orange → jaune → vert → bleu).
- **Logo officiel** : `public/logo.png` — « M » ondulé multicolore sur fond blanc.
- **Voix off** : française, calme et assurée. **Musique** : électronique douce et inspirante, sound design discret.
- **À éviter** : logos ou noms de fournisseurs tiers (Google, OpenAI, OpenRouter, etc.), textes autres que ceux indiqués, logo déformé ou recoloré.
- **Conseil de production** : les générateurs vidéo déforment souvent les logos. Réservez l'emplacement indiqué dans le prompt, puis incrustez le fichier officiel `public/logo.png` au montage quand le logo est marqué **OUI**.

## Récapitulatif du logo par prompt

| Prompt | Timecode | Logo | Emplacement |
| --- | --- | --- | --- |
| 1 | 0:00–0:15 | **OUI** | Logo officiel centré, plan final |
| 2 | 0:15–0:30 | **OUI** | Petit logo dans l'en-tête de l'interface |
| 3 | 0:30–0:45 | **NON** | — |
| 4 | 0:45–1:00 | **OUI** | Filigrane discret en bas à droite |
| 5 | 1:00–1:15 | **NON** | — |
| 6 | 1:15–1:30 | **OUI** | Logo officiel centré + URL finale |

**Le logo est donc présent sur les prompts 1, 2, 4 et 6.**

---

## Prompt 1 — 0:00–0:15 — Ouverture : le logo prend vie

- **Durée** : 15 secondes.
- **Logo** : **OUI** — logo officiel mAI centré, révélé à la fin et maintenu au moins 5 secondes.
- **Prompt à copier** :

```text
Vidéo d'introduction premium pour la plateforme d'IA mAI, version 1.0.0. Durée exacte : 15 secondes. Format 16:9, 1920x1080, 24 images par seconde. Fond de studio sombre et épuré (charbon profond), puis transition vers un blanc cassé lumineux. Des rubans de lumière fluides aux couleurs du logo mAI (rouge, orange, jaune, vert, bleu) tourbillonnent dans l'espace, dessinent la lettre « M » ondulée, puis se figent pour révéler le logo officiel mAI : un M multicolore en dégradé sur fond blanc, parfaitement net et non déformé. Mouvement de caméra lent : léger travelling avant, puis arrêt sur le logo. Titre sous le logo : « mAI 1.0.0 ». Sous-titre : « Conversez. Créez. Agissez. ». Style sobre et haut de gamme, éclairage doux, aucune interface tierce, aucun texte autre que ceux indiqués, aucun logo autre que le logo mAI. Le logo officiel occupe le centre de l'image pendant les 5 dernières secondes. Voix off française, calme et assurée : « Voici mAI 1.0.0. Une seule plateforme pour converser, créer et agir. »
```

- **Texte à l'écran** : « mAI 1.0.0 » puis « Conversez. Créez. Agissez. ».
- **Voix off** : « Voici mAI 1.0.0. Une seule plateforme pour converser, créer et agir. »

---

## Prompt 2 — 0:15–0:30 — Chat, Agent et Plan

- **Durée** : 15 secondes.
- **Logo** : **OUI** — petit logo officiel mAI dans l'en-tête supérieur gauche de l'interface.
- **Prompt à copier** :

```text
Vidéo produit premium présentant les trois modes de la plateforme mAI 1.0.0. Durée exacte : 15 secondes. Format 16:9, 1920x1080, 24 images par seconde. Fond sombre élégant, interface d'application moderne et épurée en noir et blanc avec de fins accents aux couleurs du logo mAI. Une fenêtre d'ordinateur portable flotte au centre ; l'interface passe fluidement d'un mode à l'autre en trois temps : « Chat » avec une conversation claire, « Agent » avec une tâche qui s'exécute en plusieurs étapes, puis « Plan » avec une liste d'étapes structurée et un bouclier de lecture seule. Chaque mode est accompagné d'une carte en verre dépoli flottante portant son nom exact : « Chat », « Agent », « Plan ». Un petit logo officiel mAI multicolore reste fixe et net dans l'en-tête en haut à gauche de l'interface. Mouvement de caméra doux et latéral, transitions fluides, aucun texte autre que « Chat », « Agent », « Plan », « mAI 1.0.0 » et « Lecture seule ». Aucun logo tiers. Voix off française posée : « Chat pour échanger. Agent pour exécuter. Plan pour préparer chaque étape en toute sécurité. »
```

- **Texte à l'écran** : « Chat », « Agent », « Plan », « Lecture seule », « mAI 1.0.0 ».
- **Voix off** : « Chat pour échanger. Agent pour exécuter. Plan pour préparer chaque étape en toute sécurité. »

---

## Prompt 3 — 0:30–0:45 — La génération mAI-3

- **Durée** : 15 secondes.
- **Logo** : **NON** — aucun logo à l'écran, focus sur les modèles.
- **Prompt à copier** :

```text
Vidéo produit abstraite et haut de gamme pour la famille de modèles mAI-3. Durée exacte : 15 secondes. Format 16:9, 1920x1080, 24 images par seconde. Fond sombre profond avec de fines particules lumineuses et des formes de verre translucide en mouvement. Deux groupes de cartes holographiques apparaissent et s'alignent avec élégance : d'abord la gamme Cloud « mAI-3-Opal », « mAI-3-Apex », « mAI-3-Omni » avec la mention « Cloud 1M » ; puis la gamme Open Source « mAI-3-OSS », « mAI-3-Coder-OSS », « mAI-3-Omni-OSS » avec la mention « Open Source 256K ». Les couleurs des reflets reprennent le dégradé rouge, orange, jaune, vert et bleu de la marque mAI, sans afficher de logo. Titre en tête : « mAI-3 ». Mouvement de caméra orbital lent, mise au point progressive, aucune marque tierce, aucun texte autre que les noms des modèles, « mAI-3 », « Cloud 1M » et « Open Source 256K ». Voix off française : « La génération mAI-3 arrive : Opal, Apex et Omni dans le cloud, et la gamme open source 256K. »
```

- **Texte à l'écran** : « mAI-3 », les six noms de modèles, « Cloud 1M », « Open Source 256K ».
- **Voix off** : « La génération mAI-3 arrive : Opal, Apex et Omni dans le cloud, et la gamme open source 256K. »

---

## Prompt 4 — 0:45–1:00 — mAI Tools et l'écosystème

- **Durée** : 15 secondes.
- **Logo** : **OUI** — filigrane officiel discret en bas à droite pendant toute la séquence.
- **Prompt à copier** :

```text
Vidéo produit premium présentant mAI Tools, le système central d'applications de mAI 1.0.0. Durée exacte : 15 secondes. Format 16:9, 1920x1080, 24 images par seconde. Fond charbon profond avec une grille lumineuse en perspective. Au centre, un tableau de bord épuré intitulé « mAI Tools » ; autour de lui, des cartes d'applications en verre dépoli orbitent lentement et rejoignent le centre : « Vibe », « BlackWorld », « Quizzly », « Site », « Community Apps », « Skills », « MCP ». De petits boucliers de permissions lumineux apparaissent brièvement sur chaque carte. Caméra en travelling arrière puis retour vers le centre, transitions douces, reflets aux couleurs du logo mAI. Un petit logo officiel mAI en filigrane reste fixe et net en bas à droite. Texte principal : « mAI Tools », sous-titre : « Toutes vos applications, un contrôle clair ». Aucun logo tiers, aucune interface surchargée. Voix off française : « Toutes vos applications réunies dans mAI Tools, avec des permissions claires et un contrôle total. »
```

- **Texte à l'écran** : « mAI Tools », « Toutes vos applications, un contrôle clair », noms des cartes.
- **Voix off** : « Toutes vos applications réunies dans mAI Tools, avec des permissions claires et un contrôle total. »

---

## Prompt 5 — 1:00–1:15 — Cloud, Desktop et local

- **Durée** : 15 secondes.
- **Logo** : **NON** — aucun logo à l'écran.
- **Prompt à copier** :

```text
Vidéo produit premium sur la continuité entre le cloud et le bureau pour mAI 1.0.0. Durée exacte : 15 secondes. Format 16:9, 1920x1080, 24 images par seconde. Studio minimaliste gris anthracite et blanc cassé. Un ordinateur portable élégant au centre affiche l'application de bureau mAI Desktop : d'un côté une interface de conversation, de l'autre un panneau de travail local avec du code et un terminal, reliés par des filaments lumineux aux couleurs du logo mAI. Autour, trois appareils apparaissent en fondu : un ordinateur de bureau, une tablette et un smartphone, chacun affichant une interface épurée. Texte à l'écran : « mAI Desktop », « Local ou Cloud », « Windows · macOS · Linux · Mobile ». Mouvement de caméra fluide et circulaire, lumière douce, aucun logo affiché, aucune marque tierce, aucun texte superflu. Voix off française : « Sur le web ou sur votre bureau, mAI travaille avec vous, même sur vos tâches locales. »
```

- **Texte à l'écran** : « mAI Desktop », « Local ou Cloud », « Windows · macOS · Linux · Mobile ».
- **Voix off** : « Sur le web ou sur votre bureau, mAI travaille avec vous, même sur vos tâches locales. »

---

## Prompt 6 — 1:15–1:30 — Signature finale et appel à l'action

- **Durée** : 15 secondes.
- **Logo** : **OUI** — grand logo officiel mAI centré, tenu jusqu'à la fin.
- **Prompt à copier** :

```text
Plan de clôture premium pour la plateforme d'IA mAI 1.0.0. Durée exacte : 15 secondes. Format 16:9, 1920x1080, 24 images par seconde. Fond blanc cassé lumineux puis halo sombre discret en transition. Les rubans lumineux rouge, orange, jaune, vert et bleu convergent doucement vers le centre et forment le logo officiel mAI : un M ondulé multicolore parfaitement net sur fond blanc. Une fois le logo stabilisé, le titre « mAI 1.0.0 » apparaît en dessous, puis la signature « Conversez. Créez. Agissez. ». En bas de l'écran, une ligne discrète affiche « mai-officiel.vercel.app » et un bouton sobre « Découvrir mAI 1.0.0 ». Caméra fixe, léger zoom avant très lent, aucune déformation du logo, aucun logo ou texte tierce. Le logo officiel reste centré et immobile pendant les 6 dernières secondes. Voix off française chaleureuse : « mAI 1.0.0 est disponible. Conversez, créez et agissez avec une seule intelligence. »
```

- **Texte à l'écran** : « mAI 1.0.0 », « Conversez. Créez. Agissez. », « mai-officiel.vercel.app », « Découvrir mAI 1.0.0 ».
- **Voix off** : « mAI 1.0.0 est disponible. Conversez, créez et agissez avec une seule intelligence. »

---

## Montage et incrustation du logo

1. Générer les six séquences séparément avec leur prompt et vérifier que chacune dure 15 secondes.
2. Assembler dans l'ordre : 1 → 2 → 3 → 4 → 5 → 6, avec des transitions fondu enchaîné de 0,3 à 0,5 seconde.
3. Incruster `public/logo.png` sur les prompts **1, 2, 4 et 6** aux emplacements indiqués :
   - prompt 1 : logo centré, plan final ;
   - prompt 2 : petit logo fixe en haut à gauche de l'interface ;
   - prompt 4 : filigrane discret en bas à droite ;
   - prompt 6 : logo centré, maintenu jusqu'à la fin.
4. Ne pas ajouter le logo sur les prompts 3 et 5.
