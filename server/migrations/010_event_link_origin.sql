-- Woher ein verknüpfter Termin stammt: 'remote' = aus dem externen Kalender importiert, 'local' = in casadu angelegt.
-- Beim Trennen eines Kalenders werden nur importierte Termine aus casadu entfernt.
ALTER TABLE event_links ADD COLUMN IF NOT EXISTS origin text CHECK (origin IN ('remote', 'local'));
