// =============================================================================
// Administration : comptes et rôles, demandes entreprise / propriétaire, organisations, journal, corbeille.
// Seul l'admin d'origine nomme ou invite d'autres admins (le serveur le vérifie aussi).
// =============================================================================
import { api } from './api.js';
import { esc, icon, toast, boutonAgrandir } from './ui.js';
import { fmtDate, cmp } from './model.js';
import { boiteLien, brancherCopie, rendreCorbeille } from './compte.js';

const ONGLETS = [['comptes', 'Comptes'], ['demandes', 'Demandes'], ['organisations', 'Entreprises'], ['journal', 'Journal'], ['corbeille', 'Corbeille']];
const dateHeure = (d) => (d ? `${fmtDate(d)} ${String(d).slice(11, 16)}` : '—');
const TYPE_ORG = { entreprise: 'Entreprise', proprietaire: 'Propriétaire' };

export function pageAdmin(el, ctx, onglet = 'comptes') {
  const moi = ctx.store.moi;
  if (moi?.role !== 'admin') { ctx.aller(moi ? '' : '#/connexion?retour=%23%2Fadmin'); return; }
  if (!ONGLETS.some(([k]) => k === onglet)) onglet = 'comptes';
  el.innerHTML = `<div class="ph-head"><div class="crumbs"><nav aria-label="Fil d’Ariane"><span>Administration</span></nav>
      <div class="ph-actions">${boutonAgrandir()}<button type="button" class="iconbtn ghost sm" data-a="fermer" title="Fermer" aria-label="Fermer">${icon('x', 17)}</button></div></div>
      <h2>Administration</h2><div class="meta">${moi.superAdmin ? 'Admin d’origine : seul à pouvoir nommer ou inviter un admin.' : 'Admin'}</div>
      <nav class="onglets" aria-label="Rubriques">${ONGLETS.map(([k, t]) => `<a href="#/admin/${k}" class="${k === onglet ? 'on' : ''}"${k === onglet ? ' aria-current="page"' : ''}>${t}<span class="n" data-n="${k}"></span></a>`).join('')}</nav></div>
    <div class="ph-body admin" data-corps><div class="meta">Chargement…</div></div>`;
  el.querySelector('[data-a="fermer"]').addEventListener('click', () => ctx.fermer());
  const corps = el.querySelector('[data-corps]');
  brancherCopie(corps);
  const refaire = () => pageAdmin(el, ctx, onglet);
  ({ comptes, demandes, organisations, journal, corbeille })[onglet](corps, ctx, refaire);
  api('GET', '/admin/demandes').then((r) => {
    const n = r.demandes.filter((d) => d.statut === 'en_attente').length;
    const b = el.querySelector('[data-n="demandes"]');
    if (b && n) b.textContent = n;
  }).catch(() => {});
}

// ---------------------------------------------------------------- comptes
async function comptes(box, ctx, refaire) {
  const r = await api('GET', '/admin/utilisateurs');
  const moi = ctx.store.moi;
  const orgs = r.organisations.slice().sort((a, b) => cmp(a.nom, b.nom));
  const entreprises = orgs.filter((o) => o.type === 'entreprise');
  const typeDe = (id) => orgs.find((o) => o.id === id)?.type;
  // rôle affiché : un compte « pro » est une entreprise ou un propriétaire particulier (selon sa fiche)
  const roleUi = (u) => (u.role === 'pro' ? (typeDe(u.organisation_id) === 'proprietaire' ? 'proprietaire' : 'entreprise') : u.role);
  box.innerHTML = `<div class="row wrap">
      ${moi.superAdmin ? `<button type="button" class="btn sm" data-a="inviter-admin">${icon('shield', 15)}<span>Inviter un admin</span></button>` : ''}
      <span class="meta small grow">${r.utilisateurs.length} compte${r.utilisateurs.length > 1 ? 's' : ''}. Les changements de rôle prennent effet à la prochaine connexion de la personne.</span></div>
    <div data-lien></div>
    <div class="tablewrap"><table class="tbl adm"><thead><tr><th>Compte</th><th>Rôle</th><th>Entreprise</th><th>Dernière connexion</th><th></th></tr></thead><tbody>
    ${r.utilisateurs.map((u) => {
      const verrou = (u.super_admin && u.id !== moi.id) || (u.role === 'admin' && !moi.superAdmin && u.id !== moi.id);
      const ru = roleUi(u);
      return `<tr data-u="${esc(u.id)}" class="${u.desactive ? 'off' : ''}">
        <td data-label="Compte"><b>${esc(u.nom || '—')}</b><div class="meta small">${esc(u.email)}${u.super_admin ? ' · admin d’origine' : ''}${u.totp_actif ? ' · 2FA' : ''}${u.desactive ? ' · désactivé' : ''}</div></td>
        <td data-label="Rôle"><select data-k="role"${verrou || u.super_admin ? ' disabled' : ''} aria-label="Rôle">${[['utilisateur', 'Utilisateur'], ['entreprise', 'Entreprise'], ['proprietaire', 'Propriétaire (particulier)'], ['admin', 'Admin']].map(([v, t]) => `<option value="${v}"${ru === v ? ' selected' : ''}${v === 'admin' && !moi.superAdmin && u.role !== 'admin' ? ' disabled' : ''}>${t}</option>`).join('')}</select></td>
        <td data-label="Entreprise"><span class="meta small" data-particulier${ru === 'proprietaire' ? '' : ' hidden'}>Particulier : pas d’entreprise</span><select data-k="org"${verrou || ['utilisateur', 'proprietaire'].includes(ru) ? ' disabled' : ''}${ru === 'proprietaire' ? ' hidden' : ''} aria-label="Entreprise"><option value="">${ru === 'admin' ? 'Aucune' : '—'}</option>${entreprises.map((o) => `<option value="${esc(o.id)}"${o.id === u.organisation_id ? ' selected' : ''}>${esc(o.nom)}</option>`).join('')}</select></td>
        <td data-label="Dernière connexion" class="meta">${esc(dateHeure(u.connecte_le))}</td>
        <td class="act">${verrou ? '' : `<button type="button" class="link" data-a="mdp">Lien mot de passe</button>${u.super_admin ? '' : `<button type="button" class="link${u.desactive ? '' : ' danger'}" data-a="activer">${u.desactive ? 'Réactiver' : 'Désactiver'}</button>`}`}</td>
      </tr>`;
    }).join('')}</tbody></table></div>
    <p class="meta small">Propriétaire (particulier) : aucune entreprise à choisir ni à créer ; ses biens lui sont attribués dans le formulaire du bâtiment ou du logement (« Propriétaire »). Entreprise : compte membre d’une entreprise (onglet Entreprises).</p>`;
  box.querySelector('[data-a="inviter-admin"]')?.addEventListener('click', async () => {
    try {
      const l = await api('POST', '/admin/liens', { type: 'admin' });
      box.querySelector('[data-lien]').innerHTML = boiteLien(l.url, l.expire, 'Transmettre ce lien à la personne : il lui permet de créer un compte administrateur (double authentification conseillée, à activer dans « Mon compte »).');
    } catch (ex) { toast(ex.message, 'err'); }
  });
  box.querySelectorAll('tr[data-u]').forEach((tr) => {
    const id = tr.dataset.u;
    const role = tr.querySelector('[data-k="role"]'), org = tr.querySelector('[data-k="org"]');
    const patch = async (corps) => {
      try { await api('PATCH', `/admin/utilisateurs/${encodeURIComponent(id)}`, corps); toast('Compte modifié', 'ok'); } catch (ex) { toast(ex.message, 'err'); }
      refaire();
    };
    role.addEventListener('change', () => {
      const v = role.value;
      if (v === 'utilisateur') patch({ role: 'utilisateur' });
      else if (v === 'proprietaire') patch({ role: 'pro', proprietaire: true });
      else if (v === 'admin') patch({ role: 'admin' }); // garde son entreprise éventuelle
      else { // entreprise : choisir laquelle
        org.hidden = false; org.disabled = false;
        tr.querySelector('[data-particulier]').hidden = true;
        if (org.value && typeDe(org.value) === 'entreprise') patch({ role: 'pro', organisationId: org.value });
        else { toast('Choisir l’entreprise du compte', 'err'); org.focus(); }
      }
    });
    org.addEventListener('change', () => {
      if (role.value === 'entreprise') {
        if (!org.value) { toast('Un compte entreprise doit être rattaché à une entreprise', 'err'); refaire(); return; }
        patch({ role: 'pro', organisationId: org.value });
      } else patch({ organisationId: org.value || null });
    });
    tr.querySelector('[data-a="mdp"]')?.addEventListener('click', async () => {
      try {
        const l = await api('POST', '/admin/liens', { type: 'reinitialisation', utilisateurId: id });
        box.querySelector('[data-lien]').innerHTML = boiteLien(l.url, l.expire, `Lien de nouveau mot de passe pour ${tr.querySelector('.meta').textContent.split(' · ')[0]} : le transmettre à la personne.`);
        box.querySelector('[data-lien]').scrollIntoView({ block: 'nearest' });
      } catch (ex) { toast(ex.message, 'err'); }
    });
    tr.querySelector('[data-a="activer"]')?.addEventListener('click', () => patch({ desactive: !tr.classList.contains('off') }));
  });
}

// ---------------------------------------------------------------- demandes de rôle
async function demandes(box, ctx, refaire) {
  const [r, u] = await Promise.all([api('GET', '/admin/demandes'), api('GET', '/admin/utilisateurs')]);
  const orgs = u.organisations.slice().sort((a, b) => cmp(a.nom, b.nom));
  const enAttente = r.demandes.filter((d) => d.statut === 'en_attente'), traitees = r.demandes.filter((d) => d.statut !== 'en_attente');
  box.innerHTML = `${enAttente.length ? enAttente.map((d) => `<div class="carte-d" data-d="${esc(d.id)}">
      <div><b>${esc(d.nom)}</b> <span class="pub on">${esc(TYPE_ORG[d.type])}</span>${d.siret ? `<span class="meta small"> · SIRET ${esc(d.siret)}</span>` : ''}</div>
      <div class="meta small">${esc(d.nom_compte || '')} · ${esc(d.email)} · le ${esc(dateHeure(d.cree_le))}</div>
      ${d.message ? `<p class="msg">${esc(d.message)}</p>` : ''}
      <div class="row wrap">${d.type === 'entreprise' ? `<label class="fsel"><span>Rattacher à</span><select data-k="org"><option value="">Nouvelle entreprise « ${esc(d.nom)} »</option>${orgs.filter((o) => o.type === 'entreprise').map((o) => `<option value="${esc(o.id)}">${esc(o.nom)}</option>`).join('')}</select></label>` : '<span class="meta small">Propriétaire particulier : aucune entreprise ; attribuer ensuite ses biens dans les formulaires.</span>'}
        <span class="grow"></span><button type="button" class="btn sm" data-a="refuser">Refuser</button><button type="button" class="btn primary sm" data-a="accepter">Accepter</button></div>
    </div>`).join('') : '<div class="empty">Aucune demande en attente.</div>'}
    ${traitees.length ? `<div class="sh">Déjà traitées</div><ul class="liste-l">${traitees.slice(0, 30).map((d) => `<li><span class="grow"><b>${esc(d.nom)}</b><span class="meta"> · ${esc(d.email)} · ${d.statut === 'acceptee' ? 'acceptée' : 'refusée'} le ${esc(fmtDate(d.traite_le))}</span></span></li>`).join('')}</ul>` : ''}
    <p class="meta small">Après acceptation, attribuer les biens depuis le formulaire du bâtiment ou du logement (« Propriétaire »).</p>`;
  box.querySelectorAll('[data-d]').forEach((c) => c.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]');
    if (!a) return;
    try {
      await api('POST', `/admin/demandes/${encodeURIComponent(c.dataset.d)}`, { decision: a.dataset.a, organisationId: c.querySelector('[data-k="org"]')?.value || undefined });
      toast(a.dataset.a === 'accepter' ? 'Demande acceptée' : 'Demande refusée', 'ok');
      await ctx.store.recharger();
      refaire();
    } catch (ex) { toast(ex.message, 'err'); }
  }));
}

// ---------------------------------------------------------------- organisations
async function organisations(box, ctx, refaire) {
  const r = await api('GET', '/admin/utilisateurs');
  const s = ctx.store;
  const toutes = r.organisations.slice().sort((a, b) => cmp(a.nom, b.nom));
  const orgs = toutes.filter((o) => o.type === 'entreprise'); // les propriétaires particuliers n'ont pas d'organisation à gérer
  const particuliers = toutes.filter((o) => o.type === 'proprietaire');
  const biens = (id) => ({ b: s.batiments.filter((b) => b.organisationId === id).length, l: s.logements.filter((l) => l.organisationLogement === id).length });
  const membres = (id) => r.utilisateurs.filter((u) => u.organisation_id === id);
  const ligne = (o) => {
    const n = biens(o.id);
    return `<tr data-o="${esc(o.id)}"><td data-label="Organisation"><b>${esc(o.nom)}</b>${o.siret ? `<div class="meta small">SIRET ${esc(o.siret)}</div>` : ''}</td><td data-label="Membres">${o.membres}</td><td data-label="Biens">${n.b} bât. · ${n.l} log.</td>
      <td class="act"><button type="button" class="link" data-a="modifier">Modifier</button><button type="button" class="link" data-a="membre">Lien d’invitation</button><button type="button" class="link danger" data-a="supprimer">Supprimer</button></td></tr>`;
  };
  box.innerHTML = `<form class="row wrap org-f" data-f="org">
      <label class="fsel grow"><span>Nouvelle entreprise</span><input type="text" id="oNom" maxlength="120" required placeholder="Bailleur, agence, SCI gérée par une société…"></label>
      <label class="fsel"><span>SIRET</span><input type="text" id="oSiret" maxlength="20"></label>
      <button type="submit" class="btn primary sm">Créer</button></form>
    <div data-lien></div>
    <div class="tablewrap"><table class="tbl adm"><thead><tr><th>Entreprise</th><th>Membres</th><th>Biens</th><th></th></tr></thead><tbody>
    ${orgs.map(ligne).join('') || '<tr><td colspan="4" class="meta">Aucune entreprise.</td></tr>'}</tbody></table></div>
    <p class="meta small">Pour rattacher un compte (y compris le vôtre) à une entreprise : onglet Comptes, colonne Entreprise. Les propriétaires particuliers n’ont pas d’entreprise (${particuliers.length} aujourd’hui).</p>`;
  box.querySelector('[data-f="org"]').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', '/admin/organisations', { nom: box.querySelector('#oNom').value, type: 'entreprise', siret: box.querySelector('#oSiret').value }); await s.recharger(); toast('Entreprise créée', 'ok'); refaire(); } catch (ex) { toast(ex.message, 'err'); }
  });
  box.querySelectorAll('tr[data-o]').forEach((tr) => {
    const o = orgs.find((x) => x.id === tr.dataset.o);
    tr.querySelector('[data-a="membre"]').addEventListener('click', async () => {
      try {
        const l = await api('POST', '/admin/liens', { type: 'membre', organisationId: o.id });
        box.querySelector('[data-lien]').innerHTML = boiteLien(l.url, l.expire, `Lien de création d’un compte membre de « ${o.nom} » : le transmettre à la personne.`);
      } catch (ex) { toast(ex.message, 'err'); }
    });
    // modification sur place
    tr.querySelector('[data-a="modifier"]').addEventListener('click', () => {
      tr.innerHTML = `<td colspan="4"><form class="row wrap org-f" data-f="modif">
        <label class="fsel grow"><span>Nom</span><input type="text" name="nom" maxlength="120" required value="${esc(o.nom)}"></label>
        <label class="fsel"><span>SIRET</span><input type="text" name="siret" maxlength="20" value="${esc(o.siret || '')}"></label>
        <button type="button" class="btn sm" data-a="annuler">Annuler</button><button type="submit" class="btn primary sm">Enregistrer</button></form></td>`;
      tr.querySelector('[name="nom"]').focus();
      tr.querySelector('[data-a="annuler"]').addEventListener('click', refaire);
      tr.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        try { await api('PATCH', `/admin/organisations/${encodeURIComponent(o.id)}`, { nom: f.get('nom'), siret: f.get('siret') }); await s.recharger(); toast('Entreprise modifiée', 'ok'); refaire(); } catch (ex) { toast(ex.message, 'err'); }
      });
    });
    tr.querySelector('[data-a="supprimer"]').addEventListener('click', () => supprimerOrganisation(o, toutes, biens(o.id), membres(o.id), ctx, refaire));
  });
}

/** Fenêtre de suppression définitive : ce qui change pour les biens et les membres, transfert facultatif des biens. */
function supprimerOrganisation(o, orgs, n, membres, ctx, refaire) {
  const autres = orgs.filter((x) => x.id !== o.id);
  const groupe = (t, l) => (l.length ? `<optgroup label="${t}">${l.map((x) => `<option value="${esc(x.id)}">${esc(x.nom)}</option>`).join('')}</optgroup>` : '');
  const d = document.createElement('dialog');
  d.className = 'modal';
  d.innerHTML = `<form method="dialog" class="dlg-org">
    <h3>Supprimer « ${esc(o.nom)} » définitivement</h3>
    <ul class="meta">
      <li><b>${n.b}</b> bâtiment${n.b > 1 ? 's' : ''} et <b>${n.l}</b> logement${n.l > 1 ? 's' : ''} rattaché${n.b + n.l > 1 ? 's' : ''} directement.</li>
      <li><b>${membres.length}</b> membre${membres.length > 1 ? 's' : ''}${membres.length ? ` (${esc(membres.map((m) => m.email).join(', '))})` : ''} : les comptes entreprise / propriétaire redeviennent des comptes utilisateur ; un admin garde son rôle.</li>
      <li>Les liens d’invitation encore valides de cette organisation sont annulés.</li>
    </ul>
    <label class="f"><span class="lbl">Transférer ses biens à</span><select name="transfert"><option value="">Personne : biens gérés par les admins</option>${groupe('Entreprises', autres.filter((x) => x.type === 'entreprise'))}${groupe('Propriétaires particuliers', autres.filter((x) => x.type === 'proprietaire'))}</select></label>
    <p class="meta small">Impossible à annuler. Les bâtiments et logements eux-mêmes ne sont pas supprimés.</p>
    <div class="row end"><button type="button" class="btn" value="non" data-a="non">Annuler</button><button type="submit" class="btn danger" value="oui">Supprimer définitivement</button></div>
  </form>`;
  document.body.appendChild(d);
  const fermer = () => { if (d.open) d.close(); d.remove(); };
  d.querySelector('[data-a="non"]').addEventListener('click', fermer);
  d.addEventListener('cancel', fermer);
  d.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = d.querySelector('[name="transfert"]').value;
    try {
      await api('DELETE', `/admin/organisations/${encodeURIComponent(o.id)}${t ? `?transfert=${encodeURIComponent(t)}` : ''}`);
      fermer();
      await ctx.store.recharger();
      toast('Organisation supprimée', 'ok');
      refaire();
    } catch (ex) { toast(ex.message, 'err'); }
  });
  d.showModal();
}

// ---------------------------------------------------------------- journal
const ACTIONS = {
  inscription: 'Inscription', installation_admin: 'Installation (admin d’origine)', '2fa_activee': 'Double authentification activée', mot_de_passe_modifie: 'Mot de passe modifié',
  batiment_cree: 'Bâtiment créé', batiment_modifie: 'Bâtiment modifié', batiment_supprime: 'Bâtiment mis à la corbeille', batiment_restaure: 'Bâtiment restauré', batiment_efface: 'Bâtiment supprimé définitivement',
  logement_cree: 'Logement créé', logement_modifie: 'Logement modifié', logement_supprime: 'Logement mis à la corbeille', logement_restaure: 'Logement restauré', logement_efface: 'Logement supprimé définitivement',
  fichier_ajoute: 'Fichier envoyé', demande_role: 'Demande de rôle', demande_acceptee: 'Demande acceptée', demande_refusee: 'Demande refusée', compte_modifie: 'Compte modifié',
  organisation_creee: 'Organisation créée', organisation_modifiee: 'Organisation modifiée', organisation_supprimee: 'Organisation supprimée', membre_retire: 'Membre retiré', cle_creee: 'Clé d’accès créée', cle_revoquee: 'Clé d’accès révoquée', import_exemples: 'Import des exemples',
  lien_admin_cree: 'Invitation admin créée', lien_membre_cree: 'Invitation membre créée', lien_reinitialisation_cree: 'Lien mot de passe créé',
  '2fa_desactivee': 'Double authentification désactivée', lien_admin_utilise: 'Invitation admin utilisée', lien_membre_utilise: 'Invitation membre utilisée', lien_reinitialisation_utilise: 'Mot de passe réinitialisé',
};
async function journal(box, ctx, refaire, avant = null, cumul = []) {
  const r = await api('GET', `/admin/journal${avant ? `?avant=${avant}` : ''}`);
  const tout = [...cumul, ...r.entrees];
  const lien = (e) => (e.cible_type === 'logement' && ctx.store.getLogement(e.cible_id) ? `<a href="#/l/${esc(e.cible_id)}">${esc(e.cible_id)}</a>` : e.cible_type === 'batiment' && ctx.store.getBatiment(e.cible_id) ? `<a href="#/b/${esc(e.cible_id)}">${esc(e.cible_id)}</a>` : esc(e.cible_id || ''));
  box.innerHTML = `<div class="tablewrap"><table class="tbl adm journal"><thead><tr><th>Date (UTC)</th><th>Compte</th><th>Action</th><th>Élément</th><th>Détail</th></tr></thead><tbody>
    ${tout.map((e) => `<tr><td data-label="Date" class="meta">${esc(dateHeure(e.date))}</td><td data-label="Compte">${esc(e.email || '—')}</td><td data-label="Action">${esc(ACTIONS[e.action] || e.action)}</td><td data-label="Élément">${lien(e)}</td><td data-label="Détail" class="meta small">${esc(e.detail || '')}</td></tr>`).join('')}
    </tbody></table></div>
    ${r.entrees.length === 200 ? '<div class="row"><button type="button" class="btn sm" data-a="plus">Entrées plus anciennes</button></div>' : ''}`;
  box.querySelector('[data-a="plus"]')?.addEventListener('click', () => journal(box, ctx, refaire, tout.at(-1).id, tout));
}

// ---------------------------------------------------------------- corbeille (tous les biens)
async function corbeille(box, ctx, refaire) {
  box.innerHTML = '<section data-c><div class="meta">Chargement…</div></section>';
  rendreCorbeille(box.querySelector('[data-c]'), ctx, refaire);
}
