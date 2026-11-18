// =============================================================================
// Génère les aperçus fixes (vue d'ensemble + une coupe par niveau) des scans d'exemple,
// montrés aux visiteurs à la place de la visionneuse 3D.
//   1. serveur local lancé (npm run dev, ou python tools/serve.py)
//   2. cd tools && node apercus_exemples.mjs   → donnees-initiales/fichiers/apercus/*.jpg
// Même rendu que le site (site/js/rendu3d.js), dans Chrome ou Edge installés (playwright-core).
// =============================================================================
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.BASE || 'http://127.0.0.1:8788';
const SORTIE = join(RACINE, 'donnees-initiales', 'fichiers', 'apercus');
mkdirSync(SORTIE, { recursive: true });
const donnees = JSON.parse(readFileSync(join(RACINE, 'donnees-initiales', 'exemples.json'), 'utf8'));

const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const nav = await chromium.launch({ executablePath, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await nav.newPage();
// les scans ne sont plus publiés dans site/ : on les sert depuis donnees-initiales
await page.route('**/__scan/**', (r) => r.fulfill({ body: readFileSync(join(RACINE, 'donnees-initiales', decodeURIComponent(new URL(r.request().url()).pathname.replace('/__scan/', '')))), contentType: 'model/gltf-binary' }));
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });

for (const l of donnees.logements.filter((x) => x.scan && x.scan.src)) {
  const t0 = Date.now();
  const r = await page.evaluate(async ({ src, niveaux }) => {
    const { imagesScan } = await import('/js/rendu3d.js');
    const v = await imagesScan(`/__scan/${src}`, { largeur: 1200, hauteur: 750, niveaux, qualite: 0.82 });
    return { ensemble: v.ensemble, coupes: v.coupes.map((c) => c.image) };
  }, { src: l.scan.src.replace(/^media\//, 'fichiers/'), niveaux: l.niveaux || 1 });
  const ecrire = (nom, data) => writeFileSync(join(SORTIE, nom), Buffer.from(data.split(',')[1], 'base64'));
  ecrire(`${l.id}-ensemble.jpg`, r.ensemble);
  r.coupes.forEach((c, k) => ecrire(`${l.id}-coupe-${k}.jpg`, c));
  console.log(`✓ ${l.id} : ensemble + ${r.coupes.length} coupe(s) (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
await nav.close();
