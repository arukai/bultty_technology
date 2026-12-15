const express = require('express');
const path = require('path');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;
const STUDENT_VARIANT = process.env.STUDENT_VARIANT || '5';

// 1. Қауіпсіз конфигурация
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Дерекқор құрылымы және миграция (бар кестені бұзбайды)
async function initDB() {
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS categories (
      id SERIAL PRIMARY KEY, name VARCHAR(100) UNIQUE NOT NULL)`);
    await pool.query(`CREATE TABLE IF NOT EXISTS items (
      id SERIAL PRIMARY KEY, name VARCHAR(255) NOT NULL, quantity INTEGER NOT NULL DEFAULT 0)`);
    await pool.query(`ALTER TABLE items
      ADD COLUMN IF NOT EXISTS category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS price NUMERIC(12,2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`);
    await pool.query('ALTER TABLE items DROP CONSTRAINT IF EXISTS items_qty_nonneg');
    await pool.query('ALTER TABLE items ADD CONSTRAINT items_qty_nonneg CHECK (quantity >= 0)');
    await pool.query(`CREATE TABLE IF NOT EXISTS stock_log (
      id SERIAL PRIMARY KEY, item_id INTEGER, item_name VARCHAR(255),
      action VARCHAR(20) NOT NULL, delta INTEGER NOT NULL DEFAULT 0,
      quantity_after INTEGER, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await pool.query('CREATE INDEX IF NOT EXISTS idx_items_name ON items (lower(name))');
    await pool.query('CREATE INDEX IF NOT EXISTS idx_items_cat ON items (category_id)');
    await pool.query('CREATE INDEX IF NOT EXISTS idx_log_created ON stock_log (created_at DESC)');
    const c = await pool.query('SELECT 1 FROM categories LIMIT 1');
    if (c.rowCount === 0) {
      await pool.query(`INSERT INTO categories (name) VALUES
        ('Электроника'), ('Кеңсе тауарлары'), ('Аксессуарлар'), ('Басқа')`);
    }
    console.log('Database is ready');
  } catch (err) {
    console.error('Error initializing DB:', err.message);
  }
}
initDB();

app.use(express.json());
// Статикалық файлдарды (HTML, CSS, JS) қосу
app.use(express.static(path.join(__dirname, 'public')));

// 8. Журналдау (Логирование)
app.use((req, res, next) => {
  console.log(new Date().toISOString(), req.method, req.url);
  next();
});

// 7. /health endpoints
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    time: new Date().toISOString()
  });
});

app.get('/health/db', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).json({ status: 'ok', database: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'degraded', database: 'unavailable' });
  }
});

app.get('/info', (req, res) => {
  res.json({
    status: 'ok',
    variant: STUDENT_VARIANT,
    project: 'Қойманы басқару',
  });
});

// --- REST API ---
const SORTS = ['id', 'name', 'quantity', 'price', 'created_at'];
const SELECT = `SELECT i.*, c.name AS category FROM items i LEFT JOIN categories c ON c.id = i.category_id`;
const fail = (res, err) => {
  console.error('Database error:', err.message);
  res.status(500).json({ error: 'Сервердің ішкі қатесі' });
};

function parseItem(b = {}) {
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const quantity = Number(b.quantity);
  const price = b.price === undefined || b.price === '' ? 0 : Number(b.price);
  const category_id = b.category_id ? Number(b.category_id) : null;
  if (name.length < 2 || name.length > 255 || b.quantity === '' || !Number.isInteger(quantity) ||
      quantity < 0 || !(price >= 0)) return null;
  return { name, quantity, price, category_id };
}
const BAD = { error: 'Атауы (кемінде 2 таңба), саны (бүтін, ≥0) және бағасы (≥0) дұрыс болуы керек' };

async function logMove(item, action, delta) {
  await pool.query(
    'INSERT INTO stock_log (item_id, item_name, action, delta, quantity_after) VALUES ($1,$2,$3,$4,$5)',
    [item.id, item.name, action, delta, item.quantity]);
}

// Санаттар
app.get('/api/categories', async (req, res) => {
  try { res.json((await pool.query('SELECT * FROM categories ORDER BY name')).rows); }
  catch (e) { fail(res, e); }
});
app.post('/api/categories', async (req, res) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (name.length < 2) return res.status(400).json({ error: 'Санат атауы кемінде 2 таңба' });
  try {
    const r = await pool.query(
      'INSERT INTO categories (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING *', [name]);
    res.status(201).json(r.rows[0]);
  } catch (e) { fail(res, e); }
});

// Тізім: іздеу, санат, сұрыптау, беттеу (барлығы SQL-де)
app.get('/api/items', async (req, res) => {
  try {
    const q = (req.query.q || '').trim();
    const sort = SORTS.includes(req.query.sort) ? req.query.sort : 'id';
    const order = req.query.order === 'desc' ? 'DESC' : 'ASC';
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 100);
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const where = ['i.deleted_at IS NULL'];
    const params = [];
    if (q) { params.push(`%${q}%`); where.push(`i.name ILIKE $${params.length}`); }
    if (req.query.category === 'none') where.push('i.category_id IS NULL');
    else if (req.query.category) { params.push(Number(req.query.category) || 0); where.push(`i.category_id = $${params.length}`); }
    const w = where.join(' AND ');
    const total = Number((await pool.query(`SELECT count(*) FROM items i WHERE ${w}`, params)).rows[0].count);
    const r = await pool.query(
      `${SELECT} WHERE ${w} ORDER BY i.${sort} ${order}, i.id LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params);
    res.json({ items: r.rows, total, page, limit, pages: Math.max(Math.ceil(total / limit), 1) });
  } catch (e) { fail(res, e); }
});

app.get('/api/items/:id', async (req, res) => {
  try {
    const r = await pool.query(`${SELECT} WHERE i.id=$1 AND i.deleted_at IS NULL`, [req.params.id]);
    if (!r.rows.length) return res.status(404).json({ error: 'Тауар табылмады' });
    res.json(r.rows[0]);
  } catch (e) { fail(res, e); }
});

app.post('/api/items', async (req, res) => {
  const d = parseItem(req.body);
  if (!d) return res.status(400).json(BAD);
  try {
    const r = await pool.query(
      'INSERT INTO items (name, quantity, price, category_id) VALUES ($1,$2,$3,$4) RETURNING *',
      [d.name, d.quantity, d.price, d.category_id]);
    await logMove(r.rows[0], 'create', d.quantity);
    res.status(201).json(r.rows[0]);
  } catch (e) { fail(res, e); }
});

app.put('/api/items/:id', async (req, res) => {
  const d = parseItem(req.body);
  if (!d) return res.status(400).json(BAD);
  try {
    const old = await pool.query('SELECT quantity FROM items WHERE id=$1 AND deleted_at IS NULL', [req.params.id]);
    if (!old.rows.length) return res.status(404).json({ error: 'Тауар табылмады' });
    const r = await pool.query(
      `UPDATE items SET name=$1, quantity=$2, price=$3, category_id=$4, updated_at=now()
       WHERE id=$5 RETURNING *`, [d.name, d.quantity, d.price, d.category_id, req.params.id]);
    await logMove(r.rows[0], 'edit', d.quantity - old.rows[0].quantity);
    res.json(r.rows[0]);
  } catch (e) { fail(res, e); }
});

// Санын тез өзгерту (+/−), атомарлы
app.patch('/api/items/:id/quantity', async (req, res) => {
  const delta = Number(req.body.delta);
  if (!Number.isInteger(delta) || delta === 0) return res.status(400).json({ error: 'delta бүтін сан болуы керек' });
  try {
    const r = await pool.query(
      `UPDATE items SET quantity = quantity + $1, updated_at = now()
       WHERE id=$2 AND deleted_at IS NULL AND quantity + $1 >= 0 RETURNING *`, [delta, req.params.id]);
    if (!r.rows.length) {
      const ex = await pool.query('SELECT 1 FROM items WHERE id=$1 AND deleted_at IS NULL', [req.params.id]);
      return ex.rows.length ? res.status(400).json({ error: 'Саны 0-ден кем болмайды' })
                           : res.status(404).json({ error: 'Тауар табылмады' });
    }
    await logMove(r.rows[0], delta > 0 ? 'in' : 'out', delta);
    res.json(r.rows[0]);
  } catch (e) { fail(res, e); }
});

// Себетке жіберу (soft delete)
app.delete('/api/items/:id', async (req, res) => {
  try {
    const r = await pool.query(
      'UPDATE items SET deleted_at=now() WHERE id=$1 AND deleted_at IS NULL RETURNING *', [req.params.id]);
    if (!r.rows.length) return res.status(404).json({ error: 'Тауар табылмады' });
    await logMove(r.rows[0], 'delete', -r.rows[0].quantity);
    res.json({ message: 'Тауар себетке жіберілді', deletedItem: r.rows[0] });
  } catch (e) { fail(res, e); }
});

app.get('/api/trash', async (req, res) => {
  try { res.json((await pool.query(`${SELECT} WHERE i.deleted_at IS NOT NULL ORDER BY i.deleted_at DESC`)).rows); }
  catch (e) { fail(res, e); }
});
app.post('/api/items/:id/restore', async (req, res) => {
  try {
    const r = await pool.query(
      'UPDATE items SET deleted_at=NULL, updated_at=now() WHERE id=$1 AND deleted_at IS NOT NULL RETURNING *', [req.params.id]);
    if (!r.rows.length) return res.status(404).json({ error: 'Себетте табылмады' });
    await logMove(r.rows[0], 'restore', r.rows[0].quantity);
    res.json(r.rows[0]);
  } catch (e) { fail(res, e); }
});
app.delete('/api/items/:id/purge', async (req, res) => {
  try {
    const r = await pool.query('DELETE FROM items WHERE id=$1 AND deleted_at IS NOT NULL RETURNING id', [req.params.id]);
    if (!r.rows.length) return res.status(404).json({ error: 'Себетте табылмады' });
    res.json({ message: 'Біржола өшірілді' });
  } catch (e) { fail(res, e); }
});

// Журнал
app.get('/api/log', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 50, 200);
    res.json((await pool.query('SELECT * FROM stock_log ORDER BY id DESC LIMIT $1', [limit])).rows);
  } catch (e) { fail(res, e); }
});

// Статистика (GROUP BY)
app.get('/api/stats', async (req, res) => {
  try {
    const t = await pool.query(
      `SELECT count(*)::int AS kinds, COALESCE(sum(quantity),0)::int AS total_qty,
              COALESCE(sum(quantity*price),0)::float AS total_value,
              count(*) FILTER (WHERE quantity < 15)::int AS low
       FROM items WHERE deleted_at IS NULL`);
    const cats = await pool.query(
      `SELECT COALESCE(c.name,'Санатсыз') AS name, count(i.id)::int AS kinds,
              COALESCE(sum(i.quantity),0)::int AS qty
       FROM items i LEFT JOIN categories c ON c.id=i.category_id
       WHERE i.deleted_at IS NULL GROUP BY 1 ORDER BY qty DESC`);
    const tr = await pool.query('SELECT count(*)::int AS n FROM items WHERE deleted_at IS NOT NULL');
    res.json({ ...t.rows[0], trash: tr.rows[0].n, categories: cats.rows });
  } catch (e) { fail(res, e); }
});

// CSV экспорт
app.get('/api/export.csv', async (req, res) => {
  try {
    const r = await pool.query(`${SELECT} WHERE i.deleted_at IS NULL ORDER BY i.id`);
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = ['№,Атауы,Санат,Саны,Бағасы,Қосылған күні'];
    r.rows.forEach((x, n) => lines.push([n + 1, esc(x.name), esc(x.category), x.quantity, x.price, x.created_at.toISOString()].join(',')));
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="stock.csv"' });
    res.send('\ufeff' + lines.join('\n'));
  } catch (e) { fail(res, e); }
});

app.listen(PORT, () => {
  console.log(`Server started on port ${PORT}`);
});
