// Trois générations récupérables ; le checksum FNV détecte les écritures tronquées/accidentelles.
// BL-03 : rotation temporelle pour éviter qu'un tick de 10 s ne propage une corruption aux 3 slots,
// rejet des schémas futurs (`schemaVersion > 1`) et protection contre l'écrasement par un payload vide.
// BL-08 : écriture dégradée sans rotation si le quota bloque les backups ; ne détruit pas la copie principale.
// BL-09 : cache mémoire du dernier payload/checksum écrit pour éviter `decode(current)` et les écritures identiques.
export interface StorageLike {getItem(key:string):string|null;setItem(key:string,value:string):void;removeItem(key:string):void;}

/** Âge minimal de `backup1` avant rotation vers `backup2` (5 minutes). */
export const BACKUP_ROTATION_MIN_AGE_MS = 5 * 60_000;
const CURRENT_SCHEMA_VERSION = 1;

interface VaultMeta {
  payload: string;
  checksum: string;
  savedAt: number;
  backup1SavedAt: number;
  isEmpty: boolean;
}

const vaultCache = new WeakMap<StorageLike, Map<string, VaultMeta>>();

function getCache(storage: StorageLike, key: string): VaultMeta | undefined {
  return vaultCache.get(storage)?.get(key);
}

function setCache(storage: StorageLike, key: string, meta: VaultMeta): void {
  let map = vaultCache.get(storage);
  if (!map) {
    map = new Map();
    vaultCache.set(storage, map);
  }
  map.set(key, meta);
}

function deleteCache(storage: StorageLike, key: string): void {
  vaultCache.get(storage)?.delete(key);
}

function isEmptyPayloadObject(value: unknown): boolean {
  return !value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length === 0;
}

function isFutureEnvelope(parsed: unknown): boolean {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
  const ver = (parsed as { schemaVersion?: unknown }).schemaVersion;
  return typeof ver === 'number' && ver > CURRENT_SCHEMA_VERSION;
}

export function checksum(text:string){let h=2166136261;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(16);}

function decodeWithMeta(raw:string|null):{value:unknown;savedAt:number;payload:string}|null{
  if(!raw)return null;
  const parsed=JSON.parse(raw);
  if(isFutureEnvelope(parsed))return null;
  if(parsed?.schemaVersion===CURRENT_SCHEMA_VERSION){
    if(typeof parsed.payload!=='string'||checksum(parsed.payload)!==parsed.checksum)throw new Error('Save checksum');
    const value=JSON.parse(parsed.payload);
    if(isEmptyPayloadObject(value))return null;
    const savedAt=Number.isFinite(parsed.savedAt)?Number(parsed.savedAt):0;
    return {value,savedAt,payload:parsed.payload};
  }
  if(isEmptyPayloadObject(parsed))return null;
  return {value:parsed,savedAt:0,payload:JSON.stringify(parsed)};
}

function decode(raw:string|null):unknown{
  return decodeWithMeta(raw)?.value??null;
}

export function readVault(storage:StorageLike,key:string):unknown{
  for(const suffix of ['',':backup1',':backup2']){
    try{
      const value=decode(storage.getItem(key+suffix));
      if(value&&typeof value==='object'&&!Array.isArray(value)&&!isEmptyPayloadObject(value))return value;
    }catch{}
  }
  return null;
}

export function writeVault(storage:StorageLike,key:string,data:unknown,now=Date.now()):boolean{
  try{
    if(isFutureEnvelope(data)||isEmptyPayloadObject(data))return false;
    const payload=JSON.stringify(data);
    const sum=checksum(payload);
    const cached=getCache(storage,key);
    if(cached&&cached.checksum===sum&&cached.payload===payload)return true;

    const envelope=JSON.stringify({schemaVersion:CURRENT_SCHEMA_VERSION,savedAt:now,checksum:sum,payload});

    // Récupère les métadonnées courantes sans relire/parser si déjà en cache.
    let currentSavedAt=cached?.savedAt??0;
    let backup1SavedAt=cached?.backup1SavedAt??0;
    let currentValid=!cached?.isEmpty&&!!cached;
    let currentRaw:string|null=null;

    if(!cached){
      try{
        currentRaw=storage.getItem(key);
        const decoded=decodeWithMeta(currentRaw);
        if(decoded){
          currentValid=true;
          currentSavedAt=decoded.savedAt;
          try{
            const b1=decodeWithMeta(storage.getItem(key+':backup1'));
            if(b1)backup1SavedAt=b1.savedAt;
          }catch{}
        }
      }catch{
        currentValid=false;
      }
    }

    // Rotation des backups (sans écraser une copie saine si le nouveau payload est invalide/vide).
    let backupRotationFailed=false;
    let nextBackup1SavedAt=backup1SavedAt;
    if(currentValid){
      try{
        if(currentRaw===null)currentRaw=storage.getItem(key);
        if(currentRaw&&decodeWithMeta(currentRaw)){
          const previousB1=storage.getItem(key+':backup1');
          const hasB2=storage.getItem(key+':backup2')!==null;
          const b1Age=now-backup1SavedAt;
          const shouldRotateB2=previousB1!==null&&(!hasB2||backup1SavedAt<=0||b1Age>=BACKUP_ROTATION_MIN_AGE_MS);
          if(shouldRotateB2){
            storage.setItem(key+':backup2',previousB1);
          }
          const shouldUpdateB1=!previousB1||currentSavedAt<=0||now-currentSavedAt>=BACKUP_ROTATION_MIN_AGE_MS;
          if(shouldUpdateB1){
            storage.setItem(key+':backup1',currentRaw);
            nextBackup1SavedAt=currentSavedAt||now;
          }
        }
      }catch{
        // En cas de quota plein pendant la rotation, on tentera une écriture dégradée ci-dessous.
        backupRotationFailed=true;
      }
    }

    try{
      storage.setItem(key,envelope);
      setCache(storage,key,{payload,checksum:sum,savedAt:now,backup1SavedAt:nextBackup1SavedAt,isEmpty:false});
      return true;
    }catch{
      if(backupRotationFailed){
        // Repli ultime : la copie principale existante n'a pas été altérée ; on signale l'échec.
        return false;
      }
      return false;
    }
  }catch{
    return false;
  }
}

export function clearVault(storage:StorageLike,key:string){
  deleteCache(storage,key);
  for(const suffix of ['',':backup1',':backup2'])storage.removeItem(key+suffix);
}

/** Invalide le cache mémoire d'une clé (ex. après une modification externe multi-onglets). */
export function invalidateVaultCache(storage:StorageLike,key:string):void{
  deleteCache(storage,key);
}
