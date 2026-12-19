export const STARTING_BW: number;
export const XP_PER_BW: number;
export interface Collection {purchases:string[];shot:'standard'|'ion'|'violet'|'thermite';kill:'none'|'pulse'|'cryo';paid?:Record<string,number>;granted?:string[];}
export interface ShopItem {id:string;kind:'weapon'|'shot'|'kill'|'skin'|'outfit'|'vehicle'|'boost';target:string;name:string;subtitle:string;price:number;rarity:string;color:string;description:string;}
export interface VehicleProfileLike {xp:number;bwBonus?:number;collection?:Collection;blackworld?:{personalVehicle?:string;garageSlots?:[string|null,string|null];passSpent?:number};}
export const SHOP_ITEMS:ShopItem[];
export const FREE_WEAPONS:string[];
export const FREE_OUTFITS:string[];
export const FREE_VEHICLES:string[];
export const FREE_SKINS:[string,number][];
export function integer(value:unknown):number;
export function mergeRemoteShopItems(remoteItems:unknown):number;
export const PRICE_MIN_MULT:number;
export const PRICE_MAX_MULT:number;
export function priceBounds(item:ShopItem):[number,number];
export function paidPrice(item:ShopItem,price:number):number;
export function normalizeCollection(value:unknown,xp?:number,bwBonus?:number,passSpent?:number):Collection;
export function wallet(profile:{xp:number;bwBonus?:number;collection?:Collection;blackworld?:{passSpent?:number}}):number;
export function ownsWeapon(collection:Collection|undefined,id:string):boolean;
export function ownsSkin(collection:Collection|undefined,id:string,level?:number):boolean;
export function ownsOutfit(collection:Collection|undefined,id:string):boolean;
export function ownsVehicle(collection:Collection|undefined,id?:string|null):boolean;
export function ownedVehicles(collection:Collection|undefined):string[];
export function setPersonalVehicleChoice(profile:VehicleProfileLike,target:string):boolean;
export function assignGarageSlot(profile:VehicleProfileLike,slotIndex:0|1,target:string|null):boolean;
export function grantCollectionItem(profile:{xp:number;bwBonus?:number;collection?:Collection;blackworld?:{passSpent?:number}},id:string):boolean;
export function purchase(profile:{xp:number;bwBonus?:number;collection?:Collection;blackworld?:{passSpent?:number}},id:string,price?:number):{ok:boolean;message:string;boostTarget?:string};
export function equipItem(profile:{xp:number;bwBonus?:number;weapon:string;collection?:Collection;career?:{loadout:string[];appearance?:{self:string;ally:string;enemy:string}};weaponProgress?:Record<string,{xp:number;kills:number;headshots:number;equipped:string[];skin?:string;power?:number;progressVersion?:2}>;blackworld?:{personalVehicle?:string;garageSlots?:[string|null,string|null];passSpent?:number}},id:string):boolean;
export function effectColor(id?:string):number;
