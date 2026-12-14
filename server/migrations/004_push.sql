-- Push-Benachrichtigungen (Web Push). Abo-Daten der Geräte verschlüsselt (seal), Suche über blinden Index.
CREATE TABLE push_subscriptions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint_hash text NOT NULL UNIQUE,
  subscription  text NOT NULL,
  device        text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used     timestamptz
);
CREATE INDEX push_subscriptions_user ON push_subscriptions (user_id);

-- Welche Benachrichtigungen jemand möchte (keine Inhalte, nur Schalter)
ALTER TABLE users ADD COLUMN notify jsonb NOT NULL
  DEFAULT '{"chores": true, "shopping": true, "events": true, "budget": true, "eventLead": 60, "digestHour": 8}';

-- Bereits verschickte Erinnerungen (nur Hash, damit nichts doppelt kommt)
CREATE TABLE push_log (
  key     text PRIMARY KEY,
  sent_at timestamptz NOT NULL DEFAULT now()
);
