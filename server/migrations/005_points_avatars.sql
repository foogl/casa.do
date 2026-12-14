-- Profilfotos (verschlüsselt), besseres Punktesystem mit Boni & Belohnungen, Fälligkeitsdatum für alle Aufgaben

ALTER TABLE users ADD COLUMN avatar text;        -- verschlüsseltes JPEG (base64)
ALTER TABLE users ADD COLUMN avatar_v bigint;    -- Version für den Browser-Cache

-- Jede Aufgabe hat ein Fälligkeitsdatum
UPDATE chores SET due_date = current_date WHERE due_date IS NULL;
ALTER TABLE chores ALTER COLUMN due_date SET DEFAULT current_date;
ALTER TABLE chores ALTER COLUMN due_date SET NOT NULL;

-- Punkte: Grundpunkte + Boni (pünktlich, eingesprungen, Serie)
ALTER TABLE chore_completions ADD COLUMN base_points int;
ALTER TABLE chore_completions ADD COLUMN bonus int NOT NULL DEFAULT 0;
ALTER TABLE chore_completions ADD COLUMN bonus_reasons text[] NOT NULL DEFAULT '{}';
ALTER TABLE chore_completions ADD COLUMN due_date date;
ALTER TABLE chore_completions ADD COLUMN on_time boolean;
UPDATE chore_completions SET base_points = points;
CREATE INDEX chore_completions_user ON chore_completions (user_id, done_at);

-- Belohnungen, die man mit Punkten einlösen kann
CREATE TABLE rewards (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title      text NOT NULL,              -- verschlüsselt
  emoji      text,                       -- verschlüsselt
  cost       int NOT NULL CHECK (cost BETWEEN 1 AND 100000),
  active     boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reward_redemptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reward_id   uuid REFERENCES rewards(id) ON DELETE SET NULL,
  title       text NOT NULL,             -- verschlüsselt
  cost        int NOT NULL,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  redeemed_at timestamptz NOT NULL DEFAULT now()
);
