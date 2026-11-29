export type PublicErrorCode =
  | 'invalid_request' | 'contact_in_use' | 'sign_in_failed' | 'sign_in_required'
  | 'not_allowed' | 'record_not_found' | 'record_conflict' | 'group_not_found'
  | 'server_busy';

export class AppError extends Error {
  constructor(public readonly status: number, public readonly code: PublicErrorCode) {
    super(code);
    this.name = 'AppError';
  }
}
