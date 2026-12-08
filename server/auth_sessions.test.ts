import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { after, before, mock, test } from 'node:test';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), '2finance-auth-'));
const dbFile = path.join(tmpDir, 'database.json');
process.env.TWO_FINANCE_DB_FILE = dbFile;
const { db } = await import('./db.js');
const { apiRouter } = await import('./routes/api.js');
const app = express();
app.use(express.json());
app.use('/api', apiRouter);
const server = app.listen(0, '127.0.0.1');
let base: string;

before(async () => {
  await new Promise<void>(resolve => server.listening ? resolve() : server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const password = 'Senha-ficticia-para-teste';

async function request(route: string, options: { method?: string; authorization?: string; body?: unknown } = {}) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (options.authorization) headers.set('Authorization', options.authorization);
  return fetch(base + route, {
    method: options.method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

function createAccount(name: string) {
  return db.createUser(name, `${name}@example.test`, password, name);
}

test('login emite sessão nova, usa no-store e omite credenciais de persistência', async () => {
  const account = createAccount('sessao_login');
  const response = await request('/auth/login', {
    method: 'POST',
    body: { emailOrUsername: '  @SESSAO_LOGIN  ', password },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('Set-Cookie'), null);
  const body = await response.json();
  assert.match(body.token, /^[a-f0-9]{64}$/);
  assert.notEqual(body.token, account.token);
  assert.equal(body.user.passwordHash, undefined);
  assert.equal(body.user.salt, undefined);
  assert.equal((await request('/auth/me', { authorization: `bearer ${body.token}` })).status, 200);
  assert.equal((await request('/auth/me')).status, 401);
  assert.equal((await request('/transactions', { authorization: 'Bearer x' })).status, 401);
});

test('uma sessão expirada perde acesso na data limite', t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-01T12:00:00Z') });
  const account = createAccount('sessao_expira');
  const ttl = 30 * 24 * 60 * 60 * 1000;
  t.mock.timers.tick(ttl - 1);
  assert.equal(db.getUserByToken(account.token)?.id, account.user.id);
  t.mock.timers.tick(1);
  assert.equal(db.getUserByToken(account.token), null);
});

test('logout revoga só a sessão apresentada e logout-all revoga só as sessões do titular', async () => {
  const a = createAccount('sessao_revoga_a');
  const b = createAccount('sessao_revoga_b');
  const a2 = db.createSession(a.user.id);
  const a3 = db.createSession(a.user.id);
  const authorization = `bearer ${a.token}`;
  assert.equal((await request('/auth/logout', { method: 'POST', authorization })).status, 200);
  assert.equal((await request('/auth/me', { authorization })).status, 401);
  assert.equal((await request('/auth/logout', { method: 'POST', authorization })).status, 200);
  assert.equal((await request('/auth/me', { authorization: `Bearer ${a2}` })).status, 200);
  assert.equal((await request('/auth/logout-all', { method: 'POST', authorization: `Bearer ${a2}` })).status, 200);
  assert.equal((await request('/auth/me', { authorization: `Bearer ${a2}` })).status, 401);
  assert.equal((await request('/auth/me', { authorization: `Bearer ${a3}` })).status, 401);
  assert.equal((await request('/auth/me', { authorization: `Bearer ${b.token}` })).status, 200);
  const stored = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  assert.equal(stored.sessions.some((session: { userId: string }) => session.userId === a.user.id), false);
});

test('cadastro, login e logout informam indisponibilidade quando a escrita falha', async () => {
  const account = createAccount('sessao_falha');
  const authorization = `Bearer ${account.token}`;
  const beforeWrite = fs.readFileSync(dbFile, 'utf8');
  const rename = mock.method(fs, 'renameSync', () => { throw new Error('Falha de gravação simulada'); });
  try {
    const attempts = [
      { route: '/auth/logout', authorization },
      { route: '/auth/logout-all', authorization },
      { route: '/auth/login', body: { emailOrUsername: account.user.username, password } },
      { route: '/auth/register', body: { name: 'Novo cadastro', email: 'novo@example.test', password } },
    ];
    for (const { route, ...options } of attempts) {
      assert.equal((await request(route, { method: 'POST', ...options })).status, 503);
      assert.equal(fs.readFileSync(dbFile, 'utf8'), beforeWrite);
    }
    assert.equal(db.getUserByEmail('novo@example.test'), null);
    assert.equal((await request('/auth/me', { authorization })).status, 200);
  } finally {
    rename.mock.restore();
  }
  assert.equal((await request('/auth/logout', { method: 'POST', authorization })).status, 200);
  assert.equal((await request('/auth/me', { authorization })).status, 401);
});

test('armazenamento da sessão do navegador respeita a escolha da pessoa e remove ambos no logout', async () => {
  function storage() {
    const values = new Map<string, string>();
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    };
  }
  const local = storage();
  const session = storage();
  const globals = { localStorage: local, sessionStorage: session };
  const descriptors = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of Object.entries({ ...globals, window: globals })) {
    descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  try {
    const { getStoredToken, setStoredToken } = await import('../src/services/api.js');
    const key = '2finance_auth_token';
    local.setItem(key, 'sessao-legada-ficticia');
    assert.equal(getStoredToken(), 'sessao-legada-ficticia');
    setStoredToken('sessao-temporaria-ficticia', false);
    assert.equal(local.getItem(key), null);
    assert.equal(getStoredToken(), 'sessao-temporaria-ficticia');
    setStoredToken('sessao-persistente-ficticia');
    assert.equal(session.getItem(key), null);
    assert.equal(getStoredToken(), 'sessao-persistente-ficticia');
    setStoredToken(null);
    assert.equal(getStoredToken(), null);
  } finally {
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
