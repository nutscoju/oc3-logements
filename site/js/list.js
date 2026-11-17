// Vue liste : tableau triable des logements (cartes empilées sur téléphone) + export CSV.
import { STATUT, OCCUPATION, typologie, etageLabel, nomBatiment, rueDe, fmtSurface, fmtDate, cmp, TYPES } from './model.js';
import { esc, icon, chip, tagOccupation } from './ui.js';

const COLS = [
  { k: 'statut', label: 'Statut', val: (r) => (r.l ? STATUT[r.l.statut]?.ordre ?? 9 : 9) },
  { k: 'logement', label: 'Logement', val: (r) => (r.l ? r.l.porte || '' : '') },
  { k: 'batiment', label: 'Bâtiment', val: (r) => nomBatiment(r.b) },
  { k: 'ville', label: 'Ville', val: (r) => r.b.adresse?.ville || '' },
  { k: 'etage', label: 'Étage', val: (r) => (r.l ? r.l.etage ?? 0 : -99), num: true },
  { k: 'surface', label: 'Surface', val: (r) => (r.l ? r.l.surface || 0 : 0), num: true },
  { k: 'loyer', label: 'Loyer CC', val: (r) => (r.l && typeof r.l.loyer === 'number' ? r.l.loyer : -1), num: true },
  { k: 'occupation', label: 'Occupation', val: (r) => (r.l ? OCCUPATION[r.l.occupation]?.ordre ?? 2 : 3), num: true },
  { k: 'ascenseur', label: 'Ascenseur', val: (r) => (r.b.ascenseur ? 1 : 0), num: true },
  { k: 'scan', label: 'Scan 3D', val: (r) => (r.l && r.l.scan ? 1 : 0), num: true },
  { k: 'maj', label: 'Mis à jour', val: (r) => (r.l ? r.l.majLe : r.b.majLe) || '' },
];

function lignes(res) {
  const out = [];
  for (const b of res.batiments) {
    const ls = res.parBatiment.get(b.id) || [];
    if (!ls.length) out.push({ b, l: null });
    for (const l of ls) out.push({ b, l });
  }
  return out;
}

function trier(rows, tri) {
  const col = COLS.find((c) => c.k === tri.key) || COLS[0];
  const s = tri.dir === 'desc' ? -1 : 1;
  return rows.sort((x, y) => {
    const a = col.val(x), b = col.val(y);
    const d = col.num ? a - b : cmp(a, b);
    return s * d || cmp(nomBatiment(x.b), nomBatiment(y.b)) || cmp(x.l?.porte, y.l?.porte);
  });
}

export function renderListe(el, res, tri, { onSort, onOpen, onExport }) {
  const rows = trier(lignes(res), tri);
  const th = COLS.map((c) => {
    const on = tri.key === c.k;
    return `<th scope="col" class="${c.num ? 'num' : ''}" aria-sort="${on ? (tri.dir === 'asc' ? 'ascending' : 'descending') : 'none'}"><button type="button" data-sort="${c.k}" class="${on ? 'on' : ''}">${esc(c.label)}<span class="arr">${on ? (tri.dir === 'asc' ? '▲' : '▼') : ''}</span></button></th>`;
  }).join('');

  const tr = rows.map(({ b, l }) => {
    const href = l ? `#/l/${l.id}` : `#/b/${b.id}`;
    return `<tr data-href="${href}" tabindex="0">
      <td data-label="Statut">${l ? chip(l.statut, { small: true }) : '<span class="meta">Aucun logement</span>'}</td>
      <td data-label="Logement" class="strong">${l ? `${esc(l.porte || (b.type === 'maison' ? 'Maison' : '—'))}<span class="meta"> · ${esc(typologie(l))}</span>` : '—'}</td>
      <td data-label="Bâtiment"><div class="strong ell">${esc(nomBatiment(b))}</div><div class="meta ell">${esc(b.nom ? rueDe(b) : TYPES[b.type])}</div></td>
      <td data-label="Ville">${esc(b.adresse?.ville || '')}</td>
      <td data-label="Étage">${l ? esc(etageLabel(l)) : ''}</td>
      <td data-label="Surface" class="num">${l ? esc(fmtSurface(l.surface)) : ''}</td>
      <td data-label="Loyer CC" class="num">${l && typeof l.loyer === 'number' ? `${l.loyer.toLocaleString('fr-FR')} €` : '<span class="meta">—</span>'}</td>
      <td data-label="Occupation">${l && l.occupation ? tagOccupation(l.occupation, { small: true }) : '<span class="meta">—</span>'}</td>
      <td data-label="Ascenseur">${b.ascenseur ? `<span class="yes">${icon('check', 15, 2.4)} Oui</span>` : '<span class="meta">Non</span>'}</td>
      <td data-label="Scan 3D">${l && l.scan ? `<span class="yes">${icon('cube', 15, 2)} Oui</span>` : '<span class="meta">—</span>'}</td>
      <td data-label="Mis à jour" class="meta">${esc(fmtDate(l ? l.majLe : b.majLe))}</td>
    </tr>`;
  }).join('');

  el.innerHTML = `
    <div class="list-head">
      <div><div class="title">${rows.filter((r) => r.l).length} logement${rows.filter((r) => r.l).length > 1 ? 's' : ''}</div><div class="meta">dans ${res.batiments.length} bâtiment${res.batiments.length > 1 ? 's' : ''} · cliquer sur une ligne pour ouvrir la fiche</div></div>
      <div class="row">
        <label class="sortm"><span class="sr">Trier par</span><select id="sortSel">${COLS.map((c) => `<option value="${c.k}"${tri.key === c.k ? ' selected' : ''}>Trier : ${esc(c.label)}</option>`).join('')}</select></label>
        <button type="button" class="btn" id="csvBtn">${icon('download', 16)}<span>Exporter CSV</span></button>
      </div>
    </div>
    ${rows.length ? `<div class="tablewrap"><table class="tbl"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`
      : '<div class="empty big">Aucun logement ne correspond aux filtres.</div>'}`;

  el.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.sort;
    onSort({ key: k, dir: tri.key === k && tri.dir === 'asc' ? 'desc' : 'asc' });
  }));
  el.querySelector('#sortSel')?.addEventListener('change', (e) => onSort({ key: e.target.value, dir: 'asc' }));
  el.querySelector('#csvBtn')?.addEventListener('click', () => onExport(rows));
  el.querySelectorAll('tr[data-href]').forEach((r) => {
    r.addEventListener('click', () => onOpen(r.dataset.href));
    r.addEventListener('keydown', (e) => { if (e.key === 'Enter') onOpen(r.dataset.href); });
  });
}

export function exporterCSV(rows) {
  const entetes = ['Statut', 'Porte', 'Typologie', 'Surface (m²)', 'Loyer CC (€)', 'Occupation', 'Étage', 'Bâtiment', 'Type', 'Adresse', 'Ville', 'Ascenseur', 'Scan 3D', 'Latitude', 'Longitude', 'Mis à jour'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lignesCsv = rows.map(({ b, l }) => [
    l ? STATUT[l.statut]?.label : '', l?.porte, l ? typologie(l) : '', l?.surface != null ? String(l.surface).replace('.', ',') : '', l && typeof l.loyer === 'number' ? l.loyer : '',
    l ? OCCUPATION[l.occupation]?.label || '' : '', l ? etageLabel(l) : '', nomBatiment(b), TYPES[b.type], b.adresse?.label, b.adresse?.ville,
    b.ascenseur ? 'Oui' : 'Non', l?.scan ? 'Oui' : 'Non', b.lat, b.lon, l ? l.majLe : b.majLe,
  ].map(q).join(';'));
  const csv = '﻿' + [entetes.map(q).join(';'), ...lignesCsv].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `logements-pmr-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
