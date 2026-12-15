const API = '/api';
const LOW_STOCK = 15;
const $ = (id) => document.getElementById(id);

const state = { page: 1, limit: 10, order: 'asc', items: [], categories: [], tab: 'items' };
let toastTimer, lastAddedId = null, pendingConfirm = null, searchTimer;

const fmtMoney = (n) => Number(n).toLocaleString('ru-RU', { maximumFractionDigits: 2 });
const fmtDate = (d) => new Date(d).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
const escapeHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function showMessage(text, type = 'success') {
  const b = $('status-banner');
  b.textContent = text;
  b.className = `toast ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => b.classList.add('hidden'), 3500);
}

async function api(path, method = 'GET', body) {
  const res = await fetch(API + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Сервер қатесі: ${res.status}`);
  return data;
}

function validate(name, quantity, price) {
  if (!name || name.trim().length < 2) return 'Тауар атауын енгізіңіз (кемінде 2 таңба).';
  if (quantity === '' || !Number.isInteger(Number(quantity)) || Number(quantity) < 0) return 'Саны — 0 немесе одан көп бүтін сан болуы керек.';
  if (price !== '' && Number(price) < 0) return 'Бағасы теріс болмауы керек.';
  return null;
}

/* ---------- Санаттар ---------- */
async function loadCategories() {
  state.categories = await api('/categories');
  const opts = state.categories.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  const cur = $('filter-category').value;
  $('add-category').innerHTML = `<option value="">— Санатсыз —</option>${opts}`;
  $('edit-category').innerHTML = `<option value="">— Санатсыз —</option>${opts}`;
  $('filter-category').innerHTML = `<option value="">Барлық санаттар</option>${opts}<option value="none">Санатсыз</option>`;
  $('filter-category').value = cur;
}

document.querySelector('.btn-add-cat').addEventListener('click', async () => {
  const name = prompt('Жаңа санат атауы:');
  if (!name) return;
  try {
    const c = await api('/categories', 'POST', { name });
    await loadCategories();
    $('add-category').value = c.id;
    showMessage(`Санат «${c.name}» қосылды.`);
  } catch (e) { showMessage(e.message, 'error'); }
});

/* ---------- Статистика ---------- */
async function loadStats() {
  try {
    const s = await api('/stats');
    $('stat-kinds').textContent = s.kinds;
    $('stat-total').textContent = s.total_qty;
    $('stat-value').textContent = fmtMoney(s.total_value);
    $('stat-low').textContent = s.low;
    const trash = $('trash-count');
    trash.textContent = s.trash;
    trash.dataset.n = s.trash;
    const max = Math.max(1, ...s.categories.map((c) => c.qty));
    $('cat-bars').innerHTML = s.categories.length
      ? s.categories.map((c) => `
        <div class="cat-row"><span>${escapeHtml(c.name)}</span>
          <div class="cat-bar"><span style="width:${(c.qty / max) * 100}%"></span></div>
          <span class="muted">${c.qty} дана · ${c.kinds} түр</span></div>`).join('')
      : '<div class="muted">Деректер жоқ</div>';
  } catch (e) { /* статистика маңызды емес */ }
}

/* ---------- Тауарлар ---------- */
function statusBadge(q) {
  if (q === 0) return '<span class="badge out">Таусылды</span>';
  if (q < LOW_STOCK) return '<span class="badge low">Аз қалды</span>';
  return '<span class="badge ok">Жеткілікті</span>';
}

async function loadItems() {
  $('loading-state').classList.remove('hidden');
  $('empty-state').classList.add('hidden');
  $('table-wrapper').classList.add('hidden');
  const p = new URLSearchParams({
    q: $('search').value.trim(), category: $('filter-category').value,
    sort: $('sort').value, order: state.order, page: state.page, limit: state.limit
  });
  try {
    const d = await api(`/items?${p}`);
    if (d.page > d.pages) { state.page = d.pages; return loadItems(); } // соңғы бет бос қалса
    state.items = d.items;
    renderItems(d);
  } catch (e) {
    showMessage(`Деректерді жүктеу мүмкін болмады: ${e.message}`, 'error');
  } finally {
    $('loading-state').classList.add('hidden');
  }
}

function renderItems(d) {
  const tbody = $('items-tbody');
  tbody.innerHTML = '';
  const filtered = $('search').value.trim() || $('filter-category').value;
  if (d.total === 0) {
    $('empty-state').textContent = filtered ? 'Ештеңе табылмады.' : 'Қоймада әзірге тауарлар жоқ.';
    $('empty-state').classList.remove('hidden');
    $('pager').innerHTML = '';
    return;
  }
  $('table-wrapper').classList.remove('hidden');
  const offset = (d.page - 1) * d.limit;
  d.items.forEach((item, i) => {
    const tr = document.createElement('tr');
    tr.dataset.id = item.id;
    if (item.id === lastAddedId) tr.classList.add('added');
    tr.innerHTML = `
      <td class="num">${offset + i + 1}</td>
      <td>${escapeHtml(item.name)}</td>
      <td>${item.category ? escapeHtml(item.category) : '<span class="muted">—</span>'}</td>
      <td>${fmtMoney(item.price)} ₸</td>
      <td><span class="qty-ctl">
        <button class="qty-btn" data-action="dec" title="−1">−</button>
        <b>${item.quantity}</b>
        <button class="qty-btn" data-action="inc" title="+1">+</button></span></td>
      <td>${statusBadge(item.quantity)}</td>
      <td class="muted">${fmtDate(item.created_at)}</td>
      <td class="actions-cell">
        <button class="btn btn-sm btn-edit" data-action="edit">Өзгерту</button>
        <button class="btn btn-sm btn-delete" data-action="delete">Өшіру</button>
      </td>`;
    tbody.appendChild(tr);
  });
  lastAddedId = null;
  $('pager').innerHTML = `
    <button class="btn btn-outline" data-page="${d.page - 1}" ${d.page <= 1 ? 'disabled' : ''}>← Алдыңғы</button>
    <span class="muted">${d.page} / ${d.pages} бет · барлығы ${d.total}</span>
    <button class="btn btn-outline" data-page="${d.page + 1}" ${d.page >= d.pages ? 'disabled' : ''}>Келесі →</button>`;
}

$('pager').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-page]');
  if (!b || b.disabled) return;
  state.page = Number(b.dataset.page);
  loadItems();
});

$('items-tbody').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const tr = btn.closest('tr');
  const id = Number(tr.dataset.id);
  const item = state.items.find((i) => i.id === id);
  if (!item) return;
  const number = tr.querySelector('.num').textContent;
  const a = btn.dataset.action;
  if (a === 'edit') return startEdit(item, number);
  if (a === 'delete') {
    return askConfirm('Себетке жіберу', `№${number} «${item.name}» тауары себетке жіберіледі. Кейін қалпына келтіруге болады.`, async () => {
      await api(`/items/${id}`, 'DELETE');
      tr.classList.add('removing');
      await new Promise((r) => setTimeout(r, 350));
      showMessage(`№${number} тауары себетке жіберілді.`);
      refreshAll();
    });
  }
  try { // inc / dec
    await api(`/items/${id}/quantity`, 'PATCH', { delta: a === 'inc' ? 1 : -1 });
    refreshAll();
  } catch (err) { showMessage(err.message, 'error'); }
});

/* ---------- Қосу ---------- */
$('add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('add-name').value, quantity = $('add-quantity').value, price = $('add-price').value;
  const err = validate(name, quantity, price);
  if (err) return showMessage(err, 'error');
  try {
    const d = await api('/items', 'POST', {
      name, quantity: Number(quantity), price: Number(price || 0), category_id: $('add-category').value || null
    });
    $('add-form').reset();
    lastAddedId = d.id;
    // жаңа тауарды көрсету үшін соңғы бетке өту
    $('sort').value = 'id'; state.order = 'asc'; $('order-btn').textContent = '↑';
    $('search').value = ''; $('filter-category').value = '';
    const all = await api('/items?limit=' + state.limit);
    state.page = all.pages;
    showMessage('Жаңа тауар сәтті қосылды!');
    refreshAll();
  } catch (e2) { showMessage(e2.message, 'error'); }
});

/* ---------- Өңдеу ---------- */
function startEdit(item, number) {
  $('edit-id').value = item.id;
  $('edit-id-label').textContent = number;
  $('edit-name').value = item.name;
  $('edit-quantity').value = item.quantity;
  $('edit-price').value = item.price;
  $('edit-category').value = item.category_id ?? '';
  $('edit-section').classList.remove('hidden');
  $('edit-section').scrollIntoView({ behavior: 'smooth' });
}
$('cancel-edit').addEventListener('click', () => { $('edit-section').classList.add('hidden'); $('edit-form').reset(); });

$('edit-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('edit-id').value, number = $('edit-id-label').textContent;
  const name = $('edit-name').value, quantity = $('edit-quantity').value, price = $('edit-price').value;
  const err = validate(name, quantity, price);
  if (err) return showMessage(err, 'error');
  try {
    await api(`/items/${id}`, 'PUT', {
      name, quantity: Number(quantity), price: Number(price || 0), category_id: $('edit-category').value || null
    });
    $('edit-section').classList.add('hidden');
    $('edit-form').reset();
    showMessage(`№${number} тауары жаңартылды!`);
    refreshAll();
  } catch (e2) { showMessage(e2.message, 'error'); }
});

/* ---------- Растау диалогы ---------- */
function askConfirm(title, text, onYes) {
  pendingConfirm = onYes;
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-dialog').showModal();
}
$('confirm-no').addEventListener('click', () => $('confirm-dialog').close());
$('confirm-yes').addEventListener('click', async () => {
  $('confirm-dialog').close();
  const fn = pendingConfirm; pendingConfirm = null;
  try { if (fn) await fn(); } catch (e) { showMessage(e.message, 'error'); }
});

/* ---------- Журнал ---------- */
const ACTIONS = { create: 'Қосылды', edit: 'Өзгертілді', in: 'Кіріс (+)', out: 'Шығыс (−)', delete: 'Себетке', restore: 'Қалпына келді' };
async function loadLog() {
  const rows = await api('/log?limit=100');
  $('log-empty').classList.toggle('hidden', rows.length > 0);
  $('log-tbody').innerHTML = rows.map((r) => `
    <tr><td class="muted">${fmtDate(r.created_at)}</td><td>${escapeHtml(r.item_name)}</td>
    <td>${ACTIONS[r.action] || r.action}</td>
    <td class="${r.delta > 0 ? 'd-plus' : r.delta < 0 ? 'd-minus' : ''}">${r.delta > 0 ? '+' : ''}${r.delta}</td>
    <td>${r.quantity_after ?? '—'}</td></tr>`).join('');
}

/* ---------- Себет ---------- */
async function loadTrash() {
  const rows = await api('/trash');
  $('trash-empty').classList.toggle('hidden', rows.length > 0);
  $('trash-tbody').innerHTML = rows.map((r) => `
    <tr data-id="${r.id}" data-name="${escapeHtml(r.name)}"><td>${escapeHtml(r.name)}</td>
    <td>${r.category ? escapeHtml(r.category) : '—'}</td><td>${r.quantity} дана</td>
    <td class="muted">${fmtDate(r.deleted_at)}</td>
    <td class="actions-cell">
      <button class="btn btn-sm btn-restore" data-action="restore">Қалпына келтіру</button>
      <button class="btn btn-sm btn-delete" data-action="purge">Біржола</button></td></tr>`).join('');
}
$('trash-tbody').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const tr = btn.closest('tr'), id = tr.dataset.id, name = tr.dataset.name;
  if (btn.dataset.action === 'restore') {
    api(`/items/${id}/restore`, 'POST').then(() => { showMessage(`«${name}» қалпына келтірілді.`); refreshAll(); })
      .catch((err) => showMessage(err.message, 'error'));
  } else {
    askConfirm('Біржола өшіру', `«${name}» біржола өшіріледі. Қайтару мүмкін емес!`, async () => {
      await api(`/items/${id}/purge`, 'DELETE');
      showMessage('Біржола өшірілді.');
      refreshAll();
    });
  }
});

/* ---------- Табтар, сүзгілер ---------- */
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
  state.tab = t.dataset.tab;
  ['items', 'log', 'trash'].forEach((n) => $(`tab-${n}`).classList.toggle('hidden', n !== state.tab));
  refreshAll();
}));

function resetAndLoad() { state.page = 1; loadItems(); }
$('search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(resetAndLoad, 300); });
$('filter-category').addEventListener('change', resetAndLoad);
$('sort').addEventListener('change', resetAndLoad);
$('order-btn').addEventListener('click', () => {
  state.order = state.order === 'asc' ? 'desc' : 'asc';
  $('order-btn').textContent = state.order === 'asc' ? '↑' : '↓';
  resetAndLoad();
});
$('refresh-btn').addEventListener('click', refreshAll);

function refreshAll() {
  loadStats();
  if (state.tab === 'items') loadItems();
  else if (state.tab === 'log') loadLog().catch((e) => showMessage(e.message, 'error'));
  else loadTrash().catch((e) => showMessage(e.message, 'error'));
}

loadCategories().catch(() => {}).finally(refreshAll);
