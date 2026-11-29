import { defineConfig } from '@playwright/test';
import chromiumBinary, { inflate, setupLambdaEnvironment } from '@sparticuz/chromium';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const archive = fileURLToPath(new URL('./node_modules/@sparticuz/chromium/bin/al2023.tar.br', import.meta.url));
const libraries = await inflate(archive);
setupLambdaEnvironment(join(libraries, 'lib'));
const executablePath = await chromiumBinary.executablePath();

export default defineConfig({
  testDir: './frontend/e2e',
  fullyParallel: false,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    browserName: 'chromium',
    headless: true,
    serviceWorkers: 'block',
    launchOptions: { executablePath, args: chromiumBinary.args, headless: true }
  },
  webServer: [
    {
      command: 'npm run e2e:server --workspace backend',
      url: 'http://127.0.0.1:3000/api/health',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000
    },
    {
      command: 'npm run dev --workspace frontend -- --port 5173 --strictPort',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000
    }
  ]
});
