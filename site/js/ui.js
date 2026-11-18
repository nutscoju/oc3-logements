// Petits utilitaires d'interface : échappement, icônes, pastilles, toasts, confirmation, visionneuse photo.
import { STATUT, STATUTS, OCCUPATION, compter } from './model.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function debounce(fn, ms = 200) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

// ---------------------------------------------------------------- icônes (traits, 24×24)
const P = {
  map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Zm0 0v14m6-12v14',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm9 16-4.3-4.3',
  filter: 'M4 5h16l-6 7.5V19l-4 1.5v-8L4 5Z',
  x: 'M6 6l12 12M18 6 6 18',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  down: 'M6 9l6 6 6-6',
  edit: 'M4 20h4L19 9l-4-4L4 16v4Zm9-13 4 4',
  trash: 'M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13',
  target: 'M12 3v3m0 12v3M3 12h3m12 0h3M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  building: 'M5 21V4h10v17M15 9h4v12M3 21h18M8 7h1m2 0h1M8 11h1m2 0h1M8 15h1m2 0h1',
  home: 'M4 11 12 4l8 7M6 9.5V20h12V9.5M10 20v-5h4v5',
  elevator: 'M5 3h14v18H5zM9.5 9 12 6.5 14.5 9M9.5 15l2.5 2.5 2.5-2.5',
  phone: 'M6 3h3l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3Z',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  file: 'M6 3h8l5 5v13H6V3Zm8 0v5h5',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  upload: 'M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 8.5h.01',
  cube: 'M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Zm0 0v0M4 7.5l8 4.5 8-4.5M12 12v9',
  max: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  min: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  reset: 'M4 4v6h6M4.5 15a8 8 0 1 0 1.9-8.4L4 10',
  ruler: 'M3 17 17 3l4 4L7 21l-4-4Zm4-4 2 2m1-5 2 2m1-5 2 2',
  cut: 'M3 12h18M7 8V4h10v4M7 16v4h10v-4',
  swap: 'M7 4 3 8l4 4M3 8h13M17 20l4-4-4-4M21 16H8',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9Z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 20.5c1.2-3.6 4.3-5.5 8-5.5s6.8 1.9 8 5.5',
  shield: 'M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6Z',
  key: 'M14.5 9.5a4.5 4.5 0 1 1-1.3-3.2M14 10l7 7v3h-3v-2h-2v-2h-2l-1.3-1.3',
  lock: 'M6.5 10.5h11v10h-11zM8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  trash: 'M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-6v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z',
  auto: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 0v18M12 7h4M12 11h5M12 15h4',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  locate: 'M12 2v3m0 14v3M2 12h3m14 0h3M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12Zm0 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
  check: 'M5 12.5 10 17 19 7',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 8v5m0-8h.01',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3 2',
  download: 'M12 4v12m-5-5 5 5 5-5M4 20h16',
  pin: 'M12 21s-7-6.5-7-12a7 7 0 1 1 14 0c0 5.5-7 12-7 12Zm0-14a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
  view3d: 'M3 8l9-5 9 5-9 5-9-5Zm0 0v8l9 5 9-5V8',
  sort: 'M8 4v16m0 0-3-3m3 3 3-3M16 20V4m0 0-3 3m3-3 3 3',
  up: 'M6 15l6-6 6 6',
  user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4 21a8 8 0 0 1 16 0',
  layers: 'M12 3 2 8l10 5 10-5-10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5',
  wheelchair: 'M11 4.5a1.5 1.5 0 1 0 0 .01M10 8v6h6l2 5M10 11h5M7.5 10.5A6 6 0 1 0 15 18',
  help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.4M12 17h.01',
};

/** Pictogrammes des catégories de commerces (dessinés en blanc sur pastille de couleur). */
export const GLYPHES_POI = {
  panier: 'M5 10h14l-1.6 9H6.6L5 10Zm3.5 0 3-5.5m4 5.5-3-5.5',
  croix: 'M12 6.5v11M6.5 12h11',
  bus: 'M7.5 5h9A1.5 1.5 0 0 1 18 6.5V16H6V6.5A1.5 1.5 0 0 1 7.5 5ZM6 11h12M8.5 19v-3m7 3v-3',
  colonnes: 'M4.5 9.5 12 5l7.5 4.5M7 10.5v6m3.3-6v6m3.4-6v6m3.3-6v6M5 18.5h14',
  couverts: 'M8 4.5V11a1.8 1.8 0 0 0 3.6 0V4.5M9.8 4.5V19.5M16 4.5c-1.7 1.2-2 4.6 0 6.5v8.5',
};
/** Pastille ronde de catégorie (HTML). */
export function pastillePoi(cat, size = 20) {
  return `<span class="poi-dot" style="background:${cat.color};width:${size}px;height:${size}px"><svg width="${Math.round(size * 0.65)}" height="${Math.round(size * 0.65)}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${GLYPHES_POI[cat.glyphe]}"/></svg></span>`;
}
export function icon(name, size = 18, sw = 1.8) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[name] || ''}"/></svg>`;
}

// ---------------------------------------------------------------- pastilles et anneaux
export function chip(statut, { small = false, court = false } = {}) {
  const s = STATUT[statut];
  if (!s) return '<span class="chip">—</span>';
  return `<span class="chip st-${s.id}${small ? ' sm' : ''}" title="${esc(s.label)}"><i></i>${esc(court ? s.court : s.label)}</span>`;
}

/** Pastille d'occupation (contour arrondi, pour ne pas la confondre avec les statuts PMR). Rien si non renseignée. */
export function tagOccupation(occ, { small = false } = {}) {
  const o = OCCUPATION[occ];
  if (!o) return '';
  return `<span class="occ occ-${o.id}${small ? ' sm' : ''}" title="${esc(`${o.label} : ${o.desc.toLowerCase()}`)}"><i></i>${esc(o.label)}</span>`;
}

/** Anneau découpé selon la part de chaque statut (marqueur de carte, cartes de liste). */
export function ring(logements, { size = 36, stroke = 6, label = true, selected = false } = {}) {
  const c = compter(logements);
  const total = logements.length;
  const r = (size - stroke) / 2 - 1, cx = size / 2, C = 2 * Math.PI * r;
  let arcs = '';
  if (!total) {
    arcs = `<circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="#94a3b8" stroke-width="${stroke}" stroke-dasharray="3 3"/>`;
  } else {
    let off = 0;
    const gap = total > 1 ? 1.5 : 0;
    for (const s of STATUTS) {
      const n = c[s.id];
      if (!n) continue;
      const len = (n / total) * C;
      arcs += `<circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${s.color}" stroke-width="${stroke}" stroke-dasharray="${Math.max(0, len - gap)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 ${cx} ${cx})"/>`;
      off += len;
    }
  }
  const txt = label ? `<text x="${cx}" y="${cx}" dy=".35em" text-anchor="middle" font-size="${size * 0.36}" font-weight="700" fill="currentColor">${total}</text>` : '';
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${cx}" cy="${cx}" r="${r + stroke / 2 + (selected ? 1 : 0)}" fill="var(--card)"/>${arcs}${txt}</svg>`;
}

/** Barre empilée de répartition par statut. */
export function barreStatuts(logements) {
  const c = compter(logements), t = logements.length || 1;
  return `<div class="stackbar">${STATUTS.filter((s) => c[s.id]).map((s) => `<i style="flex:${c[s.id] / t};background:${s.color}" title="${esc(s.label)} : ${c[s.id]}"></i>`).join('')}</div>`;
}

/** Bouton « Agrandir / Réduire » du panneau (l'icône suit la classe .large du panneau). */
export const boutonAgrandir = () => `<button type="button" class="iconbtn ghost sm btn-agrandir" data-a="agrandir" title="Agrandir / réduire le panneau" aria-label="Agrandir ou réduire le panneau">${icon('max', 15)}${icon('min', 15)}</button>`;

// ---------------------------------------------------------------- toast
let toastTimer;
export function toast(msg, type = '') {
  const el = $('#toast');
  el.className = `toast on ${type}`;
  el.innerHTML = (type === 'ok' ? icon('check', 16, 2.2) : type === 'err' ? icon('info', 16, 2) : '') + `<span>${esc(msg)}</span>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = 'toast'), 3200);
}

// ---------------------------------------------------------------- confirmation
export function confirmer(message, { titre = 'Confirmer', ok = 'Confirmer', danger = false } = {}) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'modal';
    d.innerHTML = `<form method="dialog"><h3>${esc(titre)}</h3><p>${esc(message)}</p>
      <div class="row end"><button class="btn" value="non">Annuler</button><button class="btn ${danger ? 'danger' : 'primary'}" value="oui">${esc(ok)}</button></div></form>`;
    document.body.appendChild(d);
    d.addEventListener('close', () => { resolve(d.returnValue === 'oui'); d.remove(); });
    d.showModal();
  });
}

// ---------------------------------------------------------------- visionneuse photo
export function lightbox(photos, start = 0, resolve = (s) => s) {
  let i = start;
  const d = document.createElement('dialog');
  d.className = 'lightbox';
  d.innerHTML = `<div class="lb-top"><span class="lb-count"></span><span class="lb-cap"></span><button class="iconbtn ghost" data-a="close" aria-label="Fermer">${icon('x', 20)}</button></div>
    <div class="lb-stage"><button class="lb-nav prev" data-a="prev" aria-label="Photo précédente">${icon('left', 26)}</button><img alt=""><button class="lb-nav next" data-a="next" aria-label="Photo suivante">${icon('right', 26)}</button></div>`;
  document.body.appendChild(d);
  const img = $('img', d);
  const show = async () => {
    const p = photos[i];
    img.src = await resolve(p.src);
    img.alt = p.legende || '';
    $('.lb-count', d).textContent = `${i + 1} / ${photos.length}`;
    $('.lb-cap', d).textContent = p.legende || '';
    $$('.lb-nav', d).forEach((b) => (b.style.visibility = photos.length > 1 ? '' : 'hidden'));
  };
  const go = (k) => { i = (i + k + photos.length) % photos.length; show(); };
  d.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'close' || e.target === d || e.target.classList.contains('lb-stage')) d.close();
    else if (a === 'prev') go(-1);
    else if (a === 'next') go(1);
  });
  d.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); });
  let x0 = null;
  d.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  d.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
    x0 = null;
  });
  d.addEventListener('close', () => d.remove());
  d.showModal();
  show();
}

/** Remplit les <img data-src> d'un conteneur (résout les références « idb: »). */
export async function chargerImages(root, resolve) {
  for (const img of $$('img[data-src]', root)) {
    const u = await resolve(img.dataset.src);
    if (u) img.src = u;
    img.removeAttribute('data-src');
  }
}

/** Menu déroulant ancré sur un bouton.
 *  items : [{label, desc, icon, action, danger}] ; '-' = séparateur ; {titre} = intitulé de section */
export function menu(anchor, items) {
  document.querySelectorAll('.popmenu').forEach((m) => m.remove());
  const m = document.createElement('div');
  m.className = 'popmenu';
  m.setAttribute('role', 'menu');
  m.innerHTML = items.map((it, k) => {
    if (it === '-') return '<hr>';
    if (it.titre) return `<div class="pm-h">${esc(it.titre)}</div>`;
    return `<button type="button" role="menuitem" data-k="${k}" class="${it.danger ? 'danger' : ''}">${it.icon ? icon(it.icon, 16) : ''}<span><b>${esc(it.label)}</b>${it.desc ? `<small>${esc(it.desc)}</small>` : ''}</span></button>`;
  }).join('');
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  const w = m.offsetWidth;
  m.style.top = `${r.bottom + 6}px`;
  m.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))}px`;
  const close = () => { m.remove(); document.removeEventListener('pointerdown', out, true); document.removeEventListener('keydown', key); };
  const out = (e) => { if (!m.contains(e.target) && !anchor.contains(e.target)) close(); };
  const key = (e) => { if (e.key === 'Escape') close(); };
  m.addEventListener('click', (e) => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    close();
    items[+b.dataset.k].action();
  });
  setTimeout(() => { document.addEventListener('pointerdown', out, true); document.addEventListener('keydown', key); }, 0);
  m.querySelector('button')?.focus();
}
