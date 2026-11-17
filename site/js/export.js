// Fenêtre « Exporter un rapport » : rubriques à inclure, mise en page, organisme. Ouvre rapport.html dans un nouvel onglet.
import { SECTIONS, MISES, ORG_DEFAUT, urlRapport } from './rapport-def.js';
import { esc, icon } from './ui.js';

const lire = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const ecrire = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* rien */ } };

// aperçus schématiques des mises en page
const APERCU = {
  fiche: '<svg viewBox="0 0 60 80"><rect x=".5" y=".5" width="59" height="79" fill="#fff" stroke="#cfd6de"/><rect x="6" y="6" width="8" height="5" fill="#1f6feb"/><rect x="16" y="7" width="16" height="3" fill="#0f172a"/><rect x="6" y="13" width="48" height=".8" fill="#0f172a"/><rect x="6" y="17" width="26" height="4" fill="#0f172a"/><g fill="#e6eaee" stroke="#cfd6de" stroke-width=".4"><rect x="6" y="24" width="12" height="6"/><rect x="18" y="24" width="12" height="6"/><rect x="30" y="24" width="12" height="6"/><rect x="42" y="24" width="12" height="6"/></g><g fill="#1f6feb"><rect x="6" y="35" width="3" height="2.4"/><rect x="6" y="52" width="3" height="2.4"/></g><g fill="#0f172a"><rect x="11" y="35" width="18" height="2.4"/><rect x="11" y="52" width="14" height="2.4"/></g><g fill="#e6eaee"><rect x="6" y="40" width="48" height="2"/><rect x="6" y="44" width="48" height="2"/><rect x="6" y="57" width="23" height="14"/><rect x="31" y="57" width="23" height="14"/></g></svg>',
  dossier: '<svg viewBox="0 0 60 80"><rect x=".5" y=".5" width="59" height="79" fill="#fff" stroke="#cfd6de"/><rect x="6" y="6" width="8" height="5" fill="#1f6feb"/><rect x="6" y="20" width="14" height="1.6" fill="#1f6feb"/><rect x="6" y="24" width="34" height="5" fill="#0f172a"/><rect x="6" y="31" width="26" height="2" fill="#94a3b8"/><rect x="6" y="37" width="48" height="27" fill="#e6eaee"/><rect x="6" y="70" width="48" height=".8" fill="#0f172a"/><g fill="#94a3b8"><rect x="6" y="73" width="9" height="2"/><rect x="19" y="73" width="9" height="2"/><rect x="32" y="73" width="9" height="2"/><rect x="45" y="73" width="9" height="2"/></g></svg>',
  synthese: '<svg viewBox="0 0 60 80"><rect x=".5" y=".5" width="59" height="79" fill="#fff" stroke="#cfd6de"/><rect x="6" y="6" width="8" height="5" fill="#1f6feb"/><rect x="6" y="13" width="48" height=".8" fill="#0f172a"/><rect x="6" y="16" width="22" height="3.5" fill="#0f172a"/><g fill="#e6eaee" stroke="#cfd6de" stroke-width=".4"><rect x="6" y="22" width="12" height="5"/><rect x="18" y="22" width="12" height="5"/><rect x="30" y="22" width="12" height="5"/><rect x="42" y="22" width="12" height="5"/></g><g fill="#e6eaee"><rect x="6" y="31" width="22" height="2"/><rect x="6" y="35" width="22" height="2"/><rect x="6" y="39" width="22" height="2"/><rect x="6" y="45" width="22" height="2"/><rect x="6" y="49" width="22" height="2"/><rect x="6" y="55" width="22" height="2"/><rect x="32" y="31" width="22" height="13"/><rect x="32" y="47" width="22" height="2"/><rect x="32" y="51" width="22" height="2"/><rect x="32" y="56" width="7" height="6"/><rect x="39.5" y="56" width="7" height="6"/><rect x="47" y="56" width="7" height="6"/></g></svg>',
};

/** Ouvre la fenêtre d'export pour un logement (t = 'l') ou un bâtiment (t = 'b'). */
export function ouvrirExport({ t, id, titre }) {
  const defs = SECTIONS[t];
  const memo = lire(`cartepmr.rapport.${t}`, null);
  const choisies = new Set(memo && Array.isArray(memo.sections) ? memo.sections : defs.map((s) => s.id));
  let mise = (memo && MISES.some((m) => m.id === memo.mise) && memo.mise) || 'fiche';
  const org = lire('cartepmr.rapport.org', ORG_DEFAUT);

  const d = document.createElement('dialog');
  d.className = 'modal wide dlg-export';
  d.innerHTML = `<form method="dialog">
    <div class="ex-h"><div><h3>Exporter un rapport PDF</h3><div class="meta">${esc(titre)}</div></div>
      <button type="button" class="iconbtn ghost sm" value="non" data-fermer aria-label="Fermer">${icon('x', 17)}</button></div>
    <div class="ex-b">
      <section><div class="sec-h"><span>Rubriques à inclure</span><button type="button" class="link" data-tout></button></div>
        <div class="ex-secs">${defs.map((s) => `<label class="chk"><input type="checkbox" value="${s.id}"${s.fixe || choisies.has(s.id) ? ' checked' : ''}${s.fixe ? ' disabled' : ''}><span class="t">${esc(s.label)}</span></label>`).join('')}</div></section>
      <section><div class="sec-h"><span>Mise en page</span></div>
        <div class="ex-mises" role="radiogroup">${MISES.map((m) => `<label class="ex-mise${m.id === mise ? ' on' : ''}"><input type="radio" name="mise" value="${m.id}"${m.id === mise ? ' checked' : ''}><span class="ap">${APERCU[m.id]}</span><span><b>${esc(m.label)}</b><span class="meta">${esc(m.desc)}</span></span></label>`).join('')}</div></section>
      <section><label class="f"><span class="lbl">Organisme (en-tête et pied de page)</span><input type="text" data-org value="${esc(org)}" maxlength="80"></label></section>
      <p class="meta small">Le rapport s’ouvre dans un nouvel onglet. Dans la fenêtre d’impression, choisir « Enregistrer au format PDF ». Les distances des commerces sont calculées à vol d’oiseau.</p>
    </div>
    <div class="ex-f"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primary" value="ok">${icon('download', 16)}<span>Générer le PDF</span></button></div>
  </form>`;
  document.body.appendChild(d);

  const cases = () => [...d.querySelectorAll('.ex-secs input:not(:disabled)')];
  const majTout = () => { d.querySelector('[data-tout]').textContent = cases().every((c) => c.checked) ? 'Tout décocher' : 'Tout cocher'; };
  majTout();
  d.addEventListener('change', (e) => {
    if (e.target.name === 'mise') {
      mise = e.target.value;
      d.querySelectorAll('.ex-mise').forEach((x) => x.classList.toggle('on', x.querySelector('input').checked));
    } else majTout();
  });
  // fermeture explicite (l'évènement « close » peut être retardé quand l'onglet est en arrière-plan)
  const fermer = () => { if (d.open) d.close(); d.remove(); };
  d.addEventListener('click', (e) => {
    if (e.target.closest('[data-fermer]')) { fermer(); return; }
    if (e.target.closest('[data-tout]')) {
      const tout = cases().every((c) => c.checked);
      cases().forEach((c) => (c.checked = !tout));
      majTout();
    }
  });
  d.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const sections = [...d.querySelectorAll('.ex-secs input:checked')].map((c) => c.value);
    const nomOrg = d.querySelector('[data-org]').value.trim() || ORG_DEFAUT;
    ecrire(`cartepmr.rapport.${t}`, { sections, mise });
    ecrire('cartepmr.rapport.org', nomOrg);
    window.open(urlRapport({ t, id, sections, mise, org: nomOrg }), '_blank');
    fermer();
  });
  d.addEventListener('close', () => d.remove());
  d.showModal();
}
