'use strict';
const $ = id => document.getElementById(id);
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
// Только встроенное расписание, без перехода на внешний сайт.
const mount = $('widget-mount');
const status = $('widget-status');
const retry = $('widget-retry');
function showWidget() {
  if (!mount.querySelector('iframe')) return false;
  mount.hidden = false;
  mount.setAttribute('aria-busy', 'false');
  status.hidden = true;
  retry.hidden = true;
  return true;
}
const observer = new MutationObserver(() => {
  if (showWidget()) observer.disconnect();
});
observer.observe(mount, {childList: true, subtree: true});
if (showWidget()) observer.disconnect();
window.setTimeout(() => {
  if (showWidget()) return;
  mount.hidden = true;
  mount.setAttribute('aria-busy', 'false');
  status.textContent = 'Расписание пока не загрузилось. Попробуйте ещё раз чуть позже.';
  retry.hidden = false;
}, 20000);
retry.addEventListener('click', () => window.location.reload());
