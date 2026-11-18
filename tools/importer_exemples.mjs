// =============================================================================
// Importe les données d'exemple (donnees-initiales/) dans la base D1 et les fichiers dans le stockage KV.
//   node tools/importer_exemples.mjs --local     base et stockage simulés de « npm run dev »
//   node tools/importer_exemples.mjs --remote    base et stockage en ligne (après wrangler login)
// Ré-exécutable : les exemples sont remplacés, les comptes et les fiches créées sur le site sont conservés.
// Données entièrement fictives. Aucun compte n'est créé (l'admin d'origine s'inscrit avec le code d'installation).
// =============================================================================
import { readFileSync, writeFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { join, dirname, extname, basename, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const cible = process.argv.includes('--remote') ? '--remote' : '--local';
const BASE = 'oc3-logements';
const DI = join(RACINE, 'donnees-initiales');
const d = JSON.parse(readFileSync(join(DI, 'exemples.json'), 'utf8'));

// ---------------------------------------------------------------- propriétaires fictifs
const ORGS = [
  { id: 'o-bailleur-exemple', nom: 'Bailleur Exemple', type: 'entreprise', siret: null },
  { id: 'o-proprietaire-exemple', nom: 'Propriétaire Exemple', type: 'proprietaire', siret: null },
];
const orgBatiment = (id) => (id === 'b-portlouis' ? 'o-proprietaire-exemple' : 'o-bailleur-exemple');
const orgLogement = { 'l-mou-21': 'o-proprietaire-exemple' };     // copropriété : un logement à un autre propriétaire
const brouillons = new Set(['l-hort-e41']);                        // exemple de logement non publié
const occupationForcee = { 'l-henne': 'disponible' };              // le triplex (vrai scan) visible des utilisateurs

// ---------------------------------------------------------------- fichiers
const MIME = { '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.pdf': 'application/pdf' };
const NATURE = { photos: 'photo', scans: 'scan', docs: 'document', apercus: 'apercu' };
const fichiers = new Map(); // chemin relatif (fichiers/…) → ligne
function fichier(rel) {
  rel = rel.replace(/^media\//, 'fichiers/');
  if (!fichiers.has(rel)) {
    const p = join(DI, rel);
    if (!existsSync(p)) throw new Error(`Fichier introuvable : ${rel}`);
    const dossier = rel.split('/')[1];
    fichiers.set(rel, {
      id: `f-ex-${rel.replace(/^fichiers\//, '').replace(/\.[^.]+$/, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`,
      cle: `exemples/${rel.replace(/^fichiers\//, '')}`, chemin: p, nom: basename(p),
      type_mime: MIME[extname(p).toLowerCase()] || 'application/octet-stream', taille: statSync(p).size, nature: NATURE[dossier],
    });
  }
  return `f:${fichiers.get(rel).id}`;
}

// ---------------------------------------------------------------- SQL
const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const sql = ['PRAGMA defer_foreign_keys = true;'];
const idsB = d.batiments.map((b) => b.id), idsL = d.logements.map((l) => l.id);
sql.push(`DELETE FROM logements WHERE id IN (${idsL.map(q).join(',')});`);
sql.push(`DELETE FROM batiments WHERE id IN (${idsB.map(q).join(',')});`);
sql.push(`DELETE FROM fichiers WHERE id LIKE 'f-ex-%';`);
for (const o of ORGS) sql.push(`INSERT OR REPLACE INTO organisations (id, nom, type, siret) VALUES (${q(o.id)}, ${q(o.nom)}, ${q(o.type)}, ${q(o.siret)});`);

for (const b of d.batiments) {
  const o = { ...b };
  delete o.id;
  o.photos = (o.photos || []).map((p) => ({ ...p, src: fichier(p.src) }));
  sql.push(`INSERT INTO batiments (id, organisation_id, donnees, maj_le) VALUES (${q(b.id)}, ${q(orgBatiment(b.id))}, ${q(JSON.stringify(o))}, ${q(b.majLe || null)});`);
}
for (const l of d.logements) {
  const o = { ...l };
  delete o.id; delete o.batimentId;
  o.occupation = occupationForcee[l.id] || l.occupation || null;
  o.photos = (o.photos || []).map((p) => ({ ...p, src: fichier(p.src) }));
  o.documents = (o.documents || []).map((x) => ({ ...x, src: fichier(x.src) }));
  if (o.scan && o.scan.src) {
    o.scan = { ...o.scan, src: fichier(o.scan.src) };
    const ap = [];
    const ens = `fichiers/apercus/${l.id}-ensemble.jpg`;
    if (existsSync(join(DI, ens))) ap.push({ vue: 'ensemble', src: fichier(ens) });
    for (let k = 0; existsSync(join(DI, `fichiers/apercus/${l.id}-coupe-${k}.jpg`)); k++) ap.push({ vue: 'coupe', niveau: k, src: fichier(`fichiers/apercus/${l.id}-coupe-${k}.jpg`) });
    o.scan.apercus = ap;
  }
  sql.push(`INSERT INTO logements (id, batiment_id, organisation_id, publie, occupation, donnees, maj_le) VALUES (${q(l.id)}, ${q(l.batimentId)}, ${q(orgLogement[l.id] || null)}, ${brouillons.has(l.id) ? 0 : 1}, ${q(o.occupation)}, ${q(JSON.stringify(o))}, ${q(l.majLe || null)});`);
}
for (const f of fichiers.values()) sql.push(`INSERT INTO fichiers (id, cle, nom, type_mime, taille, nature, cree_par) VALUES (${q(f.id)}, ${q(f.cle)}, ${q(f.nom)}, ${q(f.type_mime)}, ${f.taille}, ${q(f.nature)}, 'import');`);
sql.push(`INSERT INTO journal (action, cible_type, detail) VALUES ('import_exemples', 'base', ${q(`${idsB.length} bâtiments, ${idsL.length} logements, ${fichiers.size} fichiers`)});`);

const tmp = join(RACINE, '.wrangler', 'tmp');
mkdirSync(tmp, { recursive: true });
const fSql = join(tmp, 'import-exemples.sql');
writeFileSync(fSql, sql.join('\n') + '\n');

// ---------------------------------------------------------------- exécution
const wrangler = (args) => execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['wrangler', ...args], { cwd: RACINE, stdio: 'pipe', shell: process.platform === 'win32' }).toString();
console.log(`Base (${cible}) : ${d.batiments.length} bâtiments, ${d.logements.length} logements…`);
wrangler(['d1', 'execute', BASE, cible, '--file=.wrangler/tmp/import-exemples.sql', '--yes']); // chemins relatifs : le dossier du projet contient des espaces
console.log(`Stockage (${cible}) : ${fichiers.size} fichiers…`);
for (const f of fichiers.values()) {
  wrangler(['kv', 'key', 'put', f.cle, `--path=${relative(RACINE, f.chemin).split('\\').join('/')}`, '--binding=FICHIERS', cible]);
  process.stdout.write('.');
}
console.log('\nImport terminé.');
