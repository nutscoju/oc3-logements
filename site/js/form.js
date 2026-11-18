// Formulaires d'ajout / modification (bâtiment, logement).
// Les fichiers choisis restent en mémoire jusqu'à « Enregistrer », puis sont envoyés par store.putFile() (stockage privé R2).
// Un scan envoyé est accompagné de ses aperçus fixes (vue d'ensemble + une coupe par niveau), montrés aux visiteurs.
import { STATUTS, STATUT, OCCUPATIONS, OCCUPATION, TYPES, niveauNom, nomBatiment, cmp, fmtTaille, aujourdHui, uid } from './model.js';
import { esc, icon, toast, confirmer, chargerImages, boutonAgrandir } from './ui.js';
import { autocomplete, inverse } from './geocode.js';
import { createMiniMap } from './map.js';
import { compresserImage } from './store.js';
import { editeurAcces, nettoyerAcces } from './acces.js';

const clone = (o) => JSON.parse(JSON.stringify(o));

/** Fichiers en attente : « pending:<id> » → File */
function creerAttente() {
  const files = new Map(), urls = new Map();
  return {
    ajouter(file) { const id = `pending:${uid('p')}`; files.set(id, file); urls.set(id, URL.createObjectURL(file)); return id; },
    url: (id) => urls.get(id),
    est: (src) => typeof src === 'string' && src.startsWith('pending:'),
    fichier: (id) => files.get(id),
    async valider(src, store, { image = false, nature = 'photo' } = {}) {
      if (!files.has(src)) return src;
      const brut = files.get(src);
      const f = image ? await compresserImage(brut) : brut;
      return store.putFile(f, { nature, nom: brut.name });
    },
    liberer() { urls.forEach((u) => URL.revokeObjectURL(u)); },
  };
}

function piedFormulaire(existe, libelle) {
  return `<div class="form-foot">
    ${existe ? `<button type="button" class="btn danger-ghost" data-a="supprimer">${icon('trash', 16)}<span>Supprimer</span></button>` : '<span></span>'}
    <div class="row"><button type="button" class="btn" data-a="annuler">Annuler</button><button type="submit" class="btn primary">${icon('check', 16, 2.2)}<span>${esc(libelle)}</span></button></div>
  </div>`;
}

/** Choix du propriétaire (admins seulement) : organisations entreprise / propriétaire. */
function choixProprietaire(ctx, id, libelle, valeur, aucun) {
  if (ctx.store.role() !== 'admin') return '';
  const orgs = ctx.store.organisations.slice().sort((a, b) => cmp(a.nom, b.nom));
  const groupe = (t, l) => (l.length ? `<optgroup label="${t}">${l.map((o) => `<option value="${esc(o.id)}"${o.id === valeur ? ' selected' : ''}>${esc(o.nom)}</option>`).join('')}</optgroup>` : '');
  return `<label class="f" style="margin-top:10px"><span class="lbl">${esc(libelle)}</span><select id="${id}"><option value="">${esc(aucun)}</option>${groupe('Entreprises', orgs.filter((o) => o.type === 'entreprise'))}${groupe('Propriétaires particuliers', orgs.filter((o) => o.type === 'proprietaire'))}</select></label>`;
}

// ---------------------------------------------------------------- photos (commun)
function rendrePhotos(box, photos, attente, resolve) {
  box.innerHTML = `<div class="up-grid">${photos.map((p, i) => `<div class="up-item">
      <img ${attente.est(p.src) ? `src="${attente.url(p.src)}"` : `data-src="${esc(p.src)}"`} alt="">
      <input type="text" placeholder="Légende" value="${esc(p.legende || '')}" data-photo-leg="${i}" aria-label="Légende de la photo ${i + 1}">
      <button type="button" class="iconbtn sm ghost up-x" data-photo-x="${i}" aria-label="Retirer la photo">${icon('x', 14)}</button>
    </div>`).join('')}
    <label class="up-add">${icon('image', 22)}<span>Ajouter des photos</span><input type="file" accept="image/*" multiple data-photo-add hidden></label></div>`;
  chargerImages(box, resolve);
}
function brancherPhotos(box, draft, attente, resolve) {
  const maj = () => rendrePhotos(box, draft.photos, attente, resolve);
  box.addEventListener('input', (e) => { const i = e.target.dataset.photoLeg; if (i != null) draft.photos[+i].legende = e.target.value; });
  box.addEventListener('click', (e) => { const x = e.target.closest('[data-photo-x]'); if (x) { draft.photos.splice(+x.dataset.photoX, 1); maj(); } });
  box.addEventListener('change', (e) => {
    if (!e.target.matches('[data-photo-add]')) return;
    for (const f of e.target.files) draft.photos.push({ src: attente.ajouter(f), legende: '' });
    maj();
  });
  maj();
}

// ---------------------------------------------------------------- bâtiment
export function formBatiment(el, b, ctx, params = {}) {
  const existe = !!b;
  const d = b ? clone(b) : { nom: '', type: 'immeuble', etages: 0, ascenseur: false, photos: [], notes: '', adresse: {}, lat: null, lon: null, acc: {} };
  d.acc = d.acc || {};
  // Préremplissage depuis la recherche (« Créer un bâtiment ici »)
  if (!b && params.lat && params.lon) {
    d.lat = +params.lat; d.lon = +params.lon;
    d.adresse = { label: params.adresse || '', ville: params.ville || '', codePostal: params.cp || '' };
  }
  // envoi depuis SketchUp « Nouveau bâtiment » : type et niveaux repris, puis enchaînement sur le logement
  const depuisSketchup = !b && !!params.scan;
  if (depuisSketchup) {
    if (['maison', 'immeuble'].includes(params.type)) d.type = params.type;
    const haut = (+params.etage || 0) + Math.max(1, +params.niveaux || 1) - 1;
    if (haut > 0) d.etages = Math.min(20, haut);
  }
  const coordsInit = [d.lat, d.lon].join();
  const attente = creerAttente();

  el.innerHTML = `
    <form class="form" novalidate>
      <div class="ph-head">
        <div class="crumbs"><nav aria-label="Fil d’Ariane"><span>Bâtiments</span><span class="sep">/</span><span>${existe ? 'Modification' : 'Création'}</span></nav>
          <div class="ph-actions">${boutonAgrandir()}<button type="button" class="iconbtn ghost sm" data-a="annuler" title="Fermer" aria-label="Fermer">${icon('x', 17)}</button></div></div>
        <h2>${existe ? esc(nomBatiment(b)) : 'Nouveau bâtiment'}</h2>
      </div>
      <div class="ph-body">
        ${depuisSketchup ? `<div class="info-line">${icon('cube', 16)}<span>Scan reçu de SketchUp${params.docnom ? ` (et ${esc(params.docnom)})` : ''}. Saisir l’adresse du bâtiment ; le formulaire du logement s’ouvre ensuite, avec le scan joint.</span></div>` : ''}
        <section>
          <label class="f" for="fAdr"><span class="lbl">Adresse *</span></label>
          <div class="ac"><div class="input-ic">${icon('search', 16)}<input id="fAdr" type="text" placeholder="N° et voie, commune" value="${esc(d.adresse?.label || '')}" required></div></div>
          <div class="row between wrap"><span class="meta small" id="fPosInfo">${d.lat != null ? 'Point placé. Il peut être déplacé sur la carte.' : 'Saisir une adresse : le point est placé automatiquement.'}</span>
            <button type="button" class="link" data-a="gps">${icon('locate', 14)}Utiliser ma position</button></div>
          <div class="minimap" id="fMap"></div>
          <div class="meta small" id="fRev"></div>
        </section>
        <section class="grid2">
          <label class="f"><span class="lbl">Nom (facultatif)</span><input type="text" id="fNom" value="${esc(d.nom)}" placeholder="Résidence…"></label>
          <label class="f"><span class="lbl">Niveaux</span><select id="fEtages">${Array.from({ length: 21 }, (_, i) => `<option value="${i}"${+d.etages === i ? ' selected' : ''}>${i === 0 ? 'Plain-pied (RDC)' : `R+${i}`}</option>`).join('')}</select></label>
        </section>
        <section class="grid2">
          <div class="f"><span class="lbl">Type</span><div class="seg sm" style="grid-template-columns:1fr 1fr" id="fType">${Object.entries(TYPES).map(([k, v]) => `<button type="button" data-v="${k}" class="${d.type === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
          <label class="f switch"><span class="lbl">Ascenseur</span><span class="sw"><input type="checkbox" id="fAsc"${d.ascenseur ? ' checked' : ''}><i></i><span>${d.ascenseur ? 'Oui' : 'Non'}</span></span></label>
        </section>
        <section><div class="sh"><span>Accessibilité du bâtiment</span><span class="meta small">Commune à tous les logements</span></div><div class="ae" id="fAcces"></div></section>
        <section><div class="sh">Photos</div><div id="fPhotos"></div></section>
        <section><label class="f"><span class="lbl">Notes</span><textarea id="fNotes" rows="3" placeholder="Accès, gestionnaire, particularités…">${esc(d.notes)}</textarea></label></section>
        ${choixProprietaire(ctx, 'fOrg', 'Propriétaire du bâtiment', b ? b.organisationId : ctx.store.moi?.organisation?.id || '', 'Aucun (géré par les admins)')}
        <div class="err" id="fErr" hidden></div>
      </div>
      ${piedFormulaire(existe, existe ? 'Enregistrer' : 'Créer le bâtiment')}
    </form>`;

  const $ = (s) => el.querySelector(s);
  const info = $('#fPosInfo');
  const mini = createMiniMap($('#fMap'), { lat: d.lat, lon: d.lon, theme: ctx.theme(), onMove: async (lat, lon, how) => {
    d.lat = lat; d.lon = lon;
    info.textContent = how === 'drag' ? 'Point déplacé manuellement.' : 'Point placé par clic sur la carte.';
    const r = await inverse(lat, lon).catch(() => null);
    if (r && r.label !== d.adresse?.label) {
      $('#fRev').innerHTML = `Adresse la plus proche : <b>${esc(r.label)}</b> · <button type="button" class="link" data-a="userev">Utiliser cette adresse</button>`;
      $('#fRev [data-a="userev"]').onclick = () => { d.adresse = { label: r.label, ville: r.ville, codePostal: r.codePostal }; $('#fAdr').value = r.label; $('#fRev').textContent = ''; };
    } else $('#fRev').textContent = '';
  } });

  autocomplete($('#fAdr'), {
    bias: () => { const c = mini.map.getCenter(); return { lat: c.lat, lon: c.lng }; },
    onSelect: (r) => {
      d.adresse = { label: r.label, ville: r.ville, codePostal: r.codePostal };
      d.lat = r.lat; d.lon = r.lon;
      mini.placer(r.lat, r.lon);
      info.textContent = r.type === 'housenumber' ? 'Point placé sur l’adresse. Faire glisser pour ajuster.' : 'Adresse approximative (rue ou commune) : placer le point manuellement.';
      $('#fRev').textContent = '';
    },
  });
  $('#fAdr').addEventListener('input', () => { if ($('#fAdr').value.trim() !== d.adresse?.label) d.adresse = { ...d.adresse, label: $('#fAdr').value.trim(), saisieLibre: true }; });

  $('[data-a="gps"]').addEventListener('click', () => {
    if (!navigator.geolocation) { toast('Géolocalisation indisponible', 'err'); return; }
    info.textContent = 'Localisation en cours…';
    navigator.geolocation.getCurrentPosition(async (p) => {
      d.lat = p.coords.latitude; d.lon = p.coords.longitude;
      mini.placer(d.lat, d.lon);
      info.textContent = `Position GPS (± ${Math.round(p.coords.accuracy)} m).`;
      const r = await inverse(d.lat, d.lon).catch(() => null);
      if (r) { d.adresse = { label: r.label, ville: r.ville, codePostal: r.codePostal }; $('#fAdr').value = r.label; }
    }, () => { info.textContent = 'Position refusée ou indisponible.'; }, { enableHighAccuracy: true, timeout: 12000 });
  });

  $('#fType').addEventListener('click', (e) => {
    const bt = e.target.closest('[data-v]'); if (!bt) return;
    d.type = bt.dataset.v;
    $('#fType').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === bt));
  });
  $('#fAsc').addEventListener('change', (e) => { d.ascenseur = e.target.checked; e.target.parentElement.querySelector('span').textContent = d.ascenseur ? 'Oui' : 'Non'; });
  brancherPhotos($('#fPhotos'), d, attente, ctx.store.fileUrl);
  editeurAcces($('#fAcces'), d.acc, 'batiment');

  el.querySelectorAll('[data-a="annuler"]').forEach((x) => x.addEventListener('click', () => ctx.retour(existe ? `#/b/${b.id}` : '')));
  $('[data-a="supprimer"]')?.addEventListener('click', async () => {
    const n = ctx.store.logementsDe(b.id).length;
    if (await confirmer(`Le bâtiment « ${nomBatiment(b)} »${n ? ` et ses ${n} logement${n > 1 ? 's' : ''} seront supprimés` : ' sera supprimé'}. Il reste récupérable 30 jours dans la corbeille.`, { titre: 'Supprimer le bâtiment', ok: 'Supprimer', danger: true })) {
      await ctx.store.deleteBatiment(b.id);
      toast('Bâtiment supprimé', 'ok');
      ctx.aller('');
    }
  });

  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#fErr');
    if (!d.adresse?.label || d.lat == null) {
      err.hidden = false; err.textContent = 'Adresse et position du point obligatoires.';
      $('#fAdr').focus(); return;
    }
    d.nom = $('#fNom').value.trim();
    d.etages = +$('#fEtages').value;
    d.notes = $('#fNotes').value.trim();
    nettoyerAcces(d.acc);
    if (!d.adresse.ville) { const m = d.adresse.label.match(/(\d{5})\s+(.+)$/); if (m) { d.adresse.codePostal = m[1]; d.adresse.ville = m[2]; } }
    delete d.adresse.saisieLibre;
    if ($('#fOrg')) d.organisationId = $('#fOrg').value || null;
    try {
      for (const p of d.photos) p.src = await attente.valider(p.src, ctx.store, { image: true });
      if (existe && [d.lat, d.lon].join() !== coordsInit) ctx.oublierEmprise(b);
      const s = await ctx.store.saveBatiment(d);
      toast(existe ? 'Bâtiment enregistré' : 'Bâtiment créé', 'ok');
      if (depuisSketchup) {
        const suite = new URLSearchParams({ b: s.id });
        for (const k of ['scan', 'nom', 'taille', 'etage', 'niveaux', 'doc', 'docnom', 'doctaille']) if (params[k] !== undefined) suite.set(k, params[k]);
        toast('Bâtiment créé : compléter le logement', 'ok');
        ctx.aller(`#/l/nouveau?${suite}`);
        return;
      }
      ctx.aller(`#/b/${s.id}`, { voler: !existe || [d.lat, d.lon].join() !== coordsInit });
    } catch (ex) {
      err.hidden = false; err.textContent = `Enregistrement impossible : ${ex.message}`;
    }
  });

  return () => { mini.detruire(); attente.liberer(); };
}

// ---------------------------------------------------------------- logement
const SUGGESTIONS = ['Accès', 'Largeur des portes', 'Salle d’eau', 'Cuisine', 'Stationnement', 'Travaux', 'Fin prévue', 'Disponible à partir du'];

export function formLogement(el, l, ctx, params = {}) {
  const existe = !!l;
  const d = l ? clone(l) : {
    batimentId: params.b || '', etage: 0, niveaux: 1, porte: '', pieces: null, surface: null, statut: 'projet',
    photos: [], scan: null, infos: [], contacts: [], documents: [], historique: [], notes: '', loyer: null, occupation: null, acc: {}, publie: false,
  };
  // Envoi depuis l'extension SketchUp (onglet Envoyer) : #/l/nouveau?scan=f:<id>&nom=…&taille=…&etage=…&niveaux=…&b=…
  // Le scan est déjà sur le serveur ; ses aperçus fixes sont calculés à l'enregistrement.
  if (!existe && params.scan) {
    d.scan = { src: params.scan, nom: params.nom || params.scan.split('/').pop(), format: 'glb', taille: +params.taille || null, date: aujourdHui(), note: 'Envoyé depuis SketchUp', aCalculer: true };
    if (params.etage !== undefined && params.etage !== '' && !isNaN(+params.etage)) d.etage = +params.etage;
    if (+params.niveaux > 0) d.niveaux = Math.min(3, Math.round(+params.niveaux));
    if (params.doc) d.documents.push({ titre: 'Modèle SketchUp', src: params.doc, nomFichier: params.docnom || 'modele.skp', type: 'skp', taille: +params.doctaille || null, date: aujourdHui() });
  }
  const statutInit = l?.statut;
  const occInit = l?.occupation || null;
  const attente = creerAttente();
  // bâtiments où l'on peut ajouter un logement (les siens ; tous pour un admin)
  const bats = ctx.store.batiments.filter((b) => b._droits?.ajouterLogement || b.id === d.batimentId).sort((a, b) => cmp(nomBatiment(a), nomBatiment(b)));

  const optEtages = () => {
    const b = ctx.store.getBatiment(d.batimentId);
    const max = Math.max(b ? b.etages || 0 : 10, d.etage || 0);
    return Array.from({ length: max + 2 }, (_, k) => k - 1).map((i) => `<option value="${i}"${+d.etage === i ? ' selected' : ''}>${niveauNom(i)}</option>`).join('');
  };

  el.innerHTML = `
    <form class="form" novalidate>
      <div class="ph-head">
        <div class="crumbs"><nav aria-label="Fil d’Ariane"><span>Logements</span><span class="sep">/</span><span>${existe ? 'Modification' : 'Création'}</span></nav>
          <div class="ph-actions">${boutonAgrandir()}<button type="button" class="iconbtn ghost sm" data-a="annuler" title="Fermer" aria-label="Fermer">${icon('x', 17)}</button></div></div>
        <h2>${existe ? esc(l.porte ? `Logement ${l.porte}` : 'Logement') : 'Nouveau logement'}</h2>
      </div>
      <div class="ph-body">
        <section>
          <label class="f"><span class="lbl">Bâtiment *</span>
            <select id="lBat" required><option value="">Choisir…</option>${bats.map((b) => `<option value="${b.id}"${b.id === d.batimentId ? ' selected' : ''}>${esc(nomBatiment(b))} — ${esc(b.adresse?.ville || '')}</option>`).join('')}</select></label>
          <a class="link small" href="#/b/nouveau">${icon('plus', 13, 2.2)}Créer d’abord le bâtiment</a>
        </section>
        <section class="grid3">
          <label class="f"><span class="lbl">Étage *</span><select id="lEtage">${optEtages()}</select></label>
          <label class="f"><span class="lbl">Porte / n°</span><input type="text" id="lPorte" value="${esc(d.porte)}" placeholder="A12"></label>
          <label class="f"><span class="lbl">Niveaux</span><select id="lNiv">${[[1, 'Simple'], [2, 'Duplex'], [3, 'Triplex']].map(([v, t]) => `<option value="${v}"${(d.niveaux || 1) === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        </section>
        <section class="grid3">
          <label class="f"><span class="lbl">Loyer CC (€ / mois)</span><input type="number" id="lLoyer" min="0" step="10" inputmode="numeric" value="${d.loyer ?? ''}" placeholder="Charges comprises"></label>
          <label class="f"><span class="lbl">Surface (m²)</span><input type="number" id="lSurf" min="0" step="0.1" inputmode="decimal" value="${d.surface ?? ''}"></label>
          <label class="f"><span class="lbl">Pièces</span><input type="number" id="lPieces" min="1" max="12" step="1" inputmode="numeric" value="${d.pieces ?? ''}" placeholder="3 pour un T3"></label>
        </section>
        <section>
          <div class="sh">Statut PMR *</div>
          <div class="stpick" role="radiogroup">${STATUTS.map((s) => `<label class="${d.statut === s.id ? 'on' : ''}"><input type="radio" name="lStatut" value="${s.id}"${d.statut === s.id ? ' checked' : ''}><i style="background:${s.color}"></i>${esc(s.label)}</label>`).join('')}</div>
        </section>
        <section>
          <div class="sh">Occupation</div>
          <div class="stpick c3" id="lOcc" role="radiogroup">${[...OCCUPATIONS.map((o) => [o.id, o.label]), ['', 'Non renseigné']].map(([v, t]) => `<label class="${(d.occupation || '') === v ? 'on' : ''}"><input type="radio" name="lOcc" value="${v}"${(d.occupation || '') === v ? ' checked' : ''}>${v ? `<i class="occ-dot o-${v}"></i>` : ''}${esc(t)}</label>`).join('')}</div>
          <div class="meta small" style="margin-top:6px">Disponible : à louer. Occupé : déjà loué pour le moment.</div>
        </section>
        <section>
          <div class="sh">Publication</div>
          <label class="chk pub-chk"><input type="checkbox" id="lPub"${d.publie ? ' checked' : ''}><span class="t"><b>Publier le logement</b><span class="meta">Visible des visiteurs et des utilisateurs lorsqu’il est disponible. Décoché : brouillon, visible seulement du propriétaire et des admins.</span></span></label>
          ${choixProprietaire(ctx, 'lOrg', 'Propriétaire du logement (copropriété)', l ? l.organisationLogement : '', 'Celui du bâtiment')}
        </section>
        <section><div class="sh"><span>Accessibilité du logement</span><span class="meta small">Parking privé compris</span></div><div class="ae" id="lAcces"></div></section>
        <section>
          <div class="sh">Scan 3D</div>
          <div id="lScan"></div>
        </section>
        <section><div class="sh">Photos</div><div id="lPhotos"></div></section>
        <section>
          <div class="sh"><span>Informations</span><span class="meta small">Champs libres, à préciser ultérieurement</span></div>
          <div id="lInfos"></div>
        </section>
        <section><div class="sh">Contacts</div><div id="lContacts"></div></section>
        <section><div class="sh">Documents</div><div id="lDocs"></div></section>
        <section><div class="sh">Historique</div><div id="lHist"></div></section>
        <section><label class="f"><span class="lbl">Notes</span><textarea id="lNotes" rows="3">${esc(d.notes)}</textarea></label></section>
        <div class="err" id="lErr" hidden></div>
      </div>
      ${piedFormulaire(existe, existe ? 'Enregistrer' : 'Créer le logement')}
    </form>`;

  const $ = (s) => el.querySelector(s);
  $('#lBat').addEventListener('change', (e) => { d.batimentId = e.target.value; $('#lEtage').innerHTML = optEtages(); });
  $('.stpick').addEventListener('change', (e) => {
    d.statut = e.target.value;
    $('.stpick').querySelectorAll('label').forEach((x) => x.classList.toggle('on', x.querySelector('input').checked));
  });
  $('#lOcc').addEventListener('change', () => {
    $('#lOcc').querySelectorAll('label').forEach((x) => x.classList.toggle('on', x.querySelector('input').checked));
  });

  // scan
  const rendreScan = () => {
    const s = d.scan;
    $('#lScan').innerHTML = s
      ? `<div class="filebox">${icon('cube', 20)}<div class="grow"><b>${esc(s.nom || 'scan')}</b><div class="meta">${esc([s.format?.toUpperCase(), fmtTaille(s.taille)].filter(Boolean).join(' · '))}</div></div>
         <label class="btn sm">Remplacer<input type="file" accept=".glb,.gltf,model/gltf-binary" data-scan hidden></label>
         <button type="button" class="iconbtn sm ghost" data-a="scanx" aria-label="Retirer le scan">${icon('trash', 15)}</button></div>`
      : `<label class="dropzone">${icon('upload', 22)}<span><b>Choisir un fichier GLB</b><span class="meta">Export SketchUp au format .glb (IFC : version ultérieure). Fichier volumineux : l’optimiser au préalable avec tools/optimiser_scan.mjs.</span></span><input type="file" accept=".glb,.gltf,model/gltf-binary" data-scan hidden></label>`;
  };
  $('#lScan').addEventListener('change', (e) => {
    if (!e.target.matches('[data-scan]')) return;
    const f = e.target.files[0]; if (!f) return;
    const ext = f.name.split('.').pop().toLowerCase();
    if (ext === 'ifc') { toast('Format IFC pas encore pris en charge : utiliser un export GLB', 'err'); return; }
    if (f.size > 24 * 1024 * 1024) { toast('Fichier trop lourd (24 Mo au plus) : l’optimiser d’abord avec tools/optimiser_scan.mjs', 'err'); return; }
    d.scan = { src: attente.ajouter(f), nom: f.name, format: ext, taille: f.size, date: aujourdHui() };
    rendreScan();
  });
  $('#lScan').addEventListener('click', (e) => { if (e.target.closest('[data-a="scanx"]')) { d.scan = null; rendreScan(); } });
  rendreScan();

  brancherPhotos($('#lPhotos'), d, attente, ctx.store.fileUrl);
  d.acc = d.acc || {};
  editeurAcces($('#lAcces'), d.acc, 'logement');

  // listes dynamiques : infos, contacts, documents, historique
  const listes = {
    infos: { box: '#lInfos', vide: () => ({ label: '', valeur: '' }), ajout: 'Ajouter une information',
      ligne: (x, i) => `<input type="text" data-l="infos" data-i="${i}" data-f="label" value="${esc(x.label)}" placeholder="Intitulé" list="sugInfos" aria-label="Intitulé"><input type="text" data-l="infos" data-i="${i}" data-f="valeur" value="${esc(x.valeur)}" placeholder="Valeur" aria-label="Valeur">` },
    contacts: { box: '#lContacts', vide: () => ({ role: '', nom: '', tel: '', email: '' }), ajout: 'Ajouter un contact',
      ligne: (x, i) => `<input type="text" data-l="contacts" data-i="${i}" data-f="role" value="${esc(x.role)}" placeholder="Rôle (gestionnaire…)" aria-label="Rôle"><input type="text" data-l="contacts" data-i="${i}" data-f="nom" value="${esc(x.nom)}" placeholder="Nom / structure" aria-label="Nom"><input type="tel" data-l="contacts" data-i="${i}" data-f="tel" value="${esc(x.tel)}" placeholder="Téléphone" aria-label="Téléphone"><input type="email" data-l="contacts" data-i="${i}" data-f="email" value="${esc(x.email)}" placeholder="E-mail" aria-label="E-mail">` },
    documents: { box: '#lDocs', vide: null, ajout: 'Ajouter un document',
      ligne: (x, i) => `<input type="text" data-l="documents" data-i="${i}" data-f="titre" value="${esc(x.titre)}" placeholder="Titre" aria-label="Titre du document"><span class="meta small ell">${esc(x.nomFichier || x.src.split('/').pop())}</span>` },
    historique: { box: '#lHist', vide: () => ({ date: aujourdHui(), libelle: '' }), ajout: 'Ajouter une date',
      ligne: (x, i) => `<input type="date" data-l="historique" data-i="${i}" data-f="date" value="${esc(x.date)}" aria-label="Date"><input type="text" data-l="historique" data-i="${i}" data-f="libelle" value="${esc(x.libelle)}" placeholder="Événement (diagnostic, travaux…)" aria-label="Événement">` },
  };
  const rendreListe = (k) => {
    const L = listes[k];
    const ajout = k === 'documents'
      ? `<label class="link">${icon('plus', 14, 2.2)}${L.ajout}<input type="file" multiple data-docadd hidden></label>`
      : `<button type="button" class="link" data-add="${k}">${icon('plus', 14, 2.2)}${L.ajout}</button>`;
    $(L.box).innerHTML = `<div class="dyn dyn-${k}">${d[k].map((x, i) => `<div class="dyn-row">${L.ligne(x, i)}<button type="button" class="iconbtn sm ghost" data-del="${k}" data-i="${i}" aria-label="Retirer">${icon('x', 14)}</button></div>`).join('')}</div>${ajout}`;
  };
  const form = $('form');
  form.insertAdjacentHTML('beforeend', `<datalist id="sugInfos">${SUGGESTIONS.map((s) => `<option value="${esc(s)}">`).join('')}</datalist>`);
  Object.keys(listes).forEach(rendreListe);
  form.addEventListener('input', (e) => { const t = e.target.dataset; if (t.l) d[t.l][+t.i][t.f] = e.target.value; });
  form.addEventListener('click', (e) => {
    const a = e.target.closest('[data-add]');
    if (a) { d[a.dataset.add].push(listes[a.dataset.add].vide()); rendreListe(a.dataset.add); $(`${listes[a.dataset.add].box} .dyn-row:last-child input`)?.focus(); }
    const x = e.target.closest('[data-del]');
    if (x) { d[x.dataset.del].splice(+x.dataset.i, 1); rendreListe(x.dataset.del); }
  });
  $('#lDocs').addEventListener('change', (e) => {
    if (!e.target.matches('[data-docadd]')) return;
    for (const f of e.target.files) d.documents.push({ titre: f.name.replace(/\.[^.]+$/, ''), src: attente.ajouter(f), nomFichier: f.name, type: f.name.split('.').pop().toLowerCase(), date: aujourdHui() });
    rendreListe('documents');
  });

  el.querySelectorAll('[data-a="annuler"]').forEach((x) => x.addEventListener('click', () => ctx.retour(existe ? `#/l/${l.id}` : (params.b ? `#/b/${params.b}` : ''))));
  $('[data-a="supprimer"]')?.addEventListener('click', async () => {
    if (await confirmer('Ce logement sera supprimé. Il reste récupérable 30 jours dans la corbeille.', { titre: 'Supprimer le logement', ok: 'Supprimer', danger: true })) {
      await ctx.store.deleteLogement(l.id);
      toast('Logement supprimé', 'ok');
      ctx.aller(`#/b/${l.batimentId}`);
    }
  });

  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#lErr');
    if (!d.batimentId) { err.hidden = false; err.textContent = 'Bâtiment obligatoire.'; $('#lBat').focus(); return; }
    d.etage = +$('#lEtage').value;
    d.niveaux = +$('#lNiv').value;
    d.porte = $('#lPorte').value.trim();
    d.surface = $('#lSurf').value === '' ? null : +$('#lSurf').value;
    d.pieces = $('#lPieces').value === '' ? null : +$('#lPieces').value;
    d.loyer = $('#lLoyer').value === '' ? null : Math.round(+$('#lLoyer').value);
    d.occupation = el.querySelector('input[name="lOcc"]:checked')?.value || null;
    d.publie = $('#lPub').checked;
    if ($('#lOrg')) d.organisationLogement = $('#lOrg').value || null;
    nettoyerAcces(d.acc);
    d.notes = $('#lNotes').value.trim();
    d.infos = d.infos.filter((x) => x.label.trim() || x.valeur.trim());
    d.contacts = d.contacts.filter((x) => x.nom.trim() || x.tel.trim() || x.email.trim());
    d.historique = d.historique.filter((x) => x.libelle.trim());
    if (!existe) d.historique.push({ date: aujourdHui(), libelle: 'Fiche créée' });
    else if (statutInit !== d.statut) d.historique.push({ date: aujourdHui(), libelle: `Statut : ${STATUT[statutInit]?.label} → ${STATUT[d.statut].label}` });
    if (existe && occInit !== d.occupation) d.historique.push({ date: aujourdHui(), libelle: `Occupation : ${OCCUPATION[occInit]?.label || 'non renseignée'} → ${OCCUPATION[d.occupation]?.label || 'non renseignée'}` });
    try {
      const btn = el.querySelector('button[type=submit]');
      btn.disabled = true;
      const etape = (t) => { btn.querySelector('span').textContent = t; };
      etape('Envoi des photos…');
      for (const p of d.photos) p.src = await attente.valider(p.src, ctx.store, { image: true });
      if (d.scan && (attente.est(d.scan.src) || d.scan.aCalculer)) {
        // aperçus fixes calculés dans le navigateur (vue d'ensemble + une coupe par niveau) :
        // fichier choisi ici, ou scan déjà envoyé depuis SketchUp
        etape('Calcul des aperçus du scan…');
        const apercus = [];
        try {
          const { imagesScan } = await import('./rendu3d.js');
          const source = attente.est(d.scan.src) ? attente.url(d.scan.src) : await ctx.store.fileUrl(d.scan.src);
          const v = await imagesScan(source, { largeur: 1200, hauteur: 750, niveaux: d.niveaux, qualite: 0.82 });
          const versBlob = (u) => fetch(u).then((r) => r.blob());
          apercus.push({ vue: 'ensemble', src: await ctx.store.putFile(await versBlob(v.ensemble), { nature: 'apercu', nom: 'apercu-ensemble.jpg' }) });
          for (const c of v.coupes) apercus.push({ vue: 'coupe', niveau: c.niveau, src: await ctx.store.putFile(await versBlob(c.image), { nature: 'apercu', nom: `apercu-coupe-${c.niveau}.jpg` }) });
        } catch (ex) { console.warn('Aperçus du scan impossibles', ex); }
        if (attente.est(d.scan.src)) {
          etape('Envoi du scan…');
          d.scan.src = await attente.valider(d.scan.src, ctx.store, { nature: 'scan' });
        }
        d.scan.apercus = apercus;
        delete d.scan.aCalculer;
      }
      etape('Envoi des documents…');
      for (const doc of d.documents) { doc.src = await attente.valider(doc.src, ctx.store, { nature: 'document' }); delete doc.nomFichier; }
      etape('Enregistrement…');
      const s = await ctx.store.saveLogement(d);
      toast(existe ? 'Logement enregistré' : 'Logement créé', 'ok');
      ctx.aller(`#/l/${s.id}`);
    } catch (ex) {
      const b2 = el.querySelector('button[type=submit]');
      b2.disabled = false;
      b2.querySelector('span').textContent = existe ? 'Enregistrer' : 'Créer le logement';
      err.hidden = false; err.textContent = `Enregistrement impossible : ${ex.message}`;
    }
  });

  return () => attente.liberer();
}
