// Modèle : statuts, niveaux, libellés et formats (aucune dépendance au DOM).

export const STATUTS = [
  { id: 'adapte', label: 'Adapté', court: 'Adapté', color: '#16a34a' },
  { id: 'travaux', label: 'Travaux en cours', court: 'Travaux', color: '#f59e0b' },
  { id: 'projet', label: 'En projet', court: 'Projet', color: '#7c3aed' },
  { id: 'non_adapte', label: 'Non adapté', court: 'Non adapté', color: '#64748b' },
];
export const STATUT = Object.fromEntries(STATUTS.map((s, i) => [s.id, { ...s, ordre: i }]));

// Occupation du logement : disponible = à louer, occupé = déjà loué pour le moment. Absent (null) = non renseigné.
export const OCCUPATIONS = [
  { id: 'disponible', label: 'Disponible', desc: 'À louer' },
  { id: 'occupe', label: 'Occupé', desc: 'Déjà loué' },
];
export const OCCUPATION = Object.fromEntries(OCCUPATIONS.map((o, i) => [o.id, { ...o, ordre: i }]));
export function compterOccupation(logements) {
  const c = { disponible: 0, occupe: 0 };
  for (const l of logements) if (c[l.occupation] != null) c[l.occupation]++;
  return c;
}

export const TYPES = { maison: 'Maison', immeuble: 'Immeuble' };

// Commerces et services (données OpenStreetMap présentes dans les tuiles, couche « poi », champ subclass)
export const POI_CATS = [
  { id: 'alimentation', label: 'Alimentation', color: '#c2410c', glyphe: 'panier',
    sous: ['bakery', 'pastry', 'supermarket', 'convenience', 'deli', 'butcher', 'greengrocer', 'cheese', 'seafood', 'marketplace', 'frozen_food', 'organic', 'farm', 'confectionery'] },
  { id: 'sante', label: 'Santé', color: '#db2777', glyphe: 'croix',
    sous: ['pharmacy', 'doctors', 'dentist', 'clinic', 'hospital', 'physiotherapist', 'optician', 'hearing_aids', 'nursing_home'] },
  { id: 'transports', label: 'Transports', color: '#2563eb', glyphe: 'bus',
    sous: ['bus_stop', 'station', 'halt', 'tram_stop', 'ferry_terminal', 'taxi', 'train_station_entrance'] },
  { id: 'services', label: 'Services', color: '#0e7490', glyphe: 'colonnes',
    sous: ['post_office', 'bank', 'atm', 'townhall', 'police', 'library'] },
  { id: 'restauration', label: 'Restauration', color: '#a16207', glyphe: 'couverts',
    sous: ['restaurant', 'cafe', 'fast_food', 'bar', 'pub'] },
];
export const POI_CAT_DE = Object.fromEntries(POI_CATS.flatMap((c) => c.sous.map((s) => [s, c.id])));
export const POI_CAT = Object.fromEntries(POI_CATS.map((c) => [c.id, c]));
export const POI_DEFAUT = ['alimentation', 'sante', 'transports', 'services'];
export const POI_TYPES = {
  bakery: 'Boulangerie', pastry: 'Pâtisserie', supermarket: 'Supermarché', convenience: 'Supérette', deli: 'Épicerie fine',
  butcher: 'Boucherie', greengrocer: 'Primeur', cheese: 'Fromagerie', seafood: 'Poissonnerie', marketplace: 'Marché',
  frozen_food: 'Surgelés', organic: 'Magasin bio', farm: 'Vente à la ferme', confectionery: 'Confiserie',
  pharmacy: 'Pharmacie', doctors: 'Médecin', dentist: 'Dentiste', clinic: 'Clinique', hospital: 'Hôpital',
  physiotherapist: 'Kinésithérapeute', optician: 'Opticien', hearing_aids: 'Audioprothésiste', nursing_home: 'EHPAD',
  bus_stop: 'Arrêt de bus', station: 'Gare', halt: 'Halte ferroviaire', tram_stop: 'Arrêt de tram', ferry_terminal: 'Embarcadère',
  taxi: 'Taxi', train_station_entrance: 'Accès gare', post_office: 'Bureau de poste', bank: 'Banque', atm: 'Distributeur',
  townhall: 'Mairie', police: 'Police', library: 'Bibliothèque', restaurant: 'Restaurant', cafe: 'Café',
  fast_food: 'Restauration rapide', bar: 'Bar', pub: 'Pub',
};
export const fmtDistance = (m) => (m < 10 ? 'moins de 10 m' : m < 1000 ? `${Math.round(m / 10) * 10} m` : `${String((m / 1000).toFixed(1)).replace('.', ',')} km`);

export const niveauNom = (i) => (i === 0 ? 'RDC' : i > 0 ? `R+${i}` : `R${i}`);

/** Niveaux occupés par un logement (un duplex en occupe 2, un triplex 3). */
export function niveauxDe(l) {
  const n = Math.max(1, l.niveaux || 1);
  return Array.from({ length: n }, (_, k) => (l.etage || 0) + k);
}

export function etageLabel(l) {
  const n = Math.max(1, l.niveaux || 1);
  return n > 1 ? `${niveauNom(l.etage)} → ${niveauNom(l.etage + n - 1)}` : niveauNom(l.etage || 0);
}

export function typologie(l) {
  const t = l.pieces ? `T${l.pieces}` : '';
  const n = l.niveaux || 1;
  const s = n === 2 ? 'duplex' : n === 3 ? 'triplex' : n > 3 ? `${n} niveaux` : '';
  return [t, s].filter(Boolean).join(' ');
}

export function titreLogement(l, b) {
  if (l.porte) return `Logement ${l.porte}`;
  return b && b.type === 'maison' ? 'Maison' : 'Logement';
}

/** Adresse sans le code postal ni la ville (« 24 Rue Jules Le Grand »). */
export function rueDe(b) {
  const a = b.adresse || {};
  let s = a.label || '';
  if (a.codePostal && s.includes(a.codePostal)) s = s.slice(0, s.indexOf(a.codePostal)).trim();
  return s || a.label || '';
}

export function nomBatiment(b) {
  return b.nom || `${TYPES[b.type] || 'Bâtiment'} · ${rueDe(b)}`;
}

export function niveauxBatiment(b) {
  const e = b.etages || 0;
  if (e === 0) return 'Plain-pied';
  return `R+${e} · ${e + 1} niveaux`;
}

/** Comptage par statut. */
export function compter(logements) {
  const c = { adapte: 0, travaux: 0, projet: 0, non_adapte: 0 };
  for (const l of logements) if (c[l.statut] != null) c[l.statut]++;
  return c;
}

/** Statut majoritaire ; à égalité, le plus avancé (adapté > travaux > projet > non adapté). */
export function statutDominant(logements) {
  const c = compter(logements);
  let best = null;
  for (const s of STATUTS) if (c[s.id] > 0 && (!best || c[s.id] > c[best])) best = s.id;
  return best;
}

const dateFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
export function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso);
  return isNaN(d) ? iso : dateFmt.format(d);
}
export const aujourdHui = () => new Date().toISOString().slice(0, 10);

const nf1 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
export const fmtNombre = (n) => (n == null || n === '' ? '' : nf1.format(n));
export const fmtSurface = (n) => (n ? `${nf1.format(n)} m²` : '');
export function fmtTaille(o) {
  if (!o) return '';
  if (o < 1024) return `${o} o`;
  if (o < 1024 * 1024) return `${Math.round(o / 1024)} Ko`;
  return `${nf1.format(o / 1024 / 1024)} Mo`;
}

export function uid(prefix) {
  const r = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(16).slice(2) + Date.now().toString(16)).replace(/-/g, '');
  return `${prefix}-${r.slice(0, 12)}`;
}

/** Normalise pour la recherche texte (minuscules, sans accents). */
export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Comparaison « naturelle » (A2 < A10). */
const coll = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });
export const cmp = (a, b) => coll.compare(String(a ?? ''), String(b ?? ''));
