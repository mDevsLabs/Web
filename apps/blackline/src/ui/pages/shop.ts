import { normalizeCollection,ownsVehicle,SHOP_ITEMS,wallet } from '../../../lib/game/shop-catalog.js';
import { PERSONAL_VEHICLES } from '../../blackworld/vehicle-catalog.ts';
import { SKINS } from '../../skin-catalog.ts';
import { scaleShopPrice } from '../../blackworld/difficulty.ts';
import type { Profile } from '../../types.ts';
import { icon } from '../icons.ts';
import { garageManagementMarkup, resolveVehicleColorHex, vehiclePreviewHtml } from '../vehicle-card.ts';
import { weaponGraphic } from '../weapon-graphic.ts';

function itemPreview(item:typeof SHOP_ITEMS[number],profile:Profile){
  if(item.kind==='weapon')return weaponGraphic(item.target,false,profile.weaponProgress?.[item.target]?.skin);
  if(item.kind==='skin'){
    const skin=SKINS.find(s=>s.id===item.target);
    return weaponGraphic(profile.weapon||'ar',false,skin?.id??'factory');
  }
  if(item.kind==='outfit'){
    return `<div class="outfit-preview" style="--outfit-accent:${item.color}" aria-label="Aperçu tenue ${item.name}"><span class="outfit-badge">${item.target.toUpperCase()}</span><div class="outfit-silhouette"><i></i><b></b><em></em></div><span>TENUE D’OPÉRATEUR</span></div>`;
  }
  if(item.kind==='vehicle'){
    return vehiclePreviewHtml(item.target, resolveVehicleColorHex(profile, item.target));
  }
  if(item.kind==='boost'){
    return `<div class="outfit-preview" style="--outfit-accent:${item.color}" aria-label="Aperçu boost ${item.name}"><span class="outfit-badge">BOOST BW</span><strong>${item.name}</strong><span>ACTIVATION IMMÉDIATE</span></div>`;
  }
  return `<div class="effect-preview effect-${item.target}" aria-label="Aperçu ${item.name}"><i></i><b></b><em></em><span>BLACKWORLD / ${item.name}</span></div>`;
}

export function shopMarkup(profile:Profile,filter='all'){
  const collection=normalizeCollection(profile.collection,profile.xp,profile.bwBonus??0,profile.blackworld?.passSpent??0),credits=wallet(profile);
  const items=SHOP_ITEMS.filter(i=>
    filter==='all'
    ||(filter==='weapons'&&i.kind==='weapon')
    ||(filter==='vehicles'&&i.kind==='vehicle')
    ||(filter==='skins'&&i.kind==='skin')
    ||(filter==='outfits'&&i.kind==='outfit')
    ||(filter==='boosts'&&i.kind==='boost')
    ||(filter==='effects'&&(i.kind==='shot'||i.kind==='kill'))
  );
  const starterSpec=PERSONAL_VEHICLES[0];
  const personalId=ownsVehicle(collection,profile.blackworld?.personalVehicle)?profile.blackworld!.personalVehicle!:starterSpec.id;
  const starterCard=(filter==='all'||filter==='vehicles')?`<article class="shop-card vehicle" style="--item-color:${resolveVehicleColorHex(profile,starterSpec.id)}"><div class="shop-art"><span class="shop-rarity">INCLUS</span>${vehiclePreviewHtml(starterSpec.id,resolveVehicleColorHex(profile,starterSpec.id))}<small>VÉHICULE PERSONNEL DE BASE</small></div><div class="shop-card-body"><span class="tiny-overline">${starterSpec.subtitle}</span><h2>${starterSpec.name}</h2><p>${starterSpec.description}</p><div class="shop-purchase"><b>OFFERT</b><button type="button" class="secondary-button" data-set-personal="${starterSpec.id}" ${personalId===starterSpec.id?'disabled':''}>${personalId===starterSpec.id?'ACTIF ✓':'CHOISIR'} ${icon('chevron')}</button></div></div></article>`:'';
  return `<section class="sub-screen shop-screen"><div class="eyebrow"><span class="line"></span> RAVITAILLEMENT / ÉQUIPEMENT / CONCESSIONNAIRE</div><div class="store-heading"><div><h1 class="page-title">LA BOUTIQUE<span>.</span></h1><p class="page-intro">Armes spéciales, voitures, motos de garage, skins, tenues, boosts et effets permanents en BW.</p></div><div class="credit-card"><small>VOTRE SOLDE</small><b>${credits.toLocaleString('fr-FR')} <em>BW</em></b><span>600 BW offerts · 1 BW / 2 XP + quêtes, Pass &amp; fusillades</span></div></div>${filter==='vehicles'||filter==='all'?garageManagementMarkup(profile):''}<div class="shop-toolbar"><div role="group" aria-label="Filtrer la boutique">${[['all','Tout'],['weapons','Armes'],['vehicles','Voitures & Motos'],['skins','Skins armes'],['outfits','Tenues'],['boosts','Boosts'],['effects','Effets']].map(([id,label])=>`<button type="button" data-shop-filter="${id}" class="${filter===id?'active':''}" aria-pressed="${filter===id}">${label}</button>`).join('')}</div><span>${icon('shield')} MONNAIE BW DE JEU UNIQUEMENT</span></div><div class="shop-grid">${starterCard}${items.map(item=>{
    const price=scaleShopPrice(item.price,profile.blackworld?.difficulty);
    const owned=item.kind!=='boost'&&collection.purchases.includes(item.id);
    const active=item.kind==='weapon'
      ?profile.weapon===item.target
      :item.kind==='skin'
        ?(profile.weaponProgress?.[profile.weapon]?.skin??'factory')===item.target
        :item.kind==='outfit'
          ?profile.career?.appearance?.self===item.target
          :item.kind==='vehicle'
            ?personalId===item.target
            :item.kind==='shot'||item.kind==='kill'
              ?collection[item.kind]===item.target
              :false;
    return `<article class="shop-card ${item.kind}" style="--item-color:${item.color}"><div class="shop-art"><span class="shop-rarity">${item.rarity}</span>${itemPreview(item,profile)}<small>${owned?'DANS LA COLLECTION':'DÉBLOCAGE PERMANENT'}</small></div><div class="shop-card-body"><span class="tiny-overline">${item.subtitle}</span><h2>${item.name}</h2><p>${item.description}</p><div class="shop-purchase"><b>${owned?'ACQUIS':price+' BW'}</b><button type="button" class="${owned?'secondary-button':'primary-button'}" ${owned?`data-equip-item="${item.id}"`:`data-buy="${item.id}"`} ${active&&owned||!owned&&credits<price?'disabled':''}>${owned?(active?'ÉQUIPÉ':'ÉQUIPER'):credits<price?'BW INSUFFISANTS':'ACHETER'} ${icon(owned?'chevron':'arrow')}</button></div></div></article>`;
  }).join('')}</div><div class="store-bottom"><p>Vos voitures et motos achetées s’assignent aux 2 places de votre garage de villa depuis la boutique ou le téléphone [T].</p><button type="button" class="text-button" data-reset-effects>RÉTABLIR LES EFFETS CLASSIQUES</button></div></section>`;
}
