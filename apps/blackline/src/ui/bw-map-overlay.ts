import './bw-session-style.ts';
import { registerOverlayDisposer } from './phone-lifecycle.ts';
import { equipLoadoutWeapon, normalizeCareer } from '../../lib/game/career.js';
import { assignGarageSlot, equipItem, normalizeCollection, ownsVehicle, purchase, setPersonalVehicleChoice, SHOP_ITEMS, wallet } from '../../lib/game/shop-catalog.js';
import { scaleShopPrice } from '../blackworld/difficulty.ts';
import { shopPriceFor } from './difficulty-picker.ts';
import {
  CHAIRLIFT_END,
  CHAIRLIFT_START,
  getBiomeLayouts,
  ZOO_ENCLOSURES,
} from '../blackworld/biome-layouts.ts';
import { ARCHETYPE_LABELS, type InteractionKind } from '../blackworld/buildings-data.ts';
import { CAMPAIGN_CHAPTERS } from '../blackworld/missions.ts';
import { getBlackowlCity } from '../blackworld/city-generator.ts';
import {
  BLACKOWL_HALF,
  BLACKOWL_SIZE,
  CITY_HALF,
  CITY_SIZE,
  DISTRICT_IDS,
  DISTRICTS,
} from '../blackworld/districts.ts';
import { PLAYER_HOUSE_LOT, roomAtHousePosition } from '../blackworld/player-house-layout.ts';
import {
  ALPINE_POND_CENTER,
  forestStreamCenterX,
  SLED_TRACKS,
} from '../blackworld/terrain.ts';
import { DEFAULT_PERSONAL_VEHICLE, PERSONAL_VEHICLES, type PersonalVehicleModelId } from '../blackworld/vehicle-catalog.ts';
import { evaluateAchievements } from '../quests/achievements.ts';
import { getQuestCatalogSync, loadQuestCatalog } from '../quests/quest-catalog.ts';
import { compterQuetesReclamables, quetesActives, reclamerQuete, type QueteActiveBW } from '../quests/quest-types.ts';
import { SKINS } from '../skin-catalog.ts';
import { saveProfile } from '../storage.ts';
import type { BuildingArchetype, DistrictId } from '../types.ts';
import type { UI } from '../ui.ts';
import { keyLabel } from '../keybindings.ts';
import { escape } from './format.ts';
import { garageManagementMarkup, resolveVehicleColorHex, vehiclePreviewHtml } from './vehicle-card.ts';
import { weaponGraphic } from './weapon-graphic.ts';

import { closeBwOverlay, inlinePreview, mapColorForArchetype } from "./bw-overlay-helpers.ts";

export function toggleBlackowlMap(ui: UI): void {
  const existing = ui.app.querySelector('#bw-overlay-layer');
  if (existing) {
    closeBwOverlay(ui, true);
    return;
  }
  if (!ui.game || ui.game.config.mode !== 'blackworld') return;
  // Pause silencieuse : pas de flash de #pause-layer, Échap/M referment l'overlay
  ui.game.pause(true, true);
  ui.app.querySelector('#pause-layer')?.remove();

  const city = getBlackowlCity();
  const discovered = ui.game.blackworld?.discoveredDistricts ?? new Set<DistrictId>(['owl']);
  const visited = ui.game.blackworld?.visitedBuildings ?? new Set<string>();
  const currentDistrict = ui.game.blackworld?.currentDistrict ?? 'owl';
  const totalEnterable = city.buildings.filter((b) => b.enterable).length;

  const layer = document.createElement('div');
  layer.id = 'bw-overlay-layer';
  layer.className = 'bw-overlay-layer';
  const gps = ui.game.blackworld?.gpsTarget ?? null;
  const closeLabel = ui.mobile ? 'FERMER' : 'FERMER [M / ÉCHAP]';
  layer.innerHTML = `<div class="bw-modal bw-map-modal">
    <div class="bw-modal-head">
      <div>
        <span class="tiny-overline">CARTE MÉTROPOLITAINE &amp; BIOMES NATURELS · GPS TACTIQUE</span>
        <h2>BLACKOWL — ${DISTRICT_IDS.length} SECTEURS · ${city.buildings.length} BÂTIMENTS</h2>
      </div>
      <button type="button" class="secondary-button" id="bw-overlay-close">${closeLabel}</button>
    </div>
    <div class="bw-map-layout">
      <div class="bw-map-stage">
        <canvas id="bw-full-map-canvas" width="520" height="520" style="cursor:crosshair" title="Touchez ou cliquez sur la carte pour placer votre balise GPS" aria-label="Carte complète de Blackowl"></canvas>
        <div class="bw-map-zoom-controls" aria-label="Contrôles de zoom de la carte">
          <button type="button" id="bw-map-zoom-in" aria-label="Zoom avant">+</button>
          <button type="button" id="bw-map-zoom-out" aria-label="Zoom arrière">−</button>
          <button type="button" id="bw-map-center" aria-label="Centrer sur votre position">◎</button>
        </div>
      </div>
      <div class="bw-map-side">
        <span class="tiny-overline">VOYAGE RAPIDE &amp; SECTEURS (${discovered.size}/${DISTRICT_IDS.length})</span>
        <div class="bw-ft-list">
          ${DISTRICT_IDS.map((id) => {
            const d = DISTRICTS[id];
            const ok = discovered.has(id);
            const here = id === currentDistrict;
            return `<button type="button" class="bw-ft-btn ${here ? 'here' : ''}" data-fast-travel="${id}" ${ok ? '' : 'disabled'} style="--district-accent:${d.accentHex}">
              <span><b>${d.name}</b><small>${d.tagline}</small></span>
              <em>${here ? 'ICI' : ok ? 'VOYAGER →' : 'NON DÉCOUVERT'}</em>
            </button>`;
          }).join('')}
        </div>
        <div class="bw-map-tools">
          <button type="button" class="primary-button" id="bw-gps-travel" ${gps ? '' : 'disabled'}>VOYAGER ICI</button>
          <button type="button" class="secondary-button" id="bw-gps-clear" ${gps ? '' : 'disabled'}>EFFACER GPS</button>
        </div>
        <div class="bw-map-legend">
          <span><i style="background:#3e8f48"></i> Forêt de l'Est &amp; Ruisseau (3 ponts)</span>
          <span><i style="background:#b8d7f0"></i> Massif Alpin, Pistes de Luge &amp; Télésiège</span>
          <span><i style="background:#1c7198"></i> Grand Lac Boréal, 5 Pontons &amp; 2 Îles</span>
          <span><i style="background:#c4944e"></i> Bio-Zoo du Sud, 6 Enclos &amp; Petit Train</span>
          <span><i style="background:#e63946"></i> Tramway Ligne T1 &amp; Gares</span>
          <span><i style="background:#f59e0b"></i> Tramway Ligne T2 Express &amp; Gares</span>
          <span><i style="background:#06b6d4"></i> Tramway Ligne T3 Tour 4 Biomes</span>
          <span><i style="background:#1d7afc"></i> Bus Ligne B1 (Nord-Sud &amp; Corniche)</span>
          <span><i style="background:#1db978"></i> Bus Ligne B2 (Ceinture &amp; Villa)</span>
          <span><i style="background:#9333ea"></i> Bus Ligne B3 (Grand Tour 4 Biomes)</span>
          <span><i style="background:#ec4899"></i> Métro M1 (Montagnes ↔ Forêt)</span>
          <span><i style="background:#eab308"></i> Métro M2 (Lac Boréal ↔ Bio-Zoo)</span>
          <span><i style="background:#10b981"></i> Métro M3 (Boucle Urbaine)</span>
          <span><i style="background:#52e6c8"></i> Villa du Joueur &amp; GPS</span>
          <span><i style="background:#0ea5e9"></i> Entrepôt BlackFreight (Port-Aigue)</span>
          <span><i style="background:#f59e0b"></i> Camions &amp; Livraisons GPS</span>
          <span><i style="background:#e6c15c"></i> Boutiques / Mode / Tech / Banque</span>
          <span><i style="background:#52e6ff"></i> Métro (Voyage rapide)</span>
          <span><i style="background:#ff6b9b"></i> Cinémas &amp; Arcades</span>
          <span><i style="background:#ffb95c"></i> Cafés / Restos / Hôtels</span>
          <span><i style="background:#63f0a4"></i> Cliniques &amp; Pharmacies</span>
          <span><i style="background:#f57653"></i> Sentinelles / Caserne / Évènement</span>
        </div>
        <p class="bw-map-count">${visited.size} / ${totalEnterable} bâtiments visitables explorés.</p>
      </div>
    </div>
  </div>`;
  ui.app.appendChild(layer);
  registerOverlayDisposer(() => closeBwOverlay(ui, false));

  // Clic sur le fond sombre = fermeture fluide
  layer.addEventListener('click', (ev) => {
    if (ev.target === layer) closeBwOverlay(ui, true);
  });

  // Rendu 2D interactif (zoom + panoramique tactile + marqueur GPS sans reconstruction DOM)
  const canvas = layer.querySelector<HTMLCanvasElement>('#bw-full-map-canvas');
  const gpsClearBtn = layer.querySelector<HTMLButtonElement>('#bw-gps-clear');
  const gpsTravelBtn = layer.querySelector<HTMLButtonElement>('#bw-gps-travel');
  let zoom = ui.mobile ? 1.35 : 1;
  let panX = zoom > 1 ? ui.game.player.x : 0;
  let panZ = zoom > 1 ? ui.game.player.z : 0;

  const clampPan = () => {
    const halfVisible = BLACKOWL_SIZE / (2 * zoom);
    const maxOffset = Math.max(0, BLACKOWL_SIZE / 2 - halfVisible);
    panX = Math.max(-maxOffset, Math.min(maxOffset, panX));
    panZ = Math.max(-maxOffset, Math.min(maxOffset, panZ));
  };
  clampPan();

  const drawMapCanvas = () => {
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const W = canvas.width;
    const H = canvas.height;
    const worldSpan = BLACKOWL_SIZE / zoom;
    const toPx = (wx: number) => ((wx - panX) / worldSpan + 0.5) * W;
    const toPz = (wz: number) => ((wz - panZ) / worldSpan + 0.5) * H;
    const scaleLen = (size: number) => (size / worldSpan) * W;

    ctx.fillStyle = '#0f1719';
    ctx.fillRect(0, 0, W, H);

    // 1. Les 4 grands biomes cardinaux sur toute la largeur périphérique
    const biomes = getBiomeLayouts();
    const northZ0 = toPz(-BLACKOWL_HALF);
    const northH = scaleLen(BLACKOWL_HALF - CITY_HALF);
    const southZ0 = toPz(CITY_HALF);
    const eastX0 = toPx(CITY_HALF);
    const westX0 = toPx(-BLACKOWL_HALF);
    const spanFull = scaleLen(BLACKOWL_SIZE);
    const sideW = scaleLen(BLACKOWL_HALF - CITY_HALF);
    const cityX0 = toPx(-CITY_HALF);
    const cityZ0 = toPz(-CITY_HALF);
    const cityPx = scaleLen(CITY_SIZE);

    // Ouest : Massif Alpin enneigé + pistes de luge + lac gelé + télésiège
    ctx.fillStyle = '#c2d8ea38';
    ctx.fillRect(westX0, cityZ0, sideW, cityPx);
    // Lac d'altitude gelé
    ctx.fillStyle = '#7dd3f5aa';
    ctx.beginPath();
    ctx.arc(toPx(ALPINE_POND_CENTER.x), toPz(ALPINE_POND_CENTER.z), Math.max(3, scaleLen(ALPINE_POND_CENTER.r)), 0, Math.PI * 2);
    ctx.fill();
    // Pistes de luge
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const track of SLED_TRACKS) {
      ctx.strokeStyle = track.id === 'lynx' ? '#e8f6ffbb' : '#7ae7ffbb';
      ctx.lineWidth = Math.max(1.8, scaleLen(10));
      ctx.beginPath();
      track.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(toPx(pt.x), toPz(pt.z));
        else ctx.lineTo(toPx(pt.x), toPz(pt.z));
      });
      ctx.stroke();
    }
    // Ligne du télésiège
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = '#fb923cdd';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(toPx(CHAIRLIFT_START.x), toPz(CHAIRLIFT_START.z));
    ctx.lineTo(toPx(CHAIRLIFT_END.x), toPz(CHAIRLIFT_END.z));
    ctx.stroke();
    ctx.restore();

    // Est : Grande Forêt-Parc + Ruisseau sinueux & 3 ponts
    ctx.fillStyle = '#2d6a3e48';
    ctx.fillRect(eastX0, cityZ0, sideW, cityPx);
    ctx.strokeStyle = '#48b8e0aa';
    ctx.lineWidth = Math.max(1.5, scaleLen(11));
    ctx.beginPath();
    for (let z = -CITY_HALF + 20; z <= CITY_HALF - 20; z += 30) {
      const sx = forestStreamCenterX(z);
      if (z === -CITY_HALF + 20) ctx.moveTo(toPx(sx), toPz(z));
      else ctx.lineTo(toPx(sx), toPz(z));
    }
    ctx.stroke();
    // Ponts en bois du ruisseau
    ctx.fillStyle = '#b47a44ee';
    for (const bp of biomes.props) {
      if (bp.kind !== 'wood_bridge') continue;
      ctx.save();
      ctx.translate(toPx(bp.x), toPz(bp.z));
      ctx.rotate(-bp.rotY);
      ctx.fillRect(-Math.max(2, scaleLen(bp.w) / 2), -Math.max(1.4, scaleLen(bp.d) / 2), Math.max(4, scaleLen(bp.w)), Math.max(2.8, scaleLen(bp.d)));
      ctx.restore();
    }

    // Nord : Grand Lac Boréal + berge littorale + 2 îles + 5 pontons
    ctx.fillStyle = '#155c8285';
    ctx.fillRect(westX0, northZ0, spanFull, northH);
    ctx.fillStyle = '#5f77544d';
    ctx.fillRect(westX0, toPz(-545), spanFull, scaleLen(45));
    // 2 îles (Phare & Kiosque)
    for (const ip of biomes.props) {
      if (ip.kind !== 'lighthouse' && ip.kind !== 'gazebo') continue;
      ctx.fillStyle = '#5b8248cc';
      ctx.beginPath();
      ctx.arc(toPx(ip.x), toPz(ip.z), Math.max(3.5, scaleLen(ip.kind === 'lighthouse' ? 30 : 26)), 0, Math.PI * 2);
      ctx.fill();
    }
    // 5 Pontons
    ctx.fillStyle = '#c88c4aee';
    for (const pier of biomes.piers) {
      const x = toPx(pier.x);
      const z0 = toPz(pier.zStart);
      const z1 = toPz(pier.zEnd);
      const pw = Math.max(1.6, scaleLen(pier.width));
      ctx.fillRect(x - pw / 2, Math.min(z0, z1), pw, Math.abs(z1 - z0));
    }

    // Sud : Grand Bio-Zoo + 6 Enclos + Tracé du Petit Train
    ctx.fillStyle = '#8b6e4440';
    ctx.fillRect(westX0, southZ0, spanFull, northH);
    for (const enc of ZOO_ENCLOSURES) {
      ctx.fillStyle = `#${enc.groundColor.toString(16).padStart(6, '0')}66`;
      ctx.strokeStyle = '#ffffff44';
      ctx.lineWidth = 1;
      const ex = toPx(enc.minX);
      const ez = toPz(enc.minZ);
      const ew = scaleLen(enc.maxX - enc.minX);
      const ed = scaleLen(enc.maxZ - enc.minZ);
      ctx.fillRect(ex, ez, ew, ed);
      ctx.strokeRect(ex, ez, ew, ed);
    }
    if (biomes.trainWaypoints.length > 1) {
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = '#e55c44dd';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      biomes.trainWaypoints.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(toPx(pt.x), toPz(pt.z));
        else ctx.lineTo(toPx(pt.x), toPz(pt.z));
      });
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    // 2. Les 6 quartiers métropolitains strictement confinés dans [-500, +500]²
    ctx.save();
    ctx.beginPath();
    ctx.rect(cityX0, cityZ0, cityPx, cityPx);
    ctx.clip();

    const drawWedge = (a0: number, a1: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(toPx(0), toPz(0));
      ctx.arc(toPx(0), toPz(0), scaleLen(CITY_SIZE * 0.72), a0, a1);
      ctx.closePath();
      ctx.fill();
    };
    const deg = (v: number) => (v * Math.PI) / 180;
    drawWedge(deg(-162), deg(-90), '#3d634230'); // Sylva
    drawWedge(deg(-90), deg(-18), '#7ecae630'); // Givremur
    drawWedge(deg(-18), deg(54), '#3fd9bd28'); // Apex
    drawWedge(deg(54), deg(126), '#468eb532'); // Port-Aigue
    drawWedge(deg(126), deg(198), '#e65b2c32'); // Braise

    ctx.fillStyle = '#d4b4642a';
    ctx.beginPath();
    ctx.arc(toPx(0), toPz(0), scaleLen(175), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Toutes les routes orthogonales + 5 ronds-points majeurs
    ctx.fillStyle = '#9db3a83d';
    for (const r of city.roads) {
      ctx.save();
      ctx.translate(toPx(r.x), toPz(r.z));
      ctx.rotate(-r.rotY);
      const rw = Math.max(1.5, scaleLen(r.w));
      const rd = Math.max(1.5, scaleLen(r.d));
      ctx.fillRect(-rw / 2, -rd / 2, rw, rd);
      ctx.restore();
    }
    for (const rb of city.roundabouts) {
      const rx = toPx(rb.x), rz = toPz(rb.z);
      const or = Math.max(3.5, scaleLen(rb.outerRadius));
      const ir = Math.max(1.8, scaleLen(rb.islandRadius));
      ctx.fillStyle = '#9db3a858';
      ctx.beginPath(); ctx.arc(rx, rz, or, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#4e9c58cc';
      ctx.beginPath(); ctx.arc(rx, rz, ir, 0, Math.PI * 2); ctx.fill();
      if (rb.hasFountain) {
        ctx.fillStyle = '#58d6f0ee';
        ctx.beginPath(); ctx.arc(rx, rz, Math.max(1.2, ir * 0.45), 0, Math.PI * 2); ctx.fill();
      }
    }

    // Places & stades/parcs sportifs
    ctx.fillStyle = '#c5d4cb2e';
    for (const pl of city.plazas) {
      ctx.fillRect(toPx(pl.x - pl.w / 2), toPz(pl.z - pl.d / 2), scaleLen(pl.w), scaleLen(pl.d));
    }
    for (const rz of city.recreationZones) {
      if (rz.kind === 'courtyard_park') continue;
      ctx.fillStyle =
        rz.kind === 'football_stadium'
          ? '#3eb04c99'
          : rz.kind === 'basketball_court'
            ? '#d9783e88'
            : rz.kind === 'handball_court'
              ? '#3f8fd488'
              : rz.kind === 'playground'
                ? '#f0bf4688'
                : '#4ea36277';
      ctx.fillRect(toPx(rz.x - rz.w / 2), toPz(rz.z - rz.d / 2), scaleLen(rz.w), scaleLen(rz.d));
    }

    // Bâtiments (~280)
    for (const b of city.buildings) {
      const bw = Math.max(3, scaleLen(b.w));
      const bd = Math.max(3, scaleLen(b.d));
      const bx = toPx(b.x) - bw / 2;
      const bz = toPz(b.z) - bd / 2;
      ctx.fillStyle = mapColorForArchetype(b.archetype, b.enterable);
      ctx.fillRect(bx, bz, bw, bd);
    }

    // Circuits Tramway Ligne T1 (Rouge) & Ligne T2 Express (Ambre), 20 stations, 4 Gares Terminus & rames en direct
    const tramNet = city.tramNetwork;
    if (tramNet) {
      for (const line of Object.values(tramNet.lines)) {
        if (line.mapPolyline.length < 2) continue;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < line.mapPolyline.length; i++) {
          const pt = line.mapPolyline[i];
          if (i === 0) ctx.moveTo(toPx(pt.x), toPz(pt.z));
          else ctx.lineTo(toPx(pt.x), toPz(pt.z));
        }
        ctx.strokeStyle = '#0c1215dd';
        ctx.lineWidth = Math.max(4.5, 4.2 * Math.sqrt(zoom));
        ctx.stroke();
        ctx.strokeStyle = line.meta.colorHex;
        ctx.lineWidth = Math.max(2.6, 2.4 * Math.sqrt(zoom));
        ctx.stroke();
        ctx.restore();
      }

      for (const st of tramNet.allStops) {
        const sx = toPx(st.x);
        const sz = toPz(st.z);
        const col = tramNet.lines[st.lineId].meta.colorHex;
        if (st.isTerminus) {
          ctx.save();
          ctx.fillStyle = col;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.8;
          ctx.fillRect(sx - 5.5, sz - 5.5, 11, 11);
          ctx.strokeRect(sx - 5.5, sz - 5.5, 11, 11);
          ctx.font = 'bold 8.5px monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = st.lineId === 'T2' ? '#ffefc2' : st.lineId === 'T3' ? '#cffafe' : '#ffdfe2';
          const tag =
            st.id === 'tram-gare-sylva'
              ? 'GARE T1 SYLVA'
              : st.id === 'tram-gare-port'
                ? 'GARE T1 PORT-AIGUE'
                : st.id === 'tram-t2-gare-nord'
                  ? 'GARE T2 GIVREMUR'
                  : st.id === 'tram-t3-gare-cimes'
                    ? 'GARE T3 VAL CIMES'
                    : 'GARE T2 RIVIERA';
          ctx.fillText(tag, sx, sz - 10);
          ctx.restore();
        } else {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(sx, sz, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          if (zoom >= 1.5) {
            const eta = ui.game?.blackworld?.trams.getStopEtaSeconds(st.id);
            const etaTxt =
              eta !== null && eta !== undefined ? (eta <= 3 ? 'QUAI' : eta < 60 ? `${eta}s` : `${Math.ceil(eta / 60)}m`) : '';
            ctx.save();
            ctx.font = 'bold 7.5px monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#e8f4f8';
            ctx.fillText(etaTxt ? `${st.shortName} · ${etaTxt}` : st.shortName, sx, sz - 6);
            ctx.restore();
          }
        }
      }

      const liveTrams = ui.game?.blackworld?.trams.mapTrams() ?? [];
      for (const tr of liveTrams) {
        const tx = toPx(tr.x);
        const tz = toPz(tr.z);
        ctx.save();
        ctx.translate(tx, tz);
        ctx.rotate(-tr.yaw);
        ctx.fillStyle =
          tr.isPlayer
            ? '#46f0d2'
            : tr.isDepotParked
              ? '#9db6c4'
              : tr.lineId === 'T2'
                ? '#fbbf24'
                : tr.lineId === 'T3'
                  ? '#06b6d4'
                  : '#ff5260';
        ctx.strokeStyle = tr.isPlayer ? '#0a1615' : '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.fillRect(-2.4, -5.8, 4.8, 11.6);
        ctx.strokeRect(-2.4, -5.8, 4.8, 11.6);
        // Flèche directionnelle avant de la rame
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(0, 6.2);
        ctx.lineTo(-2.2, 2.8);
        ctx.lineTo(2.2, 2.8);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // Réseau Bus Urbains Lignes B1 (Bleu), B2 (Vert) & B3 (Violet 4 Biomes), 30 arrêts, 3 Gares Routières & bus temps réel
    const busNet = city.busNetwork;
    if (busNet) {
      for (const [lineId, color] of [
        ['B1', '#1d7afc'],
        ['B2', '#1db978'],
        ['B3', '#9333ea'],
      ] as const) {
        const poly = busNet.mapPolylines[lineId];
        if (!poly || poly.length < 2) continue;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < poly.length; i++) {
          const pt = poly[i];
          if (i === 0) ctx.moveTo(toPx(pt.x), toPz(pt.z));
          else ctx.lineTo(toPx(pt.x), toPz(pt.z));
        }
        ctx.strokeStyle = '#0c1215cc';
        ctx.lineWidth = Math.max(3.8, 3.6 * Math.sqrt(zoom));
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(2.1, 2.0 * Math.sqrt(zoom));
        ctx.stroke();
        ctx.restore();
      }

      for (const st of busNet.stops) {
        const sx = toPx(st.x);
        const sz = toPz(st.z);
        const col = st.lineId === 'B1' ? '#1d7afc' : st.lineId === 'B2' ? '#1db978' : '#9333ea';
        if (st.isStation) {
          ctx.save();
          ctx.fillStyle = st.lineId === 'B3' ? '#9333ea' : '#1d7afc';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.7;
          ctx.fillRect(sx - 5.2, sz - 5.2, 10.4, 10.4);
          ctx.strokeRect(sx - 5.2, sz - 5.2, 10.4, 10.4);
          ctx.font = 'bold 8.5px monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = st.lineId === 'B3' ? '#e9d5ff' : '#cbe6ff';
          const tag = st.id.includes('cimes')
            ? 'GARE BUS CIMES'
            : st.id.includes('nord')
              ? 'GARE BUS NORD'
              : 'GARE BUS SUD-EST';
          ctx.fillText(tag, sx, sz + (st.z < 0 ? 15 : -10));
          ctx.restore();
        } else {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(sx, sz, 2.7, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          if (zoom >= 1.5) {
            const eta = ui.game?.blackworld?.buses.getStopEtaSeconds(st.id);
            if (eta !== null && eta !== undefined) {
              const etaTxt = eta <= 3 ? 'QUAI' : eta < 60 ? `${eta}s` : `${Math.ceil(eta / 60)}m`;
              ctx.save();
              ctx.font = 'bold 8px monospace';
              ctx.textAlign = 'center';
              ctx.fillStyle = st.lineId === 'B1' ? '#cbe6ff' : st.lineId === 'B2' ? '#c6f7e2' : '#e9d5ff';
              ctx.fillText(etaTxt, sx, sz - 6);
              ctx.restore();
            }
          }
        }
      }

      const liveBuses = ui.game?.blackworld?.buses.mapBuses() ?? [];
      for (const b of liveBuses) {
        const bx = toPx(b.x);
        const bz = toPz(b.z);
        ctx.save();
        ctx.translate(bx, bz);
        ctx.rotate(-b.yaw);
        ctx.fillStyle = b.isPlayer
          ? '#46f0d2'
          : b.isStationParked
            ? '#9db6c4'
            : b.lineId === 'B1'
              ? '#3b8eff'
              : b.lineId === 'B2'
                ? '#26d18a'
                : '#a855f7';
        ctx.strokeStyle = b.isPlayer ? '#0a1615' : '#ffffff';
        ctx.lineWidth = 1.1;
        ctx.fillRect(-2.1, -4.6, 4.2, 9.2);
        ctx.strokeRect(-2.1, -4.6, 4.2, 9.2);
        ctx.restore();
      }
    }

    // Réseau Métro Souterrain & Aérien (M1 Magenta, M2 Or, M3 Émeraude), correspondances & rames temps réel
    const metroNet = city.metroNetwork;
    if (metroNet) {
      for (const [lineId, color] of [
        ['M1', '#ec4899'],
        ['M2', '#eab308'],
        ['M3', '#10b981'],
      ] as const) {
        const poly = metroNet.lines[lineId]?.mapPolyline;
        if (!poly || poly.length < 2) continue;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        // Trait plein en section aérienne (viaduc) et pointillé en souterrain
        for (let i = 1; i < poly.length; i++) {
          const a = poly[i - 1];
          const b = poly[i];
          const underground = !a.elevated && !b.elevated;
          ctx.beginPath();
          ctx.moveTo(toPx(a.x), toPz(a.z));
          ctx.lineTo(toPx(b.x), toPz(b.z));
          ctx.setLineDash(underground ? [5, 4] : []);
          ctx.strokeStyle = '#070b0ecc';
          ctx.lineWidth = Math.max(4.4, 4.0 * Math.sqrt(zoom));
          ctx.stroke();
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(2.4, 2.2 * Math.sqrt(zoom));
          ctx.stroke();
        }
        ctx.restore();
      }

      // Stations métro & pôles de correspondance
      for (const st of metroNet.allStations) {
        const sx = toPx(st.x);
        const sz = toPz(st.z);
        const col = st.lineId === 'M1' ? '#ec4899' : st.lineId === 'M2' ? '#eab308' : '#10b981';
        ctx.save();
        if (st.isHub || st.lines.length > 1) {
          // Double anneau blanc pour les pôles de correspondance
          ctx.fillStyle = '#0f172a';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.arc(sx, sz, 5.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(sx, sz, 3.2, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(sx, sz, 3.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        if (zoom >= 1.1 || st.isHub || st.lines.length > 1) {
          ctx.font = 'bold 8px monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#f8fafc';
          ctx.fillText(`M · ${st.name}`, sx, sz - 8);
        }
        // Petits repères carrés pour chacune des 2 à 4 bouches d'accès en surface
        if (zoom >= 1.25 && st.entrances.length > 0) {
          ctx.fillStyle = col;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.0;
          for (const ent of st.entrances) {
            const ex = toPx(ent.x);
            const ez = toPz(ent.z);
            ctx.fillRect(ex - 2.4, ez - 2.4, 4.8, 4.8);
            ctx.strokeRect(ex - 2.4, ez - 2.4, 4.8, 4.8);
          }
        }
        ctx.restore();
      }

      // Rames de métro en temps réel
      const liveMetros = ui.game?.blackworld?.metro.mapMetros() ?? [];
      for (const m of liveMetros) {
        const mx = toPx(m.x);
        const mz = toPz(m.z);
        ctx.save();
        ctx.translate(mx, mz);
        ctx.rotate(-m.yaw);
        ctx.fillStyle = m.isPlayer
          ? '#46f0d2'
          : m.isDepotParked
            ? '#cbd5e1'
            : m.lineId === 'M1'
              ? '#ec4899'
              : m.lineId === 'M2'
                ? '#eab308'
                : '#10b981';
        ctx.strokeStyle = m.isPlayer ? '#0a1615' : '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.fillRect(-2.4, -6.2, 4.8, 12.4);
        ctx.strokeRect(-2.4, -6.2, 4.8, 12.4);
        ctx.restore();
      }
    }

    // Hub Logistique BlackFreight, itinéraire GPS tournée, points de dépôt et flotte camions
    const logHub = city.logisticsNetwork?.hub;
    const bwTruckCtrl = ui.game?.blackworld;
    if (bwTruckCtrl) {
      const gpsRoute = bwTruckCtrl.trucks.getActiveGpsRoute();
      if (gpsRoute.length >= 2) {
        ctx.save();
        ctx.strokeStyle = '#f59e0bd9';
        ctx.lineWidth = Math.max(2.2, 2.2 * Math.sqrt(zoom));
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        for (let i = 0; i < gpsRoute.length; i++) {
          const pt = gpsRoute[i];
          if (i === 0) ctx.moveTo(toPx(pt.x), toPz(pt.z));
          else ctx.lineTo(toPx(pt.x), toPz(pt.z));
        }
        ctx.stroke();
        ctx.restore();
      }
      const ctr = bwTruckCtrl.logistics.activeContract;
      if (ctr) {
        for (const pkg of ctr.parcels) {
          if (pkg.status === 'delivered') continue;
          const dx = pkg.status === 'rack' || pkg.status === 'ground' ? pkg.worldX : pkg.dropAnchor.x;
          const dz = pkg.status === 'rack' || pkg.status === 'ground' ? pkg.worldZ : pkg.dropAnchor.z;
          const pxStop = toPx(dx);
          const pzStop = toPz(dz);
          ctx.save();
          ctx.fillStyle = pkg.kind === 'urgent' ? '#22d3ee' : pkg.kind === 'fragile' ? '#f59e0b' : '#fde047';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(pxStop, pzStop, 5.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.font = 'bold 8px monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#fef3c7';
          ctx.fillText(`COLIS · ${pkg.destinationName}`, pxStop, pzStop - 8);
          ctx.restore();
        }
      }
    }
    if (logHub) {
      const hx = toPx(logHub.buildingCenter.x);
      const hz = toPz(logHub.buildingCenter.z);
      ctx.save();
      ctx.fillStyle = '#0ea5e9';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.fillRect(hx - 6, hz - 6, 12, 12);
      ctx.strokeRect(hx - 6, hz - 6, 12, 12);
      ctx.font = 'bold 8.5px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#bae6fd';
      ctx.fillText('ENTREPÔT BLACKFREIGHT', hx, hz - 9);
      ctx.restore();
    }
    const liveTrucks = bwTruckCtrl?.trucks.mapTrucks() ?? [];
    for (const tr of liveTrucks) {
      const tx = toPx(tr.x);
      const tz = toPz(tr.z);
      ctx.save();
      ctx.translate(tx, tz);
      ctx.rotate(-tr.yaw);
      ctx.fillStyle = tr.isPlayer ? '#46f0d2' : tr.isParkedAtDock ? '#94a3b8' : tr.isNpc ? '#f59e0b' : '#38bdf8';
      ctx.strokeStyle = tr.isPlayer ? '#0a1615' : '#ffffff';
      ctx.lineWidth = 1.1;
      ctx.fillRect(-1.8, -3.8, 3.6, 7.6);
      ctx.strokeRect(-1.8, -3.8, 3.6, 7.6);
      ctx.restore();
    }

    // Noms des 10 secteurs (6 quartiers urbains + 4 biomes périphériques)
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    for (const id of DISTRICT_IDS) {
      const d = DISTRICTS[id];
      ctx.fillStyle = d.accentHex;
      const lx =
        id === 'owl'
          ? 0
          : id === 'foret_est'
            ? 675
            : id === 'montagnes_ouest'
              ? -675
              : id === 'lac_nord' || id === 'zoo_sud'
                ? 0
                : d.fastTravel.x;
      const lz =
        id === 'owl'
          ? -145
          : id === 'lac_nord'
            ? -675
            : id === 'zoo_sud'
              ? 690
              : id === 'foret_est' || id === 'montagnes_ouest'
                ? 0
                : d.fastTravel.z - 25;
      ctx.fillText(d.short, toPx(lx), toPz(lz));
    }
    if (zoom >= 1.15) {
      ctx.font = '9px monospace';
      ctx.fillStyle = '#ffffffcc';
      for (const enc of ZOO_ENCLOSURES) {
        ctx.fillText(enc.name, toPx((enc.minX + enc.maxX) * 0.5), toPz((enc.minZ + enc.maxZ) * 0.5) + 3);
      }
    }

    // Point GPS actif et trajet direct
    const gpsPoint = ui.game?.blackworld?.gpsTarget;
    const p = ui.game?.player;

    // Chemin routier permanent & icône dédiée vers la Villa du joueur
    const homePos = PLAYER_HOUSE_LOT.drivewayDelivery;
    const bwCtrl = ui.game?.blackworld;
    if (p) {
      if (ui.settings.showHomeRoute !== false && bwCtrl && roomAtHousePosition(p) === null) {
        const route = bwCtrl.nav.path(p, homePos, city.map.props);
        if (route.length > 0) {
          ctx.save();
          ctx.strokeStyle = '#38e8c6dd';
          ctx.lineWidth = 2.6;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(toPx(p.x), toPz(p.z));
          for (const pt of route) {
            ctx.lineTo(toPx(pt.x), toPz(pt.z));
          }
          ctx.stroke();
          ctx.restore();
        }
      }
      const hx = toPx(homePos.x);
      const hz = toPz(homePos.z);
      ctx.save();
      ctx.translate(hx, hz);
      ctx.fillStyle = '#0d1e1bf0';
      ctx.strokeStyle = '#38e8c6';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#38e8c6';
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(5.8, -1);
      ctx.lineTo(3.8, -1);
      ctx.lineTo(3.8, 4.8);
      ctx.lineTo(-3.8, 4.8);
      ctx.lineTo(-3.8, -1);
      ctx.lineTo(-5.8, -1);
      ctx.closePath();
      ctx.fill();
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#bffff0';
      ctx.fillText('MA VILLA', 0, 20);
      ctx.restore();
    }
    if (gpsPoint && p) {
      const gx = toPx(gpsPoint.x), gz = toPz(gpsPoint.z);
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = '#46e8c8bb';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(toPx(p.x), toPz(p.z));
      ctx.lineTo(gx, gz);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = '#46e8c8';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(gx, gz, 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#46e8c8';
      ctx.beginPath();
      ctx.arc(gx, gz, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Balise dorée de mission active sur la grande carte
    const missionStepPos = ui.game?.blackworld?.missions.currentStep()?.targetPos;
    if (missionStepPos && p) {
      const mx = toPx(missionStepPos.x), mz = toPz(missionStepPos.z);
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = '#f2c954cc';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(toPx(p.x), toPz(p.z));
      ctx.lineTo(mx, mz);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = '#f2c954';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(mx, mz, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#f2c954';
      ctx.beginPath();
      ctx.arc(mx, mz, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Position joueur
    if (p) {
      ctx.fillStyle = '#d4f29b';
      ctx.beginPath();
      ctx.arc(toPx(p.x), toPz(p.z), 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f1719';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (gpsClearBtn) gpsClearBtn.disabled = !gpsPoint;
    if (gpsTravelBtn) gpsTravelBtn.disabled = !gpsPoint;
  };

  if (canvas) {
    drawMapCanvas();
    let dragPointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;
    let movedDist = 0;

    canvas.addEventListener('pointerdown', (ev) => {
      dragPointerId = ev.pointerId;
      startX = lastX = ev.clientX;
      startY = lastY = ev.clientY;
      movedDist = 0;
      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch {
        // Navigateur sans capture
      }
    });

    canvas.addEventListener('pointermove', (ev) => {
      if (dragPointerId !== ev.pointerId) return;
      const dx = ev.clientX - lastX;
      const dy = ev.clientY - lastY;
      lastX = ev.clientX;
      lastY = ev.clientY;
      movedDist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
      if (zoom > 1 && movedDist > 4) {
        const rect = canvas.getBoundingClientRect();
        const worldSpan = BLACKOWL_SIZE / zoom;
        panX -= (dx / Math.max(1, rect.width)) * worldSpan;
        panZ -= (dy / Math.max(1, rect.height)) * worldSpan;
        clampPan();
        drawMapCanvas();
      }
    });

    const finishPointer = (ev: PointerEvent, commitTap: boolean) => {
      if (dragPointerId !== ev.pointerId) return;
      dragPointerId = null;
      try {
        if (canvas.hasPointerCapture(ev.pointerId)) canvas.releasePointerCapture(ev.pointerId);
      } catch {
        // Ignorer
      }
      if (!commitTap || movedDist >= 10) return;
      const rect = canvas.getBoundingClientRect();
      const nx = (ev.clientX - rect.left) / Math.max(1, rect.width);
      const nz = (ev.clientY - rect.top) / Math.max(1, rect.height);
      const worldSpan = BLACKOWL_SIZE / zoom;
      const wx = panX + (nx - 0.5) * worldSpan;
      const wz = panZ + (nz - 0.5) * worldSpan;
      const curGps = ui.game?.blackworld?.gpsTarget;
      if (curGps && Math.hypot(curGps.x - wx, curGps.z - wz) < 28 / zoom) {
        ui.game?.blackworld?.setGpsTarget(null);
        ui.notice('Marqueur GPS retiré.');
      } else {
        ui.game?.blackworld?.setGpsTarget({ x: wx, z: wz });
        ui.notice('Marqueur GPS placé.');
      }
      drawMapCanvas();
    };

    canvas.addEventListener('pointerup', (ev) => finishPointer(ev, true));
    canvas.addEventListener('pointercancel', (ev) => finishPointer(ev, false));
    canvas.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      zoom = Math.max(1, Math.min(3.5, zoom * (ev.deltaY < 0 ? 1.25 : 0.8)));
      clampPan();
      drawMapCanvas();
    }, { passive: false });
  }

  layer.querySelector('#bw-map-zoom-in')?.addEventListener('click', () => {
    zoom = Math.min(3.5, zoom * 1.4);
    clampPan();
    drawMapCanvas();
  });
  layer.querySelector('#bw-map-zoom-out')?.addEventListener('click', () => {
    zoom = Math.max(1, zoom / 1.4);
    clampPan();
    drawMapCanvas();
  });
  layer.querySelector('#bw-map-center')?.addEventListener('click', () => {
    const p = ui.game?.player;
    if (p) {
      panX = p.x;
      panZ = p.z;
    }
    zoom = Math.max(1.4, zoom);
    clampPan();
    drawMapCanvas();
  });

  layer.querySelector('#bw-overlay-close')?.addEventListener('click', () => closeBwOverlay(ui, true));
  gpsClearBtn?.addEventListener('click', () => {
    ui.game?.blackworld?.setGpsTarget(null);
    drawMapCanvas();
    ui.notice('Marqueur GPS effacé.');
  });
  gpsTravelBtn?.addEventListener('click', () => {
    if (ui.game?.blackworld?.travelToGps()) closeBwOverlay(ui, true);
  });
  layer.querySelectorAll<HTMLButtonElement>('[data-fast-travel]').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.fastTravel as DistrictId;
      if (ui.game?.fastTravel(id)) {
        closeBwOverlay(ui, true);
        ui.notice(`Voyage rapide vers ${DISTRICTS[id].name}.`);
      }
    };
  });
}

/**
 * Ouvre l'interface physique d'un bâtiment visitable (Boutique BW, Armurerie,
 * Boutique Mode, Tech-Store, Banque BW, Tour Owl ou Métro) directement pendant la partie,
 * avec clics actifs, défilement fluide, filtres, aperçus et synchronisation temps réel !
 */
