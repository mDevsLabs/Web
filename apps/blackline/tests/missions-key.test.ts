import assert from 'node:assert/strict';
import test from 'node:test';
import { ACTION_LABELS,bindKey,DEFAULT_BINDINGS,normalizeBindings,matches,RESERVED_KEYS } from '../src/keybindings.ts';
import { compterQuetesReclamables,enregistrerProgresQuete,quetesActives,reclamerQuete } from '../src/quests/quest-types.ts';
import { getQuestCatalogSync } from '../src/quests/quest-catalog.ts';
import { normalizeBlacklineSettings } from '../../../lib/blackline/settings.ts';

test('l’action « missions » existe, vaut J par défaut et reste cohérente avec les libellés',()=>{
  assert.deepEqual(DEFAULT_BINDINGS.missions,['KeyJ']);
  assert.ok(ACTION_LABELS.missions);
  assert.deepEqual(Object.keys(DEFAULT_BINDINGS).sort(),Object.keys(ACTION_LABELS).sort());
  assert.equal(matches('KeyJ','missions'),true);assert.equal(matches('KeyK','missions'),false);
});

test('une sauvegarde sans l’action « missions » reçoit J et garde les touches personnalisées du joueur',()=>{
  const old={...DEFAULT_BINDINGS,jump:['KeyN'],reload:['KeyB']} as Record<string,string[]>;delete old.missions;
  const result=normalizeBindings(old);
  assert.deepEqual(result.missions,['KeyJ']);assert.deepEqual(result.jump,['KeyN']);
});

test('si J est déjà prise par le joueur, « missions » bascule sur une touche libre sans tout réinitialiser',()=>{
  const old={...DEFAULT_BINDINGS,melee:['KeyJ'],jump:['KeyN']} as Record<string,string[]>;delete old.missions;
  const result=normalizeBindings(old);
  assert.deepEqual(result.melee,['KeyJ'],'les touches du joueur sont conservées');
  assert.deepEqual(result.jump,['KeyN']);
  assert.deepEqual(result.missions,['KeyK']);
});

test('« missions » ne peut pas prendre une touche réservée par le jeu, ni voler celle d’une autre action',()=>{
  for(const code of RESERVED_KEYS){const b=structuredClone(DEFAULT_BINDINGS);assert.ok(bindKey(b,'missions',code),code);assert.deepEqual(b.missions,['KeyJ']);}
  const b=structuredClone(DEFAULT_BINDINGS);assert.ok(bindKey(b,'missions','KeyG'),'G sert à la grenade');
  assert.equal(bindKey(b,'missions','KeyK'),null);assert.deepEqual(b.missions,['KeyK']);
  const reserved={...DEFAULT_BINDINGS,missions:['KeyM']};assert.deepEqual(normalizeBindings(reserved).missions,['KeyJ']);
});

test('deux actions classiques sur la même touche réinitialisent toujours les touches (comportement historique)',()=>{
  const bad={...DEFAULT_BINDINGS,reload:['KeyG']};
  assert.deepEqual(normalizeBindings(bad),DEFAULT_BINDINGS);
});

test('le serveur de l’hôte accepte la touche « missions » dans les réglages',()=>{
  const out=normalizeBlacklineSettings({bindings:{missions:['KeyK'],forward:['KeyW']}}) as {bindings:Record<string,string[]>};
  assert.deepEqual(out.bindings.missions,['KeyK']);assert.deepEqual(out.bindings.forward,['KeyW']);
  const bad=normalizeBlacklineSettings({bindings:{missions:['<script>']}}) as {bindings?:Record<string,string[]>};
  assert.equal(bad.bindings,undefined);
});

test('les quêtes affichées dans le journal se réclament une seule fois',()=>{
  const catalog=getQuestCatalogSync(),profile={xp:0,bwBonus:0,quests:{entries:{},activeDays:{}}} as never;
  const {daily}=quetesActives(catalog,profile);assert.equal(daily.length,5);
  assert.equal(compterQuetesReclamables(catalog,profile),0);
  enregistrerProgresQuete(catalog,profile,daily[0].mesure,daily[0].objectif);
  assert.ok(compterQuetesReclamables(catalog,profile)>=1);
  const first=reclamerQuete(catalog,profile,daily[0].cle);assert.equal(first.ok,true);assert.equal(first.bw,daily[0].recompenseBw);
  assert.equal(reclamerQuete(catalog,profile,daily[0].cle).ok,false,'pas de double récompense');
  assert.equal(reclamerQuete(catalog,profile,'daily:1999-01-01:inconnue').ok,false);
});
