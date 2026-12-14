-- Haushalts-Module: Aufgaben, Einkauf, Kalender/Termine, Rezepte, Budget, KI

-- ---------- Aufgaben (Putzplan mit Rotation & Punkten) ----------
CREATE TABLE chores (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title         text NOT NULL,
  notes         text NOT NULL DEFAULT '',
  emoji         text NOT NULL DEFAULT '',
  points        int  NOT NULL DEFAULT 1 CHECK (points BETWEEN 0 AND 100),
  repeat_every  int  CHECK (repeat_every IS NULL OR repeat_every BETWEEN 1 AND 365),
  repeat_unit   text CHECK (repeat_unit IS NULL OR repeat_unit IN ('day', 'week', 'month')),
  rotation      uuid[] NOT NULL DEFAULT '{}',      -- Reihenfolge der Mitglieder
  assignee      uuid REFERENCES users(id) ON DELETE SET NULL,
  due_date      date,
  done          boolean NOT NULL DEFAULT false,      -- nur für einmalige Aufgaben
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE chore_completions (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chore_id  uuid REFERENCES chores(id) ON DELETE SET NULL,
  title     text NOT NULL,
  user_id   uuid REFERENCES users(id) ON DELETE CASCADE,
  points    int NOT NULL,
  done_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chore_completions_done ON chore_completions (done_at);

-- ---------- Einkauf ----------
CREATE TABLE shopping_lists (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  emoji      text NOT NULL DEFAULT '🛒',
  sort       int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shopping_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id     uuid NOT NULL REFERENCES shopping_lists(id) ON DELETE CASCADE,
  name        text NOT NULL,
  quantity    text NOT NULL DEFAULT '',
  category    text NOT NULL DEFAULT 'Sonstiges',
  checked     boolean NOT NULL DEFAULT false,
  checked_at  timestamptz,
  added_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shopping_items_list ON shopping_items (list_id, checked);

INSERT INTO shopping_lists (name, emoji, sort) VALUES ('Einkauf', '🛒', 0);

-- ---------- Termine (eigene) ----------
CREATE TABLE events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title        text NOT NULL,
  description  text NOT NULL DEFAULT '',
  location     text NOT NULL DEFAULT '',
  category     text NOT NULL DEFAULT 'termin',
  start_at     timestamptz NOT NULL,
  end_at       timestamptz NOT NULL,
  all_day      boolean NOT NULL DEFAULT false,
  participants uuid[] NOT NULL DEFAULT '{}',
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_start ON events (start_at);

-- ---------- externe Kalender (Handy-Kalender über iCloud/Google/Outlook/Nextcloud) ----------
CREATE TABLE calendar_sources (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         text NOT NULL,
  color        text NOT NULL DEFAULT '#0ea5e9',
  kind         text NOT NULL CHECK (kind IN ('ics', 'caldav')),
  url          text NOT NULL,
  username     text NOT NULL DEFAULT '',
  password_enc text,
  shared       boolean NOT NULL DEFAULT true,        -- für alle im Haushalt sichtbar
  last_sync    timestamptz,
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE calendar_cache (
  source_id   uuid NOT NULL REFERENCES calendar_sources(id) ON DELETE CASCADE,
  uid         text NOT NULL,
  start_at    timestamptz NOT NULL,
  end_at      timestamptz NOT NULL,
  all_day     boolean NOT NULL DEFAULT false,
  title       text NOT NULL,
  location    text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  PRIMARY KEY (source_id, uid, start_at)
);
CREATE INDEX calendar_cache_start ON calendar_cache (start_at);

-- Abo-Link für Handy-Kalender (pro Person, geheim)
ALTER TABLE users ADD COLUMN feed_token text;

-- ---------- Rezepte ----------
CREATE TABLE recipes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title         text NOT NULL,
  description   text NOT NULL DEFAULT '',
  image_url     text NOT NULL DEFAULT '',
  servings      int NOT NULL DEFAULT 2,
  prep_minutes  int,
  cook_minutes  int,
  ingredients   jsonb NOT NULL DEFAULT '[]',   -- [{amount, unit, name}]
  steps         jsonb NOT NULL DEFAULT '[]',   -- [text]
  tags          text[] NOT NULL DEFAULT '{}',
  source_url    text NOT NULL DEFAULT '',
  favorite      boolean NOT NULL DEFAULT false,
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- ---------- Budget ----------
CREATE TABLE budget_categories (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  emoji         text NOT NULL DEFAULT '💶',
  color         text NOT NULL DEFAULT '#6366f1',
  monthly_limit numeric(12, 2),
  sort          int NOT NULL DEFAULT 0
);

CREATE TABLE transactions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  amount       numeric(12, 2) NOT NULL,          -- negativ = Ausgabe, positiv = Einnahme
  description  text NOT NULL DEFAULT '',
  category_id  uuid REFERENCES budget_categories(id) ON DELETE SET NULL,
  booked_on    date NOT NULL DEFAULT current_date,
  paid_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX transactions_booked ON transactions (booked_on);

INSERT INTO budget_categories (name, emoji, color, sort) VALUES
  ('Lebensmittel', '🥦', '#22c55e', 0),
  ('Haushalt', '🧽', '#14b8a6', 1),
  ('Wohnen', '🏠', '#6366f1', 2),
  ('Mobilität', '🚗', '#0ea5e9', 3),
  ('Freizeit', '🎉', '#ec4899', 4),
  ('Gesundheit', '💊', '#ef4444', 5),
  ('Sonstiges', '💶', '#94a3b8', 6);
