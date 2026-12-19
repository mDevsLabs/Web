import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

// Contrôle strict du bundle et des budgets de chunks de BLACKLINE.
//
// Ce que ce script GARDE :
//
//  1. le découpage par audience et par moment d'usage avec plafonds bloquants ;
//  2. l'absence stricte des marqueurs data-ville dans le bundle statique initial ;
//  3. l'absence de chaîne de connexion PostgreSQL dans le bundle navigateur ;
//  4. la cascade CSS critique / différée (mount-*.css < budget) ;
//  5. le LAZY LOADING DU MOTEUR : ni blackline.js, ni interface, ni index.html
//     ne tirent trois/moteur/monde ouvert, et la visionneuse/overlay restent bornés ;
//  6. le CONTRAT D'INTÉGRATION : `window.blackline.mount` et `unmount` dans blackline.js.

const assets = join(process.cwd(), 'dist/assets');
const entries = readdirSync(assets);
const files = entries.filter((f) => f.endsWith('.js'));
const cssFiles = entries.filter((f) => f.endsWith('.css'));

if (files.length < 10) {
  throw new Error(`JavaScript chunk splitting incomplete (${files.length} chunks)`);
}

for (const file of files) {
  const content = readFileSync(join(assets, file), 'utf8');
  if (/postgres(?:ql)?:\/\/[^\s]+:[^\s]+@/.test(content)) {
    throw new Error(`Database connection leaked into browser bundle (${file})`);
  }
}

function findSingleChunk(prefix, ext = '.js') {
  const list = ext === '.js' ? files : cssFiles;
  const matches = list.filter((f) => (prefix.endsWith('.js') ? f === prefix : f.startsWith(prefix)));
  if (matches.length !== 1) {
    throw new Error(`Expected exactly 1 ${prefix}*${ext} asset, found ${matches.length}: ${matches.join(', ')}`);
  }
  const name = matches[0];
  const fullPath = join(assets, name);
  const raw = readFileSync(fullPath);
  const text = raw.toString('utf8');
  const size = statSync(fullPath).size;
  const gzipSize = gzipSync(raw, { level: 9 }).length;
  return { name, size, gzipSize, text };
}

function extractStaticImports(source) {
  const imports = new Set();
  // BL-90 : couvre aussi les ré-exports `export ... from` en plus des `import ... from`.
  for (const match of source.matchAll(/(?:^|;)\s*(?:import|export)\s*(?:\{[^}]*\}|\*\s*(?:as\s+\w+)?)?\s*(?:from\s*)?["'](\.[^"']+)["']/gm)) {
    imports.add(match[1]);
  }
  return [...imports];
}

// Plafonds stricts en octets bruts par chunk nommé (BL-90 : resserré vers la réalité mesurée).
const CHUNK_BUDGETS = [
  { prefix: 'blackline.js', maxBytes: 24 * 1024 },
  { prefix: 'interface-', maxBytes: 225 * 1024 },
  { prefix: 'weapon-models-', maxBytes: 64 * 1024 },
  { prefix: 'world-terrain-', maxBytes: 24 * 1024 },
  { prefix: 'world-models-', maxBytes: 160 * 1024 },
  { prefix: 'game-', maxBytes: 240 * 1024 },
  { prefix: 'three-effects-', maxBytes: 85 * 1024 },
  { prefix: 'three-core-', maxBytes: 640 * 1024 },
  { prefix: 'blackworld-data-', maxBytes: 440 * 1024 },
  { prefix: 'blackworld-transit-', maxBytes: 330 * 1024 },
  { prefix: 'blackworld-world-', maxBytes: 490 * 1024 },
  { prefix: 'bw-phone-app-', maxBytes: 360 * 1024 },
  { prefix: 'quests-catalog-', maxBytes: 110 * 1024 },
  { prefix: 'bw-overlay-', maxBytes: 60 * 1024 },
  { prefix: 'minimap-bw-', maxBytes: 24 * 1024 },
  { prefix: 'weapon-viewer-impl-', maxBytes: 16 * 1024 },
];

const report = {};
const budgetViolations = [];
for (const { prefix, maxBytes } of CHUNK_BUDGETS) {
  const chunk = findSingleChunk(prefix, '.js');
  report[prefix.replace(/-$/, '')] = {
    file: chunk.name,
    bytes: chunk.size,
    gzipBytes: chunk.gzipSize,
    maxBytes,
  };
  if (chunk.size > maxBytes) {
    budgetViolations.push(`${chunk.name}: ${chunk.size} B > budget ${maxBytes} B`);
  }
}

const mountCss = findSingleChunk('mount-', '.css');
const phoneCss = findSingleChunk('bw-phone-app-', '.css');
const sessionCss = findSingleChunk('bw-session-style-', '.css');
const MOUNT_CSS_MAX_BYTES = 140 * 1024;
const PHONE_CSS_MAX_BYTES = 70 * 1024;
const SESSION_CSS_MAX_BYTES = 45 * 1024;
if (mountCss.size > MOUNT_CSS_MAX_BYTES) {
  budgetViolations.push(`${mountCss.name}: ${mountCss.size} B > budget ${MOUNT_CSS_MAX_BYTES} B`);
}
if (phoneCss.size > PHONE_CSS_MAX_BYTES) {
  budgetViolations.push(`${phoneCss.name}: ${phoneCss.size} B > budget ${PHONE_CSS_MAX_BYTES} B`);
}
if (sessionCss.size > SESSION_CSS_MAX_BYTES) {
  budgetViolations.push(`${sessionCss.name}: ${sessionCss.size} B > budget ${SESSION_CSS_MAX_BYTES} B`);
}
if (/Inter|\.md-root/.test(mountCss.text)) {
  throw new Error(`Critical CSS (${mountCss.name}) must not include deferred @mdevs/ui / Inter rules`);
}
if (budgetViolations.length > 0) {
  throw new Error(`Chunk budget exceeded:\n  - ${budgetViolations.join('\n  - ')}`);
}

// Cascade CSS : un SEUL point d'entrée critique.
const entrySource = readFileSync(join(process.cwd(), 'src/mount.ts'), 'utf8');
if (!entrySource.includes("import './theme.css'")) {
  throw new Error('CSS cascade must use the single theme entry');
}

// Marqueurs des 17+ modules data-ville strictement interdits dans l'entrée statique et interface.
const FORBIDDEN_CITY_MARKERS = [
  'getBlackowlCity',
  'buildBlackowlCityAsync',
  'HOUSE_ROOMS',
  'HOUSE_WALL_SWITCHES',
  'ZOO_ENCLOSURES',
  'TRAM_LINES',
  'METRO_STATIONS',
  'BUS_LINES',
  'WAREHOUSE_HUB',
  'CAMPAIGN_CHAPTERS',
  'PERSONAL_VEHICLES',
  'ARCHETYPE_LABELS',
];

const entryChunk = findSingleChunk('blackline.js', '.js');
const interfaceChunk = findSingleChunk('interface-', '.js');
for (const marker of FORBIDDEN_CITY_MARKERS) {
  if (entryChunk.text.includes(marker)) {
    throw new Error(`Static entry blackline.js leaked city data marker: ${marker}`);
  }
  if (interfaceChunk.text.includes(marker)) {
    throw new Error(`Static interface chunk ${interfaceChunk.name} leaked city data marker: ${marker}`);
  }
}

// Contrat d'intégration : window.blackline.mount et unmount dans blackline.js.
if (!/window\.blackline/.test(entryChunk.text)) {
  throw new Error('The entry chunk does not publish window.blackline');
}
if (!/mount:/.test(entryChunk.text)) {
  throw new Error('The entry chunk does not expose a mount() contract');
}
if (!/unmount:/.test(entryChunk.text)) {
  throw new Error('The entry chunk does not expose an unmount() contract');
}

// Frontières de chargement paresseux (BL-90 : couvre aussi quêtes, téléphone, pages et overlays).
const ENGINE_OR_WORLD_CHUNK = /three-core|three-effects|weapon-models|world-models|world-terrain|game-|blackworld-data|blackworld-transit|blackworld-world|quests-catalog|bw-phone-app|page-|bw-overlay|minimap-bw|weapon-viewer-impl/;
for (const imp of extractStaticImports(entryChunk.text)) {
  if (ENGINE_OR_WORLD_CHUNK.test(imp)) {
    throw new Error(`The host entry chunk statically imports heavy module: ${imp}`);
  }
}
for (const imp of extractStaticImports(interfaceChunk.text)) {
  if (ENGINE_OR_WORLD_CHUNK.test(imp)) {
    throw new Error(`The interface chunk statically imports heavy module: ${imp}`);
  }
}

const weaponViewerChunk = findSingleChunk('weapon-viewer-impl-', '.js');
for (const imp of extractStaticImports(weaponViewerChunk.text)) {
  if (/world-models|game-|blackworld-/.test(imp)) {
    throw new Error(`Weapon viewer (${weaponViewerChunk.name}) statically imports open-world/game module: ${imp}`);
  }
}

const bwOverlayChunk = findSingleChunk('bw-overlay-', '.js');
for (const imp of extractStaticImports(bwOverlayChunk.text)) {
  if (/three-core|three-effects|world-models|game-|blackworld-transit|blackworld-world/.test(imp)) {
    throw new Error(`BlackWorld overlay (${bwOverlayChunk.name}) statically imports 3D engine/transit module: ${imp}`);
  }
}

const html = readFileSync(join(process.cwd(), 'dist/index.html'), 'utf8');
const preloads = [...html.matchAll(/rel="modulepreload"[^>]+href="([^"]+)"/g)].map((m) => m[1]);
if (
  preloads.some((p) =>
    /three-core|three-effects|weapon-models|world-models|world-terrain|blackworld-data|blackworld-transit|blackworld-world|quests-catalog|bw-phone-app|bw-overlay|weapon-viewer-impl|minimap-bw|game-|page-arsenal|page-shop|page-quests|page-classic|page-guide/.test(
      p
    )
  )
) {
  throw new Error(`The engine or lazy data chunk is preloaded before interface: ${preloads.join(', ')}`);
}

const largest = Math.max(...files.map((f) => statSync(join(assets, f)).size));
const totalJsBytes = files.reduce((sum, f) => sum + statSync(join(assets, f)).size, 0);
const criticalJsBytes = entryChunk.size + interfaceChunk.size;
const criticalJsGzipBytes = entryChunk.gzipSize + interfaceChunk.gzipSize;
// BL-90 : assertions gzip sur le chemin critique.
const CRITICAL_JS_GZIP_MAX = 90 * 1024;
const CRITICAL_CSS_GZIP_MAX = 32 * 1024;
if (criticalJsGzipBytes > CRITICAL_JS_GZIP_MAX) {
  throw new Error(`Critical JS gzip exceeded: ${criticalJsGzipBytes} B > ${CRITICAL_JS_GZIP_MAX} B`);
}
if (mountCss.gzipSize > CRITICAL_CSS_GZIP_MAX) {
  throw new Error(`Critical CSS gzip exceeded: ${mountCss.gzipSize} B > ${CRITICAL_CSS_GZIP_MAX} B`);
}

console.log(
  JSON.stringify({
    javascriptChunks: files.length,
    totalJsBytes,
    largestChunkBytes: largest,
    criticalJsBytes,
    criticalJsGzipBytes,
    criticalCssBytes: mountCss.size,
    criticalCssGzipBytes: mountCss.gzipSize,
    deferredCss: {
      phone: { file: phoneCss.name, bytes: phoneCss.size, gzipBytes: phoneCss.gzipSize },
      session: { file: sessionCss.name, bytes: sessionCss.size, gzipBytes: sessionCss.gzipSize },
    },
    engineLoadedLazily: true,
    hostEntryLazy: true,
    contractPublished: true,
    chunks: report,
  })
);
