/**
 * Icônes SVG du smartphone OWL-OS issues directement du paquet `@mdevs/icons`
 * (`packages/icons/svg/`). Importées en brut (`?raw`) dans le chunk paresseux
 * du téléphone (zéro dépendance React, zéro impact sur le chunk d'entrée).
 */

import chevronLeftSvg from '../../../../packages/icons/svg/arrows/chevron-left.svg?raw';
import buildingBankSvg from '../../../../packages/icons/svg/buildings/building-bank.svg?raw';
import homeSvg from '../../../../packages/icons/svg/buildings/home.svg?raw';
import giftSvg from '../../../../packages/icons/svg/commerce/gift.svg?raw';
import shoppingBagSvg from '../../../../packages/icons/svg/commerce/shopping-bag.svg?raw';
import ticketSvg from '../../../../packages/icons/svg/commerce/ticket.svg?raw';
import mailSvg from '../../../../packages/icons/svg/communication/mail.svg?raw';
import settingsSvg from '../../../../packages/icons/svg/controls/settings.svg?raw';
import closeSvg from '../../../../packages/icons/svg/controls/x.svg?raw';
import batterySvg from '../../../../packages/icons/svg/energy/battery-3.svg?raw';
import zapSvg from '../../../../packages/icons/svg/energy/zap.svg?raw';
import bookSvg from '../../../../packages/icons/svg/files/book.svg?raw';
import compassSvg from '../../../../packages/icons/svg/maps/compass.svg?raw';
import mapPinSvg from '../../../../packages/icons/svg/maps/map-pin.svg?raw';
import mapSvg from '../../../../packages/icons/svg/maps/map.svg?raw';
import navigationSvg from '../../../../packages/icons/svg/maps/navigation.svg?raw';
import gaugeSvg from '../../../../packages/icons/svg/misc/gauge.svg?raw';
import radioSvg from '../../../../packages/icons/svg/misc/radio.svg?raw';
import signalSvg from '../../../../packages/icons/svg/misc/signal-high.svg?raw';
import musicSvg from '../../../../packages/icons/svg/media/music.svg?raw';
import moonSvg from '../../../../packages/icons/svg/nature/moon.svg?raw';
import sunSvg from '../../../../packages/icons/svg/nature/sun.svg?raw';
import flagSvg from '../../../../packages/icons/svg/objects/flag.svg?raw';
import lightbulbSvg from '../../../../packages/icons/svg/objects/lightbulb.svg?raw';
import usersSvg from '../../../../packages/icons/svg/people/user-group.svg?raw';
import shieldSvg from '../../../../packages/icons/svg/security/shield.svg?raw';
import swordsSvg from '../../../../packages/icons/svg/sports/swords.svg?raw';
import targetSvg from '../../../../packages/icons/svg/sports/target.svg?raw';
import trophySvg from '../../../../packages/icons/svg/sports/trophy.svg?raw';
import clockSvg from '../../../../packages/icons/svg/time/clock-1.svg?raw';
import wrenchSvg from '../../../../packages/icons/svg/tools/wrench.svg?raw';
import carSvg from '../../../../packages/icons/svg/transport/car.svg?raw';
import truckSvg from '../../../../packages/icons/svg/transport/truck.svg?raw';
import boxSvg from '../../../../packages/icons/svg/objects/box.svg?raw';

const PHONE_ICON_MAP = {
  bank: buildingBankSvg,
  battery: batterySvg,
  book: bookSvg,
  box: boxSvg,
  car: carSvg,
  chevronLeft: chevronLeftSvg,
  clock: clockSvg,
  close: closeSvg,
  compass: compassSvg,
  flag: flagSvg,
  gauge: gaugeSvg,
  gift: giftSvg,
  home: homeSvg,
  lightbulb: lightbulbSvg,
  mail: mailSvg,
  map: mapSvg,
  mapPin: mapPinSvg,
  moon: moonSvg,
  music: musicSvg,
  navigation: navigationSvg,
  pass: ticketSvg,
  radio: radioSvg,
  settings: settingsSvg,
  shield: shieldSvg,
  shop: shoppingBagSvg,
  signal: signalSvg,
  sun: sunSvg,
  swords: swordsSvg,
  target: targetSvg,
  trophy: trophySvg,
  truck: truckSvg,
  users: usersSvg,
  wrench: wrenchSvg,
  zap: zapSvg,
} as const;

export type PhoneIconName = keyof typeof PHONE_ICON_MAP;

/** Rend une icône `@mdevs/icons` en SVG inline calibré pour OWL-OS. */
export function phoneIcon(name: PhoneIconName, size = 20, extraClass = ''): string {
  const raw = PHONE_ICON_MAP[name] ?? PHONE_ICON_MAP.target;
  const cls = extraClass ? `bw-pi ${extraClass}` : 'bw-pi';
  return raw.replace(
    '<svg',
    `<svg width="${size}" height="${size}" class="${cls}" aria-hidden="true"`
  );
}
