# Retrait de l'application Wakies

À compter du **6 décembre 2026**, l'application **Wakies** et son espace
`/wakies` sont retirés de mAI. Le code, les routes, les réglages et les
intégrations de l'application sont supprimés.

## Ce qui change

- L'adresse `/wakies` n'est plus servie : elle répond comme une page absente.
- Les entrées Wakies disparaissent des menus, de la recherche globale, des
  notifications, des forfaits et des paramètres.
- Le tick de réplication des notifications Wakies n'est plus déclenché.

## Ce qui ne change pas

- **Les données déjà enregistrées restent dans PostgreSQL.** Les tables
  `Wakies*` et les migrations appliquées sont conservées : aucune migration de
  suppression n'est exécutée.
- Vibe, Quizzly, Blackline, le Site et mAI Web restent disponibles.
- Le mode Agent, les plugins, MCP et les autres applications ne sont pas
  concernés.

Les personnes qui avaient des tâches planifiées ou des conversations dans
Wakies doivent récupérer ce qu'elles souhaitent conserver avant le retrait ;
l'application ne sera plus accessible ensuite.
