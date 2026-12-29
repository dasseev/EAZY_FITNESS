import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { courseGroups, coursePeriods, escapeHtml as html, getEdits, priceFields, saveEdits, siteCourses, textFields } from './site-data.mjs';

const sections = { home: 'Первый экран', approach: 'О Дарье', 'online-course': 'Онлайн-курсы', directions: 'Очные тренировки', schedule: 'Расписание', prices: 'Условия абонементов', faq: 'Частые вопросы', partners: 'Партнёры', contacts: 'Подвал' };
const tabs = { courses: 'Курсы', prices: 'Цены', texts: 'Тексты', promos: 'Промокоды', orders: 'Заказы' };
const offline = ['EAZY FITNESS · Пробное', 'EAZY FITNESS · 4 занятия', 'EAZY FITNESS · 8 занятий', 'EAZY FITNESS · 12 занятий', 'EAZY FITNESS · Безлимит', 'EROFLEX · Пробное', 'EROFLEX · 4 занятия', 'EROFLEX · 8 занятий', 'EROFLEX · Комбо'];
const ttl = 8 * 3600 * 1000;
const hash = value => createHash('sha256').update(value).digest();

export function createAdmin({ db, ordersDb, password, origin, route }) {
  const sessions = new Map();
  const attempts = new Map();
  const secret = hash(password);
  const cookie = `Path=/; HttpOnly; SameSite=Strict${origin.startsWith('https:') ? '; Secure' : ''}`;
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'same-origin' };
  const promoId = form => Number(form.get('id'));

  function authenticated(request) {
    const token = request.headers.get('cookie')?.match(/(?:^|;\s*)eazy_admin=([\da-f]{64})(?:;|$)/)?.[1];
    return sessions.get(token) > Date.now() ? token : null;
  }

  function page(title, body, status = 200) {
    return new Response(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${html(title)} · EAZY FITNESS</title><link rel="stylesheet" href="${route}/style.css"></head><body><main>${body}</main></body></html>`, {
      status, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'self'; font-src 'self'; script-src 'self'; frame-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" },
    });
  }

  const redirect = (location, extra = {}) => new Response(null, { status: 303, headers: { ...headers, Location: location, ...extra } });
  const login = (message = '', status = 200) => page('Вход', `<section class="login"><p class="brand">EAZY FITNESS</p><h1>Вход для Дарьи</h1><form method="post" action="${route}/login"><label>Пароль<input type="password" name="password" autocomplete="current-password" maxlength="256" required></label><button>Войти</button></form>${message ? `<p role="status">${html(message)}</p>` : ''}</section>`, status);

  function withPreview(content, anchor) {
    return `<div class="editor-layout">${content}
      <aside class="editor-preview" aria-labelledby="preview-heading"><div class="preview-bar"><h3 id="preview-heading">Предпросмотр сайта</h3><div role="group" aria-label="Размер экрана"><button type="button" class="secondary" data-preview-width="1280" aria-pressed="true">Компьютер</button><button type="button" class="secondary" data-preview-width="390" aria-pressed="false">Телефон</button></div></div><div class="preview-viewport"><iframe id="site-preview" title="Предпросмотр сайта" src="/?draft=1&amp;embed=1#${anchor}" sandbox="allow-same-origin"></iframe></div><a class="preview-link" href="/?draft=1#${anchor}" target="_blank" rel="noopener">Открыть предпросмотр</a></aside></div><script defer src="/assets/navigation.js"></script><script defer src="${route}/preview.js?v=20261229-1"></script>`;
  }

  function editor(kind) {
    const { draft, published, revision } = getEdits(db, kind);
    const courses = siteCourses(db, { includeHidden: true });
    const defaults = kind === 'prices' ? priceFields : textFields;
    const groups = Object.create(null);
    for (const [id, fallback] of Object.entries(defaults)) {
      const [part, term] = id.split('.');
      const value = draft[id] ?? fallback;
      const group = kind === 'texts' ? sections[part] : part === 'offline' ? 'Очные занятия' : courses[part]?.[0];
      const field = kind === 'texts'
        ? `<label><span class="sr-only">Текст в блоке ${html(group)}, поле ${term}</span><textarea name="${id}" rows="${fallback.length > 90 ? 3 : 2}" maxlength="2000" required>${html(value)}</textarea></label>`
        : `<label>${html(part === 'offline' ? offline[Number(term) - 1] : `Срок ${term} мес.`)}<input type="number" name="${id}" min="1" max="1000000" step="0.01" required value="${value / 100}"></label>`;
      (groups[group] ??= []).push(field);
    }
    const hasDraft = Object.keys(defaults).some(id => (draft[id] ?? defaults[id]) !== (published[id] ?? defaults[id]));
    const form = `<form id="site-editor" method="post" action="${route}?tab=${kind}"><input type="hidden" name="revision" value="${revision}">
      ${Object.entries(groups).map(([group, fields]) => `<details class="card" ${kind === 'prices' ? 'open' : ''}><summary>${html(group)}</summary><div class="fields">${fields.join('')}</div></details>`).join('')}
      <div class="actions"><button class="secondary" name="action" value="draft">Сохранить черновик</button><button name="action" value="publish">Опубликовать</button></div></form>`;
    return `<p>${kind === 'prices' ? 'Цены указываются в рублях.' : 'Выбери блок и отредактируй его тексты.'} ${hasDraft ? 'Есть неопубликованные изменения.' : ''}</p>` +
      withPreview(form, kind === 'prices' ? 'online-course' : 'home');
  }

  function storeEditor(kind, values) {
    const action = values.get('action');
    const revision = Number(values.get('revision'));
    if (!['draft', 'publish'].includes(action) || !Number.isSafeInteger(revision)) return false;
    const edits = {};
    for (const id of Object.keys(kind === 'prices' ? priceFields : textFields)) {
      const text = values.get(id)?.trim();
      if (!text || text.length > 2000) return false;
      if (kind === 'prices' && (!/^\d+(?:\.\d{1,2})?$/.test(text) || Number(text) < 1 || Number(text) > 1e6)) return false;
      edits[id] = kind === 'prices' ? Math.round(Number(text) * 100) : text;
    }
    return saveEdits(db, kind, revision, edits, action);
  }

  function courseEditor() {
    const { published, revision } = getEdits(db, 'catalog');
    const courses = siteCourses(db, { includeHidden: true });
    const formStart = id => `<form method="post" action="${route}?tab=courses"><input type="hidden" name="id" value="${html(id)}"><input type="hidden" name="revision" value="${revision}">`;
    function courseForm(id, course) {
      const groupOptions = Object.entries(courseGroups).map(([value, name]) =>
        `<option value="${value}"${value === course.group ? ' selected' : ''}>${name}</option>`).join('');
      const rates = Object.entries(coursePeriods).map(([term, label]) => `<fieldset class="fields course-rate"><legend>${label}</legend>
        <label>Цена, ₽<input type="number" name="price-${term}" min="1" max="1000000" step="0.01" value="${course.rates?.[term] ? course.rates[term] / 100 : ''}"></label>
        <label>Ссылка для покупателя<input type="url" name="link-${term}" maxlength="2048" value="${html(course.links?.[term] ?? '')}"></label></fieldset>`).join('');
      const summary = id ? `${html(course.name)}${course.hidden ? ' · скрыт' : ''}` : 'Добавить курс';
      return `<details class="card"><summary>${summary}</summary>${formStart(id)}
        <div class="fields"><label>Направление<select name="group">${groupOptions}</select></label>
        <label>Название<input name="name" maxlength="120" value="${html(course.name ?? '')}" required></label>
        <label>Короткая подпись<input name="subtitle" maxlength="160" value="${html(course.subtitle ?? '')}"></label>
        <label>Описание<textarea name="description" rows="4" maxlength="2000" required>${html(course.description ?? '')}</textarea></label>
        <p>Заполни цены только для нужных сроков. Для публикации у каждого тарифа должна быть ссылка, которую получит покупатель.</p>
        ${rates}</div><label class="check"><input type="checkbox" name="visible" ${course.hidden === false ? 'checked' : ''}> Показывать на сайте</label>
        <button>${id ? 'Сохранить курс' : 'Добавить курс'}</button></form></details>`;
    }
    const cards = Object.entries(courses).map(([id, [name]]) => {
      const course = published[id];
      if (course?.rates) return courseForm(id, course);
      return `<details class="card"><summary>${html(name)}${course?.hidden ? ' · скрыт' : ''}</summary>
        <p>Описание и название можно изменить в разделе «<a href="${route}?tab=texts">Тексты</a>», стоимость — в разделе «<a href="${route}?tab=prices">Цены</a>».</p>
        ${formStart(id)}<button name="action" value="${course?.hidden ? 'restore' : 'hide'}">${course?.hidden ? 'Вернуть в каталог' : 'Убрать из каталога'}</button></form></details>`;
    });
    return withPreview(`<div><p>Скрытый курс исчезает из каталога и становится недоступен для новых покупок. Его можно вернуть в любой момент.</p>${courseForm('', {})}${cards.join('')}</div>`, 'online-course');
  }

  function storeCourse(values) {
    const { published } = getEdits(db, 'catalog');
    const revision = Number(values.get('revision'));
    const id = values.get('id');
    if (!Number.isSafeInteger(revision) || id === null) return false;
    if (id && !Object.hasOwn(siteCourses(db, { includeHidden: true }), id)) return false;
    if (id && !published[id]?.rates) {
      const action = values.get('action');
      if (!['hide', 'restore'].includes(action)) return false;
      return saveEdits(db, 'catalog', revision, { ...published, [id]: { hidden: action === 'hide' } }, 'publish');
    }

    const group = values.get('group');
    const name = values.get('name')?.trim();
    const subtitle = values.get('subtitle')?.trim() ?? '';
    const description = values.get('description')?.trim();
    const hidden = !values.has('visible');
    if (!Object.hasOwn(courseGroups, group) || !name || name.length > 120 || subtitle.length > 160 || !description || description.length > 2000) return false;
    const rates = {};
    const links = {};
    for (const term of Object.keys(coursePeriods)) {
      const price = values.get(`price-${term}`)?.trim() ?? '';
      const link = values.get(`link-${term}`)?.trim() ?? '';
      if (!price && !link) continue;
      if (!/^\d+(?:\.\d{1,2})?$/.test(price) || Number(price) < 1 || Number(price) > 1e6) return false;
      if (link || !hidden) {
        const url = link.length <= 2048 ? URL.parse(link) : null;
        if (url?.protocol !== 'https:' || url.username || url.password) return false;
        links[term] = url.href;
      }
      rates[term] = Math.round(Number(price) * 100);
    }
    if (!Object.keys(rates).length) return false;
    const entry = { group, name, subtitle, description, hidden, rates, links };
    return saveEdits(db, 'catalog', revision, { ...published, [id || `course-${randomUUID()}`]: entry }, 'publish');
  }

  function promoEditor() {
    const courses = siteCourses(db, { includeHidden: true });
    const promos = db.prepare('SELECT * FROM site_promos ORDER BY id DESC').all();
    function promoForm(promo) {
      const option = (value, label) => `<option value="${html(value)}"${promo.scope === value ? ' selected' : ''}>${html(label)}</option>`;
      const options = Object.entries(courses).map(([id, [name, rates]]) => option(id, name) + Object.keys(rates).map(term => option(`${id}.${term}`, `${name} · ${term} мес.`)).join('')).join('');
      return `<form class="card promo" method="post" action="${route}?tab=promos"><h2>${promo.id ? html(promo.code) : 'Новый промокод'}</h2><input type="hidden" name="id" value="${promo.id}"><div class="fields">
        <label>Промокод<input name="code" value="${html(promo.code)}" maxlength="48" placeholder="START10" required></label>
        <label>Скидка, %<input type="number" min="1" max="99" name="percent" value="${promo.percent}" required></label>
        <label>Для кого действует<select name="scope">${option('', 'Все онлайн-курсы')}${options}</select></label>
        <label>Действует до включительно<input name="ends_on" type="date" value="${html(promo.ends_on)}"></label>
        </div><label class="check"><input type="checkbox" name="active" ${promo.active ? 'checked' : ''}> Активен</label><button>${promo.id ? 'Сохранить' : 'Добавить промокод'}</button></form>`;
    }
    return promoForm({ id: 0, code: '', percent: 10, scope: '', ends_on: '', active: 1 }) + promos.map(promoForm).join('');
  }

  function storePromo(values) {
    const id = promoId(values);
    const code = values.get('code')?.trim().toUpperCase();
    const percent = Number(values.get('percent'));
    const scope = values.get('scope');
    const end = values.get('ends_on');
    const courses = siteCourses(db, { includeHidden: true });
    const [course, term] = (scope || '').split('.');
    if (!Number.isSafeInteger(id) || id < 0 || !/^[\p{L}\p{N}_-]{1,48}$/u.test(code ?? '') || !Number.isInteger(percent) || percent < 1 || percent > 99
      || (scope !== '' && !(Object.hasOwn(courses, course) && (scope === course || (Object.hasOwn(courses[course][1], term) && scope === `${course}.${term}`))))
      || (end !== '' && (!/^\d{4}-\d{2}-\d{2}$/.test(end ?? '') || !Number.isFinite(Date.parse(end)) || new Date(end).toISOString().slice(0, 10) !== end))) return false;
    const args = [code, percent, scope, end, Number(values.has('active'))];
    const result = id
      ? db.prepare('UPDATE OR IGNORE site_promos SET code=?, percent=?, scope=?, ends_on=?, active=? WHERE id=?').run(...args, id)
      : db.prepare('INSERT OR IGNORE INTO site_promos (code, percent, scope, ends_on, active) VALUES (?,?,?,?,?)').run(...args);
    return result.changes === 1;
  }

  function ordersPage() {
    const source = ordersDb();
    const exists = table => source?.prepare('SELECT 1 FROM sqlite_master WHERE type = ? AND name = ?').get('table', table);
    const statuses = exists('course_payment_status');
    const rows = exists('course_orders') ? source.prepare(`SELECT o.order_id, o.course_name, o.months, o.amount, o.email, o.test, o.email_id, o.first_attempt,
      ${statuses ? 's.status' : 'NULL AS status'} FROM course_orders o ${statuses ? 'LEFT JOIN course_payment_status s ON s.payment_id = o.payment_id' : ''}
      WHERE o.payment_id IS NOT NULL ORDER BY o.rowid DESC LIMIT 100`).all() : [];
    if (!rows.length) return '<p class="card">Заказов пока нет. Они появятся после подключения оплаты.</p>';
    const status = { paid: 'Оплачен', canceled: 'Отменён' };
    return `<div class="table"><table><caption>Последние 100 заказов</caption><thead><tr>${['Курс','Сумма','Email','Оплата','Письмо'].map(item=>`<th scope="col">${item}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr><td>${html(row.course_name)} · ${row.months} мес.<small>${html(row.order_id.slice(0, 8))}${row.test ? ' · Тест' : ''}</small></td><td>${html(row.amount)} ₽</td><td>${html(row.email)}</td><td>${status[row.status] ?? (row.email_id ? 'Оплачен' : 'Ожидает оплаты')}</td><td>${row.email_id ? 'Отправлено' : row.first_attempt ? 'Отправка не подтверждена' : 'Не отправлено'}</td></tr>`).join('')}</tbody></table></div>`;
  }

  function panel(tab, notice = '', status = 200) {
    const nav = Object.entries(tabs).map(([key, name]) => `<a href="${route}?tab=${key}" ${tab === key ? 'aria-current="page"' : ''}>${name}</a>`).join('');
    const render = { courses: courseEditor, promos: promoEditor, orders: ordersPage, prices: editor, texts: editor };
    const content = render[tab](tab);
    return page(tabs[tab], `<header><p class="brand">EAZY FITNESS</p><h1>Управление сайтом</h1><form method="post" action="${route}/logout"><button class="secondary">Выйти</button></form></header><nav aria-label="Разделы панели">${nav}</nav><h2>${tabs[tab]}</h2>${notice ? `<p class="notice" role="status">${html(notice)}</p>` : ''}${content}`, status);
  }

  async function handle(request, url, client) {
    const loginPath = url.pathname === `${route}/login`;
    const token = authenticated(request);
    if (request.method === 'GET' && !token) return login();
    if (request.method === 'POST') {
      if (request.headers.get('origin') !== origin || !request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) {
        return page('Запрос отклонён', `<section class="login"><h1>Запрос отклонён</h1><p>Открой панель по ссылке ниже и повтори действие.</p><a href="${html(origin + route)}">Вернуться ко входу</a></section>`, 403);
      }
      if (loginPath) {
        const now = Date.now();
        for (const [key, expiry] of sessions) if (expiry <= now) sessions.delete(key);
        for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
        const entry = attempts.get(client) ?? { count: 0, until: now + 15 * 60 * 1000 };
        if (entry.count >= 8) return login('Слишком много попыток. Попробуй через 15 минут.', 429);
        const candidate = new URLSearchParams(await request.text()).get('password') ?? '';
        if (!timingSafeEqual(hash(candidate), secret)) {
          entry.count++;
          attempts.set(client, entry);
          return login('Пароль не подошёл.', 401);
        }
        attempts.delete(client);
        if (token) sessions.delete(token);
        const session = randomBytes(32).toString('hex');
        sessions.set(session, now + ttl);
        return redirect(route, { 'Set-Cookie': `eazy_admin=${session}; ${cookie}; Max-Age=${ttl / 1000}` });
      }
      if (!token) return login('Войди, чтобы продолжить.', 401);
      if (url.pathname === `${route}/logout`) {
        sessions.delete(token);
        return redirect(route, { 'Set-Cookie': `eazy_admin=; ${cookie}; Max-Age=0` });
      }
    }

    const selected = url.searchParams.get('tab');
    const tab = Object.hasOwn(tabs, selected) ? selected : 'prices';
    if (request.method === 'GET') return panel(tab, ({ draft:'Черновик сохранён.', publish:'Изменения опубликованы.', promo:'Промокод сохранён.', course:'Каталог обновлён.' })[url.searchParams.get('saved')] || '');
    if (request.method !== 'POST' || url.pathname !== route || tab === 'orders') return new Response(null, { status: 405, headers });
    const form = new URLSearchParams(await request.text());
    if (tab === 'courses') return storeCourse(form) ? redirect(`${route}?tab=courses&saved=course`) : panel(tab, 'Каталог изменился или поля заполнены неверно. Проверь цены и ссылки HTTPS для опубликованных тарифов.', 422);
    if (tab === 'promos') return storePromo(form) ? redirect(`${route}?tab=promos&saved=promo`) : panel(tab, 'Проверь данные. Промокод должен быть уникальным.', 422);
    return storeEditor(tab, form) ? redirect(`${route}?tab=${tab}&saved=${form.get('action')}`) : panel(tab, 'Данные изменились или заполнены неверно. Проверь поля и повтори сохранение.', 409);
  }

  return { authenticated, handle };
}
