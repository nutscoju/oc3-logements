// =============================================================================
// Carte : MapLibre GL JS + tuiles vectorielles OpenFreeMap (gratuites, sans clé).
// - bâtiments du fond de carte extrudés en 3D (hauteurs OpenMapTiles : render_height)
// - marqueur en anneau par bâtiment référencé (part de chaque statut)
// - volume 3D du bâtiment référencé coloré étage par étage selon le statut des logements
// - commerces et services (couche « poi » des tuiles) par catégorie, activables dans les filtres
// =============================================================================
import { STATUT, niveauxDe, statutDominant, nomBatiment, POI_CATS, POI_CAT_DE, POI_CAT, POI_TYPES } from './model.js';
import { ring, esc, GLYPHES_POI } from './ui.js';

const STYLES = {
  light: 'https://tiles.openfreemap.org/styles/liberty', // plan coloré, façon « Maps »
  dark: 'https://tiles.openfreemap.org/styles/dark',
};
const COUL = {
  light: { bati: 'hsl(35, 8%, 85%)', neutre: 'hsl(35, 6%, 75%)', toit: 'hsl(35, 6%, 66%)', texte: '#4b5563', halo: '#ffffff' },
  dark: { bati: '#2c2f36', neutre: '#3b3f48', toit: '#4a4f59', texte: '#cbd5e1', halo: '#1f1f22' },
};
// ---------------------------------------------------------------- carte en français
// Les styles OpenFreeMap affichent le nom anglais en priorité (name_en) : on prend le nom français,
// sinon le nom local. Les crédits (obligatoires) sont traduits, leurs liens conservés.
const NOM_FR = ['coalesce', ['get', 'name:fr'], ['get', 'name']];
const CREDITS_FR = '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Données <a href="https://www.openstreetmap.org/copyright" target="_blank">&copy; contributeurs OpenStreetMap</a>';
function styleFr(_, style) {
  for (const l of style.layers) {
    const t = l.layout && l.layout['text-field'];
    if (t && JSON.stringify(t).includes('"name')) l.layout['text-field'] = NOM_FR;
  }
  if (style.sources && style.sources.openmaptiles) style.sources.openmaptiles.attribution = CREDITS_FR;
  return style;
}
const OPTIONS_STYLE = { transformStyle: styleFr };
// Textes des boutons et bulles de MapLibre
const LOCALE_FR = {
  'AttributionControl.ToggleAttribution': 'Afficher / masquer les crédits',
  'AttributionControl.MapFeedback': 'Signaler une erreur sur la carte',
  'FullscreenControl.Enter': 'Plein écran',
  'FullscreenControl.Exit': 'Quitter le plein écran',
  'GeolocateControl.FindMyLocation': 'Me localiser',
  'GeolocateControl.LocationNotAvailable': 'Position indisponible',
  'LogoControl.Title': 'Logo MapLibre',
  'Map.Title': 'Carte',
  'Marker.Title': 'Repère',
  'NavigationControl.ResetBearing': 'Réorienter vers le nord',
  'NavigationControl.ZoomIn': 'Zoomer',
  'NavigationControl.ZoomOut': 'Dézoomer',
  'Popup.Close': 'Fermer',
  'ScaleControl.Feet': 'ft',
  'ScaleControl.Meters': 'm',
  'ScaleControl.Kilometers': 'km',
  'GlobeControl.Enable': 'Activer le globe',
  'GlobeControl.Disable': 'Désactiver le globe',
  'TerrainControl.Enable': 'Activer le relief',
  'TerrainControl.Disable': 'Désactiver le relief',
  'CooperativeGesturesHandler.WindowsHelpText': 'Ctrl + molette pour zoomer',
  'CooperativeGesturesHandler.MacHelpText': '⌘ + molette pour zoomer',
  'CooperativeGesturesHandler.MobileHelpText': 'Deux doigts pour déplacer la carte',
};

// catégorie d'un commerce, calculée dans le style à partir de son « subclass »
const CAT_POI = ['match', ['get', 'subclass'], ...POI_CATS.flatMap((c) => [c.sous, c.id]), ''];

/** Pastille de catégorie dessinée dans un canvas (image de la carte). */
function iconePoi(cat) {
  const r = 2, S = 26;
  const c = document.createElement('canvas');
  c.width = c.height = S * r;
  const g = c.getContext('2d');
  g.scale(r, r);
  g.beginPath();
  g.arc(S / 2, S / 2, S / 2 - 1.5, 0, Math.PI * 2);
  g.fillStyle = cat.color;
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = '#ffffff';
  g.stroke();
  g.translate(S / 2 - 8, S / 2 - 8);
  g.scale(16 / 24, 16 / 24);
  g.lineWidth = 2.6;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.stroke(new Path2D(GLYPHES_POI[cat.glyphe]));
  return g.getImageData(0, 0, S * r, S * r);
}
const distM = (lon1, lat1, lon2, lat2) => Math.hypot((lon2 - lon1) * 111320 * Math.cos((lat1 * Math.PI) / 180), (lat2 - lat1) * 110540);

/** Commerces et services à moins de `rayon` m (à vol d'oiseau), lus dans les tuiles chargées de `map`. */
export function poisProches(map, lon0, lat0, rayon = 500) {
  const vus = new Set(), res = [];
  for (const f of map.querySourceFeatures('openmaptiles', { sourceLayer: 'poi' })) {
    const p = f.properties, cat = POI_CAT_DE[p.subclass];
    if (!cat || f.geometry.type !== 'Point') continue;
    const [lon, lat] = f.geometry.coordinates;
    const d = distM(lon0, lat0, lon, lat);
    if (d > rayon) continue;
    const cle = `${p.name || ''}|${p.subclass}|${lon.toFixed(4)}|${lat.toFixed(4)}`;
    if (vus.has(cle)) continue;
    vus.add(cle);
    res.push({ cat, type: POI_TYPES[p.subclass] || p.subclass, nom: p['name:fr'] || p.name || '', d, lon, lat, p });
  }
  return res.sort((x, y) => x.d - y.d);
}

/** Style de carte (clair, en français) et icônes de commerces : réutilisés par le rapport PDF. */
export const STYLE_CLAIR = () => ({ url: STYLES.light, options: OPTIONS_STYLE, locale: LOCALE_FR });
export { CAT_POI, iconePoi };
const HAUTEUR_NIVEAU = 3; // m
const PIN_SVG = '<svg width="30" height="40" viewBox="0 0 34 44"><path d="M17 43s15-14.5 15-26A15 15 0 0 0 2 17c0 11.5 15 26 15 26Z" fill="#1f6feb" stroke="#fff" stroke-width="2.5"/><circle cx="17" cy="17" r="6" fill="#fff"/></svg>';
const LS_EMPRISES = 'cartepmr.emprises.v1';

// ---------------------------------------------------------------- géométrie simple (lon/lat)
function pointDansAnneau([x, y], ring) {
  let dedans = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}
function distanceAnneau([x, y], ring) {
  // distance approximative en mètres (projection équirectangulaire locale)
  const kx = 111320 * Math.cos((y * Math.PI) / 180), ky = 110540;
  let d = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ax = (ring[j][0] - x) * kx, ay = (ring[j][1] - y) * ky, bx = (ring[i][0] - x) * kx, by = (ring[i][1] - y) * ky;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    d = Math.min(d, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return d;
}
function aire(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return Math.abs(a / 2);
}
function agrandir(ring, k) {
  const n = ring.length - 1;
  let cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { cx += ring[i][0]; cy += ring[i][1]; }
  cx /= n; cy /= n;
  return ring.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
}

/** Contrôle maison : bascule 2D / 3D et « tout afficher ». */
class ControleVue {
  constructor(toutAfficher) { this.toutAfficher = toutAfficher; }
  onAdd(map) {
    const d = document.createElement('div');
    d.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    d.innerHTML = `<button type="button" class="ctl-txt" data-a="3d" title="Basculer vue 2D / 3D" aria-label="Basculer vue 2D / 3D">2D</button>
      <button type="button" data-a="tout" title="Afficher tous les bâtiments" aria-label="Afficher tous les bâtiments"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>`;
    const btn3d = d.querySelector('[data-a="3d"]');
    map.on('pitchend', () => (btn3d.textContent = map.getPitch() > 5 ? '2D' : '3D'));
    d.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      const p3d = map.getPitch() > 5;
      if (a === '3d') map.easeTo({ pitch: p3d ? 0 : 55, bearing: p3d ? 0 : -15, duration: 700 });
      if (a === 'tout') this.toutAfficher();
    });
    return d;
  }
  onRemove() {}
}

export function createMap(container, { onSelect, theme = 'light', padding = () => ({}) }) {
  const maplibregl = window.maplibregl;
  let themeCourant = theme;
  let donnees = { batiments: [], parBatiment: new Map() };
  let selection = null;
  const marqueurs = new Map(); // id -> {marker, el, sig}
  const adresseTemp = { marker: null, popup: null };
  const emprises = chargerEmprises();
  let pret = false;
  let pois = { visible: true, cats: new Set() }; // état des commerces affichés (fixé par setPois)

  const map = new maplibregl.Map({
    container,
    center: [-3.37, 47.75],
    zoom: 11.3,
    pitch: 45,
    bearing: -12,
    maxPitch: 75,
    attributionControl: { compact: true },
    cooperativeGestures: false,
    locale: LOCALE_FR,
  });
  map.setStyle(STYLES[themeCourant], OPTIONS_STYLE);
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false }), 'top-right');
  map.addControl(new ControleVue(() => api.toutAfficher()), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

  map.on('style.load', () => {
    ajouterCouches();
    pret = true;
    appliquerPois();
    majVolumes();
  });
  map.on('idle', () => chercherEmprises());

  // commerces : bulle au clic, curseur main au survol
  const bullePoi = new maplibregl.Popup({ offset: 14, maxWidth: '260px', focusAfterOpen: false });
  function ouvrirBullePoi(lngLat, p) {
    const cat = POI_CAT[POI_CAT_DE[p.subclass]];
    const type = POI_TYPES[p.subclass] || p.subclass || '';
    const nom = p['name:fr'] || p.name || type;
    bullePoi.setLngLat(lngLat)
      .setHTML(`<div class="pop-poi"><b>${esc(nom)}</b><span>${esc(nom !== type ? `${type} · ` : '')}${esc(cat?.label || '')}</span></div>`)
      .addTo(map);
  }
  map.on('click', 'pmr-poi', (e) => { const f = e.features[0]; ouvrirBullePoi(f.geometry.coordinates, f.properties); });
  map.on('mouseenter', 'pmr-poi', () => (map.getCanvas().style.cursor = 'pointer'));
  map.on('mouseleave', 'pmr-poi', () => (map.getCanvas().style.cursor = ''));

  // ------------------------------------------------------------ couches
  const filtrePoi = () => ['all', ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false], ['in', CAT_POI, ['literal', [...pois.cats]]]];
  function appliquerPois() {
    if (!map.getLayer('pmr-poi')) return;
    map.setLayoutProperty('pmr-poi', 'visibility', pois.visible ? 'visible' : 'none');
    map.setFilter('pmr-poi', filtrePoi());
    if (!pois.visible) bullePoi.remove();
  }
  function ajouterCouches() {
    const layers = map.getStyle().layers;
    const premierSymbole = layers.find((l) => l.type === 'symbol')?.id;
    const c = COUL[themeCourant];
    // on garde nos propres bâtiments 3D et nos commerces : on masque ceux du style
    for (const l of layers) {
      if (l.id === 'building-3d' || l['source-layer'] === 'poi') map.setLayoutProperty(l.id, 'visibility', 'none');
    }
    for (const cat of POI_CATS) if (!map.hasImage(`poi-${cat.id}`)) map.addImage(`poi-${cat.id}`, iconePoi(cat), { pixelRatio: 2 });
    if (!map.getLayer('pmr-poi')) {
      map.addLayer({
        id: 'pmr-poi',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'poi',
        minzoom: 14.5,
        filter: filtrePoi(),
        layout: {
          visibility: pois.visible ? 'visible' : 'none',
          'icon-image': ['concat', 'poi-', CAT_POI],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 14.5, 0.7, 17, 1],
          'symbol-sort-key': ['get', 'rank'],
          'text-field': ['step', ['zoom'], '', 16.4, ['coalesce', ['get', 'name:fr'], ['get', 'name']]],
          'text-font': ['Noto Sans Regular'],
          'text-size': 11.5,
          'text-offset': [0, 1.25],
          'text-anchor': 'top',
          'text-max-width': 9,
          'text-optional': true,
        },
        paint: { 'text-color': c.texte, 'text-halo-color': c.halo, 'text-halo-width': 1.3 },
      });
    }
    if (!map.getLayer('batiments-3d')) {
      map.addLayer({
        id: 'batiments-3d',
        type: 'fill-extrusion',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 13.5,
        filter: ['!=', ['get', 'hide_3d'], true],
        paint: {
          'fill-extrusion-color': c.bati,
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 14.5, ['coalesce', ['get', 'render_height'], 6]],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.85,
        },
      }, premierSymbole);
    }
    if (!map.getSource('pmr-volumes')) map.addSource('pmr-volumes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    if (!map.getLayer('pmr-volumes')) {
      map.addLayer({
        id: 'pmr-volumes',
        type: 'fill-extrusion',
        source: 'pmr-volumes',
        minzoom: 13.5,
        paint: {
          'fill-extrusion-color': ['get', 'couleur'],
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 14.5, ['get', 'haut']],
          'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 14.5, ['get', 'bas']],
          'fill-extrusion-opacity': 0.95,
        },
      }, premierSymbole);
    }
  }

  // ------------------------------------------------------------ emprises des bâtiments
  function chargerEmprises() {
    try { return new Map(Object.entries(JSON.parse(localStorage.getItem(LS_EMPRISES)) || {})); }
    catch { return new Map(); }
  }
  function sauverEmprises() {
    try { localStorage.setItem(LS_EMPRISES, JSON.stringify(Object.fromEntries(emprises))); } catch { /* rien */ }
  }
  const cle = (b) => `${b.id}@${b.lat.toFixed(6)},${b.lon.toFixed(6)}`;

  /** Retrouve, dans les tuiles chargées, le contour du bâtiment sous (ou tout près de) chaque point. */
  function chercherEmprises() {
    if (!pret || map.getZoom() < 14) return;
    const bounds = map.getBounds();
    const aTrouver = donnees.batiments.filter((b) => !emprises.has(cle(b)) && bounds.contains([b.lon, b.lat]));
    if (!aTrouver.length) return;
    const feats = map.querySourceFeatures('openmaptiles', { sourceLayer: 'building' });
    let change = false;
    for (const b of aTrouver) {
      const p = [b.lon, b.lat];
      let best = null, bestD = 15; // tolérance 15 m (le point d'adresse est souvent sur la façade)
      for (const f of feats) {
        const g = f.geometry;
        const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
        for (const poly of polys) {
          const r = poly[0];
          if (!r || r.length < 4) continue;
          const d = pointDansAnneau(p, r) ? 0 : distanceAnneau(p, r);
          if (d < bestD || (d === 0 && bestD === 0 && best && aire(r) > aire(best.ring))) {
            bestD = d;
            best = { ring: r, h: f.properties.render_height || 0, base: f.properties.render_min_height || 0 };
          }
        }
      }
      if (best) {
        emprises.set(cle(b), { ring: best.ring.map(([x, y]) => [+x.toFixed(7), +y.toFixed(7)]), h: best.h });
        change = true;
      }
    }
    if (change) { sauverEmprises(); majVolumes(); }
  }

  /** Volume par niveau : couleur = statut dominant des logements (filtrés) de ce niveau. */
  function majVolumes() {
    if (!pret) return;
    const c = COUL[themeCourant];
    const features = [];
    for (const b of donnees.batiments) {
      const e = emprises.get(cle(b));
      if (!e) continue;
      const ls = donnees.parBatiment.get(b.id) || [];
      const nb = Math.max((b.etages || 0) + 1, ...ls.map((l) => niveauxDe(l).at(-1) + 1));
      const hn = e.h > nb * HAUTEUR_NIVEAU ? Math.min(4, e.h / nb) : HAUTEUR_NIVEAU;
      const ring = agrandir(e.ring, 1.035);
      for (let n = 0; n < nb; n++) {
        const ici = ls.filter((l) => niveauxDe(l).includes(n));
        const st = statutDominant(ici);
        features.push({
          type: 'Feature',
          properties: { id: b.id, couleur: st ? STATUT[st].color : c.neutre, bas: n * hn + (n ? 0.15 : 0), haut: (n + 1) * hn - 0.15 },
          geometry: { type: 'Polygon', coordinates: [ring] },
        });
      }
      features.push({ type: 'Feature', properties: { id: b.id, couleur: c.toit, bas: nb * hn - 0.15, haut: nb * hn + 0.5 }, geometry: { type: 'Polygon', coordinates: [ring] } });
    }
    map.getSource('pmr-volumes')?.setData({ type: 'FeatureCollection', features });
  }

  // ------------------------------------------------------------ marqueurs
  function majMarqueurs() {
    const vus = new Set();
    for (const b of donnees.batiments) {
      vus.add(b.id);
      const ls = donnees.parBatiment.get(b.id) || [];
      const sig = ls.map((l) => l.statut).join(',') + '|' + (selection === b.id) + '|' + b.lat + ',' + b.lon + '|' + nomBatiment(b);
      let m = marqueurs.get(b.id);
      if (!m) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'mk';
        el.addEventListener('click', (ev) => { ev.stopPropagation(); onSelect(b.id); });
        const marker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([b.lon, b.lat]).addTo(map);
        m = { marker, el, sig: '' };
        marqueurs.set(b.id, m);
      }
      if (m.sig !== sig) {
        m.marker.setLngLat([b.lon, b.lat]);
        const sel = selection === b.id;
        m.el.classList.toggle('sel', sel);
        m.el.setAttribute('aria-label', `${nomBatiment(b)} : ${ls.length} logement${ls.length > 1 ? 's' : ''}`);
        m.el.innerHTML = ring(ls, { size: sel ? 44 : 36, stroke: sel ? 7 : 6, selected: sel }) + `<span class="mk-label">${esc(nomBatiment(b))}</span>`;
        m.sig = sig;
      }
    }
    for (const [id, m] of marqueurs) if (!vus.has(id)) { m.marker.remove(); marqueurs.delete(id); }
  }

  // ------------------------------------------------------------ API
  const api = {
    map,
    setData(res) {
      donnees = res;
      majMarqueurs();
      majVolumes();
      chercherEmprises();
    },
    select(id) {
      selection = id;
      majMarqueurs();
    },
    voler(b, { zoom = 17.6 } = {}) {
      map.flyTo({ center: [b.lon, b.lat], zoom, pitch: 58, bearing: map.getBearing() || -15, padding: padding(), duration: 1400, essential: true });
    },
    toutAfficher(batiments = donnees.batiments, anim = true) {
      if (!batiments.length) return;
      const lons = batiments.map((b) => b.lon), lats = batiments.map((b) => b.lat);
      const bb = [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
      const pad = padding();
      map.fitBounds(bb, { padding: { top: 70 + (pad.top || 0), bottom: 70 + (pad.bottom || 0), left: 70 + (pad.left || 0), right: 70 + (pad.right || 0) }, maxZoom: 16.5, pitch: 40, bearing: -12, duration: anim ? 900 : 0 });
    },
    setTheme(t) {
      if (t === themeCourant) return;
      themeCourant = t;
      pret = false;
      map.setStyle(STYLES[t], OPTIONS_STYLE);
    },
    resize: () => map.resize(),
    /** Commerces affichés : { visible, cats: Set(id de catégorie) } */
    setPois(etat) {
      pois = { visible: etat.visible, cats: new Set(etat.cats) };
      if (pret) appliquerPois();
    },
    /**
     * Commerces et services autour d'un bâtiment, lus dans les tuiles déjà chargées.
     * Renvoie null si la carte n'affiche pas ce secteur (tuiles absentes).
     */
    async poisAutour(b, rayon = 500) {
      await new Promise((res) => {
        const t = setTimeout(res, 6000);
        const fin = () => { clearTimeout(t); res(); };
        if (pret && !map.isMoving() && map.areTilesLoaded()) fin(); else map.once('idle', fin);
      });
      if (!pret || map.getZoom() < 13.5 || !map.getBounds().contains([b.lon, b.lat])) return null;
      return poisProches(map, b.lon, b.lat, rayon);
    },
    /** Centre la carte sur un commerce et ouvre sa bulle. */
    montrerPoi(poi) {
      map.flyTo({ center: [poi.lon, poi.lat], zoom: Math.max(map.getZoom(), 17.5), padding: padding(), duration: 900, essential: true });
      ouvrirBullePoi([poi.lon, poi.lat], poi.p);
    },
    /** Adresse trouvée par la recherche : épingle provisoire + bulle « Créer un bâtiment ici ». */
    montrerAdresse(r, onCreer) {
      adresseTemp.popup?.remove();
      adresseTemp.marker?.remove();
      const el = document.createElement('div');
      el.className = 'mk-pin';
      el.innerHTML = PIN_SVG;
      adresseTemp.marker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([r.lon, r.lat]).addTo(map);
      const div = document.createElement('div');
      div.className = 'pop-addr';
      div.innerHTML = `<b>${esc(r.label)}</b><button type="button" class="btn sm primary">Créer un bâtiment ici</button>`;
      div.querySelector('button').addEventListener('click', () => { adresseTemp.popup?.remove(); onCreer(r); });
      adresseTemp.popup = new maplibregl.Popup({ offset: [0, -44], maxWidth: '300px', focusAfterOpen: false })
        .setLngLat([r.lon, r.lat]).setDOMContent(div).addTo(map);
      adresseTemp.popup.on('close', () => { adresseTemp.marker?.remove(); adresseTemp.marker = null; });
      map.flyTo({ center: [r.lon, r.lat], zoom: 18, pitch: 55, bearing: map.getBearing(), padding: padding(), duration: 1300, essential: true });
    },
    oublierEmprise(b) {
      for (const k of [...emprises.keys()]) if (k.startsWith(`${b.id}@`)) emprises.delete(k);
      sauverEmprises();
    },
  };
  return api;
}

/** Petite carte pour le formulaire : point déplaçable, clic pour placer. */
export function createMiniMap(container, { lat, lon, theme = 'light', onMove }) {
  const maplibregl = window.maplibregl;
  const a = lat != null && lon != null;
  const map = new maplibregl.Map({
    container,
    center: a ? [lon, lat] : [-3.37, 47.75],
    zoom: a ? 17.5 : 11,
    attributionControl: { compact: true },
    locale: LOCALE_FR,
  });
  map.setStyle(STYLES[theme], OPTIONS_STYLE);
  // la mini-carte n'affiche pas les commerces du style (même rendu que la carte principale)
  map.on('style.load', () => {
    for (const l of map.getStyle().layers) if (l['source-layer'] === 'poi') map.setLayoutProperty(l.id, 'visibility', 'none');
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  const el = document.createElement('div');
  el.className = 'mk-pin';
  el.innerHTML = '<svg width="34" height="44" viewBox="0 0 34 44"><path d="M17 43s15-14.5 15-26A15 15 0 0 0 2 17c0 11.5 15 26 15 26Z" fill="#1f6feb" stroke="#fff" stroke-width="2.5"/><circle cx="17" cy="17" r="6" fill="#fff"/></svg>';
  const marker = new maplibregl.Marker({ element: el, anchor: 'bottom', draggable: true });
  if (a) marker.setLngLat([lon, lat]).addTo(map);
  marker.on('dragend', () => { const p = marker.getLngLat(); onMove(p.lat, p.lng, 'drag'); });
  map.on('click', (e) => {
    marker.setLngLat(e.lngLat).addTo(map);
    onMove(e.lngLat.lat, e.lngLat.lng, 'click');
  });
  return {
    map,
    placer(lat2, lon2, voler = true) {
      marker.setLngLat([lon2, lat2]).addTo(map);
      if (voler) map.flyTo({ center: [lon2, lat2], zoom: 17.5, duration: 900 });
    },
    detruire: () => map.remove(),
  };
}
