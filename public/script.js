const API_URL = '/api/items';
const LOW_STOCK = 15;

// DOM элементтері
const statusBanner = document.getElementById('status-banner');
const loadingState = document.getElementById('loading-state');
const emptyState = document.getElementById('empty-state');
const tableWrapper = document.getElementById('table-wrapper');
const itemsTbody = document.getElementById('items-tbody');

const addForm = document.getElementById('add-form');
const addNameInput = document.getElementById('add-name');
const addQuantityInput = document.getElementById('add-quantity');

const editSection = document.getElementById('edit-section');
const editForm = document.getElementById('edit-form');
const editIdInput = document.getElementById('edit-id');
const editIdLabel = document.getElementById('edit-id-label');
const editNameInput = document.getElementById('edit-name');
const editQuantityInput = document.getElementById('edit-quantity');
const cancelEditBtn = document.getElementById('cancel-edit');
const refreshBtn = document.getElementById('refresh-btn');
const searchInput = document.getElementById('search');

const confirmDialog = document.getElementById('confirm-dialog');
const confirmText = document.getElementById('confirm-text');
const confirmYes = document.getElementById('confirm-yes');
const confirmNo = document.getElementById('confirm-no');

let allItems = [];      // сервер қайтарған тізім (ID-лер базадан)
let lastAddedId = null; // жаңа қосылған жолды бөлектеу үшін
let toastTimer;

// Хабарлама
function showMessage(text, type = 'success') {
  statusBanner.textContent = text;
  statusBanner.className = `toast ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => statusBanner.classList.add('hidden'), 3500);
}

function validateFields(name, quantity) {
  if (!name || name.trim().length < 2) return 'Тауар атауын енгізіңіз (кемінде 2 таңба).';
  if (quantity === '' || quantity === null || isNaN(quantity) || Number(quantity) < 0) {
    return 'Тауар санын дұрыс енгізіңіз (0 немесе одан көп сан).';
  }
  return null;
}

// GET — Барлық тауарларды жүктеу
async function loadItems() {
  loadingState.classList.remove('hidden');
  emptyState.classList.add('hidden');
  tableWrapper.classList.add('hidden');

  try {
    const response = await fetch(API_URL);
    if (!response.ok) throw new Error(`Сервер қатесі: ${response.status}`);
    allItems = await response.json();
    render();
  } catch (error) {
    showMessage(`Деректерді жүктеу мүмкін болмады: ${error.message}`, 'error');
  } finally {
    loadingState.classList.add('hidden');
  }
}

// Статистика
function updateStats() {
  document.getElementById('stat-kinds').textContent = allItems.length;
  document.getElementById('stat-total').textContent =
    allItems.reduce((sum, i) => sum + Number(i.quantity), 0);
  document.getElementById('stat-low').textContent =
    allItems.filter((i) => i.quantity < LOW_STOCK).length;
}

function statusBadge(q) {
  if (q === 0) return '<span class="badge out">Таусылды</span>';
  if (q < LOW_STOCK) return '<span class="badge low">Аз қалды</span>';
  return '<span class="badge ok">Жеткілікті</span>';
}

// Кестені салу. № бағаны — ID емес, тізімдегі реттік нөмір (1, 2, 3...)
function render() {
  updateStats();
  itemsTbody.innerHTML = '';

  if (allItems.length === 0) {
    emptyState.textContent = 'Қоймада әзірге тауарлар жоқ.';
    emptyState.classList.remove('hidden');
    tableWrapper.classList.add('hidden');
    return;
  }

  const q = searchInput.value.trim().toLowerCase();
  // реттік нөмір толық тізім бойынша беріледі, іздеу оны бұзбайды
  const rows = allItems
    .map((item, index) => ({ item, number: index + 1 }))
    .filter(({ item }) => item.name.toLowerCase().includes(q));

  if (rows.length === 0) {
    emptyState.textContent = 'Ештеңе табылмады.';
    emptyState.classList.remove('hidden');
    tableWrapper.classList.add('hidden');
    return;
  }

  emptyState.classList.add('hidden');
  tableWrapper.classList.remove('hidden');

  rows.forEach(({ item, number }) => {
    const tr = document.createElement('tr');
    tr.dataset.id = item.id;
    if (item.id === lastAddedId) tr.classList.add('added');
    tr.innerHTML = `
      <td class="num">${number}</td>
      <td>${escapeHtml(item.name)}</td>
      <td>${item.quantity} дана</td>
      <td>${statusBadge(item.quantity)}</td>
      <td class="actions-cell">
        <button class="btn btn-sm btn-edit" data-action="edit">Өзгерту</button>
        <button class="btn btn-sm btn-delete" data-action="delete">Өшіру</button>
      </td>
    `;
    itemsTbody.appendChild(tr);
  });
  lastAddedId = null;
}

// Батырмалар (event delegation — inline onclick қажет емес)
itemsTbody.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const tr = btn.closest('tr');
  const id = Number(tr.dataset.id);
  const index = allItems.findIndex((i) => i.id === id);
  if (index === -1) return;
  if (btn.dataset.action === 'edit') startEdit(allItems[index], index + 1);
  else askDelete(allItems[index], index + 1, tr);
});

// POST — Жаңа тауар қосу
addForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = addNameInput.value;
  const quantity = addQuantityInput.value;

  const validationError = validateFields(name, quantity);
  if (validationError) return showMessage(validationError, 'error');

  try {
    const response = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim(), quantity: Number(quantity) })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Тауарды қосу қатесі');

    addForm.reset();
    lastAddedId = data.id;
    showMessage('Жаңа тауар сәтті қосылды!', 'success');
    await loadItems();
  } catch (error) {
    showMessage(error.message, 'error');
  }
});

// PUT — Өңдеу
function startEdit(item, number) {
  editIdInput.value = item.id;      // нақты ID жасырын өрісте
  editIdLabel.textContent = number; // көрсетілетіні — реттік нөмір
  editNameInput.value = item.name;
  editQuantityInput.value = item.quantity;
  editSection.classList.remove('hidden');
  editSection.scrollIntoView({ behavior: 'smooth' });
}

cancelEditBtn.addEventListener('click', () => {
  editSection.classList.add('hidden');
  editForm.reset();
});

editForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = editIdInput.value;
  const number = editIdLabel.textContent;
  const name = editNameInput.value;
  const quantity = editQuantityInput.value;

  const validationError = validateFields(name, quantity);
  if (validationError) return showMessage(validationError, 'error');

  try {
    const response = await fetch(`${API_URL}/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim(), quantity: Number(quantity) })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Жаңарту қатесі');

    editSection.classList.add('hidden');
    editForm.reset();
    showMessage(`№${number} тауары сәтті жаңартылды!`, 'success');
    await loadItems();
  } catch (error) {
    showMessage(error.message, 'error');
  }
});

// DELETE — растау диалогы арқылы
let pendingDelete = null;

function askDelete(item, number, tr) {
  pendingDelete = { item, number, tr };
  confirmText.textContent = `№${number} «${item.name}» тауарын өшіруге сенімдісіз бе?`;
  confirmDialog.showModal();
}

confirmNo.addEventListener('click', () => confirmDialog.close());

confirmYes.addEventListener('click', async () => {
  confirmDialog.close();
  if (!pendingDelete) return;
  const { item, number, tr } = pendingDelete;
  pendingDelete = null;

  try {
    const response = await fetch(`${API_URL}/${item.id}`, { method: 'DELETE' });
    if (!response.ok) {
      const data = await response.json();
      throw new Error(data.error || 'Өшіру қатесі');
    }
    tr.classList.add('removing');
    await new Promise((r) => setTimeout(r, 350));
    showMessage(`№${number} тауары өшірілді.`, 'success');
    await loadItems(); // нөмірлер қайта 1, 2, 3... болып қайта есептеледі
  } catch (error) {
    showMessage(error.message, 'error');
  }
});

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

searchInput.addEventListener('input', render);
refreshBtn.addEventListener('click', loadItems);

loadItems();
