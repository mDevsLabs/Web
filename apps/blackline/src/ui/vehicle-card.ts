/**
 * ============================================================================
 * GARAGE & CARTES VÉHICULES PARTAGÉES (BOUTIQUE MENU, OVERLAY & SMARTPHONE)
 * ============================================================================
 */

import { ownedVehicles, ownsVehicle } from '../../lib/game/shop-catalog.js';
import {
  DEFAULT_PERSONAL_VEHICLE,
  normalizeGarageSlots,
  PERSONAL_VEHICLES,
  personalVehicleById,
  VEHICLE_COLOR_PALETTE,
  type PersonalVehicleSpec,
} from '../blackworld/vehicle-catalog.ts';
import type { Profile } from '../types.ts';

function escapeHtml(v: string): string {
  return v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export function vehicleSvg(category: PersonalVehicleSpec['category'], colorHex: string): string {
  if (category === 'motorcycle') {
    return `<svg viewBox="0 0 120 60" class="veh-preview-svg" aria-hidden="true">
      <circle cx="28" cy="43" r="11" fill="none" stroke="#a6b2b8" stroke-width="3.5"/>
      <circle cx="92" cy="43" r="11" fill="none" stroke="#a6b2b8" stroke-width="3.5"/>
      <path d="M28 43 L48 29 L74 26 L92 43 M46 28 L66 18 L82 22" fill="none" stroke="${escapeHtml(colorHex)}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M40 25 H60" stroke="#262c30" stroke-width="4" stroke-linecap="round"/>
      <circle cx="87" cy="24" r="3" fill="#ffe69e"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 120 60" class="veh-preview-svg" aria-hidden="true">
    <path d="M14 40 L18 28 L38 25 L54 15 H84 L98 25 L108 30 L108 40 Z" fill="${escapeHtml(colorHex)}" opacity="0.92"/>
    <path d="M40 25 L54 17 H81 L93 25 Z" fill="#18262e" opacity="0.88"/>
    <rect x="14" y="37" width="94" height="5" rx="2" fill="#232a2e"/>
    <circle cx="32" cy="43" r="8.5" fill="#14181b" stroke="#b6c2c7" stroke-width="2.5"/>
    <circle cx="90" cy="43" r="8.5" fill="#14181b" stroke="#b6c2c7" stroke-width="2.5"/>
    <rect x="103" y="29" width="5" height="4" rx="1" fill="#ffe7a3"/>
  </svg>`;
}

export function vehiclePreviewHtml(modelId: string, colorHexOverride?: string): string {
  const spec = personalVehicleById(modelId);
  const colorHex = colorHexOverride ?? spec.defaultColorHex;
  return `<div class="veh-preview" style="--veh-color:${escapeHtml(colorHex)}">
    ${vehicleSvg(spec.category, colorHex)}
    <div class="veh-preview-stats">
      <span>${spec.category === 'motorcycle' ? 'MOTO' : 'VOITURE'}</span>
      <b>${spec.topSpeedKmh} KM/H</b>
    </div>
  </div>`;
}

export function resolveVehicleColorHex(profile: Profile, modelId: string): string {
  const spec = personalVehicleById(modelId);
  const custom = profile.blackworld?.vehicleColors?.[modelId];
  if (typeof custom === 'number' && Number.isFinite(custom)) {
    return `#${Math.max(0, Math.min(0xffffff, Math.round(custom))).toString(16).padStart(6, '0')}`;
  }
  return spec.defaultColorHex;
}

/**
 * Bloc interactif réutilisable « Mon Véhicule Personnel & Garage (2 places) »
 * partagé entre la Boutique du menu, la boutique en jeu et le Smartphone.
 */
export function garageManagementMarkup(profile: Profile, dataPrefix = ''): string {
  const owned = ownedVehicles(profile.collection);
  const personal = ownsVehicle(profile.collection, profile.blackworld?.personalVehicle)
    ? profile.blackworld!.personalVehicle!
    : DEFAULT_PERSONAL_VEHICLE;
  const slots = normalizeGarageSlots(profile.blackworld?.garageSlots, owned, personal);
  const personalSpec = personalVehicleById(personal);
  const personalColor = resolveVehicleColorHex(profile, personal);

  const slotCard = (idx: 0 | 1, title: string) => {
    const chosenId = slots[idx];
    const spec = chosenId ? personalVehicleById(chosenId) : null;
    const colorHex = spec ? resolveVehicleColorHex(profile, spec.id) : '#515b61';
    return `<div class="bw-garage-bay">
      <div class="bw-bay-head">
        <span>${title}</span>
        <b>${spec ? escapeHtml(spec.name) : 'EMPLACEMENT VIDE'}</b>
      </div>
      ${spec ? vehiclePreviewHtml(spec.id, colorHex) : '<div class="veh-preview empty"><span>Aucun véhicule garé ici</span></div>'}
      <label class="bw-bay-select-label">
        <span>Véhicule stocké :</span>
        <select ${dataPrefix}data-garage-slot="${idx}" class="bw-garage-select" aria-label="${title}">
          <option value="" ${!chosenId ? 'selected' : ''}>— Emplacement vide —</option>
          ${owned
            .map((id) => {
              const vs = personalVehicleById(id);
              return `<option value="${vs.id}" ${chosenId === vs.id ? 'selected' : ''}>${escapeHtml(vs.name)} (${vs.category === 'motorcycle' ? 'Moto' : 'Voiture'})</option>`;
            })
            .join('')}
        </select>
      </label>
    </div>`;
  };

  return `<section class="bw-garage-panel" aria-label="Garage personnel de la villa">
    <div class="bw-garage-head">
      <div>
        <span class="tiny-overline">GARAGE VILLA N° 1 OWL · 2 EMPLACEMENTS DISPONIBLES (${owned.length}/${PERSONAL_VEHICLES.length} POSSÉDÉS)</span>
        <h3>VÉHICULE PERSONNEL &amp; GARAGE PRIVÉ</h3>
      </div>
      <div class="bw-personal-badge" style="--veh-color:${escapeHtml(personalColor)}">
        <span>ACTIF :</span> <strong>${escapeHtml(personalSpec.name)}</strong>
      </div>
    </div>
    <div class="bw-garage-grid">
      ${slotCard(0, 'PLACE 1 · GAUCHE GARAGE')}
      ${slotCard(1, 'PLACE 2 · DROITE GARAGE')}
    </div>
    <div class="bw-garage-palette">
      <span>Peinture de votre ${escapeHtml(personalSpec.name)} :</span>
      <div class="bw-color-dots">
        ${VEHICLE_COLOR_PALETTE.map(
          (c) =>
            `<button type="button" class="bw-color-dot ${personalColor.toLowerCase() === c.hex.toLowerCase() ? 'active' : ''}" ${dataPrefix}data-veh-paint="${personal}:${c.color}" style="background:${c.hex}" title="${escapeHtml(c.label)}" aria-label="${escapeHtml(c.label)}"></button>`
        ).join('')}
      </div>
      <div class="bw-personal-row">
        <span>Véhicule personnel favori :</span>
        <div class="bw-personal-chips">
          ${owned
            .map((id) => {
              const vs = personalVehicleById(id);
              return `<button type="button" class="secondary-button ${personal === id ? 'active' : ''}" ${dataPrefix}data-set-personal="${vs.id}">${escapeHtml(vs.name)}${personal === id ? ' ✓' : ''}</button>`;
            })
            .join('')}
        </div>
      </div>
    </div>
  </section>`;
}
