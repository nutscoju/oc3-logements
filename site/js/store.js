// =============================================================================
// Couche de données, branchée sur l'API (Pages Functions + D1 + R2).
// Le serveur ne renvoie que ce que le rôle du visiteur autorise (voir serveur/droits.js) :
// chaque fiche porte ses droits dans « _droits » (complet, modifier, supprimer, scan).
// Fichiers : référencés « f:<id> », servis par /api/fichiers/<id> ; un scan se demande par
// /api/logements/<id>/scan (lien temporaire, compte requis).
// =============================================================================
import { api } from './api.js';

export function createStore() {
  const listeners = new Set();
  const emit = () => listeners.forEach((fn) => fn());
  const appliquer = (d) => {
    store.batiments = d.batiments || [];
    store.logements = (d.logements || []).filter((l) => store.batiments.some((b) => b.id === l.batimentId));
    store.moi = d.moi && d.moi.etape === 'ok' ? d.moi : null;
    store.attente = d.moi && d.moi.etape !== 'ok' ? d.moi : null; // double authentification à terminer
    store.organisations = d.organisations || [];
  };

  const store = {
    batiments: [],
    logements: [],
    moi: null,
    attente: null,
    organisations: [],
    config: {},
    persistant: true,

    async load() {
      const [cfg, d] = await Promise.all([api('GET', '/config'), api('GET', '/donnees')]);
      store.config = cfg;
      appliquer(d);
    },
    async recharger() {
      appliquer(await api('GET', '/donnees'));
      emit();
    },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    getBatiment: (id) => store.batiments.find((b) => b.id === id) || null,
    getLogement: (id) => store.logements.find((l) => l.id === id) || null,
    logementsDe: (bid) => store.logements.filter((l) => l.batimentId === bid),
    dansExemples: () => true, // toute fiche enregistrée est en ligne

    role: () => store.moi?.role || 'visiteur',
    connecte: () => !!store.moi,
    peutCreer: () => ['pro', 'admin'].includes(store.moi?.role),
    estFavori: (id) => !!store.moi?.favoris?.includes(id),
    async basculerFavori(id) {
      const oui = !store.estFavori(id);
      await api(oui ? 'POST' : 'DELETE', `/favoris/${encodeURIComponent(id)}`);
      store.moi.favoris = oui ? [...store.moi.favoris, id] : store.moi.favoris.filter((x) => x !== id);
      emit();
      return oui;
    },

    async saveBatiment(b) {
      const r = b.id ? await api('PUT', `/batiments/${encodeURIComponent(b.id)}`, b) : await api('POST', '/batiments', b);
      await store.recharger();
      return store.getBatiment(r.id);
    },
    async deleteBatiment(id) { await api('DELETE', `/batiments/${encodeURIComponent(id)}`); await store.recharger(); },
    async saveLogement(l) {
      const r = l.id ? await api('PUT', `/logements/${encodeURIComponent(l.id)}`, l) : await api('POST', '/logements', l);
      await store.recharger();
      return store.getLogement(r.id);
    },
    async deleteLogement(id) { await api('DELETE', `/logements/${encodeURIComponent(id)}`); await store.recharger(); },

    /** Envoie un fichier (photo, scan, aperçu, document) ; renvoie sa référence « f:<id> ». */
    async putFile(blob, { nature = 'photo', nom = '' } = {}) {
      const fd = new FormData();
      fd.append('fichier', blob, nom || blob.name || 'fichier');
      fd.append('nature', nature);
      if (nom) fd.append('nom', nom);
      return (await api('POST', '/fichiers', fd)).src;
    },
    /** Adresse affichable d'une référence de fichier. */
    fileUrl: async (src) => (!src ? '' : src.startsWith('f:') ? `/api/fichiers/${encodeURIComponent(src.slice(2))}` : src),
    /** Lien temporaire du scan d'un logement (+ texte du filigrane pour les utilisateurs). */
    scanUrl: (logementId) => api('GET', `/logements/${encodeURIComponent(logementId)}/scan`),
  };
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
