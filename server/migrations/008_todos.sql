-- Persönliche To-dos (optional im Abgleich mit Google Tasks) und Geräte für die Android-App
CREATE TABLE todo_lists (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        text NOT NULL,                                -- verschlüsselt
  account_id  uuid REFERENCES integration_accounts(id) ON DELETE CASCADE,  -- gesetzt = Google-Tasks-Liste
  remote_id   text,                                         -- ID der Google-Liste (verschlüsselt)
  remote_key  text,                                         -- blinder Index der Google-Liste
  last_sync   timestamptz,
  last_error  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, remote_key)
);

CREATE TABLE todos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id        uuid NOT NULL REFERENCES todo_lists(id) ON DELETE CASCADE,
  title          text NOT NULL,                             -- verschlüsselt
  notes          text NOT NULL DEFAULT '',                  -- verschlüsselt
  due_date       date,
  done           boolean NOT NULL DEFAULT false,
  done_at        timestamptz,
  deleted        boolean NOT NULL DEFAULT false,            -- in casadu gelöscht, in Google noch löschen
  dirty          boolean NOT NULL DEFAULT true,             -- lokale Änderung noch nicht an Google übertragen
  rev            int NOT NULL DEFAULT 0,                    -- zählt lokale Änderungen (Schutz vor Überschreiben während des Abgleichs)
  remote_id      text,                                      -- Task-ID bei Google (Klartext-ID, kein Inhalt)
  remote_updated text,                                      -- "updated" von Google beim letzten Abgleich
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (list_id, remote_id)
);
CREATE INDEX todos_list ON todos (list_id) WHERE NOT deleted;
