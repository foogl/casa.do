-- Wer einen Artikel abgehakt hat (wer ihn eingetragen hat, steht schon in added_by)
ALTER TABLE shopping_items ADD COLUMN IF NOT EXISTS checked_by uuid REFERENCES users(id) ON DELETE SET NULL;
