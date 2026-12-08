/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Limitador de tentativas em memória (Sliding Window).
 *
 * LIMITAÇÃO ARQUITETURAL:
 * Armazena contadores exclusivamente na memória do processo Node.js atual.
 * Em ambiente com múltiplas instâncias/réplicas horizontais ou após reinício do servidor,
 * os contadores não são compartilhados nem persistidos.
 * Deve ser substituído por armazenamento compartilhado (ex.: Redis ou tabela/RPC no Supabase)
 * após a migração para produção distribuída.
 */

interface AttemptBucket {
  timestamps: number[];
  blockedUntil?: number;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export class InMemoryRateLimiter {
  private buckets = new Map<string, AttemptBucket>();
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly blockDurationMs: number;

  constructor(options: { maxAttempts: number; windowMs: number; blockDurationMs?: number }) {
    this.maxAttempts = options.maxAttempts;
    this.windowMs = options.windowMs;
    this.blockDurationMs = options.blockDurationMs ?? options.windowMs;
  }

  private prune(key: string, now: number): AttemptBucket {
    const bucket = this.buckets.get(key) || { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < this.windowMs);
    if (bucket.blockedUntil && bucket.blockedUntil <= now) {
      bucket.blockedUntil = undefined;
    }
    return bucket;
  }

  public check(key: string): RateLimitCheckResult {
    const now = Date.now();
    const bucket = this.prune(key, now);

    if (bucket.blockedUntil && bucket.blockedUntil > now) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.blockedUntil - now) / 1000)),
      };
    }

    if (bucket.timestamps.length >= this.maxAttempts) {
      const oldest = bucket.timestamps[0] ?? now;
      const retryMs = Math.max(1000, this.windowMs - (now - oldest));
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryMs / 1000),
      };
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.maxAttempts - bucket.timestamps.length),
      retryAfterSeconds: 0,
    };
  }

  public recordFailure(key: string): RateLimitCheckResult {
    const now = Date.now();
    const bucket = this.prune(key, now);
    bucket.timestamps.push(now);

    if (bucket.timestamps.length >= this.maxAttempts) {
      bucket.blockedUntil = now + this.blockDurationMs;
    }

    this.buckets.set(key, bucket);
    this.cleanupIfOversized(now);

    return this.check(key);
  }

  public recordAttempt(key: string): RateLimitCheckResult {
    return this.recordFailure(key);
  }

  public reset(key: string): void {
    this.buckets.delete(key);
  }

  private cleanupIfOversized(now: number): void {
    if (this.buckets.size <= 5000) return;
    for (const [k, b] of this.buckets.entries()) {
      const hasRecent = b.timestamps.some((ts) => now - ts < this.windowMs);
      const isBlocked = b.blockedUntil && b.blockedUntil > now;
      if (!hasRecent && !isBlocked) {
        this.buckets.delete(k);
      }
    }
  }
}

// Limitadores dedicados para endpoints críticos (em memória do processo)
export const registerByIpLimiter = new InMemoryRateLimiter({
  maxAttempts: 20,
  windowMs: 15 * 60 * 1000,
});

export const assistantChatByUserLimiter = new InMemoryRateLimiter({
  maxAttempts: 30,
  windowMs: 60 * 1000,
});

export const statementParseByUserLimiter = new InMemoryRateLimiter({
  maxAttempts: 10,
  windowMs: 60 * 1000,
});

export const loginByIdentifierLimiter = new InMemoryRateLimiter({
  maxAttempts: 5,
  windowMs: 15 * 60 * 1000, // 15 minutos
  blockDurationMs: 15 * 60 * 1000,
});

export const loginByIpLimiter = new InMemoryRateLimiter({
  maxAttempts: 25,
  windowMs: 15 * 60 * 1000,
  blockDurationMs: 15 * 60 * 1000,
});

export const joinSpaceByUserLimiter = new InMemoryRateLimiter({
  maxAttempts: 5,
  windowMs: 15 * 60 * 1000,
  blockDurationMs: 15 * 60 * 1000,
});

export const joinSpaceByIpLimiter = new InMemoryRateLimiter({
  maxAttempts: 20,
  windowMs: 15 * 60 * 1000,
  blockDurationMs: 15 * 60 * 1000,
});
