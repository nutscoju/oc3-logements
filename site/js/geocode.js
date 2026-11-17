// Géocodage : API de la Géoplateforme (IGN), service gratuit et sans clé.
// https://data.geopf.fr/geocodage/search  (successeur de l'API Adresse)
import { esc, debounce } from './ui.js';

const API = 'https://data.geopf.fr/geocodage';

function versResultat(f) {
  const p = f.properties || {};
  return {
    label: p.label,
    ville: p.city || '',
    codePostal: p.postcode || '',
    type: p.type, // housenumber, street, locality, municipality
    score: p.score,
    contexte: p.context || '',
    lon: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1],
  };
}

export async function rechercher(q, { lat, lon, limit = 6, signal } = {}) {
  const u = new URL(`${API}/search`);
  u.searchParams.set('q', q);
  u.searchParams.set('limit', limit);
  u.searchParams.set('autocomplete', '1');
  u.searchParams.set('index', 'address');
  if (lat != null && lon != null) { u.searchParams.set('lat', lat.toFixed(5)); u.searchParams.set('lon', lon.toFixed(5)); }
  const r = await fetch(u, { signal });
  if (!r.ok) throw new Error(`Géocodage indisponible (${r.status})`);
  const j = await r.json();
  return (j.features || []).map(versResultat);
}

export async function inverse(lat, lon) {
  const u = new URL(`${API}/reverse`);
  u.searchParams.set('lat', lat.toFixed(6));
  u.searchParams.set('lon', lon.toFixed(6));
  u.searchParams.set('limit', '1');
  u.searchParams.set('index', 'address');
  const r = await fetch(u);
  if (!r.ok) return null;
  const j = await r.json();
  return j.features && j.features[0] ? versResultat(j.features[0]) : null;
}

/**
 * Autocomplétion accessible sur un <input>.
 * onSelect(resultat) est appelé au choix ; bias() renvoie {lat, lon} pour favoriser les résultats proches.
 */
export function autocomplete(input, { onSelect, bias = () => ({}) }) {
  const wrap = input.closest('.ac') || input.parentElement;
  const list = document.createElement('ul');
  list.className = 'ac-list';
  list.id = `${input.id || 'ac'}-liste`;
  list.setAttribute('role', 'listbox');
  wrap.appendChild(list);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-expanded', 'false');
  input.autocomplete = 'off';

  let items = [], active = -1, ctrl = null;
  const fermer = () => { list.innerHTML = ''; list.classList.remove('on'); input.setAttribute('aria-expanded', 'false'); active = -1; };
  const afficher = (msg) => {
    list.classList.add('on');
    input.setAttribute('aria-expanded', 'true');
    if (msg) { list.innerHTML = `<li class="ac-msg">${esc(msg)}</li>`; return; }
    list.innerHTML = items.map((it, i) => `<li role="option" id="${list.id}-${i}" data-i="${i}" class="${i === active ? 'on' : ''}"><b>${esc(it.label.replace(` ${it.codePostal} ${it.ville}`, ''))}</b><span>${esc(it.codePostal)} ${esc(it.ville)}</span></li>`).join('');
    input.setAttribute('aria-activedescendant', active >= 0 ? `${list.id}-${active}` : '');
  };
  const choisir = (i) => { const it = items[i]; if (!it) return; input.value = it.label; fermer(); onSelect(it); };

  const chercher = debounce(async () => {
    const q = input.value.trim();
    if (q.length < 3) { fermer(); return; }
    ctrl?.abort();
    ctrl = new AbortController();
    try {
      afficher('Recherche…');
      items = await rechercher(q, { ...bias(), signal: ctrl.signal });
      active = items.length ? 0 : -1;
      if (items.length) afficher(); else afficher('Aucune adresse trouvée');
    } catch (e) {
      if (e.name !== 'AbortError') afficher('Service d’adresses injoignable');
    }
  }, 220);

  input.addEventListener('input', chercher);
  input.addEventListener('keydown', (e) => {
    if (!items.length || !list.classList.contains('on')) return;
    if (e.key === 'ArrowDown') { active = (active + 1) % items.length; afficher(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = (active - 1 + items.length) % items.length; afficher(); e.preventDefault(); }
    else if (e.key === 'Enter') { if (active >= 0) { choisir(active); e.preventDefault(); } }
    else if (e.key === 'Escape') { fermer(); e.stopPropagation(); }
  });
  list.addEventListener('pointerdown', (e) => {
    const li = e.target.closest('[data-i]');
    if (li) { e.preventDefault(); choisir(+li.dataset.i); }
  });
  input.addEventListener('blur', () => setTimeout(fermer, 150));
  return { fermer };
}
