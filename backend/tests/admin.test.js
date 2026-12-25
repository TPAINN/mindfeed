const { test, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'production';
process.env.JWT_SECRET = 'test-only-secret-not-for-deployment';
process.env.ADMIN_PASSWORD = 'κωδικός-δοκιμής';
const User = require('../models/User');
const Card = require('../models/Card');
const Category = require('../models/Category');
const app = require('../server');
const server = app.listen(0, '127.0.0.1');
after(() => server.close());

// Header values travel as latin1, so the UTF-8 bytes are passed through as they are.
const header = value => Buffer.from(value, 'utf8').toString('latin1');
async function request(path, { token, method = 'GET', body } = {}) {
  if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
  return fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    ...(body && { body: JSON.stringify(body) }),
  });
}

test('a signed-in reader cannot start the content pipeline', async () => {
  const user = new User({ username: 'reader', email: 'reader@example.com', passwordHash: 'test' });
  const lookup = mock.method(User, 'findById', () => ({ select: async () => user }));
  const outside = mock.method(globalThis, 'fetch', globalThis.fetch);
  try {
    const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET);
    const res = await request('/pipeline/pubmed', { token, method: 'POST', body: { pmid: '12345678', categorySlug: 'psychology' } });
    assert.equal(res.status, 401);
    assert.equal(outside.mock.callCount(), 1, 'only this test\'s own request was made');
  } finally { lookup.mock.restore(); outside.mock.restore(); }
});

test('the admin password is compared in full, whatever its alphabet', () => {
  const adminAuth = require('../middleware/adminAuth');
  const attempt = (password) => {
    let status = 200;
    const res = { status(code) { status = code; return this; }, json() {} };
    adminAuth({ headers: { authorization: `Bearer ${password}` } }, res, () => {});
    return status;
  };
  assert.equal(attempt('κωδικός-δοκιμής'), 200);
  assert.equal(attempt('κωδικός-ΛΑΘΟΣ!!'), 401, 'same length, different ending');
  assert.equal(attempt('κωδικός'), 401);
  assert.equal(attempt(''), 401);
});

test('admin input is checked before it reaches the database or PubMed', async () => {
  process.env.ADMIN_PASSWORD = 'plain-test-password';
  const token = header(process.env.ADMIN_PASSWORD);
  const update = mock.method(Card, 'findByIdAndUpdate', async () => { throw new Error('Unexpected database access'); });
  try {
    const id = '507f1f77bcf86cd799439011';
    assert.equal((await request('/admin/cards/nope', { token, method: 'PATCH', body: {} })).status, 400);
    assert.equal((await request(`/admin/cards/${id}`, { token, method: 'PATCH', body: { status: 'anything' } })).status, 400);
    assert.equal((await request('/pipeline/pubmed', { token, method: 'POST', body: { pmid: '1&db=protein', categorySlug: 'x' } })).status, 400);
    assert.equal((await request('/admin/run-pipeline', { token, method: 'POST', body: { targets: [null] } })).status, 400);
    assert.equal(update.mock.callCount(), 0);
  } finally { update.mock.restore(); }
});

test('database errors stay private in production', async () => {
  const find = mock.method(Category, 'find', () => ({ sort: async () => { throw new Error('connect ECONNREFUSED secret-host:27017'); } }));
  try {
    const res = await request('/categories');
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { message: 'Internal server error' });
  } finally { find.mock.restore(); }
});
