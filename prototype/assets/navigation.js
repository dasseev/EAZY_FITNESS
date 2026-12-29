'use strict';

function bindSiteNavigation(page) {
  const menuToggle = page.getElementById('menu-toggle');
  const mainNav = page.getElementById('main-nav');
  if (!menuToggle || !mainNav) return {};

  page.documentElement.classList.add('js-ready');

  function closeMenu() {
    mainNav.classList.remove('is-open');
    menuToggle.setAttribute('aria-expanded', 'false');
  }

  menuToggle.addEventListener('click', () => {
    const open = mainNav.classList.toggle('is-open');
    menuToggle.setAttribute('aria-expanded', String(open));
  });

  mainNav.addEventListener('click', event => {
    if (event.target.closest('a')) closeMenu();
  });

  page.addEventListener('keydown', event => {
    if (event.key === 'Escape' && mainNav.classList.contains('is-open')) {
      closeMenu();
      menuToggle.focus();
    }
  });

  page.defaultView.matchMedia('(min-width: 901px)').addEventListener('change', closeMenu);
  return { menuToggle, mainNav };
}
