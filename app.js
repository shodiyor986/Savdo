/*****************************************************************************
 * SAVDO VA QARZ DAFTARI — app.js  [v6]
 *
 * Tuzilishi:
 *  1. Sozlamalar va holat
 *  2. Transliteratsiya (lotin → kirill)
 *  3. Yordamchi funksiyalar
 *  4. Mavzu (kunduzgi / tungi)
 *  5. Xabarlar va tasdiqlash oynalari
 *  6. Server bilan aloqa
 *  7. Statik matnlar va navigatsiya
 *  8. Profil, kasb, til
 *  9. Mahsulotlar va narxlar
 * 10. Savdo
 * 11. Qarzlar jadvali, harflar, qidiruv
 * 12. Qarz qo'shish oynasi va mijoz takliflari
 * 13. To'lov oynasi
 * 14. Bosh sahifa va statistika
 * 15. Ishga tushirish
 *****************************************************************************/


/* =========================================================================
   1. SOZLAMALAR VA HOLAT
   ========================================================================= */

// Apps Script Web App manzili (Deploy dan olingan /exec)
const API_URL = 'https://script.google.com/macros/s/AKfycbzRZ88JOnPArzVxwltaavIbUy7_NLcfYERMswWBk_BEU60yd2V-m-3zXgu53_Rrcq40/exec';

// Telegram Web App obyekti (brauzerda ochilsa undefined)
const tg = window.Telegram?.WebApp;

// Telegram imzosi uchun ma'lumot. Har so'rovda serverga yuboriladi.
const initData = tg?.initData || '';

// A–Z harflari (qarzlar filtri uchun)
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

// Dinamik ma'lumot chiqadigan elementlar. Ularning matni tarjima paytida o'zgartirilmaydi.
const DYNAMIC_SELECTOR = [
  '[data-dyn]', '#panelTitle', '#panelToggle', '#statsPanel', '#profileCard',
  '#salesList', '#productsList', '#debtRows', '#debtEmpty', '#topProducts',
  '#todayTotal', '#todayCount', '#monthTotal', '#monthCount', '#debtTotal', '#debtCount',
  '#statsTotal', '#statsCount', '#userName', '#toast', '#errorBox',
  '#pickedName', '#pickedPhone', '#payText', '#priceText'
].join(', ');

// Ilovaning joriy holati
const state = {
  profile: null,       // foydalanuvchi profili
  lang: 'lotin',       // ilova tili: 'lotin' yoki 'kril'
  products: [],        // mahsulotlar (nomi, narxi bilan)
  debts: [],           // qarzlar ro'yxati
  letter: '',          // qarz filtri harfi ("" bo'lsa hammasi)
  query: '',           // qidiruv matni
  pick: null,          // qarz oynasida tanlangan mavjud mijoz
  suggest: [],         // mijoz takliflari ro'yxati
  payTarget: null,     // to'lov qilinayotgan qarz
  priceTarget: null,   // narxi o'zgartirilayotgan mahsulot
  stats: null,         // oylik statistika javobi
  statMode: 'month',   // 'month' (12 oy) yoki 'day' (kunlik)
  statMonth: '',       // kunlik rejimda tanlangan oy (yyyy-MM)
  daily: null,         // kunlik statistika javobi
  currentTab: 'tab-home',
  staticNodes: [],     // sahifadagi statik matn tugunlari
  staticAttrs: []      // statik placeholder atributlari
};


/* =========================================================================
   2. TRANSLITERATSIYA (O'zbek lotin → kirill)
   ========================================================================= */

// Apostrofli birikmalar (o', g', yo') birinchi navbatda almashtiriladi
const CYR_APOS = [
  [/yo['‘ʻ’`]/gi, m => (m[0] === 'Y' ? 'Йў' : 'йў')],
  [/o['‘ʻ’`]/gi, m => (m[0] === 'O' ? 'Ў' : 'ў')],
  [/g['‘ʻ’`]/gi, m => (m[0] === 'G' ? 'Ғ' : 'ғ')]
];

// Ikki harfli birikmalar
const CYR_MULTI = { sh: 'ш', ch: 'ч', ng: 'нг', yu: 'ю', ya: 'я', ye: 'е', yo: 'ё', ts: 'ц' };

// Bitta harflar
const CYR_ONE = {
  a: 'а', b: 'б', c: 'к', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'ҳ', i: 'и', j: 'ж',
  k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', q: 'қ', r: 'р', s: 'с', t: 'т',
  u: 'у', v: 'в', w: 'в', x: 'х', y: 'й', z: 'з'
};

/**
 * Lotin matnni kirill yozuviga aylantiradi.
 * Kirill harflar va raqamlar o'zgarmaydi, shuning uchun qayta chaqirish xavfsiz.
 * @param {string} text - lotin matn
 * @return {string} kirill matn
 */
function toCyr(text) {
  if (!text) return text;
  let s = String(text);

  CYR_APOS.forEach(([re, fn]) => { s = s.replace(re, fn); });

  return s.replace(/sh|ch|ng|yu|ya|ye|yo|ts|[a-z]|['‘ʻ’`]/gi, m => {
    const low = m.toLowerCase();
    const out = CYR_MULTI[low] || CYR_ONE[low] || 'ъ'; // qolgan apostrof

    if (m.length > 1 && m === m.toUpperCase()) return out.toUpperCase();
    if (m[0] !== m[0].toLowerCase()) return out.charAt(0).toUpperCase() + out.slice(1);
    return out;
  });
}

/**
 * Joriy tilga qarab matnni qaytaradi.
 * @param {string} s - lotin matn
 * @return {string} tanlangan tildagi matn
 */
const L = s => (state.lang === 'kril' ? toCyr(s) : s);


/* =========================================================================
   3. YORDAMCHI FUNKSIYALAR
   ========================================================================= */

/**
 * Element tanlash uchun qisqa yo'l.
 * @param {string} selector - CSS selektor
 * @return {Element|null} element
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
 * Sonni so'm belgisi bilan qaytaradi (tilga mos).
 * @param {number|string} n - summa
 * @return {string} masalan "1 500 so'm"
 */
const som = n => fmt(n) + ' ' + L("so'm");

/**
 * Ismning birinchi harfini katta harf qilib qaytaradi (harf filtri uchun).
 * @param {string} name - ism
 * @return {string} bitta katta harf
 */
const firstLetter = name => String(name || '').trim().charAt(0).toUpperCase();

/**
 * Grafik ustunining foizini hisoblaydi.
 * @param {number} v - qiymat
 * @param {number} max - eng katta qiymat
 * @return {string} foiz, masalan "45.5"
 */
const pct = (v, max) => (max ? (v / max * 100).toFixed(1) : '0');

/**
 * Tugmani vaqtincha o'chirib, funksiyani bajaradi. Xato bo'lsa xabar ko'rsatadi.
 * @param {HTMLElement|null} btn - tugma (bo'lmasa null)
 * @param {Function} fn - bajariladigan async funksiya
 */
async function busy(btn, fn) {
  if (btn) btn.disabled = true;
  try {
    await fn();
  } catch (err) {
    toast(err.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}


/* =========================================================================
   4. MAVZU (KUNDUZGI / TUNGI REJIM)
   ========================================================================= */

/**
 * Rangsxemani sahifaga qo'llaydi va Telegram sarlavha rangini moslaydi.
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
    // Eski Telegram versiyalarida bu funksiyalar bo'lmaydi
  }
}

/**
 * Boshlang'ich mavzuni o'rnatadi va Telegram mavzusi o'zgarganda kuzatadi.
 */
function initTheme() {
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  applyScheme(tg?.colorScheme || (prefersDark ? 'dark' : 'light'));
  tg?.onEvent?.('themeChanged', () => applyScheme(tg.colorScheme));
}


/* =========================================================================
   5. XABARLAR VA TASDIQLASH OYNALARI
   ========================================================================= */

/**
 * Ekran pastida qisqa xabar ko'rsatadi (2.6 soniyadan keyin yashiriladi).
 * @param {string} msg - xabar matni
 */
function toast(msg) {
  const t = $('#toast');
  t.textContent = L(msg);
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), 2600);
}

/**
 * Ekran yuqorisida qizil xato xabarini ko'rsatadi.
 * @param {string} msg - xato matni
 */
function showError(msg) {
  const b = $('#errorBox');
  b.textContent = L(msg);
  b.classList.remove('hidden');
}

/**
 * Foydalanuvchidan tasdiq so'raydi (Telegram oynasi yoki oddiy confirm).
 * @param {string} msg - savol matni
 * @return {Promise<boolean>} "ha" bo'lsa true
 */
const ask = msg => new Promise(resolve => {
  if (tg?.showConfirm) tg.showConfirm(L(msg), resolve);
  else resolve(confirm(L(msg)));
});


/* =========================================================================
   6. SERVER BILAN ALOQA
   ========================================================================= */

/**
 * Apps Script ga so'rov yuboradi va javobni tekshiradi.
 * Content-Type berilmaydi, shuning uchun brauzer oldindan tekshiruv (CORS preflight) yubormaydi.
 * @param {string} action - amal nomi
 * @param {Object} payload - parametrlar
 * @return {*} javobdagi data qismi
 */
async function api(action, payload = {}) {
  if (!API_URL || API_URL.includes('SIZNING_DEPLOY_ID')) {
    throw new Error("app.js da API_URL sozlanmagan. Apps Script /exec manzilini qo'ying");
  }

  let text;
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      body: JSON.stringify({ action, payload, initData })
    });
    text = await res.text();
  } catch (e) {
    console.error('Fetch xatosi:', e);
    throw new Error("Serverga ulanib bo'lmadi. API_URL va Deploy da 'Anyone' tanlanganini tekshiring");
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    // Google login yoki xato sahifasi kelgan bo'lishi mumkin
    console.error('Server javobi (JSON emas):', text.slice(0, 300));
    throw new Error("Server noto'g'ri javob qaytardi. Deploy da 'Who has access: Anyone' ekanini tekshiring");
  }

  if (!data.ok) throw new Error(data.error || 'Xatolik yuz berdi');
  return data.data;
}


/* =========================================================================
   7. STATIK MATNLAR VA NAVIGATSIYA
   ========================================================================= */

/**
 * Sahifadagi statik matnlarni (HTML dagi yozuvlar va placeholder) eslab qoladi.
 * Dinamik elementlar bu ro'yxatga kirmaydi. Ilova boshida bir marta chaqiriladi.
 */
function snapshotStatic() {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (!parent || !node.nodeValue.trim()) continue;
    if (parent.closest('script, style, ' + DYNAMIC_SELECTOR)) continue;
    state.staticNodes.push({ node: node, orig: node.nodeValue });
  }
  document.querySelectorAll('[placeholder]').forEach(el =>
    state.staticAttrs.push({ el: el, orig: el.getAttribute('placeholder') }));
}

/**
 * Statik matnlarni joriy tilga o'tkazadi, panel sarlavhasini qayta chizadi.
 */
function applyStatic() {
  state.staticNodes.forEach(({ node, orig }) => { node.nodeValue = L(orig); });
  state.staticAttrs.forEach(({ el, orig }) => el.setAttribute('placeholder', L(orig)));
  document.documentElement.lang = state.lang === 'kril' ? 'uz-Cyrl' : 'uz-Latn';
  renderPanel();
  syncQtyLabel();
}

// Har bir tab ochilganda yuklanadigan ma'lumot
const loaders = {
  'tab-home': () => Promise.all([loadProfile(), loadDashboard()]),
  'tab-sales': () => loadSales(),
  'tab-debts': () => loadDebts(),
  'tab-stats': () => loadStats()
};

/**
 * Berilgan tabni ko'rsatadi va uning ma'lumotini yangilaydi.
 * @param {string} id - tab ID si (masalan "tab-sales")
 */
function showTab(id) {
  state.currentTab = id;
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('active', s.id === id));
  document.querySelectorAll('.nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
  window.scrollTo(0, 0);
  refreshCurrent();
}

/**
 * Joriy ochiq tabning ma'lumotini qayta yuklaydi.
 * @return {Promise} yuklash jarayoni
 */
function refreshCurrent() {
  return loaders[state.currentTab]?.().catch(err => toast(err.message));
}

// Pastki menyu va "data-tab" tugmalari
document.querySelectorAll('[data-tab]').forEach(btn =>
  btn.addEventListener('click', () => showTab(btn.dataset.tab)));


/* =========================================================================
   8. PROFIL, KASB VA TIL
   ========================================================================= */

/**
 * Profilni yuklaydi: tilni qo'llaydi, profil kartasi va kasb ro'yxatini chizadi.
 */
async function loadProfile() {
  const p = await api('profile');
  state.profile = p;
  state.lang = p.til === 'kril' ? 'kril' : 'lotin';
  $('#langSelect').value = state.lang;
  applyStatic();

  $('#userName').textContent = p.ism;

  const av = $('#avatar');
  if (p.rasm) av.innerHTML = `<img src="${p.rasm}" alt="Profil rasmi">`;
  else av.textContent = (p.ism || '?').charAt(0).toUpperCase();

  $('#profileCard').innerHTML = `
    <div class="info-row"><span>${L('Ism')}</span><b>${esc(p.ism)}</b></div>
    <div class="info-row"><span>Telegram ID</span><b>${esc(p.telegram_id)}</b></div>
    <div class="info-row"><span>Username</span><b>${p.username ? '@' + esc(p.username) : '—'}</b></div>
    <div class="info-row"><span>${L('Kasb')}</span><b>${esc(L(p.kasb || 'Tanlanmagan'))}</b></div>
    <div class="info-row"><span>${L("Ro'yxatdan o'tgan")}</span><b>${esc(p.royxatdan)}</b></div>`;

  $('#kasbSelect').innerHTML =
    `<option value="">${L('— Kasbni tanlang —')}</option>` +
    p.kasblar.map(k =>
      `<option value="${esc(k)}" ${k === p.kasb ? 'selected' : ''}>${esc(L(k))}</option>`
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
 * Miqdor yorlig'idagi birlikni tanlangan birlikka moslaydi.
 */
function syncQtyLabel() {
  const unit = isQassob() && $('#unitSelect').value === 'kg' ? 'kg' : L('dona');
  $('#qtyUnit').textContent = '(' + unit + ')';
}

// Kasb o'zgarganda serverga saqlanadi
$('#kasbSelect').addEventListener('change', e => {
  const kasb = e.target.value;
  if (!kasb) return toast('Kasbni tanlang');
  busy(null, async () => {
    await api('setKasb', { kasb });
    toast('Kasb saqlandi');
    await loadProfile();
  });
});

// Birlik o'zgarganda miqdor yorlig'i yangilanadi
$('#unitSelect').addEventListener('change', syncQtyLabel);

// Ilova tili o'zgarganda serverga saqlanadi va ekran darhol o'zgaradi
$('#langSelect').addEventListener('change', e => {
  const til = e.target.value === 'kril' ? 'kril' : 'lotin';
  busy(null, async () => {
    await api('setLang', { til });
    state.lang = til;
    applyStatic();
    await refreshCurrent();
    toast(til === 'kril' ? 'Тил ўзгарди' : "Til o'zgardi");
  });
});


/* =========================================================================
   9. MAHSULOTLAR VA NARXLAR
   ========================================================================= */

/**
 * Mahsulotlarni yuklaydi, savdo tanlov ro'yxatini va profil ro'yxatini yangilaydi.
 */
async function loadProducts() {
  state.products = await api('products');

  const sel = $('#productSelect');
  const current = sel.value;
  sel.innerHTML = `<option value="">${L('— Mahsulotni tanlang —')}</option>` +
    state.products.map(p =>
      `<option value="${esc(p.nomi)}">${esc(p.nomi)}</option>`
    ).join('');
  if (current) sel.value = current;

  renderProducts();
}

/**
 * Profil bo'limidagi mahsulotlar ro'yxatini (nomi, narxi, tugmalar bilan) chizadi.
 */
function renderProducts() {
  $('#productsList').innerHTML = state.products.length
    ? state.products.map(p => `
      <div class="item">
        <div class="item-main">
          <b>${esc(p.nomi)}</b>
          <small>${L('Narxi')}: ${fmt(p.narx)} ${L("so'm")}</small>
        </div>
        <div class="item-side">
          <button class="small-btn" data-edit-price="${esc(p.id)}">${L("Narxni o'zgartirish")}</button>
          <button class="small-btn danger" data-del-prod="${esc(p.id)}">${L("O'chirish")}</button>
        </div>
      </div>`).join('')
    : `<p class="empty">${L("Hali mahsulot yo'q")}</p>`;
}

/**
 * Mahsulotni serverga saqlaydi va ro'yxatni yangilaydi.
 * @param {string} name - mahsulot nomi
 * @param {string} [narx] - narx (ixtiyoriy)
 * @return {string} saqlangan nom
 */
async function saveProduct(name, narx) {
  const payload = { nomi: name };
  if (narx !== undefined && String(narx).trim() !== '') payload.narx = narx;
  const r = await api('addProduct', payload);
  await loadProducts();
  return r.product.nomi;
}

// Profil bo'limida yangi mahsulot qo'shish
$('#addProductBtn').addEventListener('click', e => {
  const name = $('#newProductInput').value.trim();
  const narx = $('#newProductPrice').value;
  if (!name) return toast('Mahsulot nomini yozing');
  busy(e.currentTarget, async () => {
    await saveProduct(name, narx);
    $('#newProductInput').value = '';
    $('#newProductPrice').value = '';
    toast('Mahsulot saqlandi');
  });
});

// Mahsulot ro'yxatidagi "Narxni o'zgartirish" va "O'chirish" tugmalari
$('#productsList').addEventListener('click', e => {
  const editId = e.target.closest('[data-edit-price]')?.dataset.editPrice;
  const delId = e.target.closest('[data-del-prod]')?.dataset.delProd;

  if (editId) return openPriceModal(editId);

  if (delId) {
    ask("Mahsulot ro'yxatdan o'chirilsinmi?").then(ok => {
      if (!ok) return;
      busy(null, async () => {
        await api('deleteProduct', { id: delId });
        toast("O'chirildi");
        await loadProducts();
      });
    });
  }
});

/**
 * Narx o'zgartirish oynasini ochadi.
 * @param {string} id - mahsulot ID si
 */
function openPriceModal(id) {
  const p = state.products.find(x => x.id === id);
  if (!p) return;
  state.priceTarget = p;
  $('#priceText').textContent = p.nomi + ' — ' + L('joriy narx') + ': ' + som(p.narx);
  $('#priceInput').value = p.narx || '';
  $('#priceModal').classList.remove('hidden');
  $('#priceInput').focus();
}

/**
 * Narx oynasini yopadi.
 */
function closePriceModal() {
  $('#priceModal').classList.add('hidden');
  state.priceTarget = null;
}

$('#priceCancel').addEventListener('click', closePriceModal);

// Yangi narxni serverga saqlaydi
$('#priceOk').addEventListener('click', e => {
  if (!state.priceTarget) return closePriceModal();

  const raw = $('#priceInput').value.trim();
  const narx = Number(raw);
  if (raw === '' || !(narx >= 0)) return toast("Narxni to'g'ri kiriting");

  busy(e.currentTarget, async () => {
    await api('updateProductPrice', { id: state.priceTarget.id, narx: narx });
    toast('Narx saqlandi');
    closePriceModal();
    await loadProducts();
  });
});


/* =========================================================================
   10. SAVDO
   ========================================================================= */

/**
 * Savdo tabini yuklaydi: mahsulotlar va so'nggi savdolar.
 */
async function loadSales() {
  await loadProducts();
  const list = await api('sales');

  $('#salesList').innerHTML = list.length ? list.map(s => {
    const unit = s.birlik === 'kg' ? 'kg' : L('dona');
    return `
      <div class="item">
        <div class="item-main">
          <b>${esc(s.mahsulot)}</b>
          <small>🗓 ${esc(s.sana)} · ⏰ ${esc(s.vaqt)}</small>
          <small>${esc(s.miqdor)} ${unit} × ${fmt(s.narx)} ${L("so'm")}</small>
          ${s.izoh ? `<small>${esc(s.izoh)}</small>` : ''}
        </div>
        <div class="item-side">
          <b class="green">${fmt(s.jami)}</b>
          <button class="small-btn danger" data-del-sale="${esc(s.id)}">${L("O'chirish")}</button>
        </div>
      </div>`;
  }).join('') : `<p class="empty">${L("Hozircha savdo yo'q")}</p>`;
}

// Mahsulot tanlanganda uning saqlangan narxi avtomatik qo'yiladi (o'zgartirish mumkin)
$('#productSelect').addEventListener('change', e => {
  const p = state.products.find(x => x.nomi === e.target.value);
  if (p && p.narx) $('#saleForm').narx.value = p.narx;
});

// ✏️ tugmasi: yangi mahsulot qatorini ko'rsatadi yoki yashiradi
$('#newProdBtn').addEventListener('click', () => {
  $('#newProdRow').classList.toggle('hidden');
});

// Savdo formasidan yangi mahsulotni (narxi bilan) saqlab, tanlab qo'yish
$('#salesProdSave').addEventListener('click', e => {
  const name = $('#salesProdInput').value.trim();
  if (!name) return toast('Mahsulot nomini yozing');

  busy(e.currentTarget, async () => {
    const saved = await saveProduct(name, $('#salesProdPrice').value);
    $('#productSelect').value = saved;
    $('#productSelect').dispatchEvent(new Event('change'));
    $('#salesProdInput').value = '';
    $('#salesProdPrice').value = '';
    $('#newProdRow').classList.add('hidden');
    toast('Mahsulot saqlandi');
  });
});

// Savdo formasini yuborish
$('#saleForm').addEventListener('submit', e => {
  e.preventDefault();
  const form = e.target;

  const payload = {
    mahsulot: $('#productSelect').value,
    miqdor: form.miqdor.value,
    birlik: $('#unitSelect').value,
    narx: form.narx.value,
    izoh: form.izoh.value
  };

  if (!payload.mahsulot) return toast("Mahsulotni tanlang yoki yangisini qo'shing");

  busy(form.querySelector('button[type="submit"]'), async () => {
    const r = await api('addSale', payload);
    toast('Saqlandi: ' + som(r.total));

    form.reset();
    form.miqdor.value = 1;
    $('#productSelect').value = '';
    updateUnitUI();

    await Promise.all([loadSales(), loadDashboard()]);
  });
});

// Savdoni o'chirish (Sheets dan o'chirilmaydi, faqat belgilanadi)
$('#salesList').addEventListener('click', e => {
  const id = e.target.closest('[data-del-sale]')?.dataset.delSale;
  if (!id) return;
  ask("Savdo o'chirilsinmi?").then(ok => {
    if (!ok) return;
    busy(null, async () => {
      await api('deleteSale', { id });
      toast("O'chirildi");
      await Promise.all([loadSales(), loadDashboard()]);
    });
  });
});


/* =========================================================================
   11. QARZLAR JADVALI, HARFLAR VA QIDIRUV
   ========================================================================= */

/**
 * Qarzlar tabini yuklaydi va jadvalni chizadi.
 */
async function loadDebts() {
  state.debts = await api('debts');
  markLetters();
  renderDebts();
}

/**
 * A–Z harf tugmalarini yaratadi (ilova ochilganda bir marta).
 */
function buildLetters() {
  $('#letters').innerHTML = LETTERS
    .map(Lt => `<button type="button" data-letter="${Lt}">${Lt}</button>`)
    .join('');
}

/**
 * Qarzi bor harflarni ko'rsatadi, yo'qlarini xiralashtiradi, tanlanganini belgilaydi.
 */
function markLetters() {
  const have = new Set(state.debts.map(d => firstLetter(d.mijoz)));
  document.querySelectorAll('#letters button').forEach(b => {
    b.classList.toggle('off', !have.has(b.dataset.letter));
    b.classList.toggle('active', b.dataset.letter === state.letter);
  });
}

/**
 * Bitta qarz uchun jadval qatorini HTML ko'rinishida qaytaradi.
 * @param {Object} d - qarz yozuvi
 * @return {string} <tr> HTML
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
        <br><small class="${closed ? 'green' : 'red'}">${closed ? L('Yopildi ✅') : L('Qoldiq:') + ' ' + fmt(d.qoldiq)}</small>
      </td>
      <td class="act">
        ${closed ? '' : `<button class="small-btn" data-pay="${esc(d.id)}">${L("To'lov")}</button>`}
        <button class="small-btn danger" data-del-debt="${esc(d.id)}">${L("O'chirish")}</button>
      </td>
    </tr>`;
}

/**
 * Harf va qidiruv filtrlarini qo'llab, qarzlarni alifbo tartibida chizadi.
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
  empty.textContent = L(state.debts.length ? "Qidiruv bo'yicha topilmadi" : "Qarzlar yo'q");
  empty.classList.toggle('hidden', rows.length > 0);
}

// Harf tugmalari: bosilsa shu harf bilan boshlanuvchilar chiqadi, qayta bosilsa filtr olinadi
$('#letters').addEventListener('click', e => {
  const b = e.target.closest('[data-letter]');
  if (!b) return;
  const Lt = b.dataset.letter;
  state.letter = state.letter === Lt ? '' : Lt;
  markLetters();
  renderDebts();
});

// Qidiruv: har harf yozilganda jadval filtrlanadi
$('#debtSearch').addEventListener('input', e => {
  state.query = e.target.value;
  renderDebts();
});

// Jadvaldagi "To'lov" va "O'chirish" tugmalari
$('#debtRows').addEventListener('click', e => {
  const payId = e.target.closest('[data-pay]')?.dataset.pay;
  const delId = e.target.closest('[data-del-debt]')?.dataset.delDebt;

  if (payId) return openPay(payId);

  if (delId) {
    ask("Qarz yozuvi o'chirilsinmi?").then(ok => {
      if (!ok) return;
      busy(null, async () => {
        await api('deleteDebt', { id: delId });
        toast("O'chirildi");
        await Promise.all([loadDebts(), loadDashboard()]);
      });
    });
  }
});


/* =========================================================================
   12. QARZ QO'SHISH OYNASI VA MIJOZ TAKLIFLARI
   ========================================================================= */

/**
 * Qarzlar ro'yxatidan takrorsiz mijozlarni ajratadi (eng oxirgi telefon bilan).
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
 * Qarz qo'shish oynasini ochadi. Takliflar uchun mijozlar ro'yxati yangilanadi.
 * Har safar yangi mijoz rejimida boshlanadi.
 */
async function openDebtModal() {
  state.pick = null;
  $('#debtForm').reset();
  $('#mijozInput').value = '';
  $('#suggest').classList.add('hidden');
  showNewClient(true);
  $('#debtModal').classList.remove('hidden');
  $('#mijozInput').focus();

  // Takliflar bosh sahifadan ochilganda ham ishlashi uchun ro'yxatni yangilaymiz
  try {
    state.debts = await api('debts');
  } catch (err) {
    // Ro'yxat yuklanmasa, oldingi ma'lumot bilan davom etamiz
  }
}

/**
 * Qarz qo'shish oynasini yopadi.
 */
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
 * Mavjud mijozni tanlaydi: shundan keyin faqat qarz summasi so'raladi.
 * @param {Object} c - { mijoz, telefon }
 */
function pickClient(c) {
  state.pick = c;
  $('#pickedName').textContent = c.mijoz;
  $('#pickedPhone').textContent = c.telefon || L("Telefon raqami yo'q");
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
      <small>${esc(c.telefon || L("Telefon yo'q"))}</small>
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

// Qarzni saqlash. Sana serverda saqlash paytidagi bugungi sana bo'ladi
$('#debtForm').addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;

  const payload = state.pick
    ? { mijoz: state.pick.mijoz, telefon: state.pick.telefon, summa: f.summa.value, izoh: '' }
    : {
        mijoz: $('#mijozInput').value.trim(),
        telefon: f.telefon.value.trim(),
        summa: f.summa.value,
        izoh: f.izoh.value.trim()
      };

  if (!payload.mijoz) return toast('Ism familiyani kiriting');

  busy(f.querySelector('button[type="submit"]'), async () => {
    await api('addDebt', payload);
    toast('Qarz saqlandi');
    closeDebtModal();
    await Promise.all([loadDebts(), loadDashboard()]);
  });
});


/* =========================================================================
   13. TO'LOV OYNASI
   ========================================================================= */

/**
 * To'lov oynasini tanlangan qarz uchun ochadi.
 * @param {string} id - qarz ID si
 */
function openPay(id) {
  const d = state.debts.find(x => x.id === id);
  if (!d) return;
  state.payTarget = d;
  $('#payText').textContent = d.mijoz + ' — ' + L('qoldiq') + ': ' + som(d.qoldiq);
  $('#payInput').value = '';
  $('#payModal').classList.remove('hidden');
  $('#payInput').focus();
}

/**
 * To'lov oynasini yopadi.
 */
function closePay() {
  $('#payModal').classList.add('hidden');
  state.payTarget = null;
}

$('#payCancel').addEventListener('click', closePay);

// "To'liq to'landi" qoldiq summasini maydonga qo'yadi
$('#payFull').addEventListener('click', () => {
  if (state.payTarget) $('#payInput').value = state.payTarget.qoldiq;
});

// To'lovni saqlash
$('#payOk').addEventListener('click', e => {
  if (!state.payTarget) return closePay();

  const amount = Number($('#payInput').value);
  if (!(amount > 0)) return toast("Summani to'g'ri kiriting");

  busy(e.currentTarget, async () => {
    const r = await api('payDebt', { id: state.payTarget.id, amount });
    toast(r.holat === 'yopildi' ? "Qarz to'liq yopildi ✅" : 'Qoldiq: ' + som(r.qoldiq));
    closePay();
    await Promise.all([loadDebts(), loadDashboard()]);
  });
});


/* =========================================================================
   14. BOSH SAHIFA VA STATISTIKA
   ========================================================================= */

/**
 * Bosh sahifadagi bugungi savdo, oylik savdo va ochiq qarzlarni yangilaydi.
 */
async function loadDashboard() {
  const d = await api('dashboard');
  $('#todayTotal').textContent = som(d.todayTotal);
  $('#todayCount').textContent = d.todayCount + ' ' + L('ta savdo');
  $('#monthTotal').textContent = som(d.monthTotal);
  $('#monthCount').textContent = d.monthCount + ' ' + L('ta savdo');
  $('#debtTotal').textContent = som(d.debtTotal);
  $('#debtCount').textContent = d.debtCount + ' ' + L('ta ochiq qarz');
}

/**
 * Statistika tabini yuklaydi: umumiy jami, panel va eng ko'p sotilgan mahsulotlar.
 */
async function loadStats() {
  const s = await api('stats');
  state.stats = s;

  $('#statsTotal').textContent = som(s.totalAll);
  $('#statsCount').textContent = s.countAll + ' ' + L('ta savdo');

  $('#topProducts').innerHTML = s.top.length ? s.top.map((p, i) => `
    <div class="item">
      <div class="item-main"><b>${i + 1}. ${esc(p.name)}</b></div>
      <div class="item-side"><b class="green">${fmt(p.total)}</b></div>
    </div>`).join('') : `<p class="empty">${L("Ma'lumot yo'q")}</p>`;

  if (state.statMode === 'day' && state.statMonth) await loadDaily(state.statMonth);
  else renderPanel();
}

/**
 * Panelni joriy rejimga ko'ra chizadi: oylik (12 oy) yoki kunlik.
 * Sarlavha va tugma matni ham shu yerda tilga mos qo'yiladi.
 */
function renderPanel() {
  if (state.statMode === 'day' && state.daily) return renderDailyPanel();
  if (state.stats) return renderMonthPanel();

  $('#panelTitle').textContent = L("So'nggi 12 oy");
  $('#panelToggle').textContent = L('📅 Kunlik');
  $('#statsPanel').innerHTML = `<p class="empty">${L('Yuklanmoqda...')}</p>`;
}

/**
 * So'nggi 12 oy panelini chizadi: eng yangi oy yuqorida, eng eski pastda.
 * Har oy bosilganda shu oyning kunlik statistikasi ochiladi.
 */
function renderMonthPanel() {
  $('#panelTitle').textContent = L("So'nggi 12 oy");
  $('#panelToggle').textContent = L('📅 Kunlik');

  // Serverda oylar eng eskidan yangisiga qarab keladi, ekranda teskarisi ko'rsatiladi
  const months = state.stats.months.slice().reverse();
  const max = Math.max(1, ...months.map(m => m.total));

  $('#statsPanel').innerHTML = months.map(m => `
    <button type="button" class="bar-row" data-month="${esc(m.label)}">
      <span>${esc(m.label)}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${pct(m.total, max)}%"></div></div>
      <span class="bar-val">${fmt(m.total)}</span>
    </button>`).join('');
}

/**
 * Berilgan oyning kunlik statistikasini serverdan oladi va panelga chizadi.
 * @param {string} month - oy (yyyy-MM)
 */
async function loadDaily(month) {
  state.daily = await api('dailyStats', { month: month });
  state.statMonth = month;
  state.statMode = 'day';
  renderDailyPanel();
}

/**
 * Kunlik panelni chizadi: oyning jami summasi va har kun, eng yangi kun yuqorida.
 */
function renderDailyPanel() {
  const d = state.daily;
  $('#panelTitle').textContent = d.month + ' · ' + L('kunlik');
  $('#panelToggle').textContent = L('🔙 Oylik');

  const days = d.days.slice().reverse();
  const max = Math.max(1, ...days.map(x => x.total));

  $('#statsPanel').innerHTML =
    `<div class="month-sum">${L('Jami')}: <b>${som(d.total)}</b> · ${d.count} ${L('ta savdo')}</div>` +
    days.map(x => `
      <div class="bar-row">
        <span>${esc(x.day.slice(5))}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${pct(x.total, max)}%"></div></div>
        <span class="bar-val">${x.total ? fmt(x.total) : '—'}</span>
      </div>`).join('');
}

// Panel sarlavhasidagi tugma: kunlik ↔ oylik ko'rinish
$('#panelToggle').addEventListener('click', () => {
  busy(null, async () => {
    if (state.statMode === 'day') {
      state.statMode = 'month';
      renderPanel();
      return;
    }
    if (!state.stats) await loadStats();
    const months = state.stats?.months || [];
    if (!months.length) return;
    // Oxirgi element joriy oy
    await loadDaily(months[months.length - 1].label);
  });
});

// Oylar ro'yxatidan oy tanlanganda shu oyning kunlik statistikasi ochiladi
$('#statsPanel').addEventListener('click', e => {
  const m = e.target.closest('[data-month]')?.dataset.month;
  if (!m) return;
  busy(null, () => loadDaily(m));
});


/* =========================================================================
   15. ISHGA TUSHIRISH
   ========================================================================= */

/**
 * Ilova ochilganda bajariladigan asosiy qadamlar.
 */
(async function init() {
  snapshotStatic();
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

// Bosh sahifa har 30 soniyada o'zi yangilanadi (ilova ko'rinib turganda)
setInterval(() => {
  if (document.visibilityState === 'visible' && initData &&
      document.querySelector('#tab-home.active')) {
    loadDashboard().catch(() => {});
  }
}, 30000);
