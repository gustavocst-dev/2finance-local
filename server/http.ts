import express, { type RequestHandler } from 'express';
import { apiErrorHandler, apiRouter } from './routes/api.js';
import { checkPostgres, createPostgresPool, postgresRequests } from './postgres.js';
import { googleChallenge, verifyGoogleSignIn } from './googleAuth.js';

const safePostgresCodes = new Set([
  '28P01', '28000', '42501', '42P01', '53300', '57P03',
  'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET',
  'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_HAS_EXPIRED',
]);

export async function createApiApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  // Rotas de API
  const preventCaching: RequestHandler = (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  };
  const apiNotFound: RequestHandler = (_req, res) => {
    res.status(404).json({ error: 'Rota de API não encontrada.' });
  };
  const storage = process.env.TWO_FINANCE_STORAGE || 'json';
  if (!['json', 'postgres'].includes(storage)) throw new Error('Modo de armazenamento inválido.');
  app.use('/api', preventCaching, express.json({ limit: '1mb' }));
  app.get('/api/auth/google/challenge', googleChallenge);
  app.post(['/api/auth/google', '/api/auth/google/link'], verifyGoogleSignIn);
  if (storage === 'postgres') {
    const pool = createPostgresPool();
    pool.on('error', () => console.error('Conexão PostgreSQL indisponível.'));
    try {
      await checkPostgres(pool);
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      const diagnosis = typeof code === 'string' && safePostgresCodes.has(code) ? code : 'unclassified';
      console.error('Falha ao iniciar armazenamento PostgreSQL:', diagnosis);
      await pool.end();
      throw new Error('O armazenamento PostgreSQL não pôde ser inicializado.', { cause: diagnosis });
    }
    app.use('/api', postgresRequests(pool));
  }
  app.use('/api', apiRouter, apiNotFound, apiErrorHandler);

  return app;
}
