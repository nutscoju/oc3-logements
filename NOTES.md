# OC³ Logements — notes du projet

Nom du projet : **OC³ Logements** (« cube » : relevés 3D), appelé « Carte PMR » dans le cahier des charges.

## Lancer en local

Le site a besoin de son API (comptes, droits, fichiers) : il se lance avec Wrangler, qui simule en local la base D1
et le stockage KV (dans `.wrangler/state`, non versionné).

```bash
npm install                                         # une fois : installe Wrangler
npx wrangler d1 migrations apply oc3-logements --local   # une fois : crée les tables
node tools/importer_exemples.mjs --local            # une fois (ou pour remettre les exemples à zéro)
npm run dev                                         # http://127.0.0.1:8788
```
Premier compte : « Se connecter » → « Créer un compte » → déplier « Installation : premier administrateur » et saisir
le code d'installation (`CLE_INSTALLATION` dans `.dev.vars`, fichier local non versionné). Ce compte devient
l'**admin d'origine**. La double authentification (application du téléphone) est facultative : « Mon compte ».
Les comptes suivants s'inscrivent normalement (rôle utilisateur).

`python tools/serve.py` ne suffit plus pour le site (pas d'API) ; il sert encore aux planches de `maquettes/`.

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
site/                    ← publié tel quel (aucune donnée privée : tout passe par l'API)
  index.html, rapport.html, favicon.svg, _headers
  css/app.css, css/rapport.css
  js/main.js             état, routage (#/b/<id>, #/l/<id>, #/compte, #/admin…), vues carte/liste, panneau, en-tête
  js/store.js            données venant de l'API (chaque fiche porte ses droits dans « _droits »)
  js/api.js              appels /api/… (en-tête X-OC3)
  js/compte.js           connexion, inscription, double authentification, liens reçus, Mon compte, favoris, Mes biens
  js/admin.js            administration : comptes, demandes, organisations, journal, corbeille
  js/map.js              MapLibre : bâtiments 3D, marqueurs, volumes colorés, mini-carte du formulaire
  js/filters.js          filtres (barre latérale + grand panneau « Tous les filtres »)
  js/criteres.js         critères d'accessibilité (liste, format des données, règle de filtrage)
  js/acces.js            saisie (« + info ») et affichage des critères dans les fiches
  js/search.js           recherche du haut : bâtiments, logements, adresses
  js/list.js             tableau triable + export CSV
  js/fiche.js            fiches bâtiment / logement (selon le rôle)
  js/form.js             formulaires d'ajout / modification (envoi des fichiers, aperçus du scan, publication)
  js/viewer3d.js         visionneuse three.js : coupes hauteur / X / Y, niveaux, mesures, filigrane
  js/rendu3d.js          vues fixes d'un scan (ensemble + une coupe par niveau) : rapport, aperçus visiteurs
  js/export.js, rapport-def.js, rapport.js   rapport PDF
  js/geocode.js, model.js, ui.js
functions/api/[[chemin]].js   point d'entrée de l'API (Cloudflare Pages Functions)
serveur/                 code de l'API : api.js (routes), droits.js (filtrage par rôle), outils.js (crypto, TOTP…)
migrations/              schéma de la base D1 (0001_initial.sql)
donnees-initiales/       exemples (exemples.json) et leurs fichiers (photos, plans, scans, aperçus) → importés en base
tools/                   hors ligne, non publié
  importer_exemples.mjs  importe les exemples dans D1 + KV (--local ou --remote)
  apercus_exemples.mjs   calcule les aperçus fixes des scans d'exemple
  optimiser_scan.mjs     allège un export SketchUp pour le web (voir plus bas)
  exporter_rapports.mjs  génère des PDF de test dans exports/ (Chrome ou Edge installé)
  gen_glb.mjs, gen_illustrations.mjs   modèles et illustrations d'exemple (sorties à copier dans donnees-initiales/)
  serve.py               petit serveur statique (planches de maquettes)
exports/                 rapports PDF de test (non versionnés)
maquettes/               planches de choix (directions visuelles, logos) : référence, non publiées
scans-sources/           scans bruts (non publiés, non versionnés)
wrangler.toml            configuration Pages : dossier publié, base D1 (DB), stockage KV (FICHIERS), clé Turnstile
package.json             Wrangler (npm run dev)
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
| Filtres | Barre latérale : loyer, occupation, statut PMR, **propriétaire** (une case « Particuliers » sans aucun nom, une case par entreprise avec son nom, visible de tous ; ajouté le 19/11/2026), bouton **« Tous les filtres »** (pastille = nombre de réglages actifs), commerces et services. Le grand panneau (piste « B » choisie sur `maquettes/filtres.html`) regroupe les filtres généraux (mot-clé, ville, type, étage, scan 3D) et les critères en deux colonnes bâtiment / logement. Pastilles **vertes** (Oui / Accessible inclus), **rouges** (Non / Non accessible inclus), **grises barrées** (exclu). Tout est coché à l'ouverture ; le bouton du bas indique le nombre de logements | Une information non renseignée ne masque jamais un logement (« dans le doute, on affiche »). Équipements d'accès : un bâtiment reste affiché tant qu'un de ses équipements est coché. L'ancien filtre « Ascenseur oui/non » est remplacé par la catégorie Ascenseur. Les « + info » ne sont pas des filtres. |
| Liste | Une ligne par logement, tri par colonne, cartes empilées sur téléphone, export CSV (`;`, UTF-8 avec BOM) | Ouvre directement dans Excel. |
| Stockage | Base **D1** (comptes, fiches en JSON + colonnes de droits, journal ; région Europe de l'Ouest) et fichiers privés dans **Workers KV**, servis par l'API après contrôle des droits. Fichiers référencés `f:<id>` dans les fiches | Phase 2 demandée. Plus de données publiques dans `site/` : un fichier n'est lisible que si la fiche qui l'utilise l'est pour le demandeur. KV plutôt que R2 : R2 exige un abonnement (gratuit jusqu'à 10 Go, mais moyen de paiement enregistré) ; choix de Corentin le 18/11/2026. Passage à R2 : remplacer la liaison dans `wrangler.toml` et les trois appels `env.FICHIERS` de `serveur/api.js`. |
| Photos déposées | Réduites à 1600 px en JPEG avant stockage | Photos de téléphone (5–10 Mo) → ~300 Ko avant envoi au stockage. |
| Routage | Hash (`#/l/<id>`) | Liens partageables, bouton retour du téléphone, aucune config serveur. |
| Thème | Clair / sombre / auto (menu ⋯) | Variables CSS reprises du panneau HtmlDialog de l'extension. |
| Champs « infos » | Liste libre `{intitulé, valeur}` | Champs détaillés à préciser plus tard : on les structurera à partir de ce qui est saisi. |
| Contacts | Rôles professionnels (gestionnaire, ergothérapeute, entreprise…), **pas d'identité d'occupant** | Minimisation RGPD : le statut PMR + l'identité d'un occupant = donnée de santé indirecte. |
| Rapport PDF | Bouton « Exporter » (icône téléchargement) dans chaque fiche → choix des rubriques, de la mise en page et du nom de l'organisme → `rapport.html` s'ouvre et lance l'impression (« Enregistrer au format PDF »). 3 mises en page : **Fiche technique** (A4 continu), **Dossier** (page de garde, titres en marge), **Synthèse** (deux colonnes, 1 à 2 pages). Contenu : identification, critères cochés, vues du scan 3D (ensemble + coupe à 2,20 m) avec **QR code + lien** vers la visionneuse en ligne (`#/l/<id>/scan`, scan chargé d'office), photos, plan de situation (cercle de 500 m), commerces à proximité **à vol d'oiseau**, contacts, informations, documents, historique, notes. Pied de page : organisme · titre · date · « Page x / y » | Demandé par Corentin. Impression du navigateur plutôt qu'une bibliothèque PDF : texte net et sélectionnable, aucun poids en plus, même rendu sur téléphone. Une rubrique vide n'apparaît pas. Choix mémorisés dans le navigateur. En phase 2, le même `rapport.html` pourra être rendu côté serveur (Browser Rendering de Cloudflare) pour un PDF direct. |
| 3D dans le PDF | Pas de « PDF 3D » (U3D / PRC) : **QR code** vers la visionneuse du site à la place (bibliothèque `uqr` 0.1.2, SVG vectoriel, correction M) | Le PDF 3D ne s'affiche que dans Adobe Acrobat sur ordinateur (rien dans les navigateurs ni sur téléphone) et demande une conversion payante du GLB. Le QR code marche partout, notamment sur le terrain. Édité en local, le QR code pointe vers `URL_SITE` (`js/rapport-def.js`, `https://oc3-logements.pages.dev/`) ; édité depuis le site en ligne, vers ce site. Pas de QR code pour une fiche ou un scan qui n'existe que dans le navigateur (phase 1). En phase 2, le lien passera par Cloudflare Access (connexion requise). |
| Comptes et rôles | Visiteur (sans compte), utilisateur (inscription libre), entreprise / propriétaire (rôle donné par un admin), admin (invité par l'admin d'origine). Détail plus bas, § Comptes et rôles | Cahier de Corentin du 18/11/2026. Connexion e-mail + mot de passe ; pas de domaine, donc pas d'e-mails automatiques : invitations et mots de passe oubliés passent par des liens à usage unique transmis à la main. |
| Coupes 3D | Visionneuse : coupes selon la hauteur, X et Y (côté gardé au choix), isolement d'un niveau (duplex, triplex), cumul possible pour une coupe complète. Images fixes (rapport, aperçus visiteurs) : vue d'ensemble + une coupe par niveau | Demandé par Corentin. Les images fixes servent là où l'on ne peut pas manipuler la 3D. |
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

## Comptes et rôles

| | Visiteur | Utilisateur | Entreprise / propriétaire | Admin |
|---|---|---|---|---|
| Compte | aucun | inscription libre (anti-robot Turnstile) | inscription + demande validée par un admin | lien d'invitation de l'admin d'origine |
| Logements visibles | publiés et disponibles | publiés et disponibles | + tous les siens (brouillons, occupés) | tous |
| Photos, critères, loyer, contacts | oui | oui | oui | oui |
| Scan 3D | aperçu fixe (images) | visionneuse, non téléchargeable, filigrane | ses biens : complet | tout |
| Historique, documents, notes | non | non | ses biens | tout |
| Créer, modifier, supprimer | non | non | ses bâtiments et logements | tout |
| Export PDF | non | non | ses biens | tout |

- **Propriété** : une *organisation* (entreprise ou propriétaire, une ou plusieurs personnes) possède des bâtiments
  entiers et/ou des logements seuls (copropriété). Le propriétaire d'un bâtiment gère tous ses logements.
  L'admin attribue les biens dans les formulaires (« Propriétaire du bâtiment », « Propriétaire du logement »).
- **Entreprises et propriétaires particuliers** (choix de Corentin, 18/11/2026). Un compte « Entreprise » est membre
  d'une entreprise (Administration → Entreprises : création, modification, suppression définitive avec transfert
  facultatif des biens ; invitations de membres ; équipe dans « Mon compte »). Un compte « Propriétaire (particulier) »
  n'a **aucune organisation à créer ni à gérer** : en coulisse, une fiche personnelle invisible (type `proprietaire`
  dans la table `organisations`) porte ses biens ; pas d'équipe. L'admin attribue les biens dans les formulaires
  (« Propriétaire » : groupes Entreprises / Propriétaires particuliers). Un admin peut appartenir à une entreprise
  (Comptes → colonne Entreprise) : « Mes biens » montre alors ses biens, avec une bascule « Tous les biens » ; passer
  un compte entreprise en admin lui garde son entreprise.
- **Demande de rôle** : Mon compte → « Compte entreprise / propriétaire » (nom, SIRET, message) → Administration →
  Demandes → Accepter (nouvelle organisation ou rattachement à une existante). La personne se reconnecte.
- **Équipe** : un membre d'une organisation crée un lien d'invitation (Mon compte → Équipe) pour un collègue.
- **Mes biens** : liste des bâtiments et logements de l'organisation, publication en un clic, corbeille ; bouton
  **Filtres** qui ouvre les filtres de la carte (mêmes réglages : filtrer Mes biens filtre aussi la carte).
- **Brouillon / publié** : un logement n'est montré au public que s'il est publié **et** disponible.
- **Corbeille** : une suppression est récupérable 30 jours, puis définitive (avec les fichiers devenus inutiles).
- **Journal** : chaque action (connexion, création, modification, suppression, rôle, lien, clé…) est notée ; visible
  dans Administration → Journal.
- **Double authentification** facultative pour tous les comptes, conseillée pour les admins (code TOTP à 6 chiffres,
  application du téléphone) : « Mon compte » → Activer / Désactiver (mot de passe demandé pour désactiver).
  Choix de Corentin le 18/11/2026 (elle était d'abord obligatoire pour les admins).
- **Clés d'accès** (Mon compte, entreprises / propriétaires / admins) : pour la future extension SketchUp, qui enverra
  `Authorization: Bearer oc3_…` sur `POST /api/fichiers` (nature `scan`) puis `POST /api/logements`.
- **Favoris** : étoile dans la fiche d'un logement (comptes connectés), liste dans « Mes favoris ».

**Sécurité côté serveur** (`serveur/`) : mots de passe PBKDF2-SHA256 (100 000 itérations, maximum de Workers) ;
session dans un cookie HttpOnly, Secure, SameSite=Lax (30 jours, empreinte seule en base) ; en-tête `X-OC3` exigé sur
toute modification (requêtes d'autres sites bloquées) ; 8 essais de connexion par 15 minutes ; anti-robot Turnstile à
l'inscription ; contrôle que tout fichier ajouté à une fiche a été envoyé par le demandeur ; fichiers servis avec
une politique « sandbox » (un SVG ou un PDF ouvert seul n'exécute rien) ; site non affichable dans un cadre.

**Scan « non téléchargeable »** : lien temporaire (10 minutes) signé pour le compte connecté, refusé s'il est ouvert
directement dans un onglet, aucun bouton de téléchargement, filigrane avec l'e-mail du compte. Limite honnête : un
modèle 3D affiché dans un navigateur y est forcément transmis ; une personne équipée et déterminée peut le récupérer.
Ces mesures empêchent le partage simple et rendent une fuite traçable.

**Tester en local** : la base locale contient les exemples (propriétaires fictifs « Bailleur Exemple » et
« Propriétaire Exemple », un brouillon : E41). Créer l'admin d'origine (code d'installation), puis des comptes de
test (adresses en `.example`), accepter une demande, attribuer un bâtiment.

## Mise en ligne des comptes

Fait le 18/11/2026 (compte Cloudflare Gmail de Corentin, Wrangler autorisé) :
- base D1 `oc3-logements` (Europe de l'Ouest), identifiant dans `wrangler.toml`, tables créées
  (`npx wrangler d1 migrations apply oc3-logements --remote`) ;
- stockage KV `oc3-logements-fichiers` (identifiant dans `wrangler.toml`) ;
- exemples importés : `node tools/importer_exemples.mjs --remote` (aucun compte) ;
- widget Turnstile « OC3 Logements - inscription » pour `oc3-logements.pages.dev` (et ses sous-domaines) : clé
  publique dans `wrangler.toml`, clé secrète dans les secrets du projet ;
- secrets du projet Pages (production et aperçu) : `SECRET` (signature des liens de scan), `CLE_INSTALLATION`
  (code du premier admin, transmis à Corentin), `TURNSTILE_SECRET`. Consultables ou remplaçables dans
  Workers et Pages → oc3-logements → Paramètres → Variables et secrets (ou `npx wrangler pages secret put`).

Déploiement : GitHub → Cloudflare Pages, comme avant. Une branche (ex. `comptes`) donne une adresse d'aperçu
(`https://comptes.oc3-logements.pages.dev`) ; la fusion dans `main` met le site principal à jour.

**Après la bascule de `main`** : supprimer les anciens déploiements (projet Pages → Déploiements). Chaque déploiement
garde sa propre adresse, et ceux d'avant les comptes contiennent encore les scans et les données en accès libre.

## Limites connues

- Pas d'e-mails automatiques (pas de nom de domaine) : liens d'invitation et de mot de passe transmis à la main.
  Avec un domaine, ajouter l'envoi d'e-mails (vérification d'adresse, mot de passe oublié, alertes sur favoris).
- RGPD (écarté pour l'instant par Corentin) : avec de vrais comptes, il faudra des mentions légales, une politique de
  confidentialité, la suppression de son compte par l'utilisateur (la base D1 est déjà en Europe de l’Ouest).
- Le contour 3D dépend d'OpenStreetMap : si le bâtiment n'y est pas, seul le marqueur s'affiche. Hauteur par niveau : 3 m
  (ou hauteur OSM ÷ nombre de niveaux si elle est plus grande).
- IFC non lisible pour l'instant (prévu via web-ifc) : exporter en GLB.
- Le géocodage, les tuiles et les bibliothèques viennent d'Internet : pas de mode hors ligne sur le terrain.
- Les filtres restent simples (pas de plage de surface). Les critères d'accessibilité sont filtrables, pas les « + info ».
- Rapport PDF : pied de page et numéros de page dessinés par le navigateur (règle CSS `@page`). Complet dans Chrome
  et Edge ; Firefox et Safari impriment le rapport sans pied de page. Distances des commerces à vol d'oiseau.
- Fichiers : 24 Mo au plus chacun, 1 Go au total, 1 000 envois par jour (offre gratuite Workers KV) : optimiser les
  scans avant envoi ; passer à R2 si ces limites gênent.

## Envoi depuis SketchUp (extension Assemblage scans 2.2)

Ajouté le 18/11/2026 à la demande de Corentin (le cahier des charges interdisait de toucher l'extension en phase 1
seulement). Nouvel onglet **5 · Envoyer** dans `assemblage_scans.rb` (copie installée dans
`%AppData%\SketchUp\SketchUp 2026\SketchUp\Plugins` ; redémarrer SketchUp après mise à jour) :

1. **Clé d'accès** : site → Mon compte → Clés d'accès → Créer une clé, la coller dans l'onglet (gardée dans les
   préférences de SketchUp, jamais réaffichée). « Tester la connexion » vérifie le compte (entreprise, propriétaire
   ou admin) et charge la liste des bâtiments où il peut ajouter un logement.
2. **Bâtiment existant** (choisi dans la liste, ou plus tard dans le formulaire du site) ou **Nouveau bâtiment**
   (maison ou immeuble) : le site ouvre alors le formulaire du bâtiment (adresse, point ; type et nombre de niveaux
   repris), puis enchaîne sur celui du logement. **Niveaux** déduits des blocs (RDC, R+1…).
3. **Scan** : « Exporter le modèle » (export GLB natif de SketchUp 2026, exportateur SimLab intégré) ou « Choisir un
   fichier… ». Au-delà de 24 Mo : allègement automatique avec `tools/optimiser_scan.mjs` si le dossier « tools » du
   projet est indiqué (Node.js requis), sinon message.
4. **Joindre le fichier SketchUp** (case à cocher, mémorisée) : le .skp du modèle ouvert part aussi et s'ajoute aux
   **documents** du logement (« Modèle SketchUp », téléchargé avec son nom). Limite : 24 Mo, celle du stockage gratuit
   KV ; un .skp de scans assemblés dépasse souvent cette taille : il faudrait alors activer R2 (10 Go gratuits).
5. **Envoyer au site** : `POST /api/fichiers` (multipart, `Authorization: Bearer oc3_…`) par la pile réseau de
   SketchUp (`Sketchup::Http`), secours `Net::HTTP`. Le serveur vérifie que le GLB est arrivé entier (en-tête
   `glTF`, longueur). Puis le navigateur s'ouvre sur `#/l/nouveau?scan=f:<id>&nom=…&etage=…&niveaux=…&b=…` :
   formulaire prérempli ; les aperçus fixes (ensemble + une coupe par niveau) sont calculés à l'enregistrement.
   Il faut être connecté au site avec le **même compte** que la clé.

Vérifié hors SketchUp : syntaxe Ruby (Prism, l'analyseur officiel) et JavaScript du panneau, rendu du panneau,
chaîne d'envoi simulée avec les mêmes requêtes (scan de 11,5 Mo, refus d'un GLB tronqué, formulaire prérempli,
aperçus calculés). **À tester dans SketchUp** : l'export GLB par `model.export` (repli : export manuel puis
« Choisir un fichier… ») et l'envoi réel par `Sketchup::Http`.

Plus tard, éventuellement : copie vers Google Drive ou GeoCassini, selon leurs API.

**Version 2.3 (19/11/2026) : visuel seul, fonctions inchangées.** Choisi par Corentin parmi 4 maquettes
(`maquettes/extension.html`, piste D « couleurs du logo » avec le bandeau de la piste B, en noir) : bandeau noir
avec le logo « Étages » et « OC³ Logements », frise d'étapes en losanges aux couleurs des tranches du logo (vert,
ambre, violet, bleu, blanc), filet de la couleur de l'étape à gauche de chaque section, bouton principal noir (clair
en mode sombre). Police Manrope pour le titre si Internet est disponible, sinon police système.
Paquet installable : `exports/assemblage_scans_2.3.0.rbz` (non suivi par Git).

## Pistes ensuite

- Arrêter la liste des champs PMR (largeurs de passage, douche, WC, stationnement…) → filtres avancés.
- Regroupement des marqueurs (clustering) si plusieurs centaines de bâtiments.
- Plusieurs scans par logement (un par niveau pour un triplex) si les exports SketchUp se font par niveau.
- Lecture IFC (web-ifc) et propriétés BIM dans la fiche.
- Mode terrain : cache hors ligne (service worker) des fiches et tuiles d'une zone.
