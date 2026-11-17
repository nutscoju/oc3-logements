-- =============================================================================
-- Carte PMR — BROUILLON du schéma Cloudflare D1 (phase 2). Non utilisé en phase 1.
--   npx wrangler d1 create oc3-logements
--   npx wrangler d1 execute oc3-logements --remote --file=phase2/schema.sql
-- Reprend le modèle de site/data/exemples.json (mêmes noms de champs côté API).
-- =============================================================================

CREATE TABLE IF NOT EXISTS batiments (
  id            TEXT PRIMARY KEY,                -- « b-… »
  nom           TEXT,
  type          TEXT NOT NULL CHECK (type IN ('maison', 'immeuble')),
  adresse_label TEXT NOT NULL,                   -- libellé BAN / Géoplateforme
  code_postal   TEXT,
  ville         TEXT,
  ban_id        TEXT,                            -- identifiant BAN si l'adresse vient du géocodeur
  lat           REAL NOT NULL,
  lon           REAL NOT NULL,
  position_manuelle INTEGER NOT NULL DEFAULT 0,  -- 1 si le point a été déplacé à la main
  etages        INTEGER NOT NULL DEFAULT 0,      -- 0 = plain-pied, 4 = R+4
  ascenseur     INTEGER NOT NULL DEFAULT 0,
  notes         TEXT,
  cree_le       TEXT NOT NULL DEFAULT (datetime('now')),
  maj_le        TEXT NOT NULL DEFAULT (datetime('now')),
  maj_par       TEXT                             -- e-mail fourni par Cloudflare Access
);
CREATE INDEX IF NOT EXISTS idx_bat_ville ON batiments (ville);

CREATE TABLE IF NOT EXISTS logements (
  id          TEXT PRIMARY KEY,                  -- « l-… »
  batiment_id TEXT NOT NULL REFERENCES batiments (id) ON DELETE CASCADE,
  etage       INTEGER NOT NULL DEFAULT 0,        -- niveau le plus bas (-1 = R-1)
  niveaux     INTEGER NOT NULL DEFAULT 1,        -- 2 = duplex, 3 = triplex
  porte       TEXT,
  pieces      INTEGER,
  surface     REAL,
  statut      TEXT NOT NULL CHECK (statut IN ('adapte', 'travaux', 'projet', 'non_adapte')),
  occupation  TEXT CHECK (occupation IN ('disponible', 'occupe')),  -- NULL = non renseignée ; disponible = à louer
  loyer       INTEGER,                           -- € par mois, charges comprises (NULL = non renseigné)
  acc         TEXT NOT NULL DEFAULT '{}',        -- JSON : critères d'accessibilité (format en tête de site/js/criteres.js)
  infos       TEXT NOT NULL DEFAULT '[]',        -- JSON [{label, valeur}] : champs génériques, à structurer plus tard
  contacts    TEXT NOT NULL DEFAULT '[]',        -- JSON [{role, nom, tel, email}] : pas d'identité d'occupant
  notes       TEXT,
  cree_le     TEXT NOT NULL DEFAULT (datetime('now')),
  maj_le      TEXT NOT NULL DEFAULT (datetime('now')),
  maj_par     TEXT
);
CREATE INDEX IF NOT EXISTS idx_log_bat ON logements (batiment_id);
CREATE INDEX IF NOT EXISTS idx_log_statut ON logements (statut);
CREATE INDEX IF NOT EXISTS idx_log_occupation ON logements (occupation);

-- Photos, scans et documents : le fichier est dans R2, la ligne décrit le fichier.
CREATE TABLE IF NOT EXISTS fichiers (
  id          TEXT PRIMARY KEY,
  cle_r2      TEXT NOT NULL UNIQUE,              -- ex. scans/l-xxxx/2026-11-17-appartement.glb
  genre       TEXT NOT NULL CHECK (genre IN ('photo', 'scan', 'document')),
  batiment_id TEXT REFERENCES batiments (id) ON DELETE CASCADE,
  logement_id TEXT REFERENCES logements (id) ON DELETE CASCADE,
  nom         TEXT,
  mime        TEXT,
  taille      INTEGER,
  format      TEXT,                              -- glb, ifc, jpg, pdf…
  legende     TEXT,
  ordre       INTEGER NOT NULL DEFAULT 0,
  date        TEXT,                              -- date du relevé / du document
  source      TEXT NOT NULL DEFAULT 'web',       -- 'web' ou 'sketchup'
  etat        TEXT NOT NULL DEFAULT 'pret',      -- 'en_attente' (scan reçu, fiche pas encore créée) ou 'pret'
  cree_le     TEXT NOT NULL DEFAULT (datetime('now')),
  cree_par    TEXT
);
CREATE INDEX IF NOT EXISTS idx_fic_log ON fichiers (logement_id);
CREATE INDEX IF NOT EXISTS idx_fic_bat ON fichiers (batiment_id);

CREATE TABLE IF NOT EXISTS historique (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  logement_id TEXT NOT NULL REFERENCES logements (id) ON DELETE CASCADE,
  date        TEXT NOT NULL,
  libelle     TEXT NOT NULL,
  auteur      TEXT
);

-- Traçabilité (RGPD) : qui a consulté / modifié quoi.
CREATE TABLE IF NOT EXISTS journal (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  quand   TEXT NOT NULL DEFAULT (datetime('now')),
  qui     TEXT,
  action  TEXT NOT NULL,                         -- creer, modifier, supprimer, televerser…
  cible   TEXT NOT NULL,                         -- id du bâtiment / logement / fichier
  details TEXT
);
