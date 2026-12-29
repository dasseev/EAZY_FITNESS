const panels = document.querySelectorAll('[data-demo-panel]');
const buttons = document.querySelectorAll('[data-demo-section]');
const demoFrame = document.getElementById('site-preview');
const demoEditor = document.getElementById('site-editor');
const demoPublished = document.getElementById('demo-published');
const editorStatus = document.getElementById('demo-editor-status');
const promoStatus = document.getElementById('demo-promo-status');
const courseStatus = document.getElementById('demo-course-status');
const stateKey = 'eazy-admin-demo-v1';
const coursePeriods = { 1: '1 месяц', 3: '3 месяца', 12: '12 месяцев' };
let activeSection = 'prices';
let showPublished = false;
let siteSource;
const saved = { draft: {}, published: {}, courses: [], hiddenCourses: [], promos: [{ code: 'DEMO10', percent: '10', scope: '', ends_on: '', active: true }] };
try {
  const previous = JSON.parse(localStorage.getItem(stateKey) || 'null');
  if (previous?.draft && previous.published && Array.isArray(previous.promos)) Object.assign(saved, previous);
} catch {
  // The demo is usable in a temporary session when storage is unavailable.
}
const textSections = {
  home: 'Первый экран', approach: 'О Дарье', 'online-course': 'Онлайн-курсы',
  directions: 'Очные тренировки', schedule: 'Расписание', prices: 'Условия абонементов',
  faq: 'Частые вопросы', partners: 'Партнёры', contacts: 'Подвал',
};

function saveDemo() {
  try {
    localStorage.setItem(stateKey, JSON.stringify(saved));
    return true;
  } catch {
    return false;
  }
}

function card(container, title, open) {
  const details = document.createElement('details');
  details.className = 'card';
  details.open = open;
  const summary = document.createElement('summary');
  summary.textContent = title;
  const fields = document.createElement('div');
  fields.className = 'fields';
  details.append(summary, fields);
  container.append(details);
  return fields;
}

function field(container, name, value, title, numeric) {
  const label = document.createElement('label');
  const caption = document.createElement('span');
  caption.textContent = title;
  const input = document.createElement(numeric ? 'input' : 'textarea');
  input.name = name;
  if (numeric) {
    input.type = 'number';
    input.min = '1';
    input.max = '1000000';
    input.step = '0.01';
  } else {
    caption.className = 'sr-only';
    input.rows = value.length > 90 ? 3 : 2;
    input.maxLength = 2000;
  }
  input.defaultValue = value;
  input.value = saved.draft[name] ?? value;
  label.append(caption, input);
  container.append(label);
}

function updateDemoView() {
  demoPublished.setAttribute('aria-pressed', String(showPublished));
  demoPublished.textContent = showPublished ? 'Вернуться к предпросмотру' : 'Показать опубликованное демо';
  for (const field of demoEditor.elements) {
    if (!showPublished || !field.name || field.name === 'action') {
      update(field);
      continue;
    }
    const stored = field.cloneNode();
    stored.value = saved.published[field.name] ?? field.defaultValue;
    update(stored);
  }
}

function updateDemoCatalog(site) {
  for (const added of site.querySelectorAll('[data-demo-course]')) added.remove();
  for (const item of site.querySelectorAll('#online-course article[id]')) {
    item.hidden = saved.hiddenCourses.includes(item.id);
  }
  const template = document.getElementById('demo-course-card');
  for (const course of saved.courses) {
    const inEroflex = course.group === 'eroflex';
    const target = site.querySelector(inEroflex ? '#eroflex-courses' : '.online-programs');
    if (!target) continue;
    const article = site.importNode(template.content.firstElementChild, true);
    article.id = course.id;
    article.dataset.demoCourse = '';
    article.hidden = course.hidden;
    article.className = inEroflex ? 'course course-two' : 'online-card';
    article.firstElementChild.className = inEroflex ? 'course-description' : 'online-card-copy';
    article.querySelector('h3').textContent = course.name;
    const subtitle = article.querySelector('.program-benefit');
    subtitle.textContent = course.subtitle;
    subtitle.hidden = !course.subtitle;
    article.querySelector('.demo-course-description').textContent = course.description;
    const tariffs = article.querySelector('dl');
    for (const [term, price] of Object.entries(course.rates)) {
      const row = site.createElement('div');
      const label = site.createElement('dt');
      const amount = site.createElement('dd');
      label.textContent = coursePeriods[term];
      amount.dataset.sitePrice = `${course.id}.${term}`;
      amount.textContent = `${rubles.format(price)} ₽`;
      row.append(label, amount);
      tariffs.append(row);
    }
    const link = article.querySelector('a');
    link.href = `checkout.html?course=${encodeURIComponent(course.id)}`;
    link.setAttribute('aria-label', `Купить курс «${course.name}»`);
    target.append(article);
  }
}

function previewSite() {
  const loaded = demoFrame.contentDocument;
  return loaded?.getElementById('online-course') ? loaded : null;
}

function renderCourses() {
  const container = document.getElementById('demo-courses');
  const template = document.getElementById('demo-course-template');
  container.replaceChildren();

  function refresh(message) {
    courseStatus.textContent = saveDemo() ? message : 'Каталог обновлён до перезагрузки страницы.';
    refreshDemoCatalog();
    renderCourses();
  }

  for (const [index, course] of [{}, ...saved.courses].entries()) {
    const details = template.content.firstElementChild.cloneNode(true);
    const form = details.querySelector('form');
    details.querySelector('summary').textContent = index ? course.name + (course.hidden ? ' · скрыт' : '') : 'Добавить курс';
    form.querySelector('button').textContent = index ? 'Сохранить курс' : 'Добавить курс';
    for (const name of ['group', 'name', 'subtitle', 'description']) {
      if (course[name]) form.elements[name].value = course[name];
    }
    for (const [term, price] of Object.entries(course.rates ?? {})) form.elements[`price-${term}`].value = price;
    form.elements.visible.checked = !course.hidden;
    form.addEventListener('submit', event => {
      event.preventDefault();
      const data = new FormData(form);
      const name = data.get('name').trim();
      const description = data.get('description').trim();
      const rates = Object.fromEntries(Object.keys(coursePeriods).flatMap(term => {
        const price = data.get(`price-${term}`);
        return price ? [[term, Number(price)]] : [];
      }));
      if (!name || !description || !Object.keys(rates).length) {
        courseStatus.textContent = 'Заполни название, описание и цену хотя бы для одного срока.';
        return;
      }
      const entry = {
        id: course.id ?? `course-${crypto.randomUUID()}`, group: data.get('group'), name, description,
        subtitle: data.get('subtitle').trim(), rates, hidden: !data.has('visible'),
      };
      if (index) saved.courses[index - 1] = entry;
      else saved.courses.push(entry);
      refresh('Курс сохранён в демо.');
    });
    container.append(details);
  }
  const site = previewSite() ?? siteSource;
  for (const item of site?.querySelectorAll('#online-course article[id]:not([data-demo-course])') ?? []) {
    const name = item.querySelector('h3').textContent.trim();
    const hidden = saved.hiddenCourses.includes(item.id);
    const fields = card(container, name + (hidden ? ' · скрыт' : ''), false);
    const help = document.createElement('p');
    help.textContent = 'Название и описание можно изменить во вкладке «Тексты», стоимость — во вкладке «Цены».';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.textContent = hidden ? 'Вернуть в каталог' : 'Убрать из каталога';
    toggle.addEventListener('click', () => {
      if (hidden) saved.hiddenCourses = saved.hiddenCourses.filter(id => id !== item.id);
      else saved.hiddenCourses.push(item.id);
      refresh('Каталог демо обновлён.');
    });
    fields.append(help, toggle);
  }
}

function refreshDemoCatalog() {
  const site = previewSite() ?? siteSource;
  if (!site) return;
  updateDemoCatalog(site);
  renderPromos(site);
}

function renderPromos(site) {
  const container = document.getElementById('demo-promos');
  const template = document.getElementById('demo-promo-template');
  const choices = Array.from(site.querySelectorAll('#online-course article[id]')).flatMap(course => {
    const title = course.querySelector('h3').textContent.trim();
    const periods = Array.from(course.querySelectorAll('[data-site-price]'), price => [price.dataset.sitePrice, `${title} · ${price.previousElementSibling.textContent.trim()}`]);
    return [[course.id, title], ...periods];
  });
  container.replaceChildren();
  const entries = [{ code: '', percent: '10', scope: '', ends_on: '', active: true }, ...saved.promos];
  entries.forEach((promo, index) => {
    const form = template.content.firstElementChild.cloneNode(true);
    form.querySelector('h3').textContent = index ? promo.code : 'Новый промокод';
    form.querySelector('button').textContent = index ? 'Сохранить' : 'Добавить промокод';
    const scope = form.elements.scope;
    for (const [value, label] of choices) scope.add(new Option(label, value));
    for (const field of ['code', 'percent', 'scope', 'ends_on']) form.elements[field].value = promo[field];
    form.elements.active.checked = promo.active;
    form.addEventListener('submit', event => {
      event.preventDefault();
      const values = new FormData(form);
      const code = values.get('code').trim().toUpperCase();
      if (!/^[\p{L}\p{N}_-]{1,48}$/u.test(code) || saved.promos.some((item, position) => position !== index - 1 && item.code === code)) {
        promoStatus.textContent = 'Введите уникальный код из букв, цифр, дефиса или знака подчёркивания.';
        return;
      }
      const next = { code, percent: values.get('percent'), scope: values.get('scope'), ends_on: values.get('ends_on'), active: values.has('active') };
      if (index) saved.promos[index - 1] = next;
      else saved.promos.unshift(next);
      promoStatus.textContent = saveDemo() ? 'Промокод сохранён в демо.' : 'Промокод изменён до обновления страницы.';
      renderPromos(site);
    });
    container.append(form);
  });
}

function populateDemo(site) {
  if (!site?.getElementById('online-course')) return;
  siteSource ??= site;
  const priceContainer = document.getElementById('demo-price-fields');
  const textContainer = document.getElementById('demo-text-fields');
  if (priceContainer.childElementCount) return;
  const priceCards = new Map();
  const textCards = new Map();

  for (const price of site.querySelectorAll('[data-site-price]')) {
    const name = price.dataset.sitePrice;
    const [course, period] = name.split('.');
    const heading = price.closest('article')?.querySelector('h3')?.textContent.trim();
    const group = course === 'offline' ? 'Очные занятия' : heading;
    if (!priceCards.has(course)) priceCards.set(course, card(priceContainer, group, true));
    const rate = course === 'offline' ? `${heading} · ${price.previousElementSibling.textContent.trim()}` : `Срок ${period} мес.`;
    field(priceCards.get(course), name, price.textContent.replace(/[^\d,.]/g, '').replace(',', '.'), rate, true);
  }

  for (const text of site.querySelectorAll('[data-site-field]')) {
    const name = text.dataset.siteField;
    const group = name.split('.')[0];
    const title = textSections[group];
    if (!textCards.has(group)) textCards.set(group, card(textContainer, title, false));
    field(textCards.get(group), name, text.textContent.trim(), `Текст в блоке «${title}»`, false);
  }
}

function connectDemo() {
  const site = previewSite() ?? siteSource;
  if (!site) return;
  populateDemo(site);
  updateDemoView();
  refreshDemoCatalog();
  renderCourses();
}

async function loadDemoSource() {
  try {
    const response = await fetch(new URL('index.html', location.href), { cache: 'no-cache' });
    if (!response.ok) throw new Error('Demo catalog unavailable');
    const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
    if (!doc.getElementById('online-course')) throw new Error('Demo catalog missing');
    if (!siteSource) {
      siteSource = doc;
      connectDemo();
    }
  } catch {
    if (!siteSource) courseStatus.textContent = 'Не удалось загрузить существующие курсы. Попробуй обновить страницу.';
  }
}

demoEditor.addEventListener('submit', event => {
  event.preventDefault();
  const selected = document.getElementById(activeSection);
  const fields = Array.from(selected.querySelectorAll('[name]'));
  if (fields.some(field => !field.value.trim() || !field.validity.valid)) {
    editorStatus.textContent = 'Проверь заполнение полей.';
    return;
  }
  const edits = Object.fromEntries(fields.map(field => [field.name, field.value.trim()]));
  Object.assign(saved.draft, edits);
  const publish = event.submitter?.value === 'publish';
  if (publish) Object.assign(saved.published, edits);
  const persisted = saveDemo();
  editorStatus.textContent = persisted ? (publish ? 'Изменения опубликованы в демо.' : 'Черновик сохранён в демо.') : 'Изменения действуют до обновления страницы.';
  updateDemoView();
});
demoEditor.addEventListener('input', () => {
  if (showPublished) {
    showPublished = false;
    updateDemoView();
  }
  editorStatus.textContent = '';
});
demoPublished.addEventListener('click', () => {
  showPublished = !showPublished;
  updateDemoView();
});
demoFrame.addEventListener('load', connectDemo);
renderCourses();
connectDemo();
if (!siteSource) loadDemoSource();
for (const button of buttons) {
  button.addEventListener('click', () => {
    const selected = button.dataset.demoSection;
    activeSection = selected;
    demoEditor.hidden = selected !== 'prices' && selected !== 'texts';
    for (const panel of panels) panel.hidden = panel.id !== selected;
    for (const item of buttons) item.setAttribute('aria-pressed', String(item === button));
    const target = { courses: 'online-course', texts: 'home', prices: 'online-course' }[selected];
    if (target) {
      const anchor = demoFrame.contentDocument?.getElementById(target);
      if (anchor) demoFrame.contentWindow.scrollTo({ top: anchor.offsetTop, behavior: 'instant' });
    }
  });
}
