-- Migration 0131 : Rééquilibrage économique Quizzly 2.0 (prix boutique accessibles).
-- Idempotente : sûre à rejouer.

--> statement-breakpoint
UPDATE "QuizzlyShopItem"
SET "price" = CASE "id"
  WHEN 'booster-xp' THEN 40
  WHEN 'booster-xp-long' THEN 75
  WHEN 'mega-booster-xp' THEN 100
  WHEN 'bouclier-ligue' THEN 120
  WHEN 'gel-serie' THEN 80
  WHEN 'double-gel-serie' THEN 150
  WHEN 'coeur-unite' THEN 15
  WHEN 'recharge-coeurs' THEN 50
  WHEN 'cadre-ardoise' THEN 80
  WHEN 'cadre-laurier' THEN 100
  WHEN 'cadre-rubis' THEN 130
  WHEN 'cadre-saphir' THEN 160
  WHEN 'cadre-or' THEN 200
  WHEN 'cadre-emeraude' THEN 230
  WHEN 'cadre-amethyste' THEN 260
  WHEN 'cadre-diamant' THEN 320
  WHEN 'cadre-solaire' THEN 380
  WHEN 'cadre-nebuleuse' THEN 450
  WHEN 'titre-curieux' THEN 70
  WHEN 'titre-assidu' THEN 120
  WHEN 'titre-erudit' THEN 180
  WHEN 'titre-maitre-quiz' THEN 280
  WHEN 'titre-legende' THEN 450
  WHEN 'badge-flamme' THEN 80
  WHEN 'badge-boussole' THEN 110
  WHEN 'badge-plume' THEN 160
  WHEN 'badge-atome' THEN 240
  WHEN 'badge-couronne' THEN 400
  ELSE "price"
END
WHERE "source" IN ('seed', 'system');
