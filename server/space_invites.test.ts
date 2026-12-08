/**
 * Testes de Segurança de Convites e Espaços Compartilhados (FASE 1.1)
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { db } from './db.js';
import { apiRouter } from './routes/api.js';
import {
  loginByIdentifierLimiter,
  loginByIpLimiter,
  joinSpaceByUserLimiter,
  joinSpaceByIpLimiter,
} from './rateLimiter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_FILE = path.resolve(__dirname, '../data/database.json');

interface AuthResult {
  token: string;
  user: {
    id: string;
    name: string;
    username: string;
    email: string;
  };
}

async function httpJson(
  baseUrl: string,
  route: string,
  options: { method?: string; token?: string; body?: unknown; ip?: string } = {}
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, body: json };
}

async function registerUser(baseUrl: string, suffix: string): Promise<AuthResult> {
  const email = `invite_sec_${suffix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}@test.com`;
  const username = `inv_${suffix}_${Math.random().toString(36).slice(2, 7)}`;
  const res = await httpJson(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: {
      name: `User ${suffix}`,
      email,
      username,
      password: 'PasswordForte123!',
    },
  });
  assert.strictEqual(res.status, 201, `Cadastro de ${suffix} deve retornar 201`);
  return res.body as AuthResult;
}

async function runSpaceInviteSecurityTests() {
  console.log('=== INICIANDO TESTES DE SEGURANÇA DE CONVITES E ESPAÇOS (FASE 1.1) ===\n');

  const hadDbFile = fs.existsSync(DB_FILE);
  const originalDbBytes = hadDbFile ? fs.readFileSync(DB_FILE) : null;

  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  let passed = 0;
  let total = 0;

  async function runCase(name: string, fn: () => Promise<void> | void) {
    total++;
    try {
      await fn();
      passed++;
      console.log(`✅ [PASS] ${name}`);
    } catch (err) {
      console.error(`❌ [FAIL] ${name}:`, err);
      process.exitCode = 1;
    }
  }

  try {
    const userA = await registerUser(baseUrl, 'A');
    const userB = await registerUser(baseUrl, 'B');
    const userC = await registerUser(baseUrl, 'C');
    const userD = await registerUser(baseUrl, 'D');
    const userE = await registerUser(baseUrl, 'E');
    const userF = await registerUser(baseUrl, 'F');
    const userG = await registerUser(baseUrl, 'G');
    const userH = await registerUser(baseUrl, 'H');

    let activeSpaceId = '';
    let usedInviteCode = '';

    await runCase('9. Geração de código com >= 128 bits de entropia criptográfica e validade de 24h', async () => {
      const created1 = await httpJson(baseUrl, '/api/spaces/create', {
        method: 'POST',
        token: userA.token,
        body: { name: 'Espaço A+B' },
      });
      assert.strictEqual(created1.status, 201);
      const code1 = created1.body.space.inviteCode as string;
      assert.match(code1, /^PAR-[0-9A-F]{32}$/, 'Código deve ter 32 caracteres hex (128 bits)');

      const expiresMs = Date.parse(created1.body.space.inviteExpiresAt);
      const diffHours = (expiresMs - Date.now()) / (1000 * 60 * 60);
      assert.ok(diffHours > 23.9 && diffHours <= 24.05, `Validade deve ser ~24h (obtido: ${diffHours.toFixed(2)}h)`);

      const createdE = await httpJson(baseUrl, '/api/spaces/create', {
        method: 'POST',
        token: userE.token,
        body: { name: 'Espaço E' },
      });
      assert.strictEqual(createdE.status, 201);
      assert.notStrictEqual(createdE.body.space.inviteCode, code1, 'Códigos gerados devem ser distintos');

      activeSpaceId = created1.body.space.id;
      usedInviteCode = code1;
    });

    await runCase('1. Usuário B entra com sucesso em convite pendente criado por A', async () => {
      const meABefore = await httpJson(baseUrl, '/api/auth/me', { token: userA.token });
      assert.strictEqual(meABefore.status, 200);
      assert.strictEqual(meABefore.body.space.inviteCode, usedInviteCode);

      const joinRes = await httpJson(baseUrl, '/api/spaces/join', {
        method: 'POST',
        token: userB.token,
        body: { inviteCode: usedInviteCode },
      });
      assert.strictEqual(joinRes.status, 200);
      assert.strictEqual(joinRes.body.space.status, 'active');
      assert.strictEqual(joinRes.body.space.creatorId, userA.user.id);
      assert.strictEqual(joinRes.body.space.partnerId, userB.user.id);
      assert.strictEqual(joinRes.body.space.partnerName, userA.user.name);
    });

    await runCase('8. Código de convite não é exposto em espaço ativo nem com dados desnecessários', async () => {
      const meA = await httpJson(baseUrl, '/api/auth/me', { token: userA.token });
      const meB = await httpJson(baseUrl, '/api/auth/me', { token: userB.token });
      const curA = await httpJson(baseUrl, '/api/spaces/current', { token: userA.token });
      const curB = await httpJson(baseUrl, '/api/spaces/current', { token: userB.token });
      const curC = await httpJson(baseUrl, '/api/spaces/current', { token: userC.token });
      const recreateA = await httpJson(baseUrl, '/api/spaces/create', {
        method: 'POST',
        token: userA.token,
      });

      for (const spaceObj of [
        meA.body.space,
        meB.body.space,
        curA.body.space,
        curB.body.space,
        recreateA.body.space,
      ]) {
        assert.strictEqual('inviteCode' in spaceObj, false, 'inviteCode não deve existir em espaço ativo');
        assert.strictEqual('inviteExpiresAt' in spaceObj, false, 'inviteExpiresAt não deve existir em espaço ativo');
        assert.strictEqual('partnerEmail' in spaceObj, false, 'Dados sensíveis do parceiro não devem ser expostos');
        assert.strictEqual('passwordHash' in spaceObj, false);
      }
      assert.strictEqual(curC.body.space, null, 'Terceiro não vinculado vê space null');
    });

    await runCase('3. Código de convite deixa de funcionar imediatamente após o primeiro uso', async () => {
      const dbSpace = (db as any).data.spaces.find((s: any) => s.id === activeSpaceId);
      assert.strictEqual(dbSpace.inviteCode, '', 'inviteCode deve ser limpo no banco após o primeiro uso');
      assert.ok(dbSpace.inviteCodeUsedAt, 'inviteCodeUsedAt deve ser registrado');

      const reuseHttp = await httpJson(baseUrl, '/api/spaces/join', {
        method: 'POST',
        token: userD.token,
        body: { inviteCode: usedInviteCode },
      });
      assert.strictEqual(reuseHttp.status, 404);

      const reuseDb = db.joinSpaceByInviteCode(userD.user.id, usedInviteCode);
      assert.strictEqual(reuseDb, null);
    });

    await runCase('2 & 7. Terceiro C não substitui parceiro B e tentativa inválida não altera registro (inclusive legado)', async () => {
      // Simula um espaço legado ativo que ainda possuía código residual em memória
      const dbSpace = (db as any).data.spaces.find((s: any) => s.id === activeSpaceId);
      const legacyCode = 'PAR-LEGACY00112233445566778899AABB';
      dbSpace.inviteCode = legacyCode;

      const hijackHttp = await httpJson(baseUrl, '/api/spaces/join', {
        method: 'POST',
        token: userC.token,
        body: { inviteCode: legacyCode },
      });
      assert.strictEqual(hijackHttp.status, 409, 'Tentativa em espaço ativo deve ser rejeitada');

      const hijackDb = db.joinSpaceByInviteCode(userC.user.id, legacyCode);
      assert.strictEqual(hijackDb, null, 'DB direto deve rejeitar substituição de parceiro');

      assert.strictEqual(dbSpace.creatorId, userA.user.id, 'creatorId não deve mudar');
      assert.strictEqual(dbSpace.partnerId, userB.user.id, 'partnerId B não deve ser substituído');
      assert.strictEqual(dbSpace.status, 'active', 'status deve permanecer active');

      // Limpa o código simulado
      dbSpace.inviteCode = '';
    });

    await runCase('4. Convite expirado (ou legado sem expiração) é rejeitado; criador pode gerar novo código', async () => {
      const dbSpaceE = (db as any).data.spaces.find((s: any) => s.creatorId === userE.user.id);
      const oldCodeE = dbSpaceE.inviteCode;
      assert.ok(oldCodeE);

      // 4a. Expira explicitamente
      dbSpaceE.inviteExpiresAt = new Date(Date.now() - 60_000).toISOString();
      const expiredJoin = await httpJson(baseUrl, '/api/spaces/join', {
        method: 'POST',
        token: userF.token,
        body: { inviteCode: oldCodeE },
      });
      assert.strictEqual(expiredJoin.status, 410);
      assert.strictEqual(dbSpaceE.partnerId, null, 'partnerId deve permanecer null após rejeição por expiração');
      assert.strictEqual(dbSpaceE.status, 'pending');

      // 4b. Espaço pendente legado sem inviteExpiresAt também deve ser rejeitado
      dbSpaceE.inviteExpiresAt = null;
      const legacyNoExpJoin = await httpJson(baseUrl, '/api/spaces/join', {
        method: 'POST',
        token: userF.token,
        body: { inviteCode: oldCodeE },
      });
      assert.strictEqual(legacyNoExpJoin.status, 410);
      assert.strictEqual(dbSpaceE.partnerId, null);

      // 4c. Não-criador não pode regenerar convite
      const nonCreatorRegen = await httpJson(baseUrl, '/api/spaces/regenerate-invite', {
        method: 'POST',
        token: userF.token,
      });
      assert.strictEqual(nonCreatorRegen.status, 404);

      // 4d. Criador regenera novo código válido
      const regenRes = await httpJson(baseUrl, '/api/spaces/regenerate-invite', {
        method: 'POST',
        token: userE.token,
      });
      assert.strictEqual(regenRes.status, 200);
      const newCodeE = regenRes.body.space.inviteCode as string;
      assert.match(newCodeE, /^PAR-[0-9A-F]{32}$/);
      assert.notStrictEqual(newCodeE, oldCodeE);

      // Código antigo expirado não funciona mais
      const oldCodeAfterRegen = await httpJson(baseUrl, '/api/spaces/join', {
        method: 'POST',
        token: userF.token,
        body: { inviteCode: oldCodeE },
      });
      assert.strictEqual(oldCodeAfterRegen.status, 404);

      // Novo código funciona para F
      const validJoinAfterRegen = await httpJson(baseUrl, '/api/spaces/join', {
        method: 'POST',
        token: userF.token,
        body: { inviteCode: newCodeE },
      });
      assert.strictEqual(validJoinAfterRegen.status, 200);
      assert.strictEqual(validJoinAfterRegen.body.space.status, 'active');
      assert.strictEqual(validJoinAfterRegen.body.space.partnerId, userF.user.id);
    });

    await runCase('6. Criador não pode entrar no próprio espaço utilizando o convite', async () => {
      const createdH = await httpJson(baseUrl, '/api/spaces/create', {
        method: 'POST',
        token: userH.token,
        body: { name: 'Espaço H' },
      });
      assert.strictEqual(createdH.status, 201);
      const codeH = createdH.body.space.inviteCode as string;

      const selfJoin = await httpJson(baseUrl, '/api/spaces/join', {
        method: 'POST',
        token: userH.token,
        body: { inviteCode: codeH },
      });
      assert.strictEqual(selfJoin.status, 400);

      const dbSpaceH = (db as any).data.spaces.find((s: any) => s.id === createdH.body.space.id);
      assert.strictEqual(dbSpaceH.status, 'pending');
      assert.strictEqual(dbSpaceH.partnerId, null);
      assert.strictEqual(dbSpaceH.creatorId, userH.user.id);
    });

    await runCase('5. Usuário já vinculado a espaço ativo ou pendente não pode entrar em segundo espaço', async () => {
      const spaceG = await httpJson(baseUrl, '/api/spaces/create', {
        method: 'POST',
        token: userG.token,
        body: { name: 'Espaço Pendente G' },
      });
      assert.strictEqual(spaceG.status, 201);

      const spaceH = await httpJson(baseUrl, '/api/spaces/current', { token: userH.token });
      const codeH = spaceH.body.space.inviteCode as string;

      // Usuário G (em espaço pendente) tenta entrar no espaço de H
      const pendingMultiJoin = await httpJson(baseUrl, '/api/spaces/join', {
        method: 'POST',
        token: userG.token,
        body: { inviteCode: codeH },
      });
      assert.strictEqual(pendingMultiJoin.status, 409);

      // Usuário B (em espaço ativo A+B) tenta entrar no espaço de H
      const activeMultiJoin = await httpJson(baseUrl, '/api/spaces/join', {
        method: 'POST',
        token: userB.token,
        body: { inviteCode: codeH },
      });
      assert.strictEqual(activeMultiJoin.status, 409);

      const dbSpaceH = (db as any).data.spaces.find((s: any) => s.id === spaceH.body.space.id);
      assert.strictEqual(dbSpaceH.status, 'pending');
      assert.strictEqual(dbSpaceH.partnerId, null);
    });

    await runCase('Rate Limiting em POST /api/spaces/join (bloqueio após tentativas inválidas)', async () => {
      joinSpaceByIpLimiter.reset('127.0.0.1');
      joinSpaceByIpLimiter.reset('::ffff:127.0.0.1');
      joinSpaceByIpLimiter.reset('unknown');
      joinSpaceByUserLimiter.reset(userC.user.id);

      for (let i = 0; i < 5; i++) {
        const failRes = await httpJson(baseUrl, '/api/spaces/join', {
          method: 'POST',
          token: userC.token,
          body: { inviteCode: `PAR-INVALIDO00000000000000000000000${i}` },
        });
        assert.strictEqual(failRes.status, 404);
      }

      const throttledRes = await httpJson(baseUrl, '/api/spaces/join', {
        method: 'POST',
        token: userC.token,
        body: { inviteCode: 'PAR-INVALIDO999999999999999999999999' },
      });
      assert.strictEqual(throttledRes.status, 429);
      assert.ok(Number(throttledRes.headers.get('retry-after')) > 0, 'Deve retornar cabeçalho Retry-After');
    });

    await runCase('Rate Limiting em POST /api/auth/login e fluxo completo Login + Create + Join + Unlink', async () => {
      loginByIpLimiter.reset('127.0.0.1');
      loginByIpLimiter.reset('::ffff:127.0.0.1');
      loginByIpLimiter.reset('unknown');

      const userFlow1 = await registerUser(baseUrl, 'Flow1');
      const userFlow2 = await registerUser(baseUrl, 'Flow2');

      // Testa rate limiting de login por identificador
      for (let i = 0; i < 5; i++) {
        const badLogin = await httpJson(baseUrl, '/api/auth/login', {
          method: 'POST',
          body: { emailOrUsername: userFlow1.user.email, password: 'WrongPassword!' },
        });
        assert.strictEqual(badLogin.status, 401);
      }
      const blockedLogin = await httpJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { emailOrUsername: userFlow1.user.email, password: 'PasswordForte123!' },
      });
      assert.strictEqual(blockedLogin.status, 429);
      assert.ok(Number(blockedLogin.headers.get('retry-after')) > 0);

      // Login válido do userFlow2 (outro identificador) funciona normalmente
      const goodLogin2 = await httpJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { emailOrUsername: userFlow2.user.email, password: 'PasswordForte123!' },
      });
      assert.strictEqual(goodLogin2.status, 200);
      assert.ok(goodLogin2.body.token);

      // Fluxo completo: cria -> entra -> desvincula -> pode criar novamente
      const cSpace = await httpJson(baseUrl, '/api/spaces/create', {
        method: 'POST',
        token: goodLogin2.body.token,
        body: { name: 'Espaço Fluxo' },
      });
      assert.strictEqual(cSpace.status, 201);

      const flow3 = await registerUser(baseUrl, 'Flow3');
      const jSpace = await httpJson(baseUrl, '/api/spaces/join', {
        method: 'POST',
        token: flow3.token,
        body: { inviteCode: cSpace.body.space.inviteCode },
      });
      assert.strictEqual(jSpace.status, 200);
      assert.strictEqual(jSpace.body.space.status, 'active');

      const unlinkRes = await httpJson(baseUrl, '/api/spaces/unlink', {
        method: 'POST',
        token: goodLogin2.body.token,
      });
      assert.strictEqual(unlinkRes.status, 200);
      assert.strictEqual(unlinkRes.body.success, true);

      const afterUnlink = await httpJson(baseUrl, '/api/spaces/current', {
        token: flow3.token,
      });
      assert.strictEqual(afterUnlink.body.space, null);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));

    // Restaura database.json para não deixar registros artificiais da suíte de teste
    if (hadDbFile && originalDbBytes) {
      fs.writeFileSync(DB_FILE, originalDbBytes);
    } else if (!hadDbFile && fs.existsSync(DB_FILE)) {
      fs.unlinkSync(DB_FILE);
    }
  }

  console.log(`\n==================================================`);
  console.log(`RESULTADO FASE 1.1: ${passed}/${total} suítes passaram!`);
  console.log(`==================================================\n`);

  if (passed !== total) {
    process.exit(1);
  }
}

runSpaceInviteSecurityTests().catch((err) => {
  console.error('Erro fatal nos testes:', err);
  process.exit(1);
});
