-- Essensplan: Mahlzeiten je Tag, mit Rezept oder als freier Text (title ist verschlüsselt)
CREATE TABLE meals (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  day         date NOT NULL,
  kind        text NOT NULL DEFAULT 'dinner' CHECK (kind IN ('breakfast', 'lunch', 'dinner')),
  recipe_id   uuid REFERENCES recipes(id) ON DELETE SET NULL,
  title       text NOT NULL,
  servings    int,
  note        text NOT NULL DEFAULT '',
  shopped_at  timestamptz,                    -- Zutaten stehen auf der Einkaufsliste
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX meals_day_idx ON meals (day);
