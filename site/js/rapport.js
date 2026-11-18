// =============================================================================
// Page rapport (A4) : construit le document à partir des données, puis propose l'impression / PDF.
// Paramètres : t (l = logement, b = bâtiment), id, s (rubriques séparées par des virgules),
//              m (fiche | dossier | synthese), org (organisme), imprimer=1 (boîte d'impression une fois prêt).
// Les données sont celles du navigateur (exemples + ajouts locaux), comme dans l'application.
// =============================================================================
import { createStore } from './store.js';
import {
  STATUT, STATUTS, OCCUPATION, compterOccupation, TYPES, POI_CATS, POI_CAT, niveauNom, niveauxDe, etageLabel, typologie, titreLogement,
  nomBatiment, niveauxBatiment, fmtDate, fmtSurface, fmtDistance, fmtTaille, cmp, compter, rueDe,
} from './model.js';
import { criteresDe } from './criteres.js';
import { esc } from './ui.js';
import { STYLE_CLAIR, CAT_POI, iconePoi, poisProches } from './map.js';
import { SECTIONS, MISES, ORG_DEFAUT, lienScan } from './rapport-def.js';

const P = new URLSearchParams(location.search);
const $ = (s) => document.querySelector(s);
const RAYON = 500;
const LOGO = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 30 52 40 32 50 12 40Z" fill="#86efac"/><path d="M12 40 32 50v7L12 47Z" fill="#16a34a"/><path d="M32 50 52 40v7L32 57Z" fill="#118a3c"/><path d="M21 45.2 26 47.7V54l-5-2.5Z" fill="#fff"/><path d="M32 21 52 31 32 41 12 31Z" fill="#fde68a"/><path d="M12 31 32 41v7L12 38Z" fill="#f59e0b"/><path d="M32 41 52 31v7L32 48Z" fill="#d48806"/><path d="M32 12 52 22 32 32 12 22Z" fill="#ddd6fe"/><path d="M12 22 32 32v7L12 29Z" fill="#7c3aed"/><path d="M32 32 52 22v7L32 39Z" fill="#6527c9"/><path d="M32 3 52 13 32 23 12 13Z" fill="#bcd5ff"/><path d="M12 13 32 23v7L12 20Z" fill="#1f6feb"/><path d="M32 23 52 13v7L32 30Z" fill="#174ea6"/></svg>';
const PIN = '<svg viewBox="0 0 34 44" aria-hidden="true"><path d="M17 43s15-14.5 15-26A15 15 0 0 0 2 17c0 11.5 15 26 15 26Z" fill="#1f6feb" stroke="#fff" stroke-width="2.5"/><circle cx="17" cy="17" r="6" fill="#fff"/></svg>';
const aujourdhui = new Date();
const dateLongue = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(aujourdhui);
const dateCourte = new Intl.DateTimeFormat('fr-FR').format(aujourdhui);
const euros = (v) => (typeof v === 'number' ? `${v.toLocaleString('fr-FR')} €` : '');
const avecSup = (s) => esc(s).replace(/³/g, '<sup>3</sup>');
const cssTexte = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ');

function etat(msg, fini = false) {
  $('#etat').innerHTML = fini ? esc(msg) : `<span class="spin"></span>${esc(msg)}`;
}

// ---------------------------------------------------------------- carte de situation + commerces proches
function cercle(lon, lat, r, n = 72) {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180), ky = 110540;
  const pts = Array.from({ length: n + 1 }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    return [lon + (r * Math.cos(a)) / kx, lat + (r * Math.sin(a)) / ky];
  });
  return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [pts] }, properties: {} };
}

async function carteSituation(b) {
  const maplibregl = window.maplibregl;
  if (!maplibregl) return null;
  const st = STYLE_CLAIR();
  const map = new maplibregl.Map({
    container: $('#carteTmp'), center: [b.lon, b.lat], zoom: 15.7, interactive: false, attributionControl: false,
    pixelRatio: 2, fadeDuration: 0, canvasContextAttributes: { preserveDrawingBuffer: true }, locale: st.locale,
  });
  try {
    map.setStyle(st.url, st.options);
    await new Promise((ok, ko) => { map.once('style.load', ok); setTimeout(() => ko(new Error('Fond de carte indisponible')), 20000); });
    for (const l of map.getStyle().layers) if (l.id === 'building-3d' || l['source-layer'] === 'poi') map.setLayoutProperty(l.id, 'visibility', 'none');
    for (const c of POI_CATS) if (!map.hasImage(`poi-${c.id}`)) map.addImage(`poi-${c.id}`, iconePoi(c), { pixelRatio: 2 });
    map.addSource('rayon', { type: 'geojson', data: cercle(b.lon, b.lat, RAYON) });
    map.addLayer({ id: 'rayon-f', type: 'fill', source: 'rayon', paint: { 'fill-color': '#1f6feb', 'fill-opacity': 0.05 } });
    map.addLayer({ id: 'rayon-l', type: 'line', source: 'rayon', paint: { 'line-color': '#1f6feb', 'line-width': 1.6, 'line-dasharray': [3, 2] } });
    map.addLayer({
      id: 'pmr-poi', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi', minzoom: 13,
      filter: ['all', ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false], ['!=', CAT_POI, '']],
      layout: { 'icon-image': ['concat', 'poi-', CAT_POI], 'icon-size': 0.8, 'symbol-sort-key': ['get', 'rank'] },
    });
    await new Promise((ok) => { const t = setTimeout(ok, 25000); map.once('idle', () => { clearTimeout(t); ok(); }); });
    return { image: map.getCanvas().toDataURL('image/jpeg', 0.92), pois: poisProches(map, b.lon, b.lat, RAYON) };
  } catch (e) {
    console.warn(e);
    return null;
  } finally {
    map.remove();
  }
}

// ---------------------------------------------------------------- briques communes
const statutHtml = (s) => (STATUT[s] ? `<span class="statut" style="color:${STATUT[s].color}"><i></i>${esc(STATUT[s].label)}</span>` : '');
const etatHtml = (v) => (v === 'oui' ? '<span class="et oui">Accessible</span>' : v === 'non' ? '<span class="et non">Non accessible</span>' : '<span class="et nr">Non renseigné</span>');
const marque = (v) => `<span class="mk ${v || 'nr'}">${v === 'oui' ? '✓' : v === 'non' ? '✗' : '–'}</span>`;
const item = (v, label, infos) => `<div class="it">${marque(v)}<span>${esc(label)}${infos && infos.length ? `<small>${infos.map(esc).join(' · ')}</small>` : ''}</span></div>`;
const kv = (lignes) => `<table class="t kv"><tbody>${lignes.filter(([, v]) => v !== '' && v != null).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`).join('')}</tbody></table>`;
const faits = (liste) => `<dl class="faits">${liste.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v || '—'}</dd></div>`).join('')}</dl>`;
const vide = (t) => `<p class="note">${esc(t)}</p>`;

function accDetail(acc, niveau) {
  const a = acc || {};
  return criteresDe(niveau).map((c) => {
    const r = a[c.id] || {}, sous = r.sous || {}, infos = r.infos || {};
    let items = '';
    if (r.etat === 'oui') {
      if (c.equipements) {
        const eq = [...c.equipements.filter((e) => (r.equip || []).includes(e.id)).map((e) => e.label), ...(r.perso || []).filter((p) => p.ok !== false).map((p) => p.label)];
        items += eq.map((t) => item('oui', t)).join('');
      }
      const ligne = (s) => item(sous[s.id], s.label, infos[s.id]);
      if (c.groupes) items += c.groupes.map((g) => `<div class="g">${esc(g.label)}</div>${g.sous.map(ligne).join('')}`).join('');
      else items += (c.sous || []).map(ligne).join('');
    }
    const rq = (infos._ || []).length ? `<div class="acc-rq">${infos._.map(esc).join(' · ')}</div>` : '';
    return `<div class="acc-bloc"><div class="acc-h"><span>${esc(c.label)}${c.note ? ` <span class="note">(${esc(c.note)})</span>` : ''}</span>${etatHtml(r.etat)}</div>${items ? `<div class="acc-items">${items}</div>` : ''}${rq}</div>`;
  }).join('');
}

function accCompact(acc, niveau) {
  const a = acc || {};
  return `<table class="t acc-compact"><tbody>${criteresDe(niveau).map((c) => {
    const r = a[c.id] || {}, v = Object.values(r.sous || {});
    const oui = v.filter((x) => x === 'oui').length, non = v.filter((x) => x === 'non').length;
    const bilan = r.etat === 'oui' && (oui || non) ? `${oui} ✓ · ${non} ✗` : '';
    return `<tr><td>${esc(c.label)}</td><td class="c">${etatHtml(r.etat)}</td><td class="n bilan">${bilan}</td></tr>`;
  }).join('')}</tbody></table>`;
}

function proximite(pois, parCat = 3) {
  if (!pois) return vide('Commerces et services : fond de carte indisponible au moment de l’édition.');
  const vus = new Set();
  const uniques = pois.filter((r) => { const k = `${r.cat}|${r.nom || r.type}`; if (vus.has(k)) return false; vus.add(k); return true; });
  const lignes = POI_CATS.map((c) => {
    const l = uniques.filter((r) => r.cat === c.id).slice(0, parCat);
    if (!l.length) return '';
    return l.map((r, i) => `<tr><td>${i === 0 ? `<span class="poi"><i style="background:${c.color}"></i>${esc(c.label)}</span>` : ''}</td><td>${esc(r.nom || r.type)}</td><td>${r.nom ? esc(r.type) : ''}</td><td class="n">${esc(fmtDistance(r.d))}</td></tr>`).join('');
  }).join('');
  if (!lignes) return vide(`Aucun commerce ni service référencé à moins de ${RAYON} m.`);
  return `<table class="t"><thead><tr><th>Catégorie</th><th>Lieu</th><th>Type</th><th style="text-align:right">Distance*</th></tr></thead><tbody>${lignes}</tbody></table>
    <p class="note">* Distance à vol d’oiseau depuis le bâtiment, dans un rayon de ${RAYON} m (pas un trajet à pied). Source : OpenStreetMap, liste indicative et susceptible d’être incomplète.</p>`;
}

function proximiteCompacte(pois, parCat = 2) {
  if (!pois) return vide('Fond de carte indisponible au moment de l’édition.');
  const vus = new Set();
  const uniques = pois.filter((r) => { const k = `${r.cat}|${r.nom || r.type}`; if (vus.has(k)) return false; vus.add(k); return true; });
  const lignes = POI_CATS.map((c) => {
    const l = uniques.filter((r) => r.cat === c.id).slice(0, parCat);
    return l.length ? `<li><span class="poi"><i style="background:${c.color}"></i>${esc(c.label)}</span><span>${l.map((r) => `${esc(r.nom || r.type)} <b>${esc(fmtDistance(r.d))}</b>`).join(' · ')}</span></li>` : '';
  }).join('');
  return lignes ? `<ul class="liste-c">${lignes}</ul><p class="note">Distances à vol d’oiseau, rayon ${RAYON} m. Source : OpenStreetMap.</p>` : vide(`Aucun commerce ni service à moins de ${RAYON} m.`);
}
function contactsCompacts(lignes) {
  return `<ul class="liste-c">${lignes.map((c) => `<li><span class="meta-c">${esc(c.role)}</span><span><b>${esc(c.nom)}</b>${c.tel ? ` · ${esc(c.tel)}` : ''}${c.email ? `<br>${esc(c.email)}` : ''}</span></li>`).join('')}</ul>`;
}

const figure = (src, legende, classe = '') => `<figure class="${classe}"><img src="${src}" alt="${esc(legende || '')}">${legende ? `<figcaption>${legende}</figcaption>` : ''}</figure>`;
/** QR code en SVG vectoriel (net à l'impression), correction d'erreur M (15 %). */
async function qrSvg(texte) {
  const { encode } = await import('uqr');
  const { size, data } = encode(texte, { ecc: 'M', border: 0 });
  let d = '';
  data.forEach((ligne, y) => ligne.forEach((noir, x) => { if (noir) d += `M${x} ${y}h1v1h-1z`; }));
  return `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code vers le relevé 3D"><path d="${d}" fill="#000"/></svg>`;
}
const blocQr = (qr, compact = false) => `<div class="qr${compact ? ' compact' : ''}"><div class="qr-code">${qr.svg}</div><div class="qr-t"><b>Relevé 3D en ligne</b><span>${compact ? 'Scanner pour ouvrir le scan 3D.' : 'Scanner le code ou suivre le lien pour ouvrir le scan dans la visionneuse 3D du site : rotation, coupes, mesures.'}</span><a href="${esc(qr.url)}">${esc(qr.url.replace(/^https?:\/\//, ''))}</a></div></div>`;
const situation = (carte) => (carte ? `<figure class="situation"><div class="cadre"><img src="${carte.image}" alt="Plan de situation"><span class="pin">${PIN}</span></div><figcaption><b>Plan de situation</b> · cercle de ${RAYON} m · © contributeurs OpenStreetMap, OpenMapTiles, OpenFreeMap</figcaption></figure>` : vide('Plan de situation : fond de carte indisponible au moment de l’édition.'));

// ---------------------------------------------------------------- contenu des rubriques
async function rubriques(ctx) {
  const { type, l, b, store, secs, carte, scan } = ctx;
  const ls = store.logementsDe(b.id);
  const out = [];
  // html null : rien à montrer, la rubrique est omise du document
  const ajouter = (id, titre, html, compl = '') => { if (secs.has(id) && html) out.push({ id, titre, html, compl }); };

  // identification
  if (type === 'l') {
    ajouter('ident', 'Identification', kv([
      ['Bâtiment', b.nom ? esc(b.nom) : ''], ['Adresse', esc(b.adresse?.label || '')], ['Type de bâtiment', esc(`${TYPES[b.type] || ''} · ${niveauxBatiment(b)}`)],
      ['Logement', esc(`${l.porte || titreLogement(l, b)}${(l.niveaux || 1) > 1 ? ` · ${typologie(l)} sur ${l.niveaux} niveaux` : ''}`)],
      ['Loyer charges comprises', typeof l.loyer === 'number' ? `${euros(l.loyer)} par mois` : 'Non renseigné'],
      ['Occupation', OCCUPATION[l.occupation] ? `${OCCUPATION[l.occupation].label} (${OCCUPATION[l.occupation].desc.toLowerCase()})` : 'Non renseignée'],
      ['Coordonnées GPS', `${b.lat.toFixed(5)}, ${b.lon.toFixed(5)}`], ['Référence', esc(l.id.toUpperCase())], ['Dernière mise à jour', esc(fmtDate(l.majLe))],
    ]));
  } else {
    const loyers = ls.map((x) => x.loyer).filter((x) => typeof x === 'number');
    ajouter('ident', 'Identification', kv([
      ['Nom', esc(b.nom || '')], ['Adresse', esc(b.adresse?.label || '')], ['Niveaux', esc(niveauxBatiment(b))],
      ['Logements disponibles', `${compterOccupation(ls).disponible} sur ${ls.length}`],
      ['Loyers charges comprises', loyers.length ? `${euros(Math.min(...loyers))} à ${euros(Math.max(...loyers))} par mois` : 'Non renseignés'],
      ['Coordonnées GPS', `${b.lat.toFixed(5)}, ${b.lon.toFixed(5)}`], ['Référence', esc(b.id.toUpperCase())], ['Dernière mise à jour', esc(fmtDate(b.majLe))],
    ]));
  }

  // photos
  if (secs.has('photos')) {
    const groupes = type === 'l' ? [['Logement', l.photos || []], ['Bâtiment', b.photos || []]] : [['', b.photos || []]];
    let n = 0, html = '';
    for (const [titre, photos] of groupes) {
      if (!photos.length) continue;
      const figs = [];
      for (const p of photos) figs.push(figure(await store.fileUrl(p.src), `<b>Photo ${++n}</b>${p.legende ? ` · ${esc(p.legende)}` : ''}`));
      html += `${titre && groupes.length > 1 ? `<h3>${esc(titre)}</h3>` : ''}<div class="photos">${figs.join('')}</div>`;
    }
    ajouter('photos', 'Photos', html || null, n ? `${n} photo${n > 1 ? 's' : ''}` : '');
  }

  // relevé 3D
  if (type === 'l' && secs.has('scan')) {
    let html;
    if (!l.scan) html = null;
    else {
      if (!scan) html = vide('Relevé 3D enregistré, mais les vues n’ont pas pu être calculées (connexion ou format).');
      else {
        // une coupe par niveau (duplex, triplex), chacune à 2,20 m au plus au-dessus du plancher
        const multi = scan.coupes.length > 1;
        const legCoupe = (c) => (multi ? `<b>Coupe ${niveauNom((l.etage || 0) + c.niveau)}</b> à ${String(c.hauteur.toFixed(2)).replace('.', ',')} m du plancher` : `<b>Coupe horizontale</b> à ${String(c.hauteur.toFixed(2)).replace('.', ',')} m du sol`);
        html = `<div class="duo">${figure(scan.ensemble, '<b>Vue d’ensemble</b>', 'libre')}${scan.coupes.map((c) => figure(c.image, legCoupe(c), 'libre')).join('')}</div>`
          + kv([['Fichier', esc(l.scan.nom || '')], ['Format', esc((l.scan.format || '').toUpperCase())], ['Taille', esc(fmtTaille(l.scan.taille))], ['Date du relevé', esc(fmtDate(l.scan.date))],
            ['Emprise du modèle', `${scan.dimensions.x.toFixed(1).replace('.', ',')} × ${scan.dimensions.z.toFixed(1).replace('.', ',')} m, hauteur ${scan.dimensions.y.toFixed(1).replace('.', ',')} m`], ['Remarque', esc(l.scan.note || '')]]);
      }
      html += ctx.qr ? blocQr(ctx.qr) : `<p class="note">Pas de QR code : cette fiche ou ce scan n’existe que dans ce navigateur (partage prévu avec le stockage en ligne).</p>`;
    }
    ajouter('scan', 'Relevé 3D', html);
  }

  ajouter('situation', 'Plan de situation', situation(carte));
  if (type === 'l') ajouter('acc_log', 'Accessibilité du logement', accDetail(l.acc, 'logement'));
  ajouter('acc_bat', 'Accessibilité du bâtiment', accDetail(b.acc, 'batiment'), type === 'l' ? 'Parties communes' : '');

  // logements du bâtiment
  if (type === 'b') {
    const tri = ls.slice().sort((x, y) => (y.etage || 0) - (x.etage || 0) || cmp(x.porte, y.porte));
    ajouter('logements', 'Logements', tri.length ? `<table class="t"><thead><tr><th>Étage</th><th>Logement</th><th>Typologie</th><th style="text-align:right">Surface</th><th style="text-align:right">Loyer CC</th><th>Occupation</th><th>Statut</th><th>Scan 3D</th></tr></thead><tbody>${tri.map((x) => `<tr><td>${esc(etageLabel(x))}</td><td>${esc(x.porte || titreLogement(x, b))}</td><td>${esc(typologie(x))}</td><td class="n">${esc(fmtSurface(x.surface))}</td><td class="n">${euros(x.loyer) || '—'}</td><td>${esc(OCCUPATION[x.occupation]?.label || '—')}</td><td>${statutHtml(x.statut)}</td><td>${x.scan ? 'Oui' : '—'}</td></tr>`).join('')}</tbody></table>` : vide('Aucun logement référencé.'), `${tri.length} logement${tri.length > 1 ? 's' : ''}`);
  }

  ajouter('proximite', 'Commerces et services à proximité', proximite(carte && carte.pois), `rayon ${RAYON} m, à vol d’oiseau`);

  // contacts
  if (secs.has('contacts')) {
    let lignes = [];
    if (type === 'l') lignes = (l.contacts || []).map((c) => ({ ...c, pour: '' }));
    else {
      const m = new Map();
      for (const x of ls) for (const c of x.contacts || []) {
        const k = `${c.role}|${c.nom}`;
        if (!m.has(k)) m.set(k, { ...c, pour: [] });
        m.get(k).pour.push(x.porte || titreLogement(x, b));
      }
      lignes = [...m.values()].map((c) => ({ ...c, pour: c.pour.join(', ') }));
    }
    ajouter('contacts', 'Contacts', !lignes.length ? null : ctx.mise === 'synthese' ? contactsCompacts(lignes) : `<table class="t"><thead><tr><th>Rôle</th><th>Nom</th><th>Téléphone</th><th>E-mail</th>${type === 'b' ? '<th>Logements</th>' : ''}</tr></thead><tbody>${lignes.map((c) => `<tr><td>${esc(c.role)}</td><td>${esc(c.nom)}</td><td style="white-space:nowrap">${esc(c.tel || '')}</td><td>${esc(c.email || '')}</td>${type === 'b' ? `<td>${esc(c.pour)}</td>` : ''}</tr>`).join('')}</tbody></table>`);
  }

  if (type === 'l') {
    ajouter('infos', 'Informations complémentaires', (l.infos || []).length ? kv(l.infos.map((i) => [i.label, esc(i.valeur)])) : null);
    if (secs.has('documents')) {
      const docs = l.documents || [];
      let html = '';
      if (docs.length) {
        html += `<table class="t"><thead><tr><th>Document</th><th>Type</th><th>Date</th></tr></thead><tbody>${docs.map((d) => `<tr><td>${esc(d.titre)}</td><td>${esc((d.type || '').toUpperCase())}</td><td>${esc(fmtDate(d.date))}</td></tr>`).join('')}</tbody></table>`;
        for (const d of docs.filter((x) => /^(svg|png|jpe?g|webp)$/i.test(x.type || ''))) html += `<div style="margin-top:4mm">${figure(await store.fileUrl(d.src), `<b>${esc(d.titre)}</b>`, 'libre')}</div>`;
      }
      ajouter('documents', 'Documents et plans', html || null);
    }
    const hist = (l.historique || []).slice().sort((x, y) => cmp(y.date, x.date));
    ajouter('historique', 'Historique', hist.length ? `<table class="t"><tbody>${hist.map((h) => `<tr><td style="width:32mm;white-space:nowrap">${esc(fmtDate(h.date))}</td><td>${esc(h.libelle)}</td></tr>`).join('')}</tbody></table>` : null);
  }
  const notes = type === 'l' ? l.notes : b.notes;
  ajouter('notes', 'Notes', notes ? `<p style="margin:0;white-space:pre-wrap">${esc(notes)}</p>` : null);
  const ordre = SECTIONS[type].map((s) => s.id);
  return out.sort((x, y) => ordre.indexOf(x.id) - ordre.indexOf(y.id));
}

// ---------------------------------------------------------------- mises en page
function entete(ctx) {
  return `<header class="entete"><div class="marque">${LOGO}<div><b>${avecSup(ctx.org)}</b><span class="org">Recensement des logements PMR</span></div></div>
    <div class="meta-doc"><b>${ctx.type === 'l' ? 'Rapport de logement' : 'Rapport de bâtiment'}</b><br>Réf. ${esc(ctx.ref)} · édité le ${esc(dateLongue)}</div></header>`;
}
function titreBloc(ctx) {
  const { type, l, b } = ctx;
  return `<div class="titre"><div><div class="sur">${type === 'l' && b.nom ? esc(b.nom) : esc(TYPES[b.type] || 'Bâtiment')}</div><h1>${esc(ctx.titre)}</h1><div class="adresse">${esc(b.adresse?.label || '')}</div></div>${type === 'l' ? statutHtml(l.statut) : ''}</div>`;
}
function faitsDe(ctx) {
  const { type, l, b, store } = ctx;
  if (type === 'l') {
    return faits([['Statut', esc(STATUT[l.statut]?.label || '')], ['Étage', esc(etageLabel(l))], ['Typologie', esc(typologie(l))], ['Surface', esc(fmtSurface(l.surface))],
      ['Occupation', esc(OCCUPATION[l.occupation]?.label || '')], ['Loyer CC', euros(l.loyer)], ['Bâtiment', esc(`${TYPES[b.type] || ''} ${b.etages ? `R+${b.etages}` : 'plain-pied'}`)], ['Ascenseur', b.ascenseur ? 'Oui' : 'Non']]);
  }
  const c = compter(store.logementsDe(b.id));
  return faits([['Type', esc(TYPES[b.type] || '')], ['Niveaux', esc(b.etages ? `R+${b.etages}` : 'Plain-pied')], ['Ascenseur', b.ascenseur ? 'Oui' : 'Non'], ['Logements', (() => { const ls = store.logementsDe(b.id), d = compterOccupation(ls).disponible; return `${ls.length}${d ? ` dont ${d} disponible${d > 1 ? 's' : ''}` : ''}`; })()],
    ...STATUTS.map((s) => [s.label, String(c[s.id])])]);
}
const sectionHtml = (r, i, numeros = true) => `<section class="r-sec" data-sec="${r.id}"><h2>${numeros ? `<span class="num">${String(i + 1).padStart(2, '0')}</span>` : ''}<span>${esc(r.titre)}</span>${r.compl ? `<span class="compl">${esc(r.compl)}</span>` : ''}</h2>${r.html}</section>`;

function miseFiche(ctx, secs) {
  return `<div class="m-fiche">${entete(ctx)}${titreBloc(ctx)}${faitsDe(ctx)}${secs.map((r, i) => sectionHtml(r, i)).join('')}</div>`;
}

function miseDossier(ctx, secs) {
  const { type, l, b, scan, carte, photo1 } = ctx;
  const visuel = scan ? scan.ensemble : photo1 || (carte && carte.image);
  const corps = secs.map((r, i) => `<section class="r-sec" data-sec="${r.id}"><h2><span class="num">${String(i + 1).padStart(2, '0')}</span>${esc(r.titre)}${r.compl ? `<span class="compl">${esc(r.compl)}</span>` : ''}</h2><div>${r.id === 'ident' ? faitsDe(ctx) + '<div style="height:4mm"></div>' : ''}${r.html}</div></section>`).join('');
  return `<div class="m-dossier"><div class="couverture">
      <div class="cv-haut"><div class="marque">${LOGO}<div><b>${avecSup(ctx.org)}</b><span class="org">Recensement des logements PMR</span></div></div><span class="meta-doc">${esc(dateLongue)}</span></div>
      <div class="cv-type">${type === 'l' ? 'Rapport de logement' : 'Rapport de bâtiment'}</div>
      <div class="cv-titre">${esc(ctx.titre)}</div>
      <div class="cv-adr">${type === 'l' && b.nom ? `${esc(b.nom)} · ` : ''}${esc(b.adresse?.label || '')}</div>
      ${visuel ? `<div class="cv-img"><img src="${visuel}" alt=""></div>` : ''}
      <dl class="cv-bas"><div><dt>Référence</dt><dd>${esc(ctx.ref)}</dd></div><div><dt>${type === 'l' ? 'Statut PMR' : 'Logements'}</dt><dd>${type === 'l' ? esc(STATUT[l.statut]?.label || '') : String(ctx.store.logementsDe(b.id).length)}</dd></div>
        <div><dt>Édité le</dt><dd>${esc(dateCourte)}</dd></div><div><dt>Établi par</dt><dd>${avecSup(ctx.org)}</dd></div></dl>
    </div>${corps}</div>`;
}

function miseSynthese(ctx, secs) {
  const { scan, photo1 } = ctx;
  const par = Object.fromEntries(secs.map((r) => [r.id, r]));
  const gauche = ['ident', 'contacts', 'proximite', 'historique'];
  const droite = ['scan', 'acc_log', 'acc_bat', 'logements', 'photos', 'situation', 'infos', 'documents'];
  const visuel = scan ? scan.ensemble : photo1;
  // en synthèse : accessibilité résumée, commerces limités à 2 par catégorie, photos en vignettes
  const remplacer = (r) => {
    if (r.id === 'acc_log') return { ...r, html: accCompact(ctx.l.acc, 'logement') };
    if (r.id === 'acc_bat') return { ...r, html: accCompact(ctx.b.acc, 'batiment') };
    if (r.id === 'proximite') return { ...r, html: proximiteCompacte(ctx.carte && ctx.carte.pois, 2) };
    if (r.id === 'scan' && scan) return { ...r, html: `<div class="duo">${figure(scan.ensemble, '<b>Vue d’ensemble</b>', 'libre')}${figure(scan.coupe, '<b>Coupe</b> à 2,20 m', 'libre')}</div>${ctx.qr ? blocQr(ctx.qr, true) : ''}` };
    return r;
  };
  const col = (ids) => ids.filter((id) => par[id]).map((id) => sectionHtml(remplacer(par[id]), 0, false)).join('');
  return `<div class="m-synthese">${entete(ctx)}${titreBloc(ctx)}${faitsDe(ctx)}
    <div class="cols"><div>${col(gauche)}</div><div>${visuel && !par.scan ? `<div class="r-sec visuel">${figure(visuel, '')}</div>` : ''}${col(droite)}</div></div>
    ${par.notes ? sectionHtml(par.notes, 0, false) : ''}</div>`;
}

// ---------------------------------------------------------------- démarrage
async function demarrer() {
  const type = P.get('t') === 'b' ? 'b' : 'l';
  const id = P.get('id') || '';
  const mise = MISES.some((m) => m.id === P.get('m')) ? P.get('m') : 'fiche';
  const org = (P.get('org') || ORG_DEFAUT).trim().slice(0, 80) || ORG_DEFAUT;
  const defs = SECTIONS[type];
  const demandees = (P.get('s') || defs.map((s) => s.id).join(',')).split(',');
  const secs = new Set(defs.filter((s) => s.fixe || demandees.includes(s.id)).map((s) => s.id));

  $('#btnFermer').onclick = () => (window.opener ? window.close() : history.back());
  $('#btnImprimer').onclick = () => window.print();

  const store = createStore();
  try { await store.load(); } catch (e) { $('#doc').innerHTML = `<p class="erreur">Données indisponibles : ${esc(e.message)}</p>`; return; }
  let l = null, b = null;
  if (type === 'l') { l = store.getLogement(id); b = l && store.getBatiment(l.batimentId); } else b = store.getBatiment(id);
  if (!b) { $('#doc').innerHTML = '<p class="erreur">Fiche introuvable, ou non visible avec ce compte.</p>'; etat('Fiche introuvable', true); window.rapportPret = true; return; }

  const titre = type === 'l' ? `${titreLogement(l, b)} · ${b.nom || rueDe(b)}` : nomBatiment(b);
  document.title = `Rapport · ${titre}`; // nom proposé pour le fichier PDF
  const ctx = { type, l, b, store, secs, org, mise, titre: type === 'l' ? titreLogement(l, b) : nomBatiment(b), ref: (type === 'l' ? l.id : b.id).toUpperCase() };

  etat('Préparation : plan de situation, vues 3D…');
  const [carte, scan] = await Promise.all([
    secs.has('situation') || secs.has('proximite') ? carteSituation(b) : null,
    type === 'l' && secs.has('scan') && l.scan
      ? store.scanUrl(l.id).then((a) => import('./rendu3d.js').then((m) => m.imagesScan(a.url, { niveaux: l.niveaux || 1 }))).catch((e) => { console.warn(e); return null; })
      : null,
  ]);
  ctx.carte = carte;
  ctx.scan = scan;
  // QR code vers la visionneuse en ligne : seulement si la fiche et le scan existent aussi sur le site publié
  if (type === 'l' && secs.has('scan') && l.scan && l.publie !== false) {
    const url = lienScan(l.id);
    ctx.qr = await qrSvg(url).then((svg) => ({ url, svg })).catch((e) => { console.warn(e); return null; });
  }
  const p1 = (type === 'l' ? l.photos?.[0] || b.photos?.[0] : b.photos?.[0]);
  ctx.photo1 = p1 ? await store.fileUrl(p1.src) : null;

  const liste = await rubriques(ctx);
  const html = mise === 'dossier' ? miseDossier(ctx, liste) : mise === 'synthese' ? miseSynthese(ctx, liste) : miseFiche(ctx, liste);
  $('#doc').innerHTML = html;

  // pied de page de chaque page imprimée : organisme, titre, date, pagination
  const pied = `${org} · ${type === 'l' ? 'Rapport de logement' : 'Rapport de bâtiment'} · ${titre} · ${dateCourte}`;
  const st = document.createElement('style');
  st.textContent = `@page { @bottom-left { content: "${cssTexte(pied)}"; font: 7.5pt "Segoe UI", sans-serif; color: #64748b; }
    @bottom-right { content: "Page " counter(page) " / " counter(pages); font: 7.5pt "Segoe UI", sans-serif; color: #64748b; } }
    ${mise === 'dossier' ? '@page :first { @bottom-left { content: none; } @bottom-right { content: none; } }' : ''}`;
  document.head.appendChild(st);

  await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((ok) => { img.onload = img.onerror = ok; }))));
  await document.fonts.ready;
  window.rapportPret = true;
  etat(`Rapport prêt · ${MISES.find((m) => m.id === mise).label} · ${liste.length} rubrique${liste.length > 1 ? 's' : ''}`, true);
  $('#btnImprimer').disabled = false;
  if (P.get('imprimer') === '1') setTimeout(() => window.print(), 400);
}

demarrer().catch((e) => {
  console.error(e);
  $('#doc').innerHTML = `<p class="erreur">Le rapport n’a pas pu être construit : ${esc(e.message)}</p>`;
  etat('Erreur', true);
  window.rapportPret = true;
});
