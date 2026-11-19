// Filtres : ils pilotent à la fois la carte et la liste.
// Barre latérale : loyer, occupation, statut PMR, propriétaire, bouton « Tous les filtres ».
// Grand panneau : filtres généraux et critères d'accessibilité (bâtiment / logement).
import { STATUTS, OCCUPATIONS, OCCUPATION, compterOccupation, niveauNom, niveauxDe, norm, cmp, compter, POI_CATS } from './model.js';
import { esc, pastillePoi, icon, debounce } from './ui.js';
import { criteresDe, okNiveau, exclusionsDe, cleEtat, cleSous, cleEquip } from './criteres.js';

/**
 * Section « Commerces et services » : affichage sur la carte (n'agit pas sur la liste des logements).
 * pois = { visible: bool, cats: Set(id) }
 */
export function renderCouches(el, pois, onChange) {
  el.innerHTML = `<div class="sec">
    <div class="sec-h"><span>Commerces et services</span>
      <label class="sw" title="Afficher sur la carte"><span class="sr">Afficher les commerces et services sur la carte</span><input type="checkbox" data-poi-vis${pois.visible ? ' checked' : ''}><i></i></label></div>
    <ul class="checklist${pois.visible ? '' : ' off'}">${POI_CATS.map((c) => `<li><label class="chk"><input type="checkbox" data-poi="${c.id}"${pois.cats.has(c.id) ? ' checked' : ''}${pois.visible ? '' : ' disabled'}>${pastillePoi(c, 18)}<span class="t">${esc(c.label)}</span></label></li>`).join('')}</ul>
    <div class="meta small">Visibles en zoomant sur la carte. Source : OpenStreetMap.</div>
  </div>`;
  el.onchange = (e) => {
    if (e.target.matches('[data-poi-vis]')) {
      pois.visible = e.target.checked;
      el.querySelector('.checklist').classList.toggle('off', !pois.visible);
      el.querySelectorAll('[data-poi]').forEach((c) => (c.disabled = !pois.visible));
    } else if (e.target.matches('[data-poi]')) {
      if (e.target.checked) pois.cats.add(e.target.dataset.poi); else pois.cats.delete(e.target.dataset.poi);
    } else return;
    onChange();
  };
}

// ---------------------------------------------------------------- état des filtres
export function filtresVides() {
  return {
    q: '', statuts: new Set(STATUTS.map((s) => s.id)), type: '', ville: '', etage: '', scan: '',
    loyer: { min: null, max: null }, // null = pas de borne : aucun filtre de loyer à l'ouverture
    occupation: new Set(OCCUPATIONS.map((o) => o.id)), // disponible et occupé cochés à l'ouverture
    proprietaires: new Set(), // propriétaires décochés (clé : id d'entreprise, « particulier » ou « aucun ») ; vide = tous
    exclus: new Set(), // critères d'accessibilité décochés : tout est coché au départ
  };
}
const loyerBorne = (f) => f.loyer.min != null || f.loyer.max != null;

/** Réglages actifs dans le grand panneau (généraux + exclusions d'accessibilité). */
export function nbFiltresPanneau(f) {
  return (f.q ? 1 : 0) + ['type', 'ville', 'etage', 'scan'].filter((k) => f[k] !== '').length + f.exclus.size;
}
export function nbFiltresActifs(f) {
  return nbFiltresPanneau(f) + (f.statuts.size < STATUTS.length ? 1 : 0) + (loyerBorne(f) ? 1 : 0) + (f.occupation.size < OCCUPATIONS.length ? 1 : 0) + (f.proprietaires.size ? 1 : 0);
}

/** Propriétaires présents parmi les logements visibles : particuliers, entreprises (par nom), sans propriétaire. */
export const cleProprietaire = (l) => l.proprietaire?.cle || 'aucun';
export function proprietairesDe(logements) {
  const m = new Map();
  for (const l of logements) {
    const p = l.proprietaire || { cle: 'aucun', type: 'aucun' };
    if (!m.has(p.cle)) m.set(p.cle, { cle: p.cle, type: p.type, label: p.type === 'entreprise' ? p.nom : p.type === 'particulier' ? 'Particuliers' : 'Sans propriétaire' });
  }
  const ordre = { particulier: 0, entreprise: 1, aucun: 2 };
  return [...m.values()].sort((a, b) => ordre[a.type] - ordre[b.type] || cmp(a.label, b.label));
}

/** Bornes du curseur de loyer (arrondies à 50 €), d'après les logements renseignés. */
export function bornesLoyer(store) {
  const v = store.logements.map((l) => l.loyer).filter((x) => typeof x === 'number');
  if (!v.length) return null;
  const min = Math.floor(Math.min(...v) / 50) * 50, max = Math.ceil(Math.max(...v) / 50) * 50;
  return { min, max: max > min ? max : min + 50 };
}

/** Applique les filtres. Renvoie les logements retenus et les bâtiments à afficher. */
export function filtrer(store, f) {
  const q = norm(f.q).trim();
  const motsQ = q ? q.split(/\s+/) : [];
  const ex = f.exclus;
  const filtreLogement = f.statuts.size < STATUTS.length || f.occupation.size < OCCUPATIONS.length || f.proprietaires.size > 0 || f.etage !== '' || f.scan !== '' || loyerBorne(f) || exclusionsDe('logement', ex) > 0;
  const parBatiment = new Map();
  const batiments = [];
  const logements = [];
  const tousStatuts = []; // mêmes filtres sauf le statut : sert aux compteurs des cases de statut
  const toutesOcc = []; // mêmes filtres sauf l'occupation : compteurs des cases d'occupation
  const tousProp = []; // mêmes filtres sauf le propriétaire : compteurs des cases de propriétaire

  for (const b of store.batiments) {
    if (f.type && b.type !== f.type) continue;
    if (f.ville && (b.adresse?.ville || '') !== f.ville) continue;
    if (!okNiveau(b, 'batiment', ex)) continue;
    const texteB = norm([b.nom, b.adresse?.label, b.notes, b.type].join(' '));
    const base = store.logementsDe(b.id).filter((l) => {
      if (f.etage !== '' && !niveauxDe(l).includes(+f.etage)) return false;
      if (f.scan && !!l.scan !== (f.scan === 'oui')) return false;
      // loyer : un logement sans loyer renseigné reste affiché
      if (typeof l.loyer === 'number') {
        if (f.loyer.min != null && l.loyer < f.loyer.min) return false;
        if (f.loyer.max != null && l.loyer > f.loyer.max) return false;
      }
      if (!okNiveau(l, 'logement', ex)) return false;
      if (motsQ.length) {
        const t = texteB + ' ' + norm([l.porte, l.notes, `t${l.pieces}`, OCCUPATION[l.occupation]?.label, ...(l.infos || []).map((i) => `${i.label} ${i.valeur}`), ...(l.contacts || []).map((c) => `${c.role} ${c.nom}`)].join(' '));
        if (!motsQ.every((m) => t.includes(m))) return false;
      }
      return true;
    });
    const okStatut = (l) => f.statuts.has(l.statut);
    const okOcc = (l) => !l.occupation || f.occupation.has(l.occupation); // non renseignée : toujours affiché
    const okProp = (l) => !f.proprietaires.has(cleProprietaire(l));
    tousStatuts.push(...base.filter((l) => okOcc(l) && okProp(l)));
    toutesOcc.push(...base.filter((l) => okStatut(l) && okProp(l)));
    tousProp.push(...base.filter((l) => okStatut(l) && okOcc(l)));
    const ls = base.filter((l) => okStatut(l) && okOcc(l) && okProp(l));
    const total = store.logementsDe(b.id).length;
    const videOk = total === 0 && !filtreLogement && (!motsQ.length || motsQ.every((m) => texteB.includes(m)));
    if (ls.length || videOk) {
      batiments.push(b);
      parBatiment.set(b.id, ls);
      logements.push(...ls);
    }
  }
  return { batiments, logements, parBatiment, compte: compter(logements), compteStatuts: compter(tousStatuts), compteOccupation: compterOccupation(toutesOcc), compteProprietaires: compterProprietaires(tousProp) };
}
function compterProprietaires(ls) {
  const c = {};
  for (const l of ls) { const k = `p:${cleProprietaire(l)}`; c[k] = (c[k] || 0) + 1; }
  return c;
}

// ---------------------------------------------------------------- barre latérale : loyer, occupation, statut, bouton du panneau
const fmtEuros = (v) => `${Number(v).toLocaleString('fr-FR')} €`;

export function renderFiltres(el, store, f, onChange, { ouvrirPanneau } = {}) {
  const bornes = bornesLoyer(store);
  const tous = f.statuts.size === STATUTS.length;
  const vMin = f.loyer.min ?? bornes?.min, vMax = f.loyer.max ?? bornes?.max;
  const props = proprietairesDe(store.logements);

  el.innerHTML = `
    ${bornes ? `<div class="sec" data-loyer>
      <div class="sec-h"><span>Loyer charges comprises</span><button type="button" class="link" data-loyer-reset${loyerBorne(f) ? '' : ' hidden'}>Réinitialiser</button></div>
      <div class="range"><div class="range-track"></div><div class="range-fill"></div>
        <input type="range" data-lmin min="${bornes.min}" max="${bornes.max}" step="10" value="${vMin}" aria-label="Loyer minimum">
        <input type="range" data-lmax min="${bornes.min}" max="${bornes.max}" step="10" value="${vMax}" aria-label="Loyer maximum"></div>
      <div class="range-v"><span data-vmin></span><span data-vmax></span></div>
      <div class="meta small">Les logements sans loyer renseigné restent affichés.</div>
    </div>` : ''}
    <div class="sec"${['pro', 'admin'].includes(store.role?.()) ? '' : ' hidden'}>
      <div class="sec-h"><span>Occupation</span></div>
      <ul class="checklist">${OCCUPATIONS.map((o) => `<li><label class="chk"><input type="checkbox" data-occ="${o.id}"${f.occupation.has(o.id) ? ' checked' : ''}><span class="occ-dot o-${o.id}"></span><span class="t">${esc(o.label)} <span class="meta">· ${esc(o.desc.toLowerCase())}</span></span><span class="n" data-n="${o.id}"></span></label></li>`).join('')}</ul>
    </div>
    <div class="sec">
      <div class="sec-h"><span>Statut PMR</span><button type="button" class="link" data-tous>${tous ? 'Tout désélectionner' : 'Tout sélectionner'}</button></div>
      <ul class="checklist">${STATUTS.map((s) => `<li><label class="chk"><input type="checkbox" data-statut="${s.id}"${f.statuts.has(s.id) ? ' checked' : ''}><span class="sw-c" style="background:${s.color}"></span><span class="t">${esc(s.label)}</span><span class="n" data-n="${s.id}"></span></label></li>`).join('')}</ul>
    </div>
    ${props.length > 1 ? `<div class="sec">
      <div class="sec-h"><span>Propriétaire</span><button type="button" class="link" data-tous-prop>${f.proprietaires.size ? 'Tout sélectionner' : 'Tout désélectionner'}</button></div>
      <ul class="checklist">${props.map((p) => `<li><label class="chk"><input type="checkbox" data-prop="${esc(p.cle)}"${f.proprietaires.has(p.cle) ? '' : ' checked'}>${icon(p.type === 'entreprise' ? 'building' : p.type === 'particulier' ? 'user' : 'help', 15)}<span class="t">${esc(p.label)}</span><span class="n" data-n="p:${esc(p.cle)}"></span></label></li>`).join('')}</ul>
    </div>` : ''}
    <div class="sec">
      <button type="button" class="tf-btn" data-panneau>${icon('filter', 18)}<span class="grow"><b>Tous les filtres</b><span class="meta">Général et accessibilité du bâtiment et du logement</span></span><span class="tf-n" data-nbp hidden></span></button>
    </div>`;

  const majLoyer = () => {
    const box = el.querySelector('[data-loyer]');
    if (!box) return;
    const a = box.querySelector('[data-lmin]'), b = box.querySelector('[data-lmax]');
    const p = (v) => ((v - bornes.min) / (bornes.max - bornes.min)) * 100;
    box.querySelector('.range-fill').style.left = `${p(+a.value)}%`;
    box.querySelector('.range-fill').style.right = `${100 - p(+b.value)}%`;
    const libre = !loyerBorne(f);
    box.querySelector('[data-vmin]').textContent = libre ? 'Tous les loyers' : fmtEuros(a.value);
    box.querySelector('[data-vmax]').textContent = libre ? `${fmtEuros(bornes.min)} – ${fmtEuros(bornes.max)}` : fmtEuros(b.value);
    box.querySelector('[data-loyer-reset]').hidden = libre;
  };
  majLoyer();
  majNbPanneau(el, f);
  const appliquer = debounce(onChange, 60);

  // affectation directe : le panneau est redessiné souvent, les gestionnaires ne doivent pas s'empiler
  el.oninput = (e) => {
    const a = el.querySelector('[data-lmin]'), b = el.querySelector('[data-lmax]');
    if (!a || (e.target !== a && e.target !== b)) return;
    if (+a.value > +b.value - 10) { if (e.target === a) a.value = +b.value - 10; else b.value = +a.value + 10; }
    f.loyer.min = +a.value <= bornes.min ? null : +a.value;
    f.loyer.max = +b.value >= bornes.max ? null : +b.value;
    majLoyer();
    appliquer();
  };
  el.onchange = (e) => {
    const pr = e.target.closest('[data-prop]');
    if (pr) {
      if (pr.checked) f.proprietaires.delete(pr.dataset.prop); else f.proprietaires.add(pr.dataset.prop);
      el.querySelector('[data-tous-prop]').textContent = f.proprietaires.size ? 'Tout sélectionner' : 'Tout désélectionner';
      onChange();
      return;
    }
    const o = e.target.closest('[data-occ]');
    if (o) {
      if (o.checked) f.occupation.add(o.dataset.occ); else f.occupation.delete(o.dataset.occ);
      onChange();
      return;
    }
    const c = e.target.closest('[data-statut]');
    if (!c) return;
    if (c.checked) f.statuts.add(c.dataset.statut); else f.statuts.delete(c.dataset.statut);
    majTous();
    onChange();
  };
  el.onclick = (e) => {
    if (e.target.closest('[data-panneau]')) { if (ouvrirPanneau) ouvrirPanneau(); return; }
    if (e.target.closest('[data-loyer-reset]')) {
      f.loyer = { min: null, max: null };
      el.querySelector('[data-lmin]').value = bornes.min;
      el.querySelector('[data-lmax]').value = bornes.max;
      majLoyer();
      onChange();
      return;
    }
    if (e.target.closest('[data-tous-prop]')) {
      const tout = f.proprietaires.size === 0;
      f.proprietaires = new Set(tout ? props.map((p) => p.cle) : []);
      el.querySelectorAll('[data-prop]').forEach((c) => (c.checked = !tout));
      e.target.closest('[data-tous-prop]').textContent = tout ? 'Tout sélectionner' : 'Tout désélectionner';
      onChange();
      return;
    }
    if (!e.target.closest('[data-tous]')) return;
    const toutCoche = f.statuts.size === STATUTS.length;
    f.statuts = new Set(toutCoche ? [] : STATUTS.map((s) => s.id));
    el.querySelectorAll('[data-statut]').forEach((c) => (c.checked = !toutCoche));
    majTous();
    onChange();
  };
  function majTous() {
    el.querySelector('[data-tous]').textContent = f.statuts.size === STATUTS.length ? 'Tout désélectionner' : 'Tout sélectionner';
  }
}

/** Pastille du bouton « Tous les filtres » : nombre de réglages actifs dans le panneau. */
export function majNbPanneau(el, f) {
  const n = nbFiltresPanneau(f), b = el.querySelector('[data-nbp]');
  if (!b) return;
  b.textContent = n;
  b.hidden = !n;
}

/** Met à jour les compteurs affichés à côté des statuts et des cases d'occupation. */
export function majCompteurs(el, compte) {
  el.querySelectorAll('[data-n]').forEach((n) => (n.textContent = compte[n.dataset.n] || 0));
}

// ---------------------------------------------------------------- grand panneau « Tous les filtres »
// Pastilles : vert = Oui / Accessible inclus, rouge = Non / Non accessible inclus, gris = exclu.
function pastille(f, cle, label, sens) {
  const exclu = f.exclus.has(cle);
  return `<button type="button" class="pf-chip ${exclu ? 'off' : sens}" data-cle="${cle}" data-sens="${sens}" aria-pressed="${!exclu}" title="${exclu ? 'Exclu : cliquer pour inclure' : 'Inclus : cliquer pour exclure'}">${esc(label)}</button>`;
}
const paire = (f, c, s) => `<span class="pf-chips">${pastille(f, cleSous(c.id, s.id, 'oui'), 'Oui', 'oui')}${pastille(f, cleSous(c.id, s.id, 'non'), 'Non', 'non')}</span>`;

function carteCritere(f, c) {
  let sous = '';
  if (c.equipements) sous = `<div class="pf-row eq"><span class="meta">Équipements d’accès</span><span class="pf-chips">${c.equipements.map((e) => pastille(f, cleEquip(c.id, e.id), e.label, 'oui')).join('')}</span></div>`;
  else if (c.groupes) sous = c.groupes.map((g) => `<div class="pf-grp">${esc(g.label)}</div>${g.sous.map((s) => `<div class="pf-row"><span>${esc(s.label)}</span>${paire(f, c, s)}</div>`).join('')}`).join('');
  else sous = (c.sous || []).map((s) => `<div class="pf-row"><span>${esc(s.label)}</span>${paire(f, c, s)}</div>`).join('');
  const sansOui = f.exclus.has(cleEtat(c.id, 'oui'));
  return `<div class="pf-card${sansOui ? ' sans-oui' : ''}" data-cat="${c.id}">
    <div class="pf-card-h"><b>${esc(c.label)}${c.note ? ` <span class="meta">(${esc(c.note)})</span>` : ''}</b><span class="pf-chips">${pastille(f, cleEtat(c.id, 'oui'), 'Accessible', 'oui')}${pastille(f, cleEtat(c.id, 'non'), 'Non accessible', 'non')}</span></div>
    ${sous ? `<div class="pf-sub">${sous}</div>` : ''}
  </div>`;
}

export function renderPanneau(dlg, store, f, onChange) {
  const villes = [...new Set(store.batiments.map((b) => b.adresse?.ville).filter(Boolean))].sort(cmp);
  if (f.ville && !villes.includes(f.ville)) villes.push(f.ville);
  const maxEtage = Math.max(0, ...store.batiments.map((b) => b.etages || 0), ...store.logements.map((l) => (l.etage || 0) + (l.niveaux || 1) - 1));
  const minEtage = Math.min(0, ...store.logements.map((l) => l.etage || 0));
  const etages = [];
  for (let i = minEtage; i <= maxEtage; i++) etages.push(i);
  const select = (k, label, opts) => `<label class="fsel"><span>${label}</span><select data-k="${k}">${opts.map(([v, t]) => `<option value="${esc(v)}"${String(f[k]) === String(v) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;

  dlg.innerHTML = `<div class="pf">
    <header class="pf-h"><h2>Tous les filtres</h2><span class="meta" data-pf-etat></span>
      <button type="button" class="iconbtn ghost" data-pf-fermer aria-label="Fermer">${icon('x', 18)}</button></header>
    <div class="pf-b">
      <section class="pf-gen"><h3>Général</h3><div class="pf-grid">
        <label class="fsel pf-q"><span>Mot-clé</span><input type="search" data-q value="${esc(f.q)}" placeholder="Nom, rue, n° de porte, contact…"></label>
        ${select('ville', 'Ville', [['', 'Toutes'], ...villes.map((v) => [v, v])])}
        ${select('type', 'Type de bâtiment', [['', 'Tous'], ['maison', 'Maison'], ['immeuble', 'Immeuble']])}
        ${select('etage', 'Étage', [['', 'Tous'], ...etages.map((i) => [String(i), niveauNom(i)])])}
        ${select('scan', 'Scan 3D', [['', 'Indifférent'], ['oui', 'Disponible'], ['non', 'Absent']])}
      </div></section>
      <div class="pf-legende meta"><span class="pf-chip oui">Oui</span><span class="pf-chip non">Non</span><span>inclus</span><span class="pf-chip off">Gris</span><span>exclu. Un logement dont l’information n’est pas renseignée reste affiché.</span></div>
      <div class="pf-cols">
        <section class="pf-col"><h3>Accessibilité du bâtiment</h3>${criteresDe('batiment').map((c) => carteCritere(f, c)).join('')}</section>
        <section class="pf-col"><h3>Accessibilité du logement</h3>${criteresDe('logement').map((c) => carteCritere(f, c)).join('')}</section>
      </div>
    </div>
    <footer class="pf-f"><button type="button" class="link" data-pf-reset>Tout réinitialiser</button><button type="button" class="btn primary" data-pf-ok>Afficher les logements</button></footer>
  </div>`;

  let t;
  dlg.oninput = (e) => {
    if (!e.target.matches('[data-q]')) return;
    clearTimeout(t);
    t = setTimeout(() => { f.q = e.target.value; onChange(); }, 150);
  };
  dlg.onchange = (e) => {
    if (e.target.matches('select[data-k]')) { f[e.target.dataset.k] = e.target.value; onChange(); }
  };
  dlg.onclick = (e) => {
    // clic sur le fond (hors du panneau) ou sur Fermer / Afficher : on ferme
    if (e.target === dlg || e.target.closest('[data-pf-fermer], [data-pf-ok]')) { dlg.close(); return; }
    if (e.target.closest('[data-pf-reset]')) {
      Object.assign(f, { q: '', type: '', ville: '', etage: '', scan: '' });
      f.exclus.clear();
      renderPanneau(dlg, store, f, onChange);
      onChange();
      return;
    }
    const b = e.target.closest('.pf-chip[data-cle]');
    if (!b) return;
    const cle = b.dataset.cle;
    if (f.exclus.has(cle)) f.exclus.delete(cle); else f.exclus.add(cle);
    const exclu = f.exclus.has(cle);
    b.className = `pf-chip ${exclu ? 'off' : b.dataset.sens}`;
    b.setAttribute('aria-pressed', !exclu);
    b.title = exclu ? 'Exclu : cliquer pour inclure' : 'Inclus : cliquer pour exclure';
    const carte = b.closest('.pf-card');
    carte.classList.toggle('sans-oui', f.exclus.has(cleEtat(carte.dataset.cat, 'oui')));
    onChange();
  };
}

/** Met à jour le pied du panneau (nombre de logements) et son résumé. */
export function majPanneau(dlg, f, nbLogements) {
  const ok = dlg.querySelector('[data-pf-ok]');
  if (!ok) return;
  ok.textContent = `Afficher ${nbLogements} logement${nbLogements > 1 ? 's' : ''}`;
  const n = nbFiltresPanneau(f);
  dlg.querySelector('[data-pf-etat]').textContent = n ? `${n} réglage${n > 1 ? 's' : ''} actif${n > 1 ? 's' : ''}` : 'Tout est inclus';
}
