// Fiches : bâtiment (logements regroupés par étage) et logement (scan 3D, photos, infos, contacts…).
import {
  STATUTS, TYPES, niveauNom, niveauxDe, etageLabel, typologie, titreLogement, nomBatiment,
  fmtDate, fmtSurface, fmtTaille, compter, compterOccupation, cmp, POI_CATS, fmtDistance,
} from './model.js';
import { esc, icon, chip, tagOccupation, barreStatuts, lightbox, chargerImages, boutonAgrandir, pastillePoi, toast } from './ui.js';
import { afficherAcces, resumeAcces } from './acces.js';

function galerie(photos) {
  if (!photos || !photos.length) return '';
  return `<div class="gallery${photos.length === 1 ? ' one' : ''}">${photos.map((p, i) => `<button type="button" class="ph" data-photo="${i}" aria-label="Agrandir : ${esc(p.legende || `photo ${i + 1}`)}"><img data-src="${esc(p.src)}" alt="${esc(p.legende || '')}" loading="lazy">${p.legende ? `<span>${esc(p.legende)}</span>` : ''}</button>`).join('')}</div>`;
}

function brancherGalerie(el, photos, store) {
  chargerImages(el, store.fileUrl);
  el.querySelectorAll('[data-photo]').forEach((b) => b.addEventListener('click', () => lightbox(photos, +b.dataset.photo, store.fileUrl)));
}

const ligne = (k, v) => (v === '' || v == null ? '' : `<div class="kv"><dt>${esc(k)}</dt><dd>${v}</dd></div>`);

// ---------------------------------------------------------------- fiche bâtiment
export function ficheBatiment(el, b, ctx) {
  const ls = ctx.store.logementsDe(b.id);
  const c = compter(ls);
  const occ = compterOccupation(ls);
  const maxN = Math.max(b.etages || 0, ...ls.map((l) => niveauxDe(l).at(-1)));
  const minN = Math.min(0, ...ls.map((l) => l.etage || 0));
  const filtres = ctx.logementsFiltres(b.id);
  const db = b._droits || {};

  let etages = '';
  for (let n = maxN; n >= minN; n--) {
    const ici = ls.filter((l) => (l.etage || 0) === n).sort((x, y) => cmp(x.porte, y.porte));
    const traverse = ls.filter((l) => niveauxDe(l).includes(n) && (l.etage || 0) !== n);
    etages += `<div class="floor"><div class="floor-lbl">${niveauNom(n)}</div><div class="floor-units">${ici.map((l) => {
      const hors = !filtres.has(l.id);
      const info = [typologie(l), fmtSurface(l.surface)].filter(Boolean).join(' · ');
      return `<a class="unit${hors ? ' dim' : ''}" href="#/l/${l.id}" title="${hors ? 'Hors des filtres actuels' : ''}">
        <i class="ubar" style="background:var(--st-${l.statut})"></i>
        <span class="u-l1"><b>${esc(l.porte || titreLogement(l, b))}</b>${chip(l.statut, { small: true, court: true })}</span>
        <span class="u-l2">${esc(info)}${(l.niveaux || 1) > 1 ? ` · ${esc(etageLabel(l))}` : ''}${l.scan ? `<span title="Scan 3D disponible">${icon('cube', 13)}</span>` : ''}</span>
        ${l.occupation === 'disponible' || (l._droits?.complet && !l.publie) ? `<span class="u-l3">${l.occupation === 'disponible' ? tagOccupation('disponible', { small: true }) : ''}${l._droits?.complet && !l.publie ? '<span class="pub sm">Brouillon</span>' : ''}</span>` : ''}
      </a>`;
    }).join('')}${traverse.map((l) => `<a class="unit ghost" href="#/l/${l.id}"><span class="meta">${icon('up', 13)} Suite ${esc(l.porte ? `du logement ${l.porte}` : `de : ${titreLogement(l, b).toLowerCase()}`)}</span></a>`).join('')}${!ici.length && !traverse.length ? '<span class="meta empty-floor">Aucun logement référencé</span>' : ''}</div></div>`;
  }

  el.innerHTML = `
    <div class="ph-head">
      <div class="crumbs">
        <nav aria-label="Fil d’Ariane"><a href="#" data-a="fermer">Bâtiments</a><span class="sep">/</span><span>${esc(b.adresse?.ville || '')}</span></nav>
        <div class="ph-actions">
          <button type="button" class="iconbtn ghost sm" data-a="centrer" title="Centrer la carte" aria-label="Centrer la carte">${icon('target', 16)}</button>
          ${db.complet ? `<button type="button" class="iconbtn ghost sm" data-a="exporter" title="Exporter un rapport PDF" aria-label="Exporter un rapport PDF">${icon('download', 16)}</button>` : ''}
          ${db.modifier ? `<button type="button" class="btn sm" data-a="modifier">${icon('edit', 14)}<span>Modifier</span></button>` : ''}
          ${boutonAgrandir()}<button type="button" class="iconbtn ghost sm" data-a="fermer" title="Fermer" aria-label="Fermer">${icon('x', 17)}</button>
        </div>
      </div>
      <h2>${esc(nomBatiment(b))}</h2>
      <div class="meta">${esc(b.adresse?.label || '')}${db.complet && b.organisationNom ? ` · ${esc(b.organisationNom)}` : ''}</div>
    </div>
    <dl class="facts">
      <div><dt>Type</dt><dd>${esc(TYPES[b.type] || '—')}</dd></div>
      <div><dt>Niveaux</dt><dd>${esc(b.etages ? `R+${b.etages}` : 'Plain-pied')}</dd></div>
      <div><dt>Ascenseur</dt><dd>${b.ascenseur ? 'Oui' : 'Non'}</dd></div>
      <div><dt>Logements</dt><dd>${ls.length}</dd></div>
    </dl>
    <div class="ph-body">
      ${galerie(b.photos)}
      ${ls.length ? `<section>
        <div class="sh">Répartition des statuts</div>
        ${barreStatuts(ls)}
        <div class="legend-inline">${STATUTS.filter((s) => c[s.id]).map((s) => `<span><span class="sw-c" style="background:${s.color}"></span>${esc(s.label)} <b>${c[s.id]}</b></span>`).join('')}</div>
        ${occ.disponible + occ.occupe ? `<div class="meta small dispo-l">Disponibles à la location : <b>${occ.disponible}</b> sur ${ls.length}${occ.disponible + occ.occupe < ls.length ? ` · ${ls.length - occ.disponible - occ.occupe} non renseigné${ls.length - occ.disponible - occ.occupe > 1 ? 's' : ''}` : ''}</div>` : ''}
      </section>` : ''}
      <section>
        <div class="sh"><span>Logements par étage</span>${db.ajouterLogement ? `<a class="link" href="#/l/nouveau?b=${b.id}">${icon('plus', 14, 2.2)}Ajouter un logement</a>` : ''}</div>
        <div class="floors">${etages}</div>
      </section>
      <section>
        <div class="sh"><span>Accessibilité du bâtiment</span><span class="meta small">${esc(resumeAcces(b.acc, 'batiment'))}</span></div>
        ${afficherAcces(b.acc, 'batiment')}
      </section>
      <section>
        <div class="sh"><span>À proximité</span><span class="meta small">${RAYON} m · OpenStreetMap</span></div>
        <div class="proxi" id="proxi"><div class="proxi-vide">Recherche des commerces et services…</div></div>
      </section>
      ${b.notes ? `<section><div class="sh">Notes</div><p class="notes">${esc(b.notes)}</p></section>` : ''}
      <section class="meta small">Coordonnées ${b.lat.toFixed(5)}, ${b.lon.toFixed(5)}${b.majLe ? ` · mis à jour le ${esc(fmtDate(b.majLe))}` : ''}</section>
    </div>`;

  brancherGalerie(el, b.photos || [], ctx.store);
  el.querySelectorAll('[data-a="fermer"]').forEach((x) => x.addEventListener('click', (e) => { e.preventDefault(); ctx.fermer(); }));
  el.querySelector('[data-a="modifier"]')?.addEventListener('click', () => ctx.aller(`#/b/${b.id}/modifier`));
  el.querySelector('[data-a="exporter"]')?.addEventListener('click', () => ctx.exporter({ t: 'b', id: b.id, titre: nomBatiment(b) }));
  el.querySelector('[data-a="centrer"]').addEventListener('click', () => ctx.centrer(b));
  remplirProximite(el.querySelector('#proxi'), b, ctx);
  return () => {};
}

// ---------------------------------------------------------------- commerces et services à proximité
const RAYON = 500;
const PAR_CAT = 3;
async function remplirProximite(box, b, ctx) {
  const res = await ctx.proximite(b);
  if (!box.isConnected) return;
  if (res === null) {
    box.innerHTML = `<div class="proxi-vide">Les commerces se chargent avec la carte autour du bâtiment. <button type="button" class="link" data-a="charger">Afficher le secteur</button></div>`;
    box.querySelector('[data-a="charger"]').addEventListener('click', () => ctx.aller(`#/b/${b.id}`, { voler: true }));
    return;
  }
  // un même lieu peut apparaître plusieurs fois (ex. arrêt de bus : un poteau par sens) : on garde le plus proche
  const vus = new Set();
  const uniques = res.filter((r) => { const k = `${r.cat}|${r.nom || r.type}`; if (vus.has(k)) return false; vus.add(k); return true; });
  const groupes = POI_CATS.map((c) => ({ c, items: uniques.filter((r) => r.cat === c.id).slice(0, PAR_CAT) })).filter((g) => g.items.length);
  if (!groupes.length) {
    box.innerHTML = `<div class="proxi-vide">Aucun commerce ni service référencé à moins de ${RAYON} m.</div>`;
    return;
  }
  const liste = [];
  box.innerHTML = groupes.map((g) => `<div class="px-cat">${pastillePoi(g.c, 18)}${esc(g.c.label)}</div>${g.items.map((r) => {
    liste.push(r);
    const nom = r.nom || r.type;
    return `<button type="button" class="px-it" data-k="${liste.length - 1}" title="Voir sur la carte"><b>${esc(nom)}</b><span class="d">${esc(fmtDistance(r.d))}</span>${r.nom ? `<span class="meta">${esc(r.type)}</span>` : ''}</button>`;
  }).join('')}`).join('');
  box.querySelectorAll('[data-k]').forEach((x) => x.addEventListener('click', () => ctx.montrerPoi(liste[+x.dataset.k])));
}

/** Aperçus fixes du scan (visiteurs) : vue d'ensemble et une coupe par niveau. */
function apercus(l) {
  const a = l.scan?.apercus || [];
  if (!a.length) return '<div class="placeholder">' + icon('cube', 22) + '<div><b>Scan 3D disponible</b><div class="meta">Aperçu non disponible.</div></div></div>';
  const n = Math.max(1, l.niveaux || 1);
  const leg = (x) => (x.vue === 'ensemble' ? 'Vue d’ensemble' : n > 1 ? `Coupe ${niveauNom((l.etage || 0) + (x.niveau || 0))}` : 'Coupe à 2,20 m');
  return `<div class="gallery apercus">${a.map((x, i) => `<button type="button" class="ph" data-apercu="${i}" aria-label="Agrandir : ${esc(leg(x))}"><img data-src="${esc(x.src)}" alt="${esc(leg(x))}" loading="lazy"><span>${esc(leg(x))}</span></button>`).join('')}</div>`;
}

// ---------------------------------------------------------------- fiche logement
export function ficheLogement(el, l, b, ctx, { scan: scanDirect = false } = {}) {
  const infos = l.infos || [], contacts = l.contacts || [], docs = l.documents || [];
  const hist = (l.historique || []).slice().sort((x, y) => cmp(y.date, x.date));
  const dl = l._droits || {};
  const moi = ctx.store.moi;
  const fav = moi && ctx.store.estFavori(l.id);
  const retour = encodeURIComponent(`#/l/${l.id}/scan`);
  el.innerHTML = `
    <div class="ph-head">
      <div class="crumbs">
        <nav aria-label="Fil d’Ariane"><a href="#" data-a="fermer">Bâtiments</a><span class="sep">/</span><a href="#/b/${b.id}">${esc(nomBatiment(b))}</a></nav>
        <div class="ph-actions">
          ${moi ? `<button type="button" class="iconbtn ghost sm fav${fav ? ' on' : ''}" data-a="favori" aria-pressed="${!!fav}" title="${fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}" aria-label="${fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}">${icon('star', 17)}</button>` : ''}
          ${dl.complet ? `<button type="button" class="iconbtn ghost sm" data-a="exporter" title="Exporter un rapport PDF" aria-label="Exporter un rapport PDF">${icon('download', 16)}</button>` : ''}
          ${dl.modifier ? `<button type="button" class="btn sm" data-a="modifier">${icon('edit', 14)}<span>Modifier</span></button>` : ''}
          ${boutonAgrandir()}<button type="button" class="iconbtn ghost sm" data-a="fermer" title="Fermer" aria-label="Fermer">${icon('x', 17)}</button>
        </div>
      </div>
      <div class="h2-row"><h2>${esc(titreLogement(l, b))}</h2>${tagOccupation(l.occupation)}${dl.complet && !l.publie ? '<span class="pub" title="Visible seulement du propriétaire et des admins">Brouillon</span>' : ''}</div>
      <div class="meta">${esc(b.adresse?.label || '')}${dl.complet && l.organisationNom ? ` · ${esc(l.organisationNom)}` : l.proprietaire?.type === 'entreprise' ? ` · ${esc(l.proprietaire.nom)}` : l.proprietaire?.type === 'particulier' ? ' · Propriétaire particulier' : ''}</div>
    </div>
    <dl class="facts">
      <div><dt>Statut</dt><dd>${chip(l.statut, { small: true })}</dd></div>
      <div><dt>Étage</dt><dd>${esc(etageLabel(l))}</dd></div>
      <div><dt>Typologie</dt><dd title="${esc([typologie(l), fmtSurface(l.surface)].filter(Boolean).join(' · '))}">${esc([typologie(l), fmtSurface(l.surface)].filter(Boolean).join(' · ') || '—')}</dd></div>
      <div><dt>Loyer CC</dt><dd>${typeof l.loyer === 'number' ? `${l.loyer.toLocaleString('fr-FR')} €` : '<span class="meta">Non renseigné</span>'}</dd></div>
    </dl>
    <div class="ph-body">
      <section>
        <div class="sh"><span>Scan 3D</span>${l.scan ? `<span class="meta small">${esc([l.scan.format?.toUpperCase(), fmtTaille(l.scan.taille), fmtDate(l.scan.date)].filter(Boolean).join(' · '))}</span>` : ''}</div>
        ${!l.scan ? `<div class="placeholder">${icon('cube', 22)}<div><b>Aucun scan</b>${dl.modifier ? '<div class="meta">Un fichier GLB peut être ajouté via « Modifier ».</div>' : ''}</div></div>`
          : dl.scan === 'apercu' ? `${apercus(l)}<div class="info-line">${icon('lock', 16)}<span>Créer un compte gratuit pour consulter ce scan en 3D (rotation, coupes, mesures). <a class="link" href="#/inscription?retour=${retour}">Créer un compte</a> · <a class="link" href="#/connexion?retour=${retour}">Se connecter</a></span></div>`
          : `<div class="v3d" id="v3d"><div class="v3d-poster"><button type="button" class="btn primary" data-a="scan">${icon('view3d', 17)}<span>Afficher le scan 3D</span></button><span class="meta small">${esc(fmtTaille(l.scan.taille))} à charger${dl.scan === 'consulter' ? ' · consultation uniquement, non téléchargeable' : ''}</span></div></div>${l.scan.note ? `<div class="meta small">${esc(l.scan.note)}</div>` : ''}`}
      </section>

      <section>
        <div class="sh"><span>Accessibilité du logement</span><span class="meta small">${esc(resumeAcces(l.acc, 'logement'))}</span></div>
        ${afficherAcces(l.acc, 'logement')}
        <details class="ax-bat"><summary>Accessibilité du bâtiment <span class="meta">· ${esc(resumeAcces(b.acc, 'batiment'))}</span></summary>${afficherAcces(b.acc, 'batiment')}</details>
      </section>

      ${l.photos && l.photos.length ? `<section><div class="sh"><span>Photos</span><span class="meta">${l.photos.length}</span></div>${galerie(l.photos)}</section>` : ''}

      <section>
        <div class="sh">Informations</div>
        <dl class="kvs">
          ${ligne('Porte / n°', esc(l.porte))}
          ${ligne('Pièces', esc(l.pieces))}
          ${ligne('Ascenseur (bâtiment)', b.ascenseur ? 'Oui' : 'Non')}
          ${infos.map((i) => ligne(i.label, esc(i.valeur))).join('')}
        </dl>
      </section>

      <section>
        <div class="sh">Contacts</div>
        ${contacts.length ? `<div class="contacts">${contacts.map((c) => `<div class="contact">
          <div class="avatar">${icon('user', 16)}</div>
          <div class="grow"><div class="meta">${esc(c.role)}</div><b>${esc(c.nom)}</b></div>
          ${c.tel ? `<a class="iconbtn" href="tel:${esc(c.tel.replace(/\s/g, ''))}" title="Appeler ${esc(c.tel)}" aria-label="Appeler ${esc(c.nom)}">${icon('phone', 16)}</a>` : ''}
          ${c.email ? `<a class="iconbtn" href="mailto:${esc(c.email)}" title="${esc(c.email)}" aria-label="Écrire à ${esc(c.nom)}">${icon('mail', 16)}</a>` : ''}
        </div>`).join('')}</div>` : '<div class="empty">Aucun contact</div>'}
      </section>

      ${dl.complet ? `<section>
        <div class="sh">Documents</div>
        ${docs.length ? `<div class="docs">${docs.map((d, i) => `<a class="doc" href="#" data-doc="${i}">${icon('file', 18)}<span class="grow"><b>${esc(d.titre)}</b><span class="meta">${esc([d.type?.toUpperCase(), fmtTaille(d.taille), fmtDate(d.date)].filter(Boolean).join(' · '))}</span></span>${icon(/^(pdf|svg|png|jpe?g|webp|gif|txt)$/i.test(d.type || '') ? 'ext' : 'download', 15)}</a>`).join('')}</div>` : '<div class="empty">Aucun document</div>'}
      </section>

      <section>
        <div class="sh">Historique</div>
        ${hist.length ? `<ol class="timeline">${hist.map((h) => `<li><time>${esc(fmtDate(h.date))}</time><span>${esc(h.libelle)}</span></li>`).join('')}</ol>` : '<div class="empty">Aucune date enregistrée</div>'}
      </section>` : ''}

      ${l.notes ? `<section><div class="sh">Notes</div><p class="notes">${esc(l.notes)}</p></section>` : ''}
      <section class="meta small">${l.majLe ? `Mis à jour le ${esc(fmtDate(l.majLe))}` : ''}</section>
    </div>`;

  let viewer = null, ferme = false;
  brancherGalerie(el, l.photos || [], ctx.store);
  el.querySelectorAll('[data-apercu]').forEach((x) => x.addEventListener('click', () => lightbox((l.scan.apercus || []).map((a) => ({ src: a.src, legende: x.parentElement.children[+x.dataset.apercu]?.querySelector('span')?.textContent || '' })), +x.dataset.apercu, ctx.store.fileUrl)));
  el.querySelectorAll('[data-a="fermer"]').forEach((x) => x.addEventListener('click', (e) => { e.preventDefault(); ctx.fermer(); }));
  el.querySelector('[data-a="modifier"]')?.addEventListener('click', () => ctx.aller(`#/l/${l.id}/modifier`));
  el.querySelector('[data-a="favori"]')?.addEventListener('click', async (e) => {
    const b2 = e.currentTarget;
    try {
      const oui = await ctx.store.basculerFavori(l.id);
      b2.classList.toggle('on', oui);
      b2.setAttribute('aria-pressed', oui);
      b2.title = oui ? 'Retirer des favoris' : 'Ajouter aux favoris';
      toast(oui ? 'Ajouté aux favoris' : 'Retiré des favoris', 'ok');
    } catch (ex) { toast(ex.message, 'err'); }
  });
  el.querySelector('[data-a="exporter"]')?.addEventListener('click', () => ctx.exporter({ t: 'l', id: l.id, titre: `${titreLogement(l, b)} · ${nomBatiment(b)}` }));
  el.querySelectorAll('[data-doc]').forEach((a) => a.addEventListener('click', async (e) => {
    e.preventDefault();
    const doc = docs[+a.dataset.doc];
    const u = await ctx.store.fileUrl(doc.src);
    // un fichier qui ne s'affiche pas dans le navigateur (SketchUp .skp, Word…) est téléchargé avec son nom
    const telecharger = !/^(pdf|svg|png|jpe?g|webp|gif|txt)$/i.test(doc.type || '');
    if (u) window.open(telecharger ? `${u}?telecharger=1` : u, '_blank', 'noopener');
  }));
  const btnScan = el.querySelector('[data-a="scan"]');
  const ouvrir = async () => {
    const box = el.querySelector('#v3d');
    let acces;
    try { acces = await ctx.store.scanUrl(l.id); } catch (ex) { toast(ex.message, 'err'); return; }
    const { ouvrirScan } = await import('./viewer3d.js');
    if (ferme) return;
    viewer = await ouvrirScan(box, acces.url, { nom: l.scan.nom, filigrane: acces.filigrane, niveaux: l.niveaux || 1 });
    if (ferme) viewer.detruire();
  };
  if (btnScan) {
    btnScan.addEventListener('click', ouvrir);
    // petits fichiers : ouverture directe ; gros fichiers : sur demande (données mobiles),
    // sauf arrivée par le lien du rapport (#/l/<id>/scan) : le scan est demandé explicitement
    if (scanDirect || (l.scan.taille || 0) < 1.5 * 1024 * 1024) ouvrir();
    if (scanDirect) setTimeout(() => el.querySelector('#v3d')?.scrollIntoView({ block: 'center' }), 60);
  }
  return () => { ferme = true; viewer?.detruire(); };
}
