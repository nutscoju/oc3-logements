// Appels à l'API du site (/api/…). L'en-tête X-OC3 accompagne chaque requête (protection contre les requêtes d'autres sites).
export class ErreurApi extends Error {
  constructor(statut, message) { super(message); this.statut = statut; }
}

export async function api(methode, chemin, corps) {
  const opts = { method: methode, headers: { 'x-oc3': '1' }, credentials: 'same-origin' };
  if (corps instanceof FormData) opts.body = corps;
  else if (corps !== undefined) { opts.body = JSON.stringify(corps); opts.headers['content-type'] = 'application/json'; }
  let r;
  try { r = await fetch(`/api${chemin}`, opts); } catch { throw new ErreurApi(0, 'Serveur injoignable : vérifier la connexion.'); }
  let d = null;
  try { d = await r.json(); } catch { /* réponse vide */ }
  if (!r.ok) throw new ErreurApi(r.status, d?.erreur || `Erreur ${r.status}`);
  return d;
}
