-- BlackWorld 2.0 : étendre store_items.kind pour les cosmétiques (skin / outfit).
--
-- La migration 004 crée `kind CHECK (kind IN ('weapon','shot','kill'))` ;
-- les migrations 006/007 insèrent désormais des `kind` `skin` et `outfit`.
-- Sans élargir la contrainte, ces INSERT échouent en 23514.
--
-- Idempotente, additive, non destructive : la contrainte est retirée puis
-- réajoutée plus large (jamais de DROP TABLE / DROP COLUMN / TRUNCATE), dans
-- une seule transaction par migration (cf. scripts/migrate.mjs).
--
-- NOTE : `kind` n'est PAS une frontière de sécurité — la progression est
-- locale et explicitement « pas une économie serveur anti-triche »
-- (cf. docs/6-blackline). La normalisation appartient à lib/game/shop-catalog.js.

ALTER TABLE store_items DROP CONSTRAINT IF EXISTS store_items_kind_check;

ALTER TABLE store_items
  ADD CONSTRAINT store_items_kind_check
  CHECK (kind IN ('weapon','shot','kill','skin','outfit'));
