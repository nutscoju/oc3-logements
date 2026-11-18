-- =============================================================================
-- OC³ Logements — base D1 (SQLite). Rôles : visiteur (sans compte), utilisateur, pro (entreprise / propriétaire), admin.
-- Les fiches gardent le format JSON du site (colonne « donnees ») ; les colonnes à part servent aux droits et aux filtres.
-- Fichiers : stockés dans R2 (privé), référencés dans le JSON par « f:<id> » et servis par /api/fichiers/<id>.
-- =============================================================================

-- Entreprise ou propriétaire : un ou plusieurs comptes membres, possède des bâtiments et/ou des logements
CREATE TABLE organisations (
  id       TEXT PRIMARY KEY,
  nom      TEXT NOT NULL,
  type     TEXT NOT NULL CHECK (type IN ('entreprise', 'proprietaire')),
  siret    TEXT,
  cree_le  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE utilisateurs (
  id               TEXT PRIMARY KEY,
  email            TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nom              TEXT NOT NULL DEFAULT '',
  mdp_hash         TEXT NOT NULL,                 -- PBKDF2-SHA256
  mdp_sel          TEXT NOT NULL,
  mdp_iter         INTEGER NOT NULL,
  role             TEXT NOT NULL DEFAULT 'utilisateur' CHECK (role IN ('utilisateur', 'pro', 'admin')),
  organisation_id  TEXT REFERENCES organisations (id) ON DELETE SET NULL,
  super_admin      INTEGER NOT NULL DEFAULT 0,    -- admin d'origine : seul à inviter d'autres admins
  totp_secret      TEXT,                          -- double authentification (obligatoire pour les admins)
  totp_actif       INTEGER NOT NULL DEFAULT 0,
  desactive        INTEGER NOT NULL DEFAULT 0,
  cree_le          TEXT NOT NULL DEFAULT (datetime('now')),
  connecte_le      TEXT
);

CREATE TABLE sessions (
  id              TEXT PRIMARY KEY,               -- empreinte SHA-256 du jeton du cookie (le jeton n'est jamais stocké)
  utilisateur_id  TEXT NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
  etape           TEXT NOT NULL DEFAULT 'ok' CHECK (etape IN ('ok', '2fa', '2fa_config')),
  expire_le       TEXT NOT NULL,
  cree_le         TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_sessions_utilisateur ON sessions (utilisateur_id);

-- Liens à usage unique transmis à la main (pas d'e-mails automatiques) : invitation admin, membre d'équipe, mot de passe
CREATE TABLE liens (
  id               TEXT PRIMARY KEY,              -- empreinte du jeton
  type             TEXT NOT NULL CHECK (type IN ('admin', 'membre', 'reinitialisation')),
  utilisateur_id   TEXT REFERENCES utilisateurs (id) ON DELETE CASCADE,   -- réinitialisation
  organisation_id  TEXT REFERENCES organisations (id) ON DELETE CASCADE,  -- membre
  cree_par         TEXT NOT NULL,
  expire_le        TEXT NOT NULL,
  utilise_le       TEXT,
  cree_le          TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Demandes du rôle entreprise / propriétaire, validées par un admin
CREATE TABLE demandes (
  id              TEXT PRIMARY KEY,
  utilisateur_id  TEXT NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
  type            TEXT NOT NULL CHECK (type IN ('entreprise', 'proprietaire')),
  nom             TEXT NOT NULL,
  siret           TEXT,
  message         TEXT,
  statut          TEXT NOT NULL DEFAULT 'en_attente' CHECK (statut IN ('en_attente', 'acceptee', 'refusee')),
  traite_par      TEXT,
  traite_le       TEXT,
  cree_le         TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE batiments (
  id               TEXT PRIMARY KEY,
  organisation_id  TEXT REFERENCES organisations (id) ON DELETE SET NULL,  -- propriétaire du bâtiment entier
  donnees          TEXT NOT NULL,                 -- JSON : nom, type, adresse, lat, lon, etages, ascenseur, photos, notes, acc
  supprime_le      TEXT,                          -- corbeille (30 jours)
  supprime_par     TEXT,
  cree_le          TEXT NOT NULL DEFAULT (datetime('now')),
  maj_le           TEXT NOT NULL DEFAULT (datetime('now')),
  maj_par          TEXT
);

CREATE TABLE logements (
  id               TEXT PRIMARY KEY,
  batiment_id      TEXT NOT NULL REFERENCES batiments (id) ON DELETE CASCADE,
  organisation_id  TEXT REFERENCES organisations (id) ON DELETE SET NULL,  -- propriétaire du seul logement (copropriété) ; sinon celui du bâtiment
  publie           INTEGER NOT NULL DEFAULT 0,    -- 0 = brouillon (visible du propriétaire et des admins seulement)
  occupation       TEXT CHECK (occupation IN ('disponible', 'occupe')),
  donnees          TEXT NOT NULL,                 -- JSON : étage, porte, statut, loyer, acc, photos, scan, infos, contacts, documents, historique…
  supprime_le      TEXT,
  supprime_par     TEXT,
  cree_le          TEXT NOT NULL DEFAULT (datetime('now')),
  maj_le           TEXT NOT NULL DEFAULT (datetime('now')),
  maj_par          TEXT
);
CREATE INDEX idx_logements_batiment ON logements (batiment_id);

CREATE TABLE fichiers (
  id          TEXT PRIMARY KEY,
  cle         TEXT NOT NULL,                      -- clé dans R2
  nom         TEXT,
  type_mime   TEXT,
  taille      INTEGER,
  nature      TEXT NOT NULL CHECK (nature IN ('photo', 'scan', 'apercu', 'document')),
  cree_par    TEXT,
  cree_le     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE favoris (
  utilisateur_id  TEXT NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
  logement_id     TEXT NOT NULL REFERENCES logements (id) ON DELETE CASCADE,
  cree_le         TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (utilisateur_id, logement_id)
);

-- Clés d'accès personnelles (extension SketchUp) : seule l'empreinte est gardée
CREATE TABLE cles_api (
  id              TEXT PRIMARY KEY,
  utilisateur_id  TEXT NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
  nom             TEXT NOT NULL,
  empreinte       TEXT NOT NULL UNIQUE,
  prefixe         TEXT NOT NULL,
  cree_le         TEXT NOT NULL DEFAULT (datetime('now')),
  utilisee_le     TEXT,
  revoquee_le     TEXT
);

-- Journal des actions (qui a fait quoi, quand), consulté par les admins
CREATE TABLE journal (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  date            TEXT NOT NULL DEFAULT (datetime('now')),
  utilisateur_id  TEXT,
  email           TEXT,
  action          TEXT NOT NULL,
  cible_type      TEXT,
  cible_id        TEXT,
  detail          TEXT
);
CREATE INDEX idx_journal_date ON journal (date);

-- Tentatives de connexion échouées (limitation des essais)
CREATE TABLE tentatives (
  email  TEXT NOT NULL COLLATE NOCASE,
  ip     TEXT,
  date   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_tentatives_email ON tentatives (email, date);
