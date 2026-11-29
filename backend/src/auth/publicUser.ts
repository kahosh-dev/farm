import type { PublicUser, UserRecord } from '../types.js';

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    name: user.name,
    contact: user.contact,
    role: user.role,
    owner_id: user.owner_id,
    language: user.language
  };
}
