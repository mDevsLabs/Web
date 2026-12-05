-- Migration 0095 : migration complète des boutiques Quizzly et BlackWorld
-- ainsi que du BlackWorld Pass mensuel (50 paliers × 150 BW) vers PostgreSQL.
--
-- POURQUOI CETTE MIGRATION
--
-- 1. Quizzly stockait ses 29 articles de base en dur dans `lib/quizzly/shop.ts`
--    et ne persistait dans `"QuizzlyShopItem"` que les ajouts admin. En
--    enrichissant `"QuizzlyShopItem"` et en y semant le catalogue de base,
--    toute la boutique vit en base (sans perdre les articles admin existants).
-- 2. BlackWorld / BlackLine possédait un catalogue 100 % statique dans
--    `apps/blackline/lib/game/shop-catalog.js`. La table `"BlackworldShopItem"`
--    centralise désormais tous les articles et permet à `scripts/admin.ts`
--    d'ajouter de nouveaux objets sans redéploiement.
-- 3. Le BlackWorld Pass (50 paliers/mois, 150 BW par étape, réinitialisation
--    mensuelle) repose sur `"BlackworldPassTier"` (catalogue / surcharges par
--    mois `YYYY-MM`) et `"BlackworldPassProgress"` (progression par compte et
--    par mois, remise à zéro automatique au changement de mois).
--
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "QuizzlyShopItem"
  ADD COLUMN IF NOT EXISTS "boostMs" integer;

--> statement-breakpoint
ALTER TABLE "QuizzlyShopItem"
  ADD COLUMN IF NOT EXISTS "freezeAmount" integer;

--> statement-breakpoint
ALTER TABLE "QuizzlyShopItem"
  ADD COLUMN IF NOT EXISTS "heartsAmount" integer;

--> statement-breakpoint
ALTER TABLE "QuizzlyShopItem"
  ADD COLUMN IF NOT EXISTS "source" varchar(16) DEFAULT 'admin' NOT NULL;

--> statement-breakpoint
ALTER TABLE "QuizzlyShopItem"
  ADD COLUMN IF NOT EXISTS "isActive" boolean DEFAULT true NOT NULL;

--> statement-breakpoint
INSERT INTO "QuizzlyShopItem"
  ("id", "label", "description", "kind", "price", "boostMs", "freezeAmount", "heartsAmount", "source", "isActive")
VALUES
  ('offre-jour', 'Offre du jour', 'Cinq gemmes, une fois par jour. Minuit, heure de Paris.', 'daily', 0, NULL, NULL, NULL, 'seed', true),
  ('booster-xp', 'Booster d''XP', 'Double l''XP des quiz pendant 10 minutes. L''achat active le booster, jusqu''à 30 minutes.', 'boost', 80, 600000, NULL, NULL, 'seed', true),
  ('booster-xp-long', 'Booster d''XP prolongé', 'Double l''XP des quiz pendant 20 minutes, dans la limite de 30 minutes actives.', 'boost', 140, 1200000, NULL, NULL, 'seed', true),
  ('mega-booster-xp', 'Méga booster d''XP', 'Active ou complète immédiatement le double XP jusqu''au plafond de 30 minutes.', 'boost', 190, 1800000, NULL, NULL, 'seed', true),
  ('bouclier-ligue', 'Bouclier de ligue', 'Évite une descente de ligue pour la semaine en cours. Un bouclier à la fois.', 'shield', 350, NULL, NULL, NULL, 'seed', true),
  ('gel-serie', 'Gel de série', 'Protège la série si un jour est manqué. Deux gels au plus.', 'freeze', 200, NULL, 1, NULL, 'seed', true),
  ('double-gel-serie', 'Pack 2 gels de série', 'Ajoute deux gels d''un coup pour sécuriser ta série (deux gels au plus).', 'freeze', 360, NULL, 2, NULL, 'seed', true),
  ('coeur-unite', 'Soin d''un cœur', 'Rend immédiatement 1 cœur pour repartir en quiz.', 'hearts', 25, NULL, NULL, 1, 'seed', true),
  ('recharge-coeurs', 'Recharge de cœurs', 'Rend les cinq cœurs immédiatement.', 'hearts', 100, NULL, NULL, 5, 'seed', true),
  ('cadre-ardoise', 'Cadre ardoise', 'Un anneau discret autour de l''avatar.', 'frame', 80, NULL, NULL, NULL, 'seed', true),
  ('cadre-laurier', 'Cadre laurier', 'Un anneau vert autour de l''avatar.', 'frame', 180, NULL, NULL, NULL, 'seed', true),
  ('cadre-rubis', 'Cadre rubis', 'Un anneau rouge rubis plein d''énergie autour de l''avatar.', 'frame', 260, NULL, NULL, NULL, 'seed', true),
  ('cadre-saphir', 'Cadre saphir', 'Un anneau bleu saphir profond autour de l''avatar.', 'frame', 320, NULL, NULL, NULL, 'seed', true),
  ('cadre-or', 'Cadre or', 'Un anneau doré autour de l''avatar.', 'frame', 420, NULL, NULL, NULL, 'seed', true),
  ('cadre-emeraude', 'Cadre émeraude', 'Un anneau vert émeraude lumineux autour de l''avatar.', 'frame', 460, NULL, NULL, NULL, 'seed', true),
  ('cadre-amethyste', 'Cadre améthyste', 'Un anneau violet pourpre éclatant.', 'frame', 500, NULL, NULL, NULL, 'seed', true),
  ('cadre-diamant', 'Cadre diamant', 'Un anneau cyan scintillant pour les passionnés.', 'frame', 600, NULL, NULL, NULL, 'seed', true),
  ('cadre-solaire', 'Cadre solaire', 'Un anneau doré flamboyant à halo chaleureux.', 'frame', 750, NULL, NULL, NULL, 'seed', true),
  ('cadre-nebuleuse', 'Cadre nébuleuse', 'Un anneau indigo cosmique pour les maîtres du parcours.', 'frame', 950, NULL, NULL, NULL, 'seed', true),
  ('titre-curieux', 'Esprit curieux', 'Affiche le titre « Esprit curieux » sur ton profil et dans les ligues.', 'title', 120, NULL, NULL, NULL, 'seed', true),
  ('titre-assidu', 'Élève assidu', 'Affiche le titre « Élève assidu » pour récompenser ta régularité.', 'title', 240, NULL, NULL, NULL, 'seed', true),
  ('titre-erudit', 'Érudit du parcours', 'Affiche le titre « Érudit du parcours » sous ton nom.', 'title', 400, NULL, NULL, NULL, 'seed', true),
  ('titre-maitre-quiz', 'Maître des quiz', 'Affiche le titre « Maître des quiz » en ligue et sur ton profil.', 'title', 650, NULL, NULL, NULL, 'seed', true),
  ('titre-legende', 'Légende de Quizzly', 'Le titre honorifique ultime réservé aux élèves infatigables.', 'title', 950, NULL, NULL, NULL, 'seed', true),
  ('badge-flamme', 'Insigne Flamme vive', 'Épingle une flamme vive à côté de ton nom en ligue et sur ton profil.', 'badge', 150, NULL, NULL, NULL, 'seed', true),
  ('badge-boussole', 'Insigne Boussole', 'Épingle la boussole des explorateurs sur ton profil Quizzly.', 'badge', 220, NULL, NULL, NULL, 'seed', true),
  ('badge-plume', 'Insigne Plume d''élite', 'Épingle une plume littéraire sur ton profil et en classement.', 'badge', 320, NULL, NULL, NULL, 'seed', true),
  ('badge-atome', 'Insigne Esprit scientifique', 'Épingle l''insigne de l''atome sur ton profil et dans les ligues.', 'badge', 480, NULL, NULL, NULL, 'seed', true),
  ('badge-couronne', 'Insigne Couronne royale', 'Épingle une couronne royale prestigieuse à côté de ton nom.', 'badge', 850, NULL, NULL, NULL, 'seed', true)
ON CONFLICT ("id") DO NOTHING;

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "BlackworldShopItem" (
  "id" varchar(64) PRIMARY KEY NOT NULL,
  "kind" varchar(20) NOT NULL,
  "target" varchar(64) NOT NULL,
  "name" varchar(80) NOT NULL,
  "subtitle" varchar(120) NOT NULL,
  "description" varchar(320) NOT NULL,
  "price" integer NOT NULL,
  "rarity" varchar(24) DEFAULT 'STANDARD' NOT NULL,
  "color" varchar(16) DEFAULT '#9fb4bd' NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "source" varchar(16) DEFAULT 'admin' NOT NULL,
  "isActive" boolean DEFAULT true NOT NULL,
  "createdAt" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
INSERT INTO "BlackworldShopItem"
  ("id", "kind", "target", "name", "subtitle", "description", "price", "rarity", "color", "source", "isActive")
VALUES
  ('weapon-shotgun', 'weapon', 'shotgun', 'SG-8 BREACHER', 'Fusil à pompe', 'Six plombs par cartouche. Puissant de près, cadence et portée limitées.', 550, 'ARSENAL', '#d4ab75', 'seed', true),
  ('weapon-revolver', 'weapon', 'revolver', 'MAG-44 CONDOR', 'Revolver .44 Magnum', 'Barillet 6 coups gros calibre à fort pouvoir d''arrêt.', 620, 'ARSENAL', '#d6b180', 'seed', true),
  ('weapon-pdw', 'weapon', 'pdw', 'PDW-57 KESTREL', 'PM P90 · 50 cartouches', 'Chargeur supérieur 50 coups et grande mobilité en combat rapproché.', 680, 'ARSENAL', '#8cb4c4', 'seed', true),
  ('weapon-lmg', 'weapon', 'lmg', 'LM-60 BASTION', 'Mitrailleuse légère', '60 cartouches et tir de soutien. Lourde et plus lente à recharger.', 780, 'ARSENAL', '#a6c8c0', 'seed', true),
  ('weapon-burst', 'weapon', 'burst', 'FA-X7 VORTEX', 'Bullpup rafale 3 coups', 'Fusil bullpup haute vélocité à rafales de 3 coups ultra-précises.', 850, 'ARSENAL', '#7eb394', 'seed', true),
  ('weapon-carbine', 'weapon', 'carbine', 'CR-9 AURORA', 'Carabine légère', '24 cartouches, recul modéré et bonne mobilité.', 920, 'ARSENAL', '#d2c59f', 'seed', true),
  ('weapon-marksman', 'weapon', 'marksman', 'S-96 HORIZON', 'Précision à verrou', 'Cinq tirs à longue portée. Une cadence lente récompense la précision.', 1150, 'ARSENAL', '#b5c4a8', 'seed', true),
  ('weapon-launcher', 'weapon', 'launcher', 'MGL-40 PYRO', 'Lance-grenades 40 mm', 'Barillet 6 coups à trajectoire courbe et déflagration de zone.', 1450, 'ARSENAL', '#e0925a', 'seed', true),
  ('shot-ion', 'shot', 'ion', 'ION', 'Traînées & éclair de bouche', 'Traînées cyan et flash froid. Effet purement visuel.', 180, 'SIGNATURE', '#77deed', 'seed', true),
  ('shot-thermite', 'shot', 'thermite', 'THERMITE', 'Traînées & éclair de bouche', 'Braises incandescentes et flash thermique à chaque départ de coup.', 220, 'SIGNATURE', '#ff7b3b', 'seed', true),
  ('shot-violet', 'shot', 'violet', 'SPECTRE', 'Traînées & éclair de bouche', 'Signature violette sur vos tirs. Aucun changement de dégâts.', 240, 'SIGNATURE', '#b6a0ff', 'seed', true),
  ('kill-pulse', 'kill', 'pulse', 'RÉSONANCE', 'Effet d''élimination', 'Une onde lumineuse discrète marque vos éliminations.', 280, 'SIGNATURE', '#dfb476', 'seed', true),
  ('kill-cryo', 'kill', 'cryo', 'FRACTURE CRYO', 'Effet d''élimination', 'Explosion d''éclats givrés et onde polaire à l''élimination.', 320, 'SIGNATURE', '#9eeeff', 'seed', true),
  ('skin-carbon', 'skin', 'carbon', 'CARBONE TACTIQUE', 'Skin d''arme · BlackWorld', 'Fibre de carbone tressée noir mat et chanfreins titane.', 200, 'SKIN ARME', '#4f595e', 'seed', true),
  ('skin-brushed-steel', 'skin', 'brushed_steel', 'ACIER BROSSÉ', 'Skin d''arme · Atelier', 'Acier inoxydable micro-brossé et organes de visée satinés.', 210, 'SKIN ARME', '#9ba8b0', 'seed', true),
  ('skin-desert-tan', 'skin', 'desert_tan', 'SABLE TACTIQUE', 'Skin d''arme · Terrain', 'Revêtement céramique sable mat anti-reflet pour opérations de jour.', 220, 'SKIN ARME', '#bfa57c', 'seed', true),
  ('skin-sylva', 'skin', 'sylva', 'CANOPÉE SYLVA', 'Skin d''arme · Quartier Végétal', 'Revêtement émeraude organique inspiré des serres de Sylva.', 230, 'SKIN ARME', '#588a5a', 'seed', true),
  ('skin-port', 'skin', 'port', 'ABYSSE PORT-AIGUE', 'Skin d''arme · Quartier Portuaire', 'Acier marin anodisé bleu abyssal et lignes écume.', 230, 'SKIN ARME', '#3c7c92', 'seed', true),
  ('skin-classic-walnut', 'skin', 'classic_walnut', 'NOYER CLASSIQUE', 'Skin d''arme · Armurerie', 'Crosse et garde-main en bois de noyer huilé, finition armurerie traditionnelle.', 250, 'SKIN ARME', '#7a5235', 'seed', true),
  ('skin-cryo', 'skin', 'cryo', 'GIVRE GIVREMUR', 'Skin d''arme · Quartier Glacé', 'Finition cristal polaire et éclats de glace spéculaires.', 260, 'SKIN ARME', '#9ad7ec', 'seed', true),
  ('skin-matte-graphite', 'skin', 'matte_graphite', 'GRAPHITE MAT', 'Skin d''arme · Urbain', 'Polymère graphite anti-rayures à discret marquage technique.', 280, 'SKIN ARME', '#3b4247', 'seed', true),
  ('skin-owl-gold', 'skin', 'owl_gold', 'OR OWL', 'Skin d''arme · Quartier Central', 'Filigrane doré de la Tour Owl sur châssis noir satiné.', 300, 'SKIN ARME', '#d6b35e', 'seed', true),
  ('skin-braise', 'skin', 'braise', 'MAGMA BRAISE', 'Skin d''arme · Quartier En Feu', 'Basalte calciné traversé de veines incandescentes.', 300, 'SKIN ARME', '#e05b32', 'seed', true),
  ('skin-satin-titanium', 'skin', 'satin_titanium', 'TITANE SATINÉ', 'Skin d''arme · Précision', 'Alliage titane anodisé gris clair à grain fin haute résistance.', 320, 'SKIN ARME', '#bcc7ce', 'seed', true),
  ('skin-cyber', 'skin', 'cyber', 'NÉON APEX', 'Skin d''arme · Quartier Chantier', 'Circuit cyber-bureaux luminescent sur polymère graphite.', 340, 'SKIN ARME', '#42e5c5', 'seed', true),
  ('skin-obsidian', 'skin', 'obsidian', 'OBSIDIENNE ROYALE', 'Skin d''arme · Édition Prestige', 'Laque obsidienne miroir et inserts améthyste.', 420, 'LÉGENDAIRE', '#c79cff', 'seed', true),
  ('outfit-mechanic-pro', 'outfit', 'mechanic_pro', 'TENUE MÉCANICIEN PRO', 'Tenue civile · Atelier', 'Veste d''atelier robuste avec gants renforcés et ceinture porte-outils.', 260, 'TENUE', '#4d6473', 'seed', true),
  ('outfit-leather-urban', 'outfit', 'leather_urban', 'VESTE CUIR URBAINE', 'Tenue civile · Centre Owl', 'Blouson en cuir noir grainé, jean sombre et bottines de ville.', 280, 'TENUE', '#363230', 'seed', true),
  ('outfit-harbor-parka', 'outfit', 'harbor_parka', 'PARKA PORTUAIRE', 'Tenue civile · Port-Aigue', 'Parka déperlante coupe-vent bleu ardoise conçue pour les quais.', 290, 'TENUE', '#3b586e', 'seed', true),
  ('outfit-sylva', 'outfit', 'sylva', 'ÉCLAIREUR SYLVA', 'Tenue d''opérateur · Végétal', 'Camouflage feuillage dense et harnais forestier.', 300, 'TENUE', '#527c54', 'seed', true),
  ('outfit-port', 'outfit', 'port', 'CORSAIRE AIGUE', 'Tenue d''opérateur · Portuaire', 'Veste marine imperméable et plastron bleu nuit.', 300, 'TENUE', '#3d687d', 'seed', true),
  ('outfit-cryo', 'outfit', 'cryo', 'CRYO-VANGUARD', 'Tenue d''opérateur · Glacé', 'Combinaison thermique polaire et visière givrée.', 340, 'TENUE', '#9fcad9', 'seed', true),
  ('outfit-braise', 'outfit', 'braise', 'IGNIS FORGE', 'Tenue d''opérateur · En Feu', 'Armure ignifugée charbon et plaques cuivre ardent.', 360, 'TENUE', '#c75734', 'seed', true),
  ('outfit-diplomat', 'outfit', 'diplomat', 'COSTUME DIPLOMATE', 'Tenue civile · Prestige', 'Costume croisé anthracite sur mesure avec chemise blanche et cravate soie.', 380, 'TENUE', '#2f3842', 'seed', true),
  ('outfit-owl', 'outfit', 'owl', 'SENTINELLE OWL', 'Tenue d''opérateur · Centre Owl', 'Uniforme d''élite noir et or de la garde de Blackowl.', 400, 'TENUE', '#c9ab63', 'seed', true),
  ('outfit-bodyguard', 'outfit', 'bodyguard', 'GARDE RAPPROCHÉE', 'Tenue tactique · Sécurité', 'Veste sobre, gilet pare-balles dissimulé et oreillette radio.', 420, 'TENUE', '#29323b', 'seed', true),
  ('outfit-cyber', 'outfit', 'cyber', 'OPÉRATEUR APEX', 'Tenue d''opérateur · Cyber-Chantier', 'Exosquelette tactique ardoise à liserés cyan.', 460, 'LÉGENDAIRE', '#3ec9b6', 'seed', true),
  ('vehicle-scooter-300', 'vehicle', 'scooter_300', 'SCOOTER URBAIN 300', 'Deux-roues · Scooter GT', 'Scooter GT maniable à coffre intégré, idéal pour les avenues d''Owl.', 320, 'GARAGE', '#4e6f82', 'seed', true),
  ('vehicle-moto-hornet', 'vehicle', 'moto_hornet', 'MOTO HORNET 750', 'Moto · Roadster Urbain', 'Roadster agile et léger, idéal pour traverser les quartiers et stationner en un instant.', 380, 'GARAGE', '#38464d', 'seed', true),
  ('vehicle-sentinel-gt', 'vehicle', 'sentinel_gt', 'BERLINE SENTINEL GT', 'Voiture · Berline Sportive', 'Berline sportive nerveuse à tenue de route précise sur les boulevards d''Owl.', 520, 'GARAGE', '#2b5f8c', 'seed', true),
  ('vehicle-moto-lynx', 'vehicle', 'moto_lynx', 'MOTO LYNX TRAIL', 'Moto · Scrambler Tout-Chemin', 'Moto scrambler polyvalente conçue pour les parcs, allées et routes accidentées.', 560, 'GARAGE', '#708556', 'seed', true),
  ('vehicle-touring-v6', 'vehicle', 'touring_v6', 'BREAK TOURING V6', 'Voiture · Break Familial GT', 'Break statutaire, silencieux et stable avec grand volume de chargement.', 640, 'GARAGE', '#566470', 'seed', true),
  ('vehicle-nomad-suv', 'vehicle', 'nomad_suv', 'SUV NOMAD 4×4', 'Voiture · Tout-Terrain Renforcé', 'Châssis haut renforcé et endurance maximale face aux chocs et collisions.', 720, 'GARAGE', '#3b7556', 'seed', true),
  ('vehicle-moto-caferacer', 'vehicle', 'moto_caferacer', 'MOTO CAFÉ-RACER 900', 'Moto · Rétro-Moderne', 'Bicylindre classique au réservoir galbé et guidon bracelet.', 760, 'GARAGE', '#7c4330', 'seed', true),
  ('vehicle-titan-pickup', 'vehicle', 'titan_pickup', 'PICK-UP TITAN 4×4', 'Voiture · Utilitaire Double Cabine', 'Pick-up double cabine à benne renforcée et couple élevé sur tous revêtements.', 820, 'GARAGE', '#69725e', 'seed', true),
  ('vehicle-apex-coupe', 'vehicle', 'apex_coupe', 'COUPÉ APEX RS', 'Voiture · Coupé Grand Tourisme', 'Coupé biplace nervuré équipé d''un aileron discret, conçu pour les sorties rapides.', 860, 'GARAGE', '#c93b32', 'seed', true),
  ('vehicle-moto-viper', 'vehicle', 'moto_viper', 'MOTO VIPER-R 1000', 'Moto · Superbike Carénée', 'Superbike profilée à inclinaison prononcée en courbe et accélérations fulgurantes.', 1050, 'GARAGE', '#d9483b', 'seed', true),
  ('vehicle-gt8-coupe', 'vehicle', 'gt8_coupe', 'COUPÉ GT-8 PRESTIGE', 'Voiture · Grand Tourisme V8', 'Grand tourisme V8 aux lignes fluides et freinage carbone-céramique.', 1280, 'LÉGENDAIRE', '#2e4766', 'seed', true),
  ('vehicle-solaris-x', 'vehicle', 'solaris_x', 'SUPERCAR SOLARIS X', 'Voiture · Hypercar de Pointe', 'Vitesse de pointe exceptionnelle, châssis aérodynamique et reprises instantanées.', 1550, 'LÉGENDAIRE', '#e6be4c', 'seed', true),
  ('boost-stamina', 'boost', 'stamina_pro', 'PACK ENDURANCE PRO', 'Boost BlackWorld · 30 min', 'Récupération d''endurance +25 % et fatigue de sprint réduite pendant 30 minutes.', 130, 'BOOST', '#52e6c8', 'seed', true),
  ('boost-kevlar', 'boost', 'kevlar_vest', 'GILET KEVLAR LÉGER', 'Équipement · Protection', 'Ajoute +35 points d''armure balistique réaliste dès l''activation.', 140, 'BOOST', '#75b8ff', 'seed', true),
  ('boost-chassis', 'boost', 'vehicle_kit', 'KIT ENTRETIEN CHÂSSIS', 'Boost Véhicule · 30 min', 'Répare votre véhicule personnel et renforce sa carrosserie de +25 % pendant 30 minutes.', 140, 'BOOST', '#82e89c', 'seed', true),
  ('boost-xp-30', 'boost', 'xp_mult_30', 'BOOST EXPÉRIENCE +30 %', 'Boost BlackWorld · 30 min', 'Augmente de 30 % tous vos gains d''XP en BlackWorld pendant 30 minutes.', 150, 'BOOST', '#c79cff', 'seed', true),
  ('boost-bw-25', 'boost', 'bw_mult_25', 'BOOST PRIMES BW +25 %', 'Boost BlackWorld · 30 min', 'Augmente de 25 % tous vos gains BW en BlackWorld pendant 30 minutes.', 160, 'BOOST', '#f2c954', 'seed', true)
ON CONFLICT ("id") DO NOTHING;

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "BlackworldPassTier" (
  "monthKey" varchar(7) NOT NULL,
  "tier" integer NOT NULL,
  "costBw" integer DEFAULT 150 NOT NULL,
  "rewardKind" varchar(24) NOT NULL,
  "rewardTarget" varchar(64) NOT NULL,
  "rewardName" varchar(80) NOT NULL,
  "rewardDescription" varchar(240) NOT NULL,
  "boostKind" varchar(24) NOT NULL,
  "boostLabel" varchar(80) NOT NULL,
  "boostValue" integer DEFAULT 15 NOT NULL,
  "boostDurationMin" integer DEFAULT 30 NOT NULL,
  "color" varchar(16) DEFAULT '#52e6c8' NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "createdAt" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "BlackworldPassTier_pkey" PRIMARY KEY ("monthKey", "tier")
);

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "BlackworldPassProgress" (
  "userId" text NOT NULL,
  "monthKey" varchar(7) NOT NULL,
  "claimedTiers" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "activeBoosts" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "updatedAt" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "BlackworldPassProgress_pkey" PRIMARY KEY ("userId", "monthKey")
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "BlackworldShopItem_kind_idx"
  ON "BlackworldShopItem" ("kind");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "BlackworldPassProgress_user_month_idx"
  ON "BlackworldPassProgress" ("userId", "monthKey");
