/* =========================================================
   Каталог витаминов — логика
   - загружает vitamins.json и рисует карточки
   - поиск + фильтры (несколько значений в каждой группе) + сортировка
   - выбранные фильтры сохраняются в адресе страницы (?cat=…&brand=…),
     ссылку можно отправить, кнопка «назад» работает
   - окно товара: стрелки ← →, ссылка на товар (#id), Esc, клик по фону
   ========================================================= */
(function () {
  'use strict';

  // ---------- Настройки ----------
  const WHATSAPP = '77019361991'; // номер для кнопки «Заказать в WhatsApp», без + и пробелов
  const CURRENCY = '₸';
  const PLACEHOLDER = 'images/placeholder.svg';
  const BRANDS_VISIBLE = 6; // сколько производителей показывать до «Показать все»

  // Порядок групп фильтров. Значения, которых нет в списке, добавятся в конец по алфавиту.
  const CATEGORY_ORDER = [
    'Витамины группы B',
    'Водорастворимые витамины',
    'Жирорастворимые витамины',
    'Минералы',
    'Омега и жирные кислоты',
    'Комплексы',
    'Пробиотики',
    'Другие добавки'
  ];
  const PURPOSE_ORDER = [
    'кости и суставы',
    'иммунитет',
    'энергия',
    'кожа и волосы',
    'нервная система',
    'сердце и сосуды',
    'пищеварение'
  ];
  // Цвета категорий — те же, что у кругов на картинках
  const CATEGORY_COLORS = {
    'Витамины группы B': '#fff1c7',
    'Жирорастворимые витамины': '#ffe3cc',
    'Минералы': '#dcebfa',
    'Омега и жирные кислоты': '#d6f1ec',
    'Комплексы': '#e6f4d9',
    'Водорастворимые витамины': '#fde2e4',
    'Пробиотики': '#ece4fb',
    'Другие добавки': '#ececec'
  };

  // Описание групп фильтров: ключ в адресе, как достать значения из товара
  const AUDIENCE_ORDER = ['Детям', 'Взрослым'];
  const DEFAULT_SORT = 'featured';
  const FACETS = {
    audience: { param: 'for', values: (item) => item.audience || [], order: AUDIENCE_ORDER, label: (v) => v },
    category: { param: 'cat', values: (item) => (item.category ? [item.category] : []), order: CATEGORY_ORDER, label: (v) => v },
    purpose: { param: 'use', values: (item) => item.purposes || [], order: PURPOSE_ORDER, label: capitalize },
    origin: { param: 'from', values: (item) => (item.origin ? [item.origin] : []), order: ['США (iHerb)', 'Турция', 'Корея'], label: (v) => v },
    brand: { param: 'brand', values: (item) => (item.brand ? [item.brand] : []), order: [], label: (v) => v }
  };
  const FACET_KEYS = Object.keys(FACETS);

  // ---------- Состояние ----------
  let lastSearch = location.search; // последний адрес фильтров — чтобы «назад» не перерисовывал список зря
  const state = {
    query: '',
    sort: DEFAULT_SORT,
    selected: { audience: new Set(), category: new Set(), purpose: new Set(), origin: new Set(), brand: new Set() }
  };
  let items = [];
  let visible = [];          // товары после фильтрации, в порядке сортировки
  let brandsExpanded = false;
  let currentIndex = -1;     // индекс товара, открытого в окне (в списке visible)
  let lastFocused = null;

  // ---------- Элементы ----------
  const $ = (id) => document.getElementById(id);
  const grid = $('grid');
  const counter = $('counter');
  const emptyBox = $('empty');
  const chipsBox = $('active-chips');
  const searchInput = $('search');
  const sortSelect = $('sort');
  const filtersPanel = $('filters');
  const filtersBackdrop = $('filters-backdrop');
  const openFiltersBtn = $('open-filters');
  const applyFiltersBtn = $('apply-filters');
  const filtersBadge = $('filters-badge');
  const modal = $('modal');
  const mobileQuery = window.matchMedia('(max-width: 959px)');

  // ---------- Утилиты ----------
  function normalize(str) {
    return String(str || '').toLowerCase().replace(/ё/g, 'е').trim();
  }

  function capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(path) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', path);
    svg.appendChild(p);
    return svg;
  }

  function orderBy(values, order) {
    return [...values].sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b, 'ru');
    });
  }

  function pluralGoods(n) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return 'товар';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'товара';
    return 'товаров';
  }

  /** Цена числом или null, если не указана. */
  function priceOf(item) {
    const n = Number(item.price);
    if (item.price === null || item.price === undefined || item.price === '' || !isFinite(n) || n <= 0) return null;
    return n;
  }

  function formatPrice(item) {
    const p = priceOf(item);
    return p === null ? 'Цена уточняется' : `${p.toLocaleString('ru-RU')} ${CURRENCY}`;
  }

  function withFallback(img) {
    img.onerror = () => {
      img.onerror = null;
      img.src = PLACEHOLDER;
    };
  }

  // ---------- Картинки карточек ----------
  // Для карточек есть уменьшенные копии в images/thumbs/ (400×500) — телефон берёт их,
  // компьютер с чёткими экранами — полные 640×800.
  // Встроенная «ленивая» загрузка (loading="lazy") на iPhone иногда не срабатывает,
  // поэтому подгружаем картинки сами, когда карточка подходит к экрану.
  const CARD_SIZES = '(max-width: 639px) 34vw, (max-width: 1179px) 31vw, 300px';
  const EAGER_CARDS = 9; // первые карточки грузим сразу

  function thumbOf(src) {
    return src.replace(/^images\/([^/]+)$/, 'images/thumbs/$1');
  }

  function loadCardImage(img) {
    const src = img.dataset.src;
    if (!src) return;
    delete img.dataset.src;
    if (src === PLACEHOLDER) { img.src = src; return; }
    img.onerror = () => {
      // Нет уменьшенной копии — пробуем полную картинку, потом заглушку
      img.onerror = () => { img.onerror = null; img.removeAttribute('srcset'); img.src = PLACEHOLDER; };
      img.removeAttribute('srcset');
      img.src = src;
    };
    img.sizes = CARD_SIZES;
    img.srcset = `${thumbOf(src)} 400w, ${src} 640w`;
    img.src = src;
  }

  // Ждущие загрузки картинки. При прокрутке грузим все, что выше нижнего края экрана
  // плюс запас, — в том числе те, мимо которых быстро пролистали.
  const pendingImages = new Set();
  let checkQueued = false;

  function checkPendingImages() {
    checkQueued = false;
    const limit = window.innerHeight + 800;
    pendingImages.forEach((img) => {
      if (!img.isConnected) { pendingImages.delete(img); return; }
      if (img.getBoundingClientRect().top < limit) {
        pendingImages.delete(img);
        loadCardImage(img);
      }
    });
  }

  function queueImageCheck() {
    if (checkQueued || !pendingImages.size) return;
    checkQueued = true;
    requestAnimationFrame(checkPendingImages);
  }

  window.addEventListener('scroll', queueImageCheck, { passive: true });
  window.addEventListener('resize', queueImageCheck);
  // Запасной вариант: раз в секунду проверяем, не осталось ли незагруженных на экране
  setInterval(queueImageCheck, 1000);

  function setupCardImage(img, item, index) {
    img.dataset.src = item.image || PLACEHOLDER;
    if (index < EAGER_CARDS) loadCardImage(img);
    else pendingImages.add(img);
  }

  function categoryBadge(category) {
    const badge = el('span', 'badge', category);
    if (CATEGORY_COLORS[category]) badge.style.background = CATEGORY_COLORS[category];
    return badge;
  }

  // ---------- Фильтрация ----------

  function matchesQuery(item, q) {
    if (!q) return true;
    return normalize([item.name, item.brand, item.short].join(' ')).includes(q);
  }

  /** Товар проходит все выбранные группы, кроме skipKey (нужно для подсчёта количества). */
  function matchesFacets(item, skipKey) {
    return FACET_KEYS.every((key) => {
      if (key === skipKey) return true;
      const sel = state.selected[key];
      if (sel.size === 0) return true;
      // Внутри одной группы — «или»: Минералы ИЛИ Комплексы
      return FACETS[key].values(item).some((v) => sel.has(v));
    });
  }

  function compare(a, b) {
    const byName = a.name.localeCompare(b.name, 'ru', { sensitivity: 'base' });
    if (state.sort === 'price-asc' || state.sort === 'price-desc') {
      const pa = priceOf(a);
      const pb = priceOf(b);
      if (pa === null && pb === null) return byName;
      if (pa === null) return 1; // без цены — в конец
      if (pb === null) return -1;
      if (pa !== pb) return state.sort === 'price-asc' ? pa - pb : pb - pa;
      return byName;
    }
    if (state.sort === 'featured') {
      // Товары с полем featured (1, 2, 3…) идут первыми, остальные — по алфавиту
      const fa = a.featured || Infinity;
      const fb = b.featured || Infinity;
      if (fa !== fb) return fa - fb;
      // затем хиты, затем остальные
      if (!!a.hit !== !!b.hit) return a.hit ? -1 : 1;
    }
    return state.sort === 'name-desc' ? -byName : byName;
  }

  function activeFilterCount() {
    return FACET_KEYS.reduce((sum, key) => sum + state.selected[key].size, 0);
  }

  // ---------- Отрисовка фильтров ----------

  /** Перерисовывает варианты фильтров с актуальным количеством товаров. */
  function renderFacets() {
    const q = normalize(state.query);
    const base = items.filter((item) => matchesQuery(item, q));

    FACET_KEYS.forEach((key) => {
      const facet = FACETS[key];
      const fieldset = filtersPanel.querySelector(`[data-facet="${key}"]`);
      const box = fieldset.querySelector('.facet-options');

      // Все значения группы и сколько товаров будет, если его выбрать
      const all = new Set(items.flatMap(facet.values));
      const counts = {};
      base.filter((item) => matchesFacets(item, key)).forEach((item) => {
        facet.values(item).forEach((v) => { counts[v] = (counts[v] || 0) + 1; });
      });

      let values = orderBy(all, facet.order);

      // Длинный список производителей сворачиваем
      const moreBtn = fieldset.querySelector('.facet-more');
      if (moreBtn) {
        const hiddenCount = Math.max(0, values.length - BRANDS_VISIBLE);
        if (!brandsExpanded && hiddenCount > 0) {
          values = values.filter((v, i) => i < BRANDS_VISIBLE || state.selected[key].has(v));
        }
        moreBtn.hidden = hiddenCount === 0;
        moreBtn.textContent = brandsExpanded ? 'Свернуть' : `Показать все (${all.size})`;
      }

      // Запоминаем фокус, чтобы не терять его при перерисовке
      const focusedValue = box.contains(document.activeElement) ? document.activeElement.value : null;

      box.replaceChildren(...values.map((value) => {
        const count = counts[value] || 0;
        const checked = state.selected[key].has(value);

        const label = el('label', 'option');
        if (!count && !checked) label.classList.add('is-empty');

        const input = el('input');
        input.type = 'checkbox';
        input.name = key;
        input.value = value;
        input.checked = checked;

        label.appendChild(input);
        if (key === 'category' && CATEGORY_COLORS[value]) {
          const dot = el('span', 'option-dot');
          dot.style.background = CATEGORY_COLORS[value];
          label.appendChild(dot);
        }
        label.appendChild(el('span', 'option-label', facet.label(value)));
        label.appendChild(el('span', 'option-count', String(count)));
        return label;
      }));

      if (focusedValue !== null) {
        const again = [...box.querySelectorAll('input')].find((i) => i.value === focusedValue);
        if (again) again.focus();
      }
    });
  }

  /** Плашки выбранных фильтров над сеткой, каждую можно убрать крестиком. */
  function renderActiveChips() {
    const chips = [];

    if (state.query) {
      chips.push(makeChip(`«${state.query}»`, () => {
        searchInput.value = '';
        state.query = '';
      }));
    }

    FACET_KEYS.forEach((key) => {
      state.selected[key].forEach((value) => {
        chips.push(makeChip(FACETS[key].label(value), () => state.selected[key].delete(value)));
      });
    });

    if (chips.length > 1) {
      const li = el('li');
      const btn = el('button', 'link-btn', 'Сбросить всё');
      btn.type = 'button';
      btn.dataset.action = 'reset';
      li.appendChild(btn);
      chips.push(li);
    }
    chipsBox.replaceChildren(...chips);
  }

  function makeChip(text, onRemove) {
    const li = el('li');
    const btn = el('button', 'active-chip');
    btn.type = 'button';
    btn.setAttribute('aria-label', `Убрать фильтр: ${text}`);
    btn.append(el('span', '', text), icon('M6 6l12 12M18 6 6 18'));
    btn.addEventListener('click', () => {
      onRemove();
      update();
      // Фокус — на следующую плашку или в поиск
      const next = chipsBox.querySelector('.active-chip');
      (next || searchInput).focus();
    });
    li.appendChild(btn);
    return li;
  }

  // ---------- Отрисовка карточек ----------

  function createCard(item, index) {
    const li = el('li');
    li.style.animationDelay = `${Math.min(index, 12) * 25}ms`;

    const card = el('button', 'card');
    card.type = 'button';
    card.dataset.id = item.id;
    card.setAttribute('aria-haspopup', 'dialog');

    const media = el('div', 'card-media');
    const img = el('img');
    img.alt = item.brand ? `${item.name}, ${item.brand}` : item.name;
    img.decoding = 'async';
    img.width = 640;
    img.height = 800;
    setupCardImage(img, item, index);
    media.appendChild(img);
    if (item.hit) media.appendChild(el('span', 'hit-badge', 'Хит'));

    const body = el('div', 'card-body');
    if (item.brand) body.appendChild(el('span', 'card-brand', item.brand));
    body.appendChild(el('h3', 'card-title', item.name));
    if (item.short) body.appendChild(el('p', 'card-short', item.short));

    const foot = el('div', 'card-foot');
    const price = el('p', 'price card-price', formatPrice(item));
    if (priceOf(item) === null) price.classList.add('price--none');
    foot.appendChild(price);
    if (item.category) foot.appendChild(categoryBadge(item.category));
    body.appendChild(foot);

    card.append(media, body);
    li.appendChild(card);
    return li;
  }

  function renderGrid() {
    const q = normalize(state.query);
    visible = items.filter((item) => matchesQuery(item, q) && matchesFacets(item)).sort(compare);
    pendingImages.clear();

    grid.replaceChildren(...visible.map(createCard));
    queueImageCheck();

    counter.textContent = `Найдено: ${visible.length}`;
    emptyBox.hidden = visible.length > 0;
    applyFiltersBtn.textContent = visible.length
      ? `Показать ${visible.length} ${pluralGoods(visible.length)}`
      : 'Ничего не найдено';

    const n = activeFilterCount();
    filtersBadge.hidden = n === 0;
    filtersBadge.textContent = String(n);
  }

  /** Полное обновление страницы после любого изменения фильтров. */
  function update(options) {
    renderFacets();
    renderActiveChips();
    renderGrid();
    writeUrl(options && options.push);
  }

  // ---------- Адрес страницы ----------

  function writeUrl(push) {
    const params = new URLSearchParams();
    if (state.query) params.set('q', state.query);
    FACET_KEYS.forEach((key) => {
      state.selected[key].forEach((v) => params.append(FACETS[key].param, v));
    });
    if (state.sort !== DEFAULT_SORT) params.set('sort', state.sort);

    const search = params.toString();
    const url = `${location.pathname}${search ? `?${search}` : ''}${location.hash}`;
    if (url === `${location.pathname}${location.search}${location.hash}`) return;
    history[push ? 'pushState' : 'replaceState'](null, '', url);
    lastSearch = location.search;
  }

  function readUrl() {
    const params = new URLSearchParams(location.search);
    state.query = params.get('q') || '';
    searchInput.value = state.query;

    const sort = params.get('sort');
    state.sort = [...sortSelect.options].some((o) => o.value === sort) ? sort : DEFAULT_SORT;
    sortSelect.value = state.sort;

    FACET_KEYS.forEach((key) => {
      state.selected[key] = new Set(params.getAll(FACETS[key].param));
    });
  }

  function resetAll() {
    state.query = '';
    state.sort = DEFAULT_SORT;
    FACET_KEYS.forEach((key) => state.selected[key].clear());
    searchInput.value = '';
    sortSelect.value = state.sort;
    update({ push: true });
  }

  // ---------- Панель фильтров на телефоне ----------

  function openFilters() {
    lastFocused = openFiltersBtn;
    filtersPanel.classList.add('is-open');
    filtersBackdrop.hidden = false;
    document.body.classList.add('filters-open');
    openFiltersBtn.setAttribute('aria-expanded', 'true');
    filtersPanel.setAttribute('aria-modal', 'true');
    filtersPanel.setAttribute('role', 'dialog');
    $('close-filters').focus();
  }

  function closeFilters() {
    if (!filtersPanel.classList.contains('is-open')) return;
    filtersPanel.classList.remove('is-open');
    filtersBackdrop.hidden = true;
    document.body.classList.remove('filters-open');
    openFiltersBtn.setAttribute('aria-expanded', 'false');
    filtersPanel.setAttribute('aria-modal', 'false');
    filtersPanel.removeAttribute('role');
    if (lastFocused) lastFocused.focus();
  }

  /** Держит фокус клавиатуры внутри контейнера. */
  function trapFocus(container, e) {
    if (e.key !== 'Tab') return;
    const focusable = [...container.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((n) => !n.disabled && n.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  // ---------- Ширина панели фильтров (компьютер) ----------
  // Ручку можно тянуть мышью, двигать стрелками ← → с клавиатуры,
  // двойной клик возвращает исходную ширину. Ширина запоминается в браузере.

  const FILTERS_W = { min: 200, max: 440, def: 260, collapseAt: 150 };
  const resizer = $('resizer');

  /** Безопасная работа с localStorage (в приватном режиме может быть недоступен). */
  const store = {
    get(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
    set(key, val) { try { localStorage.setItem(key, val); } catch (e) { /* не важно */ } }
  };

  function setFiltersWidth(px, save) {
    const w = Math.round(Math.min(FILTERS_W.max, Math.max(FILTERS_W.min, px)));
    document.documentElement.style.setProperty('--filters-w', `${w}px`);
    resizer.setAttribute('aria-valuenow', String(w));
    if (save) store.set('filtersWidth', String(w));
    return w;
  }

  function setCollapsed(collapsed) {
    document.body.classList.toggle('filters-collapsed', collapsed);
    store.set('filtersCollapsed', collapsed ? '1' : '0');
    openFiltersBtn.setAttribute('aria-expanded', String(!collapsed));
    if (collapsed) openFiltersBtn.focus();
    else if (!mobileQuery.matches) $('collapse-filters').focus();
  }

  // Восстанавливаем сохранённые ширину и состояние
  setFiltersWidth(Number(store.get('filtersWidth')) || FILTERS_W.def, false);
  if (store.get('filtersCollapsed') === '1') document.body.classList.add('filters-collapsed');

  $('collapse-filters').addEventListener('click', () => setCollapsed(true));

  // Перетаскивание мышью / пальцем / пером
  resizer.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    resizer.setPointerCapture(e.pointerId);
    document.body.classList.add('is-resizing');
    const left = filtersPanel.getBoundingClientRect().left;

    const onMove = (ev) => {
      const w = ev.clientX - left;
      // Утащили совсем влево — прячем панель
      if (w < FILTERS_W.collapseAt) {
        stop();
        setCollapsed(true);
        return;
      }
      setFiltersWidth(w, false);
    };
    const stop = () => {
      resizer.removeEventListener('pointermove', onMove);
      resizer.removeEventListener('pointerup', stop);
      resizer.removeEventListener('pointercancel', stop);
      document.body.classList.remove('is-resizing');
      store.set('filtersWidth', resizer.getAttribute('aria-valuenow'));
    };
    resizer.addEventListener('pointermove', onMove);
    resizer.addEventListener('pointerup', stop);
    resizer.addEventListener('pointercancel', stop);
  });

  resizer.addEventListener('dblclick', () => setFiltersWidth(FILTERS_W.def, true));

  resizer.addEventListener('keydown', (e) => {
    const now = Number(resizer.getAttribute('aria-valuenow'));
    const stepPx = e.shiftKey ? 60 : 20;
    if (e.key === 'ArrowLeft') setFiltersWidth(now - stepPx, true);
    else if (e.key === 'ArrowRight') setFiltersWidth(now + stepPx, true);
    else if (e.key === 'Home') setFiltersWidth(FILTERS_W.min, true);
    else if (e.key === 'End') setFiltersWidth(FILTERS_W.max, true);
    else if (e.key === 'Enter') setFiltersWidth(FILTERS_W.def, true);
    else return;
    e.preventDefault();
  });

  // ---------- Окно товара ----------

  /** Пишет текст в элемент; пустое поле прячет элемент (или его раздел). */
  function setText(id, value) {
    const node = $(id);
    const text = (value || '').trim();
    node.textContent = text;
    (node.closest('.modal-section') || node).hidden = !text;
  }

  function fillModal(item) {
    const img = $('modal-img');
    withFallback(img);
    img.src = item.photo || item.image || PLACEHOLDER;
    img.alt = item.brand ? `${item.name}, ${item.brand}` : item.name;

    $('modal-brand').textContent = item.brand || '';
    $('modal-title').textContent = item.name;

    const price = $('modal-price');
    price.textContent = formatPrice(item);
    price.classList.toggle('price--none', priceOf(item) === null);

    // Текстовые блоки: если поле не заполнено, блок скрывается целиком
    setText('modal-short', item.short);

    // Характеристики: показываем только заполненные строки
    const specs = $('modal-specs');
    const rows = [
      ['Форма', item.form],
      ['Количество', item.amount],
      ['Состав и дозировка', item.composition],
      ['Вкус', item.flavor],
      ['Производитель', item.brand]
    ].filter(([, v]) => v && String(v).trim());
    specs.replaceChildren(...rows.flatMap(([k, v]) => [el('dt', '', k), el('dd', '', capitalize(String(v).trim()))]));
    specs.hidden = rows.length === 0;
    $('modal-warning').textContent = item.warning || 'Перед приёмом проконсультируйтесь со специалистом.';

    const tags = $('modal-tags');
    tags.replaceChildren();
    if (item.hit) tags.appendChild(el('span', 'badge badge--hit', 'Хит'));
    if (item.category) tags.appendChild(categoryBadge(item.category));
    (item.audience || []).forEach((a) => tags.appendChild(el('span', 'badge badge--outline', a)));
    (item.purposes || []).forEach((p) => tags.appendChild(el('span', 'badge badge--outline', capitalize(p))));
    tags.hidden = !tags.children.length;

    const list = $('modal-functions');
    const functions = item.functions || [];
    // «Компонент — польза»: название компонента выделяем жирным
    list.replaceChildren(...functions.map((f) => {
      const li = el('li', '', '');
      const i = f.indexOf(' — ');
      if (i > 0) li.append(el('strong', '', f.slice(0, i)), f.slice(i));
      else li.textContent = f;
      return li;
    }));
    list.closest('.modal-section').hidden = functions.length === 0;

    // Позиция и стрелки (листаем в пределах найденных товаров)
    const inList = currentIndex !== -1;
    $('modal-pos').textContent = inList ? `${currentIndex + 1} из ${visible.length}` : '';
    $('modal-prev').disabled = !inList || currentIndex === 0;
    $('modal-next').disabled = !inList || currentIndex === visible.length - 1;

    $('modal-share').querySelector('span').textContent = 'Скопировать ссылку';

    // Кнопка заказа: в WhatsApp сразу подставляется название товара и ссылка на него
    const productUrl = `${location.origin}${location.pathname}#${encodeURIComponent(item.id)}`;
    const text = `Здравствуйте! Интересует: ${item.brand ? item.brand + ' — ' : ''}${item.name}\n${productUrl}`;
    $('modal-order').href = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(text)}`;
    modal.scrollTop = 0;

    history.replaceState(null, '', `${location.pathname}${location.search}#${encodeURIComponent(item.id)}`);
    document.title = `${item.name} — Каталог витаминов`;
  }

  // Открытие товара добавляет запись в историю браузера,
  // поэтому кнопка «назад» (стрелка в браузере, жест на телефоне) закрывает окно
  let modalInHistory = false;
  let closingByHistory = false;

  function openModal(item, trigger, fromHistory) {
    currentIndex = visible.indexOf(item);
    if (!modal.open) {
      lastFocused = trigger || document.activeElement;
      if (!fromHistory) {
        history.pushState({ modal: true }, '', `${location.pathname}${location.search}#${encodeURIComponent(item.id)}`);
        modalInHistory = true;
      } else {
        modalInHistory = !!(history.state && history.state.modal);
      }
      fillModal(item);
      modal.showModal(); // остальная страница становится недоступной, Esc закрывает окно
      document.body.classList.add('modal-open');
      $('modal-close').focus();
    } else {
      fillModal(item);
    }
  }

  function step(delta) {
    const next = visible[currentIndex + delta];
    if (next) openModal(next);
  }

  function closeModal() {
    if (modal.open) modal.close();
  }

  modal.addEventListener('close', () => {
    document.body.classList.remove('modal-open');
    document.title = 'Каталог витаминов';
    if (closingByHistory) {
      closingByHistory = false; // адрес уже поменял сам браузер
    } else if (modalInHistory) {
      history.back(); // закрыли крестиком — убираем запись, чтобы «назад» не открыл окно снова
    } else {
      history.replaceState(null, '', `${location.pathname}${location.search}`);
    }
    modalInHistory = false;

    // Возвращаем фокус на карточку открытого товара (даже если листали стрелками)
    const item = visible[currentIndex];
    const card = item && grid.querySelector(`.card[data-id="${CSS.escape(item.id)}"]`);
    const target = card || lastFocused;
    if (target && document.contains(target)) {
      target.focus({ preventScroll: !card });
      if (card) card.scrollIntoView({ block: 'nearest' });
    }
    currentIndex = -1;
  });

  // Клик по затемнённому фону
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  modal.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else trapFocus(modal, e);
  });


  $('modal-close').addEventListener('click', closeModal);
  $('modal-prev').addEventListener('click', () => step(-1));
  $('modal-next').addEventListener('click', () => step(1));

  $('modal-share').addEventListener('click', async () => {
    const label = $('modal-share').querySelector('span');
    try {
      await navigator.clipboard.writeText(`${location.origin}${location.pathname}${location.hash}`);
      label.textContent = 'Ссылка скопирована ✓';
    } catch (err) {
      label.textContent = 'Не удалось скопировать';
    }
  });

  /** Открывает товар из адреса вида …/#vitamin-d3 */
  function openFromHash() {
    const id = decodeURIComponent(location.hash.slice(1));
    if (!id) return;
    const item = items.find((v) => v.id === id);
    if (item) openModal(item, null, true);
  }

  // ---------- Обработчики ----------

  grid.addEventListener('click', (e) => {
    const card = e.target.closest('.card');
    if (!card) return;
    const item = visible.find((v) => v.id === card.dataset.id);
    if (item) openModal(item, card);
  });

  searchInput.addEventListener('input', () => {
    state.query = searchInput.value.trim();
    update();
  });

  // Enter в поиске на телефоне — спрятать клавиатуру и показать результаты
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') searchInput.blur();
    if (e.key === 'Escape' && searchInput.value) {
      e.preventDefault();
      searchInput.value = '';
      state.query = '';
      update();
    }
  });

  sortSelect.addEventListener('change', () => {
    state.sort = sortSelect.value;
    update({ push: true });
  });

  // Чекбоксы фильтров (один обработчик на всю панель)
  filtersPanel.addEventListener('change', (e) => {
    const input = e.target;
    if (input.type !== 'checkbox' || !state.selected[input.name]) return;
    if (input.checked) state.selected[input.name].add(input.value);
    else state.selected[input.name].delete(input.value);
    update({ push: true });
  });

  filtersPanel.querySelector('.facet-more').addEventListener('click', () => {
    brandsExpanded = !brandsExpanded;
    renderFacets();
  });

  // Все кнопки «Сбросить»
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="reset"]')) resetAll();
  });

  // На телефоне кнопка «Фильтры» открывает панель снизу,
  // на компьютере — возвращает скрытую колонку фильтров
  openFiltersBtn.addEventListener('click', () => {
    if (mobileQuery.matches) openFilters();
    else setCollapsed(false);
  });
  $('close-filters').addEventListener('click', closeFilters);
  filtersBackdrop.addEventListener('click', closeFilters);
  applyFiltersBtn.addEventListener('click', () => {
    closeFilters();
    $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  filtersPanel.addEventListener('keydown', (e) => {
    if (!filtersPanel.classList.contains('is-open')) return;
    if (e.key === 'Escape') closeFilters();
    else trapFocus(filtersPanel, e);
  });
  // Если экран расширился (поворот планшета) — закрываем выезжающую панель
  mobileQuery.addEventListener('change', (e) => { if (!e.matches) closeFilters(); });

  // Клавиша «/» — быстрый переход в поиск
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || modal.open) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    e.preventDefault();
    searchInput.focus();
  });

  // Кнопки «назад/вперёд» браузера восстанавливают фильтры
  window.addEventListener('popstate', () => {
    // Перерисовываем список, только если поменялись фильтры, а не просто закрылось окно
    if (location.search !== lastSearch) {
      lastSearch = location.search;
      readUrl();
      update();
    }
    if (location.hash) openFromHash();
    else if (modal.open) { closingByHistory = true; closeModal(); }
  });

  // Тень у липкой панели, когда страница прокручена
  const topbar = $('topbar');
  const header = document.querySelector('.site-header');
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      topbar.classList.toggle('is-stuck', !entry.isIntersecting);
    }).observe(header);
  }

  // ---------- Загрузка данных ----------

  // cache: 'no-cache' — браузер каждый раз сверяет файл с сервером,
  // поэтому после обновления каталога посетители сразу видят новые товары
  fetch('vitamins.json', { cache: 'no-cache' })
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then((data) => {
      items = Array.isArray(data) ? data.filter((v) => v && v.id && v.name) : [];
      readUrl();
      update();
      openFromHash();
    })
    .catch((err) => {
      console.error('Не удалось загрузить vitamins.json:', err);
      $('load-error').hidden = false;
      counter.textContent = 'Найдено: 0';
    });
})();
