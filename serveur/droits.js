// =============================================================================
// Droits par rôle. Tout le filtrage se fait ici, côté serveur : le site ne reçoit que ce que le rôle autorise.
//
//   visiteur     (sans compte)  logements publiés et disponibles ; pas d'historique, documents, notes ; scan : aperçu fixe
//   utilisateur  (compte)       idem, scan consultable dans la visionneuse (lien temporaire, non téléchargeable)
//   pro          (entreprise / propriétaire) : tout sur ses biens (création, modification, suppression, documents,
//                historique, scans) ; pour les biens des autres, comme un utilisateur
//   admin        tout, sur tous les biens
//
// Un logement appartient à l'organisation indiquée sur le logement (copropriété) ou, à défaut, à celle du bâtiment.
// Le propriétaire d'un bâtiment a la main sur tous les logements de ce bâtiment.
// =============================================================================

export const estAdmin = (q) => q.role === 'admin';
const estPro = (q) => q.role === 'pro' && !!q.orgId;

export function droitsBatiment(q, b) {
  const proprio = estPro(q) && b.organisation_id === q.orgId;
  const complet = estAdmin(q) || proprio;
  return { complet, modifier: complet, supprimer: complet, ajouterLogement: complet };
}

export function droitsLogement(q, l, b) {
  const proprio = estPro(q) && ((l.organisation_id || b.organisation_id) === q.orgId || b.organisation_id === q.orgId);
  const complet = estAdmin(q) || proprio;
  const public_ = !!l.publie && l.occupation === 'disponible';
  return { voir: complet || public_, complet, modifier: complet, supprimer: complet, scan: complet ? 'complet' : q.role === 'visiteur' ? 'apercu' : 'consulter' };
}

const date = (s) => (s ? String(s).slice(0, 10) : '');

/** Fiche logement telle que le demandeur a le droit de la voir (null si invisible). */
export function vueLogement(q, l, b, orgs) {
  const d = droitsLogement(q, l, b);
  if (!d.voir) return null;
  const o = JSON.parse(l.donnees);
  o.id = l.id;
  o.batimentId = l.batiment_id;
  o.occupation = l.occupation || null;
  o.publie = !!l.publie;
  o.majLe = date(l.maj_le) || o.majLe || '';
  // propriétaire visible de tous (filtre de la carte) : nom d'une entreprise, jamais celui d'un particulier
  const orgId = l.organisation_id || b.organisation_id;
  const org = orgId && orgs ? orgs.get(orgId) : null;
  o.proprietaire = !org ? { cle: 'aucun', type: 'aucun', nom: '' }
    : org.type === 'entreprise' ? { cle: org.id, type: 'entreprise', nom: org.nom }
      : { cle: 'particulier', type: 'particulier', nom: '' };
  if (d.complet) {
    const org = l.organisation_id || b.organisation_id;
    o.organisationId = org || null;
    o.organisationLogement = l.organisation_id || null;
    o.organisationNom = org && orgs ? orgs.get(org)?.nom || '' : '';
  } else {
    delete o.historique; delete o.documents; delete o.notes;
    if (o.scan) {
      // pas d'adresse du fichier : le scan se demande par /api/logements/<id>/scan (lien temporaire, compte requis)
      const s = o.scan;
      o.scan = { format: s.format, taille: s.taille, date: s.date, note: s.note, apercus: s.apercus || [], consultable: d.scan === 'consulter' };
    }
  }
  o._droits = { complet: d.complet, modifier: d.modifier, supprimer: d.supprimer, scan: d.scan };
  return o;
}

/** Fiche bâtiment : visible si le demandeur en a la charge ou s'il voit au moins un de ses logements. */
export function vueBatiment(q, b, nbLogementsVisibles, orgs) {
  const d = droitsBatiment(q, b);
  if (!d.complet && nbLogementsVisibles === 0) return null;
  const o = JSON.parse(b.donnees);
  o.id = b.id;
  o.majLe = date(b.maj_le) || o.majLe || '';
  if (d.complet) {
    o.organisationId = b.organisation_id || null;
    o.organisationNom = b.organisation_id && orgs ? orgs.get(b.organisation_id)?.nom || '' : '';
  } else delete o.notes;
  o._droits = d;
  return o;
}

/** Références de fichiers (« f:<id> ») contenues dans une fiche. */
export function referencesFichiers(obj) {
  const out = new Set();
  JSON.stringify(obj || {}).replace(/"f:([a-z0-9-]+)"/gi, (_, id) => out.add(id));
  return out;
}
