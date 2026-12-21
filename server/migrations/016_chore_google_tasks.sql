-- Einmalige Haushaltsaufgaben zusätzlich in Google Tasks der zuständigen Person (Spiegel als To-do)
ALTER TABLE todos ADD COLUMN IF NOT EXISTS chore_id uuid REFERENCES chores(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS todos_chore ON todos (chore_id) WHERE chore_id IS NOT NULL;
-- einmal gespiegelt: nicht erneut anlegen, wenn die Aufgabe in Google gelöscht wurde
ALTER TABLE chores ADD COLUMN IF NOT EXISTS google_for uuid;  -- für wen zuletzt gespiegelt
