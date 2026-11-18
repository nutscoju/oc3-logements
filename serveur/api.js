// =============================================================================
// API d'OC³ Logements (Cloudflare Pages Functions) : /api/…
// Base D1 (env.DB), fichiers privés dans Workers KV (env.FICHIERS), secrets : SECRET, CLE_INSTALLATION, TURNSTILE_SECRET.
// Toute requête qui modifie quelque chose doit porter l'en-tête « X-OC3: 1 » (protection contre les requêtes
// envoyées depuis un autre site) ou une clé d'accès personnelle (Authorization: Bearer oc3_…).
// =============================================================================
import {
  ErreurHttp, erreur, json, aleatoire, nouvelId, sha256, hmac, egal, hacherMdp, verifierMdp, controlerMdp,
  nouveauSecretTotp, verifierTotp, lireCookie, COOKIE, DUREE_SESSION, cookieSession, dateSql, emailValide, texte, lireJson,
} from './outils.js';
import { estAdmin, droitsBatiment, droitsLogement, vueLogement, vueBatiment, referencesFichiers } from './droits.js';

const routes = [];
const route = (methode, motif, fn) => routes.push({ methode, re: new RegExp(`^${motif.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), fn });

export async function traiter({ request, env }) {
  const url = new URL(request.url);
  const chemin = url.pathname.replace(/^\/api/, '').replace(/\/$/, '') || '/';
  try {
    if (!env.DB || !env.FICHIERS) erreur(500, 'Base de données ou stockage non configurés.');
    const parCle = (request.headers.get('authorization') || '').startsWith('Bearer oc3_');
    if (!['GET', 'HEAD'].includes(request.method) && !parCle && request.headers.get('x-oc3') !== '1') erreur(403, 'Requête refusée.');
    for (const r of routes) {
      if (r.methode !== request.method) continue;
      const m = chemin.match(r.re);
      if (!m) continue;
      const c = { req: request, env, url, db: env.DB, params: m.groups || {}, cookies: [] };
      c.qui = await identifier(c);
      const rep = await r.fn(c);
      for (const k of c.cookies) rep.headers.append('set-cookie', k);
      return rep;
    }
    erreur(404, 'Adresse inconnue.');
  } catch (e) {
    if (e instanceof ErreurHttp) return json({ erreur: e.message }, e.statut);
    console.error(e);
    return json({ erreur: 'Erreur interne du serveur.' }, 500);
  }
}

// ---------------------------------------------------------------- identification (session ou clé d'accès)
const VISITEUR = { role: 'visiteur', id: null, orgId: null };

async function identifier(c) {
  const auth = c.req.headers.get('authorization') || '';
  if (auth.startsWith('Bearer oc3_')) {
    const cle = await c.db.prepare('SELECT * FROM cles_api WHERE empreinte = ? AND revoquee_le IS NULL').bind(await sha256(auth.slice(7))).first();
    if (!cle) erreur(401, 'Clé d’accès invalide ou révoquée.');
    const u = await c.db.prepare('SELECT * FROM utilisateurs WHERE id = ? AND desactive = 0').bind(cle.utilisateur_id).first();
    if (!u) erreur(401, 'Compte désactivé.');
    c.ctx = c.env; // rien de plus
    await c.db.prepare('UPDATE cles_api SET utilisee_le = ? WHERE id = ?').bind(dateSql(), cle.id).run();
    return profil(u, 'cle');
  }
  const jeton = lireCookie(c.req, COOKIE);
  if (!jeton) return VISITEUR;
  const s = await c.db.prepare('SELECT * FROM sessions WHERE id = ? AND expire_le > ?').bind(await sha256(jeton), dateSql()).first();
  if (!s) return VISITEUR;
  const u = await c.db.prepare('SELECT * FROM utilisateurs WHERE id = ? AND desactive = 0').bind(s.utilisateur_id).first();
  if (!u) return VISITEUR;
  c.session = s;
  if (s.etape !== 'ok') return { ...VISITEUR, enAttente: s.etape, compte: u }; // double authentification à terminer
  return profil(u, 'session');
}
const profil = (u, via) => ({ id: u.id, email: u.email, nom: u.nom, role: u.role, orgId: u.role === 'pro' ? u.organisation_id : null, superAdmin: !!u.super_admin, totp: !!u.totp_actif, via, compte: u });

const exiger = (c, ...roles) => {
  if (c.qui.role === 'visiteur') erreur(401, 'Connexion requise.');
  if (roles.length && !roles.includes(c.qui.role)) erreur(403, 'Accès refusé pour ce rôle.');
};
const journal = (c, action, cibleType = null, cibleId = null, detail = null) => c.db.prepare('INSERT INTO journal (utilisateur_id, email, action, cible_type, cible_id, detail) VALUES (?, ?, ?, ?, ?, ?)')
  .bind(c.qui.id || c.qui.compte?.id || null, c.qui.email || c.qui.compte?.email || null, action, cibleType, cibleId, detail == null ? null : typeof detail === 'string' ? detail : JSON.stringify(detail)).run();

async function ouvrirSession(c, u, etape = 'ok') {
  const jeton = aleatoire(32);
  await c.db.prepare('INSERT INTO sessions (id, utilisateur_id, etape, expire_le) VALUES (?, ?, ?, ?)').bind(await sha256(jeton), u.id, etape, dateSql(DUREE_SESSION)).run();
  await c.db.prepare('UPDATE utilisateurs SET connecte_le = ? WHERE id = ?').bind(dateSql(), u.id).run();
  c.cookies.push(cookieSession(jeton));
}
// double authentification facultative (tous les comptes) : le code n'est demandé que si elle est activée
const etapeInitiale = (u) => (u.totp_actif ? '2fa' : 'ok');

async function verifierTurnstile(c, jeton) {
  if (!c.env.TURNSTILE_SECRET) return; // non configuré (développement)
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST', body: new URLSearchParams({ secret: c.env.TURNSTILE_SECRET, response: jeton || '', remoteip: c.req.headers.get('cf-connecting-ip') || '' }),
  }).then((x) => x.json()).catch(() => ({ success: false }));
  if (!r.success) erreur(400, 'Vérification anti-robot échouée : recharger la page et réessayer.');
}

async function moi(c) {
  const q = c.qui;
  if (q.role === 'visiteur') return q.enAttente ? { etape: q.enAttente, email: q.compte.email } : null;
  const u = q.compte;
  const org = u.organisation_id ? await c.db.prepare('SELECT id, nom, type, siret FROM organisations WHERE id = ?').bind(u.organisation_id).first() : null;
  const fav = await c.db.prepare('SELECT logement_id FROM favoris WHERE utilisateur_id = ?').bind(u.id).all();
  const dem = await c.db.prepare('SELECT id, type, nom, statut, cree_le FROM demandes WHERE utilisateur_id = ? ORDER BY cree_le DESC LIMIT 1').bind(u.id).first();
  return { etape: 'ok', id: u.id, email: u.email, nom: u.nom, role: u.role, superAdmin: !!u.super_admin, totp: !!u.totp_actif, organisation: org, favoris: fav.results.map((x) => x.logement_id), demande: dem || null };
}

// ---------------------------------------------------------------- configuration et compte
route('GET', '/config', async (c) => {
  const sa = await c.db.prepare('SELECT 1 FROM utilisateurs WHERE super_admin = 1 LIMIT 1').first();
  return json({ turnstileSite: c.env.TURNSTILE_SITE || '', installation: !sa });
});

route('GET', '/auth/moi', async (c) => json({ moi: await moi(c) }));

route('POST', '/auth/inscription', async (c) => {
  const b = await lireJson(c.req);
  const email = texte(b.email, 200).toLowerCase();
  if (!emailValide(email)) erreur(400, 'Adresse e-mail invalide.');
  controlerMdp(b.mdp);
  await verifierTurnstile(c, b.turnstile);
  let role = 'utilisateur', superAdmin = 0;
  if (b.codeInstallation) {
    const sa = await c.db.prepare('SELECT 1 FROM utilisateurs WHERE super_admin = 1 LIMIT 1').first();
    if (sa || !c.env.CLE_INSTALLATION || !egal(b.codeInstallation, c.env.CLE_INSTALLATION)) erreur(403, 'Code d’installation invalide.');
    role = 'admin'; superAdmin = 1;
  }
  if (await c.db.prepare('SELECT 1 FROM utilisateurs WHERE email = ?').bind(email).first()) erreur(409, 'Un compte existe déjà avec cette adresse.');
  const h = await hacherMdp(b.mdp);
  const u = { id: nouvelId('u'), email, nom: texte(b.nom, 80), role, super_admin: superAdmin, totp_actif: 0 };
  await c.db.prepare('INSERT INTO utilisateurs (id, email, nom, mdp_hash, mdp_sel, mdp_iter, role, super_admin) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(u.id, email, u.nom, h.hash, h.sel, h.iter, role, superAdmin).run();
  c.qui = { ...VISITEUR, compte: u };
  await journal(c, superAdmin ? 'installation_admin' : 'inscription', 'utilisateur', u.id);
  await ouvrirSession(c, u, etapeInitiale(u));
  c.qui = await identifierApres(c, u);
  return json({ moi: await moi(c) }, 201);
});
// après ouverture de session dans la même requête : profil à jour
const identifierApres = async (c, u) => {
  const x = await c.db.prepare('SELECT * FROM utilisateurs WHERE id = ?').bind(u.id).first();
  return etapeInitiale(x) === 'ok' ? profil(x, 'session') : { ...VISITEUR, enAttente: etapeInitiale(x), compte: x };
};

route('POST', '/auth/connexion', async (c) => {
  const b = await lireJson(c.req);
  const email = texte(b.email, 200).toLowerCase();
  const n = await c.db.prepare('SELECT count(*) n FROM tentatives WHERE email = ? AND date > ?').bind(email, dateSql(-900)).first();
  if (n.n >= 8) erreur(429, 'Trop de tentatives : réessayer dans 15 minutes.');
  const u = await c.db.prepare('SELECT * FROM utilisateurs WHERE email = ?').bind(email).first();
  if (!u || u.desactive || !(await verifierMdp(String(b.mdp || ''), u))) {
    await c.db.prepare('INSERT INTO tentatives (email, ip) VALUES (?, ?)').bind(email, c.req.headers.get('cf-connecting-ip') || '').run();
    erreur(401, u && u.desactive ? 'Ce compte est désactivé.' : 'E-mail ou mot de passe incorrect.');
  }
  await c.db.prepare('DELETE FROM tentatives WHERE email = ?').bind(email).run();
  await ouvrirSession(c, u, etapeInitiale(u));
  c.qui = await identifierApres(c, u);
  return json({ moi: await moi(c) });
});

route('POST', '/auth/deconnexion', async (c) => {
  const jeton = lireCookie(c.req, COOKIE);
  if (jeton) await c.db.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256(jeton)).run();
  c.cookies.push(cookieSession('', 0));
  return json({ ok: true });
});

// double authentification : préparation (secret + adresse otpauth pour le QR code), activation, vérification à la connexion
route('POST', '/auth/2fa/preparer', async (c) => {
  const u = c.qui.compte;
  if (!u || (c.qui.enAttente && c.qui.enAttente !== '2fa_config')) erreur(401, 'Connexion requise.');
  if (u.totp_actif) erreur(400, 'La double authentification est déjà active.');
  const secret = nouveauSecretTotp();
  await c.db.prepare('UPDATE utilisateurs SET totp_secret = ? WHERE id = ?').bind(secret, u.id).run();
  const uri = `otpauth://totp/${encodeURIComponent(`OC³ Logements:${u.email}`)}?secret=${secret}&issuer=${encodeURIComponent('OC³ Logements')}&period=30&digits=6`;
  return json({ secret, uri });
});
route('POST', '/auth/2fa/activer', async (c) => {
  const u = c.qui.compte;
  if (!u || (c.qui.enAttente && c.qui.enAttente !== '2fa_config')) erreur(401, 'Connexion requise.');
  const b = await lireJson(c.req);
  const x = await c.db.prepare('SELECT totp_secret FROM utilisateurs WHERE id = ?').bind(u.id).first();
  if (!(await verifierTotp(x.totp_secret, b.code))) erreur(400, 'Code incorrect : vérifier l’heure du téléphone et réessayer.');
  await c.db.prepare('UPDATE utilisateurs SET totp_actif = 1 WHERE id = ?').bind(u.id).run();
  if (c.session) await c.db.prepare("UPDATE sessions SET etape = 'ok' WHERE id = ?").bind(c.session.id).run();
  await journal(c, '2fa_activee', 'utilisateur', u.id);
  c.qui = profil({ ...u, totp_actif: 1 }, 'session');
  return json({ moi: await moi(c) });
});
route('POST', '/auth/2fa/verifier', async (c) => {
  if (c.qui.enAttente !== '2fa') erreur(400, 'Aucune vérification en attente.');
  const b = await lireJson(c.req);
  const u = c.qui.compte;
  const n = await c.db.prepare('SELECT count(*) n FROM tentatives WHERE email = ? AND date > ?').bind(`2fa:${u.email}`, dateSql(-900)).first();
  if (n.n >= 8) erreur(429, 'Trop de tentatives : réessayer dans 15 minutes.');
  if (!(await verifierTotp(u.totp_secret, b.code))) {
    await c.db.prepare('INSERT INTO tentatives (email) VALUES (?)').bind(`2fa:${u.email}`).run();
    erreur(401, 'Code incorrect.');
  }
  await c.db.prepare("UPDATE sessions SET etape = 'ok' WHERE id = ?").bind(c.session.id).run();
  c.qui = profil(u, 'session');
  return json({ moi: await moi(c) });
});

route('POST', '/auth/2fa/desactiver', async (c) => {
  exiger(c);
  const b = await lireJson(c.req);
  if (!(await verifierMdp(String(b.mdp || ''), c.qui.compte))) erreur(401, 'Mot de passe incorrect.');
  await c.db.prepare('UPDATE utilisateurs SET totp_actif = 0, totp_secret = NULL WHERE id = ?').bind(c.qui.id).run();
  await journal(c, '2fa_desactivee', 'utilisateur', c.qui.id);
  c.qui.compte = { ...c.qui.compte, totp_actif: 0 };
  return json({ moi: await moi(c) });
});

route('POST', '/auth/mot-de-passe', async (c) => {
  exiger(c);
  const b = await lireJson(c.req);
  if (!(await verifierMdp(String(b.actuel || ''), c.qui.compte))) erreur(401, 'Mot de passe actuel incorrect.');
  controlerMdp(b.nouveau);
  const h = await hacherMdp(b.nouveau);
  await c.db.prepare('UPDATE utilisateurs SET mdp_hash = ?, mdp_sel = ?, mdp_iter = ? WHERE id = ?').bind(h.hash, h.sel, h.iter, c.qui.id).run();
  await c.db.prepare('DELETE FROM sessions WHERE utilisateur_id = ? AND id != ?').bind(c.qui.id, c.session?.id || '').run();
  await journal(c, 'mot_de_passe_modifie', 'utilisateur', c.qui.id);
  return json({ ok: true });
});

route('PATCH', '/moi', async (c) => {
  exiger(c);
  const b = await lireJson(c.req);
  await c.db.prepare('UPDATE utilisateurs SET nom = ? WHERE id = ?').bind(texte(b.nom, 80), c.qui.id).run();
  c.qui.compte = { ...c.qui.compte, nom: texte(b.nom, 80) };
  return json({ moi: await moi(c) });
});

// ---------------------------------------------------------------- liens à usage unique (invitation admin, membre, réinitialisation)
async function lienValide(c, jeton) {
  const l = await c.db.prepare('SELECT * FROM liens WHERE id = ?').bind(await sha256(jeton)).first();
  if (!l || l.utilise_le || l.expire_le < dateSql()) erreur(410, 'Lien expiré ou déjà utilisé : en demander un nouveau.');
  return l;
}
route('GET', '/liens/:jeton', async (c) => {
  const l = await lienValide(c, c.params.jeton);
  const out = { type: l.type, expire: l.expire_le };
  if (l.organisation_id) out.organisation = (await c.db.prepare('SELECT nom, type FROM organisations WHERE id = ?').bind(l.organisation_id).first()) || null;
  if (l.utilisateur_id) out.email = (await c.db.prepare('SELECT email FROM utilisateurs WHERE id = ?').bind(l.utilisateur_id).first())?.email || '';
  return json(out);
});
route('POST', '/liens/:jeton', async (c) => {
  const l = await lienValide(c, c.params.jeton);
  const b = await lireJson(c.req);
  controlerMdp(b.mdp);
  const h = await hacherMdp(b.mdp);
  let u;
  if (l.type === 'reinitialisation') {
    u = await c.db.prepare('SELECT * FROM utilisateurs WHERE id = ?').bind(l.utilisateur_id).first();
    if (!u) erreur(410, 'Compte introuvable.');
    await c.db.prepare('UPDATE utilisateurs SET mdp_hash = ?, mdp_sel = ?, mdp_iter = ? WHERE id = ?').bind(h.hash, h.sel, h.iter, u.id).run();
    await c.db.prepare('DELETE FROM sessions WHERE utilisateur_id = ?').bind(u.id).run();
  } else {
    const email = texte(b.email, 200).toLowerCase();
    if (!emailValide(email)) erreur(400, 'Adresse e-mail invalide.');
    if (await c.db.prepare('SELECT 1 FROM utilisateurs WHERE email = ?').bind(email).first()) erreur(409, 'Un compte existe déjà avec cette adresse.');
    u = { id: nouvelId('u'), email, nom: texte(b.nom, 80), role: l.type === 'admin' ? 'admin' : 'pro', organisation_id: l.type === 'membre' ? l.organisation_id : null, totp_actif: 0 };
    await c.db.prepare('INSERT INTO utilisateurs (id, email, nom, mdp_hash, mdp_sel, mdp_iter, role, organisation_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(u.id, email, u.nom, h.hash, h.sel, h.iter, u.role, u.organisation_id).run();
  }
  await c.db.prepare('UPDATE liens SET utilise_le = ? WHERE id = ?').bind(dateSql(), l.id).run();
  c.qui = { ...VISITEUR, compte: u };
  await journal(c, `lien_${l.type}_utilise`, 'utilisateur', u.id);
  await ouvrirSession(c, u, etapeInitiale(u));
  c.qui = await identifierApres(c, u);
  return json({ moi: await moi(c) });
});
async function creerLien(c, type, { utilisateurId = null, organisationId = null, heures = 48 } = {}) {
  const jeton = aleatoire(24);
  await c.db.prepare('INSERT INTO liens (id, type, utilisateur_id, organisation_id, cree_par, expire_le) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(await sha256(jeton), type, utilisateurId, organisationId, c.qui.id, dateSql(heures * 3600)).run();
  await journal(c, `lien_${type}_cree`, utilisateurId ? 'utilisateur' : organisationId ? 'organisation' : null, utilisateurId || organisationId);
  return { url: `${c.url.origin}/#/lien/${jeton}`, expire: dateSql(heures * 3600) };
}

// ---------------------------------------------------------------- données (carte, liste, fiches)
async function chargerTout(c, { corbeille = false } = {}) {
  const cond = corbeille ? 'supprime_le IS NOT NULL' : 'supprime_le IS NULL';
  const [bs, ls, os] = await c.db.batch([
    c.db.prepare(`SELECT * FROM batiments WHERE ${cond}`),
    c.db.prepare(corbeille ? 'SELECT * FROM logements' : `SELECT * FROM logements WHERE ${cond}`),
    c.db.prepare('SELECT * FROM organisations'),
  ]);
  return { bs: bs.results, ls: ls.results, orgs: new Map(os.results.map((o) => [o.id, o])) };
}

route('GET', '/donnees', async (c) => {
  const { bs, ls, orgs } = await chargerTout(c);
  const parId = new Map(bs.map((b) => [b.id, b]));
  const logements = [], nb = new Map();
  for (const l of ls) {
    const b = parId.get(l.batiment_id);
    if (!b) continue;
    const v = vueLogement(c.qui, l, b, orgs);
    if (v) { logements.push(v); nb.set(b.id, (nb.get(b.id) || 0) + 1); }
  }
  const batiments = bs.map((b) => vueBatiment(c.qui, b, nb.get(b.id) || 0, orgs)).filter(Boolean);
  const out = { batiments, logements, moi: await moi(c) };
  if (estAdmin(c.qui)) out.organisations = [...orgs.values()].map((o) => ({ id: o.id, nom: o.nom, type: o.type }));
  return json(out);
});

const nettoyer = (o) => {
  const x = { ...o };
  for (const k of Object.keys(x)) if (k.startsWith('_') || ['id', 'batimentId', 'organisationId', 'organisationNom', 'organisationLogement', 'publie', 'majLe'].includes(k)) delete x[k];
  return x;
};
/** Un fichier ajouté à une fiche doit avoir été envoyé par le demandeur (on ne peut pas s'approprier le fichier d'un autre). */
async function controlerFichiers(c, avant, apres) {
  if (estAdmin(c.qui)) return;
  const anciens = referencesFichiers(avant);
  const nouveaux = [...referencesFichiers(apres)].filter((id) => !anciens.has(id));
  for (const id of nouveaux) {
    const f = await c.db.prepare('SELECT cree_par FROM fichiers WHERE id = ?').bind(id).first();
    if (!f || f.cree_par !== c.qui.id) erreur(403, 'Fichier non autorisé dans cette fiche.');
  }
}
const ligneB = (c, id) => c.db.prepare('SELECT * FROM batiments WHERE id = ? AND supprime_le IS NULL').bind(id).first();
const ligneL = (c, id) => c.db.prepare('SELECT * FROM logements WHERE id = ? AND supprime_le IS NULL').bind(id).first();
const typeOrg = async (c, id) => (id ? (await c.db.prepare('SELECT type FROM organisations WHERE id = ?').bind(id).first())?.type : null);
/** Fiche personnelle d'un propriétaire particulier (créée si besoin) : elle porte ses biens, sans être une organisation à gérer. */
async function fichePersonnelle(c, u) {
  if (u.organisation_id && (await typeOrg(c, u.organisation_id)) === 'proprietaire') return u.organisation_id;
  const id = nouvelId('o');
  await c.db.prepare("INSERT INTO organisations (id, nom, type) VALUES (?, ?, 'proprietaire')").bind(id, u.nom || u.email).run();
  return id;
}
async function orgValide(c, id) {
  if (!id) return null;
  if (!(await c.db.prepare('SELECT 1 FROM organisations WHERE id = ?').bind(id).first())) erreur(400, 'Propriétaire inconnu.');
  return id;
}

route('POST', '/batiments', async (c) => {
  exiger(c, 'pro', 'admin');
  const b = await lireJson(c.req);
  const donnees = nettoyer(b);
  await controlerFichiers(c, {}, donnees);
  const id = nouvelId('b');
  const org = estAdmin(c.qui) ? await orgValide(c, b.organisationId) : c.qui.orgId;
  await c.db.prepare('INSERT INTO batiments (id, organisation_id, donnees, maj_par) VALUES (?, ?, ?, ?)').bind(id, org, JSON.stringify(donnees), c.qui.id).run();
  await journal(c, 'batiment_cree', 'batiment', id, donnees.nom || donnees.adresse?.label || '');
  return json({ id }, 201);
});
route('PUT', '/batiments/:id', async (c) => {
  exiger(c, 'pro', 'admin');
  const x = await ligneB(c, c.params.id);
  if (!x) erreur(404, 'Bâtiment introuvable.');
  if (!droitsBatiment(c.qui, x).modifier) erreur(403, 'Ce bâtiment ne vous appartient pas.');
  const b = await lireJson(c.req);
  const donnees = nettoyer(b);
  await controlerFichiers(c, JSON.parse(x.donnees), donnees);
  const org = estAdmin(c.qui) && 'organisationId' in b ? await orgValide(c, b.organisationId) : x.organisation_id;
  await c.db.prepare('UPDATE batiments SET donnees = ?, organisation_id = ?, maj_le = ?, maj_par = ? WHERE id = ?').bind(JSON.stringify(donnees), org, dateSql(), c.qui.id, x.id).run();
  await journal(c, 'batiment_modifie', 'batiment', x.id, org !== x.organisation_id ? `propriétaire : ${x.organisation_id || 'aucun'} → ${org || 'aucun'}` : null);
  return json({ id: x.id });
});
route('DELETE', '/batiments/:id', async (c) => {
  exiger(c, 'pro', 'admin');
  const x = await ligneB(c, c.params.id);
  if (!x) erreur(404, 'Bâtiment introuvable.');
  if (!droitsBatiment(c.qui, x).supprimer) erreur(403, 'Ce bâtiment ne vous appartient pas.');
  await c.db.prepare('UPDATE batiments SET supprime_le = ?, supprime_par = ? WHERE id = ?').bind(dateSql(), c.qui.id, x.id).run();
  await journal(c, 'batiment_supprime', 'batiment', x.id, JSON.parse(x.donnees).nom || '');
  return json({ ok: true });
});

route('POST', '/logements', async (c) => {
  exiger(c, 'pro', 'admin');
  const l = await lireJson(c.req);
  const b = await ligneB(c, l.batimentId);
  if (!b) erreur(400, 'Bâtiment introuvable.');
  if (!droitsBatiment(c.qui, b).ajouterLogement) erreur(403, 'Seul le propriétaire du bâtiment (ou un admin) peut y ajouter un logement.');
  const donnees = nettoyer(l);
  await controlerFichiers(c, {}, donnees);
  const id = nouvelId('l');
  const org = estAdmin(c.qui) ? await orgValide(c, l.organisationLogement) : null;
  const occ = ['disponible', 'occupe'].includes(l.occupation) ? l.occupation : null;
  await c.db.prepare('INSERT INTO logements (id, batiment_id, organisation_id, publie, occupation, donnees, maj_par) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, b.id, org, l.publie ? 1 : 0, occ, JSON.stringify({ ...donnees, occupation: occ }), c.qui.id).run();
  await journal(c, 'logement_cree', 'logement', id, donnees.porte || '');
  return json({ id }, 201);
});
route('PUT', '/logements/:id', async (c) => {
  exiger(c, 'pro', 'admin');
  const x = await ligneL(c, c.params.id);
  if (!x) erreur(404, 'Logement introuvable.');
  const b = await ligneB(c, x.batiment_id);
  if (!droitsLogement(c.qui, x, b).modifier) erreur(403, 'Ce logement ne vous appartient pas.');
  const l = await lireJson(c.req);
  const donnees = nettoyer(l);
  await controlerFichiers(c, JSON.parse(x.donnees), donnees);
  // changement de bâtiment : il faut aussi avoir la main sur le bâtiment d'arrivée
  let bat = x.batiment_id;
  if (l.batimentId && l.batimentId !== x.batiment_id) {
    const nb = await ligneB(c, l.batimentId);
    if (!nb || !droitsBatiment(c.qui, nb).ajouterLogement) erreur(403, 'Bâtiment d’arrivée non autorisé.');
    bat = nb.id;
  }
  const org = estAdmin(c.qui) && 'organisationLogement' in l ? await orgValide(c, l.organisationLogement) : x.organisation_id;
  const occ = ['disponible', 'occupe'].includes(l.occupation) ? l.occupation : null;
  await c.db.prepare('UPDATE logements SET batiment_id = ?, organisation_id = ?, publie = ?, occupation = ?, donnees = ?, maj_le = ?, maj_par = ? WHERE id = ?')
    .bind(bat, org, l.publie ? 1 : 0, occ, JSON.stringify({ ...donnees, occupation: occ }), dateSql(), c.qui.id, x.id).run();
  const det = [];
  if (!!x.publie !== !!l.publie) det.push(l.publie ? 'publié' : 'repassé en brouillon');
  if (x.occupation !== occ) det.push(`occupation : ${x.occupation || 'non renseignée'} → ${occ || 'non renseignée'}`);
  await journal(c, 'logement_modifie', 'logement', x.id, det.join(' ; ') || null);
  return json({ id: x.id });
});
route('DELETE', '/logements/:id', async (c) => {
  exiger(c, 'pro', 'admin');
  const x = await ligneL(c, c.params.id);
  if (!x) erreur(404, 'Logement introuvable.');
  const b = await ligneB(c, x.batiment_id);
  if (!droitsLogement(c.qui, x, b).supprimer) erreur(403, 'Ce logement ne vous appartient pas.');
  await c.db.prepare('UPDATE logements SET supprime_le = ?, supprime_par = ? WHERE id = ?').bind(dateSql(), c.qui.id, x.id).run();
  await journal(c, 'logement_supprime', 'logement', x.id, JSON.parse(x.donnees).porte || '');
  return json({ ok: true });
});

// ---------------------------------------------------------------- corbeille (30 jours)
const JOURS_CORBEILLE = 30;
async function purgerCorbeille(c) {
  const limite = dateSql(-JOURS_CORBEILLE * 86400);
  const vieux = await c.db.batch([
    c.db.prepare('SELECT id, donnees FROM logements WHERE supprime_le IS NOT NULL AND supprime_le < ?').bind(limite),
    c.db.prepare('SELECT id, donnees FROM batiments WHERE supprime_le IS NOT NULL AND supprime_le < ?').bind(limite),
  ]);
  for (const [i, t] of [[0, 'logements'], [1, 'batiments']]) for (const r of vieux[i].results) await effacer(c, t, r.id);
}
async function effacer(c, table, id) {
  const ids = table === 'batiments' ? (await c.db.prepare('SELECT id, donnees FROM logements WHERE batiment_id = ?').bind(id).all()).results : [];
  const lignes = [...ids, await c.db.prepare(`SELECT id, donnees FROM ${table} WHERE id = ?`).bind(id).first()].filter(Boolean);
  const refs = new Set();
  for (const r of lignes) for (const f of referencesFichiers(JSON.parse(r.donnees))) refs.add(f);
  await c.db.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(id).run();
  // fichiers qui ne servent plus à aucune fiche
  for (const f of refs) {
    const encore = await c.db.prepare('SELECT 1 FROM logements WHERE donnees LIKE ? UNION SELECT 1 FROM batiments WHERE donnees LIKE ? LIMIT 1').bind(`%"f:${f}"%`, `%"f:${f}"%`).first();
    if (encore) continue;
    const x = await c.db.prepare('SELECT cle FROM fichiers WHERE id = ?').bind(f).first();
    if (x) { await c.env.FICHIERS.delete(x.cle); await c.db.prepare('DELETE FROM fichiers WHERE id = ?').bind(f).run(); }
  }
}
route('GET', '/corbeille', async (c) => {
  exiger(c, 'pro', 'admin');
  await purgerCorbeille(c);
  const { bs, ls, orgs } = await chargerTout(c, { corbeille: true });
  const tousB = new Map((await c.db.prepare('SELECT * FROM batiments').all()).results.map((b) => [b.id, b]));
  const out = [];
  for (const b of bs) if (droitsBatiment(c.qui, b).complet) out.push({ type: 'batiment', id: b.id, titre: JSON.parse(b.donnees).nom || JSON.parse(b.donnees).adresse?.label || b.id, supprimeLe: b.supprime_le, organisation: orgs.get(b.organisation_id)?.nom || '' });
  for (const l of ls) {
    const b = tousB.get(l.batiment_id);
    if (!l.supprime_le || !b || b.supprime_le || !droitsLogement(c.qui, l, b).complet) continue;
    const d = JSON.parse(l.donnees), db = JSON.parse(b.donnees);
    out.push({ type: 'logement', id: l.id, titre: `${d.porte ? `Logement ${d.porte}` : 'Logement'} · ${db.nom || db.adresse?.label || ''}`, supprimeLe: l.supprime_le, organisation: orgs.get(l.organisation_id || b.organisation_id)?.nom || '' });
  }
  out.sort((a, b) => (a.supprimeLe < b.supprimeLe ? 1 : -1));
  return json({ elements: out, jours: JOURS_CORBEILLE });
});
async function elementCorbeille(c) {
  exiger(c, 'pro', 'admin');
  const { type, id } = c.params;
  if (!['batiment', 'logement'].includes(type)) erreur(404, 'Type inconnu.');
  const x = await c.db.prepare(`SELECT * FROM ${type}s WHERE id = ? AND supprime_le IS NOT NULL`).bind(id).first();
  if (!x) erreur(404, 'Élément introuvable dans la corbeille.');
  const ok = type === 'batiment' ? droitsBatiment(c.qui, x).complet : droitsLogement(c.qui, x, await c.db.prepare('SELECT * FROM batiments WHERE id = ?').bind(x.batiment_id).first()).complet;
  if (!ok) erreur(403, 'Accès refusé.');
  return { type, x };
}
route('POST', '/corbeille/:type/:id/restaurer', async (c) => {
  const { type, x } = await elementCorbeille(c);
  await c.db.prepare(`UPDATE ${type}s SET supprime_le = NULL, supprime_par = NULL WHERE id = ?`).bind(x.id).run();
  await journal(c, `${type}_restaure`, type, x.id);
  return json({ ok: true });
});
route('DELETE', '/corbeille/:type/:id', async (c) => {
  const { type, x } = await elementCorbeille(c);
  await effacer(c, `${type}s`, x.id);
  await journal(c, `${type}_efface`, type, x.id);
  return json({ ok: true });
});

// ---------------------------------------------------------------- fichiers (stockage privé : Workers KV)
const LIMITES = { photo: 15, scan: 24, apercu: 5, document: 24 }; // Mo (Workers KV : 25 Mo au plus par valeur)
const TYPES_OK = {
  photo: /^image\/(jpeg|png|webp|gif|svg\+xml|heic|heif)$/,
  apercu: /^image\/(jpeg|png|webp)$/,
  scan: /^(model\/gltf-binary|model\/gltf\+json|application\/octet-stream|application\/x-step|application\/ifc)$/,
  document: /^(application\/pdf|image\/.+|text\/plain|application\/(msword|vnd\.openxmlformats-officedocument\..+|vnd\.ms-excel|zip|octet-stream))$/,
};
route('POST', '/fichiers', async (c) => {
  exiger(c, 'pro', 'admin');
  const fd = await c.req.formData().catch(() => erreur(400, 'Envoi illisible.'));
  const f = fd.get('fichier');
  const nature = String(fd.get('nature') || '');
  if (!f || typeof f === 'string') erreur(400, 'Aucun fichier.');
  if (!LIMITES[nature]) erreur(400, 'Nature de fichier inconnue.');
  if (f.size > LIMITES[nature] * 1024 * 1024) erreur(413, `Fichier trop lourd (${LIMITES[nature]} Mo au plus pour ce type).`);
  let mime = f.type || 'application/octet-stream';
  if (nature === 'scan' && /\.glb$/i.test(f.name)) mime = 'model/gltf-binary';
  if (!TYPES_OK[nature].test(mime)) erreur(415, 'Type de fichier non accepté.');
  const contenu = await f.arrayBuffer();
  // un GLB commence par « glTF », version 2, et annonce sa longueur : on vérifie qu'il est arrivé entier
  if (nature === 'scan' && mime === 'model/gltf-binary') {
    const v = new DataView(contenu);
    if (contenu.byteLength < 12 || v.getUint32(0, true) !== 0x46546c67 || v.getUint32(4, true) !== 2 || v.getUint32(8, true) !== contenu.byteLength) {
      erreur(400, 'Fichier GLB incomplet ou endommagé pendant l’envoi.');
    }
  }
  const id = nouvelId('f');
  const nom = texte(fd.get('nom') || f.name || 'fichier', 120);
  const cle = `u/${c.qui.orgId || c.qui.id}/${id}-${nom.replace(/[^a-z0-9._-]+/gi, '_')}`;
  await c.env.FICHIERS.put(cle, contenu, { metadata: { type: mime } });
  await c.db.prepare('INSERT INTO fichiers (id, cle, nom, type_mime, taille, nature, cree_par) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, cle, nom, mime, f.size, nature, c.qui.id).run();
  await journal(c, 'fichier_ajoute', 'fichier', id, `${nature} · ${nom}`);
  return json({ id, src: `f:${id}`, nom, taille: f.size, type: mime }, 201);
});

/** Fiches (non supprimées) qui utilisent un fichier, avec les droits du demandeur sur chacune. */
async function usagesFichier(c, id) {
  const motif = `%"f:${id}"%`;
  const ls = (await c.db.prepare('SELECT * FROM logements WHERE supprime_le IS NULL AND donnees LIKE ?').bind(motif).all()).results;
  const bs = (await c.db.prepare('SELECT * FROM batiments WHERE supprime_le IS NULL AND donnees LIKE ?').bind(motif).all()).results;
  const out = [];
  for (const l of ls) { const b = await ligneB(c, l.batiment_id); if (b) out.push({ type: 'logement', d: droitsLogement(c.qui, l, b) }); }
  for (const b of bs) {
    const d = droitsBatiment(c.qui, b);
    let voir = d.complet;
    if (!voir) for (const l of (await c.db.prepare('SELECT * FROM logements WHERE batiment_id = ? AND supprime_le IS NULL').bind(b.id).all()).results) if (droitsLogement(c.qui, l, b).voir) { voir = true; break; }
    out.push({ type: 'batiment', d: { ...d, voir } });
  }
  return out;
}
const signerScan = (c, fid, exp, uid) => hmac(c.env.SECRET || 'secret-de-developpement', `${fid}.${exp}.${uid}`);

route('GET', '/fichiers/:id', async (c) => {
  const f = await c.db.prepare('SELECT * FROM fichiers WHERE id = ?').bind(c.params.id).first();
  if (!f) erreur(404, 'Fichier introuvable.');
  let ok = estAdmin(c.qui) || (c.qui.id && f.cree_par === c.qui.id);
  if (!ok) {
    const us = await usagesFichier(c, f.id);
    if (f.nature === 'photo' || f.nature === 'apercu') ok = us.some((u) => u.d.voir);
    else if (f.nature === 'document') ok = us.some((u) => u.d.complet);
    else if (f.nature === 'scan') {
      if (us.some((u) => u.d.complet)) ok = true;
      else if (c.qui.id && us.some((u) => u.d.voir)) {
        // lien temporaire signé pour ce compte, et chargé par la visionneuse (pas ouvert directement dans un onglet)
        const exp = +c.url.searchParams.get('exp') || 0;
        const valide = exp > Date.now() / 1000 && egal(c.url.searchParams.get('sig'), await signerScan(c, f.id, exp, c.qui.id));
        ok = valide && c.req.headers.get('sec-fetch-mode') !== 'navigate';
      }
    }
  }
  if (!ok) erreur(c.qui.id ? 403 : 401, 'Accès au fichier refusé.');
  const corps = await c.env.FICHIERS.get(f.cle, { type: 'stream' });
  if (!corps) erreur(404, 'Fichier absent du stockage.');
  const telechargement = c.url.searchParams.get('telecharger') === '1' && f.nature === 'document';
  return new Response(corps, {
    headers: {
      'content-type': f.type_mime || 'application/octet-stream',
      'cache-control': f.nature === 'scan' ? 'private, no-store' : 'private, max-age=600',
      'content-disposition': `${telechargement ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.nom || f.id)}`,
      'x-content-type-options': 'nosniff',
      // un SVG ou un PDF ouvert directement ne peut exécuter aucun script dans le site
      'content-security-policy': "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'",
      'cross-origin-resource-policy': 'same-origin',
    },
  });
});

route('GET', '/logements/:id/scan', async (c) => {
  exiger(c);
  const l = await ligneL(c, c.params.id);
  const b = l && (await ligneB(c, l.batiment_id));
  if (!l || !b) erreur(404, 'Logement introuvable.');
  const d = droitsLogement(c.qui, l, b);
  if (!d.voir || d.scan === 'apercu') erreur(403, 'Scan non consultable.');
  const id = (JSON.parse(l.donnees).scan?.src || '').replace(/^f:/, '');
  if (!id) erreur(404, 'Aucun scan pour ce logement.');
  const exp = Math.floor(Date.now() / 1000) + 600; // valable 10 minutes
  return json({ url: `/api/fichiers/${id}?exp=${exp}&sig=${await signerScan(c, id, exp, c.qui.id)}`, filigrane: d.complet ? '' : c.qui.email });
});

// ---------------------------------------------------------------- favoris
route('POST', '/favoris/:id', async (c) => {
  exiger(c);
  const l = await ligneL(c, c.params.id);
  const b = l && (await ligneB(c, l.batiment_id));
  if (!l || !b || !droitsLogement(c.qui, l, b).voir) erreur(404, 'Logement introuvable.');
  await c.db.prepare('INSERT OR IGNORE INTO favoris (utilisateur_id, logement_id) VALUES (?, ?)').bind(c.qui.id, l.id).run();
  return json({ ok: true });
});
route('DELETE', '/favoris/:id', async (c) => {
  exiger(c);
  await c.db.prepare('DELETE FROM favoris WHERE utilisateur_id = ? AND logement_id = ?').bind(c.qui.id, c.params.id).run();
  return json({ ok: true });
});

// ---------------------------------------------------------------- demandes de rôle entreprise / propriétaire
route('POST', '/demandes', async (c) => {
  exiger(c, 'utilisateur');
  const b = await lireJson(c.req);
  if (!['entreprise', 'proprietaire'].includes(b.type)) erreur(400, 'Type de compte inconnu.');
  const nom = texte(b.nom, 120);
  if (!nom) erreur(400, 'Nom obligatoire.');
  if (await c.db.prepare("SELECT 1 FROM demandes WHERE utilisateur_id = ? AND statut = 'en_attente'").bind(c.qui.id).first()) erreur(409, 'Une demande est déjà en attente.');
  const id = nouvelId('d');
  await c.db.prepare('INSERT INTO demandes (id, utilisateur_id, type, nom, siret, message) VALUES (?, ?, ?, ?, ?, ?)').bind(id, c.qui.id, b.type, nom, texte(b.siret, 20), texte(b.message, 1000)).run();
  await journal(c, 'demande_role', 'demande', id, `${b.type} · ${nom}`);
  return json({ moi: await moi(c) }, 201);
});

// ---------------------------------------------------------------- équipe (membres d'une entreprise / d'un propriétaire)
route('GET', '/equipe', async (c) => {
  exiger(c, 'pro');
  const org = await c.db.prepare('SELECT * FROM organisations WHERE id = ?').bind(c.qui.orgId).first();
  const m = await c.db.prepare('SELECT id, email, nom, connecte_le FROM utilisateurs WHERE organisation_id = ? AND role = ? ORDER BY nom, email').bind(c.qui.orgId, 'pro').all();
  return json({ organisation: org, membres: m.results });
});
route('POST', '/equipe/liens', async (c) => {
  exiger(c, 'pro');
  if ((await typeOrg(c, c.qui.orgId)) === 'proprietaire') erreur(403, 'Un propriétaire particulier n’a pas d’équipe.');
  return json(await creerLien(c, 'membre', { organisationId: c.qui.orgId }), 201);
});
route('DELETE', '/equipe/membres/:id', async (c) => {
  exiger(c, 'pro');
  const u = await c.db.prepare('SELECT * FROM utilisateurs WHERE id = ? AND organisation_id = ?').bind(c.params.id, c.qui.orgId).first();
  if (!u) erreur(404, 'Membre introuvable.');
  await c.db.prepare("UPDATE utilisateurs SET role = 'utilisateur', organisation_id = NULL WHERE id = ?").bind(u.id).run();
  await c.db.prepare('DELETE FROM sessions WHERE utilisateur_id = ?').bind(u.id).run();
  await journal(c, 'membre_retire', 'utilisateur', u.id);
  return json({ ok: true });
});

// ---------------------------------------------------------------- clés d'accès personnelles (extension SketchUp)
route('GET', '/cles', async (c) => {
  exiger(c, 'pro', 'admin');
  const r = await c.db.prepare('SELECT id, nom, prefixe, cree_le, utilisee_le FROM cles_api WHERE utilisateur_id = ? AND revoquee_le IS NULL ORDER BY cree_le DESC').bind(c.qui.id).all();
  return json({ cles: r.results });
});
route('POST', '/cles', async (c) => {
  exiger(c, 'pro', 'admin');
  if (c.qui.via === 'cle') erreur(403, 'Une clé ne peut pas créer d’autre clé.');
  const b = await lireJson(c.req);
  const prefixe = aleatoire(6).replace(/[-_]/g, 'x').slice(0, 8);
  const cle = `oc3_${prefixe}_${aleatoire(24)}`;
  const id = nouvelId('k');
  await c.db.prepare('INSERT INTO cles_api (id, utilisateur_id, nom, empreinte, prefixe) VALUES (?, ?, ?, ?, ?)').bind(id, c.qui.id, texte(b.nom, 60) || 'Extension SketchUp', await sha256(cle), prefixe).run();
  await journal(c, 'cle_creee', 'cle', id);
  return json({ id, cle }, 201);
});
route('DELETE', '/cles/:id', async (c) => {
  exiger(c, 'pro', 'admin');
  await c.db.prepare('UPDATE cles_api SET revoquee_le = ? WHERE id = ? AND utilisateur_id = ?').bind(dateSql(), c.params.id, c.qui.id).run();
  await journal(c, 'cle_revoquee', 'cle', c.params.id);
  return json({ ok: true });
});

// ---------------------------------------------------------------- administration
const exigerAdmin = (c) => { exiger(c, 'admin'); if (c.qui.via === 'cle') erreur(403, 'Administration impossible avec une clé d’accès.'); };

route('GET', '/admin/utilisateurs', async (c) => {
  exigerAdmin(c);
  const r = await c.db.prepare(`SELECT u.id, u.email, u.nom, u.role, u.organisation_id, o.nom AS organisation, u.super_admin, u.totp_actif, u.desactive, u.cree_le, u.connecte_le
    FROM utilisateurs u LEFT JOIN organisations o ON o.id = u.organisation_id ORDER BY u.cree_le DESC`).all();
  const orgs = await c.db.prepare('SELECT o.*, (SELECT count(*) FROM utilisateurs WHERE organisation_id = o.id) membres FROM organisations o ORDER BY nom').all();
  return json({ utilisateurs: r.results, organisations: orgs.results });
});
route('PATCH', '/admin/utilisateurs/:id', async (c) => {
  exigerAdmin(c);
  const u = await c.db.prepare('SELECT * FROM utilisateurs WHERE id = ?').bind(c.params.id).first();
  if (!u) erreur(404, 'Compte introuvable.');
  if (u.super_admin && u.id !== c.qui.id) erreur(403, 'Le compte de l’admin d’origine ne peut pas être modifié.');
  if (u.role === 'admin' && !c.qui.superAdmin && u.id !== c.qui.id) erreur(403, 'Seul l’admin d’origine peut modifier un autre admin.');
  const b = await lireJson(c.req);
  let role = u.role, org = u.organisation_id, desactive = u.desactive;
  if ('role' in b) {
    if (!['utilisateur', 'pro', 'admin'].includes(b.role)) erreur(400, 'Rôle inconnu.');
    if (b.role === 'admin' && !c.qui.superAdmin) erreur(403, 'Seul l’admin d’origine peut nommer un admin.');
    if (u.super_admin && b.role !== 'admin') erreur(403, 'L’admin d’origine reste admin.');
    role = b.role;
  }
  if (b.proprietaire === true) {
    // propriétaire particulier : pas d'organisation à choisir ; sa fiche personnelle (invisible) porte ses biens
    if (role !== 'pro') erreur(400, 'Un propriétaire particulier a le rôle entreprise / propriétaire.');
    org = await fichePersonnelle(c, u);
  } else if ('organisationId' in b) {
    org = await orgValide(c, b.organisationId);
    if (org && (await typeOrg(c, org)) === 'proprietaire' && org !== u.organisation_id) erreur(400, 'On ne rejoint pas la fiche d’un propriétaire particulier : choisir une entreprise.');
  }
  if (role === 'pro' && !org) erreur(400, 'Un compte entreprise doit être rattaché à une entreprise.');
  if (role === 'utilisateur') org = null; // un admin peut aussi appartenir à une entreprise (facultatif)
  if ('desactive' in b) { if (u.super_admin) erreur(403, 'L’admin d’origine ne peut pas être désactivé.'); desactive = b.desactive ? 1 : 0; }
  await c.db.prepare('UPDATE utilisateurs SET role = ?, organisation_id = ?, desactive = ? WHERE id = ?').bind(role, org, desactive, u.id).run();
  if (desactive || role !== u.role) await c.db.prepare('DELETE FROM sessions WHERE utilisateur_id = ?').bind(u.id).run();
  await journal(c, 'compte_modifie', 'utilisateur', u.id, { role: `${u.role} → ${role}`, organisation: `${u.organisation_id || '-'} → ${org || '-'}`, desactive: !!desactive });
  return json({ ok: true });
});
route('POST', '/admin/liens', async (c) => {
  exigerAdmin(c);
  const b = await lireJson(c.req);
  if (b.type === 'admin') {
    if (!c.qui.superAdmin) erreur(403, 'Seul l’admin d’origine peut inviter un admin.');
    return json(await creerLien(c, 'admin'), 201);
  }
  if (b.type === 'reinitialisation') {
    const u = await c.db.prepare('SELECT * FROM utilisateurs WHERE id = ?').bind(b.utilisateurId).first();
    if (!u) erreur(404, 'Compte introuvable.');
    if (u.role === 'admin' && !c.qui.superAdmin && u.id !== c.qui.id) erreur(403, 'Seul l’admin d’origine peut réinitialiser un admin.');
    return json(await creerLien(c, 'reinitialisation', { utilisateurId: u.id, heures: 24 }), 201);
  }
  if (b.type === 'membre') {
    const org = await orgValide(c, b.organisationId);
    if ((await typeOrg(c, org)) === 'proprietaire') erreur(400, 'Invitation possible seulement pour une entreprise.');
    return json(await creerLien(c, 'membre', { organisationId: org }), 201);
  }
  erreur(400, 'Type de lien inconnu.');
});
route('POST', '/admin/organisations', async (c) => {
  exigerAdmin(c);
  const b = await lireJson(c.req);
  if (!['entreprise', 'proprietaire'].includes(b.type) || !texte(b.nom)) erreur(400, 'Nom et type obligatoires.');
  const id = nouvelId('o');
  await c.db.prepare('INSERT INTO organisations (id, nom, type, siret) VALUES (?, ?, ?, ?)').bind(id, texte(b.nom, 120), b.type, texte(b.siret, 20) || null).run();
  await journal(c, 'organisation_creee', 'organisation', id, texte(b.nom, 120));
  return json({ id }, 201);
});
route('PATCH', '/admin/organisations/:id', async (c) => {
  exigerAdmin(c);
  const o = await c.db.prepare('SELECT * FROM organisations WHERE id = ?').bind(c.params.id).first();
  if (!o) erreur(404, 'Organisation introuvable.');
  const b = await lireJson(c.req);
  const nom = 'nom' in b ? texte(b.nom, 120) : o.nom;
  const type = 'type' in b ? b.type : o.type;
  const siret = 'siret' in b ? texte(b.siret, 20) || null : o.siret;
  if (!nom) erreur(400, 'Nom obligatoire.');
  if (!['entreprise', 'proprietaire'].includes(type)) erreur(400, 'Type inconnu.');
  await c.db.prepare('UPDATE organisations SET nom = ?, type = ?, siret = ? WHERE id = ?').bind(nom, type, siret, o.id).run();
  await journal(c, 'organisation_modifiee', 'organisation', o.id, o.nom !== nom ? `${o.nom} → ${nom}` : nom);
  return json({ ok: true });
});
/** Suppression définitive : biens transférés à une autre organisation (ou sans propriétaire), membres repassés utilisateurs. */
route('DELETE', '/admin/organisations/:id', async (c) => {
  exigerAdmin(c);
  const o = await c.db.prepare('SELECT * FROM organisations WHERE id = ?').bind(c.params.id).first();
  if (!o) erreur(404, 'Organisation introuvable.');
  const transfert = c.url.searchParams.get('transfert') || null;
  if (transfert === o.id) erreur(400, 'Choisir une autre organisation pour le transfert.');
  if (transfert) await orgValide(c, transfert);
  const n = await c.db.prepare(`SELECT (SELECT count(*) FROM batiments WHERE organisation_id = ?1) b, (SELECT count(*) FROM logements WHERE organisation_id = ?1) l,
    (SELECT count(*) FROM utilisateurs WHERE organisation_id = ?1) m`).bind(o.id).first();
  await c.db.batch([
    c.db.prepare('UPDATE batiments SET organisation_id = ? WHERE organisation_id = ?').bind(transfert, o.id),
    c.db.prepare('UPDATE logements SET organisation_id = ? WHERE organisation_id = ?').bind(transfert, o.id),
    c.db.prepare("DELETE FROM sessions WHERE utilisateur_id IN (SELECT id FROM utilisateurs WHERE organisation_id = ? AND role = 'pro')").bind(o.id),
    c.db.prepare("UPDATE utilisateurs SET role = CASE WHEN role = 'pro' THEN 'utilisateur' ELSE role END, organisation_id = NULL WHERE organisation_id = ?").bind(o.id),
    c.db.prepare('DELETE FROM liens WHERE organisation_id = ?').bind(o.id),
    c.db.prepare('DELETE FROM organisations WHERE id = ?').bind(o.id),
  ]);
  await journal(c, 'organisation_supprimee', 'organisation', o.id, `${o.nom} · ${n.b} bâtiment(s) et ${n.l} logement(s) ${transfert ? `transférés à ${transfert}` : 'sans propriétaire'} · ${n.m} membre(s) détaché(s)`);
  return json({ ok: true, ...n });
});
route('GET', '/admin/demandes', async (c) => {
  exigerAdmin(c);
  const r = await c.db.prepare(`SELECT d.*, u.email, u.nom AS nom_compte FROM demandes d JOIN utilisateurs u ON u.id = d.utilisateur_id ORDER BY d.statut = 'en_attente' DESC, d.cree_le DESC LIMIT 200`).all();
  return json({ demandes: r.results });
});
route('POST', '/admin/demandes/:id', async (c) => {
  exigerAdmin(c);
  const d = await c.db.prepare("SELECT * FROM demandes WHERE id = ? AND statut = 'en_attente'").bind(c.params.id).first();
  if (!d) erreur(404, 'Demande introuvable ou déjà traitée.');
  const b = await lireJson(c.req);
  if (b.decision === 'accepter') {
    // propriétaire : toujours sa propre fiche ; entreprise : nouvelle ou existante
    let org = d.type === 'entreprise' && b.organisationId ? await orgValide(c, b.organisationId) : null;
    if (org && (await typeOrg(c, org)) !== 'entreprise') erreur(400, 'Choisir une entreprise.');
    if (!org) {
      org = nouvelId('o');
      await c.db.prepare('INSERT INTO organisations (id, nom, type, siret) VALUES (?, ?, ?, ?)').bind(org, d.nom, d.type, d.siret || null).run();
    }
    await c.db.prepare("UPDATE utilisateurs SET role = 'pro', organisation_id = ? WHERE id = ? AND role = 'utilisateur'").bind(org, d.utilisateur_id).run();
    await c.db.prepare('DELETE FROM sessions WHERE utilisateur_id = ?').bind(d.utilisateur_id).run(); // reconnexion pour prendre le nouveau rôle
  } else if (b.decision !== 'refuser') erreur(400, 'Décision inconnue.');
  await c.db.prepare('UPDATE demandes SET statut = ?, traite_par = ?, traite_le = ? WHERE id = ?').bind(b.decision === 'accepter' ? 'acceptee' : 'refusee', c.qui.id, dateSql(), d.id).run();
  await journal(c, b.decision === 'accepter' ? 'demande_acceptee' : 'demande_refusee', 'demande', d.id, `${d.type} · ${d.nom}`);
  return json({ ok: true });
});
route('GET', '/admin/journal', async (c) => {
  exigerAdmin(c);
  const avant = +c.url.searchParams.get('avant') || 1e12;
  const r = await c.db.prepare('SELECT * FROM journal WHERE id < ? ORDER BY id DESC LIMIT 200').bind(avant).all();
  return json({ entrees: r.results });
});
