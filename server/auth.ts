/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Request, Response, NextFunction } from 'express';
import { db, UserEntity } from './db.js';

export interface AuthenticatedRequest extends Request {
  user?: UserEntity;
  token?: string;
}

export function readBearerToken(header: string | undefined): string | null {
  return /^Bearer +([a-f0-9]{64}) *$/i.exec(header ?? '')?.[1] ?? null;
}

export function authMiddleware(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const token = readBearerToken(req.headers.authorization);
  if (!token) {
    return res.status(401).json({ error: 'Não autenticado. Faça login para continuar.' });
  }

  const user = db.getUserByToken(token);

  if (!user) {
    return res.status(401).json({ error: 'Sessão expirada ou inválida. Faça login novamente.' });
  }

  req.user = user;
  req.token = token;
  next();
}
