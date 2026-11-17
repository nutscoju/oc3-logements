// Recherche globale (barre du haut) : bâtiments, logements et adresses (Géoplateforme).
// Ce n'est pas un filtre : on choisit un résultat et la carte s'y rend.
import { STATUT, nomBatiment, titreLogement, typologie, etageLabel, norm } from './model.js';
import { esc, icon, debounce } from './ui.js';
import { rechercher } from './geocode.js';

export function brancherRecherche(input, { store, ouvrir, allerAdresse, bias }) {
  const box = input.closest('.search');
  const list = document.createElement('div');
  list.className = 'sr-list';
  list.id = 'sr-liste';
  list.setAttribute('role', 'listbox');
  list.hidden = true;
  box.appendChild(list);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-expanded', 'false');

  let items = [], actif = -1, adresses = [], etatAdr = '', ctrl = null;

  function locaux(q) {
    const mots = norm(q).split(/\s+/).filter(Boolean);
    if (!mots.length) return [];
    const bats = [], logs = [];
    for (const b of store.batiments) {
      const t = norm([b.nom, b.adresse?.label, b.type].join(' '));
      if (mots.every((m) => t.includes(m))) bats.push({ k: 'b', id: b.id, ic: b.type === 'maison' ? 'home' : 'building', titre: nomBatiment(b), sous: b.adresse?.label || '' });
    }
    for (const l of store.logements) {
      const b = store.getBatiment(l.batimentId);
      const propre = norm([l.porte, titreLogement(l, b), typologie(l)].join(' '));
      const tout = propre + ' ' + norm([b?.nom, b?.adresse?.label].join(' '));
      if (mots.some((m) => propre.includes(m)) && mots.every((m) => tout.includes(m))) {
        logs.push({ k: 'l', id: l.id, ic: 'layers', titre: `${titreLogement(l, b)} · ${nomBatiment(b)}`, sous: [typologie(l), etageLabel(l), STATUT[l.statut]?.label].filter(Boolean).join(' · ') });
      }
    }
    return [...bats.slice(0, 5), ...logs.slice(0, 5)];
  }

  function afficher() {
    const q = input.value.trim();
    if (!q) { fermer(); return; }
    const loc = locaux(q);
    items = [...loc, ...adresses.map((a) => ({ k: 'a', ic: 'pin', titre: a.label.replace(` ${a.codePostal} ${a.ville}`, ''), sous: `${a.codePostal} ${a.ville}`, a }))];
    if (actif >= items.length) actif = items.length - 1;
    const grp = (k, titre) => {
      const part = items.map((it, i) => [it, i]).filter(([it]) => it.k === k);
      if (!part.length) return '';
      return `<div class="sr-h">${titre}</div>${part.map(([it, i]) => `<div class="sr-it${i === actif ? ' on' : ''}" role="option" id="sr-${i}" data-i="${i}" aria-selected="${i === actif}">${icon(it.ic, 16)}<span class="grow"><b class="ell">${esc(it.titre)}</b><span class="meta ell">${esc(it.sous)}</span></span></div>`).join('')}`;
    };
    let h = grp('b', 'Bâtiments') + grp('l', 'Logements') + grp('a', 'Adresses');
    if (etatAdr) h += `<div class="sr-msg">${esc(etatAdr)}</div>`;
    if (!h) h = '<div class="sr-msg">Aucun résultat</div>';
    list.innerHTML = h;
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-activedescendant', actif >= 0 ? `sr-${actif}` : '');
  }

  function fermer() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    actif = -1;
  }

  const chercherAdresses = debounce(async () => {
    const q = input.value.trim();
    adresses = [];
    if (q.length < 4) { etatAdr = ''; afficher(); return; }
    ctrl?.abort();
    ctrl = new AbortController();
    etatAdr = 'Recherche d’adresses…';
    afficher();
    try {
      adresses = await rechercher(q, { ...bias(), limit: 5, signal: ctrl.signal });
      etatAdr = '';
    } catch (e) {
      if (e.name === 'AbortError') return;
      etatAdr = 'Service d’adresses indisponible';
    }
    if (document.activeElement === input) afficher();
  }, 250);

  function choisir(i) {
    const it = items[i];
    if (!it) return;
    input.value = '';
    adresses = [];
    fermer();
    input.blur();
    if (it.k === 'b') ouvrir(`#/b/${it.id}`);
    else if (it.k === 'l') ouvrir(`#/l/${it.id}`);
    else allerAdresse(it.a);
  }

  input.addEventListener('input', () => { actif = 0; afficher(); chercherAdresses(); });
  input.addEventListener('focus', () => { if (input.value.trim()) afficher(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { if (items.length) { actif = (actif + 1) % items.length; afficher(); } e.preventDefault(); }
    else if (e.key === 'ArrowUp') { if (items.length) { actif = (actif - 1 + items.length) % items.length; afficher(); } e.preventDefault(); }
    else if (e.key === 'Enter') { e.preventDefault(); choisir(actif >= 0 ? actif : 0); }
    else if (e.key === 'Escape') { e.stopPropagation(); if (!list.hidden) fermer(); else input.blur(); }
  });
  list.addEventListener('pointerdown', (e) => {
    const it = e.target.closest('[data-i]');
    if (it) { e.preventDefault(); choisir(+it.dataset.i); }
  });
  input.addEventListener('blur', () => setTimeout(fermer, 120));

  // Ctrl+K (ou « / ») : aller à la recherche
  document.addEventListener('keydown', (e) => {
    const champ = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
    if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !champ)) {
      e.preventDefault();
      input.focus();
      input.select();
    }
  });
}
