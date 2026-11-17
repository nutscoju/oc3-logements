# OC³ Logements — notes de la maquette (phase 1)

Nom du projet : **OC³ Logements** (« cube » : relevés 3D), appelé « Carte PMR » dans le cahier des charges.

## Lancer en local

```bash
python tools/serve.py
```
Puis ouvrir http://localhost:8788. Le serveur force les bons types MIME : sous Windows, `python -m http.server`
peut servir les `.js` en `text/plain`, ce qui bloque les modules. Autre option : `npx wrangler pages dev site`.

Ouvrir `index.html` directement par double-clic **ne marche pas** : le navigateur bloque `fetch()` et les modules en `file://`.

## Déployer sur Cloudflare Pages (Wrangler)

```bash
npx wrangler login
npx wrangler pages project create oc3-logements --production-branch main
npx wrangler pages deploy
```
`wrangler.toml` indique déjà le dossier à publier (`site/`). Les déploiements suivants se font avec la dernière commande
seule. L'URL est du type `https://oc3-logements.pages.dev`. Si Cloudflare attribue une autre adresse (nom déjà pris),
la reporter dans `URL_SITE` (`site/js/rapport-def.js`) : c'est l'adresse des QR codes des rapports édités en local.

**En place depuis le 17/11/2026** : dépôt GitHub privé `oc3-logements` relié au projet Pages `oc3-logements`
(compte Cloudflare Gmail de Corentin). Adresse : **https://oc3-logements.pages.dev**. Chaque push sur `main` redéploie
le site (≈ 30 s). Pages retire l'extension `.html` : `rapport.html?…` est redirigé vers `/rapport?…` (paramètres
conservés, rien à changer).

### Variante : dépôt Git privé relié à Cloudflare (déploiement à chaque push)
1. Pousser le dossier sur un dépôt **privé** (GitHub ou GitLab). Le `.gitignore` exclut déjà le scan brut
   (214 Mo, au-delà de la limite de 100 Mo de GitHub), `tools/node_modules/` et `exports/`.
2. Cloudflare → Workers & Pages → Créer → Pages → **Importer un dépôt Git** → autoriser l'application Cloudflare
   sur ce dépôt privé.
3. Nom du projet : `oc3-logements` (adresse des QR codes). Préréglage : aucun. Commande de build : **vide**.
   Dossier de sortie : **`site`**.
4. Chaque push sur `main` met le site à jour ; les autres branches donnent une adresse d'aperçu.

⚠ Choisir Git **ou** Wrangler avant de créer le projet : un projet Pages créé par envoi direct (Wrangler) ne peut pas
être relié à Git ensuite (il faut recréer le projet). Un dépôt privé ne protège pas le site : l'adresse `pages.dev`
reste publique tant que Cloudflare Access n'est pas activé.

⚠ **Le site est public dès qu'il est déployé.** Il contient un vrai scan (logement A01, voir plus bas). Pour le
partager à l'équipe seulement : tableau de bord Cloudflare → Zero Trust → Access → Applications → « Self-hosted »
sur `oc3-logements.pages.dev` (et `*.oc3-logements.pages.dev` pour les aperçus), règle « e-mails autorisés » (gratuit jusqu'à
50 personnes). Les en-têtes (`site/_headers`) demandent déjà aux moteurs de recherche de ne pas indexer.

Décision du 17/11/2026 (Corentin) : le vrai scan **reste** dans la version déployée de la maquette.

## Arborescence

```
site/                    ← seul dossier publié
  index.html, favicon.svg, _headers
  css/app.css
  js/main.js             état, routage (#/b/<id>, #/l/<id>, …), vues carte/liste, panneau
  js/store.js            couche de données (seul fichier à remplacer en phase 2)
  js/map.js              MapLibre : bâtiments 3D, marqueurs, volumes colorés, mini-carte du formulaire
  js/filters.js          filtres (barre latérale + grand panneau « Tous les filtres »)
  js/criteres.js         critères d'accessibilité (liste, format des données, règle de filtrage)
  js/acces.js            saisie (« + info ») et affichage des critères dans les fiches
  js/search.js           recherche du haut : bâtiments, logements, adresses
  js/list.js             tableau triable + export CSV
  js/fiche.js            fiches bâtiment / logement
  js/form.js             formulaires d'ajout / modification
  js/viewer3d.js         visionneuse three.js (GLB, Draco, meshopt), chargée à la demande
  js/geocode.js          Géoplateforme : autocomplétion, géocodage inverse
  js/model.js, js/ui.js  libellés, formats, icônes, pastilles, toasts, visionneuse photo
  js/export.js           fenêtre « Exporter un rapport PDF » (rubriques, mise en page, organisme)
  rapport.html           page d'impression du rapport (+ css/rapport.css, js/rapport.js, js/rapport-def.js)
  js/rendu3d.js          vues fixes d'un scan pour le rapport (ensemble + coupe à 2,20 m)
  data/exemples.json     6 bâtiments, 21 logements fictifs
  media/scans|photos|docs
tools/                   hors ligne, non publié
  serve.py               serveur local
  gen_glb.mjs            génère les modèles 3D d'exemple + plans SVG
  gen_illustrations.mjs  génère les illustrations qui remplacent les photos
  optimiser_scan.mjs     allège un export SketchUp pour le web (voir plus bas)
  exporter_rapports.mjs  génère les PDF de test dans exports/ (Chrome ou Edge installé)
exports/                 rapports PDF de test (non publiés)
phase2/schema.sql        brouillon du schéma D1
maquettes/               planches de choix (directions visuelles, logos) : référence, non publiées
scans-sources/           scans bruts (non publiés, non versionnés)
wrangler.toml            configuration Pages (+ liaisons D1/R2 commentées)
```

## Choix faits (et pourquoi)

| Sujet | Choix | Raison |
|---|---|---|
| Framework | Aucun : HTML + CSS + modules ES | Demandé (site statique) ; pas d'étape de build, déploiement immédiat. |
| Carte | MapLibre GL JS **5.6.2** + tuiles **OpenFreeMap** : style coloré `liberty` (façon « Maps ») en thème clair, `dark` en thème sombre | Gratuit, sans clé ; les tuiles OpenMapTiles ont `render_height` → bâtiments en 3D. Les bâtiments 3D et icônes d'origine du style sont masqués au profit des nôtres (même teinte que `liberty`). **Carte en français** : les styles affichent le nom anglais en priorité (`name_en`), remplacé à la volée par `name:fr` puis le nom local (`transformStyle`) ; crédits et boutons MapLibre traduits (`locale`). |
| Commerces et services | Couche à nous sur la couche `poi` des tuiles (OpenStreetMap), 5 catégories : Alimentation, Santé, Transports, Services, Restauration (pastille de couleur + pictogramme, bulle au clic). Section « Commerces et services » des filtres : interrupteur général + une case par catégorie (Restauration décochée par défaut), mémorisé dans le navigateur | Demandé par Corentin. Correspondance OSM → catégorie dans `js/model.js` (`POI_CATS`), facile à compléter. N'agit que sur la carte, pas sur la liste des logements. |
| À proximité (fiche bâtiment) | Lieux à moins de 500 m, 3 par catégorie, sans doublons (un arrêt de bus = plusieurs poteaux), distance à vol d'oiseau ; clic = centrer la carte et ouvrir la bulle | Lu dans les tuiles déjà chargées : aucune API supplémentaire. Si le secteur n'est pas chargé (vue liste), un lien « Afficher le secteur » le charge. Distance à pied réelle possible plus tard via le calcul d'itinéraire IGN. |
| Géocodage | `data.geopf.fr/geocodage/search` (Géoplateforme IGN, successeur de l'API Adresse) | Gratuit, sans clé, CORS ouvert, résultats biaisés vers le centre de la carte. |
| 3D | three.js **0.170.0** (import map, jsDelivr), chargé seulement à l'ouverture d'un scan | La page reste légère sur téléphone. |
| Marqueur | Anneau découpé selon la part de chaque statut, nombre de logements au centre | Validé par Corentin. Un immeuble mixte se lit d'un coup d'œil. |
| Volume 3D coloré | Le contour du bâtiment est retrouvé dans les tuiles (point dedans ou à moins de 15 m), puis extrudé **étage par étage**, chaque niveau coloré par le statut dominant de ses logements | Montre où sont les logements adaptés dans l'immeuble. Contour mis en cache (localStorage). |
| Couleurs de statut | Adapté vert · Travaux orange · Projet violet · Non adapté gris ardoise | Le bleu reste réservé aux actions (comme dans l'extension). Gris plutôt que rouge pour « non adapté » : ce n'est pas une alerte. |
| Statuts | Portés par le **logement** ; le bâtiment agrège | Conforme au modèle (un immeuble mélange les statuts). |
| Étages | `etage` = niveau le plus bas (RDC = 0, R-1 = -1) + `niveaux` (1, 2 duplex, 3 triplex) ; bâtiment : `etages` = R+n | Gère duplex/triplex ; mêmes libellés que l'extension (RDC, R+1…). |
| Nom et logo | **OC³ Logements**, logo « Étages » : immeuble en tranches isométriques, un niveau par couleur de statut (vert adapté, orange travaux, violet projet, bleu toiture). Nom en Manrope 800 (Google Fonts), le reste de l'interface en police système | Choisis par Corentin le 17/11/2026 parmi 4 pistes (`maquettes/logos.html`). Le logo reprend la vue 3D par étage de la carte. Fichier : `site/favicon.svg` (même dessin dans l'en-tête). |
| Mise en page | **Carte plein écran**, panneaux flottants (recherche, filtres repliables, liste, fiche) | Direction « D » choisie par Corentin le 17/11/2026 parmi 4 maquettes (`maquettes/directions.html`). Sur téléphone : filtres en feuille du bas, bascule Carte/Liste en bas, fiche plein écran. |
| Panneau fiche | Largeur réglable en glissant son bord gauche (340 px minimum, mémorisée), bouton Agrandir / Réduire ou double-clic sur le bord pour le grand format (toute la largeur à droite des filtres) | Demandé par Corentin pour voir les scans et les fiches en grand. Sur téléphone, la fiche est déjà en plein écran. |
| Ton des textes | **Neutre** (infinitif, tournures impersonnelles : « Saisir une adresse ») | Choisi par Corentin ; standard des logiciels professionnels. |
| Recherche du haut | Navigation, pas filtre : bâtiments, logements et adresses (Géoplateforme) ; une adresse inconnue affiche une épingle « Créer un bâtiment ici » (formulaire prérempli). Raccourci Ctrl+K ou « / » | Le filtre texte reste dans les filtres (« Mot-clé ») pour ne pas vider la carte pendant qu'on cherche une adresse. |
| Critères d'accessibilité | 10 catégories du document « claude OC3 » de Corentin (`js/criteres.js`). **Bâtiment** (saisi une fois) : accessibilité du bâtiment (équipements d'accès + équipements ajoutés à la main), entrée, parties communes, escalier, ascenseur. **Logement** : parking (privé), intérieur, escalier du logement, unité de vie (cuisine, chambre, salle de bain, WC, séjour), balcon. Chaque catégorie : Accessible / Non accessible / Non renseigné, puis sous-critères Oui / Non, et « + info » (textes libres, autant que nécessaire), y compris une rubrique « Remarques » par catégorie | Répartition et parking privé validés par Corentin. Lectures du PDF validées par Corentin le 17/11/2026 : « 1,50 cm » lu 1,50 m (cuisine), « Ressaut double < 2 cm » traité en Oui / Non, ascenseur affiché « norme à vérifier » en attendant la norme. Données : `acc` sur chaque bâtiment et logement (format détaillé en tête de `criteres.js`). |
| Loyer | Loyer mensuel **charges comprises** par logement ; curseur min / max à deux poignées en haut des filtres, pleine plage à l'ouverture (aucun filtre) | Choix de Corentin. Un logement sans loyer renseigné reste toujours affiché. Colonne triable dans la liste et dans l'export CSV. |
| Occupation | Par logement : **Disponible** (à louer), **Occupé** (déjà loué pour le moment) ou non renseigné (`occupation` : `'disponible'`, `'occupe'` ou `null`). Pastille à contour arrondi bleu ciel (distincte des statuts PMR, pastilles pleines) à côté du titre de la fiche et dans les cartes d'étage ; « Disponibles à la location : x sur y » dans la fiche bâtiment ; colonne triable dans la liste et le CSV ; ligne et chiffre clé dans les rapports PDF. Filtre « Occupation » dans la barre latérale (les deux cochés à l'ouverture). Un changement d'occupation s'inscrit dans l'historique | Demandé par Corentin le 17/11/2026. Un logement sans information reste affiché quel que soit le filtre (même règle que le loyer). Pas de date de disponibilité pour l'instant : la noter dans « Informations » (suggestion « Disponible à partir du »). |
| Filtres | Barre latérale : loyer, occupation, statut PMR, bouton **« Tous les filtres »** (pastille = nombre de réglages actifs), commerces et services. Le grand panneau (piste « B » choisie sur `maquettes/filtres.html`) regroupe les filtres généraux (mot-clé, ville, type, étage, scan 3D) et les critères en deux colonnes bâtiment / logement. Pastilles **vertes** (Oui / Accessible inclus), **rouges** (Non / Non accessible inclus), **grises barrées** (exclu). Tout est coché à l'ouverture ; le bouton du bas indique le nombre de logements | Une information non renseignée ne masque jamais un logement (« dans le doute, on affiche »). Équipements d'accès : un bâtiment reste affiché tant qu'un de ses équipements est coché. L'ancien filtre « Ascenseur oui/non » est remplacé par la catégorie Ascenseur. Les « + info » ne sont pas des filtres. |
| Liste | Une ligne par logement, tri par colonne, cartes empilées sur téléphone, export CSV (`;`, UTF-8 avec BOM) | Ouvre directement dans Excel. |
| Stockage démo | Exemples (lecture seule) + modifications locales superposées (localStorage) + fichiers dans IndexedDB (`idb:<id>`) | localStorage est trop petit pour photos et scans. Les exemples peuvent évoluer sans écraser les ajouts. « ⋯ → Réinitialiser la démo » efface tout. |
| Photos déposées | Réduites à 1600 px en JPEG avant stockage | Photos de téléphone (5–10 Mo) → ~300 Ko. Même traitement prévu avant envoi vers R2. |
| Routage | Hash (`#/l/<id>`) | Liens partageables, bouton retour du téléphone, aucune config serveur. |
| Thème | Clair / sombre / auto (menu ⋯) | Variables CSS reprises du panneau HtmlDialog de l'extension. |
| Champs « infos » | Liste libre `{intitulé, valeur}` | Champs détaillés à préciser plus tard : on les structurera à partir de ce qui est saisi. |
| Contacts | Rôles professionnels (gestionnaire, ergothérapeute, entreprise…), **pas d'identité d'occupant** | Minimisation RGPD : le statut PMR + l'identité d'un occupant = donnée de santé indirecte. |
| Rapport PDF | Bouton « Exporter » (icône téléchargement) dans chaque fiche → choix des rubriques, de la mise en page et du nom de l'organisme → `rapport.html` s'ouvre et lance l'impression (« Enregistrer au format PDF »). 3 mises en page : **Fiche technique** (A4 continu), **Dossier** (page de garde, titres en marge), **Synthèse** (deux colonnes, 1 à 2 pages). Contenu : identification, critères cochés, vues du scan 3D (ensemble + coupe à 2,20 m) avec **QR code + lien** vers la visionneuse en ligne (`#/l/<id>/scan`, scan chargé d'office), photos, plan de situation (cercle de 500 m), commerces à proximité **à vol d'oiseau**, contacts, informations, documents, historique, notes. Pied de page : organisme · titre · date · « Page x / y » | Demandé par Corentin. Impression du navigateur plutôt qu'une bibliothèque PDF : texte net et sélectionnable, aucun poids en plus, même rendu sur téléphone. Une rubrique vide n'apparaît pas. Choix mémorisés dans le navigateur. En phase 2, le même `rapport.html` pourra être rendu côté serveur (Browser Rendering de Cloudflare) pour un PDF direct. |
| 3D dans le PDF | Pas de « PDF 3D » (U3D / PRC) : **QR code** vers la visionneuse du site à la place (bibliothèque `uqr` 0.1.2, SVG vectoriel, correction M) | Le PDF 3D ne s'affiche que dans Adobe Acrobat sur ordinateur (rien dans les navigateurs ni sur téléphone) et demande une conversion payante du GLB. Le QR code marche partout, notamment sur le terrain. Édité en local, le QR code pointe vers `URL_SITE` (`js/rapport-def.js`, `https://oc3-logements.pages.dev/`) ; édité depuis le site en ligne, vers ce site. Pas de QR code pour une fiche ou un scan qui n'existe que dans le navigateur (phase 1). En phase 2, le lien passera par Cloudflare Access (connexion requise). |
| Libellé balcon | « Ressaut double < 2 cm » affiché **« Seuil sans ressaut »** (Oui = conforme) | Une réponse « Oui » doit toujours être la bonne réponse, sinon les pastilles vert / rouge se lisent à l'envers. |

## Données d'exemple

- 6 bâtiments : Lorient (2 immeubles), Lanester (maison plain-pied avec rampe), Hennebont (maison de ville en triplex),
  Larmor-Plage (immeuble R+3), Port-Louis (maison ancienne) ; 21 logements, dont la Résidence Les Hortensias
  (R+4, 9 logements sur 5 niveaux, plusieurs par étage). Occupation : 7 disponibles, 12 occupés, 2 non renseignés.
- Les rues existent (pour que le point tombe sur un bâtiment), mais **tout le reste est inventé** : noms de résidences,
  statuts, contacts. Téléphones dans les plages réservées à la fiction par l'ARCEP (02 61 91 xx xx, 06 39 98 xx xx),
  e-mails en `.example`.
- Photos : illustrations SVG générées (`tools/gen_illustrations.mjs`), marquées « Illustration fictive ».
- Scans : 3 modèles simples générés (`tools/gen_glb.mjs` : T3 adapté, maison + rampe 5 %, triplex provisoire)
  + **le vrai scan fourni par Corentin**, rattaché au logement A01 (adresse fictive).

### Le vrai scan (`APPRT_ROHAN_13a_480_PRD06_R+0 i.glb`)
- Original déplacé dans `scans-sources/` (213 Mo, non publié).
- Problèmes : 213 Mo (Cloudflare Pages refuse les fichiers > 25 Mo), 1,1 M triangles, 176 textures PNG dont 37 en
  2048², matériaux `KHR_materials_pbrSpecularGlossiness` (plus lus par three.js), noms internes contenant l'adresse.
- Version web : `site/media/scans/appartement-r0.glb`, **5,5 Mo**, s'ouvre en ~1,5 s.

## Optimiser un scan exporté de SketchUp

```bash
cd tools
npm install
node optimiser_scan.mjs "../scans-sources/mon_scan.glb" ../site/media/scans/mon-scan.glb
```
Étapes : matériaux convertis en métal/rugosité ; surfaces photo passées en `KHR_materials_unlit` (l'éclairage est déjà
dans les photos, donc normales supprimées) ; sommets fusionnés et maillage simplifié (ratio 0,5) ; textures en WebP
1024 px ; compression Draco ; noms internes effacés. Options : `--texture 2048` (plus net, plus lourd),
`--ratio 1` (pas de simplification), `--compression meshopt`, `--garder-noms`.
La visionneuse lit Draco et meshopt (décodeurs chargés depuis le CDN).

Note : il faut **une seule** version de `sharp` dans `tools/node_modules` (0.35.5, celle de gltf-transform). Deux
versions chargées ensemble font planter libvips (« colourspace: parameter space not set »).

## Rapports PDF de test

Le serveur local doit tourner (`python tools/serve.py`), puis :
```bash
cd tools
node exporter_rapports.mjs            # les 8 rapports de la liste TRAVAUX → exports/OC3_*.pdf
node exporter_rapports.mjs Lanester   # seulement ceux dont le nom contient « Lanester »
```
Le script pilote Chrome ou Edge déjà installés (playwright-core, aucun navigateur téléchargé) et imprime
`rapport.html` exactement comme le bouton « Exporter » de l'appli. Lien direct pour tester une combinaison :
`http://localhost:8788/rapport.html?t=l&id=l-hort-a01&m=dossier` (`t` = `l` ou `b`, `m` = `fiche` / `dossier` /
`synthese`, `s` = rubriques séparées par des virgules, `org` = nom de l'organisme).

## Limites connues (phase 1)

- Les ajouts restent **dans le navigateur** qui les a faits (pas de partage entre collègues). C'est le rôle de la phase 2.
- Le contour 3D dépend d'OpenStreetMap : si le bâtiment n'y est pas, seul le marqueur s'affiche. Hauteur par niveau : 3 m
  (ou hauteur OSM ÷ nombre de niveaux si elle est plus grande).
- IFC non lisible pour l'instant (prévu via web-ifc) : exporter en GLB.
- Le géocodage, les tuiles et les bibliothèques viennent d'Internet : pas de mode hors ligne sur le terrain.
- Les filtres restent simples (pas de plage de surface). Les critères d'accessibilité sont filtrables, pas les « + info ».
- Rapport PDF : pied de page et numéros de page dessinés par le navigateur (règle CSS `@page`). Complet dans Chrome
  et Edge ; Firefox et Safari impriment le rapport sans pied de page. Distances des commerces à vol d'oiseau.

## Phase 2 : architecture prévue (non codée)

```
Navigateur ──► Cloudflare Access (SSO / e-mails autorisés) ──► Pages (site/) + Pages Functions (functions/api/…)
                                                                         │                 │
                                                                         ▼                 ▼
                                                                    D1 (fiches)       R2 (photos, scans, docs)
Extension SketchUp ──► (jeton de service Access) ──► POST /api/scans ─────────────────────┘
```

**Remplacement de la couche de données.** Seul `site/js/store.js` change : mêmes méthodes, implémentées par `fetch` :

| Méthode du store | Route prévue |
|---|---|
| `load()` | `GET /api/donnees` → `{batiments, logements}` (pagination/zone visible plus tard) |
| `saveBatiment(b)` | `POST /api/batiments` ou `PUT /api/batiments/:id` |
| `deleteBatiment(id)` | `DELETE /api/batiments/:id` (cascade logements + fichiers R2) |
| `saveLogement(l)` / `deleteLogement(id)` | `POST/PUT/DELETE /api/logements/:id` |
| `putFile(blob)` | `POST /api/fichiers` (corps = fichier) → `{src: "r2:<clé>"}` ; gros scans : upload multipart R2 |
| `fileUrl("r2:<clé>")` | `GET /api/fichiers/<clé>` (flux depuis R2, derrière Access) |

Schéma D1 : `phase2/schema.sql` (batiments, logements, fichiers, historique, journal). Infos et contacts restent en
JSON au début, puis on les structure quand les champs seront arrêtés.

**Envoi depuis SketchUp** (bouton à ajouter plus tard dans `assemblage_scans.rb`, non modifié ici) :
1. L'extension exporte le modèle en GLB (export glTF selon la version de SketchUp, sinon IFC natif ou extension glTF,
   à vérifier) ; l'optimisation (`optimiser_scan.mjs`) peut tourner côté serveur ou avant l'envoi.
2. `Net::HTTP` envoie `POST /api/scans` avec les en-têtes `CF-Access-Client-Id` / `CF-Access-Client-Secret`
   (jeton de service Access) + métadonnées (niveau, nom du bloc).
3. Réponse : `{ scan: "r2:scans/…", url: "https://…/#/l/nouveau?scan=…" }`, ligne `fichiers` à l'état `en_attente`.
4. `UI.openURL(url)` ouvre le formulaire du nouveau logement **déjà prérempli avec le scan** : la route
   `#/l/nouveau?b=<id>&scan=<url>` existe déjà en phase 1.
5. Plus tard, éventuellement : copie vers Google Drive ou GeoCassini, selon leurs API.

**Sécurité / RGPD** (à mettre en place dès la phase 2) : Cloudflare Access sur tout le site (y compris les aperçus),
API refusant toute requête sans l'en-tête `Cf-Access-Jwt-Assertion` validé, pas d'identité d'occupant, journal des
modifications (table `journal`), sauvegardes D1 (Time Travel), suppression en cascade des fichiers R2, mention
d'information pour les personnes concernées.

## Pistes ensuite

- Arrêter la liste des champs PMR (largeurs de passage, douche, WC, stationnement…) → filtres avancés.
- Regroupement des marqueurs (clustering) si plusieurs centaines de bâtiments.
- Plusieurs scans par logement (un par niveau pour un triplex), visionneuse avec choix du niveau.
- Lecture IFC (web-ifc) et propriétés BIM dans la fiche.
- Mode terrain : cache hors ligne (service worker) des fiches et tuiles d'une zone.
