# Carte PMR — cahier des charges (maquette)

Contexte : Corentin (élève ingénieur génie civil, alternance) et son équipe relèvent des logements au
scanner Trimble, assemblent les scans dans SketchUp (extension maison `assemblage_scans.rb`, fournie),
et veulent un site pour retrouver tous les logements PMR (adaptés, en cours, en projet) sur une carte.
Langue de l'interface et des échanges : **français**. Corentin préfère des échanges courts et concrets.

## Objectif de cette phase
Une **maquette web fonctionnelle**, hébergée temporairement sur **Cloudflare Pages**, avec quelques
exemples (stockage limité). Pas un produit fini : il faut que ce soit beau, clair et cliquable.

## Modèle de données
- **Bâtiment** : 1 adresse = 1 point sur la carte (lat/lon), nom éventuel, type (maison / immeuble),
  nombre d'étages, photos, notes.
- **Logement** : appartient à un bâtiment ; étage (RDC, R+1…), numéro/porte, surface, nb de pièces,
  statut PMR, photos, scan 3D, informations, contacts, documents, historique simple (dates).
- Un immeuble = une adresse mais **plusieurs logements, sur plusieurs étages** (et parfois plusieurs
  par étage). La fiche bâtiment montre les logements regroupés par étage.

## Fonctions attendues
1. **Carte** (MapLibre GL JS) avec **bâtiments en relief 3D** (extrusion des bâtiments du fond de
   carte, ex. tuiles vectorielles OpenFreeMap qui ont les hauteurs ; vue inclinable). Les bâtiments
   référencés ont un marqueur coloré selon le statut, et idéalement leur volume 3D coloré aussi.
2. **Ajout par adresse** : on tape une adresse, autocomplétion, et le point se place tout seul
   (API de géocodage de l'IGN / Géoplateforme, ex-API Adresse, gratuite, sans clé). Possibilité de
   déplacer le point à la main pour corriger.
3. **Filtres** qui mettent à jour la carte ET la liste en même temps.
   → **Pour l'instant des filtres simples** (on les affinera plus tard) : statut PMR
   (adapté / travaux en cours / en projet / non adapté), type de bâtiment, ville, étage,
   présence d'un ascenseur, scan disponible oui/non, recherche texte.
4. **Deux vues** : carte et liste (tableau triable), bascule facile.
5. **Fiche logement** au clic : photos (galerie), **scan 3D visualisable dans le navigateur**
   (three.js + GLB/glTF ; IFC en option plus tard via web-ifc), informations, contacts, documents.
   Les champs détaillés seront précisés plus tard : mettre des champs génériques pour l'instant.
6. **Formulaire d'ajout / modification** d'un bâtiment et d'un logement (adresse → point auto,
   upload photos et scan).
7. **Plus tard (ne pas faire maintenant, mais prévoir l'architecture)** : bouton dans l'extension
   SketchUp qui exporte le scan (GLB ou IFC) et l'envoie au site, puis ouvre le formulaire du
   nouveau logement. Éventuellement envoi vers Google Drive ou vers GeoCassini (selon leur API).

## Technique
- Phase 1 : site statique (HTML/CSS/JS, pas de framework lourd nécessaire) + données d'exemple
  dans un fichier JSON. Les ajouts peuvent être gardés en localStorage pour la démo.
- Phase 2 : **Cloudflare Pages Functions + D1** (base) **+ R2** (photos, scans) pour un vrai stockage.
- Bibliothèques depuis CDN avec versions figées (MapLibre, three.js).
- Responsive (utilisable sur téléphone sur le terrain), clair et sombre si simple.
- Design propre et sobre : même esprit que le panneau de l'extension SketchUp (blanc, une couleur
  d'accent bleue, police système, cartes arrondies, pastilles de statut).

## Règles
- **Données fictives uniquement** (noms, téléphones, adresses de logements privés inventés ou
  génériques). Le statut PMR d'un occupant et ses contacts sont des données sensibles (RGPD) :
  prévoir dès la phase 2 un accès protégé (ex. Cloudflare Access).
- 4 à 6 bâtiments d'exemple (région de Lorient / Bretagne sud), dont au moins un immeuble avec
  plusieurs logements sur plusieurs étages, et un ou deux scans GLB légers (un modèle simple généré
  suffit si on n'a pas de vrai scan).
- Travailler en autonomie : faire des choix raisonnables, les noter dans un `NOTES.md`, et ne poser
  de questions que si c'est vraiment bloquant.

## Fichiers fournis
- `CLAUDE.md` : ce document.
- `assemblage_scans.rb` : extension SketchUp actuelle (import des scans, liaison, ajustement,
  contrôle, panneau HtmlDialog). À lire pour comprendre le flux et le style d'interface ; elle sera
  modifiée plus tard pour ajouter l'envoi vers le site. **Ne pas la modifier dans cette phase.**
