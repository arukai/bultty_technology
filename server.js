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

// Дерекқор кестесін автоматты түрде құру
async function initDB() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS items (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        quantity INTEGER NOT NULL DEFAULT 0
      );
    `);
    console.log('Table "items" is ready');
  } catch (err) {
    console.error('Error creating table:', err.message);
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

// --- REST API МАРШРУТТАРЫ ---

// GET All
app.get('/api/items', async (req, res) => {
  try {
    const r = await pool.query('SELECT * FROM items ORDER BY id');
    res.json(r.rows);
  } catch (err) {
    console.error('Database error:', err.message);
    res.status(500).json({ error: 'Сервердің ішкі қатесі' });
  }
});

// GET by ID
app.get('/api/items/:id', async (req, res) => {
  try {
    const r = await pool.query('SELECT * FROM items WHERE id=$1', [req.params.id]);
    if (r.rows.length === 0) {
      return res.status(404).json({ error: 'Тауар табылмады' });
    }
    res.json(r.rows[0]);
  } catch (err) {
    console.error('Database error:', err.message);
    res.status(500).json({ error: 'Сервердің ішкі қатесі' });
  }
});

// POST - Жаңа тауар қосу
app.post('/api/items', async (req, res) => {
  const { name, quantity } = req.body;
  if (!name || typeof name !== 'string' || !name.trim() || quantity === undefined || quantity === '' || Number(quantity) < 0) {
    return res.status(400).json({ error: 'Тауар атауы және саны (0 немесе одан көп) міндетті' });
  }

  try {
    const r = await pool.query(
      'INSERT INTO items (name, quantity) VALUES ($1, $2) RETURNING *',
      [name.trim(), Number(quantity)]
    );
    res.status(201).json(r.rows[0]);
  } catch (err) {
    console.error('Database error:', err.message);
    res.status(500).json({ error: 'Сервердің ішкі қатесі' });
  }
});

// PUT - Тауарды жаңарту (9-шы практика талабы)
app.put('/api/items/:id', async (req, res) => {
  const { name, quantity } = req.body;
  if (!name || typeof name !== 'string' || !name.trim() || quantity === undefined || quantity === '' || Number(quantity) < 0) {
    return res.status(400).json({ error: 'Тауар атауы және саны (0 немесе одан көп) міндетті' });
  }

  try {
    const r = await pool.query(
      'UPDATE items SET name=$1, quantity=$2 WHERE id=$3 RETURNING *',
      [name.trim(), Number(quantity), req.params.id]
    );
    if (r.rows.length === 0) {
      return res.status(404).json({ error: 'Тауар табылмады' });
    }
    res.json(r.rows[0]);
  } catch (err) {
    console.error('Database error:', err.message);
    res.status(500).json({ error: 'Сервердің ішкі қатесі' });
  }
});

// DELETE - Тауарды өшіру (8-ші практика талабы)
app.delete('/api/items/:id', async (req, res) => {
  try {
    const r = await pool.query('DELETE FROM items WHERE id=$1 RETURNING *', [req.params.id]);
    if (r.rows.length === 0) {
      return res.status(404).json({ error: 'Тауар табылмады' });
    }
    res.json({ message: 'Тауар өшірілді', deletedItem: r.rows[0] });
  } catch (err) {
    console.error('Database error:', err.message);
    res.status(500).json({ error: 'Сервердің ішкі қатесі' });
  }
});

app.listen(PORT, () => {
  console.log(`Server started on port ${PORT}`);
});
