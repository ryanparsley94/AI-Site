import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { once } from 'node:events';
import express from 'express';
import cookieParser from 'cookie-parser';
import { installDocumentSendJson } from '../src/lib/document-send-json.ts';
import { adminOnly, issueSessionIfValid } from '../src/lib/adminAuth.ts';

process.env.SESSION_SECRET = 'fixture-document-send-secret';
const app = express();
app.use(cookieParser());
installDocumentSendJson(app, adminOnly);
app.use(express.json());
app.post('/login', (req, res) => { issueSessionIfValid(req.body.password, req, res); res.sendStatus(200); });
// Terminal fixture route only. No database, PDF creation or email provider.
app.post(['/api/quotes/:id/send', '/api/invoices/:id/send'], (req, res) => res.json({ length: req.body.attachmentBase64.length }));
app.post('/api/unrelated', (_req, res) => res.sendStatus(200));
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
after(() => { server.closeAllConnections(); server.close(); });
const url = 'http://127.0.0.1:' + server.address().port;
const pdf = 'A'.repeat(200_000);
const login = await fetch(url + '/login', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ password: process.env.SESSION_SECRET }) });
const cookie = login.headers.get('set-cookie').split(';')[0];
async function post(path, data, authenticated = true) {
  return fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(authenticated ? { Cookie: cookie } : {}) }, body: typeof data === 'string' ? data : JSON.stringify(data) });
}
test('authenticated document sends pass a payload exceeding default JSON limit', async () => {
  for (const path of ['/api/quotes/1/send', '/api/invoices/2/send']) {
    const response = await post(path, { attachmentBase64: pdf });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).length, pdf.length);
  }
});
test('anonymous document upload rejected before large parsing', async () => {
  const response = await post('/api/quotes/1/send', { attachmentBase64: pdf }, false);
  assert.equal(response.status, 401);
});
test('oversized and malformed document uploads return clear JSON errors', async () => {
  const response = await post('/api/invoices/2/send', { attachmentBase64: 'A'.repeat(13 * 1024 * 1024) });
  assert.equal(response.status, 413); assert.match((await response.json()).error, /too large/i);
  const malformed = await post('/api/invoices/2/send', '{');
  assert.equal(malformed.status, 400); assert.match((await malformed.json()).error, /JSON/i);
});
test('unrelated routes retain the normal JSON size limit', async () => {
  const response = await post('/api/unrelated', { attachmentBase64: pdf });
  assert.equal(response.status, 413);
  await response.text();
});
