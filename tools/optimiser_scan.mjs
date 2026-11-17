// =============================================================================
// Optimise un scan GLB exporté de SketchUp pour le web (et pour Cloudflare, ≤ 25 Mo par fichier).
//
//   cd tools && npm install          (une seule fois)
//   node optimiser_scan.mjs "<entrée.glb>" "<sortie.glb>" [--texture 1024] [--ratio 0.5] [--erreur 0.0005] [--garder-noms]
//
// Étapes : matériaux spéculaire/brillance → métal/rugosité (three.js ne lit plus l'ancien format),
// fusion des sommets, simplification du maillage, textures redimensionnées en WebP,
// compression meshopt, et noms internes effacés (ils contiennent souvent l'adresse du logement).
// =============================================================================
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP, KHRMaterialsPBRSpecularGlossiness, KHRMaterialsUnlit } from '@gltf-transform/extensions';
import { dedup, flatten, join, weld, simplify, prune, resample, metalRough, meshopt, draco } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import { statSync } from 'node:fs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const [entree, sortie] = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1] || '').match(/^--(texture|ratio|erreur|compression)$/));
if (!entree || !sortie) {
  console.log('Usage : node optimiser_scan.mjs <entrée.glb> <sortie.glb> [--texture 1024] [--compression draco|meshopt|aucune] [--ratio 0.5] [--erreur 0.0005] [--garder-noms]');
  process.exit(1);
}
const TEX = +opt('--texture', 1024), RATIO = +opt('--ratio', 0.5), ERREUR = +opt('--erreur', 0.0005);
const COMPRESSION = opt('--compression', 'draco');
const garderNoms = args.includes('--garder-noms');

await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder,
  'meshopt.decoder': MeshoptDecoder,
  'draco3d.encoder': await draco3d.createEncoderModule(),
  'draco3d.decoder': await draco3d.createDecoderModule(),
});

const t0 = Date.now();
const mo = (o) => `${(o / 1048576).toFixed(1)} Mo`;
const triangles = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())
  .reduce((n, p) => n + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0);

console.log(`Lecture de ${entree} (${mo(statSync(entree).size)})…`);
const doc = await io.read(entree);
const tri0 = triangles(doc);

// 1. Matériaux
if (doc.getRoot().listExtensionsUsed().some((e) => e instanceof KHRMaterialsPBRSpecularGlossiness)) {
  console.log('Conversion des matériaux spéculaire/brillance → métal/rugosité');
  await doc.transform(metalRough());
}

// 2. Noms internes (anonymisation)
if (!garderNoms) {
  const root = doc.getRoot();
  [...root.listNodes(), ...root.listMeshes(), ...root.listMaterials(), ...root.listTextures(), ...root.listScenes(), ...root.listAccessors(), ...root.listBuffers()]
    .forEach((p) => { p.setName(''); p.setExtras({}); });
  root.listTextures().forEach((t) => t.setURI(''));
  root.getAsset().generator = 'Carte PMR - tools/optimiser_scan.mjs';
  delete root.getAsset().copyright;
  root.getAsset().extras = {};
}

// 3. Surfaces photo-texturées du scan : rendu « sans éclairage » (la lumière est déjà dans les photos),
//    donc normales inutiles ; coordonnées de texture ramenées dans [0, 1] pour pouvoir les quantifier.
const unlit = doc.createExtension(KHRMaterialsUnlit);
let nUnlit = 0;
for (const m of doc.getRoot().listMaterials()) {
  if (!m.getBaseColorTexture()) continue;
  m.setExtension('KHR_materials_unlit', unlit.createUnlit());
  m.setMetallicFactor(0).setRoughnessFactor(1);
  nUnlit++;
}
for (const p of doc.getRoot().listMeshes().flatMap((me) => me.listPrimitives())) {
  if (!p.getMaterial()?.getBaseColorTexture()) continue;
  p.setAttribute('NORMAL', null);
  const uv = p.getAttribute('TEXCOORD_0');
  if (uv) {
    const a = uv.getArray().slice();
    let hors = 0;
    for (let i = 0; i < a.length; i++) if (a[i] < -0.05 || a[i] > 1.05) hors++;
    if (!hors) { for (let i = 0; i < a.length; i++) a[i] = Math.min(1, Math.max(0, a[i])); uv.setArray(a); }
  }
}
if (!nUnlit) unlit.dispose();
console.log(`${nUnlit} matériaux photo passés sans éclairage`);

// 4. Géométrie
console.log('Fusion, simplification…');
await doc.transform(dedup(), flatten(), join(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: RATIO, error: ERREUR }), resample(), prune());

// 5. Textures → WebP (une par une)
console.log(`Textures → WebP ${TEX} px…`);
let ok = 0, ko = 0;
for (const tex of doc.getRoot().listTextures()) {
  const vue = tex.getImage();
  if (!vue) continue;
  const img = Buffer.from(vue); // copie : sharp lit mal une vue décalée dans un grand tampon
  const conv = (s) => s.resize(TEX, TEX, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 80, effort: 4 }).toBuffer();
  try {
    tex.setImage(await conv(sharp(img, { failOn: 'none' }))).setMimeType('image/webp');
    ok++;
  } catch {
    try { // repli : décodage brut en RGBA puis réencodage
      const { data, info } = await sharp(img, { failOn: 'none' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      tex.setImage(await conv(sharp(data, { raw: info }))).setMimeType('image/webp');
      ok++;
    } catch (e) { ko++; console.warn('  texture laissée telle quelle :', e.message); }
  }
}
if (ok) doc.createExtension(EXTTextureWebP).setRequired(true);
console.log(`  ${ok} converties, ${ko} inchangées`);

// 6. Compression du maillage : Draco (par défaut, meilleur sur les scans texturés) ou meshopt
if (COMPRESSION === 'meshopt') await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'high' }));
else if (COMPRESSION === 'draco') await doc.transform(draco({ quantizePosition: 14, quantizeTexcoord: 12, quantizeNormal: 10, encodeSpeed: 3, decodeSpeed: 5 }));
await io.write(sortie, doc);

const tri1 = triangles(doc);
console.log(`\nTerminé en ${Math.round((Date.now() - t0) / 1000)} s`);
console.log(`  triangles : ${Math.round(tri0).toLocaleString('fr-FR')} → ${Math.round(tri1).toLocaleString('fr-FR')}`);
console.log(`  taille    : ${mo(statSync(entree).size)} → ${mo(statSync(sortie).size)}`);
if (statSync(sortie).size > 25 * 1048576) console.log('  ⚠ Plus de 25 Mo : Cloudflare Pages refusera le fichier. Baisser --ratio ou --texture.');
