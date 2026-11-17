// =============================================================================
// Génère des rapports PDF de test à partir de la page site/rapport.html (même rendu que « Exporter » dans l'appli).
//   1. lancer le serveur local :  python tools/serve.py
//   2. cd tools && node exporter_rapports.mjs          → dossier exports/
// Utilise Chrome ou Edge déjà installés (playwright-core, aucun navigateur téléchargé).
// =============================================================================
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.BASE || 'http://localhost:8788';
const SORTIE = join(dirname(fileURLToPath(import.meta.url)), '..', 'exports');
mkdirSync(SORTIE, { recursive: true });

const NAVIGATEURS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];
const executablePath = NAVIGATEURS.find((p) => existsSync(p));
if (!executablePath) { console.error('Chrome ou Edge introuvable.'); process.exit(1); }

// [fichier, type, id, mise en page, rubriques (vide = toutes)]
const TOUTES = '';
const TRAVAUX = [
  ['A01-Hortensias_1-fiche-technique', 'l', 'l-hort-a01', 'fiche', TOUTES],
  ['A01-Hortensias_2-dossier', 'l', 'l-hort-a01', 'dossier', TOUTES],
  ['A01-Hortensias_3-synthese', 'l', 'l-hort-a01', 'synthese', TOUTES],
  ['B11-Hortensias_synthese', 'l', 'l-hort-b11', 'synthese', TOUTES],
  ['Maison-Lanester_dossier', 'l', 'l-lanester', 'dossier', TOUTES],
  ['Maison-Lanester_fiche-selection-reduite', 'l', 'l-lanester', 'fiche', 'ident,photos,scan,acc_log,contacts'],
  ['Triplex-Hennebont_fiche-technique', 'l', 'l-henne', 'fiche', TOUTES],
  ['Batiment-Hortensias_fiche-technique', 'b', 'b-hortensias', 'fiche', TOUTES],
];
const filtre = process.argv[2]; // option : ne générer que les fichiers dont le nom contient ce texte

const navigateur = await chromium.launch({
  executablePath,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const contexte = await navigateur.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1 });
let erreurs = 0;
for (const [nom, t, id, m, s] of TRAVAUX) {
  if (filtre && !nom.includes(filtre)) continue;
  const page = await contexte.newPage();
  page.on('console', (msg) => { if (msg.type() === 'error') console.log(`   [console] ${msg.text()}`); });
  page.on('pageerror', (e) => console.log(`   [erreur page] ${e.message}`));
  const p = new URLSearchParams({ t, id, m });
  if (s) p.set('s', s);
  const t0 = Date.now();
  try {
    await page.goto(`${BASE}/rapport.html?${p}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.rapportPret === true, null, { timeout: 120000 });
    const fichier = join(SORTIE, `OC3_${nom}.pdf`);
    await page.pdf({ path: fichier, preferCSSPageSize: true, printBackground: true });
    console.log(`✓ ${nom}.pdf  (${Math.round(statSync(fichier).size / 1024)} Ko, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (e) {
    erreurs++;
    console.log(`✗ ${nom} : ${e.message}`);
  }
  await page.close();
}
await navigateur.close();
console.log(`\nPDF dans ${SORTIE}${erreurs ? ` · ${erreurs} échec(s)` : ''}`);
