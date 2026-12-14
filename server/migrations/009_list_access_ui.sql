-- Einkaufslisten: Zugriff für alle (NULL) oder nur für ausgewählte Mitglieder
ALTER TABLE shopping_lists ADD COLUMN IF NOT EXISTS members uuid[];
-- Persönliche Oberfläche: Navigation (Reihenfolge, ausgeblendet, verknüpfte Listen) und Dashboard-Kacheln
ALTER TABLE users ADD COLUMN IF NOT EXISTS ui_prefs jsonb NOT NULL DEFAULT '{}'::jsonb;
