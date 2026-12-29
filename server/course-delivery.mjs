import { DatabaseSync } from 'node:sqlite';
import { isAbsolute } from 'node:path';

let database;

export function courseDelivery(env, courses, catalogLinks = {}) {
  if (env.COURSE_DELIVERY_ENABLED !== 'true') return null;
  const { COURSE_ORDERS_DB, COURSE_ACCESS_LINKS, COURSE_EMAIL_FROM, RESEND_API_KEY } = env;
  if (!COURSE_ORDERS_DB || !isAbsolute(COURSE_ORDERS_DB) || !COURSE_EMAIL_FROM || !RESEND_API_KEY) {
    throw new Error('Course delivery is not configured');
  }
  const links = { ...JSON.parse(COURSE_ACCESS_LINKS || '{}'), ...catalogLinks };
  for (const [course, [, rates]] of Object.entries(courses)) {
    for (const months of Object.keys(rates)) {
      const url = new URL(links[course]?.[months]);
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid course access URL');
    }
  }
  return { ...orderStorage(env), links, sender: COURSE_EMAIL_FROM, key: RESEND_API_KEY };
}

export function orderStorage(env) {
  if (!database) {
    database = new DatabaseSync(env.COURSE_ORDERS_DB);
    database.exec(`
      PRAGMA busy_timeout = 3000;
      CREATE TABLE IF NOT EXISTS course_orders (
        order_id TEXT PRIMARY KEY, payment_id TEXT UNIQUE,
        course TEXT NOT NULL, months INTEGER NOT NULL, amount TEXT NOT NULL,
        email TEXT NOT NULL, link TEXT NOT NULL, sender TEXT NOT NULL,
        course_name TEXT NOT NULL, test INTEGER NOT NULL,
        first_attempt INTEGER, email_id TEXT
      );
      CREATE TABLE IF NOT EXISTS course_payment_status (payment_id TEXT PRIMARY KEY, status TEXT NOT NULL);
    `);
  }
  return { db: database, test: env.YOOKASSA_MODE !== 'live' };
}

export function saveCourseOrder(delivery, order, name, amount, email) {
  const { db, links, sender, test } = delivery;
  db.prepare(`INSERT INTO course_orders (order_id, course, months, amount, email, link, sender, course_name, test)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(order_id) DO NOTHING`).run(
    order.order, order.course, order.months, amount, email, links?.[order.course][order.months] ?? '', sender ?? '', name, Number(test),
  );
  const stored = db.prepare('SELECT * FROM course_orders WHERE order_id = ?').get(order.order);
  return stored.course === order.course && stored.months === order.months && stored.amount === amount
    && stored.email === email && stored.test === Number(test);
}

export function attachPayment(delivery, order, id) {
  const result = delivery.db.prepare(`UPDATE course_orders SET payment_id = ? WHERE order_id = ?
    AND (payment_id IS NULL OR payment_id = ?)`).run(id, order, id);
  if (!result.changes) throw new Error('Another payment is attached to this order');
}

export function findCourseOrder(delivery, paymentId) {
  return delivery?.db.prepare('SELECT * FROM course_orders WHERE payment_id = ?').get(paymentId);
}

export function recordPaymentStatus(delivery, order, payment) {
  if (payment.id !== order.payment_id || payment.test !== Boolean(order.test) || payment.metadata?.checkout_id !== order.order_id
    || payment.amount?.value !== order.amount || payment.amount?.currency !== 'RUB') {
    throw new Error('Payment does not match the course order');
  }
  const status = payment.status === 'succeeded' && payment.paid === true ? 'paid' : payment.status === 'canceled' ? 'canceled' : 'pending';
  if (status !== 'pending') {
    delivery.db.prepare('INSERT OR IGNORE INTO course_payment_status (payment_id, status) VALUES (?, ?)').run(payment.id, status);
  }
  return status;
}

export async function deliverCourse(delivery, order, payment) {
  if (payment.status !== 'succeeded' || payment.paid !== true) throw new Error('Course payment has not succeeded');
  if (order.email_id) return;

  const now = Date.now();
  const { first_attempt } = delivery.db.prepare(`UPDATE course_orders SET first_attempt = COALESCE(first_attempt, ?)
    WHERE order_id = ? RETURNING first_attempt`).get(now, order.order_id);
  // Keep automatic retries within the mail provider's deduplication window.
  if (now - first_attempt >= 23 * 3600 * 1000) throw new Error('Course email requires manual review');

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${delivery.key}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `course-access/${order.order_id}`,
    },
    body: JSON.stringify({
      from: order.sender,
      to: [order.email],
      subject: `Доступ к курсу «${order.course_name}»`,
      text: `Оплата подтверждена.\n\nКурс: ${order.course_name}\nСрок доступа: ${order.months} мес.\n\nСсылка на курс: ${order.link}\n\nЕсли возникнут вопросы, напиши Дарье: https://t.me/ontheeazy_fitness`,
    }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('Course email was not accepted');
  const { id } = await response.json();
  if (typeof id !== 'string' || !id) throw new Error('Missing email ID');
  delivery.db.prepare('UPDATE course_orders SET email_id = ? WHERE order_id = ?').run(id, order.order_id);
}
