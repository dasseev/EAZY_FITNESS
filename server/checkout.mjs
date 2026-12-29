import { attachPayment, courseDelivery, deliverCourse, findCourseOrder, orderStorage, recordPaymentStatus, saveCourseOrder } from './course-delivery.mjs';
import { activePromos, courseAccessLinks, siteCourses } from './site-data.mjs';

const API = 'https://api.yookassa.ru/v3/payments';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function configuration(env) {
  const { CHECKOUT_ENABLED, CHECKOUT_ORIGIN, YOOKASSA_SHOP_ID, YOOKASSA_SECRET_KEY, CHECKOUT_RECEIPTS } = env;
  const prefix = env.YOOKASSA_MODE === 'live' ? 'live_' : 'test_';
  if (CHECKOUT_ENABLED !== 'true' || !/^\d+$/.test(YOOKASSA_SHOP_ID || '') || !YOOKASSA_SECRET_KEY?.startsWith(prefix)) return null;
  let origin;
  try {
    origin = new URL(CHECKOUT_ORIGIN);
  } catch {
    return null;
  }
  if (origin.protocol !== 'https:' || origin.origin !== CHECKOUT_ORIGIN) return null;
  if (!['managed', 'api'].includes(CHECKOUT_RECEIPTS)) return null;
  const vatCode = Number(env.CHECKOUT_VAT_CODE);
  if (CHECKOUT_RECEIPTS === 'api' && (!Number.isInteger(vatCode) || vatCode < 1 || !env.CHECKOUT_PAYMENT_SUBJECT || !env.CHECKOUT_PAYMENT_MODE)) return null;
  const percent = Number(env.CHECKOUT_PROMO_PERCENT);
  const promo = env.CHECKOUT_PROMO_CODE?.trim().toUpperCase();
  return {
    origin: origin.origin,
    credential: Buffer.from(`${YOOKASSA_SHOP_ID}:${YOOKASSA_SECRET_KEY}`).toString('base64'),
    receipt: CHECKOUT_RECEIPTS === 'api' ? { vat_code: vatCode, payment_subject: env.CHECKOUT_PAYMENT_SUBJECT, payment_mode: env.CHECKOUT_PAYMENT_MODE } : null,
    promo: promo && Number.isInteger(percent) && percent > 0 && percent < 100 ? { code: promo, percent } : null,
  };
}

function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function money(kopecks) {
  return { value: (kopecks / 100).toFixed(2), currency: 'RUB' };
}

export default async function checkout(request, db, previewMode = false) {
  const url = new URL(request.url);
  const config = previewMode ? null : configuration(process.env);
  const courses = siteCourses(db);
  const promos = activePromos(db) ?? (config?.promo ? [{ ...config.promo, scope: '' }] : []);

  let delivery;
  let orders;
  try {
    delivery = config && courseDelivery(process.env, courses, courseAccessLinks(db));
    orders = delivery || (config && db ? orderStorage(process.env) : null);
  } catch {
    return json({ error: 'Настройки выдачи доступа пока недоступны.' }, 503);
  }

  if (request.method === 'GET' && !url.searchParams.has('payment')) {
    return json({ available: previewMode || Boolean(config), preview: previewMode, promo: promos.length > 0, receiptEmail: Boolean(config?.receipt), accessEmail: Boolean(delivery), orderEmail: Boolean(orders), courses: previewMode || config ? courses : undefined });
  }
  if ((!config && !previewMode) || (previewMode && (request.method !== 'POST' || url.searchParams.has('notification')))) {
    return json({ error: 'Оплата пока недоступна.' }, 503);
  }

  const authorization = { Authorization: `Basic ${config?.credential}` };
  if (request.method === 'POST' && url.searchParams.get('notification') === 'yookassa') {
    if (!orders) return json({ error: 'Orders are disabled.' }, 503);
    try {
      const notice = await request.json();
      if (!['payment.succeeded', 'payment.canceled'].includes(notice?.event) || !uuid.test(notice.object?.id || '')) return json({ received: true });
      const id = notice.object.id;
      const stored = findCourseOrder(orders, id);
      if (!stored || stored.email_id) return json({ received: true });
      const response = await fetch(`${API}/${id}`, { headers: authorization, signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('Payment status unavailable');
      const payment = await response.json();
      if (recordPaymentStatus(orders, stored, payment) === 'paid' && stored.link && delivery) await deliverCourse(delivery, stored, payment);
      return json({ received: true });
    } catch {
      return json({ error: 'Course access could not be sent.' }, 502);
    }
  }

  try {
    if (request.method === 'GET') {
      const id = url.searchParams.get('payment');
      const order = url.searchParams.get('order');
      if (!uuid.test(id || '') || !uuid.test(order || '')) return json({ error: 'Заказ не найден.' }, 404);
      const response = await fetch(`${API}/${id}`, { headers: authorization, signal: AbortSignal.timeout(8000) });
      if (response.status === 404) return json({ error: 'Заказ не найден.' }, 404);
      if (!response.ok) throw new Error('Payment status unavailable');
      const payment = await response.json();
      if (payment.metadata?.checkout_id !== order) return json({ error: 'Заказ не найден.' }, 404);
      const stored = findCourseOrder(orders, id);
      if (stored) recordPaymentStatus(orders, stored, payment);
      return json({
        status: payment.status === 'succeeded' && payment.paid ? 'paid' : payment.status === 'canceled' ? 'canceled' : 'pending',
        accessEmail: stored?.link ? (stored.email_id ? 'sent' : 'pending') : undefined,
      });
    }

    if (request.method !== 'POST') return json({ error: 'Недопустимый запрос.' }, 405);
    if (request.headers.get('origin') !== (previewMode ? url.origin : config.origin) || !request.headers.get('content-type')?.startsWith('application/json')) {
      return json({ error: 'Открой оплату с сайта.' }, 403);
    }
    const body = await request.text();
    if (body.length > 2048) return json({ error: 'Недопустимый запрос.' }, 400);
    let selection;
    try {
      selection = JSON.parse(body);
    } catch {
      return json({ error: 'Недопустимый запрос.' }, 400);
    }
    if (!selection || typeof selection.course !== 'string' || !Object.hasOwn(courses, selection.course) || !Number.isInteger(selection.months)) {
      return json({ error: 'Выбери курс и срок доступа.' }, 400);
    }
    const [name, rates] = courses[selection.course];
    const price = rates[selection.months];
    if (!price) return json({ error: 'Выбери доступный срок.' }, 400);
    const promo = typeof selection.promo === 'string' ? selection.promo.trim().toUpperCase() : '';
    const discount = promos.find(item => item.code === promo && (!item.scope || item.scope === selection.course || item.scope === `${selection.course}.${selection.months}`));
    if (promo && !discount) return json({ error: 'Промокод не действует для этого тарифа.' }, 400);
    const discountPercent = discount?.percent ?? 0;
    const amount = money(discountPercent ? Math.max(100, Math.round(price * (100 - discountPercent) / 100)) : price);
    if (selection.action === 'quote') return json({ amount: amount.value, discountPercent });
    if (previewMode) return json({ error: 'В локальном просмотре оплата отключена.' }, 503);
    if (selection.action !== 'pay' || typeof selection.order !== 'string' || !uuid.test(selection.order)) return json({ error: 'Недопустимый запрос.' }, 400);

    const description = `${name} · ${selection.months} мес. · ${selection.order.slice(0, 8)}`;
    const payment = {
      amount, description, capture: true,
      confirmation: { type: 'embedded', locale: 'ru_RU' },
      metadata: { checkout_id: selection.order, course: selection.course, months: String(selection.months) },
    };
    const email = typeof selection.email === 'string' ? selection.email.trim() : '';
    if ((config.receipt || orders) && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      return json({ error: orders ? 'Укажи email для заказа.' : 'Укажи email для чека.' }, 400);
    }
    if (config.receipt) {
      payment.receipt = { customer: { email }, items: [{ description: name, quantity: '1.00', amount, ...config.receipt }] };
    }
    if (orders && !saveCourseOrder(orders, selection, name, amount.value, email)) {
      return json({ error: 'Данные заказа изменились. Обнови страницу и повтори попытку.' }, 409);
    }
    const response = await fetch(API, {
      method: 'POST', headers: { ...authorization, 'Content-Type': 'application/json', 'Idempotence-Key': selection.order },
      body: JSON.stringify(payment), signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('Payment creation unavailable');
    const result = await response.json();
    const token = result.confirmation?.confirmation_token;
    if (!token || !uuid.test(result.id || '')) throw new Error('Missing payment confirmation');
    if (orders) attachPayment(orders, selection.order, result.id);
    return json({ id: result.id, token, amount: amount.value });
  } catch {
    return json({ error: 'Не удалось связаться с ЮKassa. Попробуй ещё раз.' }, 502);
  }
}
