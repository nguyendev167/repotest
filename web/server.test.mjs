import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

// Loading from a data URL also works in restrictive Windows sandboxes that deny module-path lstat.
const source = readFileSync(join(process.cwd(), 'server.mjs'));
const { createApp, clientIp, thinkingLevelFor, normalizeAiResult } = await import(`data:text/javascript;base64,${source.toString('base64')}`);

async function fixture(options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'web-studio-'));
  const seedPath = join(dir, 'principles.json');
  await writeFile(seedPath, JSON.stringify({
    principles: [{ id: 'preparation', title: 'Preparation', description: 'Prepare goals.', order: 1 }],
    decks: [{ id: 'seed-deck', title: 'Seed', principleId: 'preparation', cards: [
      { term: 'a', meaning: 'A' }, { term: 'b', meaning: 'B' },
      { term: 'c', meaning: 'C' }, { term: 'd', meaning: 'D' }
    ] }]
  }));
  const config = { seedPath, dataDir: join(dir, 'data'), teacherToken: 'teacher-secret', geminiKey: 'gemini-secret', ...options };
  const server = createApp(config);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    config,
    close: async () => { await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); await rm(dir, { recursive: true, force: true }); }
  };
}

test('decks are shared, teacher upload requires a token, and import survives restart', async () => {
  const app = await fixture();
  try {
    const principles = await (await fetch(`${app.base}/api/principles`)).json();
    assert.equal(principles[0].id, 'preparation');
    const first = await (await fetch(`${app.base}/api/decks?principleId=preparation`)).json();
    assert.equal(first.length, 1);
    const payload = { title: 'Class phrases', principleId: 'preparation', cards: [
      { term: 'Could we', meaning: 'Chúng ta có thể' },
      { term: 'Would you consider', meaning: 'Bạn cân nhắc' },
      { term: 'In return', meaning: 'Đổi lại' },
      { term: 'Meet halfway', meaning: 'Thỏa hiệp' }
    ] };
    const unauthorized = await fetch(`${app.base}/api/decks/import`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
    assert.equal(unauthorized.status, 401);
    const imported = await fetch(`${app.base}/api/decks/import`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer teacher-secret' }, body: JSON.stringify(payload) });
    assert.equal(imported.status, 201);
    const deck = await imported.json();
    assert.equal(deck.cards.length, 4);
    assert.ok(deck.id);
    const saved = JSON.parse(await readFile(join(app.config.dataDir, 'decks.json'), 'utf8'));
    assert.equal(saved[0].id, deck.id);
    const restarted = createApp(app.config);
    restarted.listen(0, '127.0.0.1');
    await once(restarted, 'listening');
    try {
      const decks = await (await fetch(`http://127.0.0.1:${restarted.address().port}/api/decks`)).json();
      assert.equal(decks.length, 2);
      assert.equal(decks[1].title, 'Class phrases');
    } finally {
      await new Promise((resolve) => restarted.close(resolve));
    }
  } finally { await app.close(); }
});

test('negotiation calls Gemini server-side and returns only the four agreed criteria', async () => {
  const headers = [];
  const aiReplies = [
    { reply: 'What amount would you suggest?' },
    { summary: 'Good start.', criteria: [
      { key: 'clarity', score: 4, comment: 'Clear request.' },
      { key: 'grammar', score: 5, comment: 'Correct question.' },
      { key: 'negotiation_phrases', score: 3, comment: 'Add a conditional phrase.' },
      { key: 'strategy', score: 3, comment: 'Give a specific amount.' }
    ], strengths: ['Polite request'], improvements: ['State an amount'], rewrites: [
      { original: 'Could we discuss a stipend?', better: 'Would you consider a stipend of $300?', why: 'Specific request.' }
    ] }
  ];
  const app = await fixture({ fetchImpl: async (_url, options) => {
    headers.push(options.headers);
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(aiReplies.shift()) }] } }] }), { status: 200 });
  } });
  try {
    const body = { scenarioId: 'internship_offer', history: [{ role: 'student', text: 'Could we discuss a stipend?' }] };
    const post = (path) => fetch(`${app.base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.deepEqual(await (await post('/api/negotiation/turn')).json(), { reply: 'What amount would you suggest?' });
    const feedback = await (await post('/api/negotiation/feedback')).json();
    assert.deepEqual(feedback.criteria.map((item) => item.key), ['clarity', 'grammar', 'negotiation_phrases', 'strategy']);
    assert.equal(headers.length, 2);
    assert.equal(headers[0]['x-goog-api-key'], 'gemini-secret');
    assert.ok(!JSON.stringify(feedback).includes('gemini-secret'));
  } finally { await app.close(); }
});

test('an overloaded Gemini model falls back to the next one; a bad key does not retry', async () => {
  const turn = { scenarioId: 'internship_offer', history: [{ role: 'student', text: 'Could we discuss a stipend?' }] };
  const post = (app) => fetch(`${app.base}/api/negotiation/turn`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(turn) });
  const overloaded = () => new Response(JSON.stringify({ error: { code: 503, status: 'UNAVAILABLE', message: 'This model is currently experiencing high demand.' } }), { status: 503 });
  const ok = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"reply":"What would you propose?"}' }] } }] }), { status: 200 });
  const modelOf = (url) => /models\/([^:]+):/.exec(url)[1];

  let calls = [];
  const fallback = await fixture({ model: 'primary', fallbackModels: ['backup-a', 'backup-b'], fetchImpl: async (url) => {
    calls.push(modelOf(url));
    return modelOf(url) === 'backup-a' ? ok() : overloaded();
  } });
  try {
    const res = await post(fallback);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { reply: 'What would you propose?' });
    assert.deepEqual(calls, ['primary', 'backup-a']);
  } finally { await fallback.close(); }

  calls = [];
  const allBusy = await fixture({ model: 'primary', fallbackModels: ['backup-a'], fetchImpl: async (url) => { calls.push(modelOf(url)); return overloaded(); } });
  try {
    const res = await post(allBusy);
    assert.equal(res.status, 503);
    assert.match((await res.json()).error, /quá tải/);
    assert.deepEqual(calls, ['primary', 'backup-a']);
  } finally { await allBusy.close(); }

  calls = [];
  const badKey = await fixture({ model: 'primary', fallbackModels: ['backup-a'], fetchImpl: async (url) => {
    calls.push(modelOf(url));
    return new Response(JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'API key not valid.' } }), { status: 400 });
  } });
  try {
    const res = await post(badKey);
    assert.equal(res.status, 503);
    assert.match((await res.json()).error, /cấu hình/);
    assert.deepEqual(calls, ['primary']);
  } finally { await badKey.close(); }
});

test('thinking is kept low per model, and a rejected thinking setting is retried without it', async () => {
  assert.equal(thinkingLevelFor('gemini-3.5-flash-lite'), 'minimal');
  assert.equal(thinkingLevelFor('gemini-3.6-flash'), 'minimal');
  assert.equal(thinkingLevelFor('gemini-3.8-flash'), 'low');
  assert.equal(thinkingLevelFor('some-future-model'), null);
  assert.equal(thinkingLevelFor('gemini-3.8-flash', 'high'), 'high');
  assert.equal(thinkingLevelFor('gemini-3.8-flash', 'default'), null);

  const bodies = [];
  const ok = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"reply":"Go on."}' }] } }] }), { status: 200 });
  const app = await fixture({ model: 'gemini-3.5-flash-lite', fallbackModels: [], fetchImpl: async (_url, options) => {
    const body = JSON.parse(options.body);
    bodies.push(body.generationConfig.thinkingConfig ?? null);
    if (body.generationConfig.thinkingConfig) {
      return new Response(JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'Unknown name "thinkingLevel".' } }), { status: 400 });
    }
    return ok();
  } });
  try {
    const res = await fetch(`${app.base}/api/negotiation/turn`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scenarioId: 'internship_offer', history: [{ role: 'student', text: 'Hi' }] }) });
    assert.equal(res.status, 200);
    assert.deepEqual(bodies, [{ thinkingLevel: 'minimal' }, null]);
  } finally { await app.close(); }
});

test('feedback tolerates harmless format drift but still requires the four criteria', () => {
  const drift = normalizeAiResult('```json\n' + JSON.stringify({
    summary: 'Tốt.',
    criteria: {
      Clarity: { score: '4', comment: 'Rõ ý.' },
      grammar: { score: 3.6, reason: 'Thiếu số nhiều.' },
      'negotiation phrases': { score: 3, comment: 'Thêm câu điều kiện.' },
      strategy: { score: 4, feedback: 'Có lý do.' }
    },
    strengths: ['a', 'b', 'c', 'd', 'e', 'f'],
    rewrites: [{ original: '300 dollar', better: '$300 a month', why: 'Số nhiều.' }, { original: 'x' }]
  }) + '\n```', 'feedback');
  assert.deepEqual(drift.criteria.map((item) => [item.key, item.score]), [['clarity', 4], ['grammar', 4], ['negotiation_phrases', 3], ['strategy', 4]]);
  assert.equal(drift.strengths.length, 5);
  assert.deepEqual(drift.improvements, []);
  assert.equal(drift.rewrites.length, 1);
  assert.throws(() => normalizeAiResult(JSON.stringify({ summary: 'x', criteria: [{ key: 'clarity', score: 4, comment: 'ok' }] }), 'feedback'), /missing grammar/);
  assert.throws(() => normalizeAiResult(JSON.stringify({ summary: 'x', criteria: [
    { key: 'clarity', score: 9, comment: 'ok' }, { key: 'grammar', score: 3, comment: 'ok' },
    { key: 'negotiation_phrases', score: 3, comment: 'ok' }, { key: 'strategy', score: 3, comment: 'ok' }
  ] }), 'feedback'), /missing clarity/);
});

const ADMIN = { username: 'admin', password: 'admin-password-1' };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function adminFixture(options = {}) {
  return fixture({ adminUsername: ADMIN.username, adminPassword: ADMIN.password, ...options });
}

// Minimal cookie-aware client that behaves like a same-origin browser page.
function client(base, extraHeaders = {}) {
  let cookie = '';
  async function request(method, path, { json, body, headers = {} } = {}) {
    const h = { origin: base, ...extraHeaders, ...headers };
    if (cookie) h.cookie = cookie;
    if (json !== undefined) h['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers: h, body: json !== undefined ? JSON.stringify(json) : body });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const value = /^negolab_session=([^;]*)/.exec(setCookie)?.[1] ?? '';
      cookie = value ? `negolab_session=${value}` : '';
    }
    return res;
  }
  return {
    request,
    get cookie() { return cookie; },
    set cookie(value) { cookie = value; },
    login: (username, password) => request('POST', '/api/auth/login', { json: { username, password } }),
    upload: (name, data, headers = {}) => request('POST', '/api/admin/uploads', { body: data, headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name), ...headers } })
  };
}

async function loggedIn(app, user = ADMIN) {
  const c = client(app.base);
  const res = await c.login(user.username, user.password);
  assert.equal(res.status, 200);
  return c;
}

const uploadFiles = async (app) => {
  try { return (await readdir(join(app.config.dataDir, 'uploads'))).sort(); } catch { return []; }
};

const lessonBody = (extra = {}) => ({ title: 'Mở đầu', principleId: 'preparation', summary: 'Tóm tắt', content: 'Dòng 1\nDòng 2', videoUrl: 'https://www.youtube.com/watch?v=abc', attachmentIds: [], ...extra });

test('login sets a hardened session cookie, me/logout work, and hashes never leak', async () => {
  const app = await adminFixture();
  try {
    const c = client(app.base);
    const wrong = await c.login('admin', 'not-the-password');
    assert.equal(wrong.status, 401);
    const unknown = await c.login('nobody', 'not-the-password');
    assert.equal(unknown.status, 401);
    assert.equal((await wrong.json()).error, (await unknown.json()).error);
    assert.equal((await c.request('GET', '/api/auth/me')).status, 401);

    const ok = await c.login('ADMIN', ADMIN.password);
    assert.equal(ok.status, 200);
    const cookieHeader = ok.headers.get('set-cookie');
    for (const flag of ['HttpOnly', 'SameSite=Strict', 'Path=/', 'Max-Age=28800']) assert.ok(cookieHeader.includes(flag), flag);
    assert.ok(!cookieHeader.includes('Secure'));
    const body = await ok.json();
    assert.deepEqual(Object.keys(body.user).sort(), ['id', 'role', 'username']);
    assert.equal(body.user.role, 'admin');

    const me = await c.request('GET', '/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal((await me.json()).user.username, 'admin');
    const users = await c.request('GET', '/api/admin/users');
    const usersText = await users.text();
    assert.equal(users.status, 200);
    assert.ok(!usersText.includes('passwordHash') && !usersText.includes('scrypt$'));

    const stored = JSON.parse(await readFile(join(app.config.dataDir, 'users.json'), 'utf8'));
    assert.match(stored[0].passwordHash, /^scrypt\$16384\$8\$1\$[^$]+\$[^$]+$/);
    assert.ok(!JSON.stringify(stored).includes(ADMIN.password));

    const secure = client(app.base, { 'x-forwarded-proto': 'https' });
    const secureLogin = await secure.login('admin', ADMIN.password);
    assert.ok(secureLogin.headers.get('set-cookie').includes('; Secure'));

    const oldCookie = c.cookie;
    const out = await c.request('POST', '/api/auth/logout');
    assert.equal(out.status, 204);
    assert.ok(out.headers.get('set-cookie').includes('Max-Age=0'));
    c.cookie = oldCookie;
    assert.equal((await c.request('GET', '/api/auth/me')).status, 401);
    assert.equal((await c.request('GET', '/api/admin/users')).status, 401);
  } finally { await app.close(); }
});

test('login answers 503 when no admin account exists', async () => {
  const app = await fixture();
  try {
    assert.equal((await client(app.base).login('admin', ADMIN.password)).status, 503);
  } finally { await app.close(); }
});

test('login is rate limited per IP and username', async () => {
  const app = await adminFixture();
  try {
    const c = client(app.base);
    for (let i = 0; i < 5; i += 1) assert.equal((await c.login('admin', `wrong-password-${i}`)).status, 401);
    assert.equal((await c.login('admin', ADMIN.password)).status, 429);
    assert.equal((await c.login('someone-else', 'wrong-password')).status, 401);
  } finally { await app.close(); }
});

test('behind a trusted proxy, rate limits use the forwarded client address', async () => {
  const failFiveTimes = async (c) => {
    for (let i = 0; i < 5; i += 1) assert.equal((await c.login('admin', `wrong-password-${i}`)).status, 401);
  };
  // Default: the proxy address is shared, so one student's failures block everyone.
  const direct = await adminFixture();
  try {
    await failFiveTimes(client(direct.base, { 'x-forwarded-for': '203.0.113.1' }));
    assert.equal((await client(direct.base, { 'x-forwarded-for': '203.0.113.2' }).login('admin', ADMIN.password)).status, 429);
  } finally { await direct.close(); }

  const proxied = await adminFixture({ trustProxy: 1 });
  try {
    await failFiveTimes(client(proxied.base, { 'x-forwarded-for': '203.0.113.1' }));
    assert.equal((await client(proxied.base, { 'x-forwarded-for': '203.0.113.1' }).login('admin', ADMIN.password)).status, 429);
    assert.equal((await client(proxied.base, { 'x-forwarded-for': '203.0.113.2' }).login('admin', ADMIN.password)).status, 200);
    // A client cannot dodge the limit by prepending a fake address: the proxy appends the real one last.
    assert.equal((await client(proxied.base, { 'x-forwarded-for': '198.51.100.9, 203.0.113.1' }).login('admin', ADMIN.password)).status, 429);
  } finally { await proxied.close(); }
});

test('clientIp counts trusted hops from the right of X-Forwarded-For', () => {
  const req = (xff) => ({ socket: { remoteAddress: '10.0.0.5' }, headers: xff ? { 'x-forwarded-for': xff } : {} });
  assert.equal(clientIp(req('1.1.1.1, 2.2.2.2'), 0), '10.0.0.5');
  assert.equal(clientIp(req('1.1.1.1, 2.2.2.2'), 1), '2.2.2.2');
  assert.equal(clientIp(req('1.1.1.1, 2.2.2.2'), 2), '1.1.1.1');
  assert.equal(clientIp(req('2.2.2.2'), 3), '2.2.2.2');
  assert.equal(clientIp(req(''), 1), '10.0.0.5');
});

test('every admin API group requires a session', async () => {
  const app = await adminFixture();
  try {
    const anonymous = client(app.base);
    const routes = [
      ['GET', '/api/admin/users'], ['POST', '/api/admin/users'], ['DELETE', '/api/admin/users/x'],
      ['POST', '/api/admin/lessons'], ['PUT', `/api/admin/lessons/${randomUUID()}`], ['DELETE', `/api/admin/lessons/${randomUUID()}`],
      ['POST', '/api/admin/uploads'], ['POST', '/api/admin/decks'], ['DELETE', '/api/admin/decks/seed-deck'],
      ['POST', '/api/admin/scenarios'], ['PUT', '/api/admin/scenarios/x'], ['DELETE', '/api/admin/scenarios/x'],
      ['GET', '/api/admin/anything']
    ];
    for (const [method, path] of routes) {
      const res = await anonymous.request(method, path, method === 'GET' || method === 'DELETE' ? {} : { json: {} });
      assert.equal(res.status, 401, `${method} ${path}`);
    }
    anonymous.cookie = 'negolab_session=forged-token';
    assert.equal((await anonymous.request('POST', '/api/admin/lessons', { json: lessonBody() })).status, 401);
    assert.equal((await anonymous.request('POST', '/api/auth/password', { json: { currentPassword: 'x', newPassword: 'yyyyyyyy' } })).status, 401);
    assert.equal((await (await fetch(`${app.base}/api/decks`)).json()).length, 1);
  } finally { await app.close(); }
});

test('writes from another origin are rejected with 403', async () => {
  const app = await adminFixture();
  try {
    const c = await loggedIn(app);
    const post = (headers) => c.request('POST', '/api/admin/lessons', { json: lessonBody(), headers });
    assert.equal((await post({ origin: 'http://evil.example' })).status, 403);
    assert.equal((await post({ origin: app.base, 'sec-fetch-site': 'same-site' })).status, 403);
    assert.equal((await post({ origin: app.base, 'sec-fetch-site': 'cross-site' })).status, 403);
    const noOrigin = await fetch(`${app.base}/api/admin/lessons`, { method: 'POST', headers: { cookie: c.cookie, 'content-type': 'application/json' }, body: JSON.stringify(lessonBody()) });
    assert.equal(noOrigin.status, 403);
    assert.equal((await post({ 'sec-fetch-site': 'same-origin' })).status, 201);
    const crossLogin = await fetch(`${app.base}/api/auth/login`, { method: 'POST', headers: { origin: 'http://evil.example', 'content-type': 'application/json' }, body: JSON.stringify(ADMIN) });
    assert.equal(crossLogin.status, 403);
  } finally { await app.close(); }
});

test('admins manage accounts; teachers cannot; passwords can be changed', async () => {
  const app = await adminFixture();
  try {
    const admin = await loggedIn(app);
    const created = await admin.request('POST', '/api/admin/users', { json: { username: 'Teacher.One', password: 'teacher-pass-1', role: 'teacher' } });
    assert.equal(created.status, 201);
    const teacherUser = await created.json();
    assert.equal(teacherUser.username, 'teacher.one');
    assert.equal(teacherUser.passwordHash, undefined);
    assert.equal((await admin.request('POST', '/api/admin/users', { json: { username: 'teacher.one', password: 'teacher-pass-1', role: 'teacher' } })).status, 409);
    assert.equal((await admin.request('POST', '/api/admin/users', { json: { username: 'ab', password: 'teacher-pass-1', role: 'teacher' } })).status, 400);
    assert.equal((await admin.request('POST', '/api/admin/users', { json: { username: 'abc', password: 'short', role: 'teacher' } })).status, 400);
    assert.equal((await admin.request('POST', '/api/admin/users', { json: { username: 'abc', password: 'long-enough', role: 'root' } })).status, 400);

    const teacher = await loggedIn(app, { username: 'teacher.one', password: 'teacher-pass-1' });
    assert.equal((await teacher.request('GET', '/api/admin/users')).status, 403);
    assert.equal((await teacher.request('POST', '/api/admin/users', { json: { username: 'evil', password: 'evil-password', role: 'admin' } })).status, 403);
    assert.equal((await teacher.request('DELETE', `/api/admin/users/${teacherUser.id}`)).status, 403);
    assert.equal((await teacher.request('POST', '/api/admin/lessons', { json: lessonBody() })).status, 201);

    const me = await (await admin.request('GET', '/api/auth/me')).json();
    assert.equal((await admin.request('DELETE', `/api/admin/users/${me.user.id}`)).status, 400);
    assert.equal((await admin.request('DELETE', `/api/admin/users/${randomUUID()}`)).status, 404);

    const second = await (await admin.request('POST', '/api/admin/users', { json: { username: 'admin2', password: 'admin2-password', role: 'admin' } })).json();
    const admin2 = await loggedIn(app, { username: 'admin2', password: 'admin2-password' });
    assert.equal((await admin2.request('DELETE', `/api/admin/users/${me.user.id}`)).status, 204);
    assert.equal((await admin.request('GET', '/api/auth/me')).status, 401);
    // admin2 is now the last admin; deleting it is blocked (self-delete check fires first, also 400).
    assert.equal((await admin2.request('DELETE', `/api/admin/users/${second.id}`)).status, 400);

    assert.equal((await admin2.request('DELETE', `/api/admin/users/${teacherUser.id}`)).status, 204);
    assert.equal((await teacher.request('GET', '/api/auth/me')).status, 401);

    const otherSession = await loggedIn(app, { username: 'admin2', password: 'admin2-password' });
    assert.equal((await admin2.request('POST', '/api/auth/password', { json: { currentPassword: 'wrong-password', newPassword: 'new-password-2' } })).status, 400);
    assert.equal((await admin2.request('POST', '/api/auth/password', { json: { currentPassword: 'admin2-password', newPassword: 'new-password-2' } })).status, 204);
    assert.equal((await admin2.request('GET', '/api/auth/me')).status, 200);
    assert.equal((await otherSession.request('GET', '/api/auth/me')).status, 401);
    assert.equal((await client(app.base).login('admin2', 'admin2-password')).status, 401);
    assert.equal((await client(app.base).login('admin2', 'new-password-2')).status, 200);
  } finally { await app.close(); }
});

test('lessons: create, validate, list without content, update and delete with attachments', async () => {
  const app = await adminFixture();
  try {
    const c = await loggedIn(app);
    const a = await (await c.upload('slide.pdf', Buffer.from('%PDF-1.4 a'))).json();
    const b = await (await c.upload('audio.mp3', Buffer.from('ID3 audio data'))).json();
    assert.equal((await c.request('POST', '/api/admin/lessons', { json: lessonBody({ videoUrl: 'http://example.com/v' }) })).status, 400);
    assert.equal((await c.request('POST', '/api/admin/lessons', { json: lessonBody({ videoUrl: 'javascript:alert(1)' }) })).status, 400);
    assert.equal((await c.request('POST', '/api/admin/lessons', { json: lessonBody({ principleId: 'nope' }) })).status, 400);
    assert.equal((await c.request('POST', '/api/admin/lessons', { json: lessonBody({ title: '' }) })).status, 400);
    assert.equal((await c.request('POST', '/api/admin/lessons', { json: lessonBody({ content: 'x'.repeat(20001) }) })).status, 400);
    assert.equal((await c.request('POST', '/api/admin/lessons', { json: lessonBody({ attachmentIds: [randomUUID()] }) })).status, 400);
    assert.equal((await c.request('POST', '/api/admin/lessons', { json: lessonBody({ attachmentIds: ['../../x'] }) })).status, 400);

    const created = await c.request('POST', '/api/admin/lessons', { json: lessonBody({ content: 'y'.repeat(20000), attachmentIds: [a.id, b.id] }) });
    assert.equal(created.status, 201);
    const lesson = await created.json();
    assert.match(lesson.id, UUID_RE);
    assert.deepEqual(lesson.attachments.map((item) => item.id), [a.id, b.id]);
    assert.equal(lesson.attachments[0].mime, 'application/pdf');

    assert.equal((await c.request('POST', '/api/admin/lessons', { json: lessonBody({ attachmentIds: [a.id] }) })).status, 409);

    const second = await (await c.request('POST', '/api/admin/lessons', { json: lessonBody({ title: 'Bài 2', principleId: null, videoUrl: '' }) })).json();
    const list = await (await fetch(`${app.base}/api/lessons`)).json();
    assert.deepEqual(list.map((item) => item.id), [second.id, lesson.id]);
    assert.ok(list.every((item) => !('content' in item)));
    assert.deepEqual((await (await fetch(`${app.base}/api/lessons?principleId=preparation`)).json()).map((item) => item.id), [lesson.id]);
    const full = await (await fetch(`${app.base}/api/lessons/${lesson.id}`)).json();
    assert.equal(full.content.length, 20000);
    assert.equal((await fetch(`${app.base}/api/lessons/${randomUUID()}`)).status, 404);

    assert.equal((await fetch(`${app.base}${a.url}`)).status, 200);
    const updated = await c.request('PUT', `/api/admin/lessons/${lesson.id}`, { json: lessonBody({ title: 'Đã sửa', attachmentIds: [b.id] }) });
    assert.equal(updated.status, 200);
    const updatedLesson = await updated.json();
    assert.equal(updatedLesson.title, 'Đã sửa');
    assert.equal(updatedLesson.createdAt, lesson.createdAt);
    assert.deepEqual(await uploadFiles(app), [`${b.id}.mp3`]);
    assert.equal((await fetch(`${app.base}${a.url}`)).status, 404);
    assert.equal((await c.request('PUT', `/api/admin/lessons/${randomUUID()}`, { json: lessonBody() })).status, 404);

    assert.equal((await c.request('DELETE', `/api/admin/lessons/${lesson.id}`)).status, 204);
    assert.deepEqual(await uploadFiles(app), []);
    assert.equal((await fetch(`${app.base}/api/lessons/${lesson.id}`)).status, 404);
    assert.equal((await c.request('DELETE', `/api/admin/lessons/${lesson.id}`)).status, 404);
  } finally { await app.close(); }
});

test('uploads: allowlist, size limit, safe serving with nosniff and Range', async () => {
  const app = await adminFixture({ uploadLimit: 1024 });
  try {
    const c = await loggedIn(app);
    const data = Buffer.from('0123456789abcdef');
    const res = await c.upload('Bài giảng 1 (final).mp4', data, { 'content-type': 'text/html' });
    assert.equal(res.status, 201);
    const file = await res.json();
    assert.match(file.id, UUID_RE);
    assert.equal(file.name, 'Bài giảng 1 (final).mp4');
    assert.equal(file.mime, 'video/mp4');
    assert.equal(file.size, data.length);
    assert.equal(file.url, `/uploads/${file.id}.mp4`);

    for (const name of ['page.html', 'logo.svg', 'app.js', 'noext', 'x.pdf.exe']) {
      assert.equal((await c.upload(name, Buffer.from('<script>alert(1)</script>'))).status, 415, name);
    }
    assert.equal((await c.upload('big.pdf', Buffer.alloc(4096))).status, 413);
    const stream = new ReadableStream({ start(controller) { for (let i = 0; i < 8; i += 1) controller.enqueue(new Uint8Array(512)); controller.close(); } });
    const chunked = await fetch(`${app.base}/api/admin/uploads`, { method: 'POST', duplex: 'half', body: stream, headers: { origin: app.base, cookie: c.cookie, 'x-file-name': 'big.pdf' } });
    assert.equal(chunked.status, 413);
    assert.equal((await c.upload('empty.pdf', Buffer.alloc(0))).status, 400);
    assert.deepEqual(await uploadFiles(app), [`${file.id}.mp4`]);

    const got = await fetch(`${app.base}${file.url}`);
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'video/mp4');
    assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(got.headers.get('accept-ranges'), 'bytes');
    assert.ok(got.headers.get('content-disposition').startsWith('inline'));
    assert.deepEqual(Buffer.from(await got.arrayBuffer()), data);

    const part = await fetch(`${app.base}${file.url}`, { headers: { range: 'bytes=2-5' } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), `bytes 2-5/${data.length}`);
    assert.equal(await part.text(), '2345');
    const suffix = await fetch(`${app.base}${file.url}`, { headers: { range: 'bytes=-3' } });
    assert.equal(await suffix.text(), 'def');
    assert.equal((await fetch(`${app.base}${file.url}`, { headers: { range: 'bytes=100-' } })).status, 416);

    const doc = await (await c.upload('Hợp đồng "mẫu".docx', Buffer.from('PK fake docx'))).json();
    const docRes = await fetch(`${app.base}${doc.url}`);
    const disposition = docRes.headers.get('content-disposition');
    assert.ok(disposition.startsWith('attachment;'));
    assert.ok(disposition.includes(`filename*=UTF-8''${encodeURIComponent('Hợp đồng "mẫu".docx')}`));
    assert.ok(!/[^\x20-\x7e]/.test(disposition));
    assert.ok(!disposition.slice(disposition.indexOf('filename="') + 10, disposition.indexOf('";')).includes('"'));

    for (const path of [
      '/uploads/%2e%2e/server.mjs', '/uploads/..%2fserver.mjs', '/uploads/%2e%2e%2f%2e%2e%2fseed%2fprinciples.json',
      `/uploads/${file.id}.html`, `/uploads/${file.id}.MP4`, `/uploads/${file.id}.pdf`, `/uploads/${randomUUID()}.mp4`,
      '/uploads/not-a-uuid.mp4', `/uploads/${file.id}.mp4.part`, '/uploads/', '/uploads/uploads.json'
    ]) {
      assert.equal((await fetch(`${app.base}${path}`)).status, 404, path);
    }
  } finally { await app.close(); }
});

test('decks report source and cardCount; seed decks cannot be deleted', async () => {
  const app = await adminFixture();
  try {
    const c = await loggedIn(app);
    const cards = [{ term: 'w', meaning: 'W' }, { term: 'x', meaning: 'X' }, { term: 'y', meaning: 'Y' }, { term: 'z', meaning: 'Z' }];
    const created = await c.request('POST', '/api/admin/decks', { json: { title: 'Admin deck', principleId: 'preparation', cards } });
    assert.equal(created.status, 201);
    const deck = await created.json();
    const decks = await (await fetch(`${app.base}/api/decks`)).json();
    assert.deepEqual(decks.map((item) => [item.source, item.cardCount]), [['seed', 4], ['uploaded', 4]]);
    assert.equal((await c.request('DELETE', '/api/admin/decks/seed-deck')).status, 403);
    assert.equal((await c.request('DELETE', `/api/admin/decks/${deck.id}`)).status, 204);
    assert.equal((await c.request('DELETE', `/api/admin/decks/${deck.id}`)).status, 404);
    assert.equal((await (await fetch(`${app.base}/api/decks`)).json()).length, 1);
  } finally { await app.close(); }
});

test('custom scenarios are listed, editable, and usable for negotiation turns', async () => {
  const prompts = [];
  const app = await adminFixture({ fetchImpl: async (_url, options) => {
    prompts.push(JSON.parse(options.body).contents[0].parts[0].text);
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'Let us talk rent.' }) }] } }] }), { status: 200 });
  } });
  try {
    const c = await loggedIn(app);
    const input = { title: 'Thuê văn phòng', summary: 'Đàm phán giá thuê.', studentRole: 'Người thuê', partnerRole: 'Chủ nhà', goal: 'Giảm 10% giá thuê.', level: 'C1' };
    assert.equal((await c.request('POST', '/api/admin/scenarios', { json: { ...input, level: 'A1' } })).status, 400);
    assert.equal((await c.request('POST', '/api/admin/scenarios', { json: { ...input, goal: '' } })).status, 400);
    const created = await c.request('POST', '/api/admin/scenarios', { json: input });
    assert.equal(created.status, 201);
    const scenario = await created.json();
    assert.equal(scenario.source, 'custom');

    const list = await (await fetch(`${app.base}/api/scenarios`)).json();
    assert.ok(list.filter((item) => item.source === 'builtin').every((item) => item.level === 'B1'));
    assert.deepEqual(list.filter((item) => item.source === 'custom').map((item) => [item.id, item.level]), [[scenario.id, 'C1']]);

    assert.equal((await c.request('PUT', '/api/admin/scenarios/internship_offer', { json: input })).status, 403);
    assert.equal((await c.request('DELETE', '/api/admin/scenarios/internship_offer')).status, 403);
    const { level, ...noLevel } = input;
    const updated = await c.request('PUT', `/api/admin/scenarios/${scenario.id}`, { json: { ...noLevel, title: 'Thuê kho' } });
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).level, 'B1');

    const turn = await fetch(`${app.base}/api/negotiation/turn`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scenarioId: scenario.id, history: [{ role: 'student', text: 'Can we lower the rent?' }] }) });
    assert.equal(turn.status, 200);
    assert.deepEqual(await turn.json(), { reply: 'Let us talk rent.' });
    assert.ok(prompts[0].includes('Thuê kho') && prompts[0].includes('Chủ nhà'));

    assert.equal((await c.request('DELETE', `/api/admin/scenarios/${scenario.id}`)).status, 204);
    assert.equal((await c.request('DELETE', `/api/admin/scenarios/${scenario.id}`)).status, 404);
    const gone = await fetch(`${app.base}/api/negotiation/turn`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scenarioId: scenario.id, history: [{ role: 'student', text: 'Hi' }] }) });
    assert.equal(gone.status, 400);
  } finally { await app.close(); }
});

test('data survives a new app on the same DATA_DIR, sessions do not', async () => {
  const app = await adminFixture();
  try {
    const c = await loggedIn(app);
    const file = await (await c.upload('notes.pdf', Buffer.from('%PDF notes'))).json();
    const lesson = await (await c.request('POST', '/api/admin/lessons', { json: lessonBody({ attachmentIds: [file.id] }) })).json();
    await c.request('POST', '/api/admin/scenarios', { json: { title: 'T', summary: 'S', studentRole: 'A', partnerRole: 'B', goal: 'G' } });

    // A different ADMIN_PASSWORD in env must not overwrite the existing account.
    const restarted = createApp({ ...app.config, adminPassword: 'another-password' });
    restarted.listen(0, '127.0.0.1');
    await once(restarted, 'listening');
    const base = `http://127.0.0.1:${restarted.address().port}`;
    try {
      assert.equal((await (await fetch(`${base}/api/lessons/${lesson.id}`)).json()).attachments[0].id, file.id);
      assert.equal((await fetch(`${base}${file.url}`)).status, 200);
      assert.equal((await (await fetch(`${base}/api/scenarios`)).json()).filter((item) => item.source === 'custom').length, 1);
      const old = client(base);
      old.cookie = c.cookie;
      assert.equal((await old.request('GET', '/api/auth/me')).status, 401);
      assert.equal((await client(base).login('admin', 'another-password')).status, 401);
      assert.equal((await client(base).login('admin', ADMIN.password)).status, 200);
    } finally {
      await new Promise((resolve) => restarted.close(resolve));
    }
  } finally { await app.close(); }
});

test('/admin serves public/admin.html when present', async () => {
  const app = await adminFixture();
  try {
    const res = await fetch(`${app.base}/admin`);
    let exists = true;
    try { readFileSync(join(process.cwd(), 'public', 'admin.html')); } catch { exists = false; }
    assert.equal(res.status, exists ? 200 : 404);
    if (exists) assert.match(res.headers.get('content-type'), /text\/html/);
  } finally { await app.close(); }
});
