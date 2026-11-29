import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { MemoryStore } from './memoryStore.js';

const store = new MemoryStore();
const ownerId = randomUUID();
await store.createOwner({
  id: ownerId,
  name: 'Test farmer',
  contact: 'e2e@farm.test',
  password_hash: await bcrypt.hash('e2e-password-123', 12),
  language: 'en',
  farm: { id: randomUUID(), name: 'E2E Farm' }
});
const app = createApp(store, { jwtSecret: 'e2e-test-session-secret-minimum-32-characters-long', nodeEnv: 'test' });
const server = app.listen(3000, '0.0.0.0', () => console.info('Test API is ready.'));
const stop = () => server.close(() => process.exit(0));
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
