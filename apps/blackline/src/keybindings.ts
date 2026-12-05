export const ACTION_LABELS={forward:'Avancer',back:'Reculer',left:'Gauche',right:'Droite',sprint:'Sprint',jump:'Saut',crouch:'Accroupir / glisser',reload:'Recharger',grenade:'Grenade',melee:'Mêlée',interact:'Interagir (dialogue, boutique, échelle)',score:'Scores',pause:'Pause',fullscreen:'Plein écran',heal:'Paquet de soins',weapon1:'Emplacement 1',weapon2:'Emplacement 2',weapon3:'Emplacement 3',weapon4:'Emplacement 4',weapon5:'Emplacement 5',weapon6:'Emplacement 6',missions:'Journal des missions et quêtes'};
export type KeyAction=keyof typeof ACTION_LABELS;
export type KeyBindings=Record<KeyAction,string[]>;
export const DEFAULT_BINDINGS:KeyBindings={forward:['KeyZ','KeyW','ArrowUp'],back:['KeyS','ArrowDown'],left:['KeyQ','KeyA','ArrowLeft'],right:['KeyD','ArrowRight'],sprint:['ShiftLeft','ShiftRight'],jump:['Space'],crouch:['KeyC','ControlLeft'],reload:['KeyR'],grenade:['KeyG'],melee:['KeyV'],interact:['KeyE'],score:['Tab'],pause:['KeyP'],fullscreen:['KeyF'],heal:['KeyH'],weapon1:['Digit1'],weapon2:['Digit2'],weapon3:['Digit3'],weapon4:['Digit4'],weapon5:['Digit5'],weapon6:['Digit6'],missions:['KeyJ']};
/** Touches écoutées en dur par le jeu (carte, téléphone, mode de tir, inspection, armure, ordres d'escouade). */
export const RESERVED_KEYS=['KeyM','KeyT','KeyX','KeyI','KeyU','F1','F2','F3'];
const MISSIONS_FALLBACKS=['KeyJ','KeyK','KeyL','KeyN'];
export function normalizeBindings(value:unknown):KeyBindings {
  const raw=(value&&typeof value==='object'?value:{}) as Partial<KeyBindings>,result={} as KeyBindings;
  for(const action of Object.keys(DEFAULT_BINDINGS) as KeyAction[]){const codes=raw[action];result[action]=Array.isArray(codes)&&codes.length>0&&codes.length<=3&&codes.every(validKey)?[...codes]:[...DEFAULT_BINDINGS[action]];}
  // `missions` est arrivée après les autres actions : un conflit avec une touche déjà choisie par le joueur
  // ne doit pas réinitialiser toutes ses touches, seulement déplacer cette action sur une touche libre.
  const used=new Set<string>();for(const action of Object.keys(result) as KeyAction[]){if(action==='missions')continue;for(const code of result[action]){if(used.has(code))return structuredClone(DEFAULT_BINDINGS);used.add(code);}}
  if(result.missions.some(code=>used.has(code)||RESERVED_KEYS.includes(code))){const free=MISSIONS_FALLBACKS.find(code=>!used.has(code));result.missions=free?[free]:[...DEFAULT_BINDINGS.missions];}
  return result;
}
export function validKey(code:unknown):code is string{return typeof code==='string'&&/^(Key[A-Z]|Digit[0-9]|Space|Tab|Shift(Left|Right)|Control(Left|Right)|Alt(Left|Right)|Arrow(Up|Down|Left|Right)|Backquote|Minus|Equal|Bracket(Left|Right)|Semicolon|Quote|Comma|Period|Slash|F([1-9]|1[0-2]))$/.test(code);}
export function pressed(keys:Set<string>,action:KeyAction,bindings?:KeyBindings){return (bindings?.[action]??DEFAULT_BINDINGS[action]).some(code=>keys.has(code));}
export function matches(code:string,action:KeyAction,bindings?:KeyBindings){return (bindings?.[action]??DEFAULT_BINDINGS[action]).includes(code);}
/** Détecte le raccourci Carte [M] sur clavier QWERTY (`KeyM`) comme AZERTY (`Semicolon` + `key === 'm'`). */
export function isMapShortcutKey(code:string,key?:string):boolean{return code==='KeyM'||(typeof key==='string'&&key.toLowerCase()==='m');}
/** Détecte le raccourci Missions [J] (ou touche personnalisée), y compris via `ev.key` pour les dispositions alternatives. */
export function isMissionsShortcutKey(code:string,key?:string,bindings?:KeyBindings):boolean{
  const bound=bindings?.missions??DEFAULT_BINDINGS.missions;
  if(bound.includes(code))return true;
  if(typeof key==='string'&&key.length===1){
    const upper=key.toUpperCase();
    return bound.some(b=>b===`Key${upper}`);
  }
  return false;
}
export function keyLabel(code:string){return code.replace(/^Key|^Digit/,'').replace('Space','ESPACE').replace('ShiftLeft','MAJ G').replace('ShiftRight','MAJ D').replace('ControlLeft','CTRL G').replace('ControlRight','CTRL D').replace('ArrowUp','↑').replace('ArrowDown','↓').replace('ArrowLeft','←').replace('ArrowRight','→').toUpperCase();}
export function bindKey(bindings:KeyBindings,action:KeyAction,code:string){if(!validKey(code))return 'Touche indisponible.';if(action==='missions'&&RESERVED_KEYS.includes(code))return 'Touche déjà utilisée par le jeu (carte, téléphone, tir, inspection, armure).';const conflict=(Object.keys(bindings) as KeyAction[]).find(a=>a!==action&&bindings[a].includes(code));if(conflict)return `Déjà utilisée pour ${ACTION_LABELS[conflict].toLowerCase()}.`;bindings[action]=[code];return null;}
