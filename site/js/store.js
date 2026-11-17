// =============================================================================
// Couche de données.
//
// Phase 1 (maquette) : données d'exemple (data/exemples.json, lecture seule)
//   + modifications locales dans localStorage (fiches)
//   + fichiers déposés (photos, scans, documents) dans IndexedDB.
//   Une référence de fichier local s'écrit « idb:<id> ».
//
// Phase 2 : même interface, branchée sur l'API Cloudflare (Pages Functions + D1 + R2).
//   Voir NOTES.md § Phase 2 : chaque méthode correspond à une route /api/…
//   et putFile() devient un envoi vers R2 qui renvoie une clé « r2:<clé> ».
// =============================================================================
import { uid, aujourdHui } from './model.js';

const LS_KEY = 'cartepmr.modifs.v1';
const DB_NAME = 'cartepmr';
const DB_STORE = 'fichiers';

// ---------------------------------------------------------------- IndexedDB (fichiers)
let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(DB_STORE, mode);
    const r = fn(tx.objectStore(DB_STORE));
    tx.oncomplete = () => resolve(r && 'result' in r ? r.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// ---------------------------------------------------------------- localStorage (fiches)
function lireModifs() {
  try {
    const m = JSON.parse(localStorage.getItem(LS_KEY));
    if (m && m.batiments && m.logements) return m;
  } catch { /* stockage indisponible */ }
  return { batiments: {}, logements: {} };
}
function ecrireModifs(m) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(m)); return true; }
  catch { return false; }
}

const clone = (o) => JSON.parse(JSON.stringify(o));

export function createStore({ source = 'data/exemples.json' } = {}) {
  let base = { batiments: [], logements: [] };
  let modifs = lireModifs();
  const listeners = new Set();
  const urls = new Map(); // cache des URL d'objets pour « idb: »

  const store = {
    batiments: [],
    logements: [],
    persistant: true,

    async load() {
      const r = await fetch(source, { cache: 'no-cache' });
      if (!r.ok) throw new Error(`Chargement des données impossible (${r.status})`);
      base = await r.json();
      recalculer();
    },

    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    getBatiment: (id) => store.batiments.find((b) => b.id === id) || null,
    getLogement: (id) => store.logements.find((l) => l.id === id) || null,
    logementsDe: (bid) => store.logements.filter((l) => l.batimentId === bid),
    /** Fiche présente dans les données publiées (phase 1 : exemples.json), donc ouvrable depuis un autre appareil. */
    dansExemples: (t, id) => ((t === 'b' ? base.batiments : base.logements) || []).some((x) => x.id === id),

    async saveBatiment(b) {
      const o = clone(b);
      if (!o.id) o.id = uid('b');
      o.majLe = aujourdHui();
      modifs.batiments[o.id] = o;
      sauver();
      return store.getBatiment(o.id);
    },

    async deleteBatiment(id) {
      modifs.batiments[id] = null;
      for (const l of store.logementsDe(id)) modifs.logements[l.id] = null;
      sauver();
    },

    async saveLogement(l) {
      const o = clone(l);
      if (!o.id) o.id = uid('l');
      o.majLe = aujourdHui();
      modifs.logements[o.id] = o;
      sauver();
      return store.getLogement(o.id);
    },

    async deleteLogement(id) {
      modifs.logements[id] = null;
      sauver();
    },

    /** Enregistre un fichier (Blob/File) et renvoie sa référence « idb:<id> ». */
    async putFile(blob) {
      const id = uid('f');
      await idb('readwrite', (s) => s.put(blob, id));
      return `idb:${id}`;
    },

    /** URL affichable pour une référence de fichier (chemin relatif, URL ou « idb: »). */
    async fileUrl(src) {
      if (!src || !src.startsWith('idb:')) return src;
      if (urls.has(src)) return urls.get(src);
      const blob = await idb('readonly', (s) => s.get(src.slice(4)));
      if (!blob) return '';
      const u = URL.createObjectURL(blob);
      urls.set(src, u);
      return u;
    },

    hasLocalChanges: () => Object.keys(modifs.batiments).length + Object.keys(modifs.logements).length > 0,

    async reset() {
      modifs = { batiments: {}, logements: {} };
      try { localStorage.removeItem(LS_KEY); } catch { /* rien */ }
      try { await idb('readwrite', (s) => s.clear()); } catch { /* rien */ }
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
      recalculer();
      emit();
    },
  };

  function recalculer() {
    const merge = (liste, m) => {
      const map = new Map(liste.map((x) => [x.id, x]));
      for (const [id, v] of Object.entries(m)) {
        if (v === null) map.delete(id);
        else map.set(id, v);
      }
      return [...map.values()];
    };
    store.batiments = merge(base.batiments || [], modifs.batiments);
    const ids = new Set(store.batiments.map((b) => b.id));
    store.logements = merge(base.logements || [], modifs.logements).filter((l) => ids.has(l.batimentId));
  }
  function sauver() {
    store.persistant = ecrireModifs(modifs);
    recalculer();
    emit();
  }
  function emit() { listeners.forEach((fn) => fn()); }

  return store;
}

/** Réduit une photo (max 1600 px, JPEG) avant stockage : utile pour les photos de téléphone. */
export async function compresserImage(file, max = 1600, qualite = 0.82) {
  if (!/^image\/(jpeg|png|webp|heic|heif)/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (k === 1 && file.size < 600 * 1024) return file;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', qualite));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}
