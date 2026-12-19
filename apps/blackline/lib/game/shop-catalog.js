// Partagé entre le navigateur, le serveur et la sauvegarde : prix en BW et règles de propriété ont une seule source.
export const STARTING_BW = 600;
export const XP_PER_BW = 2;

export const SHOP_ITEMS = [
  { id: 'weapon-shotgun', kind: 'weapon', target: 'shotgun', name: 'SG-8 BREACHER', subtitle: 'Fusil à pompe', price: 550, rarity: 'ARSENAL', color: '#d4ab75', description: 'Six plombs par cartouche. Puissant de près, cadence et portée limitées.' },
  { id: 'weapon-revolver', kind: 'weapon', target: 'revolver', name: 'MAG-44 CONDOR', subtitle: 'Revolver .44 Magnum', price: 620, rarity: 'ARSENAL', color: '#d6b180', description: 'Barillet 6 coups gros calibre à fort pouvoir d’arrêt.' },
  { id: 'weapon-pdw', kind: 'weapon', target: 'pdw', name: 'PDW-57 KESTREL', subtitle: 'PM P90 · 50 cartouches', price: 680, rarity: 'ARSENAL', color: '#8cb4c4', description: 'Chargeur supérieur 50 coups et grande mobilité en combat rapproché.' },
  { id: 'weapon-lmg', kind: 'weapon', target: 'lmg', name: 'LM-60 BASTION', subtitle: 'Mitrailleuse légère', price: 780, rarity: 'ARSENAL', color: '#a6c8c0', description: '60 cartouches et tir de soutien. Lourde et plus lente à recharger.' },
  { id: 'weapon-burst', kind: 'weapon', target: 'burst', name: 'FA-X7 VORTEX', subtitle: 'Bullpup rafale 3 coups', price: 850, rarity: 'ARSENAL', color: '#7eb394', description: 'Fusil bullpup haute vélocité à rafales de 3 coups ultra-précises.' },
  { id: 'weapon-carbine', kind: 'weapon', target: 'carbine', name: 'CR-9 AURORA', subtitle: 'Carabine légère', price: 920, rarity: 'ARSENAL', color: '#d2c59f', description: '24 cartouches, recul modéré et bonne mobilité.' },
  { id: 'weapon-marksman', kind: 'weapon', target: 'marksman', name: 'S-96 HORIZON', subtitle: 'Précision à verrou', price: 1150, rarity: 'ARSENAL', color: '#b5c4a8', description: 'Cinq tirs à longue portée. Une cadence lente récompense la précision.' },
  { id: 'weapon-launcher', kind: 'weapon', target: 'launcher', name: 'MGL-40 PYRO', subtitle: 'Lance-grenades 40 mm', price: 1450, rarity: 'ARSENAL', color: '#e0925a', description: 'Barillet 6 coups à trajectoire courbe et déflagration de zone.' },
  { id: 'shot-ion', kind: 'shot', target: 'ion', name: 'ION', subtitle: 'Traînées & éclair de bouche', price: 180, rarity: 'SIGNATURE', color: '#77deed', description: 'Traînées cyan et flash froid. Effet purement visuel.' },
  { id: 'shot-thermite', kind: 'shot', target: 'thermite', name: 'THERMITE', subtitle: 'Traînées & éclair de bouche', price: 220, rarity: 'SIGNATURE', color: '#ff7b3b', description: 'Braises incandescentes et flash thermique à chaque départ de coup.' },
  { id: 'shot-violet', kind: 'shot', target: 'violet', name: 'SPECTRE', subtitle: 'Traînées & éclair de bouche', price: 240, rarity: 'SIGNATURE', color: '#b6a0ff', description: 'Signature violette sur vos tirs. Aucun changement de dégâts.' },
  { id: 'kill-pulse', kind: 'kill', target: 'pulse', name: 'RÉSONANCE', subtitle: 'Effet d’élimination', price: 280, rarity: 'SIGNATURE', color: '#dfb476', description: 'Une onde lumineuse discrète marque vos éliminations.' },
  { id: 'kill-cryo', kind: 'kill', target: 'cryo', name: 'FRACTURE CRYO', subtitle: 'Effet d’élimination', price: 320, rarity: 'SIGNATURE', color: '#9eeeff', description: 'Explosion d’éclats givrés et onde polaire à l’élimination.' },
  { id: 'skin-carbon', kind: 'skin', target: 'carbon', name: 'CARBONE TACTIQUE', subtitle: 'Skin d’arme · BlackWorld', price: 200, rarity: 'SKIN ARME', color: '#4f595e', description: 'Fibre de carbone tressée noir mat et chanfreins titane.' },
  { id: 'skin-brushed-steel', kind: 'skin', target: 'brushed_steel', name: 'ACIER BROSSÉ', subtitle: 'Skin d’arme · Atelier', price: 210, rarity: 'SKIN ARME', color: '#9ba8b0', description: 'Acier inoxydable micro-brossé et organes de visée satinés.' },
  { id: 'skin-desert-tan', kind: 'skin', target: 'desert_tan', name: 'SABLE TACTIQUE', subtitle: 'Skin d’arme · Terrain', price: 220, rarity: 'SKIN ARME', color: '#bfa57c', description: 'Revêtement céramique sable mat anti-reflet pour opérations de jour.' },
  { id: 'skin-sylva', kind: 'skin', target: 'sylva', name: 'CANOPÉE SYLVA', subtitle: 'Skin d’arme · Quartier Végétal', price: 230, rarity: 'SKIN ARME', color: '#588a5a', description: 'Revêtement émeraude organique inspiré des serres de Sylva.' },
  { id: 'skin-port', kind: 'skin', target: 'port', name: 'ABYSSE PORT-AIGUE', subtitle: 'Skin d’arme · Quartier Portuaire', price: 230, rarity: 'SKIN ARME', color: '#3c7c92', description: 'Acier marin anodisé bleu abyssal et lignes écume.' },
  { id: 'skin-classic-walnut', kind: 'skin', target: 'classic_walnut', name: 'NOYER CLASSIQUE', subtitle: 'Skin d’arme · Armurerie', price: 250, rarity: 'SKIN ARME', color: '#7a5235', description: 'Crosse et garde-main en bois de noyer huilé, finition armurerie traditionnelle.' },
  { id: 'skin-cryo', kind: 'skin', target: 'cryo', name: 'GIVRE GIVREMUR', subtitle: 'Skin d’arme · Quartier Glacé', price: 260, rarity: 'SKIN ARME', color: '#9ad7ec', description: 'Finition cristal polaire et éclats de glace spéculaires.' },
  { id: 'skin-matte-graphite', kind: 'skin', target: 'matte_graphite', name: 'GRAPHITE MAT', subtitle: 'Skin d’arme · Urbain', price: 280, rarity: 'SKIN ARME', color: '#3b4247', description: 'Polymère graphite anti-rayures à discret marquage technique.' },
  { id: 'skin-owl-gold', kind: 'skin', target: 'owl_gold', name: 'OR OWL', subtitle: 'Skin d’arme · Quartier Central', price: 300, rarity: 'SKIN ARME', color: '#d6b35e', description: 'Filigrane doré de la Tour Owl sur châssis noir satiné.' },
  { id: 'skin-braise', kind: 'skin', target: 'braise', name: 'MAGMA BRAISE', subtitle: 'Skin d’arme · Quartier En Feu', price: 300, rarity: 'SKIN ARME', color: '#e05b32', description: 'Basalte calciné traversé de veines incandescentes.' },
  { id: 'skin-satin-titanium', kind: 'skin', target: 'satin_titanium', name: 'TITANE SATINÉ', subtitle: 'Skin d’arme · Précision', price: 320, rarity: 'SKIN ARME', color: '#bcc7ce', description: 'Alliage titane anodisé gris clair à grain fin haute résistance.' },
  { id: 'skin-cyber', kind: 'skin', target: 'cyber', name: 'NÉON APEX', subtitle: 'Skin d’arme · Quartier Chantier', price: 340, rarity: 'SKIN ARME', color: '#42e5c5', description: 'Circuit cyber-bureaux luminescent sur polymère graphite.' },
  { id: 'skin-obsidian', kind: 'skin', target: 'obsidian', name: 'OBSIDIENNE ROYALE', subtitle: 'Skin d’arme · Édition Prestige', price: 420, rarity: 'LÉGENDAIRE', color: '#c79cff', description: 'Laque obsidienne miroir et inserts améthyste.' },
  { id: 'outfit-mechanic-pro', kind: 'outfit', target: 'mechanic_pro', name: 'TENUE MÉCANICIEN PRO', subtitle: 'Tenue civile · Atelier', price: 260, rarity: 'TENUE', color: '#4d6473', description: 'Veste d’atelier robuste avec gants renforcés et ceinture porte-outils.' },
  { id: 'outfit-leather-urban', kind: 'outfit', target: 'leather_urban', name: 'VESTE CUIR URBAINE', subtitle: 'Tenue civile · Centre Owl', price: 280, rarity: 'TENUE', color: '#363230', description: 'Blouson en cuir noir grainé, jean sombre et bottines de ville.' },
  { id: 'outfit-harbor-parka', kind: 'outfit', target: 'harbor_parka', name: 'PARKA PORTUAIRE', subtitle: 'Tenue civile · Port-Aigue', price: 290, rarity: 'TENUE', color: '#3b586e', description: 'Parka déperlante coupe-vent bleu ardoise conçue pour les quais.' },
  { id: 'outfit-sylva', kind: 'outfit', target: 'sylva', name: 'ÉCLAIREUR SYLVA', subtitle: 'Tenue d’opérateur · Végétal', price: 300, rarity: 'TENUE', color: '#527c54', description: 'Camouflage feuillage dense et harnais forestier.' },
  { id: 'outfit-port', kind: 'outfit', target: 'port', name: 'CORSAIRE AIGUE', subtitle: 'Tenue d’opérateur · Portuaire', price: 300, rarity: 'TENUE', color: '#3d687d', description: 'Veste marine imperméable et plastron bleu nuit.' },
  { id: 'outfit-cryo', kind: 'outfit', target: 'cryo', name: 'CRYO-VANGUARD', subtitle: 'Tenue d’opérateur · Glacé', price: 340, rarity: 'TENUE', color: '#9fcad9', description: 'Combinaison thermique polaire et visière givrée.' },
  { id: 'outfit-braise', kind: 'outfit', target: 'braise', name: 'IGNIS FORGE', subtitle: 'Tenue d’opérateur · En Feu', price: 360, rarity: 'TENUE', color: '#c75734', description: 'Armure ignifugée charbon et plaques cuivre ardent.' },
  { id: 'outfit-diplomat', kind: 'outfit', target: 'diplomat', name: 'COSTUME DIPLOMATE', subtitle: 'Tenue civile · Prestige', price: 380, rarity: 'TENUE', color: '#2f3842', description: 'Costume croisé anthracite sur mesure avec chemise blanche et cravate soie.' },
  { id: 'outfit-owl', kind: 'outfit', target: 'owl', name: 'SENTINELLE OWL', subtitle: 'Tenue d’opérateur · Centre Owl', price: 400, rarity: 'TENUE', color: '#c9ab63', description: 'Uniforme d’élite noir et or de la garde de Blackowl.' },
  { id: 'outfit-bodyguard', kind: 'outfit', target: 'bodyguard', name: 'GARDE RAPPROCHÉE', subtitle: 'Tenue tactique · Sécurité', price: 420, rarity: 'TENUE', color: '#29323b', description: 'Veste sobre, gilet pare-balles dissimulé et oreillette radio.' },
  { id: 'outfit-cyber', kind: 'outfit', target: 'cyber', name: 'OPÉRATEUR APEX', subtitle: 'Tenue d’opérateur · Cyber-Chantier', price: 460, rarity: 'LÉGENDAIRE', color: '#3ec9b6', description: 'Exosquelette tactique ardoise à liserés cyan.' },
  { id: 'vehicle-scooter-300', kind: 'vehicle', target: 'scooter_300', name: 'SCOOTER URBAIN 300', subtitle: 'Deux-roues · Scooter GT', price: 320, rarity: 'GARAGE', color: '#4e6f82', description: 'Scooter GT maniable à coffre intégré, idéal pour les avenues d’Owl.' },
  { id: 'vehicle-moto-hornet', kind: 'vehicle', target: 'moto_hornet', name: 'MOTO HORNET 750', subtitle: 'Moto · Roadster Urbain', price: 380, rarity: 'GARAGE', color: '#38464d', description: 'Roadster agile et léger, idéal pour traverser les quartiers et stationner en un instant.' },
  { id: 'vehicle-sentinel-gt', kind: 'vehicle', target: 'sentinel_gt', name: 'BERLINE SENTINEL GT', subtitle: 'Voiture · Berline Sportive', price: 520, rarity: 'GARAGE', color: '#2b5f8c', description: 'Berline sportive nerveuse à tenue de route précise sur les boulevards d’Owl.' },
  { id: 'vehicle-moto-lynx', kind: 'vehicle', target: 'moto_lynx', name: 'MOTO LYNX TRAIL', subtitle: 'Moto · Scrambler Tout-Chemin', price: 560, rarity: 'GARAGE', color: '#708556', description: 'Moto scrambler polyvalente conçue pour les parcs, allées et routes accidentées.' },
  { id: 'vehicle-touring-v6', kind: 'vehicle', target: 'touring_v6', name: 'BREAK TOURING V6', subtitle: 'Voiture · Break Familial GT', price: 640, rarity: 'GARAGE', color: '#566470', description: 'Break statutaire, silencieux et stable avec grand volume de chargement.' },
  { id: 'vehicle-nomad-suv', kind: 'vehicle', target: 'nomad_suv', name: 'SUV NOMAD 4×4', subtitle: 'Voiture · Tout-Terrain Renforcé', price: 720, rarity: 'GARAGE', color: '#3b7556', description: 'Châssis haut renforcé et endurance maximale face aux chocs et collisions.' },
  { id: 'vehicle-moto-caferacer', kind: 'vehicle', target: 'moto_caferacer', name: 'MOTO CAFÉ-RACER 900', subtitle: 'Moto · Rétro-Moderne', price: 760, rarity: 'GARAGE', color: '#7c4330', description: 'Bicylindre classique au réservoir galbé et guidon bracelet.' },
  { id: 'vehicle-titan-pickup', kind: 'vehicle', target: 'titan_pickup', name: 'PICK-UP TITAN 4×4', subtitle: 'Voiture · Utilitaire Double Cabine', price: 820, rarity: 'GARAGE', color: '#69725e', description: 'Pick-up double cabine à benne renforcée et couple élevé sur tous revêtements.' },
  { id: 'vehicle-apex-coupe', kind: 'vehicle', target: 'apex_coupe', name: 'COUPÉ APEX RS', subtitle: 'Voiture · Coupé Grand Tourisme', price: 860, rarity: 'GARAGE', color: '#c93b32', description: 'Coupé biplace nervuré équipé d’un aileron discret, conçu pour les sorties rapides.' },
  { id: 'vehicle-moto-viper', kind: 'vehicle', target: 'moto_viper', name: 'MOTO VIPER-R 1000', subtitle: 'Moto · Superbike Carénée', price: 1050, rarity: 'GARAGE', color: '#d9483b', description: 'Superbike profilée à inclinaison prononcée en courbe et accélérations fulgurantes.' },
  { id: 'vehicle-gt8-coupe', kind: 'vehicle', target: 'gt8_coupe', name: 'COUPÉ GT-8 PRESTIGE', subtitle: 'Voiture · Grand Tourisme V8', price: 1280, rarity: 'LÉGENDAIRE', color: '#2e4766', description: 'Grand tourisme V8 aux lignes fluides et freinage carbone-céramique.' },
  { id: 'vehicle-solaris-x', kind: 'vehicle', target: 'solaris_x', name: 'SUPERCAR SOLARIS X', subtitle: 'Voiture · Hypercar de Pointe', price: 1550, rarity: 'LÉGENDAIRE', color: '#e6be4c', description: 'Vitesse de pointe exceptionnelle, châssis aérodynamique et reprises instantanées.' },
  { id: 'boost-stamina', kind: 'boost', target: 'stamina_pro', name: 'PACK ENDURANCE PRO', subtitle: 'Boost BlackWorld · 30 min', price: 130, rarity: 'BOOST', color: '#52e6c8', description: 'Récupération d’endurance +25 % et fatigue de sprint réduite pendant 30 minutes.' },
  { id: 'boost-kevlar', kind: 'boost', target: 'kevlar_vest', name: 'GILET KEVLAR LÉGER', subtitle: 'Équipement · Protection', price: 140, rarity: 'BOOST', color: '#75b8ff', description: 'Ajoute +35 points d’armure balistique réaliste dès l’activation.' },
  { id: 'boost-chassis', kind: 'boost', target: 'vehicle_kit', name: 'KIT ENTRETIEN CHÂSSIS', subtitle: 'Boost Véhicule · 30 min', price: 140, rarity: 'BOOST', color: '#82e89c', description: 'Répare votre véhicule personnel et renforce sa carrosserie de +25 % pendant 30 minutes.' },
  { id: 'boost-xp-30', kind: 'boost', target: 'xp_mult_30', name: 'BOOST EXPÉRIENCE +30 %', subtitle: 'Boost BlackWorld · 30 min', price: 150, rarity: 'BOOST', color: '#c79cff', description: 'Augmente de 30 % tous vos gains d’XP en BlackWorld pendant 30 minutes.' },
  { id: 'boost-bw-25', kind: 'boost', target: 'bw_mult_25', name: 'BOOST PRIMES BW +25 %', subtitle: 'Boost BlackWorld · 30 min', price: 160, rarity: 'BOOST', color: '#f2c954', description: 'Augmente de 25 % tous vos gains BW en BlackWorld pendant 30 minutes.' },
];

export const FREE_WEAPONS = ['ar', 'smg', 'dmr', 'pistol', 'knife'];
export const FREE_OUTFITS = ['ranger', 'urban', 'desert', 'arctic'];
export const FREE_VEHICLES = ['citadine'];
export const FREE_SKINS = [['factory', 1], ['arctic', 1], ['ember', 4], ['night', 8]];
export const integer = value => Number.isFinite(value) ? Math.min(10000000, Math.max(0, Math.floor(value))) : 0;

const MAX_REMOTE_TEXT = 160;
const MAX_REMOTE_ID = 64;
const MAX_REMOTE_PRICE = 1_000_000;

/** Fusionne dans `SHOP_ITEMS` les articles dynamiques reçus de `/api/blackline/shop` (Neon). */
export function mergeRemoteShopItems(remoteItems) {
  if (!Array.isArray(remoteItems)) return 0;
  let added = 0;
  const validKinds = new Set(['weapon', 'shot', 'kill', 'skin', 'outfit', 'vehicle', 'boost']);
  for (const raw of remoteItems) {
    if (!raw || typeof raw !== 'object') continue;
    const id = typeof raw.id === 'string' ? raw.id.trim().slice(0, MAX_REMOTE_ID) : '';
    const kind = typeof raw.kind === 'string' ? raw.kind.trim() : '';
    const target = typeof raw.target === 'string' ? raw.target.trim().slice(0, MAX_REMOTE_ID) : '';
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, MAX_REMOTE_TEXT) : '';
    if (!id || !validKinds.has(kind) || !target || !name) continue;
    const rawPrice = Number(raw.price);
    const price = Number.isFinite(rawPrice) ? Math.min(MAX_REMOTE_PRICE, Math.max(0, Math.floor(rawPrice))) : 0;
    const next = {
      id,
      kind,
      target,
      name,
      subtitle: typeof raw.subtitle === 'string' && raw.subtitle.trim() ? raw.subtitle.trim().slice(0, 64) : kind.toUpperCase(),
      price,
      rarity: typeof raw.rarity === 'string' && raw.rarity.trim() ? raw.rarity.trim().slice(0, 32) : 'STANDARD',
      color: typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : '#52e6c8',
      description: typeof raw.description === 'string' ? raw.description.trim().slice(0, 320) : '',
    };
    const idx = SHOP_ITEMS.findIndex(s => s.id === id);
    if (idx >= 0) {
      SHOP_ITEMS[idx] = next;
    } else {
      SHOP_ITEMS.push(next);
      added++;
    }
  }
  return added;
}

export const PRICE_MIN_MULT = 0.85, PRICE_MAX_MULT = 1.2;
const round5 = v => Math.round(v / 5) * 5;
export function priceBounds(item) { return [Math.max(0, round5(item.price * PRICE_MIN_MULT)), round5(item.price * PRICE_MAX_MULT)]; }
export function paidPrice(item, price) {
  if (!Number.isFinite(price)) return item.price;
  const [min, max] = priceBounds(item);
  return Math.min(max, Math.max(min, Math.round(price)));
}
const recordedPaid = input => input.paid && typeof input.paid === 'object' && !Array.isArray(input.paid) ? input.paid : {};
const grantedIds = input => new Set(Array.isArray(input.granted) ? input.granted.filter(id => typeof id === 'string' && id.length > 0 && id.length <= MAX_REMOTE_ID) : []);

/**
 * Normalise une collection persistée sans jamais confisquer :
 *  - BL-01 : un ID inconnu (article boutique distant non encore synchronisé) reste préservé ;
 *  - BL-05 : un article déjà acheté reste acquis même après une hausse de prix ultérieure.
 */
export function normalizeCollection(value, xp = 0, bwBonus = 0, passSpent = 0) {
  const input = value && typeof value === 'object' ? value : {}, purchases = [], paid = {}, recorded = recordedPaid(input), granted = grantedIds(input);
  let left = Math.max(0, STARTING_BW + Math.floor(integer(xp) / XP_PER_BW) + integer(bwBonus) - integer(passSpent));
  for (const id of Array.isArray(input.purchases) ? input.purchases : []) {
    if (typeof id !== 'string' || id.length === 0 || id.length > MAX_REMOTE_ID || purchases.includes(id)) continue;
    const item = SHOP_ITEMS.find(s => s.id === id);
    if (!item) {
      // Article distant pas encore chargé dans SHOP_ITEMS : on préserve l'achat et son prix mémorisé.
      purchases.push(id);
      if (Object.hasOwn(recorded, id) && Number.isFinite(recorded[id])) {
        paid[id] = Math.min(MAX_REMOTE_PRICE, Math.max(0, Math.round(recorded[id])));
      }
      continue;
    }
    const hasRecorded = Object.hasOwn(recorded, id);
    const cost = granted.has(id) ? 0 : hasRecorded ? paidPrice(item, recorded[id]) : item.price;
    purchases.push(id);
    left = Math.max(0, left - cost);
    if (granted.has(id)) paid[id] = 0;
    else if (hasRecorded) paid[id] = cost;
  }
  const owns = (kind, target) => SHOP_ITEMS.some(s => s.kind === kind && s.target === target && purchases.includes(s.id));
  const result = { purchases, shot: owns('shot', input.shot) ? input.shot : 'standard', kill: owns('kill', input.kill) ? input.kill : 'none' };
  if (Object.keys(paid).length) result.paid = paid;
  const validGranted = [...granted].filter(id => purchases.includes(id));
  if (validGranted.length) result.granted = validGranted;
  return result;
}

export function wallet(profile) {
  const bonus = integer(profile?.bwBonus);
  const passSpent = integer(profile?.blackworld?.passSpent);
  const collection = normalizeCollection(profile.collection, profile.xp, bonus, passSpent);
  const spent = SHOP_ITEMS.filter(s => collection.purchases.includes(s.id)).reduce((sum, s) => sum + (collection.paid?.[s.id] ?? s.price), 0);
  return Math.max(0, STARTING_BW + Math.floor(integer(profile.xp) / XP_PER_BW) + bonus - spent - passSpent);
}

export function ownsWeapon(collection, id) { return FREE_WEAPONS.includes(id) || SHOP_ITEMS.some(s => s.kind === 'weapon' && s.target === id && collection?.purchases?.includes(s.id)); }
export function ownsSkin(collection, id, level = 1) { if (FREE_SKINS.some(([s, req]) => s === id && level >= req)) return true; return SHOP_ITEMS.some(s => s.kind === 'skin' && s.target === id && collection?.purchases?.includes(s.id)); }
export function ownsOutfit(collection, id) { return FREE_OUTFITS.includes(id) || SHOP_ITEMS.some(s => s.kind === 'outfit' && s.target === id && collection?.purchases?.includes(s.id)); }
export function ownsVehicle(collection, id) { return FREE_VEHICLES.includes(id) || SHOP_ITEMS.some(s => s.kind === 'vehicle' && s.target === id && collection?.purchases?.includes(s.id)); }
export function ownedVehicles(collection) { return [...FREE_VEHICLES, ...SHOP_ITEMS.filter(s => s.kind === 'vehicle' && collection?.purchases?.includes(s.id)).map(s => s.target)]; }

function ensureBlackworldObj(profile) {
  profile.blackworld = profile.blackworld && typeof profile.blackworld === 'object'
    ? profile.blackworld
    : { lastDistrict: 'owl', difficulty: 'normal', discoveredDistricts: ['owl'], visitedBuildings: [], dialoguesCompleted: 0, shootoutsWon: 0, eventsWon: 0, reputation: { owl: 20, sylva: 0, givremur: 0, braise: 0, port_aigue: 0, apex_chantier: 0, foret_est: 10, montagnes_ouest: 10, lac_nord: 10, zoo_sud: 10 }, playSeconds: 0, completedMissions: [], completedSideMissions: [], missionGrades: {}, contractsCompleted: 0, aircraftDowned: 0, npcMemory: {}, nightSeconds: 0, safehouseVisits: 0, greenhouseHarvests: 0, arcadeBestMs: 0, viewpoints: [], codexDistricts: [] };
  return profile.blackworld;
}

export function setPersonalVehicleChoice(profile, target) {
  profile.collection = normalizeCollection(profile.collection, profile.xp, integer(profile?.bwBonus), integer(profile?.blackworld?.passSpent));
  if (!ownsVehicle(profile.collection, target)) return false;
  const bw = ensureBlackworldObj(profile);
  bw.personalVehicle = target;
  const slots = Array.isArray(bw.garageSlots) ? [bw.garageSlots[0] ?? null, bw.garageSlots[1] ?? null] : ['citadine', null];
  if (!slots.includes(target)) {
    if (!slots[0]) slots[0] = target;
    else if (!slots[1]) slots[1] = target;
    else slots[0] = target;
  }
  bw.garageSlots = slots;
  return true;
}

export function assignGarageSlot(profile, slotIndex, target) {
  if (slotIndex !== 0 && slotIndex !== 1) return false;
  profile.collection = normalizeCollection(profile.collection, profile.xp, integer(profile?.bwBonus), integer(profile?.blackworld?.passSpent));
  if (target !== null && !ownsVehicle(profile.collection, target)) return false;
  const bw = ensureBlackworldObj(profile);
  const slots = Array.isArray(bw.garageSlots) ? [bw.garageSlots[0] ?? null, bw.garageSlots[1] ?? null] : ['citadine', null];
  slots[slotIndex] = target;
  bw.garageSlots = slots;
  if (target && !bw.personalVehicle) bw.personalVehicle = target;
  return true;
}

/** Débloque gratuitement un objet boutique (ex. récompense d'étape du BlackWorld Pass). */
export function grantCollectionItem(profile, id) {
  const item = SHOP_ITEMS.find(s => s.id === id);
  if (!item) return false;
  const bonus = integer(profile?.bwBonus);
  const passSpent = integer(profile?.blackworld?.passSpent);
  const collection = normalizeCollection(profile.collection, profile.xp, bonus, passSpent);
  if (!collection.purchases.includes(id)) {
    collection.purchases.push(id);
    collection.paid = { ...collection.paid, [id]: 0 };
    collection.granted = [...new Set([...(Array.isArray(collection.granted) ? collection.granted : []), id])];
  }
  profile.collection = collection;
  return true;
}

export function purchase(profile, id, price) {
  const item = SHOP_ITEMS.find(s => s.id === id);
  if (!item) return { ok: false, message: 'Article introuvable.' };
  const bonus = integer(profile?.bwBonus);
  const passSpent = integer(profile?.blackworld?.passSpent);
  const collection = normalizeCollection(profile.collection, profile.xp, bonus, passSpent);
  if (item.kind !== 'boost' && collection.purchases.includes(id)) {
    return { ok: false, message: 'Cet article est déjà dans votre collection.' };
  }
  const cost = price === undefined ? item.price : paidPrice(item, price);
  if (wallet(profile) < cost) {
    return { ok: false, message: 'BW insuffisants. Terminez des quêtes, fusillades ou opérations pour gagner des BW.' };
  }
  if (item.kind === 'boost') {
    const bw = ensureBlackworldObj(profile);
    bw.passSpent = integer(bw.passSpent) + cost;
    profile.collection = collection;
    return { ok: true, message: `${item.name} activé !`, boostTarget: item.target };
  }
  collection.purchases.push(id);
  collection.paid = { ...collection.paid, [id]: cost };
  profile.collection = collection;
  return { ok: true, message: `${item.name} ajouté à votre collection.` };
}

export function equipItem(profile, id) {
  const bonus = integer(profile?.bwBonus);
  const passSpent = integer(profile?.blackworld?.passSpent);
  profile.collection = normalizeCollection(profile.collection, profile.xp, bonus, passSpent);
  const item = SHOP_ITEMS.find(s => s.id === id);
  if (!item || !profile.collection.purchases.includes(id)) return false;
  if (item.kind === 'weapon') {
    const slots = profile.career?.loadout;
    if (Array.isArray(slots) && !slots.includes(item.target)) {
      const selected = slots.indexOf(profile.weapon), slot = selected >= 0 ? selected : slots.findIndex(i => ownsWeapon(profile.collection, i));
      if (slot >= 0) slots[slot] = item.target;
    }
    profile.weapon = item.target;
  } else if (item.kind === 'skin') {
    const wId = profile.weapon || 'ar';
    profile.weaponProgress = profile.weaponProgress || {};
    profile.weaponProgress[wId] = profile.weaponProgress[wId] || { xp: 0, kills: 0, headshots: 0, equipped: [], progressVersion: 2, power: 0 };
    profile.weaponProgress[wId].skin = item.target;
  } else if (item.kind === 'outfit') {
    profile.career = profile.career && typeof profile.career === 'object' ? profile.career : {};
    profile.career.appearance = profile.career.appearance && typeof profile.career.appearance === 'object' ? profile.career.appearance : { self: 'ranger', ally: 'urban', enemy: 'desert' };
    profile.career.appearance.self = item.target;
  } else if (item.kind === 'vehicle') {
    return setPersonalVehicleChoice(profile, item.target);
  } else {
    profile.collection[item.kind] = item.target;
  }
  return true;
}

export function effectColor(id) { return id === 'ion' ? 0x77deed : id === 'violet' ? 0xb6a0ff : id === 'thermite' ? 0xff7b3b : id === 'cryo' ? 0x9eeeff : 0xffd9a2; }
