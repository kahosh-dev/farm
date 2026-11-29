import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  FRONTEND_ORIGIN: z.string().url().default('http://localhost:5173')
});

export type AppEnvironment = z.infer<typeof envSchema>;
export function readEnvironment(input: NodeJS.ProcessEnv = process.env): AppEnvironment {
  return envSchema.parse(input);
}
