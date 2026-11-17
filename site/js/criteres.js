// =============================================================================
// Critères d'accessibilité (document « claude OC3 », Corentin, 17/11/2026).
// Chaque catégorie : accessible / non accessible, puis des sous-critères Oui / Non,
// et des « + info » (textes libres, autant que nécessaire) saisis dans les formulaires.
// niveau : où la catégorie se renseigne (fiche bâtiment ou fiche logement).
// Le parking est privé, donc par logement.
// =============================================================================

export const CRITERES = [
  // ---------------------------------------------------------------- bâtiment
  {
    id: 'acces', niveau: 'batiment', label: 'Accessibilité du bâtiment',
    // équipements d'accès (cases), + équipements ajoutés à la main dans le formulaire
    equipements: [
      { id: 'escalier_ext', label: 'Escalier extérieur' },
      { id: 'rampe_ext', label: 'Rampe d’accès extérieure' },
    ],
  },
  {
    id: 'entree', niveau: 'batiment', label: 'Entrée du bâtiment',
    sous: [
      { id: 'porte90', label: 'Largeur de porte ≥ 0,90 m' },
      { id: 'interphone', label: 'Interphone' },
      { id: 'boucle', label: 'Boucle magnétique' },
    ],
  },
  {
    id: 'communs', niveau: 'batiment', label: 'Parties communes',
    sous: [
      { id: 'largeur_escalier', label: 'Largeur d’escalier' },
      { id: 'boite_lettres', label: 'Boîte aux lettres accessible' },
    ],
  },
  {
    id: 'escalier', niveau: 'batiment', label: 'Escalier',
    sous: [
      { id: 'largeur120', label: 'Largeur 1,20 m' },
      { id: 'eclairage', label: 'Éclairage adapté' },
      { id: 'main_courante', label: 'Main courante continue' },
    ],
  },
  { id: 'ascenseur', niveau: 'batiment', label: 'Ascenseur', note: 'Norme à vérifier', sous: [] },

  // ---------------------------------------------------------------- logement
  {
    id: 'parking', niveau: 'logement', label: 'Parking',
    sous: [
      { id: 'meme_niveau', label: 'Même niveau que le logement' },
      { id: 'par_ascenseur', label: 'Accessible par ascenseur' },
    ],
  },
  {
    id: 'interieur', niveau: 'logement', label: 'Intérieur du logement',
    sous: [
      { id: 'couloir90', label: 'Couloir > 0,90 m' },
      { id: 'portes90', label: 'Portes > 0,90 m' },
    ],
  },
  { id: 'escalier_log', niveau: 'logement', label: 'Escalier du logement', sous: [] },
  {
    id: 'unite_vie', niveau: 'logement', label: 'Unité de vie',
    groupes: [
      { label: 'Cuisine', sous: [{ id: 'cuisine_passage', label: 'Passage > 1,50 m' }, { id: 'plan_travail', label: 'Plan de travail entre 0,70 et 0,80 m' }] },
      { label: 'Chambre', sous: [{ id: 'cote_lit', label: 'Largeur côté lit > 0,90 m' }] },
      { label: 'Salle de bain', sous: [{ id: 'sdb_manoeuvre', label: 'Espace de manœuvre' }, { id: 'sdb_ressaut', label: 'Ressaut double < 2 cm' }, { id: 'lavabo', label: 'Lavabo accessible' }, { id: 'douche', label: 'Douche 0,90 × 1,20 m' }] },
      { label: 'WC', sous: [{ id: 'wc_usage', label: 'Espace d’usage' }] },
      { label: 'Séjour', sous: [{ id: 'sejour', label: 'Séjour accessible' }] },
    ],
  },
  {
    id: 'balcon', niveau: 'logement', label: 'Balcon, terrasse',
    sous: [
      { id: 'balcon_porte80', label: 'Porte d’accès > 0,80 m' },
      { id: 'balcon_ressaut', label: 'Seuil sans ressaut' },
    ],
  },
];

/** Tous les sous-critères d'une catégorie (à plat, groupes compris). */
export const sousDe = (c) => c.sous || (c.groupes || []).flatMap((g) => g.sous) || [];
export const CRITERE = Object.fromEntries(CRITERES.map((c) => [c.id, c]));
export const criteresDe = (niveau) => CRITERES.filter((c) => c.niveau === niveau);

/*
 * Données saisies, sur b.acc (catégories « batiment ») et l.acc (catégories « logement ») :
 *   acc[categorie] = { etat: 'oui' | 'non' | null,          accessible / non accessible / non renseigné
 *                      sous: { [sousCritere]: 'oui' | 'non' },
 *                      infos: { [sousCritere | '_']: [texte, …] },   « + info » ('_' = au niveau de la catégorie)
 *                      equip: [idEquipement], perso: [{ label, ok }] }   accès au bâtiment
 *
 * Filtres : tout est inclus au départ ; on mémorise les exclusions, sous forme de clés
 *   `${cat}:etat:${oui|non}`, `${cat}:${sous}:${oui|non}`, `${cat}:equip:${id}`.
 * Une information non renseignée ne fait jamais disparaître un logement (« dans le doute, on affiche »).
 */
export const cleEtat = (cat, v) => `${cat}:etat:${v}`;
export const cleSous = (cat, s, v) => `${cat}:${s}:${v}`;
export const cleEquip = (cat, e) => `${cat}:equip:${e}`;

export function accOk(rec, c, exclus) {
  if (!rec || !rec.etat) return true;
  if (exclus.has(cleEtat(c.id, rec.etat))) return false;
  if (rec.etat !== 'oui') return true;
  for (const s of sousDe(c)) {
    const v = rec.sous && rec.sous[s.id];
    if (v && exclus.has(cleSous(c.id, s.id, v))) return false;
  }
  // équipements d'accès : il suffit qu'un équipement du bâtiment reste coché
  if (c.equipements && rec.equip && rec.equip.length && rec.equip.every((e) => exclus.has(cleEquip(c.id, e)))) return false;
  return true;
}

/** Vrai si l'objet (bâtiment ou logement) passe toutes les catégories de son niveau. */
export function okNiveau(obj, niveau, exclus) {
  if (!exclus.size) return true;
  const acc = (obj && obj.acc) || {};
  return criteresDe(niveau).every((c) => accOk(acc[c.id], c, exclus));
}

/** Y a-t-il des exclusions sur les catégories d'un niveau ? */
export const exclusionsDe = (niveau, exclus) => [...exclus].filter((k) => CRITERE[k.split(':')[0]]?.niveau === niveau).length;
