import type { BusSystem } from './bus-controller.ts';
import type { MetroSystem } from './metro-controller.ts';
import type { TramSystem } from './tram-controller.ts';
import type { TruckSystem } from './truck-controller.ts';
import type { VehicleController } from './vehicle-controller.ts';

const EMPTY: never[] = [];
const emptyList = () => EMPTY;
const noop = () => {};
const noopFalse = () => false;
const noopNull = () => null;

export function createVehicleStub(): VehicleController {
  return {
    active: false,
    promptFor: noopNull,
    hud: noopNull,
    step: noop,
    reset: noop,
    dispose: noop,
    syncGarageVehicles: noop,
    repairAllPersonal: noop,
    garageSummary: emptyList,
    deliverPersonalToDriveway: noopNull,
    deliverValetVehicle: () => ({ ok: false, message: 'Réseau routier en cours d’initialisation…', distMeters: 0 }),
    vehicleBoxes: emptyList,
    trafficObstacles: emptyList,
    movingBodies: emptyList,
    headlightSources: emptyList,
    enterNearest: noopFalse,
    exit: noop,
    toggle: noopFalse,
    updateDriver: noop,
    handbrakePulse: noop,
    absorbPlayerDamage: noopFalse,
    bulletHit: noopFalse,
    blast: noopFalse,
    trafficHit: noopNull,
    findManagedByBox: noopNull,
    visitVisuals: noop,
  } as unknown as VehicleController;
}

export function createTramStub(): TramSystem {
  return {
    isPlayerInTram: false,
    isPlayerDriving: noopFalse,
    step: noop,
    dispose: noop,
    forceExit: noop,
    promptFor: noopNull,
    interact: noopFalse,
    applyLook: noop,
    setHudDriveInput: noop,
    updatePlayerInTram: noop,
    hudSnapshot: noopNull,
    mapTrams: emptyList,
    getStopEtaSeconds: noopNull,
    getAllColliders: emptyList,
    getPlayerUnitColliders: emptyList,
    trafficObstacles: emptyList,
    activeCrossings: emptyList,
    movingBodies: emptyList,
    pushActorOutOfTrams: noop,
    visitVisuals: noop,
  } as unknown as TramSystem;
}

export function createMetroStub(): MetroSystem {
  return {
    isPlayerInMetro: false,
    isPlayerDriving: noopFalse,
    step: noop,
    dispose: noop,
    forceExit: noop,
    promptFor: noopNull,
    interact: noopFalse,
    applyLook: noop,
    setHudDriveInput: noop,
    updatePlayerInMetro: noop,
    hudSnapshot: noopNull,
    mapMetros: emptyList,
    escalatorVelocityAt: noopNull,
    isNearMetro: noopFalse,
    nearestSafePlatformPoint: noopNull,
    visitVisuals: noop,
  } as unknown as MetroSystem;
}

export function createBusStub(): BusSystem {
  return {
    isPlayerInBus: false,
    isPlayerDriving: noopFalse,
    update: noop,
    dispose: noop,
    forceExit: noop,
    promptFor: noopNull,
    interact: noopFalse,
    handleKeyDown: noopFalse,
    handleAction: noop,
    applyLook: noop,
    updatePlayerInBus: noop,
    hudSnapshot: noopNull,
    mapBuses: emptyList,
    getStopEtaSeconds: noopNull,
    getColliders: emptyList,
    trafficObstacles: emptyList,
    visitVisuals: noop,
  } as unknown as BusSystem;
}

export function createTruckStub(): TruckSystem {
  return {
    isPlayerInTruck: false,
    activeTruckId: null,
    update: noop,
    dispose: noop,
    forceExit: noop,
    promptFor: noopNull,
    interact: noopFalse,
    handleKeyDown: noopFalse,
    handleAction: noop,
    applyLook: noop,
    updatePlayerInTruck: noop,
    hudSnapshot: noopNull,
    mapTrucks: emptyList,
    getColliders: emptyList,
    trafficObstacles: emptyList,
    getActiveGpsRoute: emptyList,
    getActiveCourierPositions: emptyList,
    isNpcDockBusy: noopFalse,
    recallPlayerTruck: () => ({ ok: false, message: 'Flotte logistique en cours d’initialisation…' }),
    visitVisuals: noop,
  } as unknown as TruckSystem;
}
