import { randomBytes } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { InMemoryRateLimiter } from './rateLimiter.js';

export interface GoogleIdentity {
  subject: string;
  email: string;
  name: string;
}

const client = new OAuth2Client({ transporterOptions: { timeout: 5000, retry: false } });
const nonceLifetimeMs = 5 * 60 * 1000;
const attempts = new InMemoryRateLimiter({ maxAttempts: 20, windowMs: nonceLifetimeMs });

function configuration(req: Request) {
  const clientId = process.env.TWO_FINANCE_GOOGLE_CLIENT_ID?.trim();
  if (!clientId || !/^[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(clientId)) return null;

  try {
    const origin = new URL(process.env.TWO_FINANCE_GOOGLE_ORIGIN || 'http://127.0.0.1:3000');
    const secure = origin.protocol === 'https:';
    const local = origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname);
    if ((!secure && !local) || req.get('host') !== origin.host) return null;
    return {
      clientId,
      origin: origin.origin,
      cookieName: secure ? '__Host-twofinance_google' : 'twofinance_google_local',
      cookie: { httpOnly: true, secure, sameSite: 'strict' as const, path: '/' },
    };
  } catch {
    return null;
  }
}

export const googleChallenge: RequestHandler = (req, res) => {
  const config = configuration(req);
  const source = req.get('Sec-Fetch-Site');
  if (!config || (source && source !== 'same-origin')) {
    res.json({ enabled: false });
    return;
  }
  const nonce = randomBytes(32).toString('base64url');
  res.cookie(config.cookieName, nonce, { ...config.cookie, maxAge: nonceLifetimeMs });
  res.json({ enabled: true, clientId: config.clientId, nonce });
};

export const verifyGoogleSignIn: RequestHandler = async (req, res, next) => {
  const config = configuration(req);
  if (!config || req.get('origin') !== config.origin || !req.is('application/json')) {
    res.status(403).json({ error: 'O login com Google está indisponível neste endereço.' });
    return;
  }
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  const limit = attempts.check(key);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSeconds));
    res.status(429).json({ error: 'Muitas tentativas. Aguarde antes de continuar.' });
    return;
  }
  attempts.recordAttempt(key);

  const credential = req.body?.credential;
  const nonce = req.headers.cookie?.split(/;\s*/).find(value => value.startsWith(config.cookieName + '='))
    ?.slice(config.cookieName.length + 1);
  res.clearCookie(config.cookieName, config.cookie);
  try {
    if (typeof credential !== 'string' || credential.length > 8192 ||
        !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential) || !nonce) throw new Error();
    const ticket = await client.verifyIdToken({ idToken: credential, audience: config.clientId });
    const payload = ticket.getPayload() as (ReturnType<typeof ticket.getPayload> & { nonce?: string });
    const ageMs = payload && Date.now() - payload.iat * 1000;
    if (!payload || payload.nonce !== nonce || ageMs === undefined ||
        !Number.isFinite(ageMs) || ageMs < -30_000 || ageMs > nonceLifetimeMs ||
        !payload.sub || payload.sub.length > 255 || payload.email_verified !== true ||
        !payload.email || payload.email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(payload.email)) {
      throw new Error();
    }
    const identity: GoogleIdentity = {
      subject: payload.sub,
      email: payload.email.trim().toLowerCase(),
      name: payload.name?.trim().slice(0, 100) || payload.email.split('@')[0].slice(0, 100),
    };
    res.locals.googleIdentity = identity;
  } catch {
    res.status(401).json({ error: 'Não foi possível validar o login com Google. Tente novamente.' });
    return;
  }
  next();
};
