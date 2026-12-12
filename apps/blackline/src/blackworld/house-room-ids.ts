/** Identifiants des pièces de la villa (extrait minimal sans géométrie ni physique). */
export const HOUSE_ROOM_IDS = [
  'entree',
  'salon',
  'cuisine',
  'arsenal',
  'garage',
  'bureau',
  'chambre',
  'chambre_sport',
  'salle_de_bain',
  'dressing',
  'exterieur',
] as const;

export type HouseRoomId = (typeof HOUSE_ROOM_IDS)[number];
