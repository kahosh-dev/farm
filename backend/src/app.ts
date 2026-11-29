import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type ErrorRequestHandler, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { AppError } from './errors.js';
import { asyncHandler } from './http.js';
import { createRequireAuth, sessionCookie } from './auth/middleware.js';
import { helperSchema, loginSchema, registerSchema } from './auth/schemas.js';
import { toPublicUser } from './auth/publicUser.js';
import { pushBodySchema, parseChange } from './sync/schemas.js';
import type { Store, UserRecord } from './types.js';

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
export interface AppOptions {
  jwtSecret: string;
  nodeEnv?: string;
  frontendOrigin?: string;
}

function cleanContact(contact: string): string {
  return contact.trim().replace(/\s+/g, '').toLocaleLowerCase('en');
}
function cookieOptions(isProduction: boolean) {
  return { httpOnly: true, secure: isProduction, sameSite: isProduction ? 'none' as const : 'lax' as const, path: '/', maxAge: SESSION_MS };
}
function issueSession(response: Response, user: UserRecord, secret: string, isProduction: boolean): void {
  const token = jwt.sign({ sub: user.id, ver: user.token_version }, secret, { expiresIn: '30d' });
  response.cookie(sessionCookie, token, cookieOptions(isProduction));
}
function allowedOrigin(origin: string | undefined, configuredOrigin: string, isProduction: boolean): boolean {
  if (!origin) return true;
  if (origin === configuredOrigin) return true;
  if (!isProduction && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) return true;
  return false;
}

export function createApp(store: Store, options: AppOptions) {
  const app = express();
  const isProduction = options.nodeEnv === 'production';
  const frontendOrigin = options.frontendOrigin ?? 'http://localhost:5173';
  const requireAuth = createRequireAuth(store, options.jwtSecret);

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({
    credentials: true,
    origin(origin, callback) {
      if (allowedOrigin(origin, frontendOrigin, isProduction)) callback(null, true);
      else callback(new AppError(403, 'not_allowed'));
    }
  }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_request, response) => response.json({ status: 'ok' }));

  const loginLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 8,
    standardHeaders: true,
    legacyHeaders: false,
    message: { code: 'sign_in_failed' }
  });

  app.post('/api/auth/register', asyncHandler(async (request, response) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) throw new AppError(400, 'invalid_request');
    const input = parsed.data;
    const contact = cleanContact(input.contact);
    const existing = await store.findUserByContact(contact);
    if (existing) throw new AppError(409, 'contact_in_use');
    const user = await store.createOwner({
      id: randomUUID(), name: input.name, contact, password_hash: await bcrypt.hash(input.password, 12),
      language: input.language, farm: { id: randomUUID(), name: input.farmName }
    });
    issueSession(response, user, options.jwtSecret, isProduction);
    response.status(201).json({ user: toPublicUser(user), farm: await store.getFarm(user.owner_id) });
  }));

  app.post('/api/auth/login', loginLimit, asyncHandler(async (request, response) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) throw new AppError(400, 'invalid_request');
    const user = await store.findUserByContact(cleanContact(parsed.data.contact));
    if (!user || !(await bcrypt.compare(parsed.data.password, user.password_hash))) throw new AppError(401, 'sign_in_failed');
    issueSession(response, user, options.jwtSecret, isProduction);
    response.json({ user: toPublicUser(user), farm: await store.getFarm(user.owner_id) });
  }));

  app.post('/api/auth/logout', asyncHandler(async (request, response) => {
    const token = request.cookies?.[sessionCookie] as string | undefined;
    if (token) {
      try {
        const decoded = jwt.verify(token, options.jwtSecret);
        if (typeof decoded !== 'string' && typeof decoded.sub === 'string') await store.revokeUserTokens(decoded.sub);
      } catch { /* Clearing the cookie is enough when a session has expired. */ }
    }
    response.clearCookie(sessionCookie, { ...cookieOptions(isProduction), maxAge: undefined });
    response.status(204).end();
  }));

  app.get('/api/auth/me', requireAuth, asyncHandler(async (request, response) => {
    const user = request.auth!.user;
    response.json({ user: toPublicUser(user), farm: await store.getFarm(user.owner_id) });
  }));

  app.get('/api/auth/helpers', requireAuth, asyncHandler(async (request, response) => {
    if (request.auth!.user.role !== 'owner') throw new AppError(403, 'not_allowed');
    response.json({ helpers: await store.listHelpers(request.auth!.ownerId) });
  }));

  app.post('/api/auth/helpers', requireAuth, asyncHandler(async (request, response) => {
    if (request.auth!.user.role !== 'owner') throw new AppError(403, 'not_allowed');
    const parsed = helperSchema.safeParse(request.body);
    if (!parsed.success) throw new AppError(400, 'invalid_request');
    const input = parsed.data;
    const user = await store.createHelper({
      id: randomUUID(), name: input.name, contact: cleanContact(input.contact),
      password_hash: await bcrypt.hash(input.password, 12), language: input.language,
      owner_id: request.auth!.ownerId
    });
    response.status(201).json({ user: toPublicUser(user) });
  }));

  app.post('/api/sync/push', requireAuth, asyncHandler(async (request, response) => {
    const body = pushBodySchema.safeParse(request.body);
    if (!body.success) throw new AppError(400, 'invalid_request');
    const results: Array<{ item_id: string | null; accepted: boolean; reason?: string; server_seq?: number }> = [];
    for (const raw of body.data.items) {
      const parsed = parseChange(raw);
      if (!parsed.success) {
        const itemId = z.string().uuid().safeParse((raw as { item_id?: unknown } | null)?.item_id);
        results.push({ item_id: itemId.success ? itemId.data : null, accepted: false, reason: 'invalid_record' });
        continue;
      }
      try {
        const isOwner = request.auth!.user.role === 'owner';
        if (!isOwner && (parsed.data.entity !== 'entries' || parsed.data.operation !== 'upsert')) {
          throw new AppError(403, 'not_allowed');
        }
        const saved = await store.applyChange(request.auth!.ownerId, parsed.data, isOwner);
        results.push({ item_id: parsed.data.item_id, accepted: true, server_seq: saved.server_seq });
      } catch (error) {
        const reason = error instanceof AppError ? error.code : 'server_busy';
        results.push({ item_id: parsed.data.item_id, accepted: false, reason });
      }
    }
    response.json({ results });
  }));

  app.get('/api/sync/pull', requireAuth, asyncHandler(async (request, response) => {
    const since = request.query.since === undefined ? 0 : Number(request.query.since);
    if (!Number.isSafeInteger(since) || since < 0) throw new AppError(400, 'invalid_request');
    const { changes, cursor } = await store.pullChanges(request.auth!.ownerId, since, 500);
    response.json({ changes, cursor });
  }));

  app.use((_request, _response, next) => next(new AppError(404, 'record_not_found')));
  const errorHandler: ErrorRequestHandler = (error: unknown, _request: Request, response: Response, _next) => {
    void _next;
    if (error instanceof AppError) return response.status(error.status).json({ code: error.code });
    if (error instanceof SyntaxError) return response.status(400).json({ code: 'invalid_request' });
    return response.status(500).json({ code: 'server_busy' });
  };
  app.use(errorHandler);
  return app;
}
