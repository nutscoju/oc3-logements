// =============================================================================
// Génère des illustrations SVG à la place des photos (aucune vraie photo).
//   node tools/gen_illustrations.mjs   →  site/media/photos/*.svg
// =============================================================================
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'site', 'media', 'photos');
mkdirSync(OUT, { recursive: true });

const W = 1200, H = 800;
const wrap = (body, sky = true) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Segoe UI, system-ui, sans-serif">
<defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfe2f6"/><stop offset="1" stop-color="#eef4fb"/></linearGradient>
  <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3f1ec"/><stop offset="1" stop-color="#e6e2da"/></linearGradient>
  <linearGradient id="glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a9cdea"/><stop offset="1" stop-color="#6f9fc6"/></linearGradient>
</defs>
<rect width="${W}" height="${H}" fill="${sky ? 'url(#sky)' : '#f2efe9'}"/>
${body}
<g transform="translate(24 54)"><rect x="0" y="-30" width="172" height="30" rx="15" fill="#1b1f24" fill-opacity=".55"/>
<text x="86" y="-10" font-size="15" fill="#fff" text-anchor="middle">Illustration fictive</text></g>
</svg>`;

const win = (x, y, w, h, f = '#7aa6cc') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${f}" stroke="#ffffff" stroke-width="5"/><line x1="${x + w / 2}" y1="${y}" x2="${x + w / 2}" y2="${y + h}" stroke="#fff" stroke-width="3"/>`;
const tree = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-7" y="-10" width="14" height="70" fill="#8a6a4a"/><circle cx="0" cy="-40" r="55" fill="#7fae7a"/><circle cx="-35" cy="-15" r="38" fill="#93bf8c"/><circle cx="35" cy="-12" r="40" fill="#6c9d68"/></g>`;
const ground = (y = 660) => `<rect y="${y}" width="${W}" height="${H - y}" fill="#c9d8bd"/><rect y="${y + 40}" width="${W}" height="${H - y - 40}" fill="#b9b9b4"/>`;
const pmrSign = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-28" y="-28" width="56" height="56" rx="8" fill="#1f6feb"/><circle cx="2" cy="-14" r="5" fill="#fff"/><path d="M-2 -6 L-2 8 L12 8 L16 20 M-2 2 L10 2" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M-8 -2 A14 14 0 1 0 10 18" stroke="#fff" stroke-width="4" fill="none"/></g>`;

// Façade d'immeuble : n niveaux au-dessus du RDC
function immeuble(levels, tint, opts = {}) {
  const fw = 760, lh = 92, x0 = (W - fw) / 2, top = 660 - (levels + 1) * lh - 30;
  let b = ground() + tree(150, 640, 1.1) + tree(1060, 650, 0.9);
  b += `<rect x="${x0}" y="${top}" width="${fw}" height="${660 - top}" fill="${tint}"/>`;
  b += `<rect x="${x0 - 12}" y="${top - 16}" width="${fw + 24}" height="22" fill="#7d838c"/>`;
  for (let l = 0; l <= levels; l++) {
    const y = 660 - (l + 1) * lh;
    if (l > 0) b += `<rect x="${x0}" y="${y + lh - 6}" width="${fw}" height="6" fill="#00000010"/>`;
    for (let i = 0; i < 6; i++) {
      const x = x0 + 40 + i * 120;
      if (l === 0 && (i === 2 || i === 3)) continue;
      b += win(x, y + 18, 64, 56);
      if (l > 0 && opts.balcony && i % 2 === 1) b += `<rect x="${x - 14}" y="${y + 70}" width="92" height="8" fill="#9aa0aa"/><rect x="${x - 14}" y="${y + 52}" width="92" height="20" fill="none" stroke="#9aa0aa" stroke-width="3"/>`;
    }
  }
  // hall d'entrée de plain-pied
  const ex = x0 + 270;
  b += `<rect x="${ex}" y="${660 - lh + 8}" width="220" height="${lh - 8}" fill="url(#glass)"/><rect x="${ex - 10}" y="${660 - lh}" width="240" height="10" fill="#5b6270"/>`;
  b += `<line x1="${ex + 110}" y1="${660 - lh + 8}" x2="${ex + 110}" y2="660" stroke="#fff" stroke-width="4"/>`;
  b += pmrSign(ex + 260, 660 - lh + 30, 0.7);
  b += `<rect x="${ex - 40}" y="660" width="300" height="40" fill="#d9d9d4"/>`;
  if (opts.name) b += `<text x="${ex + 110}" y="${660 - lh - 16}" font-size="22" font-weight="600" fill="#3b4048" text-anchor="middle">${opts.name}</text>`;
  return wrap(b);
}

function maisonPlainPied() {
  let b = ground(640) + tree(1040, 630, 1.2);
  b += `<rect x="260" y="400" width="600" height="250" fill="url(#wall)"/>`;
  b += `<path d="M230 410 L560 250 L890 410 Z" fill="#6b5b53"/>`;
  b += win(320, 470, 110, 100) + win(690, 470, 110, 100);
  b += `<rect x="500" y="455" width="90" height="185" rx="3" fill="#56708a"/><circle cx="575" cy="550" r="5" fill="#d9d9d4"/>`;
  // palier + rampe 5 % + garde-corps
  b += `<rect x="470" y="620" width="160" height="22" fill="#a7a7a2"/>`;
  b += `<path d="M630 620 L1000 655 L1000 662 L630 642 Z" fill="#a7a7a2"/>`;
  b += `<path d="M630 580 L1000 615" stroke="#c2570c" stroke-width="6" stroke-linecap="round"/>`;
  for (let i = 0; i <= 5; i++) { const x = 630 + i * 74, y = 620 + i * 7; b += `<line x1="${x}" y1="${y}" x2="${x}" y2="${y - 40}" stroke="#6b7280" stroke-width="5"/>`; }
  b += `<text x="815" y="700" font-size="22" fill="#3b4048" text-anchor="middle">rampe 5 %</text>`;
  b += pmrSign(990, 560, 0.8);
  return wrap(b);
}

function maisonVille() {
  let b = ground(660);
  b += `<rect x="150" y="200" width="300" height="460" fill="#d6cfc4"/><rect x="750" y="230" width="320" height="430" fill="#cfd6d8"/>`;
  b += `<rect x="450" y="150" width="300" height="510" fill="url(#wall)"/>`;
  b += `<path d="M435 160 L600 70 L765 160 Z" fill="#59606b"/>`;
  for (let l = 0; l < 3; l++) {
    const y = 520 - l * 150;
    if (l === 0) { b += `<rect x="490" y="${y}" width="90" height="140" fill="#7a4e3b"/>`; b += win(620, y + 10, 90, 90); }
    else { b += win(490, y + 20, 90, 100); b += win(620, y + 20, 90, 100); }
  }
  b += `<rect x="470" y="650" width="130" height="10" fill="#9aa0aa"/>`;
  b += `<text x="600" y="720" font-size="22" fill="#3b4048" text-anchor="middle">triplex : RDC, R+1, R+2</text>`;
  return wrap(b);
}

function maisonAncienne() {
  let b = ground(650) + tree(1080, 640, 1);
  b += `<rect x="240" y="360" width="700" height="290" fill="#cbbfae"/>`;
  for (let i = 0; i < 60; i++) {
    const x = 250 + ((i * 97) % 680), y = 370 + ((i * 53) % 270);
    b += `<rect x="${x}" y="${y}" width="${30 + (i % 3) * 10}" height="16" rx="4" fill="#b8aa96" fill-opacity=".7"/>`;
  }
  b += `<path d="M215 370 L590 210 L965 370 Z" fill="#4f5866"/>`;
  b += `<rect x="540" y="270" width="100" height="70" fill="#4f5866"/>` + win(555, 280, 70, 55);
  b += win(310, 440, 100, 110) + win(770, 440, 100, 110);
  b += `<rect x="530" y="470" width="110" height="180" fill="#3f6b5a"/>`;
  b += `<rect x="510" y="650" width="150" height="16" fill="#9a958c"/><rect x="520" y="634" width="130" height="16" fill="#a8a39a"/>`;
  b += `<text x="585" y="720" font-size="22" fill="#3b4048" text-anchor="middle">2 marches à l’entrée</text>`;
  return wrap(b);
}

function salleEau() {
  let b = `<rect width="${W}" height="560" fill="#eef1f3"/><rect y="560" width="${W}" height="240" fill="#cfd8de"/>`;
  for (let x = 0; x < W; x += 60) b += `<line x1="${x}" y1="0" x2="${x}" y2="560" stroke="#dfe5ea"/>`;
  for (let y = 0; y < 560; y += 60) b += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="#dfe5ea"/>`;
  // douche à l'italienne
  b += `<path d="M640 560 L1120 560 L1180 760 L600 760 Z" fill="#9fb7c4"/><rect x="860" y="640" width="70" height="10" rx="5" fill="#6b7f8c"/>`;
  b += `<rect x="1080" y="250" width="12" height="230" rx="6" fill="#c2570c"/><rect x="990" y="370" width="100" height="12" rx="6" fill="#c2570c"/>`;
  b += `<rect x="900" y="160" width="10" height="200" fill="#9aa0aa"/><circle cx="905" cy="160" r="26" fill="#c7ced6"/>`;
  b += `<rect x="1000" y="420" width="90" height="16" rx="4" fill="#ffffff" stroke="#c7ced6"/>`;
  // lavabo suspendu avec vide dessous
  b += `<rect x="200" y="360" width="220" height="40" rx="10" fill="#ffffff" stroke="#c7ced6"/><rect x="270" y="250" width="80" height="100" rx="6" fill="#cfe3f3" stroke="#c7ced6"/>`;
  b += `<path d="M230 470 L400 470" stroke="#1f6feb" stroke-dasharray="10 8" stroke-width="3"/><text x="315" y="505" font-size="20" fill="#1f6feb" text-anchor="middle">vide sous lavabo</text>`;
  b += `<ellipse cx="460" cy="690" rx="190" ry="45" fill="none" stroke="#1f6feb" stroke-width="3" stroke-dasharray="10 8"/><text x="460" y="760" font-size="20" fill="#1f6feb" text-anchor="middle">aire de rotation Ø 1,50 m</text>`;
  return wrap(b, false);
}

function cuisine() {
  let b = `<rect width="${W}" height="520" fill="#f2efe9"/><rect y="520" width="${W}" height="280" fill="#d8c7ad"/>`;
  b += `<rect x="120" y="120" width="960" height="150" fill="#e4dccd"/>`;
  for (let i = 0; i < 6; i++) b += `<rect x="${130 + i * 158}" y="130" width="148" height="130" rx="4" fill="#ece6da" stroke="#d4cab8"/>`;
  b += `<rect x="120" y="420" width="960" height="26" fill="#8aa1b1"/><rect x="120" y="446" width="960" height="150" fill="#e4dccd"/>`;
  b += `<rect x="420" y="446" width="320" height="150" fill="#f2efe9"/><text x="580" y="530" font-size="20" fill="#5b6270" text-anchor="middle">espace libre sous évier</text>`;
  b += `<rect x="470" y="404" width="110" height="20" rx="5" fill="#c7ced6"/><rect x="800" y="408" width="160" height="12" rx="3" fill="#1b1f24"/>`;
  b += `<path d="M100 420 L100 380" stroke="#1f6feb" stroke-width="3"/><path d="M100 600 L100 640" stroke="#1f6feb" stroke-width="3"/>`;
  b += `<text x="60" y="520" font-size="20" fill="#1f6feb" text-anchor="middle" transform="rotate(-90 60 520)">0,80 m</text>`;
  return wrap(b, false);
}

function sejour() {
  let b = `<rect width="${W}" height="540" fill="#f4f2ee"/><rect y="540" width="${W}" height="260" fill="#cbb594"/>`;
  b += `<rect x="760" y="110" width="320" height="400" fill="url(#glass)" stroke="#fff" stroke-width="10"/><line x1="920" y1="110" x2="920" y2="510" stroke="#fff" stroke-width="6"/>`;
  b += `<rect x="140" y="400" width="420" height="120" rx="20" fill="#b9c7d6"/><rect x="140" y="340" width="420" height="80" rx="20" fill="#a9b8c9"/>`;
  b += `<rect x="260" y="590" width="300" height="20" rx="6" fill="#8a6a4a"/><rect x="280" y="610" width="14" height="70" fill="#8a6a4a"/><rect x="526" y="610" width="14" height="70" fill="#8a6a4a"/>`;
  b += `<text x="920" y="580" font-size="20" fill="#5b6270" text-anchor="middle">porte-fenêtre, seuil plat</text>`;
  return wrap(b, false);
}

function hall() {
  let b = `<rect width="${W}" height="560" fill="#eceae6"/><rect y="560" width="${W}" height="240" fill="#bfc3c7"/>`;
  b += `<rect x="460" y="140" width="280" height="420" fill="#c7ced6"/><rect x="470" y="150" width="128" height="410" fill="#aeb6c0"/><rect x="602" y="150" width="128" height="410" fill="#aeb6c0"/>`;
  b += `<rect x="770" y="300" width="40" height="80" rx="6" fill="#5b6270"/><circle cx="790" cy="325" r="8" fill="#fff"/><circle cx="790" cy="355" r="8" fill="#fff"/>`;
  b += `<text x="600" y="120" font-size="24" fill="#3b4048" text-anchor="middle">Ascenseur</text>` + pmrSign(380, 260, 0.9);
  b += `<rect x="120" y="380" width="220" height="12" rx="6" fill="#c2570c"/>`;
  return wrap(b, false);
}

function escalier() {
  let b = `<rect width="${W}" height="${H}" fill="#f2efe9"/>`;
  for (let i = 0; i < 12; i++) b += `<rect x="${260 + i * 50}" y="${700 - i * 46}" width="${700 - i * 50}" height="46" fill="${i % 2 ? '#c8ad8a' : '#b59a78'}"/>`;
  b += `<path d="M300 560 L900 120" stroke="#c2570c" stroke-width="10" stroke-linecap="round"/>`;
  b += `<rect x="330" y="470" width="90" height="70" rx="10" fill="#7c3aed" fill-opacity=".85"/>`;
  b += `<text x="760" y="640" font-size="22" fill="#3b4048" text-anchor="middle">projet : monte-escalier sur rail</text>`;
  return wrap(b, false);
}

const files = {
  'facade-hortensias.svg': immeuble(4, '#efe9df', { balcony: true, name: 'Résidence Les Hortensias' }),
  'facade-mouettes.svg': immeuble(3, '#e3ecef', { balcony: true, name: 'Résidence Les Mouettes' }),
  'facade-kerolay.svg': immeuble(2, '#f1e6dc', { name: 'Le Ty Glas' }),
  'maison-lanester.svg': maisonPlainPied(),
  'maison-hennebont.svg': maisonVille(),
  'maison-portlouis.svg': maisonAncienne(),
  'salle-eau.svg': salleEau(),
  'cuisine.svg': cuisine(),
  'sejour.svg': sejour(),
  'hall-ascenseur.svg': hall(),
  'escalier.svg': escalier(),
};
for (const [f, svg] of Object.entries(files)) writeFileSync(join(OUT, f), svg);
console.log(Object.keys(files).length, 'illustrations générées dans', OUT);
