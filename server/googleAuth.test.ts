import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LoginTicket, OAuth2Client, type VerifyIdTokenOptions } from 'google-auth-library';

test('Google cria e vincula contas distintas e preserva o login por senha', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'twofinance-google-'));
  process.env.TWO_FINANCE_STORAGE = 'json';
  process.env.TWO_FINANCE_DB_FILE = join(temp, 'database.json');
  const { createApiApp } = await import('./http.js');
  const app = await createApiApp();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    rmSync(temp, { recursive: true, force: true });
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const clientId = 'fixture.apps.googleusercontent.com';
  process.env.TWO_FINANCE_GOOGLE_ORIGIN = origin;
  delete process.env.TWO_FINANCE_GOOGLE_CLIENT_ID;

  const disabled = await fetch(origin + '/api/auth/google/challenge');
  assert.deepEqual(await disabled.json(), { enabled: false });
  assert.equal(disabled.headers.has('Set-Cookie'), false);
  process.env.TWO_FINANCE_GOOGLE_CLIENT_ID = clientId;

  const password = 'senha-ficticia-2finance';
  const submit = (path: string, body: object, headers: Record<string, string> = {}) =>
    fetch(origin + '/api/auth/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin, ...headers },
      body: JSON.stringify(body),
    });
  const registration = await submit('register', { name: 'Conta Original', email: 'existente@example.test', password });
  assert.equal(registration.status, 201);
  const local = await registration.json();

  let payload: ConstructorParameters<typeof LoginTicket>[1] & { nonce?: string };
  const verifier = t.mock.method(OAuth2Client.prototype, 'verifyIdToken', async (options: VerifyIdTokenOptions) => {
    assert.equal(options.audience, clientId);
    assert.equal(options.idToken, 'fixture.google.token');
    return new LoginTicket('fixture', payload);
  });

  async function google(path: string, email: string, subject: string, options: {
    authorization?: string;
    emailVerified?: boolean;
    matchesNonce?: boolean;
    currentPassword?: string;
    requestOrigin?: string;
  } = {}) {
    const challenge = await fetch(origin + '/api/auth/google/challenge');
    assert.equal(challenge.status, 200);
    const cookie = challenge.headers.get('Set-Cookie')!;
    assert.match(cookie, /HttpOnly; SameSite=Strict/);
    const { nonce } = await challenge.json();
    assert.match(nonce, /^[A-Za-z0-9_-]{43}$/);
    const now = Math.floor(Date.now() / 1000);
    payload = {
      aud: clientId,
      iss: 'https://accounts.google.com',
      iat: now,
      exp: now + 3600,
      sub: subject,
      email,
      email_verified: options.emailVerified ?? true,
      name: 'Conta Fictícia',
      nonce: options.matchesNonce === false ? 'outra-sessao-ficticia' : nonce,
    };
    return submit(path, { credential: 'fixture.google.token', password: options.currentPassword }, {
      Origin: options.requestOrigin ?? origin,
      Cookie: cookie.split(';')[0],
      ...(options.authorization && { Authorization: options.authorization }),
    });
  }

  const authorization = `Bearer ${local.token}`;
  assert.equal((await google('google', 'existente@example.test', 'google-a')).status, 409);
  assert.equal((await google('google/link', 'existente@example.test', 'google-a')).status, 401);
  assert.equal((await google('google/link', 'existente@example.test', 'google-a', {
    authorization, currentPassword: 'senha incorreta',
  })).status, 401);
  assert.equal((await google('google', 'novo@example.test', 'google-b', { matchesNonce: false })).status, 401);
  assert.equal((await google('google', 'novo@example.test', 'google-b', { emailVerified: false })).status, 401);
  const validatedCount = verifier.mock.callCount();
  assert.equal((await google('google', 'novo@example.test', 'google-b', { requestOrigin: 'https://external.example.test' })).status, 403);
  assert.equal(verifier.mock.callCount(), validatedCount);

  const link = await google('google/link', 'existente@example.test', 'google-a', { authorization, currentPassword: password });
  assert.equal(link.status, 200);
  assert.equal((await link.json()).user.googleLinked, true);
  const login = await google('google', 'alias@example.test', 'google-a');
  assert.equal(login.status, 200);
  const linked = await login.json();
  assert.equal(linked.user.id, local.user.id);
  assert.equal(linked.user.email, 'existente@example.test');
  assert.equal(linked.user.googleSubject, undefined);
  assert.equal(linked.user.passwordHash, undefined);
  assert.equal((await submit('login', { email: 'existente@example.test', password })).status, 200);

  const newAccount = await google('google', 'novo@example.test', 'google-b');
  assert.equal(newAccount.status, 201);
  const newUser = await newAccount.json();
  assert.notEqual(newUser.user.id, local.user.id);
  const me = await fetch(origin + '/api/auth/me', { headers: { Authorization: `Bearer ${newUser.token}` } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.id, newUser.user.id);
  assert.equal((await google('google/link', 'novo@example.test', 'google-b', { authorization, currentPassword: password })).status, 409);
});
