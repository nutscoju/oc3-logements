// Anciennes adresses publiques de la version sans comptes (photos, scans, plans) : retirées.
// Cette route passe avant le cache de Cloudflare, qui gardait encore les anciens fichiers.
// Les fichiers sont désormais servis par /api/fichiers/<id>, selon les droits du demandeur.
export const onRequest = () => new Response('Fichier retiré.', { status: 410, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
