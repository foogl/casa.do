-- Pro Termin wählbar, ob er in den abgeglichenen Google-Kalender eingetragen wird (Standard: ja)
ALTER TABLE events ADD COLUMN IF NOT EXISTS sync_google boolean NOT NULL DEFAULT true;
