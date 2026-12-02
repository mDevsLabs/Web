/**
 * Infrastructures 3D du Hub Logistique BlackFreight 01 (Port-Aigue · port-hangar-1).
 *
 * Étend `port-hangar-1` sans casser la grille 8×8 ni la Place du Phare :
 *  - Cour bétonnée Ouest avec marquages au sol et 3 quais de chargement (`h = 0.22 m`
 *    respectant le seuil piéton <= 0.38 m) ;
 *  - Auvent industriel couvert avec panneaux LED `QUAI 01 / 02 / 03` et balises d'état ;
 *  - Terminal d'expédition à l'intérieur du hangar + borne secondaire sur le quai ;
 *  - 24 colis 3D dynamiques posés sur les rayonnages A/B/C et synchronisés en direct
 *    avec le stock et le contrat actif.
 */

import * as T from 'three';
import type { Box } from '../types.ts';
import type { LogisticsState } from './logistics-contracts.ts';
import { WAREHOUSE_HUB, type ParcelKind } from './truck-layout.ts';

function makeYardSignTexture(title: string, subtitle: string, accent: string): T.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f1722';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 504, 120);
    ctx.fillStyle = accent;
    ctx.fillRect(16, 20, 12, 88);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 38px "JetBrains Mono", monospace';
    ctx.fillText(title, 44, 62);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 22px "JetBrains Mono", monospace';
    ctx.fillText(subtitle, 44, 100);
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

export class WarehouseLogisticsVisual {
  readonly root = new T.Group();
  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];
  private readonly ownedTex: T.Texture[] = [];
  private readonly rackParcelMeshes: T.Group[] = [];
  private readonly rackHighlightRings: T.Mesh[] = [];
  private readonly dockBeaconMats: T.MeshStandardMaterial[] = [];
  private readonly colliders: Box[] = [];
  private time = 0;

  constructor() {
    this.root.name = 'WarehouseLogisticsHub';
    this.buildYardAndDocks();
    this.buildInteriorTerminalsAndRacks();
  }

  private geo<G extends T.BufferGeometry>(g: G): G {
    this.ownedGeos.push(g);
    return g;
  }

  private mat<M extends T.Material>(m: M): M {
    this.ownedMats.push(m);
    return m;
  }

  private addBox(
    parent: T.Object3D,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    m: T.Material
  ): T.Mesh {
    const mesh = new T.Mesh(this.geo(new T.BoxGeometry(w, h, d)), m);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  private buildYardAndDocks(): void {
    const deck = WAREHOUSE_HUB.dockDeck;

    const asphaltMat = this.mat(new T.MeshStandardMaterial({ color: 0x262c34, roughness: 0.92, metalness: 0.05 }));
    const concreteMat = this.mat(new T.MeshStandardMaterial({ color: 0x5c646d, roughness: 0.85, metalness: 0.08 }));
    const stripeMat = this.mat(new T.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5, metalness: 0.1 }));
    const steelMat = this.mat(new T.MeshStandardMaterial({ color: 0x2f3b47, roughness: 0.45, metalness: 0.65 }));
    const roofMat = this.mat(new T.MeshStandardMaterial({ color: 0x3b4d5e, roughness: 0.55, metalness: 0.35 }));
    const bumperMat = this.mat(new T.MeshStandardMaterial({ color: 0x16181c, roughness: 0.85 }));

    // 1. Dalle béton de la Cour Logistique Ouest (x = 127.5..162, z = 256..292) + bateau vers x = 120
    this.addBox(this.root, 34.5, 0.03, 36.0, 144.8, 0.015, 274.0, asphaltMat);
    // Bateau charretier reliant la cour à la chaussée Ouest (x = 124.5..128.0)
    this.addBox(this.root, 5.0, 0.03, 24.0, 126.0, 0.016, 274.0, asphaltMat);

    // Cheminement piéton peint reliant la grande porte Sud/Nord de port-hangar-1 au quai Ouest
    this.addBox(this.root, 10.5, 0.028, 3.2, 165.0, 0.015, 274.0, concreteMat);
    this.addBox(this.root, 10.5, 0.03, 0.16, 165.0, 0.018, 272.5, stripeMat);
    this.addBox(this.root, 10.5, 0.03, 0.16, 165.0, 0.018, 275.5, stripeMat);

    // 2. Plateforme de quai surélevée (h = 0.22 m <= 0.38 m : franchissable sans escalader)
    this.addBox(this.root, deck.w, deck.h, deck.d, deck.x, deck.h * 0.5, deck.z, concreteMat);
    // Liseré jaune de sécurité au bord Ouest du quai
    this.addBox(this.root, 0.24, 0.02, deck.d - 0.3, deck.x - deck.w * 0.5 + 0.14, deck.h + 0.01, deck.z, stripeMat);
    // Rampes douces Nord & Sud
    const rampGeo = this.geo(new T.BoxGeometry(deck.w, 0.08, 1.8));
    for (const rz of [deck.z - deck.d * 0.5 - 0.85, deck.z + deck.d * 0.5 + 0.85]) {
      const ramp = new T.Mesh(rampGeo, concreteMat);
      ramp.position.set(deck.x, deck.h * 0.48, rz);
      ramp.rotation.x = rz < deck.z ? -0.12 : 0.12;
      this.root.add(ramp);
    }

    // Collider marchable du quai (height = 0.22 <= 0.38, donc pas bloquant pour navNodes ni véhicule hors contact)
    this.colliders.push({
      x: deck.x,
      y: 0,
      z: deck.z,
      w: deck.w,
      d: deck.d,
      h: deck.h,
      kind: 'loading_dock',
    });

    // 3. Auvent métallique léger couvrant les 3 quais (poteaux en retrait côté Est pour circulation libre)
    const canopyY = 4.45;
    this.addBox(this.root, 7.6, 0.16, 30.8, deck.x - 0.6, canopyY, deck.z, roofMat);
    this.addBox(this.root, 7.8, 0.22, 0.2, deck.x - 0.6, canopyY, deck.z - 15.4, stripeMat);
    this.addBox(this.root, 7.8, 0.22, 0.2, deck.x - 0.6, canopyY, deck.z + 15.4, stripeMat);
    for (const pz of [259.6, 269.0, 279.0, 288.4]) {
      this.addBox(this.root, 0.22, canopyY, 0.22, deck.x + deck.w * 0.5 - 0.25, canopyY * 0.5, pz, steelMat);
      this.colliders.push({
        x: deck.x + deck.w * 0.5 - 0.25,
        y: 0,
        z: pz,
        w: 0.26,
        d: 0.26,
        h: canopyY,
        kind: 'pole',
      });
    }

    // Panneau d'enseigne principal de la Cour Logistique
    const signTex = makeYardSignTexture('BLACKFREIGHT · HUB 01', 'ENTREPOSAGE & QUAI LIVRAISONS', '#38bdf8');
    this.ownedTex.push(signTex);
    const signMat = this.mat(new T.MeshStandardMaterial({ map: signTex, roughness: 0.4, emissive: 0x0b2030, emissiveMap: signTex, emissiveIntensity: 0.65 }));
    const signMesh = new T.Mesh(this.geo(new T.BoxGeometry(0.14, 1.3, 6.2)), signMat);
    signMesh.position.set(deck.x - 4.45, canopyY + 0.65, deck.z);
    this.root.add(signMesh);

    // 4. Marquages au sol et butoirs des 3 quais (QUAI 01, QUAI 02, QUAI 03)
    WAREHOUSE_HUB.docks.forEach((dock, i) => {
      const bz = dock.parkPose.z;
      // Lignes latérales jaunes de travée camion
      for (const dz of [-2.2, 2.2]) {
        this.addBox(this.root, 8.2, 0.025, 0.14, dock.parkPose.x - 0.2, 0.026, bz + dz, stripeMat);
      }
      // Butoirs caoutchouc en bord de quai
      for (const dz of [-0.95, 0.95]) {
        this.addBox(this.root, 0.22, 0.28, 0.45, deck.x - deck.w * 0.5 - 0.08, 0.42, bz + dz, bumperMat);
      }
      // Plaque numérotée au fronton de chaque quai
      const dockTex = makeYardSignTexture(
        dock.label,
        dock.role === 'player' ? `CAMION ${dock.truckCode} · JOUEUR` : `FLUX IA · ${dock.truckCode}`,
        dock.role === 'player' ? '#22d3ee' : '#f59e0b'
      );
      this.ownedTex.push(dockTex);
      const dockBoardMat = this.mat(new T.MeshStandardMaterial({ map: dockTex, roughness: 0.45, emissive: 0x101820, emissiveIntensity: 0.45 }));
      const dockBoard = new T.Mesh(this.geo(new T.BoxGeometry(0.12, 0.85, 3.6)), dockBoardMat);
      dockBoard.position.set(deck.x - 4.42, 3.85, bz);
      this.root.add(dockBoard);

      // Balise d'état quai (vert = prêt, ambre = IA active)
      const beaconMat = this.mat(
        new T.MeshStandardMaterial({
          color: i < 2 ? 0x22c55e : 0xf59e0b,
          emissive: i < 2 ? 0x16a34a : 0xd97706,
          emissiveIntensity: 1.6,
        })
      );
      this.dockBeaconMats.push(beaconMat);
      const beacon = new T.Mesh(this.geo(new T.SphereGeometry(0.14, 10, 8)), beaconMat);
      beacon.position.set(deck.x - 4.45, 3.3, bz - 1.55);
      this.root.add(beacon);
    });
  }

  private buildInteriorTerminalsAndRacks(): void {
    const steelMat = this.mat(new T.MeshStandardMaterial({ color: 0x25384b, roughness: 0.42, metalness: 0.65 }));
    const beamMat = this.mat(new T.MeshStandardMaterial({ color: 0xe67e22, roughness: 0.48, metalness: 0.25 }));
    const consoleBodyMat = this.mat(new T.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.5 }));
    const screenTex = makeYardSignTexture('TERMINAL BLACKFREIGHT', '[E] CONTRATS & STOCKS', '#22d3ee');
    this.ownedTex.push(screenTex);
    const screenMat = this.mat(
      new T.MeshStandardMaterial({
        map: screenTex,
        emissive: 0x155e75,
        emissiveMap: screenTex,
        emissiveIntensity: 1.15,
      })
    );

    // Terminal principal à l'intérieur de port-hangar-1 + terminal extérieur sur le quai
    for (const pos of [WAREHOUSE_HUB.dispatchTerminal, WAREHOUSE_HUB.dockTerminal]) {
      const grp = new T.Group();
      grp.position.set(pos.x, pos.y, pos.z);
      this.addBox(grp, 0.72, 1.08, 0.56, 0, 0.54, 0, consoleBodyMat);
      const head = this.addBox(grp, 0.78, 0.52, 0.14, 0, 1.32, 0.04, consoleBodyMat);
      head.rotation.x = -0.3;
      const scr = this.addBox(grp, 0.66, 0.36, 0.04, 0, 1.32, 0.11, screenMat);
      scr.rotation.x = -0.3;
      this.root.add(grp);
      this.colliders.push({ x: pos.x, y: pos.y, z: pos.z, w: 0.78, d: 0.64, h: 1.55, kind: 'terminal' });
    }

    // Structures des 3 travées de rayonnages A (Standard), B (Fragile), C (Express)
    const rackDefs: { x: number; zCenter: number; lenZ: number; accent: number }[] = [
      { x: 171.2, zCenter: 261.9, lenZ: 4.0, accent: 0x94a3b8 },
      { x: 171.2, zCenter: 269.7, lenZ: 4.0, accent: 0xf59e0b },
      { x: 188.2, zCenter: 261.5, lenZ: 3.6, accent: 0x06b6d4 },
    ];
    for (const rd of rackDefs) {
      for (const yLevel of [0.38, 1.06, 1.74]) {
        this.addBox(this.root, 0.92, 0.06, rd.lenZ, rd.x, yLevel, rd.zCenter, beamMat);
      }
      for (const dz of [-rd.lenZ * 0.48, rd.lenZ * 0.48]) {
        for (const dx of [-0.42, 0.42]) {
          this.addBox(this.root, 0.07, 2.35, 0.07, rd.x + dx, 1.18, rd.zCenter + dz, steelMat);
        }
      }
      const badgeMat = this.mat(new T.MeshStandardMaterial({ color: rd.accent, emissive: rd.accent, emissiveIntensity: 0.6 }));
      this.addBox(this.root, 0.88, 0.08, rd.lenZ * 0.9, rd.x, 2.38, rd.zCenter, badgeMat);
      this.colliders.push({ x: rd.x, y: 0, z: rd.zCenter, w: 0.98, d: rd.lenZ, h: 2.35, kind: 'rack' });
    }

    // Création des 24 maillages de colis sur étagères (pilotés par `sync`)
    const crateColors: Record<ParcelKind, number> = {
      standard: 0xa67c52,
      fragile: 0xd9b36c,
      urgent: 0x334155,
    };
    const tapeColors: Record<ParcelKind, number> = {
      standard: 0x7c5836,
      fragile: 0xf59e0b,
      urgent: 0x22d3ee,
    };

    const matsByKind = new Map<ParcelKind, { box: T.MeshStandardMaterial; tape: T.MeshStandardMaterial }>();
    for (const k of ['standard', 'fragile', 'urgent'] as const) {
      matsByKind.set(k, {
        box: this.mat(new T.MeshStandardMaterial({ color: crateColors[k], roughness: 0.8 })),
        tape: this.mat(new T.MeshStandardMaterial({ color: tapeColors[k], roughness: 0.35, emissive: k === 'urgent' ? 0x0e7490 : k === 'fragile' ? 0x78350f : 0x000000, emissiveIntensity: 0.4 })),
      });
    }
    const highlightMat = this.mat(
      new T.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 1.5, transparent: true, opacity: 0.85 })
    );

    for (const slot of WAREHOUSE_HUB.racks) {
      const m = matsByKind.get(slot.kind)!;
      const g = new T.Group();
      g.position.set(slot.x, slot.y + 0.16, slot.z);
      const body = new T.Mesh(this.geo(new T.BoxGeometry(0.46, 0.3, 0.42)), m.box);
      const tape = new T.Mesh(this.geo(new T.BoxGeometry(0.48, 0.06, 0.12)), m.tape);
      tape.position.y = 0.09;
      g.add(body, tape);

      const ring = new T.Mesh(this.geo(new T.BoxGeometry(0.54, 0.04, 0.5)), highlightMat);
      ring.position.y = -0.14;
      ring.visible = false;
      g.add(ring);

      this.root.add(g);
      this.rackParcelMeshes.push(g);
      this.rackHighlightRings.push(ring);
    }
  }

  getColliders(): Box[] {
    return this.colliders;
  }

  /** Synchronise les 24 colis 3D d'étagère et les balises de quai avec le stock réel. */
  sync(logistics: LogisticsState, npcDockBusy: boolean, dt: number): void {
    this.time += dt;
    const pulse = 0.7 + 0.3 * Math.sin(this.time * 5.2);
    for (let i = 0; i < this.rackParcelMeshes.length; i++) {
      const slot = logistics.racks[i];
      const mesh = this.rackParcelMeshes[i];
      const ring = this.rackHighlightRings[i];
      if (!slot || !mesh) continue;
      mesh.visible = slot.occupied || slot.parcelId !== null;
      if (ring) {
        const isContractTarget = Boolean(slot.parcelId && logistics.activeContract && !logistics.heldParcelId);
        ring.visible = isContractTarget;
        if (isContractTarget) ring.scale.setScalar(0.96 + pulse * 0.06);
      }
    }
    const dock3Beacon = this.dockBeaconMats[2];
    if (dock3Beacon) {
      dock3Beacon.emissiveIntensity = npcDockBusy ? 0.9 + Math.sin(this.time * 6) * 0.6 : 1.1;
    }
  }

  dispose(): void {
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
    for (const t of this.ownedTex) t.dispose();
    this.ownedGeos.length = 0;
    this.ownedMats.length = 0;
    this.ownedTex.length = 0;
  }
}
