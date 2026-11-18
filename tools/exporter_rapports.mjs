// =============================================================================
// Génère des rapports PDF de test à partir de la page site/rapport.html (même rendu que « Exporter » dans l'appli).
//   1. lancer le serveur local :  python tools/serve.py
//   2. cd tools && node exporter_rapports.mjs          → dossier exports/
// Sans compte, le rapport ne contient que ce qu'un visiteur peut voir. Pour un rapport complet, se connecter
// avec un compte entreprise / propriétaire (ses biens) : OC3_EMAIL=… OC3_MDP=… node exporter_rapports.mjs
// (les comptes admin ont la double authentification : non pris en charge par cet outil).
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
// (les fiches doivent être visibles du compte utilisé : sans compte, seulement les logements publiés et disponibles)
const TRAVAUX = [
  ['Triplex-Hennebont_fiche-technique', 'l', 'l-henne', 'fiche', TOUTES],
  ['B11-Hortensias_synthese', 'l', 'l-hort-b11', 'synthese', TOUTES],
  ['TyGlas-Logement-1_dossier', 'l', 'l-ker-1', 'dossier', TOUTES],
  ['TyGlas-Logement-2_fiche-technique', 'l', 'l-ker-2', 'fiche', TOUTES],
  ['TyGlas-Batiment_fiche-technique', 'b', 'b-kerolay', 'fiche', TOUTES],
];
const filtre = process.argv[2]; // option : ne générer que les fichiers dont le nom contient ce texte

const navigateur = await chromium.launch({
  executablePath,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const contexte = await navigateur.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1 });
if (process.env.OC3_EMAIL) {
  // connexion : le cookie de session sert ensuite à toutes les pages du contexte
  const p0 = await contexte.newPage();
  await p0.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  const r = await p0.evaluate(async ([email, mdp]) => {
    const x = await fetch('/api/auth/connexion', { method: 'POST', headers: { 'x-oc3': '1', 'content-type': 'application/json' }, body: JSON.stringify({ email, mdp }) });
    return { ok: x.ok, d: await x.json() };
  }, [process.env.OC3_EMAIL, process.env.OC3_MDP || '']);
  if (!r.ok || r.d.moi?.etape !== 'ok') { console.error(`Connexion impossible : ${r.d.erreur || 'double authentification requise'}`); process.exit(1); }
  console.log(`Connecté : ${r.d.moi.email} (${r.d.moi.role})`);
  await p0.close();
}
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
