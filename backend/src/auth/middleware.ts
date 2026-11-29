import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { AppError } from '../errors.js';
import type { Store, UserRecord } from '../types.js';

export const sessionCookie = 'shamba_session';
export interface RequestAuth { user: UserRecord; ownerId: string }
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { auth?: RequestAuth }
  }
}

export function createRequireAuth(store: Store, jwtSecret: string) {
  return async (request: Request, _response: Response, next: NextFunction) => {
    try {
      const token = request.cookies?.[sessionCookie] as string | undefined;
      if (!token) throw new AppError(401, 'sign_in_required');
      const decoded = jwt.verify(token, jwtSecret);
      if (typeof decoded === 'string' || typeof decoded.sub !== 'string' || typeof decoded.ver !== 'number') {
        throw new AppError(401, 'sign_in_required');
      }
      const user = await store.findUserById(decoded.sub);
      if (!user || user.token_version !== decoded.ver) throw new AppError(401, 'sign_in_required');
      request.auth = { user, ownerId: user.owner_id };
      next();
    } catch (error) {
      next(error instanceof AppError ? error : new AppError(401, 'sign_in_required'));
    }
  };
}
