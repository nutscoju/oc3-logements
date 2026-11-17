// Rapport PDF : rubriques disponibles et mises en page (partagé entre la fenêtre d'export et la page rapport).

export const SECTIONS = {
  l: [
    { id: 'ident', label: 'Identification du logement', fixe: true },
    { id: 'acc_log', label: 'Accessibilité du logement' },
    { id: 'acc_bat', label: 'Accessibilité du bâtiment' },
    { id: 'scan', label: 'Relevé 3D (vues fixes et QR code)' },
    { id: 'photos', label: 'Photos (logement et bâtiment)' },
    { id: 'situation', label: 'Plan de situation' },
    { id: 'proximite', label: 'Commerces et services à proximité' },
    { id: 'contacts', label: 'Contacts' },
    { id: 'infos', label: 'Informations complémentaires' },
    { id: 'documents', label: 'Documents et plans' },
    { id: 'historique', label: 'Historique' },
    { id: 'notes', label: 'Notes' },
  ],
  b: [
    { id: 'ident', label: 'Identification du bâtiment', fixe: true },
    { id: 'acc_bat', label: 'Accessibilité du bâtiment' },
    { id: 'logements', label: 'Logements (par étage)' },
    { id: 'photos', label: 'Photos' },
    { id: 'situation', label: 'Plan de situation' },
    { id: 'proximite', label: 'Commerces et services à proximité' },
    { id: 'contacts', label: 'Contacts (gestionnaires, intervenants)' },
    { id: 'notes', label: 'Notes' },
  ],
};

export const MISES = [
  { id: 'fiche', label: 'Fiche technique', desc: 'En-tête, chiffres clés, rubriques numérotées. Le format de référence.' },
  { id: 'dossier', label: 'Dossier', desc: 'Page de garde avec visuel, puis une rubrique par bloc avec titre en marge.' },
  { id: 'synthese', label: 'Synthèse', desc: 'Une à deux pages denses, en deux colonnes, pour une lecture rapide.' },
];

export const ORG_DEFAUT = 'OC³ Logements';

/** Adresse de la page rapport pour un logement (t = 'l') ou un bâtiment (t = 'b'). */
export function urlRapport({ t, id, sections, mise, org, imprimer = true }) {
  const p = new URLSearchParams({ t, id, s: [...sections].join(','), m: mise, org: org || ORG_DEFAUT });
  if (imprimer) p.set('imprimer', '1');
  return `rapport.html?${p}`;
}

/**
 * Adresse publique du site, utilisée pour les QR codes quand le rapport est édité en local (localhost) :
 * un QR code vers localhost ne s'ouvrirait sur aucun autre appareil. À ajuster si le domaine Cloudflare diffère.
 */
export const URL_SITE = 'https://oc3-logements.pages.dev/';
const HOTE_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost|.+\.test|)$/;
export const baseSite = () => (HOTE_LOCAL.test(location.hostname) ? URL_SITE : new URL('./', location.href).href);

/** Lien qui ouvre la fiche du logement avec le scan 3D déjà chargé. */
export const lienScan = (id) => `${baseSite()}#/l/${encodeURIComponent(id)}/scan`;
