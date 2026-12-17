/* ===== SOZLAMA: Apps Script deploy URL ni shu yerga qo'ying ===== */
const API_URL = 'https://script.google.com/macros/s/SIZNING_DEPLOY_ID/exec';

const tg = window.Telegram?.WebApp;
if (tg) {
  tg.ready();
  tg.expand();
  applyTheme();
}
const initData = tg?.initData || '';

/* ===== YORDAMCHILAR ===== */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => Number(n || 0).toLocaleString('ru-RU');
const sum = n => num(n) + " so'm";

function applyTheme() {
  const t = tg.themeParams || {};
  const map = {
    '--bg': t.bg_color, '--text': t.text_color, '--hint': t.hint_color,
    '--card': t.secondary_bg_color, '--btn': t.button_color, '--btn-text': t.button_text_color
  };
  Object.entries(map).forEach(([k, v]) => v && document.documentElement.style.setProperty(k, v));
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), 2200);
}

function showError(msg) {
  const b = $('#errorBox');
  b.textContent = msg;
  b.classList.remove('hidden');
}

const ask = msg => new Promise(res =>
  tg?.showConfirm ? tg.showConfirm(msg, res) : res(confirm(msg)));

/* ===== API ===== */
async function api(action, payload = {}) {
  const res = await fetch(API_URL, {
    method: 'POST',
    body: JSON.stringify({ action, payload, initData })
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'Xatolik yuz berdi');
  return data.data;
}

/* ===== NAVIGATSIYA ===== */
function showTab(id) {
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('active', s.id === id));
  document.querySelectorAll('.bottom-nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
  if (id === 'tab-home') loadDashboard();
  if (id === 'tab-sales') loadSales();
  if (id === 'tab-debts') loadDebts();
  if (id === 'tab-stats') loadStats();
}
document.querySelectorAll('[data-tab]').forEach(btn =>
  btn.addEventListener('click', () => showTab(btn.dataset.tab)));

/* ===== PROFIL VA BOSH SAHIFA ===== */
async function loadProfile() {
  const p = await api('profile');
  $('#userName').textContent = p.ism;
  $('#userMeta').textContent = (p.username ? '@' + p.username + ' · ' : '') + 'ID: ' + p.telegram_id;
  $('#avatar').textContent = (p.ism || '?').charAt(0).toUpperCase();
  $('#profileCard').innerHTML = `
    <div class="profile-row"><span>Ism</span><b>${esc(p.ism)}</b></div>
    <div class="profile-row"><span>Telegram ID</span><b>${esc(p.telegram_id)}</b></div>
    <div class="profile-row"><span>Username</span><b>${p.username ? '@' + esc(p.username) : '—'}</b></div>
    <div class="profile-row"><span>Ro'yxatdan o'tgan</span><b>${esc(p.royxatdan)}</b></div>`;
}

async function loadDashboard() {
  const d = await api('dashboard');
  $('#todayTotal').textContent = sum(d.todayTotal);
  $('#todayCount').textContent = d.todayCount + ' ta savdo';
  $('#monthTotal').textContent = sum(d.monthTotal);
  $('#debtTotal').textContent = sum(d.debtTotal);
  $('#debtCount').textContent = d.debtCount + ' ta ochiq qarz';
}

/* ===== SAVDO ===== */
async function loadSales() {
  const list = await api('sales');
  $('#salesList').innerHTML = list.length ? list.map(s => `
    <div class="item">
      <div class="item-main">
        <b>${esc(s.mahsulot)}</b>
        <small>${esc(s.sana)} ${esc(s.vaqt)} · ${num(s.miqdor)} dona × ${num(s.narx)}</small>
      </div>
      <div class="item-side">
        <b>${num(s.jami)}</b>
        <button class="icon-btn" data-del-sale="${esc(s.id)}">🗑</button>
      </div>
    </div>`).join('') : '<p class="empty">Hozircha savdo yo\'q</p>';
}

$('#saleForm').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target;
  const btn = form.querySelector('button');
  const payload = Object.fromEntries(new FormData(form).entries());
  btn.disabled = true;
  try {
    const r = await api('addSale', payload);
    toast('Saqlandi: ' + sum(r.total));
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
  if (!id || !(await ask("Savdo o'chirilsinmi?"))) return;
  try {
    await api('deleteSale', { id });
    toast("O'chirildi");
    await Promise.all([loadSales(), loadDashboard()]);
  } catch (err) { toast(err.message); }
});

/* ===== QARZ DAFTARI ===== */
async function loadDebts() {
  const list = await api('debts');
  $('#debtsList').innerHTML = list.length ? list.map(d => `
    <div class="item ${d.holat === 'yopildi' ? 'done' : ''}">
      <div class="item-main">
        <b>${esc(d.mijoz)}</b>
        <small>${esc(d.telefon)} · ${esc(d.sana)}</small>
        <small>Berilgan: ${num(d.summa)} · To'langan: ${num(d.tolangan)}</small>
      </div>
      <div class="item-side">
        <b class="${d.qoldiq > 0 ? 'red' : 'green'}">${num(d.qoldiq)}</b>
        ${d.holat !== 'yopildi'
          ? `<button class="mini" data-pay="${esc(d.id)}">To'lov</button>`
          : '<span class="tag">Yopildi ✅</span>'}
        <button class="icon-btn" data-del-debt="${esc(d.id)}">🗑</button>
      </div>
    </div>`).join('') : '<p class="empty">Qarzlar yo\'q</p>';
}

$('#debtForm').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target;
  const payload = Object.fromEntries(new FormData(form).entries());
  try {
    await api('addDebt', payload);
    toast('Qarz qo\'shildi');
    form.reset();
    await Promise.all([loadDebts(), loadDashboard()]);
  } catch (err) { toast(err.message); }
});

$('#debtsList').addEventListener('click', async e => {
  const payId = e.target.closest('[data-pay]')?.dataset.pay;
  const delId = e.target.closest('[data-del-debt]')?.dataset.delDebt;
  try {
    if (payId) {
      const amount = Number(prompt("To'lov summasi (so'm):"));
      if (!(amount > 0)) return;
      const r = await api('payDebt', { id: payId, amount });
      toast(r.qoldiq > 0 ? 'Qoldiq: ' + sum(r.qoldiq) : 'Qarz to\'liq yopildi ✅');
    } else if (delId) {
      if (!(await ask("Qarz yozuvi o'chirilsinmi?"))) return;
      await api('deleteDebt', { id: delId });
      toast("O'chirildi");
    } else return;
    await Promise.all([loadDebts(), loadDashboard()]);
  } catch (err) { toast(err.message); }
});

/* ===== STATISTIKA ===== */
async function loadStats() {
  const s = await api('stats');
  const max = Math.max(1, ...s.months.map(m => m.total));
  $('#statsTotal').textContent = sum(s.totalAll);
  $('#statsBars').innerHTML = s.months.map(m => `
    <div class="bar-row">
      <span>${m.label}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${(m.total / max * 100).toFixed(1)}%"></div></div>
      <span class="bar-val">${num(m.total)}</span>
    </div>`).join('');
  $('#topProducts').innerHTML = s.top.length ? s.top.map(p => `
    <div class="item"><b>${esc(p.name)}</b><b>${num(p.total)}</b></div>`).join('')
    : '<p class="empty">Ma\'lumot yo\'q</p>';
}

/* ===== ISHGA TUSHIRISH: Telegram orqali avtomatik kirish ===== */
(async function init() {
  if (!initData) {
    showError("Bu ilova faqat Telegram bot ichidan ochiladi. Botga /start yuboring.");
    return;
  }
  try {
    await loadProfile();
    await loadDashboard();
  } catch (err) {
    showError(err.message);
  }
})();
