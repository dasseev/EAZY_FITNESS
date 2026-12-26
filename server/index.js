'use strict';

const backend = import('./checkout.mjs');

exports.handler = async function handler(event) {
  const headers = new Headers(event.headers || {});
  const origin = headers.get('origin');
  const allowedOrigin = process.env.CHECKOUT_ORIGIN;
  const allowed = Boolean(origin && origin === allowedOrigin);
  const responseHeaders = { 'Cache-Control': 'no-store', Vary: 'Origin' };
  if (allowed) responseHeaders['Access-Control-Allow-Origin'] = allowedOrigin;

  const method = event.httpMethod || 'GET';
  if (method === 'OPTIONS') {
    return {
      statusCode: allowed ? 204 : 403,
      headers: allowed ? { ...responseHeaders, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' } : responseHeaders,
      body: '',
    };
  }

  if (origin && !allowed) {
    return { statusCode: 403, headers: responseHeaders, body: '' };
  }

  // The function only uses the query string. The client origin is validated separately.
  const url = new URL('https://checkout.invalid/checkout');
  url.search = new URLSearchParams(event.queryStringParameters || {}).toString();
  const body = event.body && event.isBase64Encoded ? Buffer.from(event.body, 'base64') : event.body;
  const request = new Request(url, { method, headers, body: ['GET', 'HEAD'].includes(method) ? undefined : body });
  const { default: checkout } = await backend;
  const response = await checkout(request);
  return {
    statusCode: response.status,
    headers: { ...Object.fromEntries(response.headers), ...responseHeaders },
    body: await response.text(),
  };
};
