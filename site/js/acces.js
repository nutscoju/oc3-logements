// =============================================================================
// Critères d'accessibilité : saisie (formulaires) et affichage (fiches).
// Structure des données : voir criteres.js.
// =============================================================================
import { criteresDe, sousDe } from './criteres.js';
import { esc, icon } from './ui.js';

const ETATS = [['oui', 'Accessible'], ['non', 'Non accessible'], ['', 'Non renseigné']];

const rec0 = () => ({ etat: null, sous: {}, infos: {}, equip: [], perso: [] });
function recDe(acc, id) {
  if (!acc[id]) acc[id] = rec0();
  const r = acc[id];
  r.sous = r.sous || {}; r.infos = r.infos || {}; r.equip = r.equip || []; r.perso = r.perso || [];
  return r;
}

// ---------------------------------------------------------------- saisie
function lignesInfos(r, cle) {
  return (r.infos[cle] || []).map((t, i) => `<div class="ai-it"><input type="text" data-info="${cle}" data-i="${i}" value="${esc(t)}" placeholder="Information complémentaire" aria-label="Information complémentaire"><button type="button" class="iconbtn sm ghost" data-del-info="${cle}" data-i="${i}" aria-label="Retirer cette information">${icon('x', 14)}</button></div>`).join('');
}

function ligneSous(r, s) {
  const v = r.sous[s.id];
  return `<div class="ae-row">
    <div class="ae-l1"><span>${esc(s.label)}</span><span class="ae-act">
      <span class="ae-seg"><button type="button" class="${v === 'oui' ? 'on oui' : ''}" data-sv="${s.id}" data-v="oui" aria-pressed="${v === 'oui'}">Oui</button><button type="button" class="${v === 'non' ? 'on non' : ''}" data-sv="${s.id}" data-v="non" aria-pressed="${v === 'non'}">Non</button></span>
      <button type="button" class="link" data-add-info="${s.id}">+ info</button></span></div>
    <div class="ai">${lignesInfos(r, s.id)}</div>
  </div>`;
}

function carteSaisie(c, r) {
  const etat = r.etat || '';
  let corps = '';
  if (r.etat === 'oui') {
    if (c.equipements) {
      corps += `<div class="ae-row"><div class="ae-eq">${c.equipements.map((e) => `<label class="chk"><input type="checkbox" data-equip="${e.id}"${r.equip.includes(e.id) ? ' checked' : ''}>${esc(e.label)}</label>`).join('')}
        ${r.perso.map((p, i) => `<span class="ae-perso"><input type="checkbox" data-perso-ok="${i}"${p.ok !== false ? ' checked' : ''} aria-label="Équipement présent"><input type="text" data-perso="${i}" value="${esc(p.label)}" placeholder="Équipement" aria-label="Équipement"><button type="button" class="iconbtn sm ghost" data-del-perso="${i}" aria-label="Retirer cet équipement">${icon('x', 14)}</button></span>`).join('')}
        </div><button type="button" class="link" data-add-perso>${icon('plus', 13, 2.2)}Ajouter un équipement</button></div>`;
    }
    if (c.groupes) corps += c.groupes.map((g) => `<div class="ae-grp">${esc(g.label)}</div>${g.sous.map((s) => ligneSous(r, s)).join('')}`).join('');
    else corps += (c.sous || []).map((s) => ligneSous(r, s)).join('');
  }
  // remarques au niveau de la catégorie (toujours possibles : « pas d'ascenseur », raison d'une non-accessibilité…)
  corps += `<div class="ae-row ae-rq"><div class="ae-l1"><span class="meta">${sousDe(c).length || c.equipements ? 'Remarques' : 'Informations'}</span><button type="button" class="link" data-add-info="_">+ info</button></div><div class="ai">${lignesInfos(r, '_')}</div></div>`;
  return `<div class="ae-card" data-cat="${c.id}">
    <div class="ae-h"><b>${esc(c.label)}${c.note ? ` <span class="meta">(${esc(c.note)})</span>` : ''}</b>
      <span class="ae-seg etat">${ETATS.map(([v, l]) => `<button type="button" class="${etat === v ? `on ${v || 'nr'}` : ''}" data-etat="${v}" aria-pressed="${etat === v}">${l}</button>`).join('')}</span></div>
    <div class="ae-b">${corps}</div>
  </div>`;
}

/** Éditeur des catégories d'un niveau ; modifie `acc` directement. */
export function editeurAcces(box, acc, niveau) {
  const cats = criteresDe(niveau);
  box.innerHTML = cats.map((c) => carteSaisie(c, recDe(acc, c.id))).join('');
  const redessiner = (carte, focus) => {
    const c = cats.find((x) => x.id === carte.dataset.cat);
    carte.outerHTML = carteSaisie(c, recDe(acc, c.id));
    if (focus) box.querySelector(`.ae-card[data-cat="${c.id}"] ${focus}`)?.focus();
  };
  box.addEventListener('click', (e) => {
    const carte = e.target.closest('.ae-card');
    if (!carte) return;
    const r = recDe(acc, carte.dataset.cat);
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.etat !== undefined) { r.etat = t.dataset.etat || null; redessiner(carte); return; }
    if (t.dataset.sv) {
      r.sous[t.dataset.sv] = r.sous[t.dataset.sv] === t.dataset.v ? undefined : t.dataset.v;
      if (!r.sous[t.dataset.sv]) delete r.sous[t.dataset.sv];
      t.parentElement.querySelectorAll('button').forEach((b) => {
        const on = r.sous[t.dataset.sv] === b.dataset.v;
        b.className = on ? `on ${b.dataset.v}` : '';
        b.setAttribute('aria-pressed', on);
      });
      return;
    }
    if (t.dataset.addInfo) {
      const k = t.dataset.addInfo;
      (r.infos[k] = r.infos[k] || []).push('');
      redessiner(carte, `[data-info="${k}"][data-i="${r.infos[k].length - 1}"]`);
      return;
    }
    if (t.dataset.delInfo) {
      r.infos[t.dataset.delInfo].splice(+t.dataset.i, 1);
      redessiner(carte);
      return;
    }
    if (t.hasAttribute('data-add-perso')) { r.perso.push({ label: '', ok: true }); redessiner(carte, `[data-perso="${r.perso.length - 1}"]`); return; }
    if (t.dataset.delPerso) { r.perso.splice(+t.dataset.delPerso, 1); redessiner(carte); }
  });
  box.addEventListener('input', (e) => {
    const carte = e.target.closest('.ae-card');
    if (!carte) return;
    const r = recDe(acc, carte.dataset.cat);
    if (e.target.dataset.info) r.infos[e.target.dataset.info][+e.target.dataset.i] = e.target.value;
    else if (e.target.dataset.perso) r.perso[+e.target.dataset.perso].label = e.target.value;
  });
  box.addEventListener('change', (e) => {
    const carte = e.target.closest('.ae-card');
    if (!carte) return;
    const r = recDe(acc, carte.dataset.cat);
    if (e.target.dataset.equip) {
      const id = e.target.dataset.equip;
      r.equip = e.target.checked ? [...new Set([...r.equip, id])] : r.equip.filter((x) => x !== id);
    } else if (e.target.dataset.persoOk) r.perso[+e.target.dataset.persoOk].ok = e.target.checked;
  });
}

/** Avant enregistrement : retire les lignes vides et les catégories sans aucune donnée. */
export function nettoyerAcces(acc) {
  for (const [id, r] of Object.entries(acc)) {
    for (const k of Object.keys(r.infos || {})) {
      r.infos[k] = r.infos[k].map((t) => t.trim()).filter(Boolean);
      if (!r.infos[k].length) delete r.infos[k];
    }
    r.perso = (r.perso || []).filter((p) => p.label.trim()).map((p) => ({ label: p.label.trim(), ok: p.ok !== false }));
    const vide = !r.etat && !Object.keys(r.sous || {}).length && !Object.keys(r.infos || {}).length && !(r.equip || []).length && !r.perso.length;
    if (vide) delete acc[id];
  }
  return acc;
}

// ---------------------------------------------------------------- affichage (fiches)
const badgeEtat = (v) => (v === 'oui' ? '<span class="ax ax-oui">Accessible</span>' : v === 'non' ? '<span class="ax ax-non">Non accessible</span>' : '<span class="ax ax-nr">Non renseigné</span>');
const marque = (v) => (v === 'oui' ? `<i class="axm oui" title="Oui">${icon('check', 13, 2.6)}</i>` : v === 'non' ? `<i class="axm non" title="Non">${icon('x', 13, 2.6)}</i>` : '<i class="axm nr" title="Non renseigné">–</i>');
const infosHtml = (liste) => (liste && liste.length ? `<ul class="ax-info">${liste.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '');

function blocCategorie(c, r = {}) {
  const sous = r.sous || {}, infos = r.infos || {};
  let corps = '';
  if (r.etat === 'oui') {
    if (c.equipements) {
      const eq = [...c.equipements.filter((e) => (r.equip || []).includes(e.id)).map((e) => e.label), ...(r.perso || []).filter((p) => p.ok !== false).map((p) => p.label)];
      if (eq.length) corps += `<div class="ax-row">${marque('oui')}<span>${eq.map(esc).join(' · ')}</span></div>`;
    }
    const ligne = (s) => `<div class="ax-row">${marque(sous[s.id])}<span>${esc(s.label)}${infosHtml(infos[s.id])}</span></div>`;
    if (c.groupes) corps += c.groupes.map((g) => `<div class="ax-grp">${esc(g.label)}</div>${g.sous.map(ligne).join('')}`).join('');
    else corps += (c.sous || []).map(ligne).join('');
  }
  corps += infosHtml(infos._);
  return `<div class="ax-cat"><div class="ax-h"><b>${esc(c.label)}</b>${badgeEtat(r.etat)}</div>${corps ? `<div class="ax-b">${corps}</div>` : ''}</div>`;
}

/** Bloc d'affichage des catégories d'un niveau. */
export function afficherAcces(acc, niveau) {
  const a = acc || {};
  return `<div class="ax-liste">${criteresDe(niveau).map((c) => blocCategorie(c, a[c.id])).join('')}</div>`;
}

/** Résumé : nombre de catégories renseignées / accessibles. */
export function resumeAcces(acc, niveau) {
  const cats = criteresDe(niveau), a = acc || {};
  const rens = cats.filter((c) => a[c.id] && a[c.id].etat).length;
  const ok = cats.filter((c) => a[c.id] && a[c.id].etat === 'oui').length;
  return `${ok} accessible${ok > 1 ? 's' : ''} sur ${cats.length} · ${rens} renseignée${rens > 1 ? 's' : ''}`;
}
