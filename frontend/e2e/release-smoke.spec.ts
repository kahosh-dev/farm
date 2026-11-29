import { expect, test } from '@playwright/test';

test('Kiswahili mobile setup, KES entry, and language choice survive reload', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('.onboarding-page')).toBeVisible();
  await page.getByRole('button', { name: 'Kiswahili' }).click();
  await page.locator('#farm-name').fill('Shamba Kijani');
  await page.getByRole('button', { name: 'Endelea' }).click();
  await page.locator('#group-name').fill('Kuku wa mayai');
  await page.getByRole('button', { name: 'Endelea' }).click();
  await page.getByRole('button', { name: 'Ruka hatua hii' }).click();
  await expect(page.getByRole('button', { name: 'Pesa', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Pesa', exact: true }).click();
  await page.getByRole('button', { name: 'Ongeza rekodi ya pesa' }).click();
  await page.locator('#entry-amount').fill('1250');
  await page.locator('.entry-form').getByRole('button', { name: 'Hifadhi' }).click();
  await expect(page.locator('.money-summary-card')).toContainText('1,250');

  await page.reload();
  await expect(page.getByRole('button', { name: 'Pesa', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Pesa', exact: true }).click();
  await expect(page.locator('.money-summary-card')).toContainText('1,250');
  await context.close();
});

test('account check can be retried after a temporary network failure', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.route('**/api/auth/me', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'server_busy' }) }));
  await page.goto('/');
  await page.locator('#farm-name').fill('Offline Account Farm');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.locator('#group-name').fill('Offline Layers');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Skip this step' }).click();
  await page.getByRole('button', { name: 'Open settings' }).click();
  await expect(page.locator('.account-offline-retry')).toContainText('Check your internet');
  await page.unroute('**/api/auth/me');
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.locator('#account-contact')).toBeVisible();
  await context.close();
});

test('helper account can add entries but cannot create animal groups', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto('/');
  const helperContact = `helper-${Date.now()}@farm.test`;
  const ownerBootstrap = await page.evaluate(async (contact) => {
    const response = await fetch('/api/auth/register', {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Farm Owner', contact: `owner-${contact}`, password: 'safe-password-123', farmName: 'Helper Test Farm', language: 'en' })
    });
    return response.ok;
  }, helperContact);
  expect(ownerBootstrap).toBe(true);
  await page.reload();
  await expect(page.locator('.bottom-nav')).toBeVisible();
  await page.getByRole('button', { name: 'Open settings' }).click();
  await page.getByRole('button', { name: 'Add a helper' }).click();
  await page.locator('#helper-name').fill('Farm Helper');
  await page.locator('#helper-contact').fill(helperContact);
  await page.locator('#helper-password').fill('helper-password-123');
  await page.getByRole('button', { name: 'Create helper login' }).click();
  await expect(page.locator('.helper-list')).toContainText(helperContact);
  await expect(page.locator('.helper-credential')).toContainText('Initial password');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(page.locator('.helper-credential code')).toHaveText('helper-password-123');
  const helperLogin = await page.evaluate(async (contact) => {
    const response = await fetch('/api/auth/login', {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contact, password: 'helper-password-123' })
    });
    return response.ok;
  }, helperContact);
  expect(helperLogin).toBe(true);
  await page.reload();
  await expect(page.locator('.bottom-nav')).toBeVisible();
  await page.getByRole('button', { name: 'Open settings' }).click();
  await expect(page.locator('.account-connected')).toContainText('Helper');
  await page.getByRole('button', { name: 'Open settings' }).click();
  await page.locator('.bottom-nav').getByRole('button', { name: 'Animals' }).click();
  await expect(page.getByText('The farm owner manages animal groups.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add animal group' })).toHaveCount(0);

  await page.locator('.bottom-nav').getByRole('button', { name: 'Money' }).click();
  await page.getByRole('button', { name: 'Add money record' }).click();
  await page.locator('#entry-amount').fill('240');
  await page.locator('.entry-form').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.undo-toast')).toHaveCount(0);
  await expect.poll(() => page.evaluate(async () => {
    const viteImport = new Function('path', 'return import(path)') as (path: string) => Promise<typeof import('../src/db/repositories')>;
    const { listPendingOutbox } = await viteImport('/src/db/repositories.ts');
    return (await listPendingOutbox()).length;
  })).toBe(0);
  await context.close();
});

test('new farm owner can register and sync existing local records', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto('/');
  await page.locator('#farm-name').fill('Local Account Farm');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.locator('#group-name').fill('Local Layers');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Skip this step' }).click();
  await page.getByRole('button', { name: 'Open settings' }).click();
  await page.getByRole('button', { name: 'New to Shamba Ledger? Create an account' }).click();
  await page.locator('#account-name').fill('Local Owner');
  await page.locator('#account-contact').fill(`owner-${Date.now()}@farm.test`);
  await page.locator('#account-password').fill('safe-password-123');
  await page.getByRole('button', { name: 'Create farm account' }).click();
  await expect(page.locator('.account-connected').getByRole('status')).toContainText('Connected');

  await expect.poll(() => page.evaluate(async () => {
    const viteImport = new Function('path', 'return import(path)') as (path: string) => Promise<typeof import('../src/db/repositories')>;
    const { listPendingOutbox } = await viteImport('/src/db/repositories.ts');
    return (await listPendingOutbox()).length;
  })).toBe(0);

  const otherContext = await browser.newContext({ serviceWorkers: 'block' });
  const otherPage = await otherContext.newPage();
  await otherPage.goto('/');
  const otherContact = `other-${Date.now()}@farm.test`;
  const registration = await otherPage.evaluate(async (contact) => {
    const response = await fetch('/api/auth/register', {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Other Owner', contact, password: 'safe-password-123', farmName: 'Other Farm', language: 'en' })
    });
    return response.ok;
  }, otherContact);
  expect(registration).toBe(true);
  const otherAccountCookies = await otherContext.cookies();
  await otherContext.close();

  await context.setOffline(true);
  await page.evaluate(async () => {
    const viteImport = new Function('path', 'return import(path)') as (path: string) => Promise<typeof import('../src/db/repositories')>;
    const { GroupRepository } = await viteImport('/src/db/repositories.ts');
    await new GroupRepository().save({ name: 'Unsynced local group', species: 'chicken', kind: 'layers', start_count: 3, start_date: '2026-11-28' });
  });
  await context.addCookies(otherAccountCookies);
  await context.setOffline(false);
  await page.reload();
  await page.getByRole('button', { name: 'Open settings' }).click();
  await expect(page.locator('.account-warning')).toContainText('different farm account');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(300);
  expect(await page.evaluate(async () => {
    const viteImport = new Function('path', 'return import(path)') as (path: string) => Promise<typeof import('../src/db/repositories')>;
    const { listPendingOutbox } = await viteImport('/src/db/repositories.ts');
    return (await listPendingOutbox()).length;
  })).toBe(1);
  await context.close();
});
