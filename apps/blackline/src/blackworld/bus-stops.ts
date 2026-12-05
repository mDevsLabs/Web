/**
 * ============================================================================
 * INFRASTRUCTURE 3D DU RÉSEAU DE BUS : AVANCÉES, ABRIBUS, PANNEAUX & 2 GARES
 * ============================================================================
 *
 * Construit le mobilier et l'architecture haute qualité des lignes B1 & B2 :
 *  - 32 avancées de trottoir sur la chaussée (bus bulbs 14,5 m × 0,22 m) avec
 *    bordures biseautées, bande podotactile jaune, rampes d'accès et marquage
 *    jaune au sol « BUS » + zigzag peint sur l'asphalte ;
 *  - Panneau / Totem d'arrêt haute lisibilité (Canvas HD + afficheur LED) ;
 *  - Abribus vitré moderne avec banc bois/acier, caisson d'affiche rétroéclairé
 *    (6 affiches originales de Blackowl), plan réseau, corbeille et éclairage LED ;
 *  - 2 Gares Routières complètes (Nord & Sud-Est) avec auvent architectural vitré,
 *    bandeau lumineux géant, guichet d'accueil, distributeurs de billets, tableau
 *    des départs LED, bancs, jardinières et quais numérotés.
 */

import * as T from 'three';
import { Batch } from '../render/primitives.ts';
import type { Box } from '../types.ts';
import { transitSurface } from './transit-surfaces.ts';
import {
  BUS_BULB_HEIGHT,
  BUS_BULB_LENGTH,
  BUS_LINES,
  type BusLineId,
  type BusNetworkData,
  type BusStationSpec,
  type BusStopBulbSpec,
  type BusStopSpec,
} from './bus-layout.ts';
import { registerCoveredRoadDeck, terrainHeightAt, unregisterCoveredRoadDeck } from './terrain.ts';

function makeCanvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  ownedTex: T.Texture[]
): T.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  draw(ctx, w, h);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  ownedTex.push(tex);
  return tex;
}

/** Crée 6 affiches urbaines HD variées pour les caissons lumineux d'abribus et de gares. */
function buildShelterPosters(ownedTex: T.Texture[]): (T.CanvasTexture | null)[] {
  const specs = [
    { bg1: '#102a43', bg2: '#1d7afc', accent: '#ffd166', tag: 'RÉSEAU BLACKOWL', title: 'BUS B1 · B2', sub: 'TOUTE LA VILLE EN DIRECT' },
    { bg1: '#14332a', bg2: '#1db978', accent: '#b7f7d8', tag: 'SYLVA · PARC', title: 'FESTIVAL VERT', sub: 'CONCERTS & JARDINS' },
    { bg1: '#1e1b38', bg2: '#5c3c92', accent: '#66e6ff', tag: 'SECTEUR SUD-EST', title: 'CINÉMA LARGE', sub: 'NOUVELLES SALLES 4K' },
    { bg1: '#2e1a14', bg2: '#d9534f', accent: '#ffe082', tag: 'INTERMODALITÉ', title: 'BUS + TRAM T1', sub: '1 TICKET · TOUT LE RÉSEAU' },
    { bg1: '#0f2b36', bg2: '#2c7da0', accent: '#80ed99', tag: 'PORT-AIGUE', title: 'MARCHÉ MARIN', sub: 'OUVERT TOUS LES JOURS' },
    { bg1: '#232830', bg2: '#3b4a5e', accent: '#f4a261', tag: 'MUSÉE OWL', title: 'EXPO ARCHI', sub: 'BLACKOWL 2030 · ENTRÉE LIBRE' },
  ];
  return specs.map((p) =>
    makeCanvasTexture(
      192,
      256,
      (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, p.bg1);
        g.addColorStop(1, p.bg2);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);

        // Motif géométrique architectural moderne
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.beginPath();
        ctx.arc(w * 0.85, h * 0.28, 72, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = p.accent;
        ctx.fillRect(14, 18, w - 28, 5);
        ctx.fillRect(14, h - 22, w - 28, 4);

        ctx.fillStyle = p.accent;
        ctx.font = 'bold 13px monospace';
        ctx.fillText(p.tag, 16, 46);

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 26px sans-serif';
        ctx.fillText(p.title, 16, 118);

        ctx.fillStyle = 'rgba(255,255,255,0.88)';
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText(p.sub, 16, 152);

        // Pictogramme bus stylisé en bas
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.fillRect(16, 184, w - 32, 42);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 12px monospace';
        ctx.fillText('BLACKOWL TRANSIT', 26, 210);
      },
      ownedTex
    )
  );
}

/** Texture marquage jaune routier « BUS » + lignes en zigzag sur la chaussée devant l'avancée. */
function buildRoadBusMarkingTexture(ownedTex: T.Texture[]): T.CanvasTexture | null {
  return makeCanvasTexture(
    512,
    128,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = '#f2c12e';
      ctx.lineWidth = 7;
      // Cadre en zigzag réaliste
      ctx.beginPath();
      ctx.moveTo(10, 14);
      ctx.lineTo(w - 10, 14);
      ctx.moveTo(10, h - 14);
      ctx.lineTo(w - 10, h - 14);
      ctx.stroke();

      ctx.beginPath();
      const teeth = 10;
      const step = (w - 28) / teeth;
      for (let i = 0; i <= teeth; i++) {
        const x = 14 + i * step;
        const y = i % 2 === 0 ? 18 : h - 18;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Inscription centrale BUS bien lisible
      ctx.fillStyle = '#0e1316cc';
      ctx.fillRect(w * 0.34, 24, w * 0.32, h - 48);
      ctx.fillStyle = '#ffd147';
      ctx.font = 'bold 54px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BUS', w / 2, h / 2 + 3);
    },
    ownedTex
  );
}

/** Panneau/Totem d'arrêt de bus individuel (ligne + nom d'arrêt + temps d'attente LED). */
function buildStopTotemTexture(
  lineId: BusLineId,
  shortName: string,
  ownedTex: T.Texture[]
): T.CanvasTexture | null {
  const meta = BUS_LINES[lineId];
  return makeCanvasTexture(
    192,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#141a1f';
      ctx.fillRect(0, 0, w, h);
      // Bandeau couleur ligne en haut
      ctx.fillStyle = meta.colorHex;
      ctx.fillRect(0, 0, w, 64);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 34px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`BUS ${lineId}`, w / 2, 44);

      // Nom de l'arrêt
      ctx.fillStyle = '#f0f6f8';
      ctx.font = 'bold 17px sans-serif';
      ctx.fillText(shortName.slice(0, 16), w / 2, 98);

      // Écran LED temps réel simulé
      ctx.fillStyle = '#070b0d';
      ctx.fillRect(14, 118, w - 28, 52);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 2;
      ctx.strokeRect(14, 118, w - 28, 52);
      ctx.fillStyle = '#ffbf3f';
      ctx.font = 'bold 15px monospace';
      ctx.fillText(`${lineId}  →  2 MIN`, w / 2, 141);
      ctx.fillStyle = '#8ce6a8';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('SERVICE RÉGULIER', w / 2, 160);

      // Fiche horaires stylisée en bas
      ctx.fillStyle = '#e8eef2';
      ctx.fillRect(16, 184, w - 32, 56);
      ctx.fillStyle = '#1b2730';
      ctx.font = 'bold 11px monospace';
      ctx.fillText('05:30 — 00:30', w / 2, 206);
      ctx.fillStyle = meta.colorHex;
      ctx.fillText('FRÉQ. 4 MIN · PMR', w / 2, 226);
    },
    ownedTex
  );
}

/** Bandeau géant lumineux d'une Gare Routière. */
function buildStationBannerTexture(title: string, ownedTex: T.Texture[]): T.CanvasTexture | null {
  return makeCanvasTexture(
    512,
    96,
    (ctx, w, h) => {
      ctx.fillStyle = '#101820';
      ctx.fillRect(0, 0, w, h);
      // Pastilles B1 & B2
      ctx.fillStyle = '#1d7afc';
      ctx.fillRect(14, 18, 56, 60);
      ctx.fillStyle = '#1db978';
      ctx.fillRect(78, 18, 56, 60);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 28px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('B1', 42, 58);
      ctx.fillText('B2', 106, 58);

      ctx.textAlign = 'left';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillStyle = '#f5fafc';
      ctx.fillText(title, 152, 48);
      ctx.font = 'bold 14px monospace';
      ctx.fillStyle = '#7ed3fc';
      ctx.fillText('PÔLE BUS URBAINS · QUAI 1 & QUAI 2', 152, 74);
    },
    ownedTex
  );
}

/** Tableau lumineux des départs en Gare Routière. */
function buildDepartureBoardTexture(station: BusStationSpec, ownedTex: T.Texture[]): T.CanvasTexture | null {
  return makeCanvasTexture(
    256,
    160,
    (ctx, w, h) => {
      ctx.fillStyle = '#090e12';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1d7afc';
      ctx.fillRect(0, 0, w, 28);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px monospace';
      ctx.fillText(`DÉPARTS · ${station.shortName}`, 10, 19, w - 20);

      const rows = station.bays.map((bay, idx) => {
        const line = BUS_LINES[bay.lineId];
        const dest = bay.exitDirection === 'outbound' ? line.outboundLabel : line.inboundLabel;
        return { line: line.id, col: line.colorHex, dest, bay: `Q${idx + 1}` };
      });
      ctx.fillStyle = '#ffd166';
      ctx.font = 'bold 10px monospace';
      ctx.fillText('QUAI', 192, 36);
      rows.forEach((r, idx) => {
        const y = 38 + idx * 29;
        ctx.fillStyle = r.col;
        ctx.fillRect(8, y, 28, 22);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText(r.line, 14, y + 15);
        ctx.fillStyle = '#e6f0f5';
        ctx.font = 'bold 11px monospace';
        ctx.fillText(r.dest, 42, y + 15, 142);
        ctx.fillStyle = '#ffd166';
        ctx.fillText(r.bay, 192, y + 15);
      });
    },
    ownedTex
  );
}

export class BusInfrastructure {
  readonly root = new T.Group();
  /** Murs de tunnel B3 et glissières de viaduc, auparavant purement visuels. */
  readonly colliders: Box[] = [];
  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];
  private readonly ownedTex: T.Texture[] = [];
  private readonly nightGlowMats: T.MeshStandardMaterial[] = [];
  private readonly coveredDeckProvider: (x: number, z: number, feetY?: number) => number | null;

  constructor(private readonly network: BusNetworkData) {
    this.root.name = 'bus-infrastructure';
    this.buildAll();
    // Tablier des tunnels routiers B3 : sans lui, un piéton dans le tunnel était
    // téléporté sur la montagne qui le recouvre.
    this.coveredDeckProvider = (x, z, feetY) => {
      if (feetY === undefined) return null;
      const terrain = terrainHeightAt(x, z);
      let best: number | null = null;
      for (const s of this.network.roadSegments3D) {
        if (s.gradeKind !== 'tunnel') continue;
        const top = s.my + 0.05;
        // Plafond logique du tablier : la voûte pour un tunnel profond, le terrain
        // pour une tranchée peu profonde. Un piéton sur la montagne est au-dessus
        // de ce plafond et n'est donc jamais aspiré ; un piéton dans le tunnel, oui.
        const ceiling = Math.min(top + 2.6, terrain - 0.05);
        if (feetY < top - 1.1 || feetY > ceiling) continue;
        const cos = Math.cos(s.yaw);
        const sin = Math.sin(s.yaw);
        const dx = x - s.mx;
        const dz = z - s.mz;
        const lx = dx * cos - dz * sin;
        const lz = dx * sin + dz * cos;
        if (Math.abs(lx) <= s.width * 0.5 && Math.abs(lz) <= s.len * 0.5 + 0.2) {
          if (best === null || top > best) best = top;
        }
      }
      return best;
    };
    registerCoveredRoadDeck(this.coveredDeckProvider);
  }

  getColliders(): Box[] {
    return this.colliders;
  }

  private geo<G extends T.BufferGeometry>(g: G): G {
    this.ownedGeos.push(g);
    return g;
  }

  private mat<M extends T.Material>(m: M): M {
    this.ownedMats.push(m);
    return m;
  }

  private buildAll(): void {
    const concreteMat = this.mat(new T.MeshStandardMaterial({ color: 0xb9c0c4, roughness: 0.84, metalness: 0.04 }));
    const curbMat = this.mat(new T.MeshStandardMaterial({ color: 0x626b70, roughness: 0.8, metalness: 0.08 }));
    const tactileMap = transitSurface('tactile', this.ownedTex);
    const tactileMat = this.mat(new T.MeshStandardMaterial({ color: 0xe9c355, roughness: 0.89, ...(tactileMap ? { map: tactileMap } : {}) }));
    const steelDarkMat = this.mat(new T.MeshStandardMaterial({ color: 0x262e36, roughness: 0.36, metalness: 0.72 }));
    const steelSilverMat = this.mat(new T.MeshStandardMaterial({ color: 0x9aa6b0, roughness: 0.28, metalness: 0.8 }));
    const woodMat = this.mat(new T.MeshStandardMaterial({ color: 0xa67449, roughness: 0.68, metalness: 0.04 }));
    const glassMat = this.mat(
      new T.MeshStandardMaterial({
        color: 0xb9dced,
        roughness: 0.1,
        metalness: 0.15,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      })
    );
    const blueAccentMat = this.mat(new T.MeshStandardMaterial({ color: 0x1d7afc, roughness: 0.34, metalness: 0.25 }));
    const greenAccentMat = this.mat(new T.MeshStandardMaterial({ color: 0x1db978, roughness: 0.34, metalness: 0.25 }));
    const purpleAccentMat = this.mat(new T.MeshStandardMaterial({ color: 0x9333ea, roughness: 0.34, metalness: 0.25 }));
    const canopyLedMat = this.mat(
      new T.MeshStandardMaterial({ color: 0xfff8e6, emissive: 0xffeec2, emissiveIntensity: 0.55, roughness: 0.25 })
    );
    this.nightGlowMats.push(canopyLedMat);

    const roadMarkingTex = buildRoadBusMarkingTexture(this.ownedTex);
    const roadMarkingMat = this.mat(
      new T.MeshStandardMaterial({
        color: 0xffffff,
        ...(roadMarkingTex ? { map: roadMarkingTex } : {}),
        transparent: true,
        roughness: 0.88,
        depthWrite: false,
      })
    );

    const posters = buildShelterPosters(this.ownedTex);
    const posterMats = posters.map((tex) => {
      const m = this.mat(
        new T.MeshStandardMaterial({
          color: 0xffffff,
          ...(tex ? { map: tex, emissiveMap: tex } : {}),
          emissive: 0xffffff,
          emissiveIntensity: 0.35,
          roughness: 0.35,
        })
      );
      this.nightGlowMats.push(m);
      return m;
    });

    // Géométries partagées pour tous les abribus, bancs, panneaux, corbeilles et potelets
    const postGeo = this.geo(new T.BoxGeometry(0.12, 2.55, 0.12));
    const roofGeo = this.geo(new T.BoxGeometry(4.6, 0.12, 1.55));
    const roofGlassGeo = this.geo(new T.BoxGeometry(4.3, 0.05, 1.25));
    const backGlassGeo = this.geo(new T.BoxGeometry(4.3, 2.05, 0.05));
    const ledStripGeo = this.geo(new T.BoxGeometry(4.1, 0.05, 0.09));
    const benchSeatGeo = this.geo(new T.BoxGeometry(2.1, 0.07, 0.42));
    const benchBackGeo = this.geo(new T.BoxGeometry(2.1, 0.28, 0.05));
    const benchLegGeo = this.geo(new T.BoxGeometry(0.08, 0.44, 0.36));
    const adFrameGeo = this.geo(new T.BoxGeometry(0.18, 2.05, 1.32));
    const adFaceGeo = this.geo(new T.PlaneGeometry(1.16, 1.72));
    const totemPoleGeo = this.geo(new T.CylinderGeometry(0.065, 0.075, 3.05, 10));
    const totemBoxGeo = this.geo(new T.BoxGeometry(0.56, 0.82, 0.12));
    const totemFaceGeo = this.geo(new T.PlaneGeometry(0.52, 0.76));
    const binGeo = this.geo(new T.CylinderGeometry(0.18, 0.16, 0.72, 10));
    const bollardGeo = this.geo(new T.CylinderGeometry(0.055, 0.06, 0.82, 8));
    const markingPlaneGeo = this.geo(new T.PlaneGeometry(BUS_BULB_LENGTH + 2.5, 2.6));
    markingPlaneGeo.rotateX(-Math.PI / 2);

    let stopIdx = 0;

    // 1. Construction des arrêts intermédiaires (B1, B2 & B3 avec éclairage, abribus, bancs, poubelles)
    for (const stop of this.network.stops) {
      if (stop.isStation) continue;
      const lineAccent =
        stop.lineId === 'B1' ? blueAccentMat : stop.lineId === 'B2' ? greenAccentMat : purpleAccentMat;
      const totemTex = buildStopTotemTexture(stop.lineId, stop.shortName, this.ownedTex);
      const totemMat = this.mat(
        new T.MeshStandardMaterial({
          color: 0xffffff,
          ...(totemTex ? { map: totemTex, emissiveMap: totemTex } : {}),
          emissive: 0xffffff,
          emissiveIntensity: 0.38,
          roughness: 0.35,
        })
      );
      this.nightGlowMats.push(totemMat);

      for (const bulb of stop.bulbs) {
        const posterMat = posterMats[stopIdx % posterMats.length];
        stopIdx++;
        this.buildStopBulb(stop, bulb, {
          concreteMat,
          curbMat,
          tactileMat,
          steelDarkMat,
          steelSilverMat,
          woodMat,
          glassMat,
          lineAccent,
          canopyLedMat,
          roadMarkingMat,
          posterMat,
          totemMat,
          postGeo,
          roofGeo,
          roofGlassGeo,
          backGlassGeo,
          ledStripGeo,
          benchSeatGeo,
          benchBackGeo,
          benchLegGeo,
          adFrameGeo,
          adFaceGeo,
          totemPoleGeo,
          totemBoxGeo,
          totemFaceGeo,
          binGeo,
          bollardGeo,
          markingPlaneGeo,
        });
      }
    }

    // 2. Construction des 3 Gares Routières complètes (Nord, Sud-Est & Ouest Porte des Cimes)
    for (const station of this.network.stations) {
      this.buildBusStation(station, {
        concreteMat,
        curbMat,
        tactileMat,
        steelDarkMat,
        steelSilverMat,
        woodMat,
        glassMat,
        blueAccentMat,
        greenAccentMat,
        purpleAccentMat,
        canopyLedMat,
        posterMats,
        benchSeatGeo,
        benchBackGeo,
        benchLegGeo,
        binGeo,
      });
    }

    // 3. Chaussée 3D panoramique, viaducs, ponts et tunnels alpins de la Ligne B3
    this.buildB3Roadway3D(concreteMat, curbMat, steelDarkMat, woodMat, canopyLedMat);
  }

  private buildB3Roadway3D(
    concreteMat: T.Material,
    curbMat: T.Material,
    steelDarkMat: T.Material,
    woodMat: T.Material,
    canopyLedMat: T.Material
  ): void {
    const segs = this.network.roadSegments3D;
    if (!segs.length) return;
    const asphaltMat = this.mat(new T.MeshStandardMaterial({ color: 0x30363c, roughness: 0.88, metalness: 0.05 }));
    const dashMat = this.mat(new T.MeshStandardMaterial({ color: 0xeaf0ec, roughness: 0.65, metalness: 0.04 }));
    const tunnelWallMat = this.mat(new T.MeshStandardMaterial({ color: 0x434a50, roughness: 0.9, metalness: 0.06 }));
    const batch = new Batch();
    let pierDist = 0;
    let lightDist = 0;

    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const segGroup = new T.Group();
      segGroup.position.set(s.mx, s.my, s.mz);
      segGroup.rotation.order = 'YXZ';
      segGroup.rotation.set(-s.pitch, s.yaw, 0);

      const deckLen = s.len + 0.35;
      const deckH = s.gradeKind === 'viaduct' || s.gradeKind === 'bridge' ? 0.42 : 0.14;
      const deckY = -deckH * 0.5 + 0.03;
      const deckGeo = this.geo(new T.BoxGeometry(s.width, deckH, deckLen));
      const deckMesh = new T.Mesh(deckGeo, s.gradeKind === 'bridge' && s.mx > 520 ? woodMat : asphaltMat);
      deckMesh.position.set(0, deckY, 0);
      deckMesh.receiveShadow = true;
      segGroup.add(deckMesh);

      // Bordures granit + bandes de rive blanches continues sur la chaussée B3
      const curbGeo = this.geo(new T.BoxGeometry(0.28, 0.16, deckLen));
      const edgeLineGeo = this.geo(new T.BoxGeometry(0.12, 0.02, deckLen));
      for (const side of [-1, 1] as const) {
        const curb = new T.Mesh(curbGeo, curbMat);
        curb.position.set(side * (s.width * 0.5 + 0.1), 0.06, 0);
        const edgeLine = new T.Mesh(edgeLineGeo, dashMat);
        edgeLine.position.set(side * (s.width * 0.5 - 0.35), 0.045, 0);
        segGroup.add(curb, edgeLine);
      }

      // Ligne axiale blanche discontinue
      if (i % 2 === 0) {
        const dashGeo = this.geo(new T.BoxGeometry(0.16, 0.02, Math.min(2.4, deckLen * 0.65)));
        const dash = new T.Mesh(dashGeo, dashMat);
        dash.position.set(0, 0.045, 0);
        segGroup.add(dash);
      }

      // Glissières, murs de soutènement alpins & garde-corps en corniche / viaduc / pont
      if (s.gradeKind === 'viaduct' || s.gradeKind === 'bridge' || s.my > 2.0) {
        const railGeo = this.geo(new T.BoxGeometry(0.22, 0.86, deckLen));
        const cosYaw = Math.cos(s.yaw);
        const sinYaw = Math.sin(s.yaw);
        for (const side of [-1, 1] as const) {
          const localX = side * (s.width * 0.5 - 0.05);
          const rail = new T.Mesh(railGeo, s.gradeKind === 'bridge' ? steelDarkMat : concreteMat);
          rail.position.set(localX, 0.44, 0);
          segGroup.add(rail);
          this.colliders.push({
            x: s.mx + cosYaw * localX,
            y: s.my + 0.44,
            z: s.mz - sinYaw * localX,
            w: 0.22,
            d: deckLen,
            h: 0.86,
            rotY: s.yaw,
            obb: true,
            solid: true,
          });
        }
        // Mur de soutènement en pierre sous la corniche alpine
        if (s.my > 2.4 && s.gradeKind === 'surface') {
          const retWall = new T.Mesh(this.geo(new T.BoxGeometry(s.width + 0.8, 3.6, deckLen)), curbMat);
          retWall.position.set(0, -1.9, 0);
          segGroup.add(retWall);
        }
      }

      // Voûte, portails noirs opaques et éclairage LED de tunnel routier sous les pistes de luge
      if (s.gradeKind === 'tunnel') {
        // Un tronçon faiblement enterré est une tranchée ouverte, pas une voûte de 4,8 m
        // qui dépasserait de la montagne. Les tunnels profonds gardent leur voûte complète.
        const depth = terrainHeightAt(s.mx, s.mz) - s.my;
        // La voûte B3 culmine à 4,9 m : en dessous, une voûte dépasserait de la montagne.
        const openCut = depth < 5.0;
        const wallH = openCut ? Math.max(1.0, Math.min(2.4, depth + 1.0)) : 4.8;
        const wallGeo = this.geo(new T.BoxGeometry(0.55, wallH, deckLen + 0.2));
        const cosYaw = Math.cos(s.yaw);
        const sinYaw = Math.sin(s.yaw);
        for (const side of [-1, 1] as const) {
          const localX = side * (s.width * 0.5 + 0.22);
          const wall = new T.Mesh(wallGeo, tunnelWallMat);
          wall.position.set(localX, wallH * 0.5 - 0.2, 0);
          segGroup.add(wall);
          this.colliders.push({
            x: s.mx + cosYaw * localX,
            y: s.my - 0.05,
            z: s.mz - sinYaw * localX,
            w: 0.55,
            d: deckLen + 0.2,
            h: wallH,
            rotY: s.yaw,
            obb: true,
            solid: true,
          });
        }
        if (!openCut) {
          const roofGeo = this.geo(new T.BoxGeometry(s.width + 1.0, 0.55, deckLen + 0.2));
          const roof = new T.Mesh(roofGeo, tunnelWallMat);
          roof.position.set(0, 4.65, 0);
          segGroup.add(roof);

          // Portail de tunnel massif noir/béton aux transitions surface ↔ tunnel
          const prevKind = i > 0 ? segs[i - 1].gradeKind : 'surface';
          const nextKind = i < segs.length - 1 ? segs[i + 1].gradeKind : 'surface';
          if (prevKind !== 'tunnel' || nextKind !== 'tunnel') {
            const portalFrame = new T.Mesh(this.geo(new T.BoxGeometry(s.width + 2.2, 1.35, 0.9)), steelDarkMat);
            portalFrame.position.set(0, 4.95, 0);
            segGroup.add(portalFrame);
          }

          lightDist += s.len;
          if (lightDist >= 12) {
            lightDist = 0;
            const lampGeo = this.geo(new T.BoxGeometry(2.6, 0.08, 0.45));
            const lamp = new T.Mesh(lampGeo, canopyLedMat);
            lamp.position.set(0, 4.26, 0);
            segGroup.add(lamp);
          }
        }
      }

      this.root.add(segGroup);

      // Piles de viaduc / pont ancrées jusqu'au terrain naturel
      if (s.gradeKind === 'viaduct' || s.gradeKind === 'bridge') {
        pierDist += s.len;
        if (pierDist >= 18) {
          pierDist = 0;
          const groundY = terrainHeightAt(s.mx, s.mz);
          const pierH = Math.max(0.8, s.my - groundY + 0.6);
          const rx = -Math.cos(s.yaw);
          const rz = Math.sin(s.yaw);
          for (const side of [-1, 1] as const) {
            batch.box(
              0.85,
              pierH,
              0.85,
              s.mx + rx * side * (s.width * 0.36),
              groundY + pierH * 0.5 - 0.3,
              s.mz + rz * side * (s.width * 0.36),
              curbMat,
              s.yaw
            );
          }
        }
      }
    }
    batch.finish(this.root);
  }

  private buildStopBulb(
    stop: BusStopSpec,
    bulb: BusStopBulbSpec,
    res: {
      concreteMat: T.Material;
      curbMat: T.Material;
      tactileMat: T.Material;
      steelDarkMat: T.Material;
      steelSilverMat: T.Material;
      woodMat: T.Material;
      glassMat: T.Material;
      lineAccent: T.Material;
      canopyLedMat: T.Material;
      roadMarkingMat: T.Material;
      posterMat: T.Material;
      totemMat: T.Material;
      postGeo: T.BufferGeometry;
      roofGeo: T.BufferGeometry;
      roofGlassGeo: T.BufferGeometry;
      backGlassGeo: T.BufferGeometry;
      ledStripGeo: T.BufferGeometry;
      benchSeatGeo: T.BufferGeometry;
      benchBackGeo: T.BufferGeometry;
      benchLegGeo: T.BufferGeometry;
      adFrameGeo: T.BufferGeometry;
      adFaceGeo: T.BufferGeometry;
      totemPoleGeo: T.BufferGeometry;
      totemBoxGeo: T.BufferGeometry;
      totemFaceGeo: T.BufferGeometry;
      binGeo: T.BufferGeometry;
      bollardGeo: T.BufferGeometry;
      markingPlaneGeo: T.BufferGeometry;
    }
  ): void {
    const g = new T.Group();
    g.position.set(bulb.x, bulb.y, bulb.z);
    // Orientation locale : +Z pointe vers la chaussée (faceX, faceZ), +X longe le trottoir
    const facingYaw = Math.atan2(bulb.faceX, bulb.faceZ);
    g.rotation.y = facingYaw;

    const bulbDepth = stop.axis === 'x' ? bulb.d : bulb.w;
    const bulbLen = BUS_BULB_LENGTH;
    const yTop = BUS_BULB_HEIGHT;

    // 1. Dalle d'avancée sur la chaussée + bordure granit biseautée + bande podotactile jaune
    const slabGeo = this.geo(new T.BoxGeometry(bulbLen, yTop, bulbDepth));
    const slab = new T.Mesh(slabGeo, res.concreteMat);
    slab.position.set(0, yTop * 0.5, 0);
    slab.receiveShadow = true;
    g.add(slab);

    // Lampadaire d'éclairage public dédié sur l'arrêt
    const lampPoleGeo = this.geo(new T.CylinderGeometry(0.055, 0.075, 4.4, 8));
    const lampPole = new T.Mesh(lampPoleGeo, res.steelDarkMat);
    lampPole.position.set(-5.2, yTop + 2.2, -bulbDepth * 0.5 + 0.35);
    g.add(lampPole);
    const lampHeadGeo = this.geo(new T.BoxGeometry(0.42, 0.1, 0.65));
    const lampHead = new T.Mesh(lampHeadGeo, res.canopyLedMat);
    lampHead.position.set(-5.2, yTop + 4.35, -bulbDepth * 0.5 + 0.62);
    g.add(lampHead);

    const curbGeo = this.geo(new T.BoxGeometry(bulbLen + 0.08, yTop + 0.012, 0.22));
    const frontCurb = new T.Mesh(curbGeo, res.curbMat);
    frontCurb.position.set(0, yTop * 0.5, bulbDepth * 0.5 - 0.08);
    g.add(frontCurb);

    const tactileGeo = this.geo(new T.BoxGeometry(bulbLen - 1.2, 0.015, 0.36));
    const tactile = new T.Mesh(tactileGeo, res.tactileMat);
    tactile.position.set(0, yTop + 0.008, bulbDepth * 0.5 - 0.42);
    g.add(tactile);

    // Rampes latérales douces aux deux extrémités de l'avancée
    const rampGeo = this.geo(new T.BoxGeometry(1.4, yTop * 0.52, bulbDepth * 0.92));
    for (const side of [-1, 1] as const) {
      const ramp = new T.Mesh(rampGeo, res.curbMat);
      ramp.position.set(side * (bulbLen * 0.5 + 0.65), yTop * 0.26, 0);
      g.add(ramp);
    }

    // Marquage routier jaune « BUS » + zigzag peint sur la chaussée devant l'avancée
    const marking = new T.Mesh(res.markingPlaneGeo, res.roadMarkingMat);
    marking.position.set(0, 0.022, bulbDepth * 0.5 + 1.45);
    g.add(marking);

    // 2. Abribus vitré moderne centré en retrait sur l'avancée
    const shelterZ = -bulbDepth * 0.5 + 0.55;
    const shelter = new T.Group();
    shelter.position.set(-0.8, yTop, shelterZ);

    for (const px of [-2.12, 0, 2.12]) {
      const post = new T.Mesh(res.postGeo, res.steelDarkMat);
      post.position.set(px, 1.275, -0.35);
      post.castShadow = true;
      shelter.add(post);
    }
    const roof = new T.Mesh(res.roofGeo, res.steelDarkMat);
    roof.position.set(0, 2.55, 0.22);
    roof.castShadow = true;
    shelter.add(roof);

    const roofGlass = new T.Mesh(res.roofGlassGeo, res.glassMat);
    roofGlass.position.set(0, 2.58, 0.22);
    roofGlass.renderOrder = 2;
    shelter.add(roofGlass);

    // Bandeau coloré de la ligne sur le fronton de l'abribus
    const accentTrimGeo = this.geo(new T.BoxGeometry(4.62, 0.08, 0.05));
    const accentTrim = new T.Mesh(accentTrimGeo, res.lineAccent);
    accentTrim.position.set(0, 2.55, 1.0);
    shelter.add(accentTrim);

    const led = new T.Mesh(res.ledStripGeo, res.canopyLedMat);
    led.position.set(0, 2.47, 0.24);
    shelter.add(led);

    const backGlass = new T.Mesh(res.backGlassGeo, res.glassMat);
    backGlass.position.set(0, 1.32, -0.35);
    backGlass.renderOrder = 2;
    shelter.add(backGlass);

    // Banc bois & acier à l'intérieur de l'abribus
    const seat = new T.Mesh(res.benchSeatGeo, res.woodMat);
    seat.position.set(-0.55, 0.46, 0.05);
    seat.castShadow = true;
    shelter.add(seat);
    const back = new T.Mesh(res.benchBackGeo, res.woodMat);
    back.position.set(-0.55, 0.74, -0.14);
    shelter.add(back);
    for (const lx of [-1.42, 0.32]) {
      const leg = new T.Mesh(res.benchLegGeo, res.steelDarkMat);
      leg.position.set(lx, 0.22, 0.05);
      shelter.add(leg);
    }

    // Caisson d'affiche rétroéclairé double-face sur le côté droit de l'abribus
    const adBox = new T.Mesh(res.adFrameGeo, res.steelDarkMat);
    adBox.position.set(2.15, 1.24, 0.25);
    adBox.castShadow = true;
    shelter.add(adBox);
    for (const s of [-1, 1] as const) {
      const af = new T.Mesh(res.adFaceGeo, res.posterMat);
      af.position.set(2.15 + s * 0.095, 1.24, 0.25);
      af.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
      shelter.add(af);
    }

    g.add(shelter);

    // 3. Panneau / Totem d'arrêt de bus en tête de quai (très visible depuis la route)
    const totemX = 4.6;
    const totemZ = bulbDepth * 0.5 - 0.55;
    const pole = new T.Mesh(res.totemPoleGeo, res.steelSilverMat);
    pole.position.set(totemX, yTop + 1.525, totemZ);
    pole.castShadow = true;
    g.add(pole);

    const totemHead = new T.Mesh(res.totemBoxGeo, res.steelDarkMat);
    totemHead.position.set(totemX, yTop + 2.65, totemZ);
    totemHead.castShadow = true;
    g.add(totemHead);

    for (const s of [-1, 1] as const) {
      const face = new T.Mesh(res.totemFaceGeo, res.totemMat);
      face.position.set(totemX, yTop + 2.65, totemZ + s * 0.064);
      if (s < 0) face.rotation.y = Math.PI;
      g.add(face);
    }

    // 4. Corbeille urbaine & 2 potelets de sécurité aux extrémités
    const bin = new T.Mesh(res.binGeo, res.steelDarkMat);
    bin.position.set(2.75, yTop + 0.36, shelterZ + 0.15);
    g.add(bin);

    for (const bx of [-bulbLen * 0.46, bulbLen * 0.46]) {
      const bol = new T.Mesh(res.bollardGeo, res.steelSilverMat);
      bol.position.set(bx, yTop + 0.41, bulbDepth * 0.5 - 0.32);
      g.add(bol);
    }

    this.root.add(g);
  }

  private buildBusStation(
    station: BusStationSpec,
    res: {
      concreteMat: T.Material;
      curbMat: T.Material;
      tactileMat: T.Material;
      steelDarkMat: T.Material;
      steelSilverMat: T.Material;
      woodMat: T.Material;
      glassMat: T.Material;
      blueAccentMat: T.Material;
      greenAccentMat: T.Material;
      purpleAccentMat: T.Material;
      canopyLedMat: T.Material;
      posterMats: T.Material[];
      benchSeatGeo: T.BufferGeometry;
      benchBackGeo: T.BufferGeometry;
      benchLegGeo: T.BufferGeometry;
      binGeo: T.BufferGeometry;
    }
  ): void {
    const g = new T.Group();
    g.position.set(station.x, station.y, station.z);
    // +Z local pointe vers la chaussée
    g.rotation.y = station.rotY ?? (station.roadDirZ > 0 ? 0 : Math.PI);

    const rotated = station.rotY !== undefined && Math.abs(Math.sin(station.rotY)) > 0.7;
    const W = rotated ? station.d : station.w;
    const D = rotated ? station.w : station.d;

    // 1. Esplanade béton complète + trottoir d'embarquement surélevé côté fond
    const padGeo = this.geo(new T.BoxGeometry(W, 0.06, D));
    const pad = new T.Mesh(padGeo, res.curbMat);
    pad.position.set(0, 0.03, 0);
    pad.receiveShadow = true;
    g.add(pad);

    const walkwayGeo = this.geo(new T.BoxGeometry(W - 1.2, 0.22, 4.6));
    const walkway = new T.Mesh(walkwayGeo, res.concreteMat);
    walkway.position.set(0, 0.11, -D * 0.5 + 2.5);
    walkway.receiveShadow = true;
    g.add(walkway);

    // Bande podotactile sur toute la longueur du quai de la gare
    const tacGeo = this.geo(new T.BoxGeometry(W - 2.4, 0.015, 0.4));
    const tac = new T.Mesh(tacGeo, res.tactileMat);
    tac.position.set(0, 0.228, -D * 0.5 + 4.45);
    g.add(tac);

    // 2. Grande halle ouverte à auvent architectural verre & acier (hauteur libre 4,6 m pour les bus 12 m)
    const canopyH = 4.75;
    const canopyRoofGeo = this.geo(new T.BoxGeometry(W - 2.0, 0.28, D - 1.4));
    const canopyRoof = new T.Mesh(canopyRoofGeo, res.steelDarkMat);
    canopyRoof.position.set(0, canopyH, -0.3);
    canopyRoof.castShadow = true;
    g.add(canopyRoof);

    const skylightGeo = this.geo(new T.BoxGeometry(W - 6.0, 0.08, D - 4.8));
    const skylight = new T.Mesh(skylightGeo, res.glassMat);
    skylight.position.set(0, canopyH + 0.14, -0.3);
    g.add(skylight);

    // Bandeaux LED sous la halle (éclairage nocturne chaleureux)
    const hallLedGeo = this.geo(new T.BoxGeometry(W - 6.5, 0.06, 0.18));
    for (const lz of [-2.4, 1.8]) {
      const hl = new T.Mesh(hallLedGeo, res.canopyLedMat);
      hl.position.set(0, canopyH - 0.16, lz);
      g.add(hl);
    }

    // 6 colonnes architecturales au fond du quai (totalement hors trajectoire des bus)
    const colGeo = this.geo(new T.CylinderGeometry(0.22, 0.28, canopyH, 12));
    for (const cx of [-24, -14.5, -5.2, 5.2, 14.5, 24]) {
      const col = new T.Mesh(colGeo, res.steelSilverMat);
      col.position.set(cx, canopyH * 0.5, -D * 0.5 + 0.95);
      col.castShadow = true;
      g.add(col);
    }

    // Bandeau lumineux géant de la Gare Routière sur la façade côté rue
    const bannerTex = buildStationBannerTexture(station.name, this.ownedTex);
    const bannerMat = this.mat(
      new T.MeshStandardMaterial({
        color: 0xffffff,
        ...(bannerTex ? { map: bannerTex, emissiveMap: bannerTex } : {}),
        emissive: 0xffffff,
        emissiveIntensity: 0.45,
        roughness: 0.3,
      })
    );
    this.nightGlowMats.push(bannerMat);
    const bannerGeo = this.geo(new T.PlaneGeometry(16.5, 2.2));
    const banner = new T.Mesh(bannerGeo, bannerMat);
    banner.position.set(0, canopyH + 0.35, D * 0.5 - 0.92);
    g.add(banner);

    // 3. Kiosque / Guichet d'accueil central vitré + tableau des départs LED
    const kioskZ = -D * 0.5 + 2.7;
    const kioskBaseGeo = this.geo(new T.BoxGeometry(7.2, 1.05, 3.2));
    const kioskBase = new T.Mesh(kioskBaseGeo, res.steelDarkMat);
    kioskBase.position.set(0, 0.22 + 0.525, kioskZ);
    kioskBase.castShadow = true;
    g.add(kioskBase);

    const kioskGlassGeo = this.geo(new T.BoxGeometry(7.0, 1.75, 3.0));
    const kioskGlass = new T.Mesh(kioskGlassGeo, res.glassMat);
    kioskGlass.position.set(0, 0.22 + 1.92, kioskZ);
    g.add(kioskGlass);

    const kioskCapGeo = this.geo(new T.BoxGeometry(7.5, 0.24, 3.45));
    const kioskCap = new T.Mesh(kioskCapGeo, res.steelDarkMat);
    kioskCap.position.set(0, 0.22 + 2.9, kioskZ);
    g.add(kioskCap);

    // Tableau géant des départs LED sur la façade du guichet
    const boardTex = buildDepartureBoardTexture(station, this.ownedTex);
    const boardMat = this.mat(
      new T.MeshStandardMaterial({
        color: 0xffffff,
        ...(boardTex ? { map: boardTex, emissiveMap: boardTex } : {}),
        emissive: 0xffffff,
        emissiveIntensity: 0.65,
        roughness: 0.25,
      })
    );
    this.nightGlowMats.push(boardMat);
    const boardGeo = this.geo(new T.PlaneGeometry(3.2, 1.8));
    const board = new T.Mesh(boardGeo, boardMat);
    board.position.set(0, 0.22 + 1.85, kioskZ + 1.56);
    g.add(board);

    // 2 distributeurs automatiques de billets flanquant le guichet
    const machineGeo = this.geo(new T.BoxGeometry(0.76, 1.68, 0.58));
    for (const mx of [-4.6, 4.6]) {
      const m = new T.Mesh(machineGeo, mx < 0 ? res.blueAccentMat : res.greenAccentMat);
      m.position.set(mx, 0.22 + 0.84, kioskZ + 0.8);
      m.castShadow = true;
      g.add(m);
    }

    const isB3Station = station.bays.every((b) => b.lineId === 'B3');
    // 4. Quais numérotés (bandes de couleur B1 / B2 / B3), 4 bancs bois/acier, affiches & corbeilles
    const bayStripeGeo = this.geo(new T.BoxGeometry(14.0, 0.04, 0.28));
    const bayB1 = new T.Mesh(bayStripeGeo, isB3Station ? res.purpleAccentMat : res.blueAccentMat);
    bayB1.position.set(-14, 0.23, -D * 0.5 + 4.1);
    g.add(bayB1);
    const bayB2 = new T.Mesh(bayStripeGeo, isB3Station ? res.purpleAccentMat : res.greenAccentMat);
    bayB2.position.set(14, 0.23, -D * 0.5 + 4.1);
    g.add(bayB2);

    for (const bx of [-18.5, -10.0, 10.0, 18.5]) {
      const seat = new T.Mesh(res.benchSeatGeo, res.woodMat);
      seat.position.set(bx, 0.22 + 0.46, -D * 0.5 + 2.3);
      g.add(seat);
      const back = new T.Mesh(res.benchBackGeo, res.woodMat);
      back.position.set(bx, 0.22 + 0.74, -D * 0.5 + 2.1);
      g.add(back);
      for (const lx of [-0.85, 0.85]) {
        const leg = new T.Mesh(res.benchLegGeo, res.steelDarkMat);
        leg.position.set(bx + lx, 0.22 + 0.22, -D * 0.5 + 2.3);
        g.add(leg);
      }
    }

    const posterFrameGeo = this.geo(new T.BoxGeometry(1.5, 2.2, 0.16));
    const posterFaceGeo = this.geo(new T.PlaneGeometry(1.32, 1.92));
    for (let i = 0; i < 2; i++) {
      const px = i === 0 ? -22.5 : 22.5;
      const frame = new T.Mesh(posterFrameGeo, res.steelDarkMat);
      frame.position.set(px, 0.22 + 1.2, -D * 0.5 + 1.9);
      g.add(frame);
      const face = new T.Mesh(posterFaceGeo, res.posterMats[(i + 1) % res.posterMats.length]);
      face.position.set(px, 0.22 + 1.2, -D * 0.5 + 1.99);
      g.add(face);
    }

    for (const bx of [-7.0, 7.0]) {
      const bin = new T.Mesh(res.binGeo, res.steelDarkMat);
      bin.position.set(bx, 0.22 + 0.36, -D * 0.5 + 3.6);
      g.add(bin);
    }

    this.root.add(g);
  }

  /** Intensifie les éclairages LED des abribus, affiches, totems et halles à la tombée de la nuit. */
  update(eveningFactor: number): void {
    const intensity = 0.35 + eveningFactor * 1.15;
    for (const m of this.nightGlowMats) {
      m.emissiveIntensity = intensity;
    }
  }

  dispose(): void {
    unregisterCoveredRoadDeck(this.coveredDeckProvider);
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
    for (const t of this.ownedTex) t.dispose();
    this.ownedGeos.length = 0;
    this.ownedMats.length = 0;
    this.ownedTex.length = 0;
    this.nightGlowMats.length = 0;
  }
}
