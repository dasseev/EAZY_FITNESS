import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

export const pageTemplate = readFileSync(new URL('../prototype/index.html', import.meta.url), 'utf8');
const defaultCourses = JSON.parse(readFileSync(new URL('../prototype/checkout-courses.json', import.meta.url), 'utf8'));
const fieldPattern = /(<[\w-]+[^>]* data-site-field="([\w.-]+)"[^>]*>)([^<]*)/g;
const pricePattern = /(<dd[^>]* data-site-price="([\w.-]+)"[^>]*>)([^<]*)/g;
const decode = value => value.replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&nbsp;', ' ');
const rubles = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const moscowDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' });

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

export const textFields = Object.fromEntries(Array.from(pageTemplate.matchAll(fieldPattern), ([, , id, text]) => [id, decode(text)]));
export const priceFields = Object.fromEntries(Array.from(pageTemplate.matchAll(pricePattern), ([, , id, text]) => [id, Number(text.replace(/\D/g, '')) * 100]));
const titleFields = Object.fromEntries(Array.from(pageTemplate.matchAll(/<article id="([\w-]+)"[^>]*>(?:(?!<\/article>)[\s\S])*?<h3 data-site-field="([\w.-]+)"/g), ([,id, field]) => [id, field]));

export function openSiteData(filename = process.env.SITE_DATA_DB) {
  if (!filename) return null;
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA busy_timeout = 4000;
    CREATE TABLE IF NOT EXISTS site_edits (
      kind TEXT PRIMARY KEY, draft TEXT NOT NULL DEFAULT '{}', published TEXT NOT NULL DEFAULT '{}', revision INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS site_promos (
      id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, percent INTEGER NOT NULL,
      scope TEXT NOT NULL, ends_on TEXT NOT NULL, active INTEGER NOT NULL
    );`);
  return db;
}

export function getEdits(db, kind) {
  const row = db?.prepare('SELECT * FROM site_edits WHERE kind = ?').get(kind);
  return row ? { draft: JSON.parse(row.draft), published: JSON.parse(row.published), revision: row.revision } : { draft: {}, published: {}, revision: 0 };
}

export function saveEdits(db, kind, revision, values, action) {
  db.prepare('INSERT OR IGNORE INTO site_edits (kind) VALUES (?)').run(kind);
  const update = db.prepare(`UPDATE site_edits SET draft = ?,
    published = CASE WHEN ? THEN ? ELSE published END, revision = revision + 1 WHERE kind = ? AND revision = ?`);
  const payload = JSON.stringify(values);
  return update.run(payload, Number(action === 'publish'), payload, kind, revision).changes === 1;
}

export function siteCourses(db) {
  const prices = getEdits(db, 'prices').published;
  const texts = getEdits(db, 'texts').published;
  return Object.fromEntries(Object.entries(defaultCourses).map(([id, [name, rates]]) => [id, [
    texts[titleFields[id]] ?? name,
    Object.fromEntries(Object.entries(rates).map(([term, value]) => [term, prices[id + '.' + term] ?? value])),
  ]]));
}

export function renderSite(db, draft = false) {
  const version = draft ? 'draft' : 'published';
  const prices = getEdits(db, 'prices')[version];
  const texts = getEdits(db, 'texts')[version];
  const priceText = (id, original) => Object.hasOwn(prices, id) ? `${rubles.format(prices[id] / 100)} ₽` : original;
  return pageTemplate.replace(fieldPattern, (whole, opening, id, original) => opening + (Object.hasOwn(texts, id) ? escapeHtml(texts[id]) : original))
    .replace(pricePattern, (whole, opening, id, original) => opening + priceText(id, original))
    .replace(/(<span data-site-price-reference="([\w.]+)">)([^<]*)/g, (whole, opening, id, original) => opening + priceText(id, original))
    .replace(/(href="checkout\.html\?course=([\w-]+)" aria-label=")([^"]*)/g, (whole, opening, id, original) =>
      opening + (Object.hasOwn(texts, titleFields[id]) ? escapeHtml(`Купить курс «${texts[titleFields[id]]}»`) : original));
}

export function activePromos(db) {
  const all = db?.prepare('SELECT * FROM site_promos').all() ?? [];
  if (!all.length) return null;
  const today = moscowDate.format();
  return all.filter(promo => promo.active && (!promo.ends_on || promo.ends_on >= today));
}
