/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { AssistantResponse } from './assistantService.js';
import { fileURLToPath } from 'node:url';
import type { ComparatorRecord } from '../src/types/comparators.js';
import { comparatorFromProject } from './projectCompatibility.js';
import type { PlanningRecord } from '../src/types/planning.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const DB_FILE = process.env.TWO_FINANCE_DB_FILE
  ? path.resolve(process.env.TWO_FINANCE_DB_FILE)
  : path.join(DATA_DIR, 'database.json');
const DB_DIR = path.dirname(DB_FILE);

export function getSaoPauloDateString(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function isValidMonth(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function isValidDateString(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export interface UserEntity {
  id: string;
  name: string;
  username: string; // @usuario único
  email: string;
  passwordHash: string;
  salt: string;
  googleSubject?: string;
  initialMonth: string; // YYYY-MM
  createdAt: string;
}

export interface SessionEntity {
  tokenHash: string;
  userId: string;
  expiresAt: string;
}

export interface CategoryRuleEntity {
  id: string;
  userId: string;
  keyword: string;
  categoryId: string;
  createdAt: string;
}

export interface SpaceEntity {
  id: string;
  name: string;
  creatorId: string;
  partnerId?: string | null;
  inviteCode: string;
  inviteExpiresAt?: string | null;
  inviteCodeUsedAt?: string | null;
  status: 'active' | 'pending' | 'unlinked';
  createdAt: string;
}

export interface JoinSpaceResult {
  success: boolean;
  space?: SpaceEntity;
  error?: string;
  statusCode: number;
}

export interface UpdateEntityResult<T> {
  success: boolean;
  data?: T;
  error?: string;
  statusCode: number;
}

export interface AccountEntity {
  id: string;
  userId: string;
  name: string;
  institution: string;
  type: 'checking' | 'wallet' | 'savings' | 'investment';
  initialBalanceCents: number;
  color: string;
  isDefault?: boolean;
  createdAt: string;
}

export interface CategoryEntity {
  id: string;
  userId: string;
  name: string;
  type: 'income' | 'expense';
  icon: string;
  color: string;
  isDefault?: boolean;
}

export interface TransactionEntity {
  id: string;
  userId: string;
  spaceId?: string | null;
  description: string;
  amountCents: number;
  type: 'income' | 'expense' | 'transfer';
  categoryId: string;
  accountId: string;
  targetAccountId?: string | null;
  dueDate: string; // YYYY-MM-DD
  paymentDate?: string | null;
  status: 'pending' | 'paid' | 'received';
  visibility: 'personal' | 'shared';
  paidByUserId?: string;
  splitType?: 'equal' | 'custom';
  splitUserPercent?: number; // Ex: 50
  isRecurring?: boolean;
  installmentNumber?: number;
  totalInstallments?: number;
  parentRecurrenceId?: string | null;
  notes?: string;
  createdAt: string;
}

export interface CaixinhaEntity {
  id: string;
  userId: string;
  spaceId?: string | null;
  name: string;
  institution: string;
  currentBalanceCents: number;
  targetAmountCents?: number;
  lastUpdateDate: string;
  yieldRule: 'cdi' | 'fixed';
  cdiPercentage: number;
  fixedAnnualRate?: number;
  visibility: 'personal' | 'shared';
  notes?: string;
  createdAt: string;
}

export interface BudgetEntity {
  id: string;
  userId: string;
  spaceId?: string | null;
  month: string; // YYYY-MM
  categoryId: string;
  plannedAmountCents: number;
  createdAt: string;
}

export interface DatabaseSchema {
  users: UserEntity[];
  sessions: SessionEntity[];
  spaces: SpaceEntity[];
  accounts: AccountEntity[];
  categories: CategoryEntity[];
  transactions: TransactionEntity[];
  caixinhas: CaixinhaEntity[];
  budgets: BudgetEntity[];
  categoryRules: CategoryRuleEntity[];
  plans?: PlanningRecord[];
  comparators?: ComparatorRecord[];
  idempotency?: Record<string, { response: AssistantResponse; expiresAt: number }>;
}

const EMPTY_DB: DatabaseSchema = {
  users: [],
  sessions: [],
  spaces: [],
  accounts: [],
  categories: [],
  transactions: [],
  caixinhas: [],
  budgets: [],
  categoryRules: [],
};

export class Database {
  private data: DatabaseSchema;
  private lastCommitted: string;
  private deferredWrite: { dirty: boolean } | null = null;

  constructor(snapshot?: DatabaseSchema, private readonly onWrite?: () => void) {
    this.data = snapshot ?? this.load();
    this.lastCommitted = JSON.stringify(this.data);
  }

  private load(): DatabaseSchema {
    let schema: DatabaseSchema;
    try {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
          Object.keys(EMPTY_DB).some(key => parsed[key] != null && !Array.isArray(parsed[key]))) {
        throw new Error('Estrutura de banco inválida.');
      }
      const collections = Object.fromEntries(
        Object.keys(EMPTY_DB).map(key => [key, parsed[key] ?? []]),
      );
      schema = prepareDatabaseImport({
        ...collections,
        ...(parsed.comparators === undefined ? {} : { comparators: parsed.comparators }),
        ...(parsed.plans === undefined ? {} : { plans: parsed.plans }),
        ...(parsed.idempotency === undefined ? {} : { idempotency: parsed.idempotency }),
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return structuredClone(EMPTY_DB);
      throw new Error('O banco existente não pôde ser carregado. A inicialização foi interrompida para preservar os dados.');
    }

    for (const user of schema.users) {
      if (!user.username) user.username = user.name.toLowerCase().replace(/[^a-z0-9]/g, '') || 'usuario';
      if (!user.initialMonth) user.initialMonth = user.createdAt?.substring(0, 7) || '2026-11';
    }
    for (const space of schema.spaces) {
      if (space.status !== 'pending' || space.partnerId) space.inviteCode = '';
    }
    return schema;
  }

  private saveOrThrow(): void {
    if (this.deferredWrite) {
      this.deferredWrite.dirty = true;
      return;
    }
    if (this.onWrite) {
      this.onWrite();
      this.lastCommitted = JSON.stringify(this.data);
      return;
    }
    const tmpFile = `${DB_FILE}.tmp.${process.pid}.${crypto.randomUUID()}`;
    try {
      fs.mkdirSync(DB_DIR, { recursive: true, mode: 0o700 });
      const content = JSON.stringify(this.data, null, 2);
      fs.writeFileSync(tmpFile, content, { encoding: 'utf-8', mode: 0o600, flag: 'wx', flush: true });
      fs.renameSync(tmpFile, DB_FILE);
      this.lastCommitted = content;
    } catch (e) {
      try {
        if (fs.existsSync(tmpFile)) {
          fs.unlinkSync(tmpFile);
        }
      } catch {
        // Ignora erro de limpeza do arquivo temporário
      }
      throw e;
    }
  }

  private save(): void {
    try {
      this.saveOrThrow();
    } catch (error) {
      this.data = JSON.parse(this.lastCommitted);
      throw error;
    }
  }

  public writeAtomically<T>(operation: () => T): T {
    if (this.deferredWrite) return operation();
    const before = this.data;
    this.data = structuredClone(before);
    const write = { dirty: false };
    this.deferredWrite = write;
    try {
      const result = operation();
      this.deferredWrite = null;
      if (write.dirty) this.saveOrThrow();
      else this.data = before;
      return result;
    } catch (error) {
      this.data = before;
      throw error;
    } finally {
      this.deferredWrite = null;
    }
  }

  public committedData(): DatabaseSchema {
    return JSON.parse(this.lastCommitted) as DatabaseSchema;
  }

  public getIdempotentResult(key: string): AssistantResponse | null {
    const entry = this.data.idempotency?.[key];
    return entry && entry.expiresAt > Date.now() ? entry.response : null;
  }

  public storeIdempotentResult(key: string, response: AssistantResponse): void {
    const now = Date.now();
    const active = Object.entries(this.data.idempotency ?? {})
      .filter(([id, entry]) => id !== key && entry.expiresAt > now)
      .sort(([, a], [, b]) => a.expiresAt - b.expiresAt)
      .slice(-999);
    this.data.idempotency = Object.fromEntries([...active, [key, { response, expiresAt: now + 3_600_000 }]]);
    this.save();
  }

  public getPlans(userId: string, spaceId: string | null): PlanningRecord[] {
    return (this.data.plans ?? []).filter(plan => plan.spaceId === spaceId &&
      (spaceId ? this.isUserInSpace(userId, spaceId) : plan.ownerId === userId));
  }

  public savePlan(userId: string, plan: PlanningRecord): void {
    const previous = this.data.plans ?? [];
    const existing = previous.find(item => item.id === plan.id);
    if (existing && (existing.ownerId !== plan.ownerId || existing.spaceId !== plan.spaceId)) {
      throw new Error('Não é permitido alterar o proprietário ou o espaço.');
    }
    if (plan.spaceId ? !this.isUserInSpace(userId, plan.spaceId) : plan.ownerId !== userId) {
      throw new Error('Espaço do plano inválido.');
    }
    this.data.plans = [...previous.filter(item => item.id !== plan.id), plan];
    this.save();
  }

  public getComparators(userId: string, spaceId: string | null): ComparatorRecord[] {
    const saved = (this.data.comparators ?? []).filter(comparator => comparator.spaceId === spaceId &&
      (spaceId ? this.isUserInSpace(userId, spaceId) : comparator.ownerId === userId));
    const savedIds = new Set(saved.map(comparator => comparator.id));
    return [...saved, ...this.getPlans(userId, spaceId).flatMap(plan => {
      if (savedIds.has(plan.id)) return [];
      const comparator = comparatorFromProject(plan);
      return comparator ? [comparator] : [];
    })];
  }

  public saveComparator(userId: string, comparator: ComparatorRecord): void {
    const saved = this.data.comparators ?? [];
    const existing = saved.find(item => item.id === comparator.id);
    if ((existing && (existing.ownerId !== comparator.ownerId || existing.spaceId !== comparator.spaceId)) ||
        (comparator.spaceId ? !this.isUserInSpace(userId, comparator.spaceId) : userId !== comparator.ownerId)) {
      throw new Error('Proprietário ou espaço do comparador inválido.');
    }
    this.data.comparators = [...saved.filter(item => item.id !== comparator.id), comparator];
    this.save();
  }

  public getPlanLink(transactionId: string): { planId: string; kind: string } | undefined {
    for (const plan of this.data.plans ?? []) {
      const match = plan.links.find(link => link.transactionId === transactionId);
      if (match) return { planId: plan.id, kind: match.kind };
      if (!plan.project?.deleted && plan.project?.expenses.some(expense => expense.transactionIds.includes(transactionId))) {
        return { planId: plan.id, kind: 'project' };
      }
    }
  }

  public getProjectSavingsLink(caixinhaId: string): string | undefined {
    return this.data.plans?.find(plan => !plan.project?.deleted && plan.project?.savingsIds.includes(caixinhaId))?.id;
  }

  private recordProjectSavings(caixinhaId: string): void {
    const planId = this.getProjectSavingsLink(caixinhaId);
    const plan = this.data.plans?.find(item => item.id === planId);
    if (!plan?.project) return;
    const { savingsIds, savingsHistory } = plan.project;
    const month = getSaoPauloDateString().slice(0, 7);
    const amountCents = this.data.caixinhas.reduce((total, item) =>
      total + (savingsIds.includes(item.id) ? item.currentBalanceCents : 0), 0);
    plan.project.savingsHistory = [...savingsHistory.filter(point => point.month < month),
      { month, amountCents }].slice(-120);
  }

  // --- Funções de Criptografia e Autenticação ---
  public hashPassword(password: string): { hash: string; salt: string } {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    return { hash, salt };
  }

  public verifyPassword(password: string, hash: string, salt: string): boolean {
    if (!/^[0-9a-f]{128}$/i.test(hash) || !/^[0-9a-f]{32}$/i.test(salt)) return false;
    const computed = crypto.scryptSync(password, salt, 64).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(computed, 'hex'));
  }

  public createSession(userId: string): string {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(); // 30 dias
    this.persistSessions([...this.data.sessions, { tokenHash: hashSessionToken(token), userId, expiresAt }]);
    return token;
  }

  public getUserByToken(token: string): UserEntity | null {
    const tokenHash = hashSessionToken(token);
    const session = this.data.sessions.find(
      (s) => s.tokenHash === tokenHash && new Date(s.expiresAt) > new Date()
    );
    if (!session) return null;
    return this.data.users.find((u) => u.id === session.userId) || null;
  }

  public deleteSession(token: string): void {
    const tokenHash = hashSessionToken(token);
    this.persistSessions(this.data.sessions.filter((s) => s.tokenHash !== tokenHash));
  }

  public revokeAllSessions(userId: string): void {
    this.persistSessions(this.data.sessions.filter((s) => s.userId !== userId));
  }

  private persistSessions(sessions: SessionEntity[]): void {
    const previous = this.data.sessions;
    if (previous.length === sessions.length) return;
    this.data.sessions = sessions;
    try {
      this.saveOrThrow();
    } catch (error) {
      this.data.sessions = previous;
      throw error;
    }
  }

  // --- Usuários ---
  public getUserByEmail(email: string): UserEntity | null {
    const clean = email.trim().toLowerCase();
    return this.data.users.find((u) => u.email.trim().toLowerCase() === clean) || null;
  }

  public getUserByUsername(username: string): UserEntity | null {
    const clean = username.trim().toLowerCase().replace(/^@/, '');
    return this.data.users.find((u) => u.username?.trim().toLowerCase() === clean) || null;
  }

  public getUserByUsernameOrEmail(identifier: string): UserEntity | null {
    const clean = identifier.trim().toLowerCase().replace(/^@/, '');
    return (
      this.data.users.find(
        (u) =>
          u.email.trim().toLowerCase() === clean ||
          u.username?.trim().toLowerCase() === clean
      ) || null
    );
  }

  public getUserById(id: string): UserEntity | null {
    return this.data.users.find((u) => u.id === id) || null;
  }

  public createUser(
    name: string,
    email: string,
    passwordPlain: string,
    customUsername?: string,
    googleSubject?: string
  ): { user: UserEntity; token: string } {
    const { hash, salt } = this.hashPassword(passwordPlain);

    let username = customUsername ? customUsername.trim().toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_]/g, '') : '';
    if (!username) {
      username = name.toLowerCase().replace(/[^a-z0-9]/g, '') || 'usuario';
    }

    // Garante username único
    let finalUsername = username;
    let counter = 1;
    while (this.data.users.some((u) => u.username === finalUsername)) {
      finalUsername = `${username}${counter}`;
      counter++;
    }

    const now = new Date();
    const user: UserEntity = {
      id: `usr_${crypto.randomUUID()}`,
      name: name.trim(),
      username: finalUsername,
      email: email.trim().toLowerCase(),
      passwordHash: hash,
      salt,
      googleSubject,
      initialMonth: now.toISOString().substring(0, 7),
      createdAt: now.toISOString(),
    };

    const usersCount = this.data.users.length;
    const categoriesCount = this.data.categories.length;
    const accountsCount = this.data.accounts.length;
    try {
      this.data.users.push(user);
      this.createDefaultCategoriesForUser(user.id);
      this.createDefaultAccountForUser(user.id);
      return { user, token: this.createSession(user.id) };
    } catch (error) {
      this.data.users.length = usersCount;
      this.data.categories.length = categoriesCount;
      this.data.accounts.length = accountsCount;
      throw error;
    }
  }

  public getUserByGoogleSubject(subject: string): UserEntity | null {
    return this.data.users.find(user => user.googleSubject === subject) ?? null;
  }

  public linkGoogleUser(user: UserEntity, subject: string): boolean {
    const owner = this.getUserByGoogleSubject(subject);
    if ((owner && owner.id !== user.id) || (user.googleSubject && user.googleSubject !== subject)) {
      return false;
    }
    if (user.googleSubject === subject) return true;
    user.googleSubject = subject;
    try {
      this.save();
    } catch (error) {
      delete user.googleSubject;
      throw error;
    }
    return true;
  }

  public updateUser(
    userId: string,
    patch: { name?: string; username?: string; initialMonth?: string }
  ): UserEntity | null {
    const user = this.data.users.find((u) => u.id === userId);
    if (!user) return null;

    if (typeof patch.name === 'string' && patch.name.trim()) {
      user.name = patch.name.trim().slice(0, 100);
    }
    if (typeof patch.username === 'string' && patch.username.trim()) {
      const clean = patch.username.trim().toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_]/g, '');
      const existing = this.data.users.find((u) => u.username === clean && u.id !== userId);
      if (!existing && clean.length >= 2) {
        user.username = clean;
      }
    }
    if (isValidMonth(patch.initialMonth)) {
      user.initialMonth = patch.initialMonth;
    }

    this.save();
    return user;
  }

  // --- Regras de Preferência de Categorização por Usuário/Espaço ---
  public saveCategoryRule(userId: string, keyword: string, categoryId: string): boolean {
    if (typeof keyword !== 'string' || typeof categoryId !== 'string') return false;
    const cleanKey = keyword.trim().toLowerCase();
    if (!cleanKey || !categoryId.trim()) return false;

    const ownsCategory = this.data.categories.some((c) => c.id === categoryId && c.userId === userId);
    if (!ownsCategory) return false;

    this.data.categoryRules = this.data.categoryRules.filter(
      (r) => !(r.userId === userId && r.keyword === cleanKey)
    );

    this.data.categoryRules.push({
      id: `crule_${crypto.randomUUID()}`,
      userId,
      keyword: cleanKey.slice(0, 120),
      categoryId,
      createdAt: new Date().toISOString(),
    });

    this.save();
    return true;
  }

  public getCategoryRules(userId: string): CategoryRuleEntity[] {
    return this.data.categoryRules.filter((r) => r.userId === userId);
  }

  private createDefaultCategoriesForUser(userId: string): void {
    const defaultExpenses = [
      { name: 'Alimentação', icon: 'Utensils', color: '#10B981' },
      { name: 'Moradia', icon: 'Home', color: '#06B6D4' },
      { name: 'Transporte', icon: 'Car', color: '#3B82F6' },
      { name: 'Saúde', icon: 'HeartPulse', color: '#F43F5E' },
      { name: 'Lazer', icon: 'Gamepad2', color: '#8B5CF6' },
      { name: 'Assinaturas', icon: 'CreditCard', color: '#F59E0B' },
      { name: 'Educação', icon: 'GraduationCap', color: '#14B8A6' },
      { name: 'Outros', icon: 'Tag', color: '#64748B' },
    ];

    const defaultIncomes = [
      { name: 'Salário', icon: 'Briefcase', color: '#10B981' },
      { name: 'Renda Extra', icon: 'TrendingUp', color: '#06B6D4' },
      { name: 'Reembolso', icon: 'RotateCcw', color: '#3B82F6' },
      { name: 'Outras Receitas', icon: 'Coins', color: '#14B8A6' },
    ];

    for (const exp of defaultExpenses) {
      this.data.categories.push({
        id: `cat_${crypto.randomUUID()}`,
        userId,
        name: exp.name,
        type: 'expense',
        icon: exp.icon,
        color: exp.color,
        isDefault: true,
      });
    }

    for (const inc of defaultIncomes) {
      this.data.categories.push({
        id: `cat_${crypto.randomUUID()}`,
        userId,
        name: inc.name,
        type: 'income',
        icon: inc.icon,
        color: inc.color,
        isDefault: true,
      });
    }
  }

  private createDefaultAccountForUser(userId: string): void {
    this.data.accounts.push({
      id: `acc_${crypto.randomUUID()}`,
      userId,
      name: 'Conta Corrente Principal',
      institution: 'Nubank / Banco',
      type: 'checking',
      initialBalanceCents: 0,
      color: '#06B6D4',
      isDefault: true,
      createdAt: new Date().toISOString(),
    });
  }

  // --- Espaço do Casal (Shared Space) ---
  private static readonly INVITE_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas

  private generateSecureInviteCode(): string {
    // 16 bytes = 128 bits de entropia criptográfica via CSPRNG
    return `PAR-${crypto.randomBytes(16).toString('hex').toUpperCase()}`;
  }

  private isInviteExpired(space: SpaceEntity): boolean {
    if (!space.inviteExpiresAt) return true;
    const expiresMs = Date.parse(space.inviteExpiresAt);
    if (Number.isNaN(expiresMs)) return true;
    return expiresMs <= Date.now();
  }

  public getSpaceForUser(userId: string): SpaceEntity | null {
    return (
      this.data.spaces.find(
        (s) =>
          (s.creatorId === userId || s.partnerId === userId) && s.status !== 'unlinked'
      ) || null
    );
  }

  public createSpace(creatorId: string, name: string): SpaceEntity {
    const existing = this.getSpaceForUser(creatorId);
    if (existing) {
      // Se o criador já tem um espaço pendente cujo convite expirou (ou legado sem expiração), renova automaticamente
      if (
        existing.status === 'pending' &&
        !existing.partnerId &&
        existing.creatorId === creatorId &&
        (!existing.inviteCode || this.isInviteExpired(existing))
      ) {
        existing.inviteCode = this.generateSecureInviteCode();
        existing.inviteExpiresAt = new Date(Date.now() + Database.INVITE_TTL_MS).toISOString();
        existing.inviteCodeUsedAt = null;
        this.save();
      }
      return existing;
    }

    const inviteCode = this.generateSecureInviteCode();
    const now = Date.now();
    const space: SpaceEntity = {
      id: `spc_${crypto.randomUUID()}`,
      name: name || 'Nosso Espaço',
      creatorId,
      partnerId: null,
      inviteCode,
      inviteExpiresAt: new Date(now + Database.INVITE_TTL_MS).toISOString(),
      inviteCodeUsedAt: null,
      status: 'pending',
      createdAt: new Date(now).toISOString(),
    };
    this.data.spaces.push(space);
    this.save();
    return space;
  }

  public regenerateSpaceInvite(creatorId: string): SpaceEntity | null {
    const space = this.data.spaces.find(
      (s) =>
        s.creatorId === creatorId &&
        s.status === 'pending' &&
        !s.partnerId
    );
    if (!space) return null;

    space.inviteCode = this.generateSecureInviteCode();
    space.inviteExpiresAt = new Date(Date.now() + Database.INVITE_TTL_MS).toISOString();
    space.inviteCodeUsedAt = null;
    this.save();
    return space;
  }

  public joinSpaceByInviteCodeDetailed(partnerId: string, inviteCode: string): JoinSpaceResult {
    if (!partnerId || typeof inviteCode !== 'string' || !inviteCode.trim()) {
      return {
        success: false,
        statusCode: 400,
        error: 'Código de convite é obrigatório.',
      };
    }

    const normalizedInput = inviteCode.trim().toUpperCase();
    const inputBuf = Buffer.from(normalizedInput, 'utf8');

    const space = this.data.spaces.find((s) => {
      if (!s.inviteCode) return false;
      const candidateBuf = Buffer.from(s.inviteCode.trim().toUpperCase(), 'utf8');
      if (candidateBuf.length !== inputBuf.length) return false;
      return crypto.timingSafeEqual(candidateBuf, inputBuf);
    });

    if (!space) {
      return {
        success: false,
        statusCode: 404,
        error: 'Código de convite inválido, já utilizado ou expirado.',
      };
    }

    if (space.creatorId === partnerId) {
      return {
        success: false,
        statusCode: 400,
        error: 'O criador não pode entrar no próprio espaço utilizando o convite.',
      };
    }

    if (space.status !== 'pending' || !!space.partnerId || !!space.inviteCodeUsedAt) {
      return {
        success: false,
        statusCode: 409,
        error: 'Este espaço já está ativo ou este convite já foi utilizado.',
      };
    }

    // Impede que o usuário participe de múltiplos espaços ativos ou pendentes
    const callerExistingSpace = this.getSpaceForUser(partnerId);
    if (callerExistingSpace) {
      return {
        success: false,
        statusCode: 409,
        error: 'Você já participa de um espaço compartilhado ativo ou pendente.',
      };
    }

    // Rejeita convites expirados ou legados sem data de expiração
    if (this.isInviteExpired(space)) {
      return {
        success: false,
        statusCode: 410,
        error: 'Este código de convite expirou. Peça ao criador para gerar um novo código.',
      };
    }

    const nowIso = new Date().toISOString();
    space.partnerId = partnerId;
    space.status = 'active';
    space.inviteCodeUsedAt = nowIso;
    space.inviteCode = ''; // Invalida o código imediatamente após o primeiro uso
    space.inviteExpiresAt = null;
    this.save();

    return {
      success: true,
      space,
      statusCode: 200,
    };
  }

  public joinSpaceByInviteCode(partnerId: string, inviteCode: string): SpaceEntity | null {
    const res = this.joinSpaceByInviteCodeDetailed(partnerId, inviteCode);
    return res.success && res.space ? res.space : null;
  }

  public unlinkSpace(userId: string): boolean {
    const space = this.getSpaceForUser(userId);
    if (!space) return false;
    space.status = 'unlinked';
    space.inviteCode = '';
    space.inviteExpiresAt = null;
    this.save();
    return true;
  }

  // --- Helpers de Validação Estrita (Proteção contra Mass Assignment) ---
  private isPlainObject(val: unknown): val is Record<string, unknown> {
    if (typeof val !== 'object' || val === null || Array.isArray(val)) return false;
    const proto = Object.getPrototypeOf(val);
    return proto === Object.prototype || proto === null;
  }

  private static readonly ACCOUNT_ALLOWED_UPDATE_KEYS = new Set([
    'id',
    'name',
    'institution',
    'type',
    'initialBalanceCents',
    'color',
    'isDefault',
  ]);

  private static readonly CAIXINHA_ALLOWED_UPDATE_KEYS = new Set([
    'id',
    'name',
    'institution',
    'currentBalanceCents',
    'targetAmountCents',
    'yieldRule',
    'cdiPercentage',
    'fixedAnnualRate',
    'visibility',
    'notes',
    'lastUpdateDate',
  ]);

  private static readonly TRANSACTION_ALLOWED_UPDATE_KEYS = new Set([
    'id',
    'description',
    'amountCents',
    'type',
    'categoryId',
    'accountId',
    'targetAccountId',
    'dueDate',
    'paymentDate',
    'status',
    'visibility',
    'paidByUserId',
    'splitType',
    'splitUserPercent',
    'notes',
  ]);

  // --- Contas Financeiras ---
  public getAccounts(userId: string): AccountEntity[] {
    return this.data.accounts.filter((a) => a.userId === userId);
  }

  public getAccountById(id: string): AccountEntity | null {
    return this.data.accounts.find((a) => a.id === id) || null;
  }

  public createAccount(userId: string, data: Omit<AccountEntity, 'id' | 'userId' | 'createdAt'>): AccountEntity {
    const acc: AccountEntity = {
      id: `acc_${crypto.randomUUID()}`,
      userId,
      name: data.name,
      institution: data.institution,
      type: data.type,
      initialBalanceCents: data.initialBalanceCents,
      color: data.color,
      isDefault: Boolean(data.isDefault),
      createdAt: new Date().toISOString(),
    };
    this.data.accounts.push(acc);
    this.save();
    return acc;
  }

  public updateAccountDetailed(
    userId: string,
    id: string,
    rawData: unknown
  ): UpdateEntityResult<AccountEntity> {
    if (!this.isPlainObject(rawData)) {
      return { success: false, statusCode: 400, error: 'Payload de atualização inválido.' };
    }

    const acc = this.data.accounts.find((a) => a.id === id && a.userId === userId);
    if (!acc) {
      return { success: false, statusCode: 404, error: 'Conta não encontrada.' };
    }

    for (const key of Object.keys(rawData)) {
      if (!Database.ACCOUNT_ALLOWED_UPDATE_KEYS.has(key)) {
        return {
          success: false,
          statusCode: 400,
          error: `Campo não permitido na atualização da conta: ${key}.`,
        };
      }
    }

    if ('id' in rawData && rawData.id !== acc.id) {
      return { success: false, statusCode: 400, error: 'Não é permitido alterar o identificador da conta.' };
    }

    const patch: Partial<AccountEntity> = {};

    if ('name' in rawData) {
      if (typeof rawData.name !== 'string' || !rawData.name.trim() || rawData.name.trim().length > 100) {
        return { success: false, statusCode: 400, error: 'Nome da conta inválido.' };
      }
      patch.name = rawData.name.trim();
    }

    if ('institution' in rawData) {
      if (
        typeof rawData.institution !== 'string' ||
        !rawData.institution.trim() ||
        rawData.institution.trim().length > 100
      ) {
        return { success: false, statusCode: 400, error: 'Instituição da conta inválida.' };
      }
      patch.institution = rawData.institution.trim();
    }

    if ('type' in rawData) {
      if (
        rawData.type !== 'checking' &&
        rawData.type !== 'wallet' &&
        rawData.type !== 'savings' &&
        rawData.type !== 'investment'
      ) {
        return { success: false, statusCode: 400, error: 'Tipo de conta inválido.' };
      }
      patch.type = rawData.type;
    }

    if ('initialBalanceCents' in rawData) {
      if (
        typeof rawData.initialBalanceCents !== 'number' ||
        !Number.isFinite(rawData.initialBalanceCents) ||
        Math.abs(rawData.initialBalanceCents) > 100_000_000_000
      ) {
        return { success: false, statusCode: 400, error: 'Saldo inicial inválido.' };
      }
      patch.initialBalanceCents = Math.round(rawData.initialBalanceCents);
    }

    if ('color' in rawData) {
      if (typeof rawData.color !== 'string' || !rawData.color.trim() || rawData.color.trim().length > 30) {
        return { success: false, statusCode: 400, error: 'Cor da conta inválida.' };
      }
      patch.color = rawData.color.trim();
    }

    if ('isDefault' in rawData) {
      if (typeof rawData.isDefault !== 'boolean') {
        return { success: false, statusCode: 400, error: 'Campo isDefault inválido.' };
      }
      patch.isDefault = rawData.isDefault;
    }

    if (patch.name !== undefined) acc.name = patch.name;
    if (patch.institution !== undefined) acc.institution = patch.institution;
    if (patch.type !== undefined) acc.type = patch.type;
    if (patch.initialBalanceCents !== undefined) acc.initialBalanceCents = patch.initialBalanceCents;
    if (patch.color !== undefined) acc.color = patch.color;
    if (patch.isDefault !== undefined) acc.isDefault = patch.isDefault;

    this.save();
    return { success: true, statusCode: 200, data: acc };
  }

  public updateAccount(userId: string, id: string, data: Partial<AccountEntity>): AccountEntity | null {
    const res = this.updateAccountDetailed(userId, id, data);
    return res.success && res.data ? res.data : null;
  }

  public deleteAccount(userId: string, id: string): boolean {
    const initialLen = this.data.accounts.length;
    this.data.accounts = this.data.accounts.filter((a) => !(a.id === id && a.userId === userId));
    this.save();
    return this.data.accounts.length < initialLen;
  }

  // --- Categorias ---
  public getCategories(userId: string): CategoryEntity[] {
    return this.data.categories.filter((c) => c.userId === userId);
  }

  public createCategory(userId: string, data: Omit<CategoryEntity, 'id' | 'userId'>): CategoryEntity {
    const cat: CategoryEntity = {
      id: `cat_${crypto.randomUUID()}`,
      userId,
      name: data.name,
      type: data.type,
      icon: data.icon,
      color: data.color,
      isDefault: Boolean(data.isDefault),
    };
    this.data.categories.push(cat);
    this.save();
    return cat;
  }

  public deleteCategory(userId: string, id: string): boolean {
    const initialLen = this.data.categories.length;
    this.data.categories = this.data.categories.filter((c) => !(c.id === id && c.userId === userId));
    this.save();
    return this.data.categories.length < initialLen;
  }

  // --- Validação Segura de Espaço Compartilhado e Isolamento ---
  public isUserInSpace(userId: string, spaceId: string): boolean {
    if (!spaceId) return false;
    const space = this.data.spaces.find(
      (s) => s.id === spaceId && s.status === 'active' && (s.creatorId === userId || s.partnerId === userId)
    );
    return !!space;
  }

  public canAccessTransaction(userId: string, tx: TransactionEntity): boolean {
    if (tx.userId === userId) return true;
    if (tx.visibility === 'shared' && tx.spaceId) {
      return this.isUserInSpace(userId, tx.spaceId);
    }
    return false;
  }

  public canAccessCaixinha(userId: string, c: CaixinhaEntity): boolean {
    if (c.userId === userId) return true;
    if (c.visibility === 'shared' && c.spaceId) {
      return this.isUserInSpace(userId, c.spaceId);
    }
    return false;
  }

  // --- Caixinhas ---
  public getCaixinhas(userId: string, spaceId?: string | null, viewMode: 'me' | 'shared' = 'me'): CaixinhaEntity[] {
    const verifiedSpace = spaceId && this.isUserInSpace(userId, spaceId) ? spaceId : null;
    return this.data.caixinhas.filter((c) => {
      if (viewMode === 'shared') {
        if (!verifiedSpace) return false;
        return c.spaceId === verifiedSpace && c.visibility === 'shared';
      }
      // 'me' mode: itens do usuário (pessoais ou suas compartilhadas)
      return c.userId === userId;
    });
  }

  public getCaixinhaById(id: string): CaixinhaEntity | null {
    return this.data.caixinhas.find((c) => c.id === id) || null;
  }

  public createCaixinha(userId: string, data: Omit<CaixinhaEntity, 'id' | 'userId' | 'createdAt'>): CaixinhaEntity {
    const caixinha: CaixinhaEntity = {
      id: `cx_${crypto.randomUUID()}`,
      userId,
      spaceId: data.spaceId ?? null,
      name: data.name,
      institution: data.institution,
      currentBalanceCents: data.currentBalanceCents,
      targetAmountCents: data.targetAmountCents,
      lastUpdateDate: data.lastUpdateDate,
      yieldRule: data.yieldRule,
      cdiPercentage: data.cdiPercentage,
      fixedAnnualRate: data.fixedAnnualRate,
      visibility: data.visibility,
      notes: data.notes,
      createdAt: new Date().toISOString(),
    };
    this.data.caixinhas.push(caixinha);
    this.save();
    return caixinha;
  }

  public updateCaixinhaDetailed(
    userId: string,
    id: string,
    rawData: unknown,
    options?: { allowInternalLastUpdateDate?: boolean }
  ): UpdateEntityResult<CaixinhaEntity> {
    if (!this.isPlainObject(rawData)) {
      return { success: false, statusCode: 400, error: 'Payload de atualização inválido.' };
    }

    const item = this.data.caixinhas.find((c) => c.id === id);
    if (!item || !this.canAccessCaixinha(userId, item)) {
      return { success: false, statusCode: 404, error: 'Caixinha não encontrada.' };
    }

    for (const key of Object.keys(rawData)) {
      if (!Database.CAIXINHA_ALLOWED_UPDATE_KEYS.has(key)) {
        return {
          success: false,
          statusCode: 400,
          error: `Campo não permitido na atualização da caixinha: ${key}.`,
        };
      }
      if (key === 'lastUpdateDate' && !options?.allowInternalLastUpdateDate) {
        return {
          success: false,
          statusCode: 400,
          error: 'Não é permitido alterar lastUpdateDate diretamente.',
        };
      }
    }

    if ('id' in rawData && rawData.id !== item.id) {
      return { success: false, statusCode: 400, error: 'Não é permitido alterar o identificador da caixinha.' };
    }

    if ('visibility' in rawData && rawData.visibility !== item.visibility) {
      return { success: false, statusCode: 400, error: 'Não é permitido alterar a visibilidade da caixinha.' };
    }

    const patch: Partial<CaixinhaEntity> = {};
    let hasTargetPatch = false;
    let hasNotesPatch = false;
    let hasFixedRatePatch = false;

    if ('name' in rawData) {
      if (typeof rawData.name !== 'string' || !rawData.name.trim() || rawData.name.trim().length > 100) {
        return { success: false, statusCode: 400, error: 'Nome da caixinha inválido.' };
      }
      patch.name = rawData.name.trim();
    }

    if ('institution' in rawData) {
      if (
        typeof rawData.institution !== 'string' ||
        !rawData.institution.trim() ||
        rawData.institution.trim().length > 100
      ) {
        return { success: false, statusCode: 400, error: 'Instituição da caixinha inválida.' };
      }
      patch.institution = rawData.institution.trim();
    }

    if ('currentBalanceCents' in rawData) {
      if (
        typeof rawData.currentBalanceCents !== 'number' ||
        !Number.isFinite(rawData.currentBalanceCents) ||
        rawData.currentBalanceCents < 0 ||
        rawData.currentBalanceCents > 100_000_000_000
      ) {
        return { success: false, statusCode: 400, error: 'Saldo da caixinha inválido.' };
      }
      patch.currentBalanceCents = Math.round(rawData.currentBalanceCents);
    }

    if ('targetAmountCents' in rawData) {
      hasTargetPatch = true;
      if (rawData.targetAmountCents === undefined || rawData.targetAmountCents === null) {
        patch.targetAmountCents = undefined;
      } else if (
        typeof rawData.targetAmountCents !== 'number' ||
        !Number.isFinite(rawData.targetAmountCents) ||
        rawData.targetAmountCents < 0 ||
        rawData.targetAmountCents > 100_000_000_000
      ) {
        return { success: false, statusCode: 400, error: 'Meta da caixinha inválida.' };
      } else {
        const roundedTarget = Math.round(rawData.targetAmountCents);
        patch.targetAmountCents = roundedTarget > 0 ? roundedTarget : undefined;
      }
    }

    if ('yieldRule' in rawData) {
      if (rawData.yieldRule !== 'cdi' && rawData.yieldRule !== 'fixed') {
        return { success: false, statusCode: 400, error: 'Regra de rendimento inválida.' };
      }
      patch.yieldRule = rawData.yieldRule;
    }

    if ('cdiPercentage' in rawData) {
      if (
        typeof rawData.cdiPercentage !== 'number' ||
        !Number.isFinite(rawData.cdiPercentage) ||
        rawData.cdiPercentage < 0 ||
        rawData.cdiPercentage > 1000
      ) {
        return { success: false, statusCode: 400, error: 'Percentual do CDI inválido.' };
      }
      patch.cdiPercentage = rawData.cdiPercentage;
    }

    if ('fixedAnnualRate' in rawData) {
      hasFixedRatePatch = true;
      if (rawData.fixedAnnualRate === undefined || rawData.fixedAnnualRate === null) {
        patch.fixedAnnualRate = undefined;
      } else if (
        typeof rawData.fixedAnnualRate !== 'number' ||
        !Number.isFinite(rawData.fixedAnnualRate) ||
        rawData.fixedAnnualRate < 0 ||
        rawData.fixedAnnualRate > 1000
      ) {
        return { success: false, statusCode: 400, error: 'Taxa anual fixa inválida.' };
      } else {
        patch.fixedAnnualRate = rawData.fixedAnnualRate;
      }
    }

    if ('notes' in rawData) {
      hasNotesPatch = true;
      if (rawData.notes === undefined || rawData.notes === null) {
        patch.notes = undefined;
      } else if (typeof rawData.notes !== 'string' || rawData.notes.trim().length > 500) {
        return { success: false, statusCode: 400, error: 'Observações inválidas.' };
      } else {
        patch.notes = rawData.notes.trim() || undefined;
      }
    }

    if ('lastUpdateDate' in rawData && options?.allowInternalLastUpdateDate) {
      if (!isValidDateString(rawData.lastUpdateDate)) {
        return { success: false, statusCode: 400, error: 'Data de atualização inválida.' };
      }
      patch.lastUpdateDate = rawData.lastUpdateDate;
    }

    if (patch.name !== undefined) item.name = patch.name;
    if (patch.institution !== undefined) item.institution = patch.institution;
    if (patch.currentBalanceCents !== undefined && patch.currentBalanceCents !== item.currentBalanceCents) {
      item.currentBalanceCents = patch.currentBalanceCents;
      this.recordProjectSavings(item.id);
    }
    if (hasTargetPatch) item.targetAmountCents = patch.targetAmountCents;
    if (patch.yieldRule !== undefined) item.yieldRule = patch.yieldRule;
    if (patch.cdiPercentage !== undefined) item.cdiPercentage = patch.cdiPercentage;
    if (hasFixedRatePatch) item.fixedAnnualRate = patch.fixedAnnualRate;
    if (hasNotesPatch) item.notes = patch.notes;
    if (patch.lastUpdateDate !== undefined) item.lastUpdateDate = patch.lastUpdateDate;

    this.save();
    return { success: true, statusCode: 200, data: item };
  }

  public updateCaixinha(userId: string, id: string, data: Partial<CaixinhaEntity>): CaixinhaEntity | null {
    const res = this.updateCaixinhaDetailed(userId, id, data);
    return res.success && res.data ? res.data : null;
  }

  public deleteCaixinha(userId: string, id: string): boolean {
    const item = this.data.caixinhas.find((c) => c.id === id);
    if (!item || !this.canAccessCaixinha(userId, item)) return false;

    this.data.caixinhas = this.data.caixinhas.filter((c) => c.id !== id);
    this.recordProjectSavings(item.id);
    const planId = this.getProjectSavingsLink(item.id);
    const plan = this.data.plans?.find(candidate => candidate.id === planId);
    if (plan?.project) {
      plan.project.savingsIds = plan.project.savingsIds.filter(savingsId => savingsId !== item.id);
      plan.project.savingsBasisMonth = getSaoPauloDateString().slice(0, 7);
      plan.project.revision += 1;
    }
    this.save();
    return true;
  }

  // --- Orçamentos (Budgets) ---
  public getBudgets(userId: string, month: string, _spaceId?: string | null, _viewMode: 'me' | 'shared' = 'me'): BudgetEntity[] {
    // Categorias e orçamentos são estritamente individuais por usuário
    return this.data.budgets.filter((b) => b.month === month && b.userId === userId);
  }

  public setBudgetDetailed(
    userId: string,
    month: string,
    categoryId: string,
    plannedAmountCents: number
  ): UpdateEntityResult<BudgetEntity> {
    if (!isValidMonth(month)) {
      return { success: false, statusCode: 400, error: 'Mês do orçamento inválido.' };
    }
    if (typeof categoryId !== 'string' || !categoryId.trim()) {
      return { success: false, statusCode: 400, error: 'Categoria inválida.' };
    }
    const ownsCategory = this.data.categories.some((c) => c.id === categoryId && c.userId === userId);
    if (!ownsCategory) {
      return { success: false, statusCode: 403, error: 'Categoria não encontrada ou sem permissão.' };
    }
    const parsedAmount = Math.round(Number(plannedAmountCents));
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0 || parsedAmount > 100_000_000_000) {
      return { success: false, statusCode: 400, error: 'Valor planejado do orçamento inválido.' };
    }

    let budget = this.data.budgets.find(
      (b) => b.userId === userId && b.month === month && b.categoryId === categoryId
    );
    if (budget) {
      budget.plannedAmountCents = parsedAmount;
      budget.spaceId = null;
    } else {
      budget = {
        id: `bdg_${crypto.randomUUID()}`,
        userId,
        spaceId: null,
        month,
        categoryId,
        plannedAmountCents: parsedAmount,
        createdAt: new Date().toISOString(),
      };
      this.data.budgets.push(budget);
    }
    this.save();
    return { success: true, statusCode: 200, data: budget };
  }

  public setBudget(userId: string, month: string, categoryId: string, plannedAmountCents: number, _spaceId?: string | null): BudgetEntity | null {
    const res = this.setBudgetDetailed(userId, month, categoryId, plannedAmountCents);
    return res.success && res.data ? res.data : null;
  }

  public copyBudgetFromPreviousMonth(userId: string, currentMonth: string, previousMonth: string, _spaceId?: string | null): number {
    if (!isValidMonth(currentMonth) || !isValidMonth(previousMonth)) {
      return 0;
    }
    const userCatIds = new Set(this.data.categories.filter((c) => c.userId === userId).map((c) => c.id));
    const prev = this.data.budgets.filter(
      (b) => b.userId === userId && b.month === previousMonth && userCatIds.has(b.categoryId)
    );
    let copiedCount = 0;
    for (const b of prev) {
      const created = this.setBudget(userId, currentMonth, b.categoryId, b.plannedAmountCents);
      if (created) copiedCount++;
    }
    return copiedCount;
  }

  // --- Lançamentos (Transactions) ---
  public getTransactions(userId: string, month?: string, spaceId?: string | null, viewMode: 'me' | 'shared' = 'me'): TransactionEntity[] {
    const verifiedSpace = spaceId && this.isUserInSpace(userId, spaceId) ? spaceId : null;
    return this.data.transactions.filter((t) => {
      // Filtro de mês (se informado)
      if (month && !t.dueDate.startsWith(month)) return false;

      if (viewMode === 'shared') {
        // Modo compartilhado do casal: apenas transações marcadas como compartilhadas no espaço ativo
        if (!verifiedSpace) return false;
        return t.spaceId === verifiedSpace && t.visibility === 'shared';
      }

      // Modo pessoal ("Meu Espaço"):
      // Exibe transações criadas pelo usuário (pessoais ou suas compartilhadas)
      return t.userId === userId;
    });
  }

  public getTransactionById(id: string): TransactionEntity | null {
    return this.data.transactions.find((t) => t.id === id) || null;
  }

  private hasValidSeriesId(parentRecurrenceId: unknown): parentRecurrenceId is string {
    return typeof parentRecurrenceId === 'string' && parentRecurrenceId.trim().length > 0;
  }

  private belongsToSameSeriesScope(anchor: TransactionEntity, candidate: TransactionEntity): boolean {
    if (!this.hasValidSeriesId(anchor.parentRecurrenceId) || !this.hasValidSeriesId(candidate.parentRecurrenceId)) {
      return false;
    }
    if (candidate.parentRecurrenceId !== anchor.parentRecurrenceId) {
      return false;
    }
    if (candidate.visibility !== anchor.visibility) {
      return false;
    }
    if (anchor.visibility === 'personal') {
      return candidate.userId === anchor.userId && !candidate.spaceId;
    }
    return !!anchor.spaceId && candidate.spaceId === anchor.spaceId;
  }

  private isFutureOrCurrentSeriesOccurrence(anchor: TransactionEntity, candidate: TransactionEntity): boolean {
    if (candidate.id === anchor.id) return true;
    if (candidate.dueDate > anchor.dueDate) return true;
    if (candidate.dueDate < anchor.dueDate) return false;
    if (typeof candidate.installmentNumber === 'number' && typeof anchor.installmentNumber === 'number') {
      return candidate.installmentNumber >= anchor.installmentNumber;
    }
    return true;
  }

  public createTransactionDetailed(
    userId: string,
    data: Omit<TransactionEntity, 'id' | 'userId' | 'createdAt' | 'installmentNumber' | 'totalInstallments' | 'parentRecurrenceId' | 'isRecurring'>
  ): UpdateEntityResult<TransactionEntity> {
    const tx: TransactionEntity = {
      id: `tx_${crypto.randomUUID()}`,
      userId,
      spaceId: data.spaceId ?? null,
      description: data.description,
      amountCents: data.amountCents,
      type: data.type,
      categoryId: data.categoryId,
      accountId: data.accountId,
      targetAccountId: data.targetAccountId ?? null,
      dueDate: data.dueDate,
      paymentDate: data.paymentDate ?? null,
      status: data.status,
      visibility: data.visibility,
      paidByUserId: data.paidByUserId,
      splitType: data.splitType,
      splitUserPercent: data.splitUserPercent,
      notes: data.notes,
      createdAt: new Date().toISOString(),
    };

    const prevTransactions = this.data.transactions.slice();
    this.data.transactions.push(tx);
    try {
      this.saveOrThrow();
    } catch {
      this.data.transactions = prevTransactions;
      return { success: false, statusCode: 500, error: 'Erro ao salvar lançamento no banco de dados.' };
    }
    return { success: true, statusCode: 201, data: tx };
  }

  public createTransaction(userId: string, data: Omit<TransactionEntity, 'id' | 'userId' | 'createdAt'>): TransactionEntity {
    const tx: TransactionEntity = {
      id: `tx_${crypto.randomUUID()}`,
      userId,
      spaceId: data.spaceId ?? null,
      description: data.description,
      amountCents: data.amountCents,
      type: data.type,
      categoryId: data.categoryId,
      accountId: data.accountId,
      targetAccountId: data.targetAccountId ?? null,
      dueDate: data.dueDate,
      paymentDate: data.paymentDate ?? null,
      status: data.status,
      visibility: data.visibility,
      paidByUserId: data.paidByUserId,
      splitType: data.splitType,
      splitUserPercent: data.splitUserPercent,
      isRecurring: data.isRecurring,
      installmentNumber: data.installmentNumber,
      totalInstallments: data.totalInstallments,
      parentRecurrenceId: data.parentRecurrenceId,
      notes: data.notes,
      createdAt: new Date().toISOString(),
    };
    const prevTransactions = this.data.transactions.slice();
    this.data.transactions.push(tx);
    try {
      this.saveOrThrow();
    } catch (e) {
      this.data.transactions = prevTransactions;
      throw e;
    }
    return tx;
  }

  public createInstallmentsDetailed(
    userId: string,
    data: Omit<TransactionEntity, 'id' | 'userId' | 'createdAt' | 'installmentNumber' | 'totalInstallments' | 'parentRecurrenceId'> & { totalAmountCents?: number },
    totalInstallments: number
  ): UpdateEntityResult<TransactionEntity[]> {
    const count = Math.round(Number(totalInstallments));
    if (!Number.isFinite(count) || count < 2 || count > 60) {
      return { success: false, statusCode: 400, error: 'Número de parcelas inválido (2 a 60).' };
    }
    if (!isValidDateString(data.dueDate)) {
      return { success: false, statusCode: 400, error: 'Data de vencimento inicial inválida.' };
    }

    // Se totalAmountCents foi informado, divide com distribuição precisa do resto
    let installmentAmounts: number[] = [];
    if (data.totalAmountCents !== undefined && data.totalAmountCents !== null) {
      const parsedTotal = Math.round(Number(data.totalAmountCents));
      if (!Number.isFinite(parsedTotal) || parsedTotal < count || parsedTotal > 100_000_000_000) {
        return { success: false, statusCode: 400, error: 'Valor total do parcelamento inválido.' };
      }
      const base = Math.floor(parsedTotal / count);
      const rem = parsedTotal % count;
      installmentAmounts = Array.from({ length: count }, (_, idx) => base + (idx < rem ? 1 : 0));
    } else {
      const parsedAmount = Math.round(Number(data.amountCents));
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 100_000_000_000) {
        return { success: false, statusCode: 400, error: 'Valor da parcela inválido.' };
      }
      installmentAmounts = Array.from({ length: count }, () => parsedAmount);
    }

    const parentId = `rec_${crypto.randomUUID()}`;
    const result: TransactionEntity[] = [];
    const [startYear, startMonth, startDay] = data.dueDate.split('-').map(Number);

    for (let i = 1; i <= count; i++) {
      const monthOffset = i - 1;
      const targetMonthIndex = (startMonth - 1) + monthOffset;
      const targetYear = startYear + Math.floor(targetMonthIndex / 12);
      const targetMonth = (targetMonthIndex % 12) + 1; // 1 a 12
      // Último dia válido do mês alvo (ex: 28 ou 29 para fev, 30 para abr)
      const lastDayOfTargetMonth = new Date(targetYear, targetMonth, 0).getDate();
      const clampedDay = Math.min(startDay, lastDayOfTargetMonth);
      const dueDate = `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;

      const installmentTx: TransactionEntity = {
        id: `tx_${crypto.randomUUID()}`,
        userId,
        spaceId: data.spaceId ?? null,
        description: `${data.description} (${i}/${count})`,
        amountCents: installmentAmounts[i - 1],
        type: data.type,
        categoryId: data.categoryId,
        accountId: data.accountId,
        targetAccountId: data.targetAccountId ?? null,
        dueDate,
        paymentDate: i === 1 ? (data.paymentDate ?? null) : null,
        status: i === 1 ? data.status : 'pending',
        visibility: data.visibility,
        paidByUserId: data.paidByUserId,
        splitType: data.splitType,
        splitUserPercent: data.splitUserPercent,
        isRecurring: data.isRecurring,
        installmentNumber: i,
        totalInstallments: count,
        parentRecurrenceId: parentId,
        notes: data.notes,
        createdAt: new Date().toISOString(),
      };

      result.push(installmentTx);
    }

    const prevTransactions = this.data.transactions.slice();
    this.data.transactions.push(...result);
    try {
      this.saveOrThrow();
    } catch {
      this.data.transactions = prevTransactions;
      return { success: false, statusCode: 500, error: 'Erro ao salvar parcelamento no banco de dados.' };
    }

    return { success: true, statusCode: 201, data: result };
  }

  public createInstallments(
    userId: string,
    data: Omit<TransactionEntity, 'id' | 'userId' | 'createdAt' | 'installmentNumber' | 'totalInstallments' | 'parentRecurrenceId'> & { totalAmountCents?: number },
    totalInstallments: number
  ): TransactionEntity[] {
    const res = this.createInstallmentsDetailed(userId, data, totalInstallments);
    if (!res.success || !res.data) {
      throw new Error(res.error || 'Erro ao criar parcelamento.');
    }
    return res.data;
  }

  public updateTransactionDetailed(
    userId: string,
    id: string,
    rawData: unknown,
    applyToFutureRecurrences: boolean = false
  ): UpdateEntityResult<TransactionEntity> {
    if (!this.isPlainObject(rawData)) {
      return { success: false, statusCode: 400, error: 'Payload de atualização inválido.' };
    }

    const tx = this.data.transactions.find((t) => t.id === id);
    if (!tx || !this.canAccessTransaction(userId, tx)) {
      return { success: false, statusCode: 404, error: 'Lançamento não encontrado.' };
    }

    for (const key of Object.keys(rawData)) {
      if (!Database.TRANSACTION_ALLOWED_UPDATE_KEYS.has(key)) {
        return {
          success: false,
          statusCode: 400,
          error: `Campo não permitido na atualização do lançamento: ${key}.`,
        };
      }
    }

    if ('id' in rawData && rawData.id !== tx.id) {
      return { success: false, statusCode: 400, error: 'Não é permitido alterar o identificador do lançamento.' };
    }

    if ('visibility' in rawData && rawData.visibility !== tx.visibility) {
      return { success: false, statusCode: 400, error: 'Não é permitido alterar a visibilidade do lançamento.' };
    }

    const patch: Partial<TransactionEntity> = {};
    let hasTargetAccountPatch = false;
    let hasPaymentDatePatch = false;
    let hasSplitTypePatch = false;
    let hasSplitPercentPatch = false;
    let hasNotesPatch = false;

    if ('description' in rawData) {
      if (
        typeof rawData.description !== 'string' ||
        !rawData.description.trim() ||
        rawData.description.trim().length > 200
      ) {
        return { success: false, statusCode: 400, error: 'Descrição do lançamento inválida.' };
      }
      patch.description = rawData.description.trim();
    }

    if ('amountCents' in rawData) {
      if (
        typeof rawData.amountCents !== 'number' ||
        !Number.isFinite(rawData.amountCents) ||
        rawData.amountCents < 1 ||
        rawData.amountCents > 100_000_000_000
      ) {
        return { success: false, statusCode: 400, error: 'Valor do lançamento inválido.' };
      }
      patch.amountCents = Math.round(rawData.amountCents);
    }

    if ('type' in rawData) {
      if (rawData.type !== 'income' && rawData.type !== 'expense' && rawData.type !== 'transfer') {
        return { success: false, statusCode: 400, error: 'Tipo de lançamento inválido.' };
      }
      if (rawData.type !== tx.type && this.getPlanLink(tx.id)) {
        return { success: false, statusCode: 409, error: 'O tipo de um lançamento vinculado a um plano deve ser preservado.' };
      }
      patch.type = rawData.type;
    }

    if ('status' in rawData) {
      if (rawData.status !== 'pending' && rawData.status !== 'paid' && rawData.status !== 'received') {
        return { success: false, statusCode: 400, error: 'Status de lançamento inválido.' };
      }
      patch.status = rawData.status;
    }

    if ('dueDate' in rawData) {
      if (!isValidDateString(rawData.dueDate)) {
        return { success: false, statusCode: 400, error: 'Data de vencimento inválida.' };
      }
      patch.dueDate = rawData.dueDate;
    }

    if ('paymentDate' in rawData) {
      hasPaymentDatePatch = true;
      if (rawData.paymentDate === null || rawData.paymentDate === undefined) {
        patch.paymentDate = null;
      } else if (!isValidDateString(rawData.paymentDate)) {
        return { success: false, statusCode: 400, error: 'Data de pagamento inválida.' };
      } else {
        patch.paymentDate = rawData.paymentDate;
      }
    }

    if ('categoryId' in rawData) {
      if (typeof rawData.categoryId !== 'string') {
        return { success: false, statusCode: 400, error: 'Categoria inválida.' };
      }
      const nextCatId = rawData.categoryId;
      if (nextCatId !== '' && nextCatId !== tx.categoryId) {
        const ownsCategory = this.data.categories.some((c) => c.id === nextCatId && c.userId === userId);
        if (!ownsCategory) {
          return { success: false, statusCode: 403, error: 'Categoria não encontrada ou sem permissão.' };
        }
      }
      patch.categoryId = nextCatId;
    }

    if ('accountId' in rawData) {
      if (typeof rawData.accountId !== 'string') {
        return { success: false, statusCode: 400, error: 'Conta financeira inválida.' };
      }
      const nextAccId = rawData.accountId;
      if (nextAccId !== '' && nextAccId !== tx.accountId) {
        const ownsAccount = this.data.accounts.some((a) => a.id === nextAccId && a.userId === userId);
        if (!ownsAccount) {
          return { success: false, statusCode: 403, error: 'Conta financeira não encontrada ou sem permissão.' };
        }
      }
      patch.accountId = nextAccId;
    }

    if ('targetAccountId' in rawData) {
      hasTargetAccountPatch = true;
      if (rawData.targetAccountId === null || rawData.targetAccountId === undefined || rawData.targetAccountId === '') {
        patch.targetAccountId = null;
      } else if (typeof rawData.targetAccountId !== 'string') {
        return { success: false, statusCode: 400, error: 'Conta de destino inválida.' };
      } else {
        const nextTargetAccId = rawData.targetAccountId;
        if (nextTargetAccId !== tx.targetAccountId) {
          const ownsTarget = this.data.accounts.some((a) => a.id === nextTargetAccId && a.userId === userId);
          if (!ownsTarget) {
            return { success: false, statusCode: 403, error: 'Conta de destino não encontrada ou sem permissão.' };
          }
        }
        patch.targetAccountId = nextTargetAccId;
      }
    }

    if ('paidByUserId' in rawData) {
      if (rawData.paidByUserId !== undefined) {
        if (typeof rawData.paidByUserId !== 'string' || !rawData.paidByUserId) {
          return { success: false, statusCode: 400, error: 'Pagador inválido.' };
        }
        if (tx.visibility === 'personal') {
          if (rawData.paidByUserId !== tx.userId) {
            return { success: false, statusCode: 403, error: 'Pagador inválido para lançamento pessoal.' };
          }
        } else {
          const space = tx.spaceId
            ? this.data.spaces.find((s) => s.id === tx.spaceId && s.status === 'active')
            : null;
          const allowedPayers = new Set<string>([tx.userId]);
          if (space) {
            allowedPayers.add(space.creatorId);
            if (space.partnerId) allowedPayers.add(space.partnerId);
          }
          if (!allowedPayers.has(rawData.paidByUserId)) {
            return { success: false, statusCode: 403, error: 'Pagador não pertence a este espaço compartilhado.' };
          }
        }
        patch.paidByUserId = rawData.paidByUserId;
      }
    }

    if ('splitType' in rawData) {
      hasSplitTypePatch = true;
      if (rawData.splitType === undefined) {
        patch.splitType = undefined;
      } else if (rawData.splitType !== 'equal' && rawData.splitType !== 'custom') {
        return { success: false, statusCode: 400, error: 'Tipo de divisão inválido.' };
      } else {
        patch.splitType = rawData.splitType;
      }
    }

    if ('splitUserPercent' in rawData) {
      hasSplitPercentPatch = true;
      if (rawData.splitUserPercent === undefined) {
        patch.splitUserPercent = undefined;
      } else if (
        typeof rawData.splitUserPercent !== 'number' ||
        !Number.isFinite(rawData.splitUserPercent) ||
        rawData.splitUserPercent < 0 ||
        rawData.splitUserPercent > 100
      ) {
        return { success: false, statusCode: 400, error: 'Percentual de divisão inválido.' };
      } else {
        patch.splitUserPercent = rawData.splitUserPercent;
      }
    }

    if ('notes' in rawData) {
      hasNotesPatch = true;
      if (rawData.notes === undefined || rawData.notes === null) {
        patch.notes = undefined;
      } else if (typeof rawData.notes !== 'string' || rawData.notes.trim().length > 500) {
        return { success: false, statusCode: 400, error: 'Observações inválidas.' };
      } else {
        patch.notes = rawData.notes.trim() || undefined;
      }
    }

    let futureTxs: TransactionEntity[] = [];
    if (applyToFutureRecurrences && this.hasValidSeriesId(tx.parentRecurrenceId)) {
      const seriesCandidates = this.data.transactions.filter(
        (t) => this.belongsToSameSeriesScope(tx, t) && this.isFutureOrCurrentSeriesOccurrence(tx, t)
      );
      for (const candidate of seriesCandidates) {
        if (!this.canAccessTransaction(userId, candidate)) {
          return {
            success: false,
            statusCode: 403,
            error: 'Sem permissão para alterar todas as ocorrências desta série.',
          };
        }
      }
      futureTxs = seriesCandidates;
    }

    const affectedIds = new Set<string>([tx.id, ...futureTxs.map((f) => f.id)]);
    const prevSnapshot = this.data.transactions.map((t) =>
      affectedIds.has(t.id) ? structuredClone(t) : t
    );

    const canPropagateCategory =
      patch.categoryId === undefined ||
      patch.categoryId === '' ||
      this.data.categories.some((c) => c.id === patch.categoryId && c.userId === userId);
    const canPropagateAccount =
      patch.accountId === undefined ||
      patch.accountId === '' ||
      this.data.accounts.some((a) => a.id === patch.accountId && a.userId === userId);

    for (const f of futureTxs) {
      if (f.id === tx.id) continue;
      if (patch.description !== undefined) f.description = patch.description;
      if (patch.amountCents !== undefined) f.amountCents = patch.amountCents;
      if (patch.categoryId !== undefined && (canPropagateCategory || f.categoryId === tx.categoryId)) {
        f.categoryId = patch.categoryId;
      }
      if (patch.accountId !== undefined && (canPropagateAccount || f.accountId === tx.accountId)) {
        f.accountId = patch.accountId;
      }
    }

    if (patch.description !== undefined) tx.description = patch.description;
    if (patch.amountCents !== undefined) tx.amountCents = patch.amountCents;
    if (patch.type !== undefined) tx.type = patch.type;
    if (patch.categoryId !== undefined) tx.categoryId = patch.categoryId;
    if (patch.accountId !== undefined) tx.accountId = patch.accountId;
    if (hasTargetAccountPatch) tx.targetAccountId = patch.targetAccountId ?? null;
    if (patch.dueDate !== undefined) tx.dueDate = patch.dueDate;
    if (hasPaymentDatePatch) tx.paymentDate = patch.paymentDate ?? null;
    if (patch.status !== undefined) tx.status = patch.status;
    if (patch.paidByUserId !== undefined) tx.paidByUserId = patch.paidByUserId;
    if (hasSplitTypePatch) tx.splitType = patch.splitType;
    if (hasSplitPercentPatch) tx.splitUserPercent = patch.splitUserPercent;
    if (hasNotesPatch) tx.notes = patch.notes;

    try {
      this.saveOrThrow();
    } catch {
      this.data.transactions = prevSnapshot;
      return {
        success: false,
        statusCode: 500,
        error: 'Erro ao persistir alterações no banco de dados.',
      };
    }

    return { success: true, statusCode: 200, data: tx };
  }

  public updateTransaction(
    userId: string,
    id: string,
    data: Partial<TransactionEntity>,
    applyToFutureRecurrences: boolean = false
  ): TransactionEntity | null {
    const res = this.updateTransactionDetailed(userId, id, data, applyToFutureRecurrences);
    return res.success && res.data ? res.data : null;
  }

  public deleteTransactionDetailed(
    userId: string,
    id: string,
    deleteFutureRecurrences: boolean = false
  ): UpdateEntityResult<{ deletedCount: number }> {
    const target = this.data.transactions.find((t) => t.id === id);
    if (!target || !this.canAccessTransaction(userId, target)) {
      return { success: false, statusCode: 404, error: 'Lançamento não encontrado.' };
    }

    const idsToDelete = new Set<string>([target.id]);
    if (deleteFutureRecurrences && this.hasValidSeriesId(target.parentRecurrenceId)) {
      const seriesCandidates = this.data.transactions.filter(
        (t) => this.belongsToSameSeriesScope(target, t) && this.isFutureOrCurrentSeriesOccurrence(target, t)
      );
      for (const candidate of seriesCandidates) {
        if (!this.canAccessTransaction(userId, candidate)) {
          return {
            success: false,
            statusCode: 403,
            error: 'Sem permissão para excluir todas as ocorrências desta série.',
          };
        }
        idsToDelete.add(candidate.id);
      }
    }

    const prevTransactions = this.data.transactions.slice();
    this.data.transactions = this.data.transactions.filter((t) => !idsToDelete.has(t.id));

    try {
      this.saveOrThrow();
    } catch {
      this.data.transactions = prevTransactions;
      return {
        success: false,
        statusCode: 500,
        error: 'Erro ao persistir exclusão no banco de dados.',
      };
    }

    return { success: true, statusCode: 200, data: { deletedCount: idsToDelete.size } };
  }

  public deleteTransaction(userId: string, id: string, deleteFutureRecurrences: boolean = false): boolean {
    const res = this.deleteTransactionDetailed(userId, id, deleteFutureRecurrences);
    return res.success;
  }

  // --- Seed inicial de demonstração opcional ---
  public seedDemoData(userId: string): void {
    // Limpa dados anteriores do usuário
    this.data.transactions = this.data.transactions.filter((t) => t.userId !== userId);
    this.data.caixinhas = this.data.caixinhas.filter((c) => c.userId !== userId);

    const accounts = this.getAccounts(userId);
    const mainAcc = accounts[0] || this.createAccount(userId, {
      name: 'Nubank Principal',
      institution: 'Nubank',
      type: 'checking',
      initialBalanceCents: 320000,
      color: '#06B6D4',
      isDefault: true,
    });

    const cats = this.getCategories(userId);
    const catAlim = cats.find((c) => c.name === 'Alimentação') || cats[0];
    const catMor = cats.find((c) => c.name === 'Moradia') || cats[0];
    const catTrans = cats.find((c) => c.name === 'Transporte') || cats[0];
    const catSal = cats.find((c) => c.name === 'Salário') || cats[0];
    const catAss = cats.find((c) => c.name === 'Assinaturas') || cats[0];

    const today = new Date();
    const currY = today.getFullYear();
    const currM = String(today.getMonth() + 1).padStart(2, '0');
    const month = `${currY}-${currM}`;

    // Lançamentos reais do mês
    this.createTransaction(userId, {
      description: 'Salário Mensal',
      amountCents: 580000,
      type: 'income',
      categoryId: catSal.id,
      accountId: mainAcc.id,
      dueDate: `${month}-05`,
      paymentDate: `${month}-05`,
      status: 'received',
      visibility: 'personal',
    });

    this.createTransaction(userId, {
      description: 'Aluguel do Mês',
      amountCents: 210000,
      type: 'expense',
      categoryId: catMor.id,
      accountId: mainAcc.id,
      dueDate: `${month}-10`,
      paymentDate: `${month}-10`,
      status: 'paid',
      visibility: 'shared',
      paidByUserId: userId,
      splitType: 'equal',
      splitUserPercent: 50,
    });

    this.createTransaction(userId, {
      description: 'Supermercado da Quinzena',
      amountCents: 85040,
      type: 'expense',
      categoryId: catAlim.id,
      accountId: mainAcc.id,
      dueDate: `${month}-12`,
      paymentDate: `${month}-12`,
      status: 'paid',
      visibility: 'shared',
      paidByUserId: userId,
      splitType: 'equal',
      splitUserPercent: 50,
    });

    this.createTransaction(userId, {
      description: 'Conta de Energia Elétrica',
      amountCents: 18450,
      type: 'expense',
      categoryId: catMor.id,
      accountId: mainAcc.id,
      dueDate: `${month}-22`,
      paymentDate: null,
      status: 'pending',
      visibility: 'shared',
      paidByUserId: userId,
    });

    this.createTransaction(userId, {
      description: 'Netflix e Spotify',
      amountCents: 7990,
      type: 'expense',
      categoryId: catAss.id,
      accountId: mainAcc.id,
      dueDate: `${month}-18`,
      paymentDate: `${month}-18`,
      status: 'paid',
      visibility: 'personal',
    });

    this.createTransaction(userId, {
      description: 'Combustível Posto Shell',
      amountCents: 22000,
      type: 'expense',
      categoryId: catTrans.id,
      accountId: mainAcc.id,
      dueDate: `${month}-15`,
      paymentDate: `${month}-15`,
      status: 'paid',
      visibility: 'personal',
    });

    // Caixinhas
    this.createCaixinha(userId, {
      name: 'Reserva de Emergência',
      institution: 'Nubank Caixinhas',
      currentBalanceCents: 1850000,
      targetAmountCents: 3000000,
      lastUpdateDate: `${month}-01`,
      yieldRule: 'cdi',
      cdiPercentage: 100,
      visibility: 'shared',
      notes: '6 meses de contas fixas guardados a 100% do CDI',
    });

    this.createCaixinha(userId, {
      name: 'Viagem de Férias',
      institution: 'Inter Meu Porquinho',
      currentBalanceCents: 640000,
      targetAmountCents: 1200000,
      lastUpdateDate: `${month}-01`,
      yieldRule: 'cdi',
      cdiPercentage: 105,
      visibility: 'shared',
      notes: 'Para viagem do casal no próximo ano',
    });

    // Orçamentos
    this.setBudget(userId, month, catAlim.id, 120000);
    this.setBudget(userId, month, catMor.id, 240000);
    this.setBudget(userId, month, catTrans.id, 40000);
    this.setBudget(userId, month, catAss.id, 10000);

    this.save();
  }
}

function hashSessionToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function prepareDatabaseImport(raw: unknown): DatabaseSchema {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Banco inválido.');
  const data = raw as Record<string, unknown>;
  const keys = Object.keys(EMPTY_DB);
  if (keys.some(key => !Array.isArray(data[key])) ||
      Object.keys(data).some(key => !keys.includes(key) && key !== 'idempotency' && key !== 'plans' && key !== 'comparators')) {
    throw new Error('Coleções do banco inválidas.');
  }
  if (data.comparators !== undefined && !Array.isArray(data.comparators)) throw new Error('Comparadores inválidos.');
  if (data.plans !== undefined && !Array.isArray(data.plans)) throw new Error('Planos inválidos.');
  if (data.idempotency !== undefined &&
      (!data.idempotency || typeof data.idempotency !== 'object' || Array.isArray(data.idempotency))) {
    throw new Error('Registro de idempotência inválido.');
  }
  const result = structuredClone(data) as unknown as DatabaseSchema;
  result.sessions = (data.sessions as Array<Partial<SessionEntity> & { token?: string }>).map(session => {
    if (!session || typeof session.userId !== 'string' || typeof session.expiresAt !== 'string' ||
        !Number.isFinite(Date.parse(session.expiresAt)) ||
        !result.users.some(user => user.id === session.userId) ||
        (session.token !== undefined && session.tokenHash !== undefined)) {
      throw new Error('Sessão inválida.');
    }
    const tokenHash = typeof session.token === 'string' && /^[a-f0-9]{64}$/i.test(session.token)
      ? hashSessionToken(session.token)
      : session.tokenHash;
    if (!tokenHash || !/^[a-f0-9]{64}$/.test(tokenHash)) throw new Error('Token de sessão inválido.');
    return { userId: session.userId, expiresAt: session.expiresAt, tokenHash };
  });
  return result;
}

export function emptyDatabase(): DatabaseSchema {
  return structuredClone(EMPTY_DB);
}

const snapshots = new AsyncLocalStorage<Database>();
let localDatabase: Database | undefined;
if (process.env.TWO_FINANCE_STORAGE !== 'postgres') localDatabase = new Database();

export function withDatabaseSnapshot<T>(
  snapshot: DatabaseSchema,
  onWrite: () => void,
  run: (database: Database) => T,
): T {
  const database = new Database(snapshot, onWrite);
  return snapshots.run(database, () => run(database));
}

export function hasDatabaseSnapshot(): boolean {
  return snapshots.getStore() !== undefined;
}

export const db = new Proxy({} as Database, {
  get(_target, property) {
    const database = snapshots.getStore() ?? localDatabase;
    if (!database) throw new Error('Banco PostgreSQL fora do contexto da requisição.');
    const value = Reflect.get(database, property, database);
    return typeof value === 'function' ? value.bind(database) : value;
  },
});
