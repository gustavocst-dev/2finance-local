/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Router, Request, Response, NextFunction, ErrorRequestHandler } from 'express';
import { randomBytes } from 'node:crypto';
import { db, isValidDateString, isValidMonth, SpaceEntity, type CategoryEntity, type UserEntity } from '../db.js';
import type { GoogleIdentity } from '../googleAuth.js';
import { authMiddleware, AuthenticatedRequest, readBearerToken } from '../auth.js';
import { getMarketRates } from '../marketRatesService.js';
import { processAssistantMessage, getIdempotentResponse, saveIdempotentResponse, confirmAssistantCorrection, cancelAssistantCorrection, clearAssistantCorrections } from '../assistantService.js';
import { clearConversationDraft, resetConversationState } from '../localFinancialInterpreter.js';
import { parseStatementWithGemini } from '../statementParserService.js';
import {
  loginByIdentifierLimiter,
  loginByIpLimiter,
  joinSpaceByUserLimiter,
  joinSpaceByIpLimiter,
  registerByIpLimiter,
  assistantChatByUserLimiter,
  statementParseByUserLimiter,
  InMemoryRateLimiter,
} from '../rateLimiter.js';

import { comparatorsRouter } from './comparators.js';
import { answerProjectQuestion } from '../projectAssistant.js';
import { projectsRouter } from './projects.js';
import { planningRouter } from './planning.js';
import { getSaoPauloDateString } from '../db.js';
export { getSaoPauloDateString };

export const apiRouter = Router();
apiRouter.use('/planning', planningRouter);
apiRouter.use('/projects', projectsRouter);
apiRouter.use('/comparators', comparatorsRouter);

function asyncRoute(handler: (req: AuthenticatedRequest, res: Response) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    void handler(req, res).catch(next);
  };
}

export const apiErrorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error?.type === 'entity.too.large') {
    res.status(413).json({ error: 'O conteúdo excede o tamanho máximo permitido.' });
  } else if (error instanceof SyntaxError || error instanceof URIError) {
    res.status(400).json({ error: 'Requisição inválida.' });
  } else {
    res.status(500).json({ error: 'Não foi possível concluir a operação.' });
  }
};

function consumeRateLimit(limiter: InMemoryRateLimiter, key: string, res: Response): boolean {
  const result = limiter.check(key);
  if (result.allowed) {
    limiter.recordAttempt(key);
    return true;
  }
  res.setHeader('Retry-After', String(result.retryAfterSeconds));
  res.status(429).json({ error: 'Muitas solicitações. Aguarde antes de tentar novamente.' });
  return false;
}

function isCents(value: unknown, min = 0): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= 100_000_000_000;
}

function isOptionalDate(value: unknown): boolean {
  return value === undefined || value === null || value === '' || isValidDateString(value);
}

function getClientIp(req: Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function serializeSpaceForUser(space: SpaceEntity, requesterUserId: string) {
  let partnerName: string | null = null;
  if (space.status === 'active') {
    const otherId = space.creatorId === requesterUserId ? space.partnerId : space.creatorId;
    if (otherId) {
      const otherUser = db.getUserById(otherId);
      if (otherUser) partnerName = otherUser.name;
    }
  }

  const canSeeInvite =
    space.status === 'pending' &&
    !space.partnerId &&
    !space.inviteCodeUsedAt &&
    space.creatorId === requesterUserId &&
    Boolean(space.inviteCode);

  const dto: {
    id: string;
    name: string;
    creatorId: string;
    partnerId: string | null;
    partnerName: string | null;
    status: SpaceEntity['status'];
    createdAt: string;
    inviteCode?: string;
    inviteExpiresAt?: string | null;
  } = {
    id: space.id,
    name: space.name,
    creatorId: space.creatorId,
    partnerId: space.partnerId ?? null,
    partnerName,
    status: space.status,
    createdAt: space.createdAt,
  };

  if (canSeeInvite) {
    dto.inviteCode = space.inviteCode;
    dto.inviteExpiresAt = space.inviteExpiresAt ?? null;
  }

  return dto;
}

// ==================== AUTH ROUTES ====================

function serializeUser(user: UserEntity) {
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    email: user.email,
    initialMonth: user.initialMonth,
    createdAt: user.createdAt,
    ...(user.googleSubject && { googleLinked: true }),
  };
}

apiRouter.use('/auth', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

apiRouter.post('/auth/google', (_req, res) => {
  const identity = res.locals.googleIdentity as GoogleIdentity | undefined;
  if (!identity) return res.sendStatus(401);
  const linked = db.getUserByGoogleSubject(identity.subject);
  if (linked) {
    return res.json({ token: db.createSession(linked.id), user: serializeUser(linked) });
  }
  if (db.getUserByEmail(identity.email)) {
    return res.status(409).json({
      error: 'Já existe uma conta com este e-mail. Entre com a sua senha e vincule o Google em Mais → Segurança e Sessão.',
    });
  }
  const { user, token } = db.createUser(identity.name, identity.email, randomBytes(32).toString('hex'),
    undefined, identity.subject);
  res.status(201).json({ token, user: serializeUser(user) });
});

apiRouter.post('/auth/google/link', authMiddleware, (req: AuthenticatedRequest, res) => {
  const identity = res.locals.googleIdentity as GoogleIdentity | undefined;
  if (!identity) return res.sendStatus(401);
  const user = req.user!;
  const { password } = req.body;
  if (typeof password !== 'string' || !password || password.length > 1024 ||
      !db.verifyPassword(password, user.passwordHash, user.salt)) {
    return res.status(401).json({ error: 'Informe a senha atual do 2finance para vincular o Google.' });
  }
  const emailOwner = db.getUserByEmail(identity.email);
  if ((emailOwner && emailOwner.id !== user.id) || !db.linkGoogleUser(user, identity.subject)) {
    return res.status(409).json({ error: 'Esta conta Google não pode ser vinculada a este perfil.' });
  }
  res.json({ user: serializeUser(user) });
});

apiRouter.post('/auth/register', (req, res) => {
  if (!consumeRateLimit(registerByIpLimiter, getClientIp(req), res)) return;
  const { name, email, password, username } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100 ||
      typeof email !== 'string' || email.trim().length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email.trim()) ||
      typeof password !== 'string' || password.length > 1024 ||
      (username !== undefined && (typeof username !== 'string' || username.length > 100))) {
    return res.status(400).json({ error: 'Nome, e-mail, usuário ou senha inválidos.' });
  }

  if (password.length < 6) {
    return res.status(400).json({ error: 'A senha deve ter pelo menos 6 caracteres (recomendado 15+ caracteres para maior segurança).' });
  }

  const existingEmail = db.getUserByEmail(email);
  if (existingEmail) {
    return res.status(409).json({ error: 'Já existe uma conta cadastrada com este e-mail.' });
  }

  if (username) {
    const existingUser = db.getUserByUsername(username);
    if (existingUser) {
      return res.status(409).json({ error: 'Este nome de usuário já está em uso.' });
    }
  }

  let registration: ReturnType<typeof db.createUser>;
  try {
    registration = db.createUser(name, email, password, username);
  } catch {
    return res.status(503).json({ error: 'Não foi possível concluir o cadastro. Tente novamente.' });
  }
  const { user, token } = registration;
  res.status(201).json({
    token,
    user: serializeUser(user),
  });
});

apiRouter.post('/auth/login', (req, res) => {
  const { email, password, emailOrUsername } = req.body || {};
  const identifier = emailOrUsername || email;

  if (typeof identifier !== 'string' || !identifier.trim() || identifier.length > 254 ||
      typeof password !== 'string' || !password || password.length > 1024) {
    return res.status(400).json({ error: 'E-mail/usuário e senha são obrigatórios.' });
  }

  const clientIp = getClientIp(req);
  const normId = identifier.trim().toLowerCase().replace(/^@/, '');

  const ipLimit = loginByIpLimiter.check(clientIp);
  const idLimit = loginByIdentifierLimiter.check(normId);
  if (!ipLimit.allowed || !idLimit.allowed) {
    const retryAfter = Math.max(ipLimit.retryAfterSeconds, idLimit.retryAfterSeconds);
    res.setHeader('Retry-After', String(retryAfter));
    return res.status(429).json({
      error: 'Muitas tentativas de login seguidas. Aguarde alguns minutos antes de tentar novamente.',
    });
  }

  const user = db.getUserByUsernameOrEmail(identifier);
  if (!user) {
    loginByIpLimiter.recordFailure(clientIp);
    loginByIdentifierLimiter.recordFailure(normId);
    return res.status(401).json({ error: 'Credenciais inválidas. Verifique seu usuário/e-mail e senha.' });
  }

  const valid = db.verifyPassword(password, user.passwordHash, user.salt);
  if (!valid) {
    loginByIpLimiter.recordFailure(clientIp);
    loginByIdentifierLimiter.recordFailure(normId);
    return res.status(401).json({ error: 'Credenciais inválidas. Verifique seu usuário/e-mail e senha.' });
  }

  loginByIdentifierLimiter.reset(normId);
  let token: string;
  try {
    token = db.createSession(user.id);
  } catch {
    return res.status(503).json({ error: 'Não foi possível iniciar a sessão. Tente novamente.' });
  }
  res.json({
    token,
    user: serializeUser(user),
  });
});

apiRouter.post('/auth/logout', (req, res) => {
  const token = readBearerToken(req.headers.authorization);
  if (token) {
    const user = db.getUserByToken(token);
    try {
      db.deleteSession(token);
    } catch {
      return res.status(503).json({ error: 'Não foi possível encerrar a sessão. Tente novamente.' });
    }
    if (user) {
      resetConversationState(user.id);
      clearAssistantCorrections(user.id);
    }
  }
  res.json({ success: true, message: 'Sessão encerrada com sucesso.' });
});

apiRouter.post('/auth/logout-all', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  try {
    db.revokeAllSessions(userId);
  } catch {
    return res.status(503).json({ error: 'Não foi possível revogar as sessões. Tente novamente.' });
  }
  resetConversationState(userId);
  clearAssistantCorrections(userId);
  res.json({ success: true, message: 'Todas as sessões foram revogadas com sucesso.' });
});

apiRouter.put('/auth/profile', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ error: 'Dados de perfil inválidos.' });
  }
  const { name, username, initialMonth } = req.body as Record<string, unknown>;
  if (name !== undefined && typeof name !== 'string') {
    return res.status(400).json({ error: 'Nome inválido.' });
  }
  if (username !== undefined && typeof username !== 'string') {
    return res.status(400).json({ error: 'Nome de usuário inválido.' });
  }
  if (initialMonth !== undefined && !isValidMonth(initialMonth)) {
    return res.status(400).json({ error: 'Mês inicial inválido.' });
  }

  const updated = db.updateUser(req.user!.id, {
    name: typeof name === 'string' ? name : undefined,
    username: typeof username === 'string' ? username : undefined,
    initialMonth: typeof initialMonth === 'string' ? initialMonth : undefined,
  });
  if (!updated) return res.status(404).json({ error: 'Usuário não encontrado.' });

  res.json({
    user: serializeUser(updated),
  });
});

apiRouter.get('/auth/me', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const space = db.getSpaceForUser(user.id);

  res.json({
    user: serializeUser(user),
    space: space ? serializeSpaceForUser(space, user.id) : null,
  });
});

// ==================== ESPAÇO DO CASAL (SHARED SPACE) ====================

apiRouter.get('/spaces/current', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const space = db.getSpaceForUser(req.user!.id);
  res.json({ space: space ? serializeSpaceForUser(space, req.user!.id) : null });
});

apiRouter.post('/spaces/create', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const rawName = req.body?.name;
  const spaceName = typeof rawName === 'string' && rawName.trim() ? rawName.trim().slice(0, 80) : 'Nosso Espaço';
  const space = db.createSpace(req.user!.id, spaceName);
  res.status(201).json({ space: serializeSpaceForUser(space, req.user!.id) });
});

apiRouter.post('/spaces/regenerate-invite', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const space = db.regenerateSpaceInvite(req.user!.id);
  if (!space) {
    return res.status(404).json({ error: 'Nenhum espaço pendente encontrado para gerar um novo convite.' });
  }
  res.json({
    space: serializeSpaceForUser(space, req.user!.id),
    message: 'Novo código de convite gerado com validade de 24 horas.',
  });
});

apiRouter.post('/spaces/join', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const clientIp = getClientIp(req);

  const userLimit = joinSpaceByUserLimiter.check(userId);
  const ipLimit = joinSpaceByIpLimiter.check(clientIp);
  if (!userLimit.allowed || !ipLimit.allowed) {
    const retryAfter = Math.max(userLimit.retryAfterSeconds, ipLimit.retryAfterSeconds);
    res.setHeader('Retry-After', String(retryAfter));
    return res.status(429).json({
      error: 'Muitas tentativas de entrada por convite. Aguarde alguns minutos antes de tentar novamente.',
    });
  }

  const { inviteCode } = req.body || {};
  if (!inviteCode || typeof inviteCode !== 'string' || !inviteCode.trim()) {
    return res.status(400).json({ error: 'Código de convite é obrigatório.' });
  }

  const result = db.joinSpaceByInviteCodeDetailed(userId, inviteCode);
  if (!result.success || !result.space) {
    joinSpaceByUserLimiter.recordFailure(userId);
    joinSpaceByIpLimiter.recordFailure(clientIp);
    return res.status(result.statusCode).json({ error: result.error });
  }

  joinSpaceByUserLimiter.reset(userId);
  res.json({
    space: serializeSpaceForUser(result.space, userId),
    message: 'Espaço do casal vinculado com sucesso!',
  });
});

apiRouter.post('/spaces/unlink', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const success = db.unlinkSpace(req.user!.id);
  res.json({ success, message: 'Vínculo do casal encerrado. Seus registros individuais continuam preservados.' });
});

// ==================== CONTAS FINANCEIRAS ====================

apiRouter.get('/accounts', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const accounts = db.getAccounts(req.user!.id);
  res.json({ accounts });
});

apiRouter.post('/accounts', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const { name, institution, type, initialBalanceCents, color, isDefault } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
    return res.status(400).json({ error: 'Nome da conta é obrigatório e deve ter até 100 caracteres.' });
  }
  const accType = type ?? 'checking';
  if (accType !== 'checking' && accType !== 'wallet' && accType !== 'savings' && accType !== 'investment') {
    return res.status(400).json({ error: 'Tipo de conta inválido.' });
  }
  const parsedBalance = initialBalanceCents === undefined ? 0 : initialBalanceCents;
  if (!isCents(parsedBalance, -100_000_000_000) ||
      (isDefault !== undefined && typeof isDefault !== 'boolean')) {
    return res.status(400).json({ error: 'Saldo inicial inválido.' });
  }

  const account = db.createAccount(req.user!.id, {
    name: name.trim(),
    institution: typeof institution === 'string' && institution.trim() ? institution.trim().slice(0, 100) : 'Banco',
    type: accType,
    initialBalanceCents: parsedBalance,
    color: typeof color === 'string' && color.trim() ? color.trim().slice(0, 30) : '#06B6D4',
    isDefault: Boolean(isDefault),
  });
  res.status(201).json({ account });
});

apiRouter.put('/accounts/:id', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const result = db.updateAccountDetailed(req.user!.id, req.params.id, req.body);
  if (!result.success || !result.data) {
    return res.status(result.statusCode).json({ error: result.error });
  }
  res.json({ account: result.data });
});

apiRouter.delete('/accounts/:id', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const success = db.deleteAccount(req.user!.id, req.params.id);
  if (!success) {
    return res.status(404).json({ success: false, error: 'Conta financeira não encontrada.' });
  }
  res.json({ success: true });
});

// ==================== CATEGORIAS ====================

apiRouter.get('/categories', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const categories = db.getCategories(req.user!.id);
  res.json({ categories });
});

apiRouter.post('/categories', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const { name, type, icon, color } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 60) {
    return res.status(400).json({ error: 'Nome da categoria é obrigatório e deve ter até 60 caracteres.' });
  }
  if (type !== 'income' && type !== 'expense') {
    return res.status(400).json({ error: 'Tipo de categoria inválido.' });
  }

  const category = db.createCategory(req.user!.id, {
    name: name.trim(),
    type,
    icon: typeof icon === 'string' && icon.trim() ? icon.trim().slice(0, 40) : 'Tag',
    color: typeof color === 'string' && color.trim() ? color.trim().slice(0, 30) : '#10B981',
  });
  res.status(201).json({ category });
});

apiRouter.delete('/categories/:id', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const success = db.deleteCategory(req.user!.id, req.params.id);
  if (!success) {
    return res.status(404).json({ success: false, error: 'Categoria não encontrada.' });
  }
  res.json({ success: true });
});

apiRouter.get('/categories/rules', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const rules = db.getCategoryRules(req.user!.id);
  res.json({ rules });
});

apiRouter.post('/categories/rules', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const { keyword, categoryId } = req.body || {};
  if (typeof keyword !== 'string' || !keyword.trim() || typeof categoryId !== 'string' || !categoryId.trim()) {
    return res.status(400).json({ error: 'Palavra-chave e categoria são obrigatórias.' });
  }
  const saved = db.saveCategoryRule(req.user!.id, keyword, categoryId);
  if (!saved) {
    return res.status(403).json({ error: 'Categoria inválida ou sem permissão.' });
  }
  res.json({ success: true });
});

// ==================== LANÇAMENTOS (TRANSACTIONS) ====================

apiRouter.get('/transactions', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const { month, viewMode } = req.query;
  if (month !== undefined && !isValidMonth(month)) {
    return res.status(400).json({ error: 'Mês inválido.' });
  }
  const user = req.user!;
  const space = db.getSpaceForUser(user.id);
  const spaceId = space?.status === 'active' ? space.id : null;
  const safeViewMode: 'me' | 'shared' = viewMode === 'shared' ? 'shared' : 'me';

  const transactions = db.getTransactions(
    user.id,
    typeof month === 'string' ? month : undefined,
    spaceId,
    safeViewMode
  );

  const categories = db.getCategories(user.id);
  const accounts = db.getAccounts(user.id);

  // Enriquecer dados com nomes
  const enriched = transactions.map((t) => {
    const cat = categories.find((c) => c.id === t.categoryId);
    const acc = accounts.find((a) => a.id === t.accountId);
    const targetAcc = t.targetAccountId ? accounts.find((a) => a.id === t.targetAccountId) : null;
    return {
      ...t,
      categoryName: cat?.name || 'Geral',
      categoryColor: cat?.color || '#64748B',
      accountName: acc?.name || 'Conta',
      targetAccountName: targetAcc?.name,
    };
  });

  res.json({ transactions: enriched });
});

apiRouter.post('/transactions', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const space = db.getSpaceForUser(user.id);
  const spaceId = space?.status === 'active' ? space.id : null;

  const {
    description,
    amountCents,
    type,
    categoryId,
    accountId,
    targetAccountId,
    dueDate,
    paymentDate,
    status,
    visibility,
    paidByUserId,
    splitType,
    splitUserPercent,
    notes,
  } = req.body || {};

  if (typeof description !== 'string' || !description.trim() || !amountCents || !type || !dueDate) {
    return res.status(400).json({ error: 'Campos obrigatórios ausentes.' });
  }

  if (!isCents(amountCents, 1)) {
    return res.status(400).json({ error: 'Valor do lançamento inválido.' });
  }

  if (type !== 'income' && type !== 'expense' && type !== 'transfer') {
    return res.status(400).json({ error: 'Tipo de lançamento inválido.' });
  }

  if (!isValidDateString(dueDate) || !isOptionalDate(paymentDate)) {
    return res.status(400).json({ error: 'Data de vencimento ou pagamento inválida.' });
  }

  const txStatus = status || 'pending';
  if (txStatus !== 'pending' && txStatus !== 'paid' && txStatus !== 'received') {
    return res.status(400).json({ error: 'Status inválido.' });
  }

  const txVisibility = visibility || 'personal';
  if (txVisibility !== 'personal' && txVisibility !== 'shared') {
    return res.status(400).json({ error: 'Visibilidade inválida.' });
  }
  if (txVisibility === 'shared' && !spaceId) {
    return res.status(400).json({ error: 'Você não participa de um espaço compartilhado ativo.' });
  }

  const userAccounts = db.getAccounts(user.id);
  const userCategories = db.getCategories(user.id);

  if (accountId && (typeof accountId !== 'string' || !userAccounts.some((a) => a.id === accountId))) {
    return res.status(403).json({ error: 'Conta financeira inválida ou sem permissão.' });
  }
  if (
    targetAccountId &&
    (typeof targetAccountId !== 'string' || !userAccounts.some((a) => a.id === targetAccountId))
  ) {
    return res.status(403).json({ error: 'Conta de destino inválida ou sem permissão.' });
  }
  if (categoryId && (typeof categoryId !== 'string' || !userCategories.some((c) => c.id === categoryId))) {
    return res.status(403).json({ error: 'Categoria inválida ou sem permissão.' });
  }

  const resolvedPaidBy = paidByUserId || user.id;
  if (txVisibility === 'personal') {
    if (resolvedPaidBy !== user.id) {
      return res.status(403).json({ error: 'Pagador inválido para lançamento pessoal.' });
    }
  } else if (space) {
    if (resolvedPaidBy !== space.creatorId && resolvedPaidBy !== space.partnerId) {
      return res.status(403).json({ error: 'Pagador não pertence ao espaço compartilhado.' });
    }
  }

  const result = db.createTransactionDetailed(user.id, {
    description: description.trim().slice(0, 200),
    amountCents,
    type,
    categoryId: typeof categoryId === 'string' ? categoryId : '',
    accountId: typeof accountId === 'string' ? accountId : '',
    targetAccountId: typeof targetAccountId === 'string' && targetAccountId ? targetAccountId : null,
    dueDate,
    paymentDate: isValidDateString(paymentDate) ? paymentDate : null,
    status: txStatus,
    visibility: txVisibility,
    spaceId: txVisibility === 'shared' ? spaceId : null,
    paidByUserId: resolvedPaidBy,
    splitType: splitType === 'custom' ? 'custom' : 'equal',
    splitUserPercent:
      typeof splitUserPercent === 'number' && Number.isFinite(splitUserPercent) && splitUserPercent >= 0 && splitUserPercent <= 100
        ? splitUserPercent
        : 50,
    notes: typeof notes === 'string' && notes.trim() ? notes.trim().slice(0, 500) : undefined,
  });

  if (!result.success || !result.data) {
    return res.status(result.statusCode).json({ error: result.error });
  }

  res.status(201).json({ transaction: result.data });
});

apiRouter.post('/transactions/installments', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const space = db.getSpaceForUser(user.id);
  const spaceId = space?.status === 'active' ? space.id : null;

  const {
    description,
    amountCents,
    totalAmountCents,
    type,
    categoryId,
    accountId,
    dueDate,
    paymentDate,
    status,
    visibility,
    paidByUserId,
    splitType,
    splitUserPercent,
    totalInstallments,
  } = req.body || {};

  if (typeof description !== 'string' || !description.trim() ||
      !isValidDateString(dueDate) || !isOptionalDate(paymentDate)) {
    return res.status(400).json({ error: 'Dados obrigatórios inválidos para parcelamento.' });
  }

  const installments = totalInstallments === undefined ? 2 : totalInstallments;
  if (!Number.isInteger(installments) || installments < 2 || installments > 60) {
    return res.status(400).json({ error: 'Número de parcelas inválido (2 a 60).' });
  }

  const parsedTotal = totalAmountCents ?? undefined;
  if (parsedTotal !== undefined && !isCents(parsedTotal, installments)) {
    return res.status(400).json({ error: 'Valor total do parcelamento inválido.' });
  }
  if (!isCents(amountCents, 1)) {
    return res.status(400).json({ error: 'Valor da parcela inválido.' });
  }

  const txType = type || 'expense';
  if (txType !== 'income' && txType !== 'expense' && txType !== 'transfer') {
    return res.status(400).json({ error: 'Tipo de lançamento inválido.' });
  }

  const txStatus = status || 'pending';
  if (txStatus !== 'pending' && txStatus !== 'paid' && txStatus !== 'received') {
    return res.status(400).json({ error: 'Status inválido.' });
  }

  const txVisibility = visibility || 'personal';
  if (txVisibility !== 'personal' && txVisibility !== 'shared') {
    return res.status(400).json({ error: 'Visibilidade inválida.' });
  }
  if (txVisibility === 'shared' && !spaceId) {
    return res.status(400).json({ error: 'Você não participa de um espaço compartilhado ativo.' });
  }

  const userAccounts = db.getAccounts(user.id);
  const userCategories = db.getCategories(user.id);

  if (accountId && (typeof accountId !== 'string' || !userAccounts.some((a) => a.id === accountId))) {
    return res.status(403).json({ error: 'Conta financeira inválida ou sem permissão.' });
  }
  if (categoryId && (typeof categoryId !== 'string' || !userCategories.some((c) => c.id === categoryId))) {
    return res.status(403).json({ error: 'Categoria inválida ou sem permissão.' });
  }

  const resolvedPaidBy = paidByUserId || user.id;
  if (txVisibility === 'personal') {
    if (resolvedPaidBy !== user.id) {
      return res.status(403).json({ error: 'Pagador inválido para lançamento pessoal.' });
    }
  } else if (space) {
    if (resolvedPaidBy !== space.creatorId && resolvedPaidBy !== space.partnerId) {
      return res.status(403).json({ error: 'Pagador não pertence ao espaço compartilhado.' });
    }
  }

  const result = db.createInstallmentsDetailed(
    user.id,
    {
      description: description.trim().slice(0, 200),
      amountCents,
      totalAmountCents: parsedTotal,
      type: txType,
      categoryId: typeof categoryId === 'string' ? categoryId : '',
      accountId: typeof accountId === 'string' ? accountId : '',
      dueDate,
      paymentDate: isValidDateString(paymentDate) ? paymentDate : null,
      status: txStatus,
      visibility: txVisibility,
      spaceId: txVisibility === 'shared' ? spaceId : null,
      paidByUserId: resolvedPaidBy,
      splitType: splitType === 'custom' ? 'custom' : 'equal',
      splitUserPercent:
        typeof splitUserPercent === 'number' && Number.isFinite(splitUserPercent) && splitUserPercent >= 0 && splitUserPercent <= 100
          ? splitUserPercent
          : 50,
    },
    installments
  );

  if (!result.success || !result.data) {
    return res.status(result.statusCode).json({ error: result.error });
  }

  res.status(201).json({ transactions: result.data });
});

apiRouter.put('/transactions/:id', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ error: 'Payload de atualização inválido.' });
  }

  const { applyToFutureRecurrences, ...data } = req.body as Record<string, unknown>;
  if (applyToFutureRecurrences !== undefined && typeof applyToFutureRecurrences !== 'boolean') {
    return res.status(400).json({ error: 'Parâmetro applyToFutureRecurrences inválido.' });
  }

  const result = db.updateTransactionDetailed(
    req.user!.id,
    req.params.id,
    data,
    Boolean(applyToFutureRecurrences)
  );
  if (!result.success || !result.data) {
    return res.status(result.statusCode).json({ error: result.error });
  }
  res.json({ transaction: result.data });
});

apiRouter.put('/transactions/:id/toggle-paid', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const tx = db.getTransactionById(req.params.id);
  if (!tx || !db.canAccessTransaction(req.user!.id, tx)) {
    return res.status(404).json({ error: 'Lançamento não encontrado.' });
  }

  const isCurrentlyPaid = tx.status === 'paid' || tx.status === 'received';
  const newStatus = isCurrentlyPaid ? 'pending' : tx.type === 'income' ? 'received' : 'paid';
  const paymentDate = !isCurrentlyPaid ? getSaoPauloDateString() : null;

  const result = db.updateTransactionDetailed(req.user!.id, req.params.id, {
    status: newStatus,
    paymentDate,
  });
  if (!result.success || !result.data) {
    return res.status(result.statusCode).json({ error: result.error });
  }

  res.json({ transaction: result.data });
});

apiRouter.delete('/transactions/:id', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const { deleteFuture } = req.query;
  if (deleteFuture !== undefined && deleteFuture !== 'true' && deleteFuture !== 'false') {
    return res.status(400).json({ success: false, error: 'Parâmetro deleteFuture inválido.' });
  }
  const result = db.deleteTransactionDetailed(req.user!.id, req.params.id, deleteFuture === 'true');
  if (!result.success) {
    return res.status(result.statusCode).json({ success: false, error: result.error });
  }
  res.json({ success: true, deletedCount: result.data?.deletedCount ?? 1 });
});

// ==================== CAIXINHAS E RESERVAS ====================

apiRouter.get('/caixinhas', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const { viewMode } = req.query;
  const user = req.user!;
  const space = db.getSpaceForUser(user.id);
  const spaceId = space?.status === 'active' ? space.id : null;
  const safeViewMode: 'me' | 'shared' = viewMode === 'shared' ? 'shared' : 'me';

  const caixinhas = db.getCaixinhas(user.id, spaceId, safeViewMode);
  res.json({ caixinhas });
});

apiRouter.post('/caixinhas', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const space = db.getSpaceForUser(user.id);
  const spaceId = space?.status === 'active' ? space.id : null;

  const { name, institution, currentBalanceCents, targetAmountCents, yieldRule, cdiPercentage, fixedAnnualRate, visibility, notes } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
    return res.status(400).json({ error: 'Nome da caixinha é obrigatório.' });
  }

  const cxVisibility = visibility || 'personal';
  if (cxVisibility !== 'personal' && cxVisibility !== 'shared') {
    return res.status(400).json({ error: 'Visibilidade inválida.' });
  }
  if (cxVisibility === 'shared' && !spaceId) {
    return res.status(400).json({ error: 'Você não participa de um espaço compartilhado ativo.' });
  }

  const cxBalance = currentBalanceCents === undefined ? 0 : currentBalanceCents;
  if (!isCents(cxBalance)) {
    return res.status(400).json({ error: 'Saldo da caixinha inválido.' });
  }

  const cxYield = yieldRule || 'cdi';
  if (cxYield !== 'cdi' && cxYield !== 'fixed') {
    return res.status(400).json({ error: 'Regra de rendimento inválida.' });
  }

  const parsedCdi = cdiPercentage === undefined ? 100 : cdiPercentage;
  if (typeof parsedCdi !== 'number' || !Number.isFinite(parsedCdi) || parsedCdi < 0 || parsedCdi > 1000) {
    return res.status(400).json({ error: 'Percentual do CDI inválido.' });
  }

  const parsedTarget = targetAmountCents ?? undefined;
  if (parsedTarget !== undefined && !isCents(parsedTarget)) {
    return res.status(400).json({ error: 'Meta da caixinha inválida.' });
  }
  if (fixedAnnualRate != null && (typeof fixedAnnualRate !== 'number' ||
      !Number.isFinite(fixedAnnualRate) || fixedAnnualRate < 0 || fixedAnnualRate > 1000)) {
    return res.status(400).json({ error: 'Taxa anual fixa inválida.' });
  }

  const caixinha = db.createCaixinha(user.id, {
    name: name.trim(),
    institution: typeof institution === 'string' && institution.trim() ? institution.trim().slice(0, 100) : 'Nubank',
    currentBalanceCents: cxBalance,
    targetAmountCents: parsedTarget && parsedTarget > 0 ? parsedTarget : undefined,
    lastUpdateDate: new Date().toISOString().split('T')[0],
    yieldRule: cxYield,
    cdiPercentage: parsedCdi,
    fixedAnnualRate: fixedAnnualRate ?? undefined,
    visibility: cxVisibility,
    spaceId: cxVisibility === 'shared' ? spaceId : null,
    notes: typeof notes === 'string' && notes.trim() ? notes.trim().slice(0, 500) : undefined,
  });

  res.status(201).json({ caixinha });
});

apiRouter.put('/caixinhas/:id', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const result = db.updateCaixinhaDetailed(req.user!.id, req.params.id, req.body);
  if (!result.success || !result.data) {
    return res.status(result.statusCode).json({ error: result.error });
  }
  res.json({ caixinha: result.data });
});

apiRouter.post('/caixinhas/:id/action', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const { action, amountCents, accountId } = req.body || {};
  const caixinha = db.getCaixinhaById(req.params.id);
  if (!caixinha || !db.canAccessCaixinha(req.user!.id, caixinha)) {
    return res.status(404).json({ error: 'Caixinha não encontrada.' });
  }

  if (action !== 'deposit' && action !== 'withdraw') {
    return res.status(400).json({ error: 'Ação inválida.' });
  }

  if (!isCents(amountCents, 1)) {
    return res.status(400).json({ error: 'Valor inválido.' });
  }
  const delta = amountCents;
  if (action === 'withdraw' && delta > caixinha.currentBalanceCents) {
    return res.status(400).json({ error: 'O resgate excede o saldo da caixinha.' });
  }

  if (accountId !== undefined && accountId !== null && accountId !== '') {
    const userAccounts = db.getAccounts(req.user!.id);
    if (typeof accountId !== 'string' || !userAccounts.some((a) => a.id === accountId)) {
      return res.status(403).json({ error: 'Conta financeira inválida ou sem permissão.' });
    }
  }

  const newBalance =
    action === 'deposit'
      ? caixinha.currentBalanceCents + delta
      : caixinha.currentBalanceCents - delta;

  const todayStr = getSaoPauloDateString();
  const updateRes = db.writeAtomically(() => {
    const result = db.updateCaixinhaDetailed(
      req.user!.id,
      caixinha.id,
      { currentBalanceCents: newBalance, lastUpdateDate: todayStr },
      { allowInternalLastUpdateDate: true }
    );
    if (result.success && accountId) {
      db.createTransaction(req.user!.id, {
        description: action === 'deposit' ? `Aporte: ${caixinha.name}` : `Resgate: ${caixinha.name}`,
        amountCents: delta,
        type: 'transfer',
        categoryId: '',
        accountId,
        dueDate: todayStr,
        paymentDate: todayStr,
        status: 'paid',
        visibility: caixinha.visibility,
        spaceId: caixinha.visibility === 'shared' ? caixinha.spaceId ?? null : null,
        paidByUserId: req.user!.id,
        notes: 'Transferência entre conta financeira e caixinha (não conta como consumo)',
      });
    }
    return result;
  });

  if (!updateRes.success) {
    return res.status(updateRes.statusCode).json({ error: updateRes.error });
  }

  res.json({ success: true, newBalanceCents: newBalance });
});

apiRouter.delete('/caixinhas/:id', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const success = db.deleteCaixinha(req.user!.id, req.params.id);
  if (!success) {
    return res.status(404).json({ success: false, error: 'Caixinha não encontrada.' });
  }
  res.json({ success: true });
});

// ==================== ORÇAMENTOS (BUDGETS) ====================

apiRouter.get('/budgets', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const { month, viewMode } = req.query;
  if (month !== undefined && !isValidMonth(month)) {
    return res.status(400).json({ error: 'Mês inválido.' });
  }
  const user = req.user!;
  const space = db.getSpaceForUser(user.id);
  const spaceId = space?.status === 'active' ? space.id : null;
  const safeViewMode: 'me' | 'shared' = viewMode === 'shared' ? 'shared' : 'me';

  const budgets = db.getBudgets(user.id, typeof month === 'string' ? month : '', spaceId, safeViewMode);
  res.json({ budgets });
});

apiRouter.post('/budgets', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const { month, categoryId, plannedAmountCents } = req.body || {};
  if (!isValidMonth(month) || typeof categoryId !== 'string' || !categoryId.trim()) {
    return res.status(400).json({ error: 'Mês (YYYY-MM) e categoria são obrigatórios.' });
  }

  const parsedAmount = plannedAmountCents === undefined ? 0 : plannedAmountCents;
  if (!isCents(parsedAmount)) {
    return res.status(400).json({ error: 'Valor planejado do orçamento inválido.' });
  }

  const result = db.setBudgetDetailed(
    req.user!.id,
    month,
    categoryId,
    parsedAmount
  );
  if (!result.success || !result.data) {
    return res.status(result.statusCode).json({ error: result.error });
  }
  res.json({ budget: result.data });
});

apiRouter.post('/budgets/copy-previous', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const { currentMonth, previousMonth } = req.body || {};
  if (!isValidMonth(currentMonth) || !isValidMonth(previousMonth)) {
    return res.status(400).json({ error: 'Mês atual e mês anterior inválidos.' });
  }

  const copied = db.copyBudgetFromPreviousMonth(req.user!.id, currentMonth, previousMonth);
  res.json({ success: true, copiedCount: copied });
});

// ==================== RESUMO CONSOLIDADO (DASHBOARD & BALANÇO) ====================

apiRouter.get('/summary', authMiddleware, asyncRoute(async (req, res) => {
  const { month, viewMode } = req.query;
  if (month !== undefined && !isValidMonth(month)) {
    return res.status(400).json({ error: 'Mês inválido.' });
  }
  const user = req.user!;
  const space = db.getSpaceForUser(user.id);
  const spaceId = space?.status === 'active' ? space.id : null;
  const isShared = viewMode === 'shared';

  const todayStr = getSaoPauloDateString();
  const selectedMonth = month || todayStr.substring(0, 7);

  const transactions = db.getTransactions(user.id, selectedMonth, spaceId, isShared ? 'shared' : 'me');
  const allUserTransactions = db.getTransactions(user.id, undefined, spaceId, 'me');
  const accounts = db.getAccounts(user.id);
  const categories = db.getCategories(user.id);
  const caixinhas = db.getCaixinhas(user.id, spaceId, isShared ? 'shared' : 'me');
  const budgets = db.getBudgets(user.id, selectedMonth, spaceId, isShared ? 'shared' : 'me');
  const marketRates = await getMarketRates();

  // 1. Resultado do mês: Receitas recebidas - Despesas pagas (exclui transferências!)
  let totalIncomeReceivedCents = 0;
  let totalExpensePaidCents = 0;
  let totalIncomePendingCents = 0;
  let totalExpensePendingCents = 0;
  let totalExpenseOverdueCents = 0;
  let pendingBillsCount = 0;
  let overdueBillsCount = 0;

  for (const t of transactions) {
    if (t.type === 'transfer') continue; // Transferências e aportes em caixinha não contam como consumo!

    if (t.type === 'income') {
      if (t.status === 'received' || t.status === 'paid') {
        totalIncomeReceivedCents += t.amountCents;
      } else {
        totalIncomePendingCents += t.amountCents;
      }
    } else if (t.type === 'expense') {
      if (t.status === 'paid') {
        totalExpensePaidCents += t.amountCents;
      } else {
        totalExpensePendingCents += t.amountCents;
        pendingBillsCount++;
        if (t.dueDate < todayStr) {
          totalExpenseOverdueCents += t.amountCents;
          overdueBillsCount++;
        }
      }
    }
  }

  // "Sobrou no mês"
  const netResultCents = totalIncomeReceivedCents - totalExpensePaidCents;
  // Previsão ao final do mês
  const forecastBalanceCents =
    netResultCents + (totalIncomePendingCents - totalExpensePendingCents);

  // 2. Saldo atual das contas financeiras (saldo inicial + movimentações pagas/recebidas até agora)
  let accountsBalanceTotalCents = 0;
  for (const acc of accounts) {
    let balance = acc.initialBalanceCents;
    const accTxs = allUserTransactions.filter(
      (t) => (t.status === 'paid' || t.status === 'received') && (t.accountId === acc.id || t.targetAccountId === acc.id)
    );
    for (const t of accTxs) {
      if (t.type === 'income' && t.accountId === acc.id) {
        balance += t.amountCents;
      } else if (t.type === 'expense' && t.accountId === acc.id) {
        balance -= t.amountCents;
      } else if (t.type === 'transfer') {
        if (t.accountId === acc.id) balance -= t.amountCents;
        if (t.targetAccountId === acc.id) balance += t.amountCents;
      }
    }
    accountsBalanceTotalCents += balance;
  }

  // 3. Dinheiro guardado nas caixinhas
  const caixinhasTotalCents = caixinhas.reduce((s, c) => s + c.currentBalanceCents, 0);

  // 4. Orçamento vs Realizado por Categoria
  const budgetComparison = categories
    .filter((c) => c.type === 'expense')
    .map((cat) => {
      const budget = budgets.find((b) => b.categoryId === cat.id);
      const planned = budget ? budget.plannedAmountCents : 0;

      const catTxs = transactions.filter((t) => t.categoryId === cat.id && t.type === 'expense');
      const realized = catTxs
        .filter((t) => t.status === 'paid')
        .reduce((s, t) => s + t.amountCents, 0);
      const pending = catTxs
        .filter((t) => t.status === 'pending')
        .reduce((s, t) => s + t.amountCents, 0);

      const diff = planned - realized;
      const pct = planned > 0 ? Math.round((realized / planned) * 100) : 0;

      return {
        categoryId: cat.id,
        categoryName: cat.name,
        categoryType: cat.type,
        categoryColor: cat.color,
        categoryIcon: cat.icon,
        plannedAmountCents: planned,
        realizedAmountCents: realized,
        pendingAmountCents: pending,
        differenceCents: diff,
        percentageUsed: pct,
      };
    })
    .filter((b) => b.plannedAmountCents > 0 || b.realizedAmountCents > 0);

  // 5. Acerto do Casal (quando em espaço compartilhado)
  let coupleBalance = null;
  if (space && space.status === 'active') {
    const partnerId = space.creatorId === user.id ? space.partnerId : space.creatorId;
    const partner = partnerId ? db.getUserById(partnerId) : null;

    // Consulta todas as despesas compartilhadas do mês no espaço ativo do casal
    const allSharedInMonth = db.getTransactions(user.id, selectedMonth, space.id, 'shared');
    const sharedExpenses = allSharedInMonth.filter(
      (t) => t.type === 'expense' && t.status === 'paid'
    );

    let userPaid = 0;
    let partnerPaid = 0;
    let userEqualPaid = 0;
    let partnerEqualPaid = 0;
    let userCustomShare = 0;

    for (const expense of sharedExpenses) {
      const paidByUser = (expense.paidByUserId ?? expense.userId) === user.id;
      if (paidByUser) {
        userPaid += expense.amountCents;
      } else {
        partnerPaid += expense.amountCents;
      }
      if (expense.splitType === 'custom' && expense.splitUserPercent != null) {
        const authorShare = Math.round(expense.amountCents * expense.splitUserPercent / 100);
        userCustomShare += expense.userId === user.id ? authorShare : expense.amountCents - authorShare;
      } else if (paidByUser) {
        userEqualPaid += expense.amountCents;
      } else {
        partnerEqualPaid += expense.amountCents;
      }
    }

    const totalShared = userPaid + partnerPaid;
    const equalHalf = (userEqualPaid + partnerEqualPaid) / 2;
    // Mantém o centavo ímpar com quem adiantou mais nas despesas divididas igualmente.
    const userEqualShare = userEqualPaid >= partnerEqualPaid ? Math.ceil(equalHalf) : Math.floor(equalHalf);
    const userShare = userCustomShare + userEqualShare;
    const userBalance = userPaid - userShare;
    const transferAmountCents = Math.abs(userBalance);
    let debtorName: string | null = null;
    let creditorName: string | null = null;
    let debtorUserId: string | null = null;
    let settlementText = 'Despesas compartilhadas equilibradas no mês.';

    if (userBalance !== 0) {
      const partnerName = partner?.name || 'Parceiro(a)';
      debtorName = userBalance > 0 ? partnerName : user.name;
      creditorName = userBalance > 0 ? user.name : partnerName;
      debtorUserId = userBalance > 0 ? partnerId ?? null : user.id;
      settlementText = `${debtorName} deve transferir R$ ${(transferAmountCents / 100).toFixed(2)} para ${creditorName}`;
    }

    coupleBalance = {
      totalSharedExpenseCents: totalShared,
      user1PaidCents: userPaid,
      user2PaidCents: partnerPaid,
      user1ShareCents: userShare,
      user2ShareCents: totalShared - userShare,
      differenceCents: Math.abs(userPaid - partnerPaid),
      debtorUserId,
      debtorName,
      creditorName,
      transferAmountCents,
      settlementText,
    };
  }

  res.json({
    summary: {
      month: selectedMonth,
      totalIncomeReceivedCents,
      totalExpensePaidCents,
      netResultCents,
      totalIncomePendingCents,
      totalExpensePendingCents,
      totalExpenseOverdueCents,
      pendingBillsCount,
      overdueBillsCount,
      forecastBalanceCents,
      accountsBalanceTotalCents,
      caixinhasTotalCents,
    },
    budgetComparison,
    coupleBalance,
    marketRates,
  });
}));

apiRouter.get('/rates', asyncRoute(async (_req, res) => {
  const rates = await getMarketRates();
  res.json(rates);
}));

// ==================== ASSISTENTE INTELIGENTE COM IA ====================

apiRouter.post('/assistant/chat', authMiddleware, asyncRoute(async (req, res) => {
  const { message, selectedMonth, viewMode, recentHistory, draftContext, requestId, projectId } = req.body || {};
  if (typeof message !== 'string' || !message.trim() || message.length > 8_000) {
    return res.status(400).json({ error: 'A mensagem deve ter entre 1 e 8.000 caracteres.' });
  }
  if (!consumeRateLimit(assistantChatByUserLimiter, req.user!.id, res)) return;

  const todayStr = getSaoPauloDateString();
  const month =
    isValidMonth(selectedMonth)
      ? selectedMonth
      : todayStr.substring(0, 7);
  const safeViewMode: 'me' | 'shared' = viewMode === 'shared' ? 'shared' : 'me';
  const safeHistory = Array.isArray(recentHistory)
    ? recentHistory.slice(-4).flatMap(item =>
      item && (item.sender === 'user' || item.sender === 'assistant') && typeof item.text === 'string'
        ? [{ sender: item.sender, text: item.text.slice(0, 2_000) }]
        : [])
    : [];
  const safeDraft = draftContext && typeof draftContext === 'object' && !Array.isArray(draftContext)
    ? {
        description: typeof draftContext.description === 'string' ? draftContext.description.slice(0, 200) : undefined,
        amountCents: isCents(draftContext.amountCents) ? draftContext.amountCents : undefined,
        dueDate: isValidDateString(draftContext.dueDate) ? draftContext.dueDate : undefined,
        type: ['expense', 'income', 'transfer'].includes(draftContext.type) ? draftContext.type : undefined,
      }
    : undefined;

  const projectReply = answerProjectQuestion(req.user!.id, message, todayStr, safeViewMode === 'shared',
    typeof projectId === 'string' && projectId.length <= 80 ? projectId : undefined,
    safeHistory.slice().reverse().find(item => item.sender === 'user')?.text);
  if (projectReply) return res.json(projectReply);

  const reply = await processAssistantMessage(
    req.user!,
    message,
    month,
    todayStr,
    safeViewMode,
    safeHistory,
    safeDraft,
    typeof requestId === 'string' ? requestId.slice(0, 128) : undefined
  );

  res.json(reply);
}));

apiRouter.post('/assistant/confirm-draft', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const { draft, requestId } = req.body || {};
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
    return res.status(400).json({ error: 'Dados do rascunho inválidos para confirmação.' });
  }
  const user = req.user!;
  const safeRequestId = typeof requestId === 'string' ? requestId.slice(0, 128) : undefined;
  if (draft.correctionId !== undefined) {
    if (typeof draft.correctionId !== 'string' || !/^[a-f0-9-]{36}$/i.test(draft.correctionId)) {
      return res.status(400).json({ error: 'Identificador de correção inválido.' });
    }
    const scope = `correction:${draft.correctionId}`;
    const cached = getIdempotentResponse(user.id, safeRequestId, scope);
    if (cached) return res.json(cached);
    const result = confirmAssistantCorrection(user.id, draft.correctionId);
    if (!result.success || !result.data) return res.status(result.statusCode).json({ error: result.error });
    const reply = {
      message: 'Correção confirmada. O lançamento foi atualizado.',
      actionTaken: 'corrected_transaction',
      status: 'success',
      createdTransaction: result.data,
    } as const;
    saveIdempotentResponse(user.id, safeRequestId, reply, scope);
    return res.json(reply);
  }

  const description = typeof draft.description === 'string' ? draft.description.trim().slice(0, 200) : '';
  const amountCents = draft.amountCents;
  if (!description || !isCents(amountCents, 1)) {
    return res.status(400).json({ error: 'Dados do rascunho inválidos para confirmação.' });
  }

  if (draft.type !== 'income' && draft.type !== 'expense' && draft.type !== 'transfer') {
    return res.status(400).json({ error: 'Tipo de lançamento inválido.' });
  }

  if (!isValidDateString(draft.dueDate)) {
    return res.status(400).json({ error: 'Data de vencimento inválida.' });
  }

  const draftStatus = draft.status || 'pending';
  if (draftStatus !== 'pending' && draftStatus !== 'paid' && draftStatus !== 'received') {
    return res.status(400).json({ error: 'Status do rascunho inválido.' });
  }

  const space = db.getSpaceForUser(user.id);
  const spaceId = space?.status === 'active' ? space.id : null;
  const isShared = draft.visibility === 'shared';
  if (draft.visibility !== undefined && draft.visibility !== 'personal' && !isShared) {
    return res.status(400).json({ error: 'Visibilidade inválida.' });
  }
  if (isShared && !spaceId) {
    return res.status(400).json({ error: 'Você não participa de um espaço compartilhado ativo.' });
  }
  if (isShared && draft.spaceId !== undefined && draft.spaceId !== spaceId) {
    return res.status(409).json({ error: 'O espaço do rascunho mudou. Prepare o lançamento novamente.' });
  }

  const userAccounts = db.getAccounts(user.id);
  const userCategories = db.getCategories(user.id);

  let verifiedAccount = undefined;
  if (draft.accountId !== undefined && draft.accountId !== null && draft.accountId !== '') {
    if (typeof draft.accountId !== 'string') {
      return res.status(403).json({ error: 'Conta financeira inválida ou sem permissão.' });
    }
    verifiedAccount = userAccounts.find((a) => a.id === draft.accountId);
    if (!verifiedAccount) {
      return res.status(403).json({ error: 'Conta financeira inválida ou sem permissão.' });
    }
  }

  let verifiedCategory = undefined;
  if (draft.categoryId !== undefined && draft.categoryId !== null && draft.categoryId !== '') {
    if (typeof draft.categoryId !== 'string') {
      return res.status(403).json({ error: 'Categoria inválida ou sem permissão.' });
    }
    verifiedCategory = userCategories.find((c) => c.id === draft.categoryId);
    if (!verifiedCategory) {
      return res.status(403).json({ error: 'Categoria inválida ou sem permissão.' });
    }
  }

  // Idempotência estrita por usuário e requestId
  if (safeRequestId) {
    const cached = getIdempotentResponse(user.id, safeRequestId, 'draft');
    if (cached) {
      return res.json(cached);
    }
  }

  const created = db.writeAtomically(() => {
    const transaction = db.createTransaction(user.id, {
      description,
      amountCents,
      type: draft.type,
      categoryId: verifiedCategory?.id || '',
      accountId: verifiedAccount?.id || '',
      dueDate: draft.dueDate,
      paymentDate: draftStatus === 'paid' || draftStatus === 'received' ? draft.dueDate : null,
      status: draftStatus,
      visibility: isShared ? 'shared' : 'personal',
      spaceId: isShared ? spaceId : null,
      paidByUserId: user.id,
    });
    if (verifiedCategory) db.saveCategoryRule(user.id, description, verifiedCategory.id);
    return transaction;
  });

  clearConversationDraft(user.id, isShared ? 'shared' : 'me');

  const valorFormatado = (amountCents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });

  const reply = {
    message: `✅ Lançamento registrado com sucesso!\n\n**${created.description}** (${valorFormatado}) em ${created.dueDate}.`,
    actionTaken: 'registered_transaction',
    status: 'success',
    createdTransaction: {
      ...created,
      categoryName: verifiedCategory?.name || 'Geral',
      accountName: verifiedAccount?.name || 'Conta Corrente Principal',
    },
    suggestedAction: 'undo',
  };

  if (safeRequestId) {
    saveIdempotentResponse(user.id, safeRequestId, reply as any, 'draft');
  }

  res.json(reply);
});

apiRouter.post('/assistant/cancel-draft', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const { viewMode, correctionId } = req.body || {};
  if (typeof correctionId === 'string') {
    cancelAssistantCorrection(req.user!.id, correctionId);
    return res.json({ success: true, message: 'Proposta de correção cancelada.' });
  }
  const safeViewMode: 'me' | 'shared' = viewMode === 'shared' ? 'shared' : 'me';
  clearConversationDraft(req.user!.id, safeViewMode);
  res.json({ success: true, message: 'Rascunho cancelado com sucesso.' });
});

apiRouter.post('/assistant/parse-statement', authMiddleware, asyncRoute(async (req, res) => {
  const { sanitizedText, fileName, selectedMonth, viewMode } = req.body || {};

  if (typeof sanitizedText !== 'string' || sanitizedText.trim().length < 5) {
    return res.status(400).json({ error: 'Conteúdo do extrato vazio ou inválido para análise.' });
  }

  // Limite máximo de segurança no servidor (500KB de texto sanitizado)
  if (Buffer.byteLength(sanitizedText, 'utf8') > 500 * 1024) {
    return res.status(413).json({ error: 'O conteúdo do extrato excede o tamanho máximo permitido (500 KB).' });
  }
  if (!consumeRateLimit(statementParseByUserLimiter, req.user!.id, res)) return;

  const todayStr = getSaoPauloDateString();
  const month = isValidMonth(selectedMonth)
    ? selectedMonth
    : todayStr.substring(0, 7);
  const safeViewMode: 'me' | 'shared' = viewMode === 'shared' ? 'shared' : 'me';
  const safeFileName = typeof fileName === 'string' ? fileName.slice(0, 120) : undefined;

  const result = await parseStatementWithGemini(
    req.user!,
    sanitizedText,
    month,
    todayStr,
    safeViewMode,
    safeFileName
  );

  res.json(result);
}));

apiRouter.post('/assistant/confirm-batch', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const { items, accountId, defaultStatus, viewMode, requestId } = req.body || {};
  const safeRequestId = typeof requestId === 'string' ? requestId.slice(0, 128) : undefined;

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Nenhuma transação selecionada para lançamento.' });
  }

  if (items.length > 500) {
    return res.status(400).json({ error: 'O lote excede o limite de 500 transações por envio.' });
  }

  // Idempotência estrita por usuário e requestId
  if (safeRequestId) {
    const cached = getIdempotentResponse(req.user!.id, safeRequestId, 'batch');
    if (cached) {
      return res.json(cached);
    }
  }

  const user = req.user!;
  const userAccounts = db.getAccounts(user.id);
  const userCategories = db.getCategories(user.id);

  const targetAccount = accountId === undefined || accountId === null || accountId === ''
    ? userAccounts.find((a) => a.isDefault) || userAccounts[0]
    : userAccounts.find((a) => a.id === accountId);

  if (!targetAccount) {
    return res.status(accountId ? 403 : 400).json({ error: 'Conta financeira inválida ou sem permissão.' });
  }

  const space = db.getSpaceForUser(user.id);
  const spaceId = space?.status === 'active' ? space.id : null;
  const isShared = viewMode === 'shared';
  if (isShared && !spaceId) {
    return res.status(400).json({ error: 'Você não participa de um espaço compartilhado ativo.' });
  }
  if (defaultStatus !== undefined && defaultStatus !== 'pending' && defaultStatus !== 'realized') {
    return res.status(400).json({ error: 'Status de importação inválido.' });
  }
  const usePendingStatus = defaultStatus === 'pending';

  let totalIncomeCents = 0;
  let totalExpenseCents = 0;

  const preparedItems: Array<{
    amountCents: number;
    txType: 'income' | 'expense';
    dueDate: string;
    description: string;
    matchedCat: CategoryEntity | undefined;
    original: string;
  }> = [];
  for (const [index, rawItem] of items.entries()) {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
      return res.status(400).json({ error: `Item ${index + 1} inválido.` });
    }
    const amountCents = rawItem.amountCents ?? (typeof rawItem.amount === 'number' ? Math.round(rawItem.amount * 100) : NaN);
    const txType = rawItem.type;
    const dueDate = rawItem.date;
    const merchant = rawItem.cleanMerchant || rawItem.description;
    if (!isCents(amountCents, 1) || (txType !== 'income' && txType !== 'expense') ||
        !isValidDateString(dueDate) || typeof merchant !== 'string' || !merchant.trim()) {
      return res.status(400).json({ error: `Valor, data, tipo ou descrição inválidos no item ${index + 1}.` });
    }
    const description = merchant.trim().slice(0, 120);
    const matchedCat = rawItem.categoryId
      ? userCategories.find(c => c.id === rawItem.categoryId && c.type === txType)
      : userCategories.find(c => c.type === txType);
    if (rawItem.categoryId && !matchedCat) {
      return res.status(403).json({ error: `Categoria inválida ou sem permissão no item ${index + 1}.` });
    }
    const original = typeof rawItem.originalDescription === 'string' ? rawItem.originalDescription.trim() : '';
    preparedItems.push({ amountCents, txType, dueDate, description, matchedCat, original });
  }

  const createdTransactions = db.writeAtomically(() =>
    preparedItems.map(({ amountCents, txType, dueDate, description, matchedCat, original }) => {
      const txStatus = usePendingStatus ? 'pending' : txType === 'income' ? 'received' : 'paid';
      const created = db.createTransaction(user.id, {
        description,
        amountCents,
        type: txType,
        categoryId: matchedCat?.id || '',
        accountId: targetAccount.id,
        dueDate,
        paymentDate: usePendingStatus ? null : dueDate,
        status: txStatus,
        visibility: isShared ? 'shared' : 'personal',
        spaceId: isShared ? spaceId : null,
        paidByUserId: user.id,
        notes: original && original !== description ? `Extrato: ${original.slice(0, 100)}` : undefined,
      });
      if (matchedCat) db.saveCategoryRule(user.id, description, matchedCat.id);
      if (txType === 'income') totalIncomeCents += amountCents;
      else totalExpenseCents += amountCents;
      return {
        ...created,
        categoryName: matchedCat?.name || 'Geral',
        accountName: targetAccount.name,
      };
    })
  );

  const formatBRL = (cents: number) =>
    (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');

  const summaryParts: string[] = [];
  if (totalIncomeCents > 0) summaryParts.push(`entradas de **${formatBRL(totalIncomeCents)}**`);
  if (totalExpenseCents > 0) summaryParts.push(`saídas de **${formatBRL(totalExpenseCents)}**`);

  const reply = {
    success: true,
    status: 'success',
    count: createdTransactions.length,
    totalIncomeCents,
    totalExpenseCents,
    transactions: createdTransactions,
    message: `**${createdTransactions.length} transação(ões)** lançada(s) com sucesso na conta **${targetAccount.name}** (${summaryParts.join(' e ')}).`,
  };

  if (safeRequestId) {
    saveIdempotentResponse(user.id, safeRequestId, reply as any, 'batch');
  }

  res.json(reply);
});

// ==================== SEED DE DEMONSTRAÇÃO ====================

apiRouter.post('/demo/seed', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  if (req.body?.confirmReplace !== true) {
    return res.status(400).json({ error: 'Confirme a substituição dos lançamentos e caixinhas antes de carregar os dados de demonstração.' });
  }
  db.writeAtomically(() => db.seedDemoData(req.user!.id));
  res.json({ success: true, message: 'Dados de demonstração carregados com sucesso!' });
});

apiRouter.use(apiErrorHandler);
