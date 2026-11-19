// =============================================================================
// Comptes : connexion, inscription, double authentification, liens reçus (invitation, mot de passe),
// « Mon compte » (profil, mot de passe, demande de rôle, équipe, clés d'accès), « Mes favoris », « Mes biens ».
// Pages affichées dans le panneau latéral, comme les fiches.
// =============================================================================
import { api } from './api.js';
import { esc, icon, toast, confirmer, boutonAgrandir, chip, tagOccupation } from './ui.js';
import { fmtDate, cmp, nomBatiment, titreLogement, etageLabel, typologie } from './model.js';

const ROLES = { visiteur: 'Visiteur', utilisateur: 'Utilisateur', pro: 'Entreprise / propriétaire', admin: 'Administrateur' };
export function libelleRole(moi) {
  if (!moi) return ROLES.visiteur;
  if (moi.role === 'pro' && moi.organisation) return moi.organisation.type === 'entreprise' ? 'Entreprise' : 'Propriétaire';
  return moi.superAdmin ? 'Administrateur d’origine' : ROLES[moi.role] || moi.role;
}

function tete(titre, sous = '', fil = 'Compte') {
  return `<div class="ph-head"><div class="crumbs"><nav aria-label="Fil d’Ariane"><span>${esc(fil)}</span></nav>
    <div class="ph-actions">${boutonAgrandir()}<button type="button" class="iconbtn ghost sm" data-a="fermer" title="Fermer" aria-label="Fermer">${icon('x', 17)}</button></div></div>
    <h2>${esc(titre)}</h2>${sous ? `<div class="meta">${sous}</div>` : ''}</div>`;
}
const brancherFermer = (el, ctx) => el.querySelectorAll('[data-a="fermer"]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); ctx.fermer(); }));
const champ = (id, libelle, type = 'text', attrs = '') => `<label class="f"><span class="lbl">${esc(libelle)}</span><input type="${type}" id="${id}" ${attrs}></label>`;
const erreurBox = '<div class="err" data-err hidden></div>';
function montrerErreur(el, msg) { const e = el.querySelector('[data-err]'); e.hidden = !msg; e.textContent = msg || ''; }
async function envoyer(el, bouton, fn) {
  montrerErreur(el, '');
  bouton.disabled = true;
  try { return await fn(); } catch (ex) { montrerErreur(el, ex.message); return null; } finally { bouton.disabled = false; }
}

async function qrSvg(texte) {
  const { encode } = await import('uqr');
  const { size, data } = encode(texte, { ecc: 'M', border: 2 });
  let d = '';
  data.forEach((ligne, y) => ligne.forEach((noir, x) => { if (noir) d += `M${x} ${y}h1v1h-1z`; }));
  return `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

/** Copie un lien et l'affiche dans une boîte (les liens sont transmis à la main : pas d'e-mails automatiques). */
export function boiteLien(url, expire, consigne) {
  return `<div class="lien-box"><div class="meta small">${esc(consigne)}</div>
    <div class="lien-l"><input type="text" readonly value="${esc(url)}" aria-label="Lien à transmettre"><button type="button" class="btn sm" data-copier>${icon('copy', 14)}<span>Copier</span></button></div>
    <div class="meta small">Usage unique, valable jusqu’au ${esc(fmtDate(expire))} à ${esc(String(expire).slice(11, 16))} (heure UTC).</div></div>`;
}
export function brancherCopie(box) {
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copier]');
    if (!b) return;
    const i = b.parentElement.querySelector('input');
    try { await navigator.clipboard.writeText(i.value); toast('Lien copié', 'ok'); } catch { i.select(); document.execCommand?.('copy'); }
  });
}

// ---------------------------------------------------------------- suite d'une connexion réussie (double authentification éventuelle)
async function suite(el, ctx, moi, retour) {
  if (moi?.etape === '2fa') return etape2fa(el, ctx, retour);
  if (moi?.etape === '2fa_config') return etapeConfig2fa(el, ctx, retour);
  await ctx.apresConnexion(retour);
}

export function pageConnexion(el, ctx, params = {}) {
  const retour = params.retour || '';
  if (ctx.store.attente) return suite(el, ctx, ctx.store.attente, retour);
  el.innerHTML = `${tete('Se connecter', 'Accès aux scans 3D, favoris, gestion des biens')}
    <form class="ph-body auth" novalidate>
      ${champ('cEmail', 'E-mail', 'email', 'autocomplete="username" required')}
      ${champ('cMdp', 'Mot de passe', 'password', 'autocomplete="current-password" required')}
      ${erreurBox}
      <button type="submit" class="btn primary large">Se connecter</button>
      <p class="meta small">Mot de passe oublié : demander un lien de réinitialisation à un administrateur.</p>
      <p class="sep-txt">Pas encore de compte ? <a href="#/inscription${retour ? `?retour=${encodeURIComponent(retour)}` : ''}" class="link">Créer un compte</a></p>
    </form>`;
  brancherFermer(el, ctx);
  el.querySelector('#cEmail').focus();
  el.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await envoyer(el, el.querySelector('[type=submit]'), () => api('POST', '/auth/connexion', { email: el.querySelector('#cEmail').value, mdp: el.querySelector('#cMdp').value }));
    if (r) await suite(el, ctx, r.moi, retour);
  });
}

let turnstileCharge = null;
function chargerTurnstile() {
  turnstileCharge ||= new Promise((ok, ko) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true; s.onload = ok; s.onerror = ko;
    document.head.appendChild(s);
  });
  return turnstileCharge;
}

export function pageInscription(el, ctx, params = {}) {
  const retour = params.retour || '';
  const cfg = ctx.store.config || {};
  el.innerHTML = `${tete('Créer un compte', 'Gratuit. Donne accès aux scans 3D des logements disponibles et aux favoris.')}
    <form class="ph-body auth" novalidate>
      ${champ('iNom', 'Nom (facultatif)', 'text', 'autocomplete="name" maxlength="80"')}
      ${champ('iEmail', 'E-mail', 'email', 'autocomplete="email" required')}
      ${champ('iMdp', 'Mot de passe (10 caractères minimum)', 'password', 'autocomplete="new-password" minlength="10" required')}
      ${champ('iMdp2', 'Confirmer le mot de passe', 'password', 'autocomplete="new-password" required')}
      ${cfg.installation ? `<details class="install"><summary>Installation : premier administrateur</summary>${champ('iCode', 'Code d’installation', 'password', 'autocomplete="off"')}<div class="meta small">Réservé à l’admin d’origine, une seule fois. Laisser vide pour un compte normal.</div></details>` : ''}
      <div class="ts" id="iTs"></div>
      ${erreurBox}
      <button type="submit" class="btn primary large">Créer le compte</button>
      <p class="meta small">Un compte entreprise ou propriétaire se demande ensuite depuis « Mon compte » et est validé par un administrateur.</p>
      <p class="sep-txt">Déjà un compte ? <a href="#/connexion${retour ? `?retour=${encodeURIComponent(retour)}` : ''}" class="link">Se connecter</a></p>
    </form>`;
  brancherFermer(el, ctx);
  let jeton = '';
  if (cfg.turnstileSite) {
    chargerTurnstile().then(() => {
      if (!el.isConnected || !window.turnstile) return;
      window.turnstile.render(el.querySelector('#iTs'), { sitekey: cfg.turnstileSite, language: 'fr', callback: (t) => { jeton = t; }, 'expired-callback': () => { jeton = ''; } });
    }).catch(() => montrerErreur(el, 'La vérification anti-robot n’a pas pu se charger (connexion ?).'));
  }
  el.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = (id) => el.querySelector(id)?.value || '';
    if (v('#iMdp') !== v('#iMdp2')) { montrerErreur(el, 'Les deux mots de passe ne correspondent pas.'); return; }
    const r = await envoyer(el, el.querySelector('[type=submit]'), () => api('POST', '/auth/inscription', { nom: v('#iNom'), email: v('#iEmail'), mdp: v('#iMdp'), turnstile: jeton, codeInstallation: v('#iCode') || undefined }));
    if (r) { toast('Compte créé', 'ok'); await suite(el, ctx, r.moi, retour); }
    else if (window.turnstile) { try { window.turnstile.reset(); } catch { /* rien */ } jeton = ''; }
  });
}

function etape2fa(el, ctx, retour) {
  el.innerHTML = `${tete('Double authentification', 'Saisir le code à 6 chiffres affiché par l’application d’authentification du téléphone.')}
    <form class="ph-body auth" novalidate>
      ${champ('aCode', 'Code', 'text', 'inputmode="numeric" autocomplete="one-time-code" maxlength="7" class="code" required')}
      ${erreurBox}
      <button type="submit" class="btn primary large">Valider</button>
      <button type="button" class="link" data-a="annuler">Se déconnecter</button>
    </form>`;
  brancherFermer(el, ctx);
  el.querySelector('#aCode').focus();
  el.querySelector('[data-a="annuler"]').addEventListener('click', () => ctx.deconnexion());
  el.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await envoyer(el, el.querySelector('[type=submit]'), () => api('POST', '/auth/2fa/verifier', { code: el.querySelector('#aCode').value }));
    if (r) await ctx.apresConnexion(retour);
  });
}

async function etapeConfig2fa(el, ctx, retour, depuisCompte = false) {
  el.innerHTML = `${tete('Activer la double authentification', 'Un code à 6 chiffres sera demandé à chaque connexion, en plus du mot de passe.')}<div class="ph-body"><div class="meta">Préparation…</div></div>`;
  brancherFermer(el, ctx);
  let p;
  try { p = await api('POST', '/auth/2fa/preparer'); } catch (ex) { el.querySelector('.ph-body').innerHTML = `<div class="err">${esc(ex.message)}</div>`; return; }
  el.querySelector('.ph-body').outerHTML = `<form class="ph-body auth" novalidate>
      <ol class="etapes">
        <li>Installer une application d’authentification sur le téléphone (Google Authenticator, Microsoft Authenticator, FreeOTP…).</li>
        <li>Scanner ce QR code avec l’application :<div class="qr2fa">${await qrSvg(p.uri)}</div><div class="meta small">Ou saisir la clé : <code class="cle">${esc(p.secret.replace(/(.{4})/g, '$1 ').trim())}</code></div></li>
        <li>Saisir le code à 6 chiffres affiché :</li>
      </ol>
      ${champ('aCode', 'Code', 'text', 'inputmode="numeric" autocomplete="one-time-code" maxlength="7" class="code" required')}
      ${erreurBox}
      <button type="submit" class="btn primary large">Activer</button>
      <button type="button" class="link" data-a="annuler">${depuisCompte ? 'Annuler' : 'Se déconnecter'}</button>
    </form>`;
  el.querySelector('[data-a="annuler"]').addEventListener('click', () => (depuisCompte ? pageCompte(el, ctx) : ctx.deconnexion()));
  el.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await envoyer(el, el.querySelector('[type=submit]'), () => api('POST', '/auth/2fa/activer', { code: el.querySelector('#aCode').value }));
    if (!r) return;
    toast('Double authentification activée', 'ok');
    if (depuisCompte) { await ctx.store.recharger(); pageCompte(el, ctx); } else await ctx.apresConnexion(retour);
  });
}

// ---------------------------------------------------------------- liens reçus (invitation admin / membre, nouveau mot de passe)
export async function pageLien(el, ctx, jeton) {
  el.innerHTML = `${tete('Lien d’accès')}<div class="ph-body"><div class="meta">Vérification du lien…</div></div>`;
  brancherFermer(el, ctx);
  let l;
  try { l = await api('GET', `/liens/${encodeURIComponent(jeton)}`); } catch (ex) { el.querySelector('.ph-body').innerHTML = `<div class="err">${esc(ex.message)}</div>`; return; }
  const titres = { admin: 'Invitation administrateur', membre: `Rejoindre ${l.organisation?.nom || 'l’équipe'}`, reinitialisation: 'Nouveau mot de passe' };
  const sous = { admin: 'Créer un compte administrateur. La double authentification (facultative) s’active ensuite dans « Mon compte ».', membre: `Créer un compte membre de ${l.organisation?.nom || 'cette organisation'} (${l.organisation?.type === 'entreprise' ? 'entreprise' : 'propriétaire'}).`, reinitialisation: `Compte : ${l.email || ''}` };
  el.innerHTML = `${tete(titres[l.type], esc(sous[l.type]))}
    <form class="ph-body auth" novalidate>
      ${l.type !== 'reinitialisation' ? champ('lNom', 'Nom', 'text', 'autocomplete="name" maxlength="80"') + champ('lEmail', 'E-mail', 'email', 'autocomplete="email" required') : ''}
      ${champ('lMdp', 'Mot de passe (10 caractères minimum)', 'password', 'autocomplete="new-password" required')}
      ${champ('lMdp2', 'Confirmer le mot de passe', 'password', 'autocomplete="new-password" required')}
      ${erreurBox}
      <button type="submit" class="btn primary large">${l.type === 'reinitialisation' ? 'Enregistrer le mot de passe' : 'Créer le compte'}</button>
    </form>`;
  brancherFermer(el, ctx);
  el.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = (id) => el.querySelector(id)?.value || '';
    if (v('#lMdp') !== v('#lMdp2')) { montrerErreur(el, 'Les deux mots de passe ne correspondent pas.'); return; }
    const r = await envoyer(el, el.querySelector('[type=submit]'), () => api('POST', `/liens/${encodeURIComponent(jeton)}`, { nom: v('#lNom'), email: v('#lEmail'), mdp: v('#lMdp') }));
    if (r) await suite(el, ctx, r.moi, '');
  });
}

// ---------------------------------------------------------------- mon compte
export function pageCompte(el, ctx) {
  const moi = ctx.store.moi;
  if (!moi) { ctx.aller('#/connexion?retour=%23%2Fcompte'); return; }
  const org = moi.organisation;
  const entreprise = org?.type === 'entreprise';
  const pro = moi.role === 'pro' && entreprise, adminOuPro = ['pro', 'admin'].includes(moi.role);
  el.innerHTML = `${tete('Mon compte', `${esc(moi.email)} · ${esc(libelleRole(moi))}${entreprise ? ` · ${esc(org.nom)}` : ''}`)}
    <div class="ph-body compte">
      <section><div class="sh">Profil</div>
        <form class="row-f" data-f="profil"><label class="f grow"><span class="lbl">Nom affiché</span><input type="text" id="mNom" value="${esc(moi.nom)}" maxlength="80"></label><button type="submit" class="btn">Enregistrer</button></form></section>
      <section><div class="sh">Mot de passe</div>
        <form class="grid2" data-f="mdp">
          <label class="f"><span class="lbl">Mot de passe actuel</span><input type="password" id="mAct" autocomplete="current-password"></label>
          <label class="f"><span class="lbl">Nouveau (10 caractères min.)</span><input type="password" id="mNouv" autocomplete="new-password"></label>
          <div class="err" data-err-mdp hidden></div><div class="row end span2"><button type="submit" class="btn">Changer le mot de passe</button></div></form></section>
      <section data-2fa><div class="sh">Double authentification</div>
        ${moi.totp ? `<div class="ok-line">${icon('shield', 16)} Active : un code de l’application du téléphone est demandé à chaque connexion.</div>
          <form class="row-f" data-f="sans2fa"><label class="f grow"><span class="lbl">Mot de passe, pour désactiver</span><input type="password" id="m2Mdp" autocomplete="current-password"></label><button type="submit" class="btn">Désactiver</button></form><div class="err" data-err-2fa hidden></div>`
        : `<p class="meta">Facultative. Ajoute un code à 6 chiffres (application d’authentification du téléphone) à chaque connexion${moi.role === 'admin' ? ' : recommandée pour un compte administrateur' : ''}.</p><div><button type="button" class="btn" data-a="activer2fa">${icon('shield', 15)}<span>Activer la double authentification</span></button></div>`}
      </section>
      ${moi.role === 'utilisateur' ? `<section data-demande></section>` : ''}
      ${pro ? `<section data-equipe><div class="sh">Équipe · ${esc(org?.nom || '')}</div><div class="meta">Chargement…</div></section>` : ''}
      ${adminOuPro ? `<section data-cles><div class="sh">Clés d’accès (extension SketchUp)</div><div class="meta">Chargement…</div></section>` : ''}
      <section><button type="button" class="btn" data-a="deconnexion">${icon('logout', 16)}<span>Se déconnecter</span></button></section>
    </div>`;
  brancherFermer(el, ctx);
  el.querySelector('[data-a="deconnexion"]').addEventListener('click', () => ctx.deconnexion());
  el.querySelector('[data-a="activer2fa"]')?.addEventListener('click', () => etapeConfig2fa(el, ctx, '#/compte', true));
  el.querySelector('[data-f="sans2fa"]')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = el.querySelector('[data-err-2fa]');
    try {
      await api('POST', '/auth/2fa/desactiver', { mdp: el.querySelector('#m2Mdp').value });
      await ctx.store.recharger();
      toast('Double authentification désactivée', 'ok');
      pageCompte(el, ctx);
    } catch (ex) { err.hidden = false; err.textContent = ex.message; }
  });
  el.querySelector('[data-f="profil"]').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('PATCH', '/moi', { nom: el.querySelector('#mNom').value }); await ctx.store.recharger(); toast('Profil enregistré', 'ok'); } catch (ex) { toast(ex.message, 'err'); }
  });
  el.querySelector('[data-f="mdp"]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = el.querySelector('[data-err-mdp]');
    try {
      await api('POST', '/auth/mot-de-passe', { actuel: el.querySelector('#mAct').value, nouveau: el.querySelector('#mNouv').value });
      err.hidden = true; e.target.reset(); toast('Mot de passe modifié : les autres sessions sont fermées', 'ok');
    } catch (ex) { err.hidden = false; err.textContent = ex.message; }
  });
  const dem = el.querySelector('[data-demande]');
  if (dem) rendreDemande(dem, ctx);
  const eq = el.querySelector('[data-equipe]');
  if (eq) rendreEquipe(eq, ctx);
  const cl = el.querySelector('[data-cles]');
  if (cl) rendreCles(cl, ctx);
}

function rendreDemande(box, ctx) {
  const d = ctx.store.moi.demande;
  if (d && d.statut === 'en_attente') {
    box.innerHTML = `<div class="sh">Compte entreprise / propriétaire</div><div class="info-line">${icon('clock', 16)} Demande envoyée le ${esc(fmtDate(d.cree_le))} pour « ${esc(d.nom)} » : en attente de validation par un administrateur.</div>`;
    return;
  }
  box.innerHTML = `<div class="sh">Compte entreprise / propriétaire</div>
    ${d && d.statut === 'refusee' ? `<div class="meta small">Demande précédente (« ${esc(d.nom)} ») refusée. Une nouvelle demande reste possible.</div>` : ''}
    <p class="meta">Pour ajouter et gérer vos bâtiments et logements. Un administrateur valide la demande, puis vous rattache à vos biens.</p>
    <form class="grid2" data-f="demande">
      <label class="f"><span class="lbl">Je suis</span><select id="dType"><option value="proprietaire">Propriétaire</option><option value="entreprise">Une entreprise (bailleur, gestionnaire…)</option></select></label>
      <label class="f"><span class="lbl">Nom (personne, SCI, société)</span><input type="text" id="dNom" maxlength="120" required></label>
      <label class="f"><span class="lbl">SIRET (facultatif)</span><input type="text" id="dSiret" maxlength="20" inputmode="numeric"></label>
      <label class="f span2"><span class="lbl">Message pour l’administrateur (facultatif)</span><textarea id="dMsg" rows="2" maxlength="1000" placeholder="Biens concernés, adresse…"></textarea></label>
      <div class="err span2" data-err hidden></div>
      <div class="row end span2"><button type="submit" class="btn primary">Envoyer la demande</button></div>
    </form>`;
  box.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = (id) => box.querySelector(id).value;
    const r = await envoyer(box, box.querySelector('[type=submit]'), () => api('POST', '/demandes', { type: v('#dType'), nom: v('#dNom'), siret: v('#dSiret'), message: v('#dMsg') }));
    if (r) { await ctx.store.recharger(); toast('Demande envoyée', 'ok'); rendreDemande(box, ctx); }
  });
}

async function rendreEquipe(box, ctx) {
  let r;
  try { r = await api('GET', '/equipe'); } catch (ex) { box.querySelector('.meta').textContent = ex.message; return; }
  box.innerHTML = `<div class="sh"><span>Équipe · ${esc(r.organisation?.nom || '')}</span><button type="button" class="link" data-a="inviter">${icon('plus', 14, 2.2)}Inviter un membre</button></div>
    <ul class="liste-l">${r.membres.map((m) => `<li><span class="grow"><b>${esc(m.nom || m.email)}</b><span class="meta"> · ${esc(m.email)}</span></span>${m.id === ctx.store.moi.id ? '<span class="meta small">vous</span>' : `<button type="button" class="link danger" data-retirer="${esc(m.id)}">Retirer</button>`}</li>`).join('')}</ul>
    <div data-lien></div>`;
  brancherCopie(box);
  box.querySelector('[data-a="inviter"]').addEventListener('click', async () => {
    try {
      const l = await api('POST', '/equipe/liens');
      box.querySelector('[data-lien]').innerHTML = boiteLien(l.url, l.expire, 'Transmettre ce lien à la personne à ajouter : il lui permet de créer son compte, rattaché à votre organisation.');
    } catch (ex) { toast(ex.message, 'err'); }
  });
  box.querySelectorAll('[data-retirer]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmer('Ce membre perdra l’accès aux biens de l’organisation (son compte devient un compte utilisateur).', { titre: 'Retirer le membre', ok: 'Retirer', danger: true }))) return;
    try { await api('DELETE', `/equipe/membres/${encodeURIComponent(b.dataset.retirer)}`); rendreEquipe(box, ctx); } catch (ex) { toast(ex.message, 'err'); }
  }));
}

async function rendreCles(box, ctx) {
  let r;
  try { r = await api('GET', '/cles'); } catch (ex) { box.querySelector('.meta').textContent = ex.message; return; }
  box.innerHTML = `<div class="sh"><span>Clés d’accès (extension SketchUp)</span><button type="button" class="link" data-a="cle">${icon('plus', 14, 2.2)}Créer une clé</button></div>
    <p class="meta small">Une clé permet à l’extension SketchUp d’envoyer des scans à votre place, sans saisir le mot de passe. Elle a les mêmes droits que votre compte : la garder secrète, la révoquer en cas de doute.</p>
    ${r.cles.length ? `<ul class="liste-l">${r.cles.map((k) => `<li>${icon('key', 15)}<span class="grow"><b>${esc(k.nom)}</b><span class="meta"> · oc3_${esc(k.prefixe)}_… · créée le ${esc(fmtDate(k.cree_le))}${k.utilisee_le ? ` · utilisée le ${esc(fmtDate(k.utilisee_le))}` : ' · jamais utilisée'}</span></span><button type="button" class="link danger" data-revoquer="${esc(k.id)}">Révoquer</button></li>`).join('')}</ul>` : '<div class="meta small">Aucune clé.</div>'}
    <div data-nouvelle></div>`;
  brancherCopie(box);
  box.querySelector('[data-a="cle"]').addEventListener('click', async () => {
    try {
      const k = await api('POST', '/cles', { nom: 'Extension SketchUp' });
      await rendreCles(box, ctx);
      box.querySelector('[data-nouvelle]').innerHTML = `<div class="lien-box"><div class="meta small"><b>Copier la clé maintenant</b> : elle ne sera plus affichée.</div><div class="lien-l"><input type="text" readonly value="${esc(k.cle)}" aria-label="Clé d’accès"><button type="button" class="btn sm" data-copier>${icon('copy', 14)}<span>Copier</span></button></div></div>`;
    } catch (ex) { toast(ex.message, 'err'); }
  });
  box.querySelectorAll('[data-revoquer]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmer('Cette clé ne fonctionnera plus.', { titre: 'Révoquer la clé', ok: 'Révoquer', danger: true }))) return;
    try { await api('DELETE', `/cles/${encodeURIComponent(b.dataset.revoquer)}`); rendreCles(box, ctx); } catch (ex) { toast(ex.message, 'err'); }
  }));
}

// ---------------------------------------------------------------- favoris
const ligneLogement = (l, b, extra = '', avecBatiment = true) => `<a class="bien-l" href="#/l/${esc(l.id)}">
    <span class="grow"><b>${esc(titreLogement(l, b))}</b>${avecBatiment ? `<span class="meta"> · ${esc(nomBatiment(b))} · ${esc(b.adresse?.ville || '')}</span>` : ''}
    <span class="meta small blk">${esc([etageLabel(l), typologie(l), l.loyer ? `${l.loyer.toLocaleString('fr-FR')} € CC` : ''].filter(Boolean).join(' · '))}</span></span>
    <span class="tags">${chip(l.statut, { small: true, court: true })}${tagOccupation(l.occupation, { small: true })}${extra}</span></a>`;

export function pageFavoris(el, ctx) {
  const moi = ctx.store.moi;
  if (!moi) { ctx.aller('#/connexion?retour=%23%2Ffavoris'); return; }
  const ls = ctx.store.logements.filter((l) => moi.favoris.includes(l.id));
  const absents = moi.favoris.length - ls.length;
  el.innerHTML = `${tete('Mes favoris', `${ls.length} logement${ls.length > 1 ? 's' : ''}`)}
    <div class="ph-body">
      ${ls.length ? `<div class="biens">${ls.map((l) => ligneLogement(l, ctx.store.getBatiment(l.batimentId))).join('')}</div>` : `<div class="empty">Aucun favori. Ajouter un logement avec l’étoile ${icon('star', 14)} de sa fiche.</div>`}
      ${absents > 0 ? `<p class="meta small">${absents} favori${absents > 1 ? 's ne sont' : ' n’est'} plus visible${absents > 1 ? 's' : ''} (logement loué ou retiré).</p>` : ''}
    </div>`;
  brancherFermer(el, ctx);
}

// ---------------------------------------------------------------- mes biens (entreprises, propriétaires, admins)
export function pageMesBiens(el, ctx) {
  const moi = ctx.store.moi;
  if (!moi || !['pro', 'admin'].includes(moi.role)) { ctx.aller(moi ? '#/compte' : '#/connexion?retour=%23%2Fmes-biens'); return; }
  const s = ctx.store;
  // un admin voit tous les biens ; s'il est rattaché à une organisation, « Mes biens » montre d'abord les siens
  const orgAdmin = moi.role === 'admin' && moi.organisation ? moi.organisation.id : null;
  const tout = moi.role === 'admin' && (!orgAdmin || location.hash.includes('tout=1'));
  const aMoi = (x) => !orgAdmin || tout || x.organisationId === orgAdmin;
  // mêmes filtres que la carte (loyer, occupation, statut, propriétaire, critères…)
  const nbF = ctx.nbFiltres();
  const tousMesL = s.logements.filter((l) => l._droits?.complet && aMoi(l));
  const mesL = nbF ? tousMesL.filter((l) => ctx.logementsFiltres(l.batimentId).has(l.id)) : tousMesL;
  const idsB = new Set([...(nbF ? [] : s.batiments.filter((b) => b._droits?.complet && aMoi(b)).map((b) => b.id)), ...mesL.map((l) => l.batimentId)]);
  const bats = s.batiments.filter((b) => idsB.has(b.id)).sort((a, b) => cmp(nomBatiment(a), nomBatiment(b)));
  const nPub = mesL.filter((l) => l.publie).length, nDispo = mesL.filter((l) => l.occupation === 'disponible').length;
  const nVisibles = mesL.filter((l) => l.publie && l.occupation === 'disponible').length;
  const fil = moi.organisation?.type === 'entreprise' ? moi.organisation.nom : moi.role === 'pro' ? 'Propriétaire' : 'Gestion';
  el.innerHTML = `${tete(tout ? 'Tous les biens' : 'Mes biens', `${bats.length} bâtiment${bats.length > 1 ? 's' : ''} · ${mesL.length} logement${mesL.length > 1 ? 's' : ''} · ${nPub} publié${nPub > 1 ? 's' : ''}, ${mesL.length - nPub} brouillon${mesL.length - nPub > 1 ? 's' : ''} · ${nDispo} disponible${nDispo > 1 ? 's' : ''}`, fil)}
    <div class="ph-body">
      <div class="row wrap">
        <a class="btn primary sm" href="#/b/nouveau">${icon('plus', 14, 2.2)}<span>Nouveau bâtiment</span></a>
        <a class="btn sm" href="#/l/nouveau">${icon('plus', 14, 2.2)}<span>Nouveau logement</span></a>
        <button type="button" class="btn sm${nbF ? ' on' : ''}" data-a="filtres">${icon('filter', 14)}<span>Filtres</span>${nbF ? `<span class="tf-n">${nbF}</span>` : ''}</button>
        <span class="meta small grow">${nVisibles} logement${nVisibles > 1 ? 's' : ''} visible${nVisibles > 1 ? 's' : ''} du public (publié et disponible).</span>
        ${orgAdmin ? `<span class="seg-mini"><a class="${tout ? '' : 'on'}" href="#/mes-biens">${esc(moi.organisation.nom)}</a><a class="${tout ? 'on' : ''}" href="#/mes-biens?tout=1">Tous les biens</a></span>` : ''}
      </div>
      ${nbF ? `<div class="info-line">${icon('filter', 15)}<span>Filtres actifs : ${mesL.length} logement${mesL.length > 1 ? 's' : ''} sur ${tousMesL.length}. <button type="button" class="link" data-a="sans-filtres">Réinitialiser les filtres</button></span></div>` : ''}
      ${bats.length ? bats.map((b) => {
        const ls = mesL.filter((l) => l.batimentId === b.id).sort((x, y) => (y.etage || 0) - (x.etage || 0) || cmp(x.porte, y.porte));
        return `<section class="bien-b">
          <div class="bien-bh"><a href="#/b/${esc(b.id)}" class="grow"><b>${esc(nomBatiment(b))}</b><span class="meta"> · ${esc(b.adresse?.label || '')}</span></a>
            ${moi.role === 'admin' && b.organisationNom ? `<span class="meta small">${esc(b.organisationNom)}</span>` : ''}
            ${b._droits?.modifier ? `<a class="iconbtn ghost sm" href="#/b/${esc(b.id)}/modifier" title="Modifier le bâtiment" aria-label="Modifier le bâtiment">${icon('edit', 15)}</a>` : ''}
            ${b._droits?.ajouterLogement ? `<a class="iconbtn ghost sm" href="#/l/nouveau?b=${esc(b.id)}" title="Ajouter un logement" aria-label="Ajouter un logement">${icon('plus', 15, 2.2)}</a>` : ''}</div>
          ${ls.length ? `<div class="biens">${ls.map((l) => `<div class="bien-r">${ligneLogement(l, b, l.publie ? '<span class="pub on">Publié</span>' : '<span class="pub">Brouillon</span>', false)}
              <span class="bien-a"><button type="button" class="btn sm" data-publier="${esc(l.id)}">${l.publie ? 'Dépublier' : 'Publier'}</button><a class="iconbtn ghost sm" href="#/l/${esc(l.id)}/modifier" title="Modifier" aria-label="Modifier">${icon('edit', 15)}</a></span></div>`).join('')}</div>`
            : '<div class="meta small">Aucun logement.</div>'}
        </section>`;
      }).join('') : (nbF ? '<div class="empty">Aucun de vos biens ne correspond aux filtres.</div>' : '<div class="empty">Aucun bien pour l’instant. Créer un bâtiment, ou demander à un administrateur de vous rattacher à vos biens existants.</div>')}
      <section class="corbeille" data-corbeille><div class="sh">Corbeille</div><div class="meta">Chargement…</div></section>
    </div>`;
  brancherFermer(el, ctx);
  el.querySelector('[data-a="filtres"]')?.addEventListener('click', () => ctx.ouvrirFiltres());
  el.querySelector('[data-a="sans-filtres"]')?.addEventListener('click', () => ctx.effacerFiltres());
  el.querySelectorAll('[data-publier]').forEach((b) => b.addEventListener('click', async () => {
    const l = s.getLogement(b.dataset.publier);
    b.disabled = true;
    try {
      await s.saveLogement({ ...l, publie: !l.publie });
      toast(!l.publie ? 'Logement publié' : 'Logement repassé en brouillon', 'ok');
      pageMesBiens(el, ctx);
    } catch (ex) { b.disabled = false; toast(ex.message, 'err'); }
  }));
  rendreCorbeille(el.querySelector('[data-corbeille]'), ctx, () => pageMesBiens(el, ctx));
}

export async function rendreCorbeille(box, ctx, apres) {
  let r;
  try { r = await api('GET', '/corbeille'); } catch (ex) { box.querySelector('.meta').textContent = ex.message; return; }
  const restant = (d) => Math.max(0, r.jours - Math.floor((Date.now() - new Date(`${d.replace(' ', 'T')}Z`).getTime()) / 86400000));
  box.innerHTML = `<div class="sh"><span>Corbeille</span><span class="meta small">Suppression définitive au bout de ${r.jours} jours</span></div>
    ${r.elements.length ? `<ul class="liste-l">${r.elements.map((x) => `<li>${icon(x.type === 'batiment' ? 'building' : 'home', 15)}<span class="grow"><b>${esc(x.titre)}</b><span class="meta"> · supprimé le ${esc(fmtDate(x.supprimeLe))} · encore ${restant(x.supprimeLe)} j${x.organisation ? ` · ${esc(x.organisation)}` : ''}</span></span>
      <button type="button" class="link" data-restaurer="${x.type}/${esc(x.id)}">Restaurer</button><button type="button" class="link danger" data-effacer="${x.type}/${esc(x.id)}">Supprimer</button></li>`).join('')}</ul>` : '<div class="meta small">La corbeille est vide.</div>'}`;
  box.querySelectorAll('[data-restaurer]').forEach((b) => b.addEventListener('click', async () => {
    try { await api('POST', `/corbeille/${b.dataset.restaurer}/restaurer`); await ctx.store.recharger(); toast('Restauré', 'ok'); apres(); } catch (ex) { toast(ex.message, 'err'); }
  }));
  box.querySelectorAll('[data-effacer]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmer('Suppression définitive, avec les photos, scans et documents qui ne servent plus ailleurs. Impossible à annuler.', { titre: 'Supprimer définitivement', ok: 'Supprimer', danger: true }))) return;
    try { await api('DELETE', `/corbeille/${b.dataset.effacer}`); toast('Supprimé définitivement', 'ok'); apres(); } catch (ex) { toast(ex.message, 'err'); }
  }));
}
