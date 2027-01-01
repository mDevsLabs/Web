## [API](https://mai-officiel.vercel.app/docs/build/api)

mAICLI expose une API HTTP depuis son serveur.

Utilisez d'abord vos outils intégrés (y compris `tools.mai.*` et les autres
espaces de noms du Code Mode dans `search(...)`). Ne vous repliez sur
`fetch("mai-code:///api/...")` que pour ce qu'ils ne couvrent pas. Il atteint ce
serveur mAICLI, déjà authentifié, et utilise le répertoire de la session.
`current` à la place d'un identifiant de session désigne la session appelante :

```js
const session = await (await fetch("mai-code:///api/session/current")).json()
```

Lisez `skill://mai/api.md` pour les points de terminaison disponibles, puis le
fichier vers lequel il pointe pour le groupe dont vous avez besoin. Seul le
sous-ensemble sélectionné listé ici est exposé par `mai-code://`, et les corps
de requête en chaîne utilisent par défaut `Content-Type: application/json`.
