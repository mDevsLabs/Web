/**
 * Système visuel de port physique des colis et balises de livraison 3D.
 *
 * Gère :
 *  - Les colis portés en main par le joueur en vue 1P (suivi fluide caméra + balancement) ;
 *  - Les colis posés temporairement au sol (`status === 'ground'`) ;
 *  - Le cadre au sol de stationnement camion devant le destinataire ou le quai ;
 *  - La zone lumineuse de dépôt finale (comptoir intérieur ou sas de livraison).
 */

import * as T from 'three';
import type { LogisticsState, ParcelItem } from './logistics-contracts.ts';
import { disposeOccupantGroup } from './vehicle-occupant-mesh.ts';
import { TRUCK_LENGTH, TRUCK_WIDTH, WAREHOUSE_HUB, type ParcelKind } from './truck-layout.ts';

function buildParcelVisualMesh(
  kind: ParcelKind,
  ownedGeos: T.BufferGeometry[],
  ownedMats: T.Material[]
): T.Group {
  const grp = new T.Group();
  const boxColors: Record<ParcelKind, number> = {
    standard: 0xa67c52,
    fragile: 0xd9b36c,
    urgent: 0x334155,
  };
  const bandColors: Record<ParcelKind, number> = {
    standard: 0x6b4c2e,
    fragile: 0xf59e0b,
    urgent: 0x22d3ee,
  };

  const boxGeo = new T.BoxGeometry(0.46, 0.3, 0.4);
  const bandGeo = new T.BoxGeometry(0.47, 0.06, 0.11);
  const labelGeo = new T.BoxGeometry(0.16, 0.015, 0.12);
  ownedGeos.push(boxGeo, bandGeo, labelGeo);

  const boxMat = new T.MeshStandardMaterial({ color: boxColors[kind], roughness: 0.78 });
  const bandMat = new T.MeshStandardMaterial({
    color: bandColors[kind],
    roughness: 0.35,
    emissive: kind === 'urgent' ? 0x0891b2 : kind === 'fragile' ? 0x92400e : 0x000000,
    emissiveIntensity: 0.45,
  });
  const labelMat = new T.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
  ownedMats.push(boxMat, bandMat, labelMat);

  const body = new T.Mesh(boxGeo, boxMat);
  const band = new T.Mesh(bandGeo, bandMat);
  band.position.y = 0.09;
  const label = new T.Mesh(labelGeo, labelMat);
  label.position.set(0.1, 0.155, 0.08);
  grp.add(body, band, label);
  return grp;
}

export { buildParcelVisualMesh };

export class ParcelCarryVisualSystem {
  readonly root = new T.Group();
  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];

  private readonly heldMeshes: Record<ParcelKind, T.Group>;
  private readonly groundGroup = new T.Group();
  private readonly groundSlots = new Map<string, T.Group>();
  private readonly truckZoneFrame: T.Group;
  private readonly truckZoneMat: T.MeshBasicMaterial;
  private readonly dropBeaconGroup: T.Group;
  private readonly dropRingMat: T.MeshBasicMaterial;
  private readonly dropDiamond: T.Mesh;
  private time = 0;

  constructor() {
    this.root.name = 'ParcelCarryVisuals';
    this.heldMeshes = {
      standard: buildParcelVisualMesh('standard', this.ownedGeos, this.ownedMats),
      fragile: buildParcelVisualMesh('fragile', this.ownedGeos, this.ownedMats),
      urgent: buildParcelVisualMesh('urgent', this.ownedGeos, this.ownedMats),
    };
    for (const k of ['standard', 'fragile', 'urgent'] as const) {
      this.heldMeshes[k].visible = false;
      this.heldMeshes[k].scale.setScalar(0.84);
      this.root.add(this.heldMeshes[k]);
    }

    this.root.add(this.groundGroup);

    // Cadre au sol d'aire de stationnement camion devant la destination cible
    this.truckZoneFrame = new T.Group();
    this.truckZoneMat = new T.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72, side: T.DoubleSide });
    this.ownedMats.push(this.truckZoneMat);
    const zw = TRUCK_WIDTH + 0.8;
    const zl = TRUCK_LENGTH + 0.9;
    const barGeoX = new T.PlaneGeometry(zw, 0.18);
    const barGeoZ = new T.PlaneGeometry(0.18, zl);
    this.ownedGeos.push(barGeoX, barGeoZ);
    for (const sz of [-zl * 0.5, zl * 0.5]) {
      const m = new T.Mesh(barGeoX, this.truckZoneMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(0, 0.04, sz);
      this.truckZoneFrame.add(m);
    }
    for (const sx of [-zw * 0.5, zw * 0.5]) {
      const m = new T.Mesh(barGeoZ, this.truckZoneMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(sx, 0.04, 0);
      this.truckZoneFrame.add(m);
    }
    this.truckZoneFrame.visible = false;
    this.root.add(this.truckZoneFrame);

    // Balise de point de dépose à pied
    this.dropBeaconGroup = new T.Group();
    this.dropRingMat = new T.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.88, side: T.DoubleSide });
    this.ownedMats.push(this.dropRingMat);
    const ringGeo = new T.RingGeometry(0.54, 0.72, 24);
    const diamGeo = new T.OctahedronGeometry(0.22, 0);
    this.ownedGeos.push(ringGeo, diamGeo);
    const ring = new T.Mesh(ringGeo, this.dropRingMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    this.dropDiamond = new T.Mesh(diamGeo, this.dropRingMat);
    this.dropDiamond.position.y = 1.45;
    this.dropBeaconGroup.add(ring, this.dropDiamond);
    this.dropBeaconGroup.visible = false;
    this.root.add(this.dropBeaconGroup);
  }

  /** Met à jour la position du colis porté, des colis posés au sol et des balises de tournée. */
  sync(
    logistics: LogisticsState,
    playerPose: { x: number; y: number; z: number; yaw: number; pitch: number; moving: boolean; inVehicle: boolean },
    nextTarget: ParcelItem | null,
    dt: number
  ): void {
    this.time += dt;
    const held = logistics.heldParcelId && logistics.activeContract
      ? logistics.activeContract.parcels.find((p) => p.id === logistics.heldParcelId) ?? null
      : null;

    // 1. Colis tenu en main devant la caméra du joueur
    for (const k of ['standard', 'fragile', 'urgent'] as const) {
      const mesh = this.heldMeshes[k];
      const show = Boolean(held && held.kind === k && !playerPose.inVehicle);
      mesh.visible = show;
      if (show) {
        const fwdX = -Math.sin(playerPose.yaw);
        const fwdZ = -Math.cos(playerPose.yaw);
        const bobY = playerPose.moving ? Math.sin(this.time * 9.5) * 0.018 : Math.sin(this.time * 2.2) * 0.006;
        const bobX = playerPose.moving ? Math.cos(this.time * 4.75) * 0.014 : 0;
        const rightX = Math.cos(playerPose.yaw);
        const rightZ = -Math.sin(playerPose.yaw);
        mesh.position.set(
          playerPose.x + fwdX * 0.56 + rightX * bobX,
          playerPose.y + 1.24 + bobY,
          playerPose.z + fwdZ * 0.56 + rightZ * bobX
        );
        mesh.rotation.set(0.08 + playerPose.pitch * 0.15, playerPose.yaw, 0);
      }
    }

    // 2. Colis posés au sol temporairement
    const activeGroundIds = new Set<string>();
    if (logistics.activeContract) {
      for (const p of logistics.activeContract.parcels) {
        if (p.status !== 'ground') continue;
        activeGroundIds.add(p.id);
        let grp = this.groundSlots.get(p.id);
        if (!grp) {
          grp = buildParcelVisualMesh(p.kind, this.ownedGeos, this.ownedMats);
          this.groundGroup.add(grp);
          this.groundSlots.set(p.id, grp);
        }
        grp.visible = true;
        grp.position.set(p.worldX, p.worldY + 0.16, p.worldZ);
        grp.rotation.y = this.time * 0.5;
      }
    }
    for (const [id, grp] of this.groundSlots.entries()) {
      if (!activeGroundIds.has(id)) {
        // Retire le groupe du sol et libère ses ressources : sans cela, chaque
        // tournée accumulait des groupes/Matériaux jusqu'au démontage (fuite).
        grp.visible = false;
        grp.removeFromParent();
        disposeOccupantGroup(grp);
        this.groundSlots.delete(id);
      }
    }

    // 3. Balises de stationnement camion et de dépôt final
    if (nextTarget && nextTarget.status !== 'delivered') {
      if (nextTarget.status === 'rack' || nextTarget.status === 'ground') {
        this.truckZoneFrame.visible = false;
        this.dropBeaconGroup.visible = true;
        const anchor = nextTarget.status === 'rack'
          ? { x: nextTarget.worldX, y: 0, z: nextTarget.worldZ }
          : { x: nextTarget.worldX, y: nextTarget.worldY, z: nextTarget.worldZ };
        this.dropBeaconGroup.position.set(anchor.x, anchor.y, anchor.z);
        this.dropRingMat.color.setHex(0x22d3ee);
      } else {
        // Colis en camion ou en main : indique l'arrêt camion ET l'emplacement final de dépôt
        this.truckZoneFrame.visible = nextTarget.status === 'truck';
        this.truckZoneFrame.position.set(nextTarget.truckParkPose.x, 0.02, nextTarget.truckParkPose.z);
        this.truckZoneFrame.rotation.y = nextTarget.truckParkPose.yaw;
        this.truckZoneMat.color.setHex(0x38bdf8);

        this.dropBeaconGroup.visible = true;
        this.dropBeaconGroup.position.set(
          nextTarget.dropAnchor.x,
          nextTarget.dropAnchor.y,
          nextTarget.dropAnchor.z
        );
        this.dropRingMat.color.setHex(held && held.id === nextTarget.id ? 0x22c55e : 0xf59e0b);
      }
      this.dropDiamond.rotation.y = this.time * 2.4;
      this.dropDiamond.position.y = 1.35 + Math.sin(this.time * 3.4) * 0.14;
    } else if (logistics.activeContract?.completed) {
      // Tournée terminée : petit indicateur retour quai
      this.truckZoneFrame.visible = true;
      this.truckZoneFrame.position.set(WAREHOUSE_HUB.docks[0].parkPose.x, 0.02, WAREHOUSE_HUB.docks[0].parkPose.z);
      this.truckZoneFrame.rotation.y = WAREHOUSE_HUB.docks[0].parkPose.yaw;
      this.truckZoneMat.color.setHex(0x22c55e);
      this.dropBeaconGroup.visible = false;
    } else {
      this.truckZoneFrame.visible = false;
      this.dropBeaconGroup.visible = false;
    }
  }

  dispose(): void {
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
    this.ownedGeos.length = 0;
    this.ownedMats.length = 0;
  }
}
