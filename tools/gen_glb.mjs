// =============================================================================
// Génère les « scans » d'exemple (modèles simples) au format GLB, sans dépendance.
//   node tools/gen_glb.mjs
// Sorties : site/media/scans/*.glb et site/media/docs/plan-*.svg : à déplacer dans donnees-initiales/fichiers/ puis importer (tools/importer_exemples.mjs)
// Repère glTF : Y vers le haut, unités en mètres.
// =============================================================================
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'site', 'media');
const OUT_SCANS = join(ROOT, 'scans');
const OUT_DOCS = join(ROOT, 'docs');
mkdirSync(OUT_SCANS, { recursive: true });
mkdirSync(OUT_DOCS, { recursive: true });

// ---------------------------------------------------------------- géométrie
// Hexaèdre défini par 8 sommets p[i][j][k] (i: x, j: y, k: z ; 0 = min, 1 = max).
// Faces dans l'ordre anti-horaire vues de l'extérieur.
const FACES = [
  [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
  [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
  [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
  [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
  [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

class Scene {
  constructor(name) { this.name = name; this.mats = new Map(); this.plan = []; }
  mat(key, hex, opts = {}) { this.mats.set(key, { hex, ...opts, pos: [], nrm: [], idx: [] }); }
  // Ajoute un hexaèdre (8 coins) au matériau.
  hexa(key, P) {
    const m = this.mats.get(key);
    for (const face of FACES) {
      const c = face.map(([i, j, k]) => P[i][j][k]);
      const n = norm(cross(sub(c[1], c[0]), sub(c[2], c[0])));
      const base = m.pos.length / 3;
      for (const v of c) { m.pos.push(...v); m.nrm.push(...n); }
      m.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  // Boîte alignée sur les axes.
  box(key, x0, y0, z0, x1, y1, z1, planInfo = true) {
    [x0, x1] = [Math.min(x0, x1), Math.max(x0, x1)];
    [y0, y1] = [Math.min(y0, y1), Math.max(y0, y1)];
    [z0, z1] = [Math.min(z0, z1), Math.max(z0, z1)];
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return;
    const X = [x0, x1], Y = [y0, y1], Z = [z0, z1];
    const P = [0, 1].map((i) => [0, 1].map((j) => [0, 1].map((k) => [X[i], Y[j], Z[k]])));
    this.hexa(key, P);
    if (planInfo) this.plan.push({ key, x0, z0, x1, z1, y0, y1 });
  }
  // Dalle inclinée (rampe, main courante) : de (xa,ya) à (xb,yb) le long de x, épaisseur t.
  slopeX(key, xa, xb, ya, yb, z0, z1, t) {
    const P = [0, 1].map((i) => [0, 1].map((j) => [0, 1].map((k) => {
      const x = i ? xb : xa, y = (i ? yb : ya) - (j ? 0 : t);
      return [x, y, k ? z1 : z0];
    })));
    this.hexa(key, P);
    this.plan.push({ key, x0: Math.min(xa, xb), z0, x1: Math.max(xa, xb), z1, y0: Math.min(ya, yb) - t, y1: Math.max(ya, yb) });
  }
  slopeZ(key, za, zb, ya, yb, x0, x1, t) {
    const P = [0, 1].map((i) => [0, 1].map((j) => [0, 1].map((k) => {
      const z = k ? zb : za, y = (k ? yb : ya) - (j ? 0 : t);
      return [i ? x1 : x0, y, z];
    })));
    this.hexa(key, P);
    this.plan.push({ key, x0, z0: Math.min(za, zb), x1, z1: Math.max(za, zb), y0: Math.min(ya, yb) - t, y1: Math.max(ya, yb) });
  }
  // Cylindre vertical (aire de rotation, poteau…)
  cyl(key, cx, cz, r, y0, y1, seg = 40) {
    const m = this.mats.get(key);
    const ring = (y) => Array.from({ length: seg }, (_, s) => {
      const a = (s / seg) * Math.PI * 2;
      return [cx + r * Math.cos(a), y, cz + r * Math.sin(a)];
    });
    const top = ring(y1), bot = ring(y0);
    // côtés
    for (let s = 0; s < seg; s++) {
      const s2 = (s + 1) % seg;
      const a = (((s + 0.5) / seg) * Math.PI * 2);
      const n = [Math.cos(a), 0, Math.sin(a)];
      const base = m.pos.length / 3;
      for (const v of [bot[s], top[s], top[s2], bot[s2]]) { m.pos.push(...v); m.nrm.push(...n); }
      m.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    // couvercles
    for (const [pts, y, n, flip] of [[top, y1, [0, 1, 0], false], [bot, y0, [0, -1, 0], true]]) {
      const c = m.pos.length / 3;
      m.pos.push(cx, y, cz); m.nrm.push(...n);
      for (const v of pts) { m.pos.push(...v); m.nrm.push(...n); }
      for (let s = 0; s < seg; s++) {
        const a = c + 1 + s, b = c + 1 + ((s + 1) % seg);
        if (flip) m.idx.push(c, b, a); else m.idx.push(c, a, b);
      }
    }
    this.plan.push({ key, circle: true, cx, cz, r, y0, y1 });
  }
  // Mur le long de X (z = c) ou de Z (x = c), avec ouvertures {at, w, y0, y1}
  wall(key, axis, a0, a1, c, { t = 0.2, h = 2.5, y = 0, open = [], glass = null } = {}) {
    const seg = (s0, s1, yy0, yy1) => {
      if (s1 - s0 < 1e-3 || yy1 - yy0 < 1e-3) return;
      if (axis === 'x') this.box(key, s0, y + yy0, c - t / 2, s1, y + yy1, c + t / 2);
      else this.box(key, c - t / 2, y + yy0, s0, c + t / 2, y + yy1, s1);
    };
    const ops = open.map((o) => ({ s0: a0 + o.at, s1: a0 + o.at + o.w, y0: o.y0 ?? 0, y1: o.y1 ?? 2.15, win: o.y0 > 0 || o.glass }))
      .sort((p, q) => p.s0 - q.s0);
    let cur = a0;
    for (const o of ops) {
      seg(cur, o.s0, 0, h);
      seg(o.s0, o.s1, 0, o.y0);
      seg(o.s0, o.s1, o.y1, h);
      if (o.win && glass) {
        if (axis === 'x') this.box(glass, o.s0, y + o.y0, c - 0.02, o.s1, y + o.y1, c + 0.02, false);
        else this.box(glass, c - 0.02, y + o.y0, o.s0, c + 0.02, y + o.y1, o.s1, false);
      }
      cur = o.s1;
    }
    seg(cur, a1, 0, h);
  }
}

// ---------------------------------------------------------------- export GLB
const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function hexToLin(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => +srgbToLin(v / 255).toFixed(4));
}

function toGLB(scene) {
  const json = {
    asset: { version: '2.0', generator: 'Carte PMR - tools/gen_glb.mjs (modèle d’exemple)' },
    scene: 0, scenes: [{ name: scene.name, nodes: [] }],
    nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [],
  };
  const chunks = [];
  let offset = 0;
  const pushView = (typed, target) => {
    const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const pad = (4 - (buf.length % 4)) % 4;
    json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, target });
    chunks.push(buf, Buffer.alloc(pad));
    offset += buf.length + pad;
    return json.bufferViews.length - 1;
  };
  for (const [key, m] of scene.mats) {
    if (!m.idx.length) continue;
    const pos = new Float32Array(m.pos), nrm = new Float32Array(m.nrm);
    const nv = pos.length / 3;
    const idx = nv > 65535 ? new Uint32Array(m.idx) : new Uint16Array(m.idx);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], pos[i + a]); max[a] = Math.max(max[a], pos[i + a]);
    }
    const vPos = pushView(pos, 34962), vNrm = pushView(nrm, 34962), vIdx = pushView(idx, 34963);
    json.accessors.push({ bufferView: vPos, componentType: 5126, count: nv, type: 'VEC3', min, max });
    json.accessors.push({ bufferView: vNrm, componentType: 5126, count: nv, type: 'VEC3' });
    json.accessors.push({ bufferView: vIdx, componentType: idx instanceof Uint32Array ? 5125 : 5123, count: idx.length, type: 'SCALAR' });
    const a = json.accessors.length;
    const mat = {
      name: key,
      pbrMetallicRoughness: { baseColorFactor: [...hexToLin(m.hex), m.alpha ?? 1], metallicFactor: 0, roughnessFactor: m.rough ?? 0.85 },
    };
    if (m.alpha != null && m.alpha < 1) { mat.alphaMode = 'BLEND'; mat.doubleSided = true; }
    json.materials.push(mat);
    json.meshes.push({ name: key, primitives: [{ attributes: { POSITION: a - 3, NORMAL: a - 2 }, indices: a - 1, material: json.materials.length - 1 }] });
    json.nodes.push({ name: key, mesh: json.meshes.length - 1 });
    json.scenes[0].nodes.push(json.nodes.length - 1);
  }
  const bin = Buffer.concat(chunks);
  json.buffers.push({ byteLength: bin.length });
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
  const ch = (len, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.writeUInt32LE(type, 4); return b; };
  return Buffer.concat([header, ch(js.length, 0x4e4f534a), js, ch(bin.length, 0x004e4942), bin]);
}

// ---------------------------------------------------------------- plan SVG (vue de dessus)
function toPlanSVG(scene, title, subtitle, { cutY = 1.5, yMin = -Infinity, yMax = Infinity } = {}) {
  const items = scene.plan.filter((p) => p.y0 < yMax && p.y1 > yMin);
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const p of items) {
    if (p.circle) { x0 = Math.min(x0, p.cx - p.r); x1 = Math.max(x1, p.cx + p.r); z0 = Math.min(z0, p.cz - p.r); z1 = Math.max(z1, p.cz + p.r); }
    else { x0 = Math.min(x0, p.x0); x1 = Math.max(x1, p.x1); z0 = Math.min(z0, p.z0); z1 = Math.max(z1, p.z1); }
  }
  const S = 60, M = 70, W = (x1 - x0) * S + M * 2, H = (z1 - z0) * S + M * 2 + 40;
  const X = (x) => ((x - x0) * S + M).toFixed(1), Z = (z) => ((z - z0) * S + M + 40).toFixed(1);
  const col = (k) => scene.mats.get(k)?.plan ?? '#ddd';
  const sorted = items.slice().sort((a, b) => (a.y1 - b.y1));
  let body = '';
  for (const p of sorted) {
    const isWall = !p.circle && scene.mats.get(p.key)?.wall && p.y1 - p.y0 >= cutY;
    const fill = isWall ? '#2b2f36' : col(p.key);
    const stroke = isWall ? '#2b2f36' : '#8a909a';
    if (p.circle) body += `<circle cx="${X(p.cx)}" cy="${Z(p.cz)}" r="${(p.r * S).toFixed(1)}" fill="${fill}" fill-opacity=".55" stroke="#1f6feb" stroke-dasharray="6 4"/>`;
    else body += `<rect x="${X(p.x0)}" y="${Z(p.z0)}" width="${((p.x1 - p.x0) * S).toFixed(1)}" height="${((p.z1 - p.z0) * S).toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="${isWall ? 0 : 0.8}"/>`;
  }
  const fmt = (v) => v.toFixed(2).replace('.', ',');
  const dim = `<g font-size="13" fill="#5b6270" text-anchor="middle">
    <line x1="${X(x0)}" y1="${+Z(z1) + 26}" x2="${X(x1)}" y2="${+Z(z1) + 26}" stroke="#5b6270"/>
    <text x="${(+X(x0) + +X(x1)) / 2}" y="${+Z(z1) + 44}">${fmt(x1 - x0)} m</text>
    <line x1="${+X(x1) + 26}" y1="${Z(z0)}" x2="${+X(x1) + 26}" y2="${Z(z1)}" stroke="#5b6270"/>
    <text x="${+X(x1) + 44}" y="${(+Z(z0) + +Z(z1)) / 2}" transform="rotate(90 ${+X(x1) + 44} ${(+Z(z0) + +Z(z1)) / 2})">${fmt(z1 - z0)} m</text></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" font-family="Segoe UI, system-ui, sans-serif">
<rect width="100%" height="100%" fill="#ffffff"/>
<text x="${M}" y="34" font-size="20" font-weight="600" fill="#1b1f24">${title}</text>
<text x="${M}" y="56" font-size="13" fill="#5b6270">${subtitle}</text>
${body}${dim}
<text x="${W - M}" y="${H - 14}" font-size="11" fill="#9aa0aa" text-anchor="end">Plan généré à partir du modèle d’exemple – données fictives</text>
</svg>`;
}

// ---------------------------------------------------------------- matériaux communs
function baseMats(s) {
  s.mat('murs', '#ebe8e2', { wall: true, rough: 0.95 });
  s.mat('cloisons', '#f4f2ee', { wall: true, rough: 0.95 });
  s.mat('sol', '#c9b597', { plan: '#efe6d8' });
  s.mat('dalle', '#a9adb3', { plan: '#e3e5e8' });
  s.mat('carrelage', '#9fb7c4', { plan: '#d6e4ec' });
  s.mat('vitrage', '#9ccbe8', { alpha: 0.35, rough: 0.1 });
  s.mat('menuiseries', '#6b7280', { plan: '#9aa0aa' });
  s.mat('mobilier', '#d7cbb8', { plan: '#e7dfd2' });
  s.mat('mobilier2', '#8aa1b1', { plan: '#c9d5de' });
  s.mat('textile', '#b9c7d6', { plan: '#dde5ee' });
  s.mat('sanitaire', '#f7f7f5', { plan: '#ffffff', rough: 0.3 });
  s.mat('pmr', '#1f6feb', { plan: '#cfe0fb', alpha: 0.35 });
  s.mat('barre', '#c2570c', { plan: '#c2570c', rough: 0.4 });
  s.mat('exterieur', '#b7c9a8', { plan: '#e6eedf' });
  s.mat('enrobe', '#9a9a96', { plan: '#d8d8d4' });
}

// T3 de plain-pied adapté (≈ 68 m²), origine coin nord-ouest, décalage (ox, oy, oz)
function t3(s, ox = 0, oy = 0, oz = 0) {
  const L = 10, P = 7.5, H = 2.5;
  const B = (k, a, b, c, d, e, f, pl) => s.box(k, ox + a, oy + b, oz + c, ox + d, oy + e, oz + f, pl);
  // sols
  B('sol', 0, -0.02, 0, L, 0, P);
  B('carrelage', 6.1, 0, 4.3, L - 0.1, 0.006, P - 0.1);
  B('pmr', 8.5, 0.006, 6.0, 9.8, 0.012, 7.3); // douche à l'italienne
  // murs extérieurs
  const W = (axis, a0, a1, c, o) => s.wall('murs', axis, (axis === 'x' ? ox : oz) + a0, (axis === 'x' ? ox : oz) + a1, (axis === 'x' ? oz : ox) + c, { h: H, y: oy, glass: 'vitrage', ...o });
  W('x', -0.1, L + 0.1, 0, { open: [{ at: 1.1, w: 1.2, y0: 0.95, y1: 2.15 }, { at: 3.9, w: 1.6, y0: 0.95, y1: 2.15 }, { at: 7.2, w: 1.4, y0: 0.95, y1: 2.15 }] });
  W('x', -0.1, L + 0.1, P, { open: [{ at: 1.1, w: 1.0 }, { at: 3.1, w: 2.0, glass: true }, { at: 8.6, w: 0.8, y0: 1.5, y1: 2.15 }] });
  W('z', 0, P, 0, {});
  W('z', 0, P, L, { open: [{ at: 1.2, w: 1.5, y0: 0.95, y1: 2.15 }] });
  // cloisons (portes de 0,90 m)
  const C = (axis, a0, a1, c, open) => s.wall('cloisons', axis, (axis === 'x' ? ox : oz) + a0, (axis === 'x' ? ox : oz) + a1, (axis === 'x' ? oz : ox) + c, { t: 0.08, h: H, y: oy, open });
  C('z', 0.1, P - 0.1, 6, [{ at: 2.6, w: 0.93 }, { at: 5.0, w: 0.93 }]);
  C('x', 6, L - 0.1, 4.2, []);
  // séjour / cuisine
  B('mobilier', 0.15, 0, 0.15, 3.4, 0.8, 0.75); // plan de travail abaissé (0,80 m)
  B('mobilier2', 0.15, 0.8, 0.15, 3.4, 0.83, 0.75);
  B('mobilier', 2.4, 0.72, 2.9, 3.8, 0.76, 3.8); // table
  for (const [a, b] of [[2.5, 3.0], [3.6, 3.0], [2.5, 3.6], [3.6, 3.6]]) B('mobilier', a, 0, b, a + 0.06, 0.72, b + 0.06, false);
  B('textile', 0.4, 0, 5.9, 2.6, 0.45, 6.8); // canapé
  B('textile', 0.4, 0.45, 6.6, 2.6, 0.85, 6.8);
  B('mobilier2', 4.6, 0, 0.3, 5.8, 0.55, 0.7); // meuble TV
  s.cyl('pmr', ox + 3.1, oz + 5.0, 0.75, oy + 0.006, oy + 0.012); // aire de rotation Ø 1,50
  // chambre
  B('mobilier', 7.3, 0, 0.15, 9.3, 0.5, 2.25);
  B('textile', 7.35, 0.5, 0.25, 9.25, 0.62, 2.2);
  B('mobilier', 7.3, 0, 0.12, 9.3, 0.95, 0.22); // tête de lit
  B('mobilier2', 6.15, 0, 0.15, 6.75, 2.0, 1.6); // placard
  s.cyl('pmr', ox + 8.3, oz + 3.2, 0.75, oy + 0.006, oy + 0.012);
  // salle d'eau
  B('sanitaire', 6.3, 0.78, 6.85, 7.1, 0.86, 7.35); // lavabo (vide en dessous)
  B('sanitaire', 9.25, 0, 4.35, 9.85, 0.46, 5.05); // WC
  B('sanitaire', 9.6, 0.46, 4.35, 9.85, 0.85, 5.05);
  B('barre', 9.0, 0.78, 4.33, 9.9, 0.82, 4.37); // barre d'appui
  B('barre', 9.88, 0.9, 6.1, 9.92, 0.94, 7.2); // barre douche
  B('sanitaire', 9.4, 0.45, 6.1, 9.85, 0.5, 6.6); // siège de douche relevable
  s.cyl('pmr', ox + 7.7, oz + 5.7, 0.75, oy + 0.012, oy + 0.018);
}

// ---------------------------------------------------------------- 1. T3 RDC (immeuble)
{
  const s = new Scene('T3 adapté R+1 – Résidence Les Hortensias');
  baseMats(s);
  t3(s);
  // palier commun et seuil plat
  s.box('dalle', -0.1, -0.2, -0.1, 10.1, -0.02, 7.6);
  s.box('enrobe', 0.5, -0.02, 7.6, 3.5, 0, 9.5);
  writeFileSync(join(OUT_SCANS, 'hortensias-b11.glb'), toGLB(s));
  writeFileSync(join(OUT_DOCS, 'plan-hortensias-b11.svg'), toPlanSVG(s, 'Plan – Logement B11 (R+1)', 'Résidence Les Hortensias · T3 adapté · ≈ 68 m²'));
}

// ---------------------------------------------------------------- 2. Maison plain-pied avec rampe
{
  const s = new Scene('Maison plain-pied avec rampe – Lanester');
  baseMats(s);
  const h0 = 0.35; // plancher surélevé
  s.box('exterieur', -3, -0.05, -3, 16, 0, 13);
  s.box('dalle', -0.1, 0, -0.1, 10.1, h0 - 0.02, 7.6);
  t3(s, 0, h0, 0);
  // palier devant la porte (1,50 × 1,50) puis rampe à 5 % sur 7 m, garde-corps
  s.box('enrobe', 0.7, 0, 7.6, 2.4, h0, 9.2);
  s.slopeX('enrobe', 2.4, 9.4, h0, 0.0, 7.75, 9.15, h0);
  for (let x = 2.4; x <= 9.41; x += 1.4) {
    const y = h0 - ((x - 2.4) / 7) * h0;
    s.box('menuiseries', x - 0.03, y, 9.12, x + 0.03, y + 0.9, 9.18, false);
  }
  s.slopeX('barre', 2.4, 9.4, h0 + 0.9, 0.9, 9.12, 9.18, 0.05);
  s.slopeX('barre', 2.4, 9.4, h0 + 0.75, 0.75, 7.72, 7.76, 0.04);
  s.box('enrobe', 9.4, -0.01, 7.75, 14, 0.01, 9.15); // cheminement jusqu'au portail
  s.box('enrobe', 11, -0.01, 9.15, 14, 0.01, 12.5); // place de stationnement adaptée (3,30 m)
  s.box('pmr', 11.1, 0.01, 9.3, 13.9, 0.02, 12.4);
  writeFileSync(join(OUT_SCANS, 'lanester-maison.glb'), toGLB(s));
  writeFileSync(join(OUT_DOCS, 'plan-lanester-maison.svg'), toPlanSVG(s, 'Plan – Maison plain-pied', '17 Rue Jean Jaurès, Lanester · rampe 5 % · place adaptée', { yMin: -0.1 }));
}

// ---------------------------------------------------------------- 3. Triplex (provisoire)
// Modèle provisoire : sera remplacé par l'export réel du triplex (SketchUp → GLB).
{
  const s = new Scene('Triplex – maison de ville (modèle provisoire)');
  baseMats(s);
  s.mat('escalier', '#b59a78', { plan: '#e2d3bf' });
  const L = 6, P = 9, HN = 2.7, levels = 3;
  s.box('exterieur', -2, -0.05, -2, L + 2, 0, P + 3);
  for (let n = 0; n < levels; n++) {
    const y = n * HN;
    // dalle avec trémie d'escalier (x 4.9..5.9, z 2..6.5) sauf au RDC
    if (n === 0) s.box('sol', 0, y - 0.02, 0, L, y, P);
    else {
      s.box('dalle', 0, y - 0.2, 0, 4.85, y, P);
      s.box('dalle', 4.85, y - 0.2, 0, L, y, 2.0);
      s.box('dalle', 4.85, y - 0.2, 6.6, L, y, P);
      s.box('sol', 0, y, 0, 4.85, y + 0.01, P);
    }
    const W = (axis, a0, a1, c, open) => s.wall('murs', axis, a0, a1, c, { h: HN - 0.2, y, glass: 'vitrage', open });
    W('x', -0.1, L + 0.1, 0, n === 0 ? [{ at: 0.9, w: 1.0 }, { at: 3.0, w: 1.6, y0: 0.95, y1: 2.15 }] : [{ at: 1.0, w: 1.4, y0: 0.95, y1: 2.15 }, { at: 3.4, w: 1.4, y0: 0.95, y1: 2.15 }]);
    W('x', -0.1, L + 0.1, P, n === 0 ? [{ at: 1.0, w: 2.2, glass: true }] : [{ at: 1.2, w: 1.4, y0: 0.95, y1: 2.15 }]);
    W('z', 0, P, 0, []);
    W('z', 0, P, L, []);
    const C = (axis, a0, a1, c, open) => s.wall('cloisons', axis, a0, a1, c, { t: 0.08, h: HN - 0.2, y, open });
    C('z', 0.1, P - 0.1, 4.8, n === 0 ? [{ at: 6.6, w: 0.9 }] : [{ at: 0.4, w: 0.9 }, { at: 6.7, w: 0.9 }]);
    if (n === 1) C('x', 0.1, 4.8, 4.5, [{ at: 3.5, w: 0.9 }]);
    if (n === 2) C('x', 0.1, 4.8, 5.5, [{ at: 3.5, w: 0.9 }]);
    // mobilier simple
    if (n === 0) {
      s.box('mobilier', 0.15, y, 0.15, 2.8, y + 0.9, 0.75);
      s.box('textile', 0.4, y, 6.8, 2.6, y + 0.45, 7.7);
      s.box('mobilier', 1.6, y + 0.72, 3.4, 3.0, y + 0.76, 4.4);
    } else {
      s.box('mobilier', 0.6, y, 0.4, 2.6, y + 0.5, 2.4);
      s.box('textile', 0.65, y + 0.5, 0.5, 2.55, y + 0.62, 2.35);
      if (n === 2) { s.box('sanitaire', 0.3, y, 7.2, 2.0, y + 0.55, 8.8); s.box('sanitaire', 3.6, y + 0.78, 8.4, 4.5, y + 0.86, 8.85); }
      else s.box('mobilier', 0.6, y, 6.4, 2.6, y + 0.5, 8.4);
    }
    // escalier droit (rive est) vers le niveau supérieur + rail de monte-escalier (projet)
    if (n < levels - 1) {
      const steps = 16, rise = HN / steps, run = 0.28;
      for (let i = 0; i < steps; i++) s.box('escalier', 4.95, y + i * rise, 6.5 - (i + 1) * run, 5.85, y + (i + 1) * rise, 6.5 - i * run, i === 0);
      s.slopeZ('barre', 6.5, 6.5 - steps * run, y + 0.75, y + HN + 0.75, 5.82, 5.88, 0.06);
    }
  }
  s.box('dalle', -0.1, levels * HN - 0.2, -0.1, L + 0.1, levels * HN, P + 0.1, false); // toiture-terrasse (masquable par la coupe)
  writeFileSync(join(OUT_SCANS, 'hennebont-triplex.glb'), toGLB(s));
  writeFileSync(join(OUT_DOCS, 'plan-hennebont-rdc.svg'), toPlanSVG(s, 'Plan – Triplex, rez-de-chaussée', '9 Rue Trottier, Hennebont · modèle provisoire', { yMin: -0.1, yMax: 2.4 }));
}

console.log('GLB et plans générés dans', ROOT);
