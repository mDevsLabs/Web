export type PersonalVehicleCategory = 'car' | 'motorcycle';

export type PersonalVehicleModelId =
  | 'citadine'
  | 'sentinel_gt'
  | 'apex_coupe'
  | 'nomad_suv'
  | 'solaris_x'
  | 'touring_v6'
  | 'titan_pickup'
  | 'gt8_coupe'
  | 'moto_hornet'
  | 'moto_viper'
  | 'moto_lynx'
  | 'scooter_300'
  | 'moto_caferacer';

export const DEFAULT_PERSONAL_VEHICLE: PersonalVehicleModelId = 'citadine';

/** Normalise la paire d'emplacements (strictement 2 places) selon la liste des véhicules possédés. */
export function normalizeGarageSlots(
  raw: unknown,
  ownedIds: readonly string[],
  fallbackPersonal: string = DEFAULT_PERSONAL_VEHICLE
): [string | null, string | null] {
  const owned = new Set(ownedIds);
  const validPersonal = owned.has(fallbackPersonal) ? fallbackPersonal : DEFAULT_PERSONAL_VEHICLE;
  if (!Array.isArray(raw)) {
    return [validPersonal, null];
  }
  const s0 = typeof raw[0] === 'string' && owned.has(raw[0]) ? raw[0] : null;
  const s1 = typeof raw[1] === 'string' && owned.has(raw[1]) ? raw[1] : null;
  if (!s0 && !s1) return [validPersonal, null];
  if (!s0 && s1) return s1 === validPersonal ? [validPersonal, null] : [validPersonal, s1];
  return [s0, s1];
}
