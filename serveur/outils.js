// Outils du serveur : réponses JSON, erreurs, aléa, empreintes, mots de passe, double authentification (TOTP), cookies, dates.
// Tout repose sur l'API Web Crypto de Cloudflare Workers (aucune dépendance).

export class ErreurHttp extends Error {
  constructor(statut, message) { super(message); this.statut = statut; }
}
export const erreur = (statut, message) => { throw new ErreurHttp(statut, message); };

export function json(data, statut = 200, entetes = {}) {
  return new Response(JSON.stringify(data), {
    status: statut,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...entetes },
  });
}

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const aleatoire = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
export const nouvelId = (prefixe) => `${prefixe}-${hex(crypto.getRandomValues(new Uint8Array(6)))}`;

export async function sha256(txt) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(txt))); }

export async function hmac(secret, txt) {
  const cle = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', cle, enc.encode(txt)));
}

/** Comparaison à durée constante (évite de révéler par le temps de réponse où deux valeurs diffèrent). */
export function egal(a, b) {
  a = String(a ?? ''); b = String(b ?? '');
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

// ---------------------------------------------------------------- mots de passe (PBKDF2-SHA256, 100 000 itérations : maximum de Workers)
export async function hacherMdp(mdp, sel = aleatoire(16), iter = 100000) {
  const cle = await crypto.subtle.importKey('raw', enc.encode(mdp), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(sel), iterations: iter }, cle, 256);
  return { hash: b64url(bits), sel, iter };
}
export async function verifierMdp(mdp, u) {
  const { hash } = await hacherMdp(mdp, u.mdp_sel, u.mdp_iter);
  return egal(hash, u.mdp_hash);
}
export function controlerMdp(mdp) {
  if (typeof mdp !== 'string' || mdp.length < 10) erreur(400, 'Mot de passe trop court : 10 caractères minimum.');
  if (mdp.length > 200) erreur(400, 'Mot de passe trop long.');
}

// ---------------------------------------------------------------- double authentification (RFC 6238 : code à 6 chiffres toutes les 30 s)
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(octets) {
  let bits = 0, val = 0, out = '';
  for (const o of octets) { val = (val << 8) | o; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function deBase32(txt) {
  const out = [];
  let bits = 0, val = 0;
  for (const c of txt.replace(/=+$/, '').toUpperCase()) {
    const i = B32.indexOf(c);
    if (i < 0) continue;
    val = (val << 5) | i; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}
async function codeTotp(secret, pas) {
  const cle = await crypto.subtle.importKey('raw', deBase32(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new ArrayBuffer(8);
  new DataView(msg).setUint32(4, pas);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', cle, msg));
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, '0');
}
export const nouveauSecretTotp = () => base32(crypto.getRandomValues(new Uint8Array(20)));
export async function verifierTotp(secret, code) {
  code = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code) || !secret) return false;
  const pas = Math.floor(Date.now() / 30000);
  for (const d of [0, -1, 1]) if (egal(await codeTotp(secret, pas + d), code)) return true; // tolérance d'un pas (horloge du téléphone)
  return false;
}

// ---------------------------------------------------------------- cookies et dates
export function lireCookie(req, nom) {
  const c = req.headers.get('cookie') || '';
  for (const p of c.split(/;\s*/)) { const i = p.indexOf('='); if (i > 0 && p.slice(0, i) === nom) return decodeURIComponent(p.slice(i + 1)); }
  return null;
}
export const COOKIE = 'oc3_session';
export const DUREE_SESSION = 30 * 24 * 3600; // 30 jours
export const cookieSession = (jeton, maxAge = DUREE_SESSION) => `${COOKIE}=${jeton}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

/** Date au format SQLite (« 2026-11-18 14:05:00 »), décalée de n secondes. */
export const dateSql = (decalage = 0) => new Date(Date.now() + decalage * 1000).toISOString().replace('T', ' ').slice(0, 19);

export const emailValide = (e) => typeof e === 'string' && e.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
export const texte = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export async function lireJson(req, max = 400000) {
  const t = await req.text();
  if (t.length > max) erreur(413, 'Données trop volumineuses.');
  try { return t ? JSON.parse(t) : {}; } catch { erreur(400, 'Données illisibles.'); }
}
