-- Grundgerüst: Einstellungen, Benutzer, Sitzungen, Einladungen, Systeme

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email              text NOT NULL,
  display_name       text NOT NULL,
  password_hash      text NOT NULL,
  role               text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  color              text NOT NULL DEFAULT '#6366f1',
  totp_secret_enc    text,
  totp_pending_enc   text,
  totp_last_code     text,
  totp_last_at       timestamptz,
  disabled           boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower ON users (lower(email));

CREATE TABLE sessions (
  id          text PRIMARY KEY,            -- sha256 des Cookie-Tokens
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  remember    boolean NOT NULL DEFAULT false,
  ip          text,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_seen   timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);

-- Zwischenschritt Passwort ok -> TOTP fehlt noch
CREATE TABLE auth_challenges (
  id          text PRIMARY KEY,            -- sha256
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempts    int NOT NULL DEFAULT 0,
  expires_at  timestamptz NOT NULL
);

CREATE TABLE login_attempts (
  id       bigserial PRIMARY KEY,
  ip       text,
  email    text,
  success  boolean NOT NULL,
  at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_attempts_at ON login_attempts (at);

CREATE TABLE invites (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash  text NOT NULL UNIQUE,
  email       text NOT NULL,
  role        text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  user_id     uuid REFERENCES users(id) ON DELETE CASCADE,  -- gesetzt = Zugang zurücksetzen
  invited_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  accepted_at timestamptz
);

CREATE TABLE systems (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL,
  description  text NOT NULL DEFAULT '',
  icon         text NOT NULL DEFAULT '',
  subdomain    text NOT NULL,
  target_url   text NOT NULL,
  tls_insecure boolean NOT NULL DEFAULT true,
  access       text NOT NULL DEFAULT 'members' CHECK (access IN ('public', 'members', 'admins')),
  show_tile    boolean NOT NULL DEFAULT true,
  sort         int NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX systems_subdomain ON systems (lower(subdomain));
