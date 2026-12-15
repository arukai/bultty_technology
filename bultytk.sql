-- Қойма дерекқоры (сервер іске қосылғанда осы құрылымды өзі де жасайды)
CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS items (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0 CONSTRAINT items_qty_nonneg CHECK (quantity >= 0),
  price NUMERIC(12,2) NOT NULL DEFAULT 0,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ            -- NULL = белсенді, бос емес = себетте
);

CREATE TABLE IF NOT EXISTS stock_log (
  id SERIAL PRIMARY KEY,
  item_id INTEGER,
  item_name VARCHAR(255),
  action VARCHAR(20) NOT NULL,      -- create | edit | in | out | delete | restore
  delta INTEGER NOT NULL DEFAULT 0,
  quantity_after INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_items_name ON items (lower(name));
CREATE INDEX IF NOT EXISTS idx_items_cat ON items (category_id);
CREATE INDEX IF NOT EXISTS idx_log_created ON stock_log (created_at DESC);

INSERT INTO categories (name) VALUES
  ('Электроника'), ('Кеңсе тауарлары'), ('Аксессуарлар'), ('Басқа')
ON CONFLICT (name) DO NOTHING;
