const form = document.getElementById('checkout-form');
const heading = document.getElementById('checkout-course');
const message = document.getElementById('checkout-message');
const total = document.getElementById('checkout-total');
const months = document.getElementById('checkout-months');
const promoField = document.getElementById('checkout-promo');
const emailField = document.getElementById('checkout-email');
const apply = document.getElementById('checkout-apply');
const pay = document.getElementById('checkout-pay');
const previewNotice = document.getElementById('checkout-preview');
const check = document.getElementById('checkout-check');
const contact = document.getElementById('checkout-contact');
const widgetArea = document.getElementById('checkout-widget');
const picker = document.getElementById('checkout-picker');
const params = new URLSearchParams(location.search);
const courseId = params.get('course');
const configuredApi = document.querySelector('meta[name="checkout-api"]').content.trim();
const api = configuredApi || 'api/checkout';
const staticPreview = !configuredApi && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
let preview = staticPreview;
const previewPromo = { code: 'START10', percent: 10 };
const currency = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 });
const storageKey = 'eazy-checkout';
let rates;
let order;
let widgetScript;

async function request(path = '', options) {
  const endpoint = new URL(api + path, location.href);
  const response = await fetch(endpoint, { ...options, signal: AbortSignal.timeout(12000) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Оплата недоступна.');
  return data;
}

function post(action) {
  const data = new FormData(form);
  return request('', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, course: courseId, months: Number(data.get('months')), promo: data.get('promo'), email: data.get('email'), order }),
  });
}

function loadWidget() {
  widgetScript ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://yookassa.ru/checkout-widget/v1/checkout-widget.js';
    script.onload = resolve;
    script.onerror = () => {
      widgetScript = null;
      script.remove();
      reject(new Error('Не удалось загрузить форму ЮKassa.'));
    };
    document.head.append(script);
  });
  return widgetScript;
}

async function checkPayment(saved) {
  check.disabled = true;
  check.hidden = false;
  contact.hidden = false;
  message.textContent = 'Проверяем оплату…';
  try {
    const query = new URLSearchParams({ payment: saved.id, order: saved.order });
    const { status, accessEmail } = await request(`?${query}`);
    if (status === 'paid' && accessEmail === 'pending') {
      message.textContent = 'Оплата подтверждена. Готовим письмо со ссылкой на курс. Статус отправки можно проверить чуть позже.';
    } else if (status === 'paid' || status === 'canceled') {
      const paidMessage = accessEmail === 'sent'
        ? 'Оплата подтверждена. Письмо со ссылкой на курс отправлено на указанную почту.'
        : `Оплата подтверждена. Для доступа к курсу напиши Дарье и укажи номер заказа ${saved.order.slice(0, 8)}.`;
      message.textContent = status === 'paid' ? paidMessage : 'Оплата отменена. Вернись к каталогу, чтобы попробовать ещё раз.';
      if (status === 'canceled') sessionStorage.removeItem(storageKey);
      check.hidden = true;
    } else {
      message.textContent = 'Подтверждение оплаты пока не получено. Проверь статус чуть позже.';
    }
  } catch (error) {
    message.textContent = error.message;
  } finally {
    check.disabled = false;
  }
}

function showPrice(value = rates[months.value] / 100) {
  total.value = currency.format(Number(value));
}

function busy(value) {
  for (const control of form.elements) control.disabled = value || (preview && control === pay);
}

async function previewQuote() {
  const code = form.elements.promo.value.trim().toUpperCase();
  const price = rates[months.value];
  if (!code) return { amount: price / 100, discountPercent: 0 };
  if (code !== previewPromo.code) throw new Error('Промокод не действует.');
  const discounted = Math.round(price * (100 - previewPromo.percent) / 100);
  return { amount: discounted / 100, discountPercent: previewPromo.percent };
}

form.addEventListener('input', () => {
  order = undefined;
  showPrice();
  message.textContent = '';
});

apply.addEventListener('click', async () => {
  const pending = staticPreview ? previewQuote() : post('quote');
  busy(true);
  try {
    const result = await pending;
    showPrice(result.amount);
    message.textContent = result.discountPercent ? `Промокод на скидку ${result.discountPercent}% применён.` : '';
  } catch (error) {
    showPrice();
    message.textContent = error.message;
  } finally {
    busy(false);
  }
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (preview) return;
  order ??= crypto.randomUUID();
  const pending = post('pay');
  busy(true);
  message.textContent = 'Открываем форму ЮKassa…';
  try {
    const payment = await pending;
    showPrice(payment.amount);
    sessionStorage.setItem(storageKey, JSON.stringify({ id: payment.id, order }));
    await loadWidget();
    const checkout = new window.YooMoneyCheckoutWidget({
      confirmation_token: payment.token,
      return_url: new URL('checkout.html?result=1', location.href).href,
      error_callback: () => {
        message.textContent = 'Форма ЮKassa недоступна. Попробуй ещё раз.';
        form.hidden = false;
      },
    });
    await checkout.render(widgetArea.id);
    form.hidden = true;
    message.textContent = '';
  } catch (error) {
    message.textContent = error.message;
  } finally {
    busy(false);
  }
});

try {
  if (params.has('result')) {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
    if (!saved) throw new Error('Выбери курс в каталоге.');
    picker.hidden = true;
    check.addEventListener('click', () => checkPayment(saved));
    await checkPayment(saved);
  } else if (courseId) {
    picker.hidden = true;
    message.textContent = 'Загружаем параметры оплаты…';
    const settings = staticPreview
      ? { available: true, promo: true, courses: await fetch(new URL('checkout-courses.json', import.meta.url)).then(response => response.json()) }
      : await request();
    preview = staticPreview || Boolean(settings.preview);
    const course = settings.available && settings.courses[courseId];
    if (!Array.isArray(course)) throw new Error('Оплата этого курса пока недоступна.');
    heading.textContent = course[0];
    heading.hidden = false;
    rates = course[1];
    const periods = { 1: '1 месяц', 3: '3 месяца', 12: '12 месяцев' };
    for (const value of Object.keys(rates)) months.add(new Option(periods[value], value));
    promoField.hidden = !settings.promo;
    const needsEmail = Boolean(settings.receiptEmail || settings.orderEmail);
    emailField.hidden = !needsEmail;
    form.elements.email.required = needsEmail;
    if (settings.accessEmail) {
      emailField.querySelector('label').textContent = settings.receiptEmail ? 'Email для доступа к курсу и чека' : 'Email для доступа к курсу';
    } else if (!settings.receiptEmail && settings.orderEmail) {
      emailField.querySelector('label').textContent = 'Email для заказа';
    }
    pay.disabled = preview;
    if (preview) previewNotice.textContent = staticPreview
      ? `Локальный просмотр. Код ${previewPromo.code} даёт скидку ${previewPromo.percent}%. Оплата отключена.`
      : 'Локальный просмотр. Оплата отключена.';
    previewNotice.hidden = !preview;
    showPrice();
    form.hidden = false;
    message.textContent = '';
  }
} catch (error) {
  message.textContent = error instanceof SyntaxError || error instanceof TypeError ? 'Онлайн-оплата пока недоступна.' : error.message;
  contact.hidden = false;
}
