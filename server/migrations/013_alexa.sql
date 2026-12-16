-- Verknüpfte Alexa-Konten: Amazon schickt je Skill eine feste Konto-Kennung, gespeichert wird nur ihr Pseudonym (HMAC)
CREATE TABLE IF NOT EXISTS alexa_links (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account     text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_used   timestamptz
);
