import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, extname, isAbsolute, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createAdmin } from './admin.mjs';
import checkout from './checkout.mjs';
import { openSiteData, renderCoursePicker, renderSite, siteCourses } from './site-data.mjs';

const port = Number(process.env.PORT || 8780);
const listenHost = process.env.HOST || '127.0.0.1';
const origin = process.env.SITE_ORIGIN || `http://127.0.0.1:${port}`;
const siteUrl = new URL(origin);
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(siteUrl.hostname);
if (siteUrl.origin !== origin || !['https:', ...(local ? ['http:'] : [])].includes(siteUrl.protocol)
  || (local && !['127.0.0.1', '::1', 'localhost'].includes(listenHost))) {
  throw new Error('Configure an HTTPS SITE_ORIGIN, or bind local development to loopback');
}
const route = process.env.SITE_ADMIN_PATH || '/office';
if (!/^\/[a-z][a-z0-9-]{2,40}$/.test(route) || ['/assets', '/api'].includes(route)) throw new Error('Invalid SITE_ADMIN_PATH');
const password = process.env.SITE_ADMIN_PASSWORD || (local ? randomBytes(16).toString('base64url') : '');
if (password.length < 16 || password.length > 256) throw new Error('Set SITE_ADMIN_PASSWORD (16–256 characters)');

const file = process.env.SITE_DATA_DB || process.env.COURSE_ORDERS_DB || (local ? fileURLToPath(new URL('../.site-data/site.sqlite', import.meta.url)) : '');
if (!file || !isAbsolute(file)) throw new Error('Set SITE_DATA_DB to an absolute persistent file path');
if (local) mkdirSync(dirname(file), { recursive: true });
process.env.COURSE_ORDERS_DB ||= file;
const db = openSiteData(file);
let separateOrders;
const ordersDb = () => {
  if (process.env.COURSE_ORDERS_DB === file) return db;
  if (existsSync(process.env.COURSE_ORDERS_DB)) separateOrders ??= new DatabaseSync(process.env.COURSE_ORDERS_DB, { readOnly: true });
  return separateOrders;
};
const admin = createAdmin({ db, ordersDb, password, origin, route });
const publicRoot = await realpath(fileURLToPath(new URL('../prototype', import.meta.url)));
const stylesheet = await readFile(new URL('../prototype/assets/admin.css', import.meta.url));
const previewScript = await readFile(new URL('../prototype/assets/admin-preview.js', import.meta.url));
const html = (content, headers) => new Response(content, { headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers } });
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webp': 'image/webp', '.woff': 'font/woff', '.woff2': 'font/woff2', '.otf': 'font/otf' };

async function serve(request, url, client) {
  const path = url.pathname;
  if (path === `${route}/style.css` && request.method === 'GET') return new Response(stylesheet, { headers: { 'Content-Type': mime['.css'], 'X-Robots-Tag': 'noindex' } });
  if (path === `${route}/preview.js` && request.method === 'GET') return new Response(previewScript, { headers: { 'Content-Type': mime['.js'], 'X-Robots-Tag': 'noindex' } });
  if ([route, `${route}/login`, `${route}/logout`].includes(path)) return admin.handle(request, url, client);
  if (path === '/api/checkout') return checkout(request, db, local);
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
  if (path === '/checkout-courses.json') return Response.json(siteCourses(db), { headers: { 'Cache-Control': 'no-store' } });
  if (path === '/' || path === '/index.html') {
    const draft = url.searchParams.has('draft');
    if (draft && !admin.authenticated(request)) return new Response(null, { status: 404 });
    const headers = draft ? { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' } : { 'Cache-Control': 'no-cache' };
    if (draft && url.searchParams.has('embed')) {
      headers['Content-Security-Policy'] = "default-src 'none'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; frame-ancestors 'self'; form-action 'none'";
    }
    return html(renderSite(db, draft), headers);
  }
  if (path === '/checkout.html') {
    const template = await readFile(resolve(publicRoot, 'checkout.html'), 'utf8');
    const page = renderCoursePicker(template, db).replace('name="checkout-api" content=""', 'name="checkout-api" content="/api/checkout"');
    return html(page, { 'Cache-Control': 'no-cache' });
  }
  if (!/^\/(?:assets\/[a-z0-9./_-]+|styles\.css|app\.js|checkout\.js|admin-demo\.html)$/i.test(path)) return new Response(null, { status: 404 });
  const type = mime[extname(path)];
  if (!type) return new Response(null, { status: 404 });
  try {
    const target = await realpath(resolve(publicRoot, '.' + path));
    if (!target.startsWith(publicRoot + sep)) return new Response(null, { status: 404 });
    return new Response(await readFile(target), { headers: { 'Content-Type': type } });
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) return new Response(null, { status: 404 });
    throw error;
  }
}

async function requestBody(incoming, path) {
  const max = path === '/api/checkout' ? 16384 : 2 * 1024 * 1024;
  if (Number(incoming.headers['content-length']) > max) throw Object.assign(new Error('Body too large'), { status: 413 });
  const chunks = [];
  let size = 0;
  for await (const chunk of incoming) {
    size += chunk.length;
    if (size > max) throw Object.assign(new Error('Body too large'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

createServer({ requestTimeout: 18000 }, async (incoming, outgoing) => {
  try {
    if (!incoming.url?.startsWith('/') || incoming.url.startsWith('//')) return outgoing.writeHead(400).end();
    const url = new URL(incoming.url, origin);
    const body = ['GET', 'HEAD'].includes(incoming.method) ? undefined : await requestBody(incoming, url.pathname);
    const request = new Request(url, { method: incoming.method, headers: incoming.headers, body });
    const response = await serve(request, url, incoming.socket.remoteAddress);
    outgoing.writeHead(response.status, { 'X-Content-Type-Options': 'nosniff', ...Object.fromEntries(response.headers) });
    outgoing.end(incoming.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    if (!outgoing.headersSent) outgoing.writeHead(error.status || 500, { 'Cache-Control': 'no-store' });
    outgoing.end();
    if (!error.status) console.error('Site request failed:', error.code || error.name);
  }
}).listen(port, listenHost, () => {
  console.log(`Site: ${origin}/\nAdmin: ${origin}${route}`);
  if (local && !process.env.SITE_ADMIN_PASSWORD) console.log(`Temporary local password: ${password}`);
  if (local && process.platform === 'win32' && process.argv.includes('--open-browser')) {
    const browser = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', origin + route], { stdio: 'ignore', windowsHide: true });
    browser.on('error', () => console.log('Open the admin URL above in your browser.'));
    browser.unref();
  }
});
