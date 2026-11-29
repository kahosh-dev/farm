import { z } from 'zod';
import type { Language } from '@shamba/shared';

const accountUserSchema = z.object({
  id: z.string().uuid(), name: z.string(), contact: z.string(), role: z.enum(['owner', 'helper']),
  owner_id: z.string().uuid(), language: z.enum(['en', 'sw'])
});
const farmSchema = z.object({ id: z.string().uuid(), name: z.string(), location: z.string().nullable(), phone: z.string().nullable() });
const sessionSchema = z.object({ user: accountUserSchema, farm: farmSchema });
const helpersSchema = z.object({ helpers: z.array(accountUserSchema) });
export type AccountUser = z.infer<typeof accountUserSchema>;
export type AccountFarm = z.infer<typeof farmSchema>;
export type AccountSession = z.infer<typeof sessionSchema>;

export class AccountApiError extends Error {
  constructor(public readonly code: string, public readonly status: number) {
    super(code);
    this.name = 'AccountApiError';
  }
}

async function parseSession(response: Response): Promise<AccountSession> {
  let body: unknown;
  try { body = await response.json(); } catch { throw new AccountApiError('server_unavailable', response.status); }
  if (!response.ok) {
    const code = typeof body === 'object' && body !== null && 'code' in body && typeof body.code === 'string' ? body.code : 'server_unavailable';
    throw new AccountApiError(code, response.status);
  }
  const parsed = sessionSchema.safeParse(body);
  if (!parsed.success) throw new AccountApiError('server_unavailable', response.status);
  return parsed.data;
}

export async function getAccountSession(): Promise<AccountSession> {
  return parseSession(await fetch('/api/auth/me', { credentials: 'include', headers: { Accept: 'application/json' } }));
}

export async function signIn(contact: string, password: string): Promise<AccountSession> {
  return parseSession(await fetch('/api/auth/login', {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ contact, password })
  }));
}

export async function registerAccount(input: { name: string; contact: string; password: string; farmName: string; language: Language }): Promise<AccountSession> {
  return parseSession(await fetch('/api/auth/register', {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input)
  }));
}

export async function getHelpers(): Promise<AccountUser[]> {
  const response = await fetch('/api/auth/helpers', { credentials: 'include', headers: { Accept: 'application/json' } });
  let body: unknown;
  try { body = await response.json(); } catch { throw new AccountApiError('server_unavailable', response.status); }
  if (!response.ok) {
    const code = typeof body === 'object' && body !== null && 'code' in body && typeof body.code === 'string' ? body.code : 'server_unavailable';
    throw new AccountApiError(code, response.status);
  }
  const parsed = helpersSchema.safeParse(body);
  if (!parsed.success) throw new AccountApiError('server_unavailable', response.status);
  return parsed.data.helpers;
}

export async function createHelperAccount(input: { name: string; contact: string; password: string; language: Language }): Promise<AccountUser> {
  const response = await fetch('/api/auth/helpers', {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input)
  });
  let body: unknown;
  try { body = await response.json(); } catch { throw new AccountApiError('server_unavailable', response.status); }
  if (!response.ok) {
    const code = typeof body === 'object' && body !== null && 'code' in body && typeof body.code === 'string' ? body.code : 'server_unavailable';
    throw new AccountApiError(code, response.status);
  }
  if (typeof body !== 'object' || body === null || !('user' in body)) throw new AccountApiError('server_unavailable', response.status);
  const parsed = accountUserSchema.safeParse(body.user);
  if (!parsed.success) throw new AccountApiError('server_unavailable', response.status);
  return parsed.data;
}

export async function signOut(): Promise<void> {
  const response = await fetch('/api/auth/logout', { method: 'POST', credentials: 'include', headers: { Accept: 'application/json' } });
  if (!response.ok) throw new AccountApiError('server_unavailable', response.status);
}
