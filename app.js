/* ===== SOZLAMA: Apps Script "Deploy" dan olingan /exec manzili ===== */
const API_URL = 'https://script.google.com/macros/s/AKfycbzRZ88JOnPArzVxwltaavIbUy7_NLcfYERMswWBk_BEU60yd2V-m-3zXgu53_Rrcq40/exec';

const tg = window.Telegram?.WebApp;
const initData = tg?.initData || '';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

// Ilovaning holati (state)
const state = {
  profile: null,     // foydalanuvchi profili (kasb, rasm)
  products: [],      // saqlangan mahsulotlar
  debts: [],         // barcha qarzlar
  letter: '',        // tanlangan harf filtri
  query: '',         // qidiruv matni
  pick: null,        // qarz oynasida tanlangan mavjud mijoz
  suggest: [],       // taklif qilingan mijozlar ro'yxati
  payTarget: null    // to'lov qilinayotgan qarz
};

/* ===== YORDAMCHILAR ===== */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const som = n => fmt(n) + " so'm";
const firstLetter = name => String(name || '').trim().charAt(0).toUpperCase();

/* ===== MAVZU: Telegram kunduzgi/tungi rejimiga moslashadi ===== */
function applyScheme(scheme) {
  document.documentElement.dataset.theme = scheme === 'dark' ? 'dark' : 'light';
  try {
    if (tg?.isVersionAtLeast?.('6.1')) {
      tg.setHeaderColor('bg_color');
      tg.setBackgroundColor('bg_color');
    }
  } catch (e) { /* eski Telegram versiyalari */ }
}

/** Boshlang'ich mavzuni va o'zgarishlarni kuzatadi */
function initTheme() {
  const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  applyScheme(tg?.colorScheme || (dark ? 'dark' : 'light'));
  tg?.onEvent?.('themeChanged', () => applyScheme(tg.colorScheme));
}

/* ===== XABARLAR ===== */
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), 2600);
}

function showError(msg) {
  const b = $('#errorBox');
  b.textContent = msg;
  b.classList.remove('hidden');
}

/** Tasdiqlash oynasi. Javob true yoki false bo'lib qaytadi */
const ask = msg => new Promise(resolve => {
  if (tg?.showConfirm) tg.showConfirm(msg, resolve);
  else resolve(confirm(msg));
});

/* ===== API ===== */
/**
 * Apps Script ga so'rov yuboradi.
 * @param {string} action - amal nomi
 * @param {Object} payload - parametrlar
 * @return {*} javobdagi data qismi
 */
async function api(action, payload = {}) {
  let res;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      body: JSON.stringify({ action, payload, initData })
    });
  } catch (e) {
    throw new Error("Internetga ulanishda xatolik. Qayta urinib ko'ring");
  }
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'Xatolik yuz berdi');
  return data.data;
}

/* ===== NAVIGATSIYA ===== */
const loaders = {
  'tab-home': () => Promise.all([loadProfile(), loadDashboard()]),
  'tab-sales': () => loadSales(),
  'tab-debts': () => loadDebts(),
  'tab-stats': () => loadStats()
};

/**
 * Tabni ko'rsatadi va uning ma'lumotlarini yangilaydi.
 * @param {string} id - tab elementi ID si
 */
function showTab(id) {
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('active', s.id === id));
  document.querySelectorAll('.nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
  window.scrollTo(0, 0);
  loaders[id]?.().catch(err => toast(err.message));
}

document.querySelectorAll('[data-tab]').forEach(btn =>
  btn.addEventListener('click', () => showTab(btn.dataset.tab)));

/* ===== PROFIL VA KASB ===== */
/** Profil ma'lumotlarini yuklaydi va kasb ro'yxatini to'ldiradi */
async function loadProfile() {
  const p = await api('profile');
  state.profile = p;

  $('#userName').textContent = p.ism;
  const av = $('#avatar');
  if (p.rasm) av.innerHTML = `<img src="${p.rasm}" alt="Profil rasmi">`;
  else av.textContent = (p.ism || '?').charAt(0).toUpperCase();

  $('#profileCard').innerHTML = `
    <div class="info-row"><span>Ism</span><b>${esc(p.ism)}</b></div>
    <div class="info-row"><span>Telegram ID</span><b>${esc(p.telegram_id)}</b></div>
    <div class="info-row"><span>Username</span><b>${p.username ? '@' + esc(p.username) : '—'}</b></div>
    <div class="info-row"><span>Kasb</span><b>${esc(p.kasb || 'Tanlanmagan')}</b></div>
    <div class="info-row"><span>Ro'yxatdan o'tgan</span><b>${esc(p.royxatdan)}</b></div>`;

  $('#kasbSelect').innerHTML =
    '<option value="">— Kasbni tanlang —</option>' +
    p.kasblar.map(k => `<option value="${esc(k)}" ${k === p.kasb ? 'selected' : ''}>${esc(k)}</option>`).join('');

  updateUnitUI();
}

/** Kasb qassob bo'lsa, birlik (kg/dona) tanlovi ko'rsatiladi */
function isQassob() {
  return state.profile?.kasb === 'Qassob';
}

function updateUnitUI() {
  const q = isQassob();
  $('#unitWrap').classList.toggle('hidden', !q);
  if (!q) $('#unitSelect').value = 'dona';
  syncQtyLabel();
}

/** Miqdor yorlig'ini tanlangan birlikka moslaydi */
function syncQtyLabel() {
  const unit = isQassob() && $('#unitSelect').value === 'kg' ? 'kg' : 'dona';
  $('#qtyLabel').firstChild.textContent = 'Miqdor (' + unit + ')\n';
}

$('#kasbSelect').addEventListener('change', async e => {
  const kasb = e.target.value;
  if (!kasb) return toast('Kasbni tanlang');
  try {
    await api('setKasb', { kasb });
    state.profile.kasb = kasb;
    toast('Kasb saqlandi');
    await loadProfile();
  } catch (err) {
    toast(err.message);
  }
});

$('#unitSelect').addEventListener('change', syncQtyLabel);

/* ===== MAHSULOTLAR ===== */
/** Mahsulotlar ro'yxatini yuklaydi va savdo tanlovi hamda profil ro'yxatini yangilaydi */
async function loadProducts() {
  state.products = await api('products');

  const sel = $('#productSelect');
  const cur = sel.value;
  sel.innerHTML = '<option value="">— Mahsulotni tanlang —</option>' +
    state.products.map(p => `<option value="${esc(p.nomi)}">${esc(p.nomi)}</option>`).join('');
  if (cur) sel.value = cur;

  renderProducts();
}

/** Profildagi mahsulotlar ro'yxatini chizadi */
function renderProducts() {
  $('#productsList').innerHTML = state.products.length
    ? state.products.map(p => `
      <div class="item">
        <div class="item-main"><b>${esc(p.nomi)}</b></div>
        <div class="item-side">
          <button class="small-btn danger" data-del-prod="${esc(p.id)}">O'chirish</button>
        </div>
      </div>`).join('')
    : '<p class="empty">Hali mahsulot yo\'q</p>';
}

/**
 * Mahsulotni serverga saqlaydi va ro'yxatni yangilaydi.
 * @param {string} name - mahsulot nomi
 * @return {string} saqlangan nom
 */
async function saveProduct(name) {
  const r = await api('addProduct', { nomi: name });
  await loadProducts();
  return r.product.nomi;
}

// Profil bo'limidan mahsulot qo'shish
$('#addProductBtn').addEventListener('click', async () => {
  const name = $('#newProductInput').value.trim();
  if (!name) return toast('Mahsulot nomini yozing');
  try {
    await saveProduct(name);
    $('#newProductInput').value = '';
    toast('Mahsulot saqlandi');
  } catch (err) {
    toast(err.message);
  }
});

// Profil bo'limidan mahsulotni o'chirish
$('#productsList').addEventListener('click', async e => {
  const id = e.target.closest('[data-del-prod]')?.dataset.delProd;
  if (!id) return;
  if (!(await ask("Mahsulot ro'yxatdan o'chirilsinmi?"))) return;
  try {
    await api('deleteProduct', { id });
    toast("O'chirildi");
    await loadProducts();
  } catch (err) {
    toast(err.message);
  }
});

// Savdo bo'limida yangi mahsulot nomini qo'shish (✏️ tugmasi)
$('#newProdBtn').addEventListener('click', () => {
  $('#newProdRow').classList.toggle('hidden');
});

$('#salesProdSave').addEventListener('click', async () => {
  const name = $('#salesProdInput').value.trim();
  if (!name) return toast('Mahsulot nomini yozing');
  try {
    const saved = await saveProduct(name);
    $('#productSelect').value = saved;
    $('#salesProdInput').value = '';
    $('#newProdRow').classList.add('hidden');
    toast('Mahsulot saqlandi');
  } catch (err) {
    toast(err.message);
  }
});

/* ===== SAVDO ===== */
/** Savdo ro'yxatini yuklaydi (mahsulotlar bilan birga) */
async function loadSales() {
  await loadProducts();
  const list = await api('sales');

  $('#salesList').innerHTML = list.length ? list.map(s => {
    const unit = s.birlik === 'kg' ? 'kg' : 'dona';
    return `
      <div class="item">
        <div class="item-main">
          <b>${esc(s.mahsulot)}</b>
          <small>🗓 ${esc(s.sana)} · ⏰ ${esc(s.vaqt)}</small>
          <small>${esc(s.miqdor)} ${unit} × ${fmt(s.narx)} so'm</small>
          ${s.izoh ? `<small>${esc(s.izoh)}</small>` : ''}
        </div>
        <div class="item-side">
          <b class="green">${fmt(s.jami)}</b>
          <button class="small-btn danger" data-del-sale="${esc(s.id)}">O'chirish</button>
        </div>
      </div>`;
  }).join('') : '<p class="empty">Hozircha savdo yo\'q</p>';
}

// Savdo formasini yuborish
$('#saleForm').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target;
  const btn = form.querySelector('button[type="submit"]');

  const payload = {
    mahsulot: $('#productSelect').value,
    miqdor: form.miqdor.value,
    birlik: $('#unitSelect').value,
    narx: form.narx.value,
    izoh: form.izoh.value
  };
  if (!payload.mahsulot) return toast("Mahsulotni tanlang yoki yangisini qo'shing");

  btn.disabled = true;
  try {
    const r = await api('addSale', payload);
    toast('Saqlandi: ' + som(r.total));
    form.reset();
    form.miqdor.value = 1;
    $('#productSelect').value = '';
    updateUnitUI();
    await Promise.all([loadSales(), loadDashboard()]);
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
});

// Savdo o'chirish
$('#salesList').addEventListener('click', async e => {
  const id = e.target.closest('[data-del-sale]')?.dataset.delSale;
  if (!id) return;
  if (!(await ask("Savdo o'chirilsinmi?"))) return;
  try {
    await api('deleteSale', { id });
    toast("O'chirildi");
    await Promise.all([loadSales(), loadDashboard()]);
  } catch (err) {
    toast(err.message);
  }
});

/* ===== QARZLAR JADVALI, HARFLAR VA QIDIRUV ===== */
/** Qarzlarni serverdan yuklaydi va jadvalni yangilaydi */
async function loadDebts() {
  state.debts = await api('debts');
  markLetters();
  renderDebts();
}

/** Harflar tugmalarini yaratadi (ilova ochilganda bir marta) */
function buildLetters() {
  $('#letters').innerHTML = LETTERS
    .map(L => `<button type="button" data-letter="${L}">${L}</button>`)
    .join('');
}

/** Ma'lumoti yo'q harflarni xiralashtiradi, tanlangan harfni belgilaydi */
function markLetters() {
  const have = new Set(state.debts.map(d => firstLetter(d.mijoz)));
  document.querySelectorAll('#letters button').forEach(b => {
    b.classList.toggle('off', !have.has(b.dataset.letter));
    b.classList.toggle('active', b.dataset.letter === state.letter);
  });
}

/**
 * Bitta qarz uchun jadval qatorini qaytaradi.
 * @param {Object} d - qarz yozuvi
 * @return {string} HTML satr
 */
function debtRow(d) {
  const closed = d.holat === 'yopildi';
  return `
    <tr class="${closed ? 'done' : ''}">
      <td><b>${esc(d.mijoz)}</b></td>
      <td>${esc(d.telefon || '—')}</td>
      <td>${esc(d.sana)}</td>
      <td>
        <b>${fmt(d.summa)}</b>
        <br><small class="${closed ? 'green' : 'red'}">${closed ? 'Yopildi ✅' : 'Qoldiq: ' + fmt(d.qoldiq)}</small>
      </td>
      <td class="act">
        ${closed ? '' : `<button class="small-btn" data-pay="${esc(d.id)}">To'lov</button>`}
        <button class="small-btn danger" data-del-debt="${esc(d.id)}">O'chirish</button>
      </td>
    </tr>`;
}

/** Harf va qidiruv filtrlarini qo'llab, jadvalni chizadi (alifbo tartibida) */
function renderDebts() {
  const q = state.query.trim().toLowerCase();

  const rows = state.debts
    .filter(d => !state.letter || firstLetter(d.mijoz) === state.letter)
    .filter(d => !q ||
      String(d.mijoz).toLowerCase().includes(q) ||
      String(d.telefon || '').includes(q))
    .sort((a, b) =>
      String(a.mijoz).localeCompare(String(b.mijoz)) ||
      String(b.sana).localeCompare(String(a.sana)));

  $('#debtRows').innerHTML = rows.map(debtRow).join('');

  const empty = $('#debtEmpty');
  empty.textContent = state.debts.length ? 'Qidiruv bo\'yicha topilmadi' : "Qarzlar yo'q";
  empty.classList.toggle('hidden', rows.length > 0);
}

// Harf tugmalari: bosilsa shu harf bilan boshlanuvchilar chiqadi, qayta bosilsa filtr olinadi
$('#letters').addEventListener('click', e => {
  const b = e.target.closest('[data-letter]');
  if (!b) return;
  const L = b.dataset.letter;
  state.letter = state.letter === L ? '' : L;
  markLetters();
  renderDebts();
});

// Qidiruv: yozilgan matn bo'yicha jadval filtrlanadi
$('#debtSearch').addEventListener('input', e => {
  state.query = e.target.value;
  renderDebts();
});

// Jadvaldagi To'lov va O'chirish tugmalari
$('#debtRows').addEventListener('click', async e => {
  const payId = e.target.closest('[data-pay]')?.dataset.pay;
  const delId = e.target.closest('[data-del-debt]')?.dataset.delDebt;

  if (payId) return openPay(payId);

  if (delId) {
    if (!(await ask("Qarz yozuvi o'chirilsinmi?"))) return;
    try {
      await api('deleteDebt', { id: delId });
      toast("O'chirildi");
      await Promise.all([loadDebts(), loadDashboard()]);
    } catch (err) {
      toast(err.message);
    }
  }
});

/* ===== QARZ QO'SHISH OYNASI ===== */
/**
 * Mijozlarning takrorsiz ro'yxatini qaytaradi (eng oxirgi telefon bilan).
 * @return {Array<Object>} [{ mijoz, telefon }]
 */
function uniqueClients() {
  const map = new Map();
  state.debts.forEach(d => {
    const key = String(d.mijoz).trim().toLowerCase();
    if (!map.has(key)) {
      map.set(key, { mijoz: d.mijoz, telefon: d.telefon || '' });
    } else if (!map.get(key).telefon && d.telefon) {
      map.get(key).telefon = d.telefon;
    }
  });
  return [...map.values()];
}

/** Qarz oynasini ochadi. Yangi mijoz rejimida boshlanadi */
function openDebtModal() {
  state.pick = null;
  $('#debtForm').reset();
  $('#mijozInput').value = '';
  $('#suggest').classList.add('hidden');
  showNewClient(true);
  $('#debtModal').classList.remove('hidden');
  $('#mijozInput').focus();
}

function closeDebtModal() {
  $('#debtModal').classList.add('hidden');
}

/**
 * Yangi mijoz maydonlarini yoki tanlangan mijoz kartasini ko'rsatadi.
 * @param {boolean} newMode - true bo'lsa yangi mijoz maydonlari ko'rinadi
 */
function showNewClient(newMode) {
  $('#newClientFields').classList.toggle('hidden', !newMode);
  $('#pickedBox').classList.toggle('hidden', newMode);
}

/**
 * Mavjud mijozni tanlaydi: faqat qarz summasi so'raladi.
 * @param {Object} c - { mijoz, telefon }
 */
function pickClient(c) {
  state.pick = c;
  $('#pickedName').textContent = c.mijoz;
  $('#pickedPhone').textContent = c.telefon || "Telefon raqami yo'q";
  $('#suggest').classList.add('hidden');
  showNewClient(false);
  $('#debtForm').summa.focus();
}

// Qarz qo'shish tugmalari (bosh sahifa va qarzlar bo'limi)
document.querySelectorAll('.open-debt').forEach(b => b.addEventListener('click', openDebtModal));
$('#debtCancel').addEventListener('click', closeDebtModal);

// Ism yozilganda mavjud mijozlar bo'yicha takliflar chiqadi
$('#mijozInput').addEventListener('input', e => {
  const term = e.target.value.trim().toLowerCase();
  const box = $('#suggest');

  if (!term) {
    box.classList.add('hidden');
    return;
  }

  state.suggest = uniqueClients()
    .filter(c => c.mijoz.toLowerCase().includes(term))
    .slice(0, 6);

  box.innerHTML = state.suggest.map((c, i) => `
    <button type="button" class="suggest-item" data-idx="${i}">
      <b>${esc(c.mijoz)}</b>
      <small>${esc(c.telefon || "Telefon yo'q")}</small>
    </button>`).join('');
  box.classList.toggle('hidden', !state.suggest.length);
});

// Taklifni bosganda mijoz tanlanadi
$('#suggest').addEventListener('click', e => {
  const idx = e.target.closest('[data-idx]')?.dataset.idx;
  if (idx === undefined) return;
  pickClient(state.suggest[Number(idx)]);
});

// Tanlangan mijozni bekor qilish
$('#unpickBtn').addEventListener('click', () => {
  state.pick = null;
  $('#mijozInput').value = '';
  showNewClient(true);
  $('#mijozInput').focus();
});

// Qarzni saqlash. Sana har doim saqlash paytidagi bugungi sana bo'ladi
$('#debtForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const btn = f.querySelector('button[type="submit"]');

  const payload = state.pick
    ? { mijoz: state.pick.mijoz, telefon: state.pick.telefon, summa: f.summa.value, izoh: '' }
    : {
        mijoz: $('#mijozInput').value.trim(),
        telefon: f.telefon.value.trim(),
        summa: f.summa.value,
        izoh: f.izoh.value.trim()
      };

  if (!payload.mijoz) return toast('Ism familiyani kiriting');

  btn.disabled = true;
  try {
    await api('addDebt', payload);
    toast('Qarz saqlandi');
    closeDebtModal();
    await Promise.all([loadDebts(), loadDashboard()]);
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
});

/* ===== TO'LOV OYNASI ===== */
/**
 * To'lov oynasini ochadi.
 * @param {string} id - qarz ID si
 */
function openPay(id) {
  const d = state.debts.find(x => x.id === id);
  if (!d) return;
  state.payTarget = d;
  $('#payText').textContent = d.mijoz + ' — qoldiq: ' + som(d.qoldiq);
  $('#payInput').value = '';
  $('#payModal').classList.remove('hidden');
  $('#payInput').focus();
}

function closePay() {
  $('#payModal').classList.add('hidden');
  state.payTarget = null;
}

$('#payCancel').addEventListener('click', closePay);
$('#payFull').addEventListener('click', () => {
  if (state.payTarget) $('#payInput').value = state.payTarget.qoldiq;
});

$('#payOk').addEventListener('click', async () => {
  if (!state.payTarget) return closePay();
  const amount = Number($('#payInput').value);
  if (!(amount > 0)) return toast("Summani to'g'ri kiriting");

  const btn = $('#payOk');
  btn.disabled = true;
  try {
    const r = await api('payDebt', { id: state.payTarget.id, amount });
    toast(r.holat === 'yopildi' ? "Qarz to'liq yopildi ✅" : 'Qoldiq: ' + som(r.qoldiq));
    closePay();
    await Promise.all([loadDebts(), loadDashboard()]);
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
});

/* ===== BOSH SAHIFA VA STATISTIKA ===== */
/** Bugungi, oylik savdo va ochiq qarzlar ko'rsatkichlarini yangilaydi */
async function loadDashboard() {
  const d = await api('dashboard');
  $('#todayTotal').textContent = som(d.todayTotal);
  $('#todayCount').textContent = d.todayCount + ' ta savdo';
  $('#monthTotal').textContent = som(d.monthTotal);
  $('#monthCount').textContent = d.monthCount + ' ta savdo';
  $('#debtTotal').textContent = som(d.debtTotal);
  $('#debtCount').textContent = d.debtCount + ' ta ochiq qarz';
}

/** Statistika: oylik grafik va eng ko'p sotilgan mahsulotlar */
async function loadStats() {
  const s = await api('stats');
  const max = Math.max(1, ...s.months.map(m => m.total));

  $('#statsTotal').textContent = som(s.totalAll);
  $('#statsCount').textContent = s.countAll + ' ta savdo';

  $('#statsBars').innerHTML = s.months.map(m => `
    <div class="bar-row">
      <span>${m.label}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${(m.total / max * 100).toFixed(1)}%"></div></div>
      <span class="bar-val">${fmt(m.total)}</span>
    </div>`).join('');

  $('#topProducts').innerHTML = s.top.length ? s.top.map((p, i) => `
    <div class="item">
      <div class="item-main"><b>${i + 1}. ${esc(p.name)}</b></div>
      <div class="item-side"><b class="green">${fmt(p.total)}</b></div>
    </div>`).join('') : '<p class="empty">Ma\'lumot yo\'q</p>';
}

/* ===== ISHGA TUSHIRISH ===== */
(async function init() {
  initTheme();
  tg?.ready();
  tg?.expand();
  buildLetters();

  if (!initData) {
    showError("Bu ilova faqat Telegram bot ichidan ochiladi. Botga /start yuboring.");
    return;
  }

  try {
    await api('init');
    await Promise.all([loadProfile(), loadProducts(), loadDashboard()]);
  } catch (err) {
    showError(err.message);
  }
})();

// Bosh sahifa har 30 soniyada yangilanadi
setInterval(() => {
  if (document.visibilityState === 'visible' && initData &&
      document.querySelector('#tab-home.active')) {
    loadDashboard().catch(() => {});
  }
}, 30000);
