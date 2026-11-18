// Ancienne adresse publique des données (data/exemples.json) : retirée. Les données passent par /api/donnees.
export const onRequest = () => new Response('Données retirées.', { status: 410, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
