'use strict';
const config = window.EAZY_CONFIG;
const $ = id => document.getElementById(id);
let events = [];
function renderEvents() { $('events').textContent = events.length ? JSON.stringify(events, null, 2) : 'Локальных событий пока нет.'; }
function track(name, params) {
  events.push({event:name, ...params, time:new Date().toISOString()});
  events = events.slice(-30);
  renderEvents();
  if (config.metricaCounterId && typeof window.ym === 'function') window.ym(config.metricaCounterId, 'reachGoal', name, params);
}
$('tools-toggle').addEventListener('click', () => { $('tools').hidden = !$('tools').hidden; $('tools-toggle').setAttribute('aria-expanded', String(!$('tools').hidden)); });
$('width').addEventListener('change', e => { $('page').style.width = e.target.value; $('page').style.maxWidth = '100%'; });
for (const id of ['booking-link','fallback-link']) { $(id).href = config.bookingUrl; $(id).addEventListener('click', () => track('booking_link_click', {placement:id, demo:true})); }
function setMode(widget) { $('link-panel').hidden=widget; $('widget-panel').hidden=!widget; $('link-mode').setAttribute('aria-pressed',String(!widget)); $('widget-mode').setAttribute('aria-pressed',String(widget)); }
$('link-mode').addEventListener('click',()=>setMode(false));
$('widget-mode').addEventListener('click',()=>setMode(true));
if(config.widgetEnabled) { $('widget-placeholder').hidden=true; $('widget-mount').hidden=false; setMode(true); }
$('copy-code').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('copy-code').dataset.code); $('copy-status').textContent='Пример кода скопирован. Он не даёт скидку.'; track('partner_code_copy',{partner_id:'demo-specialist',demo:true}); }
  catch { $('copy-status').textContent='Не удалось скопировать. Пример кода: DEMO-CODE'; }
});
$('clear-events').addEventListener('click',()=>{events=[];renderEvents();});
$('analytics-status').textContent='События ниже хранятся только в памяти этой вкладки. Внешний счётчик не подключён. После обновления список очистится.';
renderEvents();

// Если сервис недоступен, не оставляем пустую область расписания.
if (config.widgetEnabled) {
  const mount = $('widget-mount');
  const status = $('widget-status');
  const restoreWidget = () => {
    if (!mount.querySelector('iframe')) return false;
    mount.hidden = false;
    status.hidden = true;
    return true;
  };
  const observer = new MutationObserver(() => {
    if (restoreWidget()) observer.disconnect();
  });
  observer.observe(mount, {childList: true, subtree: true});
  if (restoreWidget()) observer.disconnect();
  window.setTimeout(() => {
    if (restoreWidget()) return;
    mount.hidden = true;
    status.textContent = 'Демо-расписание пока не загрузилось. Откройте его по ссылке ниже.';
  }, 20000);
}

const menuToggle = $('menu-toggle');
const mainNav = $('main-nav');
function closeMenu() {
  mainNav.classList.remove('is-open');
  menuToggle.setAttribute('aria-expanded', 'false');
}
menuToggle.addEventListener('click', () => {
  const open = mainNav.classList.toggle('is-open');
  menuToggle.setAttribute('aria-expanded', String(open));
});
mainNav.addEventListener('click', e => {
  if (e.target.closest('a')) closeMenu();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && mainNav.classList.contains('is-open')) {
    closeMenu();
    menuToggle.focus();
  }
});
