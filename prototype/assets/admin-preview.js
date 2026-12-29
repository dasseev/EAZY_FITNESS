const editor = document.getElementById('site-editor');
const preview = document.getElementById('site-preview');
const viewport = preview.parentElement;
const modes = document.querySelectorAll('[data-preview-width]');
const rubles = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
let width = 1280;
let page;

function resizePreview() {
  const scale = Math.min(1, viewport.clientWidth / width);
  if (!scale) return;
  preview.style.width = `${width}px`;
  preview.style.height = `${Math.ceil(viewport.clientHeight / scale)}px`;
  preview.style.transform = `translateX(-50%) scale(${scale})`;
}

function targets(field) {
  if (!page || !(field instanceof HTMLTextAreaElement || (field instanceof HTMLInputElement && field.type === 'number'))) return [];
  const key = CSS.escape(field.name);
  return page.querySelectorAll(`[data-site-field="${key}"], [data-site-price="${key}"], [data-site-price-reference="${key}"]`);
}

function update(field) {
  const text = field.value?.trim();
  if (!text || !field.validity?.valid) return;
  const label = field.type === 'number' ? `${rubles.format(Number(text))} ₽` : text;
  for (const node of targets(field)) node.textContent = label;
}

function focusField(field) {
  const node = targets(field)[0];
  if (!node) return;
  const details = node.closest('details');
  if (details) details.open = true;
  const frameWindow = preview.contentWindow;
  frameWindow.scrollTo({ top: frameWindow.scrollY + node.getBoundingClientRect().top - 125, behavior: 'instant' });
}

function connectPreview() {
  const loaded = preview.contentDocument;
  if (!loaded || loaded.URL === 'about:blank' || loaded === page) return;
  page = loaded;
  bindSiteNavigation(page);
  page.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (!link) return;
    event.preventDefault();
    const href = link.getAttribute('href');
    if (href.startsWith('#')) page.getElementById(href.slice(1))?.scrollIntoView();
  });
  if (editor) for (const field of editor.elements) update(field);
}

preview.addEventListener('load', connectPreview);
connectPreview();
editor?.addEventListener('input', event => update(event.target));
editor?.addEventListener('focusin', event => focusField(event.target));
for (const mode of modes) {
  mode.addEventListener('click', () => {
    width = Number(mode.dataset.previewWidth);
    for (const button of modes) button.setAttribute('aria-pressed', String(mode === button));
    resizePreview();
  });
}
new ResizeObserver(resizePreview).observe(viewport);
resizePreview();
