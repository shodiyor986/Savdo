/*****************************************************************************
 * SAVDO VA QARZ DAFTARI — app.js (to'liq versiya)
 *
 * Tuzilishi:
 *  1. Sozlamalar va holat (state)
 *  2. Yordamchi funksiyalar
 *  3. Mavzu (kunduzgi / tungi rejim)
 *  4. Xabarlar va xato oynalari
 *  5. Server bilan aloqa (api)
 *  6. Navigatsiya
 *  7. Profil, kasb va mahsulotlar
 *  8. Savdo
 *  9. Qarzlar jadvali, harflar va qidiruv
 * 10. Qarz qo'shish oynasi va mijoz takliflari
 * 11. To'lov oynasi
 * 12. Bosh sahifa va statistika
 * 13. Ishga tushirish
 *****************************************************************************/


/* =========================================================================
   1. SOZLAMALAR VA HOLAT
   ========================================================================= */

// Apps Script Web App manzili (Deploy dan olingan /exec)
const API_URL = 'https://script.google.com/macros/s/AKfycbzRZ88JOnPArzVxwltaavIbUy7_NLcfYERMswWBk_BEU60yd2V-m-3zXgu53_Rrcq40/exec';

// Telegram Web App obyekti (Telegram ichida ochilmasa, undefined bo'ladi)
const tg = window.Telegram?.WebApp;

// Telegram imzosi uchun ma'lumot. Serverga har so'rovda yuboriladi.
const initData = tg?.initData || '';

// A–Z harflari (qarzlar bo'limidagi filtr uchun)
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

// Ilovaning joriy holati
const state = {
  profile: null,    // foydalanuvchi profili (kasb, rasm, ism)
  products: [],     // saqlangan mahsulotlar ro'yxati
  debts: [],        // barcha qarzlar ro'yxati
  letter: '',       // tanlangan harf filtri ("" bo'lsa barchasi)
  query: '',        // qidiruv matni
  pick: null,       // qarz oynasida tanlangan mavjud mijoz
  suggest: [],      // mijoz takliflari ro'yxati
  payTarget: null   // to'lov qilinayotgan qarz yozuvi
};


/* =========================================================================
   2. YORDAMCHI FUNKSIYALAR
   ========================================================================= */

/**
 * Element tanlash uchun qisqa yo'l (document.querySelector).
 * @param {string} selector - CSS selektor
 * @return {Element|null} topilgan element
 */
const $ = selector => document.querySelector(selector);

/**
 * HTML xavfsizligi uchun maxsus belgilarni almashtiradi (XSS dan himoya).
 * @param {*} s - matn yoki qiymat
 * @return {string} xavfsiz matn
 */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Sonni minglar orasiga bo'shliq qo'yib formatlaydi.
 * @param {number|string} n - son
 * @return {string} masalan "1 500 000"
 */
const fmt = n => Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/**
 * Sonni so'm belgisi bilan qaytaradi.
 * @param {number|string} n - summa
 * @return {string} masalan "1 500 so'm"
 */
const som = n => fmt(n) + " so'm";

/**
 * Matnning birinchi harfini katta harfga aylantirib qaytaradi (harf filtri uchun).
 * @param {string} name - ism
 * @return {string} bitta katta harf yoki bo'sh satr
 */
const firstLetter = name => String(name || '').trim().charAt(0).toUpperCase();


/* =========================================================================
   3. MAVZU (KUNDUZGI / TUNGI REJIM)
   Telegram sozlamasiga qarab <html data-theme="..."> o'zgaradi.
   ========================================================================= */

/**
 * Berilgan rangsxemani sahifaga qo'llaydi va Telegram sarlavha rangini moslaydi.
 * @param {string} scheme - "dark" yoki "light"
 */
function applyScheme(scheme) {
  document.documentElement.dataset.theme = scheme === 'dark' ? 'dark' : 'light';
  try {
    if (tg?.isVersionAtLeast?.('6.1')) {
      tg.setHeaderColor('bg_color');
      tg.setBackgroundColor('bg_color');
    }
  } catch (e) {
    // Eski Telegram versiyalarida bu funksiyalar bo'lmaydi, shuning uchun e'tiborsiz qoldiramiz
  }
}

/**
 * Boshlang'ich mavzuni o'rnatadi va Telegram mavzusi o'zgarganda uni kuzatadi.
 */
function initTheme() {
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  applyScheme(tg?.colorScheme || (prefersDark ? 'dark' : 'light'));
  tg?.onEvent?.('themeChanged', () => applyScheme(tg.colorScheme));
}


/* =========================================================================
   4. XABARLAR VA XATO OYNALARI
   ========================================================================= */

/**
 * Ekran pastida qisqa xabar (toast) ko'rsatadi, 2.6 soniyadan keyin yashiradi.
 * @param {string} msg - xabar matni
 */
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), 2600);
}

/**
 * Ekran yuqorisida qizil xato xabarini ko'rsatadi (masalan, ulanish yo'q bo'lsa).
 * @param {string} msg - xato matni
 */
function showError(msg) {
  const b = $('#errorBox');
  b.textContent = msg;
  b.classList.remove('hidden');
}

/**
 * Foydalanuvchidan tasdiq so'raydi. Telegram ichida o'zining oynasini ishlatadi.
 * @param {string} msg - savol matni
 * @return {Promise<boolean>} foydalanuvchi "ha" desa true
 */
const ask = msg => new Promise(resolve => {
  if (tg?.showConfirm) tg.showConfirm(msg, resolve);
  else resolve(confirm(msg));
});


/* =========================================================================
   5. SERVER BILAN ALOQA
   ========================================================================= */

/**
 * Apps Script ga so'rov yuboradi va javobni tekshiradi.
 * Ulanish, sozlama va server xatolarini alohida tushunarli xabar bilan qaytaradi.
 * @param {string} action - amal nomi (init, profile, addSale, ...)
 * @param {Object} payload - amal parametrlari
 * @return {*} javobdagi data qismi
 */
async function api(action, payload = {}) {
  // 1) API_URL to'g'ri sozlanganini tekshiramiz
  if (!API_URL || API_URL.includes('SIZNING_DEPLOY_ID')) {
    throw new Error("app.js da API_URL sozlanmagan. Apps Script /exec manzilini qo'ying");
  }

  // 2) So'rovni yuboramiz
  let res;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      body: JSON.stringify({ action, payload, initData })
    });
  } catch (e) {
    console.error('Fetch xatosi:', e);
    throw new Error("Serverga ulanib bo'lmadi. API_URL va Deploy da 'Anyone' tanlanganini tekshiring");
  }

  // 3) Javobni JSON sifatida o'qiymiz (Google login sahifasi kelsa, JSON bo'lmaydi)
  let data;
  try {
    data = await res.json();
  } catch (e) {
    console.error('JSON xatosi:', e);
    throw new Error("Server noto'g'ri javob qaytardi. Deploy da 'Who has access: Anyone' ekanini tekshiring");
  }

  // 4) Server xatosi bo'lsa, uning matnini ko'rsatamiz
  if (!data.ok) throw new Error(data.error || 'Xatolik yuz berdi');
  return data.data;
}


/* =========================================================================
   6. NAVIGATSIYA
   ========================================================================= */

// Har bir tab ochilganda qaysi ma'lumot yuklanishi
const loaders = {
  'tab-home': () => Promise.all([loadProfile(), loadDashboard()]),
  'tab-sales': () => loadSales(),
  'tab-debts': () => loadDebts(),
  'tab-stats': () => loadStats()
};

/**
 * Berilgan tabni ko'rsatadi, pastki menyudagi tugmani faollashtiradi va ma'lumotni yangilaydi.
 * @param {string} id - tab elementi ID si (masalan "tab-sales")
 */
function showTab(id) {
  document.querySelectorAll('.tab').forEach(s =>
    s.classList.toggle('active', s.id === id));
  document.querySelectorAll('.nav button').forEach(b =>
    b.classList.toggle('active', b.dataset.tab === id));
  window.scrollTo(0, 0);
  loaders[id]?.().catch(err => toast(err.message));
}

// Pastki menyu va "data-tab" tugmalari
document.querySelectorAll('[data-tab]').forEach(btn =>
  btn.addEventListener('click', () => showTab(btn.dataset.tab)));


/* =========================================================================
   7. PROFIL, KASB VA MAHSULOTLAR
   ========================================================================= */

/**
 * Foydalanuvchi profilini yuklaydi: ism, rasm, username, kasb ro'yxati.
 */
async function loadProfile() {
  const p = await api('profile');
  state.profile = p;

  $('#userName').textContent = p.ism;

  // Rasm bo'lsa ko'rsatamiz, bo'lmasa ism bosh harfi
  const av = $('#avatar');
  if (p.rasm) av.innerHTML = `<img src="${p.rasm}" alt="Profil rasmi">`;
  else av.textContent = (p.ism || '?').charAt(0).toUpperCase();

  $('#profileCard').innerHTML = `
    <div class="info-row"><span>Ism</span><b>${esc(p.ism)}</b></div>
    <div class="info-row"><span>Telegram ID</span><b>${esc(p.telegram_id)}</b></div>
    <div class="info-row"><span>Username</span><b>${p.username ? '@' + esc(p.username) : '—'}</b></div>
    <div class="info-row"><span>Kasb</span><b>${esc(p.kasb || 'Tanlanmagan')}</b></div>
    <div class="info-row"><span>Ro'yxatdan o'tgan</span><b>${esc(p.royxatdan)}</b></div>`;

  // Kasb tanlash ro'yxatini to'ldiramiz
  $('#kasbSelect').innerHTML =
    '<option value="">— Kasbni tanlang —</option>' +
    p.kasblar.map(k =>
      `<option value="${esc(k)}" ${k === p.kasb ? 'selected' : ''}>${esc(k)}</option>`
    ).join('');

  updateUnitUI();
}

/**
 * Foydalanuvchi qassobmi, tekshiradi.
 * @return {boolean} qassob bo'lsa true
 */
function isQassob() {
  return state.profile?.kasb === 'Qassob';
}

/**
 * Kasbga qarab kg/dona tanlovini ko'rsatadi yoki yashiradi.
 */
function updateUnitUI() {
  const q = isQassob();
  $('#unitWrap').classList.toggle('hidden', !q);
  if (!q) $('#unitSelect').value = 'dona';
  syncQtyLabel();
}

/**
 * Miqdor yorlig'ini tanlangan birlikka moslaydi ("Miqdor (kg)" yoki "Miqdor (dona)").
 */
function syncQtyLabel() {
  const unit = isQassob() && $('#unitSelect').value === 'kg' ? 'kg' : 'dona';
  $('#qtyLabel').firstChild.textContent = 'Miqdor (' + unit + ')\n';
}

// Kasb o'zgarganda serverga saqlaymiz
$('#kasbSelect').addEventListener('change', async e => {
  const kasb = e.target.value;
  if (!kasb) return toast('Kasbni tanlang');
  try {
    await api('setKasb', { kasb });
    toast('Kasb saqlandi');
    await loadProfile();
  } catch (err) {
    toast(err.message);
  }
});

// Birlik (kg/dona) o'zgarganda miqdor yorlig'i yangilanadi
$('#unitSelect').addEventListener('change', syncQtyLabel);

/**
 * Mahsulotlarni serverdan yuklaydi, savdo tanlov ro'yxatini va profil ro'yxatini yangilaydi.
 */
async function loadProducts() {
  state.products = await api('products');

  // Savdo formasidagi tanlash ro'yxati
  const sel = $('#productSelect');
  const current = sel.value;
  sel.innerHTML = '<option value="">— Mahsulotni tanlang —</option>' +
    state.products.map(p =>
      `<option value="${esc(p.nomi)}">${esc(p.nomi)}</option>`
    ).join('');
  if (current) sel.value = current;

  renderProducts();
}

/**
 * Profil bo'limidagi mahsulotlar ro'yxatini chizadi.
 */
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
 * Mahsulot nomini serverga saqlaydi va ro'yxatni yangilaydi.
 * Nom allaqachon bo'lsa, server mavjudini qaytaradi.
 * @param {string} name - mahsulot nomi
 * @return {string} saqlangan nom
 */
async function saveProduct(name) {
  const r = await api('addProduct', { nomi: name });
  await loadProducts();
  return r.product.nomi;
}

// Profil bo'limida yangi mahsulot qo'shish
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

// Profil bo'limida mahsulotni ro'yxatdan o'chirish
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


/* =========================================================================
   8. SAVDO
   ========================================================================= */

/**
 * Savdo tabini yuklaydi: mahsulotlar va so'nggi savdolar ro'yxati.
 */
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

// ✏️ tugmasi: yangi mahsulot nomi qatorini ko'rsatadi yoki yashiradi
$('#newProdBtn').addEventListener('click', () => {
  $('#newProdRow').classList.toggle('hidden');
});

// Savdo formasidan yangi mahsulotni saqlash va uni tanlab qo'yish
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

    // Formani tozalaymiz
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

// Savdo yozuvini o'chirish (Sheets dan o'chirilmaydi, faqat belgilanadi)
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


/* =========================================================================
   9. QARZLAR JADVALI, HARFLAR VA QIDIRUV
   ========================================================================= */

/**
 * Qarzlar tabini yuklaydi: ma'lumotni serverdan oladi, harflarni va jadvalni chizadi.
 */
async function loadDebts() {
  state.debts = await api('debts');
  markLetters();
  renderDebts();
}

/**
 * A–Z harflar tugmalarini yaratadi (ilova ochilganda bir marta).
 */
function buildLetters() {
  $('#letters').innerHTML = LETTERS
    .map(L => `<button type="button" data-letter="${L}">${L}</button>`)
    .join('');
}

/**
 * Qarzi bor harflarni ko'rsatadi, qarzi yo'q harflarni xiralashtiradi.
 * Tanlangan harfni faol holatda belgilaydi.
 */
function markLetters() {
  const have = new Set(state.debts.map(d => firstLetter(d.mijoz)));
  document.querySelectorAll('#letters button').forEach(b => {
    b.classList.toggle('off', !have.has(b.dataset.letter));
    b.classList.toggle('active', b.dataset.letter === state.letter);
  });
}

/**
 * Bitta qarz yozuvi uchun jadval qatorini HTML ko'rinishida qaytaradi.
 * @param {Object} d - qarz yozuvi
 * @return {string} <tr> HTML matni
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

/**
 * Harf va qidiruv filtrlarini qo'llab, qarzlar jadvalini alifbo tartibida chizadi.
 */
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
  empty.textContent = state.debts.length ? "Qidiruv bo'yicha topilmadi" : "Qarzlar yo'q";
  empty.classList.toggle('hidden', rows.length > 0);
}

// A–Z harf tugmalari: bosilsa shu harf bilan boshlanuvchilar chiqadi, qayta bosilsa filtr olinadi
$('#letters').addEventListener('click', e => {
  const b = e.target.closest('[data-letter]');
  if (!b) return;
  const L = b.dataset.letter;
  state.letter = state.letter === L ? '' : L;
  markLetters();
  renderDebts();
});

// Qidiruv maydoni: har harf yozilganda jadval filtrlanadi
$('#debtSearch').addEventListener('input', e => {
  state.query = e.target.value;
  renderDebts();
});

// Jadvaldagi "To'lov" va "O'chirish" tugmalari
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


/* =========================================================================
   10. QARZ QO'SHISH OYNASI VA MIJOZ TAKLIFLARI
   ========================================================================= */

/**
 * Qarzlar ro'yxatidan takrorsiz mijozlarni ajratib oladi (eng oxirgi telefon bilan).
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

/**
 * Qarz qo'shish oynasini ochadi. Har safar yangi mijoz rejimida boshlanadi.
 */
function openDebtModal() {
  state.pick = null;
  $('#debtForm').reset();
  $('#mijozInput').value = '';
  $('#suggest').classList.add('hidden');
  showNewClient(true);
  $('#debtModal').classList.remove('hidden');
  $('#mijozInput').focus();
}

/**
 * Qarz qo'shish oynasini yopadi.
 */
function closeDebtModal() {
  $('#debtModal').classList.add('hidden');
}

/**
 * Oynada yangi mijoz maydonlarini yoki tanlangan mijoz kartasini ko'rsatadi.
 * @param {boolean} newMode - true bo'lsa yangi mijoz maydonlari ko'rinadi
 */
function showNewClient(newMode) {
  $('#newClientFields').classList.toggle('hidden', !newMode);
  $('#pickedBox').classList.toggle('hidden', newMode);
}

/**
 * Mavjud mijozni tanlaydi. Shundan keyin faqat qarz summasi so'raladi.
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

// "+ Qarz qo'shish" tugmalari (bosh sahifa va qarzlar bo'limi)
document.querySelectorAll('.open-debt').forEach(b =>
  b.addEventListener('click', openDebtModal));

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

// Taklifdan birini bosganda mijoz tanlanadi
$('#suggest').addEventListener('click', e => {
  const idx = e.target.closest('[data-idx]')?.dataset.idx;
  if (idx === undefined) return;
  pickClient(state.suggest[Number(idx)]);
});

// Tanlangan mijozni bekor qilib, yangi mijoz kiritishga qaytadi
$('#unpickBtn').addEventListener('click', () => {
  state.pick = null;
  $('#mijozInput').value = '';
  showNewClient(true);
  $('#mijozInput').focus();
});

// Qarzni saqlash. Sana har doim saqlash paytidagi bugungi sana bo'ladi (server belgilaydi)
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


/* =========================================================================
   11. TO'LOV OYNASI
   ========================================================================= */

/**
 * To'lov oynasini tanlangan qarz uchun ochadi.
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

/**
 * To'lov oynasini yopadi va tanlovni tozalaydi.
 */
function closePay() {
  $('#payModal').classList.add('hidden');
  state.payTarget = null;
}

$('#payCancel').addEventListener('click', closePay);

// "To'liq to'landi" tugmasi qoldiq summasini maydonga qo'yadi
$('#payFull').addEventListener('click', () => {
  if (state.payTarget) $('#payInput').value = state.payTarget.qoldiq;
});

// To'lovni saqlash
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


/* =========================================================================
   12. BOSH SAHIFA VA STATISTIKA
   ========================================================================= */

/**
 * Bosh sahifadagi bugungi savdo, oylik savdo va ochiq qarzlar ko'rsatkichlarini yangilaydi.
 */
async function loadDashboard() {
  const d = await api('dashboard');
  $('#todayTotal').textContent = som(d.todayTotal);
  $('#todayCount').textContent = d.todayCount + ' ta savdo';
  $('#monthTotal').textContent = som(d.monthTotal);
  $('#monthCount').textContent = d.monthCount + ' ta savdo';
  $('#debtTotal').textContent = som(d.debtTotal);
  $('#debtCount').textContent = d.debtCount + ' ta ochiq qarz';
}

/**
 * Statistika tabini yuklaydi: so'nggi 12 oy grafigi va eng ko'p sotilgan mahsulotlar.
 */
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


/* =========================================================================
   13. ISHGA TUSHIRISH
   ========================================================================= */

/**
 * Ilova ochilganda bajariladigan asosiy qadamlar:
 * mavzu, harflar, serverda jadvallarni tekshirish va ma'lumotlarni yuklash.
 */
(async function init() {
  initTheme();
  tg?.ready();
  tg?.expand();
  buildLetters();

  // Telegram ichida ochilmagan bo'lsa, imzo bo'lmaydi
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

// Bosh sahifa har 30 soniyada o'zi yangilanadi (ilova ochiq va ko'rinib turganda)
setInterval(() => {
  if (document.visibilityState === 'visible' && initData &&
      document.querySelector('#tab-home.active')) {
    loadDashboard().catch(() => {});
  }
}, 30000);
