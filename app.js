/* ===== SOZLAMA: Apps Script "Deploy" qilgandan keyin olingan /exec manzilini qo'ying ===== */
const API_URL = 'https://script.google.com/macros/s/AKfycbzRZ88JOnPArzVxwltaavIbUy7_NLcfYERMswWBk_BEU60yd2V-m-3zXgu53_Rrcq40/exec';

const tg = window.Telegram?.WebApp;
const initData = tg?.initData || '';

/* ===== YORDAMCHILAR ===== */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const som = n => fmt(n) + " so'm";

let debtCache = [];
let currentTab = 'tab-home';
let payTarget = null;

/* ===== MAVZU: Telegram kunduzgi/tungi rejimiga moslashadi ===== */
function applyScheme(scheme) {
  document.documentElement.dataset.theme = scheme === 'dark' ? 'dark' : 'light';
  try {
    if (tg?.isVersionAtLeast?.('6.1')) {
      tg.setHeaderColor('bg_color');
      tg.setBackgroundColor('bg_color');
    }
  } catch (e) { /* eski Telegram versiyalarida e'tiborsiz */ }
}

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

const ask = msg => new Promise(resolve => {
  if (tg?.showConfirm) tg.showConfirm(msg, resolve);
  else resolve(confirm(msg));
});

/* ===== API ===== */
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
  'tab-home': () => loadDashboard(),
  'tab-sales': () => loadSales(),
  'tab-debts': () => loadDebts(),
  'tab-stats': () => loadStats()
};

function showTab(id) {
  currentTab = id;
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('active', s.id === id));
  document.querySelectorAll('.nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
  window.scrollTo(0, 0);
  refreshTab(id);
}

function refreshTab(id = currentTab) {
  return loaders[id]?.().catch(err => toast(err.message));
}

document.querySelectorAll('[data-tab]').forEach(btn =>
  btn.addEventListener('click', () => showTab(btn.dataset.tab)));

/* ===== PROFIL VA BOSH SAHIFA ===== */
async function loadProfile() {
  const p = await api('profile');
  $('#userName').textContent = p.ism;

  const av = $('#avatar');
  if (p.rasm) {
    av.innerHTML = `<img src="${p.rasm}" alt="Profil rasmi">`;
  } else {
    av.textContent = (p.ism || '?').charAt(0).toUpperCase();
  }

  $('#profileCard').innerHTML = `
    <div class="info-row"><span>Ism</span><b>${esc(p.ism)}</b></div>
    <div class="info-row"><span>Telegram ID</span><b>${esc(p.telegram_id)}</b></div>
    <div class="info-row"><span>Username</span><b>${p.username ? '@' + esc(p.username) : '—'}</b></div>
    <div class="info-row"><span>Ro'yxatdan o'tgan</span><b>${esc(p.royxatdan)}</b></div>`;
}

async function loadDashboard() {
  const d = await api('dashboard');
  $('#todayTotal').textContent = som(d.todayTotal);
  $('#todayCount').textContent = d.todayCount + ' ta savdo';
  $('#monthTotal').textContent = som(d.monthTotal);
  $('#monthCount').textContent = d.monthCount + ' ta savdo';
  $('#debtTotal').textContent = som(d.debtTotal);
  $('#debtCount').textContent = d.debtCount + ' ta ochiq qarz';
}

/* ===== SAVDO ===== */
async function loadSales() {
  const list = await api('sales');
  $('#salesList').innerHTML = list.length ? list.map(s => `
    <div class="item">
      <div class="item-main">
        <b>${esc(s.mahsulot)}</b>
        <small>🗓 ${esc(s.sana)} · ⏰ ${esc(s.vaqt)}</small>
        <small>${esc(s.miqdor)} ta × ${fmt(s.narx)} so'm</small>
        ${s.izoh ? `<small>${esc(s.izoh)}</small>` : ''}
      </div>
      <div class="item-side">
        <b class="green">${fmt(s.jami)}</b>
        <button class="small-btn danger" data-del-sale="${esc(s.id)}">O'chirish</button>
      </div>
    </div>`).join('') : '<p class="empty">Hozircha savdo yo\'q</p>';
}

$('#saleForm').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target;
  const btn = form.querySelector('button[type="submit"]');
  const payload = Object.fromEntries(new FormData(form).entries());
  btn.disabled = true;
  try {
    const r = await api('addSale', payload);
    toast('Saqlandi: ' + som(r.total));
    form.reset();
    form.miqdor.value = 1;
    await Promise.all([loadSales(), loadDashboard()]);
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
});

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

/* ===== QARZ DAFTARI ===== */
function debtCard(d) {
  const closed = d.holat === 'yopildi';
  return `
    <div class="item ${closed ? 'done' : ''}">
      <div class="item-main">
        <b>${esc(d.mijoz)}</b>
        ${d.telefon ? `<small>📞 ${esc(d.telefon)}</small>` : ''}
        <small>🗓 ${esc(d.sana)} · ⏰ ${esc(d.vaqt)}</small>
        <small>Berilgan: ${som(d.summa)}</small>
        <small>To'langan: ${som(d.tolangan)}</small>
        ${d.izoh ? `<small>${esc(d.izoh)}</small>` : ''}
      </div>
      <div class="item-side">
        <b class="${closed ? 'green' : 'red'}">${closed ? 'Yopildi ✅' : som(d.qoldiq)}</b>
        ${closed ? '' : `<button class="small-btn" data-pay="${esc(d.id)}">To'lov qabul qilish</button>`}
        <button class="small-btn danger" data-del-debt="${esc(d.id)}">O'chirish</button>
      </div>
    </div>`;
}

async function loadDebts() {
  debtCache = await api('debts');
  const open = debtCache.filter(d => d.holat !== 'yopildi');
  const done = debtCache.filter(d => d.holat === 'yopildi');
  $('#debtsList').innerHTML = debtCache.length
    ? [...open, ...done].map(debtCard).join('')
    : '<p class="empty">Qarzlar yo\'q</p>';
}

$('#debtForm').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target;
  const btn = form.querySelector('button[type="submit"]');
  const payload = Object.fromEntries(new FormData(form).entries());
  btn.disabled = true;
  try {
    await api('addDebt', payload);
    toast("Qarz saqlandi");
    form.reset();
    await Promise.all([loadDebts(), loadDashboard()]);
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
});

$('#debtsList').addEventListener('click', async e => {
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

/* ===== TO'LOV OYNASI ===== */
function openPay(id) {
  const d = debtCache.find(x => x.id === id);
  if (!d) return;
  payTarget = d;
  $('#modalTitle').textContent = "To'lov qabul qilish";
  $('#modalText').textContent = d.mijoz + ' — qoldiq: ' + som(d.qoldiq);
  $('#modalInput').value = '';
  $('#modal').classList.remove('hidden');
  $('#modalInput').focus();
}

function closeModal() {
  $('#modal').classList.add('hidden');
  payTarget = null;
}

$('#modalCancel').addEventListener('click', closeModal);

$('#modalFull').addEventListener('click', () => {
  if (payTarget) $('#modalInput').value = payTarget.qoldiq;
});

$('#modalOk').addEventListener('click', async () => {
  if (!payTarget) return closeModal();
  const amount = Number($('#modalInput').value);
  if (!(amount > 0)) return toast("Summani to'g'ri kiriting");
  const btn = $('#modalOk');
  btn.disabled = true;
  try {
    const r = await api('payDebt', { id: payTarget.id, amount });
    toast(r.holat === 'yopildi' ? "Qarz to'liq yopildi ✅" : 'Qoldiq: ' + som(r.qoldiq));
    closeModal();
    await Promise.all([loadDebts(), loadDashboard()]);
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
});

/* ===== STATISTIKA ===== */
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

  if (!initData) {
    showError("Bu ilova faqat Telegram bot ichidan ochiladi. Botga /start yuboring.");
    return;
  }
  try {
    await Promise.all([loadProfile(), loadDashboard()]);
  } catch (err) {
    showError(err.message);
  }
})();

// Bosh sahifa har 30 soniyada yangilanadi (real vaqt)
setInterval(() => {
  if (document.visibilityState === 'visible' && currentTab === 'tab-home' && initData) {
    loadDashboard().catch(() => {});
  }
}, 30000);
