/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './server/http.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65_535) {
  throw new Error('A variável PORT deve indicar uma porta válida.');
}
const HOST = '127.0.0.1';
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = await createApiApp();
  app.get('/projetos', (req, res) => {
    const { search } = new URL(req.originalUrl, 'http://localhost');
    res.redirect(307, '/planejar/projetos' + search);
  });

  if (!isProd) {
    // Monta o middleware do Vite no Express em modo de desenvolvimento
    const vite = await createViteServer({
      server: { middlewareMode: true, port: PORT, host: HOST },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Modo de produção: serve os estáticos de dist/
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`2Finance Server running on http://${HOST}:${PORT}`);
  });
}

void startServer().catch(error => {
  console.error(error instanceof Error ? error.message : 'Falha na inicialização.');
  process.exitCode = 1;
});
