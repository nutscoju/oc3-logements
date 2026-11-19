// =============================================================================
// OC³ Logements. Point d'entrée : état, routage, vues carte / liste, panneau, compte.
// Routes (hash) : #/b/<id> · #/l/<id> · #/l/<id>/scan (scan 3D ouvert d'office, lien des QR codes du rapport)
//                 #/b/nouveau · #/l/nouveau?b=<id>&scan=<url> · #/b/<id>/modifier · #/l/<id>/modifier
//                 #/connexion · #/inscription · #/lien/<jeton> · #/compte · #/favoris · #/mes-biens · #/admin/<onglet>
// =============================================================================
import { createStore } from './store.js';
import { filtresVides, filtrer, renderFiltres, renderCouches, renderPanneau, majPanneau, majNbPanneau, majCompteurs, nbFiltresActifs } from './filters.js';
import { createMap } from './map.js';
import { renderListe, exporterCSV } from './list.js';
import { ficheBatiment, ficheLogement } from './fiche.js';
import { formBatiment, formLogement } from './form.js';
import { brancherRecherche } from './search.js';
import { ouvrirExport } from './export.js';
import { api } from './api.js';
import { pageConnexion, pageInscription, pageLien, pageCompte, pageFavoris, pageMesBiens, libelleRole } from './compte.js';
import { pageAdmin } from './admin.js';
import { STATUTS, nomBatiment, rueDe, TYPES, niveauxBatiment, POI_CATS, POI_DEFAUT } from './model.js';
import { $, esc, toast, menu, barreStatuts, debounce } from './ui.js';

const lire = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const ecrire = (k, v) => { try { localStorage.setItem(k, v); } catch { /* rien */ } };

const etat = {
  vue: lire('cartepmr.vue', 'carte'),
  theme: lire('cartepmr.theme', 'auto'),
  tri: { key: 'statut', dir: 'asc' },
  filtres: filtresVides(),
  res: null,
  nettoyer: null,
  selection: null,
  forcerVol: false,
  pois: lirePois(),
};
function lirePois() {
  try {
    const o = JSON.parse(localStorage.getItem('cartepmr.pois'));
    if (o && Array.isArray(o.cats)) return { visible: o.visible !== false, cats: new Set(o.cats.filter((c) => POI_CATS.some((p) => p.id === c))) };
  } catch { /* rien */ }
  return { visible: true, cats: new Set(POI_DEFAUT) };
}
function sauverPois() { ecrire('cartepmr.pois', JSON.stringify({ visible: etat.pois.visible, cats: [...etat.pois.cats] })); }
const store = createStore();
let carte = null;

const mobile = () => window.matchMedia('(max-width: 899px)').matches;
const panneauOuvert = () => $('#panel').classList.contains('on');

// ---------------------------------------------------------------- thème clair / sombre
const themeEffectif = () => (etat.theme === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : etat.theme);
function appliquerTheme() {
  if (etat.theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = etat.theme;
  carte?.setTheme(themeEffectif());
}
const NOM_THEME = { auto: 'automatique', light: 'clair', dark: 'sombre' };

// ---------------------------------------------------------------- barre latérale (repliable sur ordinateur, feuille sur téléphone)
function afficherFiltres(oui) {
  if (mobile()) document.body.classList.toggle('filtres-on', oui);
  else {
    document.body.classList.toggle('side-off', !oui);
    ecrire('cartepmr.filtres', oui ? 'ouverts' : 'masques');
    const v = parseInt(document.documentElement.style.getPropertyValue('--panel'), 10);
    if (v) appliquerLargeur(v); // le panneau ne doit pas recouvrir les filtres rouverts
  }
}
const paddingCarte = () => {
  if (mobile()) return { top: 60, bottom: 60 };
  const p = { top: 60 };
  if (!document.body.classList.contains('side-off')) p.left = $('#sidebar').offsetWidth + 24;
  if (panneauOuvert()) p.right = $('#panel').offsetWidth + 24;
  // panneau très large : la carte est presque masquée, on ne la décale plus
  if ((p.left || 0) + (p.right || 0) > window.innerWidth - 240) delete p.right;
  return p;
};

// ---------------------------------------------------------------- panneau : largeur réglable et grand format
const PANEL_MIN = 340;
const estGrand = () => $('#panel').classList.contains('large');
function largeurDispo() {
  const gap = 12;
  const side = document.body.classList.contains('side-off') ? 0 : $('#sidebar').offsetWidth + gap;
  return window.innerWidth - side - 2 * gap;
}
function appliquerLargeur(w, sauver = false) {
  w = Math.round(Math.max(PANEL_MIN, Math.min(largeurDispo(), w)));
  document.documentElement.style.setProperty('--panel', `${w}px`);
  if (sauver) ecrire('cartepmr.panel', String(w));
  return w;
}
function basculerGrand(oui = !estGrand()) {
  $('#panel').classList.toggle('large', oui);
  $('#panel').querySelectorAll('[data-a="agrandir"]').forEach((b) => b.setAttribute('aria-pressed', oui));
  ecrire('cartepmr.panelGrand', oui ? '1' : '0');
}
function brancherPanneau() {
  const poignee = $('#panelResize'), panel = $('#panel'), body = document.body;
  const enregistree = +lire('cartepmr.panel', 0);
  if (enregistree) appliquerLargeur(enregistree);
  if (lire('cartepmr.panelGrand', '0') === '1') panel.classList.add('large');

  let x0 = 0, w0 = 0, wNormale = 0;
  poignee.addEventListener('pointerdown', (e) => {
    if (mobile() || e.button !== 0) return;
    e.preventDefault();
    try { poignee.setPointerCapture(e.pointerId); } catch { /* pointeur synthétique */ }
    body.classList.add('resizing');
    wNormale = parseInt(document.documentElement.style.getPropertyValue('--panel'), 10) || 410;
    w0 = panel.getBoundingClientRect().width;
    x0 = e.clientX;
    if (estGrand()) basculerGrand(false);
    appliquerLargeur(w0);
  });
  poignee.addEventListener('pointermove', (e) => {
    if (body.classList.contains('resizing')) appliquerLargeur(w0 + (x0 - e.clientX));
  });
  const fin = () => {
    if (!body.classList.contains('resizing')) return;
    const w = parseInt(document.documentElement.style.getPropertyValue('--panel'), 10) || w0;
    if (w >= largeurDispo() - 2) {
      // étiré jusqu'au bout = grand format ; « Réduire » reviendra à la largeur d'avant
      appliquerLargeur(wNormale < largeurDispo() - 2 ? wNormale : 410, true);
      basculerGrand(true);
    } else appliquerLargeur(w, true);
    body.classList.remove('resizing');
  };
  poignee.addEventListener('pointerup', fin);
  poignee.addEventListener('pointercancel', fin);
  poignee.addEventListener('dblclick', () => basculerGrand());
  poignee.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (estGrand()) basculerGrand(false);
      appliquerLargeur(panel.offsetWidth + (e.key === 'ArrowLeft' ? 40 : -40), true);
    } else if (e.key === 'Enter') basculerGrand();
  });
  panel.addEventListener('click', (e) => { if (e.target.closest('[data-a="agrandir"]')) basculerGrand(); });
  window.addEventListener('resize', debounce(() => {
    const v = parseInt(document.documentElement.style.getPropertyValue('--panel'), 10);
    if (v) appliquerLargeur(v);
  }, 150));
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => etat.theme === 'auto' && appliquerTheme());

// ---------------------------------------------------------------- contexte passé aux fiches et formulaires
const ctx = {
  store,
  theme: themeEffectif,
  aller(h, { voler = false } = {}) {
    if (voler) etat.forcerVol = true;
    const cible = h ? (h.startsWith('#') ? h : `#${h}`) : '';
    if ((location.hash || '') === cible) router();
    else if (!cible) history.pushState(null, '', location.pathname + location.search), router();
    else location.hash = cible;
  },
  retour(h) { ctx.aller(h); },
  fermer() { ctx.aller(''); },
  centrer(b) {
    setVue('carte');
    if (mobile()) ctx.fermer();
    carte.voler(b);
  },
  logementsFiltres: (bid) => new Set((etat.res?.parBatiment.get(bid) || []).map((l) => l.id)),
  oublierEmprise: (b) => carte.oublierEmprise(b),
  proximite: (b) => (carte ? carte.poisAutour(b) : Promise.resolve(null)),
  exporter: (o) => ouvrirExport(o),
  nbFiltres: () => nbFiltresActifs(etat.filtres),
  ouvrirFiltres: () => afficherFiltres(true),
  effacerFiltres: () => effacerFiltres(),
  /** Après connexion (ou double authentification) : données du nouveau rôle, puis page de retour. */
  async apresConnexion(retour = '') {
    await store.recharger();
    majEntete();
    toast(`Connecté · ${libelleRole(store.moi)}`, 'ok');
    ctx.aller(retour || '');
  },
  async deconnexion() {
    try { await api('POST', '/auth/deconnexion'); } catch { /* déjà déconnecté */ }
    await store.recharger();
    majEntete();
    toast('Déconnecté');
    ctx.aller('');
  },
  montrerPoi(poi) {
    setVue('carte');
    if (mobile()) ctx.fermer();
    carte?.montrerPoi(poi);
  },
};

// ---------------------------------------------------------------- panneau latéral
function nettoyer() { etat.nettoyer?.(); etat.nettoyer = null; }
function ouvrir(rendu, type = 'fiche', { large = false } = {}) {
  const p = $('#panel'), c = $('#panel-content');
  nettoyer();
  p.dataset.type = type;
  // pages d'administration en grand format ; sinon, le format choisi par l'utilisateur
  p.classList.toggle('large', large || lire('cartepmr.panelGrand', '0') === '1');
  c.scrollTop = 0;
  const r = rendu(c); // une page peut être asynchrone (promesse) : seule une fonction sert au nettoyage
  etat.nettoyer = typeof r === 'function' ? r : null;
  if (!p.classList.contains('on')) {
    p.classList.add('on');
    document.body.classList.add('panel-on');
    setTimeout(() => carte?.resize(), 260);
  }
  c.querySelectorAll('[data-a="agrandir"]').forEach((b) => b.setAttribute('aria-pressed', estGrand()));
  c.querySelector('h2')?.setAttribute('tabindex', '-1');
  c.querySelector('h2')?.focus({ preventScroll: true });
}
function fermerPanneau() {
  nettoyer();
  const p = $('#panel');
  if (!p.classList.contains('on')) return;
  p.classList.remove('on');
  document.body.classList.remove('panel-on');
  $('#panel-content').innerHTML = '';
}

// ---------------------------------------------------------------- routage
function router() {
  const h = location.hash.slice(1) || '/';
  const [chemin, qs] = h.split('?');
  const [t, id, act] = chemin.split('/').filter(Boolean);
  const params = Object.fromEntries(new URLSearchParams(qs || ''));
  if (mobile()) document.body.classList.remove('filtres-on');

  // double authentification en attente : on la termine avant tout
  if (store.attente && !['connexion', 'lien'].includes(t)) { ctx.aller('#/connexion'); return; }
  if (!t) { fermerPanneau(); selectionner(null); return; }
  const pages = { connexion: pageConnexion, inscription: pageInscription, compte: pageCompte, favoris: pageFavoris, 'mes-biens': pageMesBiens };
  if (pages[t]) { selectionner(null); ouvrir((el) => pages[t](el, ctx, params), 'page', { large: t === 'mes-biens' }); return; }
  if (t === 'lien' && id) { selectionner(null); ouvrir((el) => pageLien(el, ctx, id), 'page'); return; }
  if (t === 'admin') { selectionner(null); ouvrir((el) => pageAdmin(el, ctx, id), 'page', { large: true }); return; }
  if ((id === 'nouveau' || act === 'modifier') && !store.peutCreer()) {
    toast(store.moi ? 'Réservé aux comptes entreprise / propriétaire' : 'Se connecter pour gérer des biens', 'err');
    ctx.aller(store.moi ? '#/compte' : `#/connexion?retour=${encodeURIComponent(location.hash)}`);
    return;
  }
  if (t === 'b' && id === 'nouveau') { selectionner(null); ouvrir((el) => formBatiment(el, null, ctx, params), 'form'); return; }
  if (t === 'l' && id === 'nouveau') { selectionner(params.b || null); ouvrir((el) => formLogement(el, null, ctx, params), 'form'); return; }

  if (t === 'b') {
    const b = store.getBatiment(id);
    if (!b) return introuvable();
    selectionner(b.id);
    if (act === 'modifier' && b._droits?.modifier) ouvrir((el) => formBatiment(el, b, ctx), 'form');
    else ouvrir((el) => ficheBatiment(el, b, ctx));
    return;
  }
  if (t === 'l') {
    const l = store.getLogement(id);
    const b = l && store.getBatiment(l.batimentId);
    if (!l || !b) return introuvable();
    selectionner(b.id);
    if (act === 'modifier' && l._droits?.modifier) ouvrir((el) => formLogement(el, l, ctx), 'form');
    else ouvrir((el) => ficheLogement(el, l, b, ctx, { scan: act === 'scan' }));
    return;
  }
  introuvable();
}
function introuvable() {
  toast('Fiche introuvable (supprimée ?)', 'err');
  ctx.aller('');
}
function selectionner(id) {
  const change = id !== etat.selection;
  etat.selection = id;
  carte?.select(id);
  document.querySelectorAll('.bcard').forEach((c) => c.classList.toggle('sel', c.dataset.id === id));
  if (id && (change || etat.forcerVol) && etat.vue === 'carte') {
    const b = store.getBatiment(id);
    if (b) carte.voler(b);
  }
  etat.forcerVol = false;
}

// ---------------------------------------------------------------- vues et rafraîchissement
function setVue(v) {
  etat.vue = v;
  ecrire('cartepmr.vue', v);
  document.body.dataset.vue = v;
  document.querySelectorAll('#vueSeg button').forEach((b) => { b.classList.toggle('on', b.dataset.vue === v); b.setAttribute('aria-selected', b.dataset.vue === v); });
  if (v === 'liste') renderListeVue();
  else { carte?.resize(); }
}

function renderListeVue() {
  renderListe($('#liste'), etat.res, etat.tri, {
    onSort: (t) => { etat.tri = t; renderListeVue(); },
    onOpen: (href) => ctx.aller(href),
    onExport: (rows) => { exporterCSV(rows); toast('Export CSV téléchargé', 'ok'); },
  });
}

function rafraichir() {
  etat.res = filtrer(store, etat.filtres);
  const r = etat.res;
  majCompteurs($('#filtres'), { ...r.compteStatuts, ...r.compteOccupation, ...r.compteProprietaires });
  majNbPanneau($('#filtres'), etat.filtres);
  if ($('#dlgFiltres').open) majPanneau($('#dlgFiltres'), etat.filtres, r.logements.length);
  carte?.setData(r);
  if (etat.vue === 'liste') renderListeVue();

  // résultats (barre latérale)
  const n = nbFiltresActifs(etat.filtres);
  const nl = r.logements.length;
  $('#resTitre').textContent = `${r.batiments.length} · ${nl} logement${nl > 1 ? 's' : ''}`;
  $('#resetFiltres').hidden = !n;
  $('#btnFiltresN').textContent = n || '';
  $('#btnFiltresN').hidden = !n;
  $('#resultats').innerHTML = r.batiments.length ? r.batiments.map((b) => {
    const ls = r.parBatiment.get(b.id) || [];
    const nd = ls.filter((l) => l.occupation === 'disponible').length;
    const ad = b.nom ? `${rueDe(b)}, ${b.adresse?.ville || ''}` : b.adresse?.ville || '';
    return `<a class="bcard${b.id === etat.selection ? ' sel' : ''}" href="#/b/${b.id}" data-id="${b.id}">
      <b class="ell">${esc(nomBatiment(b))}</b><span class="ad ell">${esc(ad)}</span>
      ${ls.length ? barreStatuts(ls) : '<div class="stackbar"></div>'}
      <span class="mt">${esc(TYPES[b.type])} · ${esc(niveauxBatiment(b))} · ${ls.length} logement${ls.length > 1 ? 's' : ''}${nd ? ` · ${nd} disponible${nd > 1 ? 's' : ''}` : ''}</span>
    </a>`;
  }).join('') : '<div class="empty">Aucun bâtiment ne correspond aux filtres.<br><button type="button" class="link" data-a="reset">Réinitialiser les filtres</button></div>';

  // légende de la carte (sert aussi de filtre rapide)
  $('#legende').innerHTML = '<div class="lg-t">Statut PMR</div>' + STATUTS.map((s) => `<button type="button" class="${etat.filtres.statuts.has(s.id) ? '' : 'off'}" data-statut="${s.id}" title="Afficher / masquer : ${esc(s.label)}" aria-pressed="${etat.filtres.statuts.has(s.id)}"><span class="sw-c" style="background:${s.color}"></span><span class="lg-l">${esc(s.label)}</span><b>${r.compte[s.id]}</b></button>`).join('');

  // la fiche bâtiment ouverte reflète les filtres (logements grisés) ; « Mes biens » suit les mêmes filtres
  if (panneauOuvert() && $('#panel').dataset.type === 'fiche' && /^#\/b\/[^/]+$/.test(location.hash)) router();
  else if (panneauOuvert() && location.hash.startsWith('#/mes-biens')) {
    const defil = $('#panel-content').scrollTop;
    router();
    $('#panel-content').scrollTop = defil;
  }
}

function dessinerFiltres() {
  renderFiltres($('#filtres'), store, etat.filtres, rafraichir, { ouvrirPanneau });
}
function ouvrirPanneau() {
  const d = $('#dlgFiltres');
  renderPanneau(d, store, etat.filtres, rafraichir);
  majPanneau(d, etat.filtres, etat.res ? etat.res.logements.length : 0);
  if (mobile()) document.body.classList.remove('filtres-on');
  d.showModal();
}

function effacerFiltres() {
  etat.filtres = filtresVides();
  dessinerFiltres();
  rafraichir();
}

// ---------------------------------------------------------------- en-tête : ajouter, thème, menu
function brancherEntete() {
  $('#vueSeg').addEventListener('click', (e) => { const b = e.target.closest('[data-vue]'); if (b) setVue(b.dataset.vue); });
  $('#btnAjout').addEventListener('click', (e) => {
    const b = etat.selection && store.getBatiment(etat.selection);
    menu(e.currentTarget, [
      { titre: 'Créer' },
      { label: 'Bâtiment', desc: 'À partir d’une adresse', icon: 'building', action: () => ctx.aller('#/b/nouveau') },
      { label: 'Logement', desc: b ? `Dans ${nomBatiment(b)}` : 'Dans un bâtiment existant', icon: 'home', action: () => ctx.aller(`#/l/nouveau${b ? `?b=${b.id}` : ''}`) },
      '-',
      { label: 'Importer un scan', desc: 'Fichier GLB exporté de SketchUp', icon: 'upload', action: () => ctx.aller(`#/l/nouveau${b ? `?b=${b.id}` : ''}`) },
    ]);
  });
  const changerTheme = () => {
    etat.theme = { auto: 'light', light: 'dark', dark: 'auto' }[etat.theme];
    ecrire('cartepmr.theme', etat.theme);
    appliquerTheme();
    toast(`Thème ${NOM_THEME[etat.theme]}`);
  };
  $('#btnAide').addEventListener('click', aPropos);
  $('#btnPlus').addEventListener('click', (e) => menu(e.currentTarget, [
    { titre: 'Affichage' },
    { label: `Thème ${NOM_THEME[etat.theme]}`, desc: 'Automatique, clair ou sombre', icon: { auto: 'auto', light: 'sun', dark: 'moon' }[etat.theme], action: changerTheme },
    { label: 'Exporter la liste', desc: 'Logements filtrés, format CSV', icon: 'download', action: () => { setVue('liste'); $('#csvBtn')?.click(); } },
    { label: 'À propos', desc: 'Données, comptes, stockage', icon: 'info', action: aPropos },
  ]));
  $('#btnCompte').addEventListener('click', (e) => {
    const m = store.moi;
    if (!m) { ctx.aller(`#/connexion?retour=${encodeURIComponent(location.hash)}`); return; }
    menu(e.currentTarget, [
      { titre: `${m.nom || m.email} · ${libelleRole(m)}` },
      { label: 'Mon compte', desc: m.email, icon: 'user', action: () => ctx.aller('#/compte') },
      { label: 'Mes favoris', desc: `${m.favoris.length} logement${m.favoris.length > 1 ? 's' : ''}`, icon: 'star', action: () => ctx.aller('#/favoris') },
      ...(m.role === 'pro' ? [{ label: 'Mes biens', desc: m.organisation?.type === 'entreprise' ? m.organisation.nom : 'Bâtiments et logements', icon: 'building', action: () => ctx.aller('#/mes-biens') }] : []),
      ...(m.role === 'admin' ? [
        { label: 'Administration', desc: 'Comptes, organisations, demandes, journal', icon: 'shield', action: () => ctx.aller('#/admin') },
        ...(m.organisation ? [{ label: 'Mes biens', desc: m.organisation.nom, icon: 'building', action: () => ctx.aller('#/mes-biens') }] : []),
        { label: 'Tous les biens', desc: 'Brouillons, publication, corbeille', icon: 'building', action: () => ctx.aller(m.organisation ? '#/mes-biens?tout=1' : '#/mes-biens') },
      ] : []),
      '-',
      { label: 'Se déconnecter', icon: 'logout', action: () => ctx.deconnexion() },
    ]);
  });
  $('#btnFiltres').addEventListener('click', () => afficherFiltres(true));
  $('#btnFiltresFermer').addEventListener('click', () => afficherFiltres(false));
  $('#sidebar').addEventListener('click', (e) => {
    if (e.target.closest('[data-a="reset"]') || e.target.closest('#resetFiltres')) effacerFiltres();
  });
  $('#legende').addEventListener('click', (e) => {
    const b = e.target.closest('[data-statut]'); if (!b) return;
    const s = etat.filtres.statuts;
    if (s.has(b.dataset.statut)) s.delete(b.dataset.statut); else s.add(b.dataset.statut);
    dessinerFiltres();
    rafraichir();
  });
  $('#panel-close-zone')?.addEventListener('click', () => ctx.fermer());
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.querySelector('dialog[open], .popmenu')) return;
    if (document.body.classList.contains('filtres-on')) { document.body.classList.remove('filtres-on'); return; }
    if (panneauOuvert() && $('#panel').dataset.type !== 'form') ctx.fermer();
  });
}

/** En-tête selon le rôle : bouton de compte, bouton « Nouveau » réservé aux entreprises, propriétaires et admins. */
function majEntete() {
  const m = store.moi;
  const b = $('#btnCompte');
  b.classList.toggle('primary', false);
  b.classList.toggle('connecte', !!m);
  b.innerHTML = m ? `<span class="avatar" aria-hidden="true">${esc((m.nom || m.email).trim().slice(0, 1).toUpperCase())}</span><span class="lbl-txt">${esc(m.nom || m.email.split('@')[0])}</span>` : '<span class="lbl-txt">Se connecter</span>';
  b.setAttribute('aria-label', m ? `Compte : ${m.email}` : 'Se connecter');
  $('#btnAjout').hidden = !store.peutCreer();
  document.body.dataset.role = store.role();
}

function aPropos() {
  const d = document.createElement('dialog');
  d.className = 'modal wide';
  d.innerHTML = `<form method="dialog">
    <h3>OC³ Logements · version de démonstration</h3>
    <p>Recensement des logements PMR (adaptés, en travaux, en projet) : carte, fiches, photos et scans 3D.</p>
    <ul>
      <li><b>Données fictives</b> : adresses d’exemple, contacts et statuts inventés (numéros de téléphone dans les plages réservées à la fiction).</li>
      <li><b>Comptes</b> : sans compte, seuls les logements disponibles sont visibles (scan en aperçu). Un compte gratuit donne accès aux scans 3D et aux favoris. Les entreprises et propriétaires, validés par un administrateur, gèrent leurs biens.</li>
      <li><b>Stockage</b> : base de données Cloudflare D1 et fichiers privés Cloudflare R2. Les scans ne sont pas téléchargeables.</li>
    </ul>
    <p class="meta small">Fond de carte © OpenFreeMap, © OpenMapTiles, © contributeurs OpenStreetMap · Géocodage : Géoplateforme IGN.</p>
    <div class="row end"><button class="btn primary" value="ok">Fermer</button></div></form>`;
  document.body.appendChild(d);
  d.addEventListener('close', () => d.remove());
  d.showModal();
}

// ---------------------------------------------------------------- démarrage
async function demarrer() {
  appliquerTheme();
  if (lire('cartepmr.filtres', 'ouverts') === 'masques') document.body.classList.add('side-off');
  brancherEntete();
  brancherPanneau();
  setVue(etat.vue);
  try {
    await store.load();
  } catch (e) {
    $('#resultats').innerHTML = `<div class="empty">Chargement des données impossible : ${esc(e.message)}.<br>En local, lancer le site avec « npm run dev » (voir NOTES.md).</div>`;
    return;
  }
  if (!window.maplibregl) {
    toast('Carte indisponible : MapLibre n’a pas pu être chargé', 'err');
  } else {
    carte = createMap($('#map'), {
      onSelect: (id) => ctx.aller(`#/b/${id}`),
      theme: themeEffectif(),
      padding: paddingCarte,
    });
    carte.toutAfficher(store.batiments, false);
    carte.setPois(etat.pois);
  }
  brancherRecherche($('#recherche'), {
    store,
    ouvrir: (h) => ctx.aller(h, { voler: true }),
    bias: () => { const c = carte?.map.getCenter(); return c ? { lat: c.lat, lon: c.lng } : {}; },
    allerAdresse: (r) => {
      setVue('carte');
      if (panneauOuvert()) ctx.aller('');
      carte?.montrerAdresse(r, (a) => ctx.aller(`#/b/nouveau?${new URLSearchParams({ adresse: a.label, ville: a.ville, cp: a.codePostal, lat: a.lat, lon: a.lon })}`));
    },
  });
  dessinerFiltres();
  renderCouches($('#couches'), etat.pois, () => { sauverPois(); carte?.setPois(etat.pois); });
  majEntete();
  store.on(() => {
    majEntete();
    dessinerFiltres();
    rafraichir();
    // une fiche affichée peut avoir disparu (suppression, réinitialisation) : on la réévalue
    if (panneauOuvert() && $('#panel').dataset.type !== 'form') router();
  });
  rafraichir();
  window.cartePMR = { store, etat, carte }; // accès de débogage depuis la console
  window.addEventListener('hashchange', router);
  window.addEventListener('popstate', router);
  router();
}

demarrer();
