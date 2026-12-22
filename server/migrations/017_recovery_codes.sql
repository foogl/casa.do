-- Backup-Codes für die 2FA: einmal nutzbar, gespeichert wird nur eine nicht umkehrbare Prüfsumme (HMAC)
CREATE TABLE IF NOT EXISTS recovery_codes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash  text NOT NULL UNIQUE,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS recovery_codes_user ON recovery_codes (user_id);
