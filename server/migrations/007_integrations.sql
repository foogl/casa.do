-- Integrationen: verbundene Konten (OAuth) und Zwei-Wege-Abgleich mit externen Kalendern
CREATE TABLE integration_accounts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider      text NOT NULL,                  -- 'google'
  account       text NOT NULL DEFAULT '',       -- E-Mail des Kontos (verschlüsselt)
  account_key   text NOT NULL,                  -- blinder Index (Anbieter + Konto-ID)
  tokens_enc    text NOT NULL,                  -- Zugriffs-/Aktualisierungsschlüssel (verschlüsselt)
  scopes        text NOT NULL DEFAULT '',
  last_error    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, account_key)
);

ALTER TABLE calendar_sources DROP CONSTRAINT IF EXISTS calendar_sources_kind_check;
ALTER TABLE calendar_sources ADD CONSTRAINT calendar_sources_kind_check CHECK (kind IN ('ics', 'caldav', 'google'));
ALTER TABLE calendar_sources ADD COLUMN account_id uuid REFERENCES integration_accounts(id) ON DELETE CASCADE;
-- read: nur anzeigen; sync: Zwei-Wege-Abgleich mit den casadu-Terminen
ALTER TABLE calendar_sources ADD COLUMN mode text NOT NULL DEFAULT 'read' CHECK (mode IN ('read', 'sync'));

-- Verknüpfung casadu-Termin <-> Termin im externen Kalender
CREATE TABLE event_links (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id     uuid NOT NULL REFERENCES calendar_sources(id) ON DELETE CASCADE,
  event_id      uuid REFERENCES events(id) ON DELETE SET NULL,  -- NULL = in casadu gelöscht, extern noch löschen
  remote_id     text NOT NULL,
  remote_etag   text NOT NULL DEFAULT '',
  local_version timestamptz,                     -- events.updated_at beim letzten Abgleich
  UNIQUE (source_id, remote_id)
);
CREATE INDEX event_links_event ON event_links (event_id);
