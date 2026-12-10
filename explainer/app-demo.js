// CalNexo — приложение-прототип. Один код для explainer и hifi-prototype.
// Только синтетические данные, без сети и без AI: разбор фото имитируется.
// Правила релиза 1: AI не сохраняет без подтверждения, неизвестное значение ≠ 0,
// при сбое AI или плохом фото — понятное сообщение, повтор или ручной ввод.
//
// Использование:
//   container.innerHTML = CALNEXO_APP.markup();
//   CALNEXO_APP.attach(container, 'diary', { storageKey: 'calnexo.app.v2' });
// storageKey — необязательно: сохранять записи в localStorage этого браузера.
(() => {
  const DEMO_INGREDIENTS = [
    { id: 'chicken', name: 'Куриная грудка', grams: 140, kcal100: 165, protein100: 31, confidence: 'high' },
    { id: 'buckwheat', name: 'Гречка', grams: 120, kcal100: 110, protein100: 4.2, confidence: 'high' },
    { id: 'veg', name: 'Овощи на пару', grams: 80, kcal100: 35, protein100: 1.5, confidence: 'medium' },
    { id: 'sauce', name: 'Соус', grams: 30, kcal100: null, protein100: null, confidence: 'low' },
  ];
  const CONFIDENCE = { high: 'уверенно', medium: 'возможно', low: 'не уверен', manual: 'вручную' };
  const MEAL_TYPES = ['Завтрак', 'Обед', 'Ужин', 'Перекус'];
  const PHOTO_TYPES = /^image\/(jpeg|png|heic|heif|webp)$/;
  const PHOTO_EXT = /\.(jpe?g|png|heic|heif|webp)$/i;

  // ---------- Даты ----------
  const pad = (n) => String(n).padStart(2, '0');
  const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const todayKey = () => keyOf(new Date());
  const shiftKey = (k, days) => { const d = parseKey(k); d.setDate(d.getDate() + days); return keyOf(d); };
  const nowTime = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const fmtDate = (k, o) => new Intl.DateTimeFormat('ru-RU', o).format(parseKey(k));
  const weekday = (k) => fmtDate(k, { weekday: 'short' }).replace('.', '');
  const lastWeek = () => Array.from({ length: 7 }, (_, i) => shiftKey(todayKey(), i - 6));

  const fresh = () => DEMO_INGREDIENTS.map((item) => ({ ...item, removed: false }));
  // Синтетический дневник за неделю. В одной записи нет калорий — чтобы был виден пропуск.
  function seedEntries() {
    const t = todayKey();
    const e = (days, time, name, type, kcal, protein, approx = false) => ({ id: `seed-${days}-${time}`, date: shiftKey(t, -days), time, name, type, kcal, protein, approx });
    return [
      e(0, '08:30', 'Овсянка с бананом', 'Завтрак', 320, 11),
      e(0, '12:10', 'Творог', 'Перекус', null, 18),
      e(1, '09:00', 'Омлет с овощами', 'Завтрак', 290, 19),
      e(1, '19:40', 'Паста с курицей', 'Ужин', 610, 38, true),
      e(2, '13:15', 'Суп и хлеб', 'Обед', 420, 16),
      e(4, '08:50', 'Сырники', 'Завтрак', 380, 22),
      e(4, '20:00', 'Рыба с рисом', 'Ужин', 540, 35, true),
      e(5, '14:00', 'Салат с тунцом', 'Обед', 350, 27),
    ];
  }

  const state = {
    initialized: false,
    storageKey: null,
    screen: 'diary',
    entries: [],
    selected: todayKey(),
    ingredients: fresh(),
    dishName: 'Домашняя тарелка',
    mealType: 'Ужин',
    errorKind: null,
    confirmOpen: false,
    highlight: null,
    manual: { name: '', kcal: '', protein: '' },
    photoUrl: '',
    photoNotice: '',
    timer: null,
  };

  let host = null;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => (n === null || n === undefined ? '—' : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(n));
  const numOrNull = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));

  function sumKnown(values) {
    const known = values.filter((v) => Number.isFinite(v));
    return { value: known.length ? known.reduce((a, b) => a + b, 0) : null, missing: values.length - known.length };
  }
  const rowKcal = (i) => (i.kcal100 === null || !Number.isFinite(i.grams) ? null : (i.kcal100 * i.grams) / 100);
  const rowProtein = (i) => (i.protein100 === null || !Number.isFinite(i.grams) ? null : (i.protein100 * i.grams) / 100);
  const active = () => state.ingredients.filter((i) => !i.removed);
  const named = () => active().filter((i) => i.name.trim());
  const draftTotals = () => ({ kcal: sumKnown(named().map(rowKcal)), protein: sumKnown(named().map(rowProtein)) });

  // ---------- Хранение ----------
  function load() {
    if (!state.storageKey) return seedEntries();
    try {
      const raw = window.localStorage.getItem(state.storageKey);
      if (raw === null) return seedEntries();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : seedEntries();
    } catch { return seedEntries(); }
  }
  function persist() {
    if (!state.storageKey) return;
    try { window.localStorage.setItem(state.storageKey, JSON.stringify(state.entries)); } catch { /* хранилище недоступно — работаем в памяти */ }
  }

  function announce(text) {
    const live = host && host.querySelector('[data-live]');
    if (live) live.textContent = text;
  }

  function go(screen, message, focus = true) {
    clearTimeout(state.timer);
    state.screen = screen;
    state.confirmOpen = false;
    render();
    if (message) announce(message);
    if (focus) host?.querySelector('.ph-screen h3')?.focus({ preventScroll: true });
  }

  function clearPhoto() {
    if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
    state.photoUrl = '';
  }

  function startDraft() {
    clearPhoto();
    state.ingredients = fresh();
    state.dishName = 'Домашняя тарелка';
    state.manual = { name: '', kcal: '', protein: '' };
    state.photoNotice = '';
  }

  function analyze() {
    go('analyzing', 'Разбираем фото');
    state.timer = setTimeout(() => go('review', 'Черновик готов. Проверьте состав'), 1600);
  }

  function addEntry(entry) {
    state.entries = [...state.entries, entry];
    state.highlight = entry.id;
    persist();
  }

  // ---------- Общие куски ----------
  function statusBar() {
    return '<div class="ph-status"><span>9:41</span><span class="ph-island" aria-hidden="true"></span><span class="ph-sys" aria-hidden="true">●●● ▮</span></div>';
  }
  function plate(extra = '') {
    return `<div class="ph-plate ${extra}" aria-hidden="true"><i class="f-chicken"></i><i class="f-grain"></i><i class="f-veg"></i><i class="f-sauce"></i></div>`;
  }
  function picture(size = 'mini', extra = '') {
    return state.photoUrl ? `<img class="ph-photo ${size}" src="${state.photoUrl}" alt="Ваше фото блюда">` : plate(`${size} ${extra}`);
  }
  const head = (small, title, back) => `<div class="ph-head">${back ? `<button class="ph-back" data-action="${back}" aria-label="Назад">‹</button>` : ''}<div><small>${small}</small><h3 tabindex="-1">${title}</h3></div></div>`;
  const entryIcon = (type) => (type === 'Завтрак' ? '🥣' : type === 'Перекус' ? '🥛' : type === 'Обед' ? '🍲' : '🍽️');

  // ---------- Экраны ----------
  function diary() {
    const t = todayKey();
    const rows = state.entries.filter((e) => e.date === state.selected).sort((a, b) => a.time.localeCompare(b.time));
    const kcal = sumKnown(rows.map((e) => e.kcal));
    const protein = sumKnown(rows.map((e) => e.protein));
    const partial = rows.length && (kcal.missing || protein.missing);
    const strip = lastWeek().map((k) => {
      const has = state.entries.some((e) => e.date === k);
      return `<button class="ph-day ${k === state.selected ? 'is-on' : ''}" data-action="day" data-day="${k}" aria-pressed="${k === state.selected}" aria-label="${fmtDate(k, { weekday: 'long', day: 'numeric', month: 'long' })}"><span>${weekday(k)}</span><strong>${parseKey(k).getDate()}</strong><i class="${has ? 'has' : ''}"></i></button>`;
    }).join('');
    const list = rows.map((e) => `
      <li class="ph-entry ${state.highlight === e.id ? 'is-new' : ''}">
        <span class="ph-entry-icon" aria-hidden="true">${entryIcon(e.type)}</span>
        <span class="ph-entry-body"><strong>${esc(e.name)}</strong><small>${esc(e.type)} · ${esc(e.time)}${e.approx ? ' · <b class="ph-approx">≈ примерно</b>' : ''}</small></span>
        <span class="ph-entry-num">${fmt(e.kcal)}<small>${e.kcal === null ? 'нет данных' : 'ккал'}</small></span>
        <button class="ph-del" data-action="delete" data-id="${esc(e.id)}" aria-label="Удалить запись «${esc(e.name)}»">×</button>
      </li>`).join('');
    const title = state.selected === t ? 'Сегодня' : fmtDate(state.selected, { weekday: 'long' });
    return `
      <div class="ph-head"><div><small>${fmtDate(state.selected, { day: 'numeric', month: 'long' })}</small><h3 tabindex="-1" class="cap">${title}</h3></div><span class="ph-avatar" aria-hidden="true">✦</span></div>
      <div class="ph-week" role="group" aria-label="Выбрать день">${strip}</div>
      <div class="ph-summary">
        <div><small>Калории</small><strong>${fmt(kcal.value)}</strong><span>ккал</span></div>
        <div><small>Белок</small><strong>${fmt(protein.value)}</strong><span>г</span></div>
        ${partial ? '<p class="ph-note">Есть записи без данных — сумма неполная, пропуски не считаются нулём.</p>' : ''}
        ${rows.some((e) => e.approx) ? '<p class="ph-note">≈ Часть записей — приблизительная оценка по фото.</p>' : ''}
      </div>
      ${rows.length ? `<ul class="ph-list" aria-label="Записи за день">${list}</ul>` : `
        <div class="ph-empty"><span aria-hidden="true">🥗</span><strong>Пока нет записей</strong><p>Сфотографируйте блюдо или введите его вручную.</p></div>`}
      <button class="ph-cta" data-action="add">＋ Добавить блюдо</button>
      <button class="ph-link" data-action="reset">Сбросить демо-данные</button>`;
  }

  function stats() {
    const days = lastWeek().map((k) => {
      const rows = state.entries.filter((e) => e.date === k);
      return { k, rows, kcal: sumKnown(rows.map((e) => e.kcal)), protein: sumKnown(rows.map((e) => e.protein)) };
    });
    const count = days.reduce((n, d) => n + d.rows.length, 0);
    const activeDays = days.filter((d) => d.rows.length).length;
    const kcalDays = days.filter((d) => d.kcal.value !== null);
    const protDays = days.filter((d) => d.protein.value !== null);
    const avg = (arr, f) => (arr.length ? Math.round(arr.reduce((s, d) => s + d[f].value, 0) / arr.length) : null);
    const max = Math.max(1, ...days.map((d) => d.kcal.value || 0));
    const bars = days.map((d) => `
      <div class="ph-bar ${d.k === todayKey() ? 'is-today' : ''}"><small>${fmt(d.kcal.value)}</small><span class="ph-bar-track"><i style="height:${d.kcal.value === null ? 0 : Math.max(6, (d.kcal.value / max) * 100)}%"></i></span><span>${weekday(d.k)}</span></div>`).join('');
    return `
      ${head('Последние 7 дней', 'Статистика')}
      <div class="ph-tiles">
        <div class="ph-tile"><small>Записей</small><strong>${count}</strong><span>за 7 дней</span></div>
        <div class="ph-tile"><small>Дней с записями</small><strong>${activeDays}<em>/7</em></strong><span>по дневнику</span></div>
      </div>
      <section class="ph-chart" aria-label="Калории по дням">
        <div class="ph-chart-head"><strong>Калории по дням</strong><small>ккал</small></div>
        ${count ? `<div class="ph-bars" role="img" aria-label="Столбцы калорий за последние 7 дней">${bars}</div>` : '<p class="ph-fine">График появится после первой записи.</p>'}
      </section>
      <div class="ph-tiles">
        <div class="ph-tile"><small>Калории в среднем</small><strong>${fmt(avg(kcalDays, 'kcal'))}</strong><span>${kcalDays.length ? `по ${kcalDays.length} дн. с данными` : 'нет данных'}</span></div>
        <div class="ph-tile"><small>Белок в среднем</small><strong>${fmt(avg(protDays, 'protein'))}${protDays.length ? '<em> г</em>' : ''}</strong><span>${protDays.length ? `по ${protDays.length} дн. с данными` : 'нет данных'}</span></div>
      </div>
      <p class="ph-note">Это сумма ваших записей, а не норма или рекомендация. Пропущенные значения не считаются нулём.</p>`;
  }

  function addScreen() {
    return `
      ${head('Новая запись', 'Как добавить?', 'diary')}
      <button class="ph-option primary" data-action="pick-photo"><span class="ph-opt-icon dark" aria-hidden="true">◉</span><span><strong>Сфотографировать или выбрать фото</strong><small>JPG, PNG, HEIC или WEBP</small></span><b aria-hidden="true">→</b></button>
      ${state.photoNotice ? `<p class="ph-warn" role="alert">${esc(state.photoNotice)}</p>` : ''}
      <button class="ph-option" data-action="photo">${plate('mini')}<span><strong>Попробовать на примере</strong><small>Домашняя тарелка · демо-фото</small></span><b aria-hidden="true">→</b></button>
      <button class="ph-option" data-action="manual"><span class="ph-opt-icon" aria-hidden="true">✎</span><span><strong>Ввести вручную</strong><small>Название, калории и белок</small></span><b aria-hidden="true">→</b></button>
      <p class="ph-section-label">Проверить сценарии сбоя</p>
      <div class="ph-chips">
        <button class="ph-chip" data-action="fail-blur">Тёмное фото</button>
        <button class="ph-chip" data-action="fail-ai">AI недоступен</button>
      </div>
      <p class="ph-fine">Прототип без сети: фото не покидает браузер, разбор синтетический.</p>`;
  }

  function analyzing() {
    return `
      ${head('Шаг 2 из 4', 'Разбираем фото')}
      <div class="ph-scan">${picture('big')}<span class="ph-scanline" aria-hidden="true"></span>
        <span class="ph-tag t1">курица</span><span class="ph-tag t2">гречка</span><span class="ph-tag t3">овощи</span><span class="ph-tag t4">соус?</span></div>
      <p class="ph-center">Ищем ингредиенты и оцениваем порцию…</p>
      <button class="ph-link" data-action="diary">Отменить</button>`;
  }

  function ingredientRow(i) {
    if (i.removed) return `<li class="ph-ing is-removed"><span class="ph-ing-name">${esc(i.name || 'Ингредиент')}</span><button class="ph-link small" data-action="restore" data-id="${i.id}">Вернуть</button></li>`;
    const nameField = i.confidence === 'manual'
      ? `<input class="ph-ing-input" data-name="${i.id}" value="${esc(i.name)}" placeholder="Название ингредиента" aria-label="Название нового ингредиента" maxlength="40">`
      : `<span class="ph-ing-name">${esc(i.name)}</span>`;
    return `
      <li class="ph-ing">
        <div class="ph-ing-top">${nameField}<span class="ph-conf c-${i.confidence}">${CONFIDENCE[i.confidence]}</span>
          <button class="ph-x" data-action="remove" data-id="${i.id}" aria-label="Исключить ${esc(i.name || 'ингредиент')}">×</button></div>
        <div class="ph-ing-bottom">
          <div class="ph-stepper"><button data-action="minus" data-id="${i.id}" aria-label="Меньше: ${esc(i.name || 'ингредиент')}">−</button>
            <input type="number" min="0" max="2000" inputmode="numeric" value="${Number.isFinite(i.grams) ? i.grams : ''}" data-grams="${i.id}" aria-label="Граммы: ${esc(i.name || 'ингредиент')}"><span>г</span>
            <button data-action="plus" data-id="${i.id}" aria-label="Больше: ${esc(i.name || 'ингредиент')}">+</button></div>
          <span class="ph-ing-kcal" data-kcal="${i.id}">${kcalCell(i)}</span>
        </div>
      </li>`;
  }
  const kcalCell = (i) => (rowKcal(i) === null ? '— <small>нет данных</small>' : `${fmt(rowKcal(i))} <small>ккал</small>`);

  function review() {
    const t = draftTotals();
    const none = named().length === 0;
    return `
      ${head('Шаг 3 из 4 · проверка', 'Проверьте состав', 'add')}
      <div class="ph-draft">
        <div class="ph-draft-top">${picture('mini')}<span><input class="ph-dish" data-dish value="${esc(state.dishName)}" aria-label="Название блюда" maxlength="40"><span class="ph-approx-badge">≈ Приблизительно</span></span></div>
        ${state.photoUrl ? '<p class="ph-fine">Ваше фото не отправляется. Состав ниже — пример, а не распознавание.</p>' : ''}
        <div class="ph-totals"><div><small>Калории</small><strong data-total="kcal">≈ ${fmt(t.kcal.value)}</strong></div><div><small>Белок</small><strong data-total="protein">≈ ${fmt(t.protein.value)} г</strong></div></div>
        <p class="ph-note" data-total="missing" ${t.kcal.missing ? '' : 'hidden'}>Без учёта ингредиентов без данных: их калории неизвестны, а не равны нулю.</p>
      </div>
      <ul class="ph-ings" aria-label="Распознанные ингредиенты">${state.ingredients.map(ingredientRow).join('')}</ul>
      <button class="ph-link small left" data-action="add-ing">＋ Добавить ингредиент</button>
      ${none ? '<p class="ph-warn" role="alert">В составе нет ни одного ингредиента. Верните их, добавьте новый или введите блюдо вручную.</p>' : ''}
      <label class="ph-field"><span>Приём пищи</span><select data-meal-type>${MEAL_TYPES.map((m) => `<option ${m === state.mealType ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
      <div class="ph-actions"><button class="ph-ghost" data-action="manual">Вручную</button><button class="ph-cta" data-action="ask-save" ${none ? 'disabled' : ''}>Сохранить…</button></div>
      ${state.confirmOpen ? confirmSheet(t) : ''}`;
  }

  function confirmSheet(t) {
    const day = state.selected === todayKey() ? 'сегодня' : fmtDate(state.selected, { day: 'numeric', month: 'long' });
    return `
      <div class="ph-sheet-backdrop" data-action="cancel-save"></div>
      <div class="ph-sheet" role="dialog" aria-modal="true" aria-labelledby="ph-sheet-title">
        <span class="ph-grabber" aria-hidden="true"></span>
        <p class="ph-step">Шаг 4 из 4</p>
        <h4 id="ph-sheet-title">Сохранить в дневник?</h4>
        <p>«${esc(state.dishName.trim() || 'Блюдо')}» · ${state.mealType}, ${day} · ≈ ${fmt(t.kcal.value)} ккал · ≈ ${fmt(t.protein.value)} г белка. Запись будет отмечена как приблизительная${t.kcal.missing ? ', часть состава — без данных' : ''}.</p>
        <div class="ph-actions"><button class="ph-ghost" data-action="cancel-save">Отмена</button><button class="ph-cta" data-action="save">Да, сохранить</button></div>
      </div>`;
  }

  function errorScreen() {
    const ai = state.errorKind === 'ai';
    return `
      ${head(ai ? 'Сервис оценки' : 'Качество фото', ai ? 'AI временно недоступен' : 'Фото слишком тёмное', 'add')}
      <div class="ph-error">${picture('mid', ai ? '' : 'dark')}<p>${ai
        ? 'Не удалось получить оценку. Ваше фото осталось в черновике — ничего не потерялось.'
        : 'Не получается разобрать состав. Попробуйте переснять при хорошем свете.'}</p></div>
      <button class="ph-cta" data-action="${ai ? 'retry' : 'pick-photo'}">${ai ? 'Повторить попытку' : 'Переснять'}</button>
      <button class="ph-ghost wide" data-action="manual">Ввести вручную</button>
      <button class="ph-link" data-action="diary">Отменить запись</button>`;
  }

  function manualScreen() {
    const m = state.manual;
    return `
      ${head('Ручной ввод', 'Добавить блюдо', 'add')}
      <form class="ph-form" data-form="manual">
        <label class="ph-field"><span>Название</span><input name="name" required maxlength="40" placeholder="Например, суп" value="${esc(m.name)}"></label>
        <div class="ph-two">
          <label class="ph-field"><span>Калории</span><input name="kcal" type="number" min="0" max="5000" inputmode="numeric" placeholder="не знаю" value="${esc(m.kcal)}"></label>
          <label class="ph-field"><span>Белок, г</span><input name="protein" type="number" min="0" max="500" inputmode="numeric" placeholder="не знаю" value="${esc(m.protein)}"></label>
        </div>
        <label class="ph-field"><span>Приём пищи</span><select name="type">${MEAL_TYPES.map((t) => `<option ${t === state.mealType ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <p class="ph-fine">Пустое поле останется пустым — оно не превратится в ноль.</p>
        <button class="ph-cta" type="submit">Сохранить в дневник</button>
      </form>`;
  }

  const SCREENS = { diary, stats, add: addScreen, analyzing, review, error: errorScreen, manual: manualScreen };

  function render() {
    if (!host || !host.isConnected) return;
    const screenEl = host.querySelector('[data-screen]');
    screenEl.className = `ph-screen s-${state.screen}`;
    screenEl.innerHTML = SCREENS[state.screen]();
    host.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.tab === state.screen)));
    if (state.confirmOpen) host.querySelector('.ph-sheet .ph-cta')?.focus();
  }

  function refreshNumbers() {
    const t = draftTotals();
    state.ingredients.forEach((i) => { const cell = host.querySelector(`[data-kcal="${i.id}"]`); if (cell) cell.innerHTML = kcalCell(i); });
    host.querySelector('[data-total="kcal"]').textContent = `≈ ${fmt(t.kcal.value)}`;
    host.querySelector('[data-total="protein"]').textContent = `≈ ${fmt(t.protein.value)} г`;
    host.querySelector('[data-total="missing"]').hidden = !t.kcal.missing;
    const none = named().length === 0;
    const save = host.querySelector('[data-action="ask-save"]');
    if (save) save.disabled = none;
  }

  const findIng = (id) => state.ingredients.find((i) => i.id === id);

  function onClick(event) {
    const btn = event.target.closest('[data-action]');
    if (!btn || !host.contains(btn) || btn.disabled) return;
    const { action, id } = btn.dataset;
    const ing = id ? findIng(id) : null;
    switch (action) {
      case 'tab-diary': go('diary', 'Дневник'); break;
      case 'tab-stats': go('stats', 'Статистика за 7 дней'); break;
      case 'day': state.selected = btn.dataset.day; state.highlight = null; render(); host.querySelector(`[data-day="${state.selected}"]`)?.focus(); announce(fmtDate(state.selected, { weekday: 'long', day: 'numeric', month: 'long' })); break;
      case 'add': startDraft(); go('add', 'Выберите способ добавления'); break;
      case 'diary': clearPhoto(); go('diary', 'Запись не сохранена'); break;
      case 'pick-photo': host.querySelector('[data-file]').click(); break;
      case 'photo': clearPhoto(); analyze(); break;
      case 'retry': analyze(); break;
      case 'fail-blur': state.errorKind = 'blur'; go('analyzing', null, false); state.timer = setTimeout(() => go('error', 'Фото слишком тёмное'), 1100); break;
      case 'fail-ai': state.errorKind = 'ai'; go('analyzing', null, false); state.timer = setTimeout(() => go('error', 'AI временно недоступен. Фото сохранено в черновике'), 1100); break;
      case 'manual': go('manual', 'Ручной ввод'); break;
      case 'minus': ing.grams = Math.max(0, (ing.grams || 0) - 10); render(); host.querySelector(`[data-action="minus"][data-id="${id}"]`)?.focus(); break;
      case 'plus': ing.grams = Math.min(2000, (ing.grams || 0) + 10); render(); host.querySelector(`[data-action="plus"][data-id="${id}"]`)?.focus(); break;
      case 'remove': ing.removed = true; render(); announce(`${ing.name || 'Ингредиент'} исключён`); host.querySelector(`[data-action="restore"][data-id="${id}"]`)?.focus(); break;
      case 'restore': ing.removed = false; render(); announce(`${ing.name || 'Ингредиент'} возвращён`); break;
      case 'add-ing': {
        const nid = `new-${Date.now()}`;
        state.ingredients = [...state.ingredients, { id: nid, name: '', grams: 50, kcal100: null, protein100: null, confidence: 'manual', removed: false }];
        render(); host.querySelector(`[data-name="${nid}"]`)?.focus();
        announce('Добавлен ингредиент. Калорийность нового ингредиента неизвестна');
        break;
      }
      case 'ask-save': state.confirmOpen = true; render(); announce('Подтвердите сохранение'); break;
      case 'cancel-save': state.confirmOpen = false; render(); announce('Сохранение отменено, черновик на месте'); host.querySelector('[data-action="ask-save"]')?.focus(); break;
      case 'save': {
        const t = draftTotals();
        addEntry({ id: `e${Date.now()}`, date: state.selected, time: nowTime(), name: state.dishName.trim() || 'Блюдо', type: state.mealType, kcal: t.kcal.value === null ? null : Math.round(t.kcal.value), protein: t.protein.value === null ? null : Math.round(t.protein.value), approx: true });
        clearPhoto();
        go('diary', 'Сохранено в дневник с отметкой «примерно»');
        break;
      }
      case 'delete': {
        const e = state.entries.find((x) => x.id === id);
        state.entries = state.entries.filter((x) => x.id !== id); persist(); render();
        announce(`Запись «${e ? e.name : ''}» удалена`); host.querySelector('[data-action="add"]')?.focus();
        break;
      }
      case 'reset': state.entries = seedEntries(); state.selected = todayKey(); state.highlight = null; persist(); go('diary', 'Демо-данные восстановлены'); break;
      default: break;
    }
  }

  function onInput(event) {
    const el = event.target;
    if (el.dataset.grams) {
      const n = numOrNull(el.value);
      findIng(el.dataset.grams).grams = n === null ? null : Math.min(2000, Math.max(0, n));
      refreshNumbers();
    }
    if (el.dataset.name) { findIng(el.dataset.name).name = el.value; refreshNumbers(); }
    if (el.matches('[data-dish]')) state.dishName = el.value;
    if (el.matches('[data-meal-type]')) state.mealType = el.value;
    const form = el.closest('[data-form="manual"]');
    if (form && el.name in state.manual) state.manual[el.name] = el.value;
    if (form && el.name === 'type') state.mealType = el.value;
  }

  function onFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return; // пользователь закрыл выбор — ничего не меняем
    const ok = PHOTO_TYPES.test(file.type) || (!file.type && PHOTO_EXT.test(file.name));
    if (!ok) {
      state.photoNotice = 'Этот формат не подходит. Выберите JPG, PNG, HEIC или WEBP — или введите блюдо вручную.';
      go('add', state.photoNotice, false);
      return;
    }
    if (file.size === 0) {
      state.photoNotice = 'Файл пустой. Выберите другое фото или введите блюдо вручную.';
      go('add', state.photoNotice, false);
      return;
    }
    clearPhoto();
    state.photoNotice = '';
    state.photoUrl = URL.createObjectURL(file);
    analyze();
  }

  function onSubmit(event) {
    if (!event.target.matches('[data-form="manual"]')) return;
    event.preventDefault();
    const m = state.manual;
    addEntry({ id: `e${Date.now()}`, date: state.selected, time: nowTime(), name: m.name.trim() || 'Блюдо', type: state.mealType, kcal: numOrNull(m.kcal), protein: numOrNull(m.protein), approx: false });
    clearPhoto();
    go('diary', 'Сохранено в дневник');
  }

  function onKey(event) {
    if (event.key === 'Escape' && state.confirmOpen) { event.stopPropagation(); state.confirmOpen = false; render(); host.querySelector('[data-action="ask-save"]')?.focus(); }
  }

  window.CALNEXO_APP = {
    markup() {
      return `<div class="phone-shell" data-app>
        <div class="phone-frame">
          ${statusBar()}
          <div data-screen class="ph-screen"></div>
          <nav class="ph-tabbar" aria-label="Навигация приложения"><button data-action="tab-diary" data-tab="diary">⌂<small>Дневник</small></button><button class="ph-fab" data-action="add" aria-label="Добавить блюдо">＋</button><button data-action="tab-stats" data-tab="stats">▥<small>Статистика</small></button></nav>
          <span class="ph-home" aria-hidden="true"></span>
          <input type="file" data-file class="visually-hidden" tabindex="-1" aria-hidden="true" accept="image/jpeg,image/png,image/heic,image/heif,image/webp">
          <span class="visually-hidden" role="status" aria-live="polite" data-live></span>
        </div>
      </div>`;
    },
    attach(container, startScreen, options = {}) {
      host = container.querySelector('[data-app]');
      if (!host) return;
      if (!state.initialized) {
        state.storageKey = options.storageKey || null;
        state.entries = load();
        state.initialized = true;
      }
      host.addEventListener('click', onClick);
      host.addEventListener('input', onInput);
      host.addEventListener('change', onInput);
      host.addEventListener('submit', onSubmit);
      host.addEventListener('keydown', onKey);
      host.querySelector('[data-file]').addEventListener('change', onFile);
      clearTimeout(state.timer);
      if (startScreen === 'review') { startDraft(); state.screen = 'review'; }
      else if (startScreen) state.screen = startScreen;
      state.confirmOpen = false;
      render();
    },
  };
})();
