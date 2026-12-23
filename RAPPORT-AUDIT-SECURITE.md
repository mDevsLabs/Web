# Rapport d’audit — bugs et vulnérabilités de sécurité

**Dépôt audité :** `/home/tusseaumathias/mAI`  
**Mode :** analyse statique en lecture seule. Aucun fichier modifié, aucun build, aucun test d’exécution, aucune migration lancée. Les constats ci-dessous sont donc des constats de code, à confirmer par des tests d’intégration avant correction définitive.

---

## 1. Synthèse priorisée

| # | Sévérité | Sujet | Statut |
|---|---|---|---|
| 1 | **Élevée** | Liaison arbitraire d’une installation GitHub App à partir du `installation_id` du callback OAuth | Confirmé dans le code |
| 2 | **Élevée** | Contournement de la 2FA TOTP par connexion OAuth | Confirmé dans le code |
| 3 | **Moyenne** | `PATCH /api/agent/schedules/[id]` accepte un `projectId` sans contrôle d’accès au projet | Confirmé dans le code |
| 4 | **Moyenne** | Corps JSON/texte non bornés sur de nombreuses routes API | Confirmé dans le code |
| 5 | **Moyenne / conditionnelle** | May : filtrage terminal par expressions régulières et validation navigateur limitée à l’URL initiale | Confirmé ; impact dépend de l’isolation réseau |
| 6 | **Moyenne / conditionnelle** | Forfait issu du JWT utilisé directement pour des quotas/paywalls dans plusieurs routes | Confirmé ; risque accru si un changement de forfait n’incrémente pas `token_version` |
| 7 | **Faible** | Écarts de gardes et défenses en profondeur : `may/devices` (réaffectation de jeton), `code/devices/[id]/directories`, callback OAuth connecteur si transaction absente | Confirmé, impact limité ou à confirmer |

---

## 2. Vulnérabilités confirmées

### V1 — Élevée — Liaison arbitraire d’une installation GitHub App avec le callback OAuth

**Fichiers :**

- `app/(chat)/api/integration/[provider]/oauth/callback/route.ts`, lignes ~100–133
- `lib/connectors/github/app-auth.ts`, lignes ~72–121
- `lib/integrations/tokens.ts`, lignes ~62–72

**Constat :**

Dans le callback OAuth des intégrations, lorsque le fournisseur est GitHub et qu’un paramètre `installation_id` est présent, le code :

1. vérifie seulement que `installation_id` est composé de chiffres ;
2. récupère les détails de l’installation avec les identifiants de l’application GitHub ;
3. crée ou met à jour une `IntegrationConnection` pour **l’utilisateur actuellement connecté** ;
4. marque la connexion avec `authKind: "github_app"` et stocke cet `installationId`.

Extrait déterminant :

```ts
if (
  provider === "github" &&
  installationId &&
  /^\d+$/.test(installationId)
) {
  const details = await fetchGitHubInstallationDetails(installationId);
  const stored = await storeConnection({
    ...
    provider: "github",
    providerAccountId: `inst:${installationId}`,
    userId: auth.userId,
  });
  ...
  installationId,
```

Aucun contrôle ne vérifie que :

- l’installation appartient à l’identité GitHub de l’utilisateur ;
- l’utilisateur a consenti à cette installation pendant ce flux ;
- l’installation n’est pas déjà liée à un autre compte mAI.

Or `lib/integrations/tokens.ts` utilise ensuite directement `installationId` pour générer un jeton d’installation GitHub :

```ts
if (row.authKind === "github_app" && row.installationId) {
  const inst = await getGitHubInstallationAccessToken(row.installationId);
  ...
  return { accessToken: inst.token, ... };
}
```

`getGitHubInstallationAccessToken()` fabrique un JWT d’application, puis appelle l’API GitHub pour obtenir un jeton d’installation sur l’ID fourni. Le `state`/`nonce` OAuth ne prouve que le fait que l’attaquant a initié un flux OAuth, pas qu’il possède ou administre l’installation ciblée.

**Scénario d’attaque :**

1. L’attaquant initie un flux de connexion GitHub App et récupère un `state` valide ainsi que le cookie `nonce`.
2. Il appelle le callback avec ces valeurs valides et un `installation_id` cible, par exemple une installation appartenant à une organisation victime.
3. Le callback enregistre cette installation sur le compte de l’attaquant.
4. Les outils GitHub utilisent le jeton d’installation généré pour cette installation et permettent à l’attaquant d’accéder aux dépôts autorisés par l’application GitHub App.

**Impact :** accès inter-comptes à des dépôts ou ressources GitHub d’une autre installation, selon les permissions accordées à l’application GitHub App. Le risque est maximal si l’application est installée sur des organisations et si les `installation_id` sont connus ou énumérables. Les identifiants d’installation ne sont pas des secrets et peuvent être visibles par des membres d’organisation ou via l’API GitHub.

**Recommandations :**

- Lier l’`installation_id` à l’état serveur du flux, ou vérifier explicitement que l’utilisateur peut accéder à cette installation via son jeton OAuth utilisateur (`GET /user/installations/{installation_id}` ou liste des installations accessibles).
- Refuser si l’installation est déjà associée à un autre utilisateur ou si l’identité GitHub ne correspond pas.
- Ajouter une contrainte d’unicité sur l’installation et une vérification de propriétaire dans `storeConnection`.
- Ne jamais générer de jeton d’installation à partir d’un identifiant non revérifié côté serveur.

---

### V2 — Élevée — Contournement de la 2FA TOTP par OAuth

**Fichiers :**

- `lib/auth/oauth/account-resolver.ts`, lignes ~180–252
- `app/(auth)/api/auth/oauth/[provider]/callback/route.ts`, lignes ~160–185
- `lib/auth/totp.ts` et routes TOTP associées

**Constat :**

La connexion par mot de passe vérifie `isUserTotpEnabled` et crée un challenge TOTP lorsque la 2FA est activée. Ce n’est pas le cas du flux OAuth.

`resolveOAuthLogin()` indique explicitement que les identités déjà liées sont connectées directement « sans OTP e-mail ni 2FA TOTP », puis applique le même comportement lorsqu’un e-mail vérifié correspond à un compte existant :

```ts
// 1. Identité déjà liée
if (existingLink) {
  ...
  const session = await issueSessionForUser(user);
  return { isNewUser: false, ok: true, ...session };
}
...
// 2. E-mail existant + emailVerified
if (existingUser) {
  ...
  const linked = await linkOAuthAccount({ ... });
  ...
  const session = await issueSessionForUser(existingUser);
  return { isNewUser: false, ok: true, ...session };
}
```

Le callback OAuth écrit ensuite directement `MAI_SESSION_COOKIE` avec le jeton retourné :

```ts
const resolved = await resolveOAuthLogin({ identity, provider });
...
response.cookies.set(MAI_SESSION_COOKIE, resolved.token, { ... });
```

Aucun challenge TOTP n’est créé ni vérifié, même si le compte cible a activé la 2FA.

**Impact :**

- Un utilisateur ayant activé TOTP peut être connecté sans second facteur en passant par un fournisseur OAuth déjà lié.
- Une identité OAuth liée automatiquement à un compte existant via un e-mail vérifié contourne également l’exigence TOTP de ce compte.
- En cas de compromission du compte fournisseur (ou d’une session OAuth), la protection TOTP du compte mAI n’est plus appliquée.

**Recommandations :**

- Après résolution OAuth, si `users.totp_enabled` est vrai, ne pas émettre de session complète : créer un challenge TOTP/step-up et ne poser le cookie de session qu’après validation.
- Exiger une réauthentification forte ou une confirmation TOTP avant toute liaison automatique d’un compte OAuth à un compte existant.
- Ne pas inscrire en commentaire ou en comportement que la connexion OAuth est exemptée de 2FA.

---

### V3 — Moyenne — IDOR d’affectation de projet sur la modification d’une tâche planifiée

**Fichiers :**

- `app/(chat)/api/agent/schedules/[id]/route.ts`, lignes ~66–122
- `lib/agent/contracts.ts`, lignes ~150–175
- `lib/agent/scheduler/execute.ts`, lignes ~107–140
- `lib/db/queries/projects.ts`, lignes ~402–430
- `app/(chat)/api/projects/[id]/route.ts`, lignes ~47–72

**Constat :**

La création d’une tâche planifiée valide le `projectId` avec `getProjectAccess`. Ce n’est pas le cas de `PATCH /api/agent/schedules/[id]`.

Le schéma de mutation accepte `projectId` :

```ts
patch: z.object({
  ...
  projectId: z.string().uuid().nullable().optional(),
  ...
})
```

La route PATCH récupère la tâche existante par propriétaire, puis transmet le patch à `mutateAgentSchedule` sans vérifier que l’utilisateur a accès au nouveau `projectId`. À l’exécution, `ensureScheduleChat()` crée la conversation planifiée avec ce `projectId` :

```ts
await saveChat({
  id: chatId,
  mode: "agent",
  projectId: params.schedule.projectId,
  ...
  userId: params.schedule.userId,
  visibility: "private",
});
```

Or `getProjectChats({ projectId })` sélectionne **toutes** les conversations du projet, sans filtre sur l’auteur, et la route `GET /api/projects/[id]` renvoie ces conversations aux membres du projet.

**Impact :**

Un utilisateur peut rattacher sa tâche planifiée à un projet tiers dont il connaît l’UUID. À l’exécution, une conversation contrôlée par l’attaquant est créée dans ce projet et apparaît dans les métadonnées des conversations récentes du projet. Cela constitue une écriture/association non autorisée dans l’espace d’un autre projet. Les lectures de contenu projet sont revalidées séparément dans les chargeurs de contexte, donc l’impact principal confirmé est l’injection et la pollution de l’espace projet, et non une lecture directe confirmée des données du projet.

**Recommandations :**

- Valider `projectId` avec `getProjectAccess` dans la création **et** dans chaque modification.
- Revalider l’accès au projet au moment de l’exécution de la tâche avant `saveChat`, et échouer fermé si l’accès a été perdu.
- Vérifier que le projet saisi correspond bien à un projet possédé ou partagé avec un rôle autorisé.

---

### V4 — Moyenne — Corps de requête non bornés avant parsing JSON/texte

**Exemples représentatifs :**

- `app/(chat)/api/site/assistant/route.ts`, ligne 178 : `request.json()` avant validation
- `app/(chat)/api/webhooks/connectors/[provider]/route.ts`, lignes 17–23 : `request.text()` lit tout le corps avant le contrôle `rawBody.length > 2_000_000`
- `app/(chat)/api/chat/route.ts`, ligne 59
- `app/(chat)/api/agent/route.ts`, ligne 120
- `app/(chat)/api/may/messages/route.ts`, ligne 98
- `app/(chat)/api/pages/route.ts`, ligne 107
- `app/(chat)/api/memory/import/route.ts`, ligne 60
- `app/(chat)/api/agent/schedules/route.ts`, ligne 62
- `app/(chat)/api/may/devices/route.ts`, ligne 73
- etc.

**Constat :**

De nombreuses routes appellent `await request.json()` ou `await request.text()` directement. La validation Zod, lorsqu’elle existe, intervient après que le corps complet a déjà été lu et décodé. Le helper borné existe déjà dans `lib/api/bounded-body.ts` (`readBoundedBody`, `readBoundedBodyBytes`, `readBoundedMultipart`) mais n’est pas utilisé partout.

Le cas des webhooks est particulièrement visible :

```ts
const rawBody = await request.text();
if (rawBody.length > 2_000_000) {
  return errorResponse(...);
}
```

Le contrôle de taille ne protège pas la lecture : tout le corps a déjà été chargé en mémoire avant le test.

`/api/site/assistant` est public, limité en débit mais parse encore le JSON sans plafond applicatif propre.

**Impact :**

- Consommation mémoire excessive par requêtes volumineuses.
- Pression CPU lors du parsing JSON/UTF-8.
- Risque de dégradation ou de crash d’instance, selon les limites imposées par l’hébergeur et la couche proxy.
- Les routes authentifiées restent exploitables par un compte valide ; la route publique d’assistant réduit la barrière à l’entrée.

**Recommandations :**

- Utiliser systématiquement `readBoundedBody()` avant `JSON.parse`/Zod, avec une limite adaptée à chaque route.
- Pour les webhooks, lire le corps via une lecture bornée avant vérification de signature et appliquer la limite pendant la lecture, pas après.
- Conserver `readBoundedMultipart()` pour les uploads.
- Ajouter un contrôle préalable de `Content-Length` lorsqu’il est présent, sans en faire l’unique barrière.

---

### V5 — Moyenne / conditionnelle — May : filtrage terminal et validation navigateur incomplets

**Fichiers :**

- `lib/may/computer/terminal.ts`, lignes ~49–126
- `lib/may/computer/browser.ts`, lignes ~189–260 et suite de la fonction
- `lib/may/computer/*` et politiques d’exécution associées

**Constat terminal :**

Les commandes sont vérifiées par une liste d’expressions régulières (`ABUSE_PATTERNS`, `BLOCKED_INFRA_PATTERNS`) avant exécution. Ce filtrage cherche des chaînes littérales : noms d’outils, adresses privées, noms de variables sensibles, `sudo`, etc.

Ce type de blacklist est contournable par :

- encodage ou découpage de chaînes dans le shell ;
- expansion de variables ou substitution de commande ;
- indirection par script/fichier téléchargé ;
- résolution DNS ou redirections réseau non visibles dans la commande initiale.

La vraie barrière doit donc être l’isolation du conteneur et l’absence d’accès réseau aux ressources sensibles.

**Constat navigateur :**

`computerBrowserAction()` valide l’URL initiale avec `validatePublicBrowserUrl()`. Ensuite, l’interaction est déléguée à Chromium. Les redirections HTTP, requêtes déclenchées par JavaScript, clics et soumissions peuvent atteindre d’autres destinations que l’URL initiale. Le serveur ne revalide pas chaque navigation ou requête sortante avant qu’elle ne soit effectuée ; l’URL finale est relue après coup pour l’affichage ou le journal.

**Impact :**

- Si le conteneur May peut joindre des adresses privées, la boucle locale, un service interne ou une adresse de métadonnées, le navigateur ou le terminal peut devenir un vecteur SSRF/accès interne.
- Le filtrage par regex donne une fausse impression de protection mais ne constitue pas une frontière de sécurité.
- L’impact est atténué si l’environnement d’exécution impose une isolation réseau réelle, un proxy sortant filtré et un blocage des plages privées/link-local.

**Recommandations :**

- Imposer une politique réseau au niveau de l’infrastructure d’exécution : refus des plages privées, loopback, link-local, métadonnées et DNS internes, proxy sortant obligatoire.
- Pour le navigateur, intercepter et valider chaque requête/navigation ou faire passer le trafic par un proxy applicatif contrôlé côté serveur.
- Revalider l’URL finale et les redirections avant toute action supplémentaire.
- Ne pas considérer les regex de commandes comme une barrière suffisante ; privilégier les capacités du conteneur, les utilisateurs non privilégiés, les systèmes de fichiers en lecture seule et les limites de ressources.

---

### V6 — Moyenne / conditionnelle — Forfait JWT utilisé pour des quotas et paywalls

**Fichiers :**

- `lib/auth/session.ts`, lignes ~418–443 et ~891–917
- `lib/chat/auth.ts` (`resolveAuthoritativeTier`, `resolveEffectiveUserTier`)
- Exemples de routes concernées :
  - `app/(chat)/api/pages/route.ts`
  - `app/(chat)/api/memory/route.ts`
  - `app/(chat)/api/deep-research/route.ts`
  - `app/(chat)/api/connectors/index/sync/route.ts`
  - `app/(chat)/api/projects/[id]/route.ts`

**Constat :**

Le chemin rapide de résolution de session reconstruit l’utilisateur notamment avec :

```ts
limit: getTierChatWeeklyLimit(payload.tier),
tier: payload.tier || "Free",
```

et renvoie ce `localUser` après vérification de la révocation et de la version de session via l’état de compte. Le forfait dans le JWT est donc utilisé tel quel jusqu’à expiration ou changement de version.

Plusieurs routes utilisent directement `session.user.tier` ou `user.tier` pour calculer des limites, quotas ou autorisations, sans passer par `resolveEffectiveUserTier()` ni relire la base.

**Nuance importante :**

Le chemin applicatif de changement de forfait (`finalizeTierChange`, `lib/auth/server/plans.ts`) incrémente `token_version`, ce qui invalide les sessions existantes. Le risque est donc limité aux cas où :

- une écriture de `users.tier` se produit hors de ce chemin ;
- une procédure externe, une migration ou une correction manuelle modifie le forfait sans incrémenter `token_version` ;
- un ancien jeton ou un cache d’état de compte est encore actif ;
- de nouveaux chemins oublient d’utiliser `resolveEffectiveUserTier`.

**Impact :**

Dans ces cas, un compte rétrogradé pourrait conserver temporairement des quotas ou fonctionnalités payantes, ou un compte dont le forfait a changé pourrait recevoir des limites incohérentes. Les routes qui relisent la base ne sont pas concernées.

**Recommandations :**

- Pour toute décision d’autorisation, de quota ou de paywall, résoudre le forfait depuis la base ou l’autorité serveur (`resolveEffectiveUserTier`), jamais uniquement depuis `session.user.tier`.
- Garantir que toute mutation de `users.tier` incrémente `token_version` et actualise l’état en cache.
- Ajouter un test vérifiant qu’une rétrogradation invalide immédiatement les accès aux quotas supérieurs.

---

## 3. Points faibles / bugs secondaires

### 3.1 — Faible — Réaffectation possible d’un jeton d’appareil May

`app/(chat)/api/may/devices/route.ts` utilise un `onConflictDoUpdate` sur le jeton d’appareil et réassigne le `userId` à l’appelant. Si un jeton d’appareil d’un autre utilisateur est connu ou fuité, il peut être écrasé/réaffecté plutôt que refusé.

**Recommandation :** refuser un conflit de jeton appartenant à un autre utilisateur ou exiger une preuve de possession ; ne jamais transférer silencieusement la propriété d’un jeton push.

### 3.2 — Faible — Garde de forfait / de flag manquante sur `directories`

`app/api/code/devices/[id]/directories/route.ts` ne semble pas appliquer `requireRemoteControlAccess` ni le flag `cli.devices`, contrairement à `files/route.ts`. La route reste limitée aux appareils possédés par l’utilisateur, mais elle constitue un contournement partiel du paywall ou du feature flag.

**Recommandation :** aligner la garde sur les autres routes du même domaine.

### 3.3 — Faible — Callback OAuth connecteur si la transaction PKCE est absente

Dans le flux OAuth des connecteurs, `consumeConnectorOAuthTransaction` peut retourner `null` et le callback poursuit malgré tout l’échange de code sans `codeVerifier` valide. Pour les fournisseurs exigeant PKCE, cela conduit à un échec fonctionnel plutôt qu’à un contournement direct, mais le comportement devrait être refusé explicitement et journalisé.

**Recommandation :** si la transaction est absente ou expirée, retourner une erreur OAuth et ne jamais tenter l’échange de jeton.

### 3.4 — Écart fonctionnel à confirmer — Quota journalier des stories Vibe

Le quota journalier des stories Vibe semble actuellement neutralisé (`getTierDailyStoryLimit` retourne `null`), alors que les règles produit documentées prévoient une limite par forfait. À vérifier pour distinguer une désactivation volontaire temporaire d’une régression.

---

## 4. Contrôles solides observés

L’audit a également confirmé plusieurs protections correctement conçues :

- **Sessions et révocation :** vérification HS256, `token_version`, comptes bloqués, révocation distribuée, distinction entre chemin rapide et résolution stricte.
- **OAuth :** PKCE, état/nonce consommés atomiquement, liste d’hôtes autorisés, redirections contrôlées, vérification d’e-mail vérifié selon les fournisseurs.
- **2FA hors OAuth :** le flux mot de passe crée bien un challenge TOTP et vérifie `isUserTotpEnabled`.
- **Protection SSRF :** `safe-fetch` et `ssrf.ts` valident protocoles, hôtes, résolution DNS/IP, redirections et tailles ; les téléchargements navigateur May utilisent `safeFetchBuffer` avec redirections revalidées.
- **Uploads et stockage privé :** multipart borné, sniffing binaire, quotas réservés atomiquement, noms/clés dérivés du type validé, proxy de stockage avec contrôle propriétaire/projet, `nosniff` et `Content-Disposition`.
- **Partage public de chats et pages :** jetons aléatoires hachés, exclusion des chats PIN/archivés, rendu Markdown avec `html: false`, contrôle `enabled` et `revokedAt` pour les pages publiques.
- **Contrôles d’accès aux projets :** garde centralisée `getProjectAccess`, requêtes paramétrées, et la plupart des mutations vérifient propriétaire ou rôle ; le trou identifié est spécifiquement le PATCH de tâche planifiée.
- **Agents et planification :** contrôle de propriété du chat d’exécution, revalidation du forfait et du quota, outils MCP/skills filtrés par utilisateur, approbations liées aux paramètres persistés.
- **Webhooks :** signatures HMAC vérifiées en comparaison temps constant, comportement fail-closed sur secret absent.
- **Vibe :** jeton local à durée courte, vérification de type/issuer/audience, liste blanche de préfixes du relais, rejet de segments dangereux, forfait relu depuis la base dans les stories.
- **SQL :** pas d’interpolation brute ou d’injection évidente dans les requêtes examinées ; usage paramétré de Drizzle et de `sql` avec jointures.

---

## 5. Limites de l’audit

Cet audit est statique et non exhaustif. N’ont pas été vérifiés en profondeur :

- l’ensemble des routes et composants Quizzly ;
- l’intégralité du backend Vibe et des workers cron ;
- les zones Blackline et les composants de jeu ;
- les éditeurs, l’export, les artefacts et certains handlers MCP/outils ;
- les dépendances et vulnérabilités connues ;
- la configuration réelle de déploiement (isolation réseau, secrets, proxies, limites d’hébergeur).

En particulier, le niveau réel de gravité de **V5** dépend directement de l’isolation réseau de l’environnement d’exécution May, qui n’est pas démontrée par le code analysé.

---

## 6. Ordre de correction recommandé

1. **Corriger immédiatement V1** : vérifier l’appartenance de l’installation GitHub à l’utilisateur et empêcher toute liaison croisée.
2. **Corriger V2** : imposer un challenge TOTP/step-up après OAuth lorsque le compte cible a la 2FA activée.
3. **Corriger V3** : valider `projectId` lors du PATCH et de l’exécution des tâches planifiées.
4. **Généraliser les lectures bornées** (V4) sur toutes les routes API.
5. **Renforcer l’isolation et la validation réseau de May** (V5), indépendamment des filtres regex.
6. **Rendre le forfait autoritatif côté serveur** pour toutes les décisions de quota/paywall (V6).
7. Traiter les points mineurs et ajouter des tests de non-régression sur chaque correctif.
