import fs from 'node:fs';
import type { RequestHandler, Response } from 'express';
import { Pool } from 'pg';
import { withDatabaseSnapshot, type DatabaseSchema } from './db.js';

const selectState = 'SELECT payload FROM twofinance_private.app_state WHERE singleton';

export function createPostgresPool(rawUrl = process.env.TWO_FINANCE_DATABASE_URL) {
  if (!rawUrl) throw new Error('TWO_FINANCE_DATABASE_URL é obrigatória.');
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('URL PostgreSQL inválida.');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.search || url.hash) {
    throw new Error('Use uma URL PostgreSQL sem parâmetros de conexão.');
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const caPath = process.env.TWO_FINANCE_DATABASE_CA_FILE;
  const ca = process.env.TWO_FINANCE_DATABASE_CA_PEM || (caPath ? fs.readFileSync(caPath, 'utf8') : undefined);
  const insecureLocal = process.env.TWO_FINANCE_LOCAL_POSTGRES === '1';
  if (insecureLocal && !loopback) throw new Error('PostgreSQL sem TLS só é permitido em loopback.');
  return new Pool({
    connectionString: rawUrl,
    ssl: insecureLocal ? false : { rejectUnauthorized: true, ca },
    max: 8,
    connectionTimeoutMillis: 5_000,
    query_timeout: 20_000,
  });
}

export async function checkPostgres(pool: Pool) {
  const result = await pool.query(selectState);
  if (result.rowCount !== 1) throw new Error('Armazenamento PostgreSQL ainda não inicializado.');
}

type CompletedResponse = { args: unknown[]; status: number } | null;

function captureResponse(res: Response, next: () => void, timeout: number): Promise<CompletedResponse> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      res.off('close', closed);
    };
    const closed = () => {
      cleanup();
      resolve(null);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Tempo limite da requisição ao banco.'));
    }, timeout);
    res.once('close', closed);
    res.end = ((...args: unknown[]) => {
      cleanup();
      resolve({ args, status: res.statusCode });
      return res;
    }) as typeof res.end;
    try {
      next();
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

export function postgresRequests(pool: Pool): RequestHandler {
  return (req, res, next) => {
    const route = req.path.replace(/\/+$/, '').toLowerCase();
    const writes = !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      !(req.method === 'POST' && route === '/assistant/parse-statement');
    const responseTimeout = route === '/assistant/chat' ? 60_000 : writes ? 15_000 : 120_000;
    const send = res.end;
    void (async () => {
      let response: CompletedResponse;
      const handle = (data: DatabaseSchema) => {
        if (res.destroyed) return Promise.resolve({ response: null, payload: undefined });
        let dirty = false;
        return withDatabaseSnapshot(data, () => {
          if (!writes) throw new Error('Gravação em requisição somente de leitura.');
          dirty = true;
        }, async database => {
          const response = await captureResponse(res, next, responseTimeout);
          return { response, payload: dirty ? database.committedData() : undefined };
        });
      };
      if (writes) {
        const client = await pool.connect();
        let destroy = false;
        try {
          await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
          await client.query("SET LOCAL statement_timeout = '15s'");
          await client.query("SET LOCAL idle_in_transaction_session_timeout = '65s'");
          const rows = await client.query<{ payload: DatabaseSchema }>(selectState + ' FOR UPDATE');
          const state = rows.rows[0]?.payload;
          if (!state) throw new Error('Armazenamento PostgreSQL ainda não inicializado.');
          const result = await handle(state);
          response = result.response;
          if (response && response.status < 400) {
            if (result.payload !== undefined) {
              const updated = await client.query(
                'UPDATE twofinance_private.app_state SET payload = $1::jsonb WHERE singleton', [result.payload]);
              if (updated.rowCount !== 1) throw new Error('Gravação não confirmada.');
            }
            await client.query('COMMIT');
          } else {
            await client.query('ROLLBACK');
          }
        } catch (error) {
          try { await client.query('ROLLBACK'); } catch { destroy = true; }
          throw error;
        } finally {
          client.release(destroy);
        }
      } else {
        const rows = await pool.query<{ payload: DatabaseSchema }>(selectState);
        const state = rows.rows[0]?.payload;
        if (!state) throw new Error('Armazenamento PostgreSQL ainda não inicializado.');
        ({ response } = await handle(state));
      }
      res.end = send;
      if (response && !res.destroyed) Reflect.apply(send, res, response.args);
    })().catch(() => {
      res.end = send;
      if (res.destroyed || res.headersSent) return;
      for (const header of ['Content-Length', 'ETag', 'Location', 'Content-Encoding']) res.removeHeader(header);
      res.setHeader('Cache-Control', 'no-store');
      res.status(503).json({ error: 'Armazenamento temporariamente indisponível.' });
    });
  };
}
