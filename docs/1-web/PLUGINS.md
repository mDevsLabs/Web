# API publiques utilisées par les plugins

Ces plugins n'exigent pas de clé API. Ils effectuent uniquement des requêtes
HTTPS GET vers les domaines fixes déclarés dans `lib/plugins/shared/public-api.ts`
(ou `lib/plugins/shared/open-meteo.ts` pour la météo et la qualité de l'air).

> Les plugins qui **se connectent au compte d'un utilisateur** (Google, GitHub,
> Discord, Notion, Vercel…) ne relèvent pas de ce fichier : leur flux OAuth ou
> leur jeton personnel, leurs portées et leurs variables sont décrits dans
> [INTEGRATIONS.md](INTEGRATIONS.md). Pour le système central unifié **mAI Tools
> 1.0.0** (Native Apps, Applications de la communauté, Bots, permissions granulaires et audit),
> voir [MAI_TOOLS.md](MAI_TOOLS.md).

## Packs publics et locaux (catalogue consolidé)

| Plugin | Contenu / Sources | Configuration |
| --- | --- | --- |
| Orientation & Établissements (`orientation`) | `data.enseignementsup-recherche.gouv.fr` (`fr-esr-parcoursup`), `data.education.gouv.fr` (`fr-en-annuaire-education`) | Aucune clé ; `PUBLIC_API_CONTACT_EMAIL` facultatif. |
| data.gouv & Géo API (`data-gouv-geo`) | `www.data.gouv.fr/api/1/datasets`, `geo.api.gouv.fr` | Aucune clé ; `PUBLIC_API_CONTACT_EMAIL` facultatif. |
| Gallica (BnF) (`gallica`) | `gallica.bnf.fr/SRU` (SRU v1.2, Dublin Core & plein texte OCR) | Aucune clé ; `PUBLIC_API_CONTACT_EMAIL` facultatif. |
| Recherche scientifique (`recherche-scientifique`) | PubMed (`eutils.ncbi.nlm.nih.gov`), arXiv (`export.arxiv.org`), Crossref (`api.crossref.org`), OpenAlex (`api.openalex.org`), Semantic Scholar (`api.semanticscholar.org`) | Aucune clé ; `PUBLIC_API_CONTACT_EMAIL` recommandé (pool poli Crossref/OpenAlex et identification NCBI `email`/`tool`). |
| Wikimedia (`wikimedia`) | Wikipédia (`*.wikipedia.org`), Wikidata (`www.wikidata.org`), Wiktionnaire | Aucune clé ; `PUBLIC_API_CONTACT_EMAIL` facultatif. |
| Statistiques (`statistiques`) | Eurostat (`ec.europa.eu`), Banque mondiale (`api.worldbank.org`) | Aucune clé ; sorties bornées. |
| Météo & Qualité de l'air (`meteo`) | Open-Meteo (`geocoding-api`, `api`, `air-quality-api.open-meteo.com`) | Aucune clé. |
| Culture & Œuvres (`culture-oeuvres`) | Open Library (`openlibrary.org`), MusicBrainz (`musicbrainz.org`), TVmaze (`api.tvmaze.com`) | Aucune clé ; TVmaze (CC BY-SA) attribué explicitement. |
| Dev Open Source & Veille (`dev-opensource`) | GitLab public (`gitlab.com`), PyPI & Crates.io, Stack Exchange (`api.stackexchange.com`), Hacker News (`hn.algolia.com`) | Aucune clé ; seuls les projets GitLab `public` sont lus. |
| Boîte à outils Dev & Web (`dev-web-toolbox`) | JSON, URL, Regex, JWT, Codec/SHA-256, CSV | 100 % local (`network: "none"`). |
| Mobilité & Cartes ouvertes (`mobilite-cartes`) | `transport.data.gouv.fr`, OpenStreetMap / Nominatim | Aucune clé. |
| Open Food Facts (`open-food-facts`) | `world.openfoodfacts.org` | Déclarer `PUBLIC_API_CONTACT_EMAIL` en production. |
| Jours fériés internationaux (`fr-holidays`) | Calcul local FR + `nagerholidays.com` | Aucune clé. |
| NASA Espace (`nasa`) | `images-api.nasa.gov`, `api.nasa.gov` | Aucune clé (ou clé publique `DEMO_KEY`). |

## Alias de compatibilité

Les anciens identifiants fusionnés (`weather`, `air-quality`, `wikipedia`,
`wikidata`, `wiktionary`, `arxiv`, `crossref`, `openalex`, `semantic-scholar`,
`eurostat`, `world-bank`, `json-toolbox`, `web-toolbox`, `hackernews`,
`stack-exchange`, `pypi`, `gitlab-public`, `musicbrainz`, `tvmaze`,
`open-library`, `mobilite-fr`, `openstreetmap`) restent résolus côté serveur via
`PLUGIN_ID_ALIASES` dans `lib/plugins/core/catalog.ts`, avec redirection depuis
`/tools/plugins/[ancienId]` vers l'identifiant canonique. Les identifiants
d'outils (`tool.id`) existants sont inchangés. La migration SQL
`0163_merge_public_plugins.sql` met à jour `PluginInstallation`, `WakiesWakie`
et `WakiesConversation` de façon idempotente.

## Garde-fous communs

`PUBLIC_API_CONTACT_EMAIL` est une coordonnée non secrète (ex.
`support@example.com`). Aucun secret n'est requis pour ces services publics.

Les outils bornent leurs entrées, la pagination et les réponses, appliquent un
délai réseau commun et refusent les redirections. Les lectures publiques
passent par un cache mémoire de 5 minutes (200 entrées / 16 Mo maximum, clé URL
+ en-têtes) qui ne s'applique jamais aux connecteurs autorisés par utilisateur
(`authorized-api.ts`).
