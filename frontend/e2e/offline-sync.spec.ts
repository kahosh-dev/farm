import { expect, test } from '@playwright/test';
import type { Buffer } from 'node:buffer';
import { readFile } from 'node:fs/promises';

type RepositoryExports = typeof import('../src/db/repositories');

test('offline entries survive reload, sync automatically, and reach a second profile', async ({ browser, baseURL }) => {
  const firstContext = await browser.newContext({ serviceWorkers: 'block' });
  const firstPage = await firstContext.newPage();
  const cache = new Map<string, { status: number; headers: Record<string, string>; body: Buffer }>();
  const cacheTasks: Promise<void>[] = [];
  firstPage.on('response', (response) => {
    if (!response.url().startsWith(baseURL!) || response.url().includes('/api/')) return;
    cacheTasks.push((async () => {
      try {
        const headers = { ...response.headers() };
        delete headers['content-encoding'];
        delete headers['content-length'];
        delete headers['transfer-encoding'];
        cache.set(response.url(), { status: response.status(), headers, body: await response.body() });
      } catch { /* An in-flight dev-server response may finish while the test changes connectivity. */ }
    })());
  });

  await firstPage.goto('/');
  await expect(firstPage.locator('.onboarding-page')).toBeVisible();
  await firstPage.locator('#farm-name').fill('Offline Farm');
  await firstPage.getByRole('button', { name: 'Continue' }).click();
  await firstPage.locator('#group-name').fill('Test Layers');
  await firstPage.locator('#group-count').fill('8');
  await firstPage.getByRole('button', { name: 'Continue' }).click();
  await firstPage.getByRole('button', { name: 'Skip this step' }).click();
  await expect(firstPage.locator('.app-shell')).toBeVisible();
  const login = await firstPage.evaluate(async () => {
    const response = await fetch('/api/auth/login', {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contact: 'e2e@farm.test', password: 'e2e-password-123' })
    });
    if (!response.ok) return false;
    const session = await response.json() as { user: Record<string, unknown>; farm: Record<string, unknown> };
    const viteImport = new Function('path', 'return import(path)') as (path: string) => Promise<typeof import('../src/auth/connectFarm')>;
    const { linkLocalFarmToAccount } = await viteImport('/src/auth/connectFarm.ts');
    await linkLocalFarmToAccount(session.user as Parameters<typeof linkLocalFarmToAccount>[0], session.farm as Parameters<typeof linkLocalFarmToAccount>[1]);
    window.dispatchEvent(new Event('online'));
    return true;
  });
  expect(login).toBe(true);
  await expect.poll(() => firstPage.evaluate(async () => {
    const viteImport = new Function('path', 'return import(path)') as (path: string) => Promise<RepositoryExports>;
    const { listPendingOutbox } = await viteImport('/src/db/repositories.ts');
    return (await listPendingOutbox()).length;
  })).toBe(0);

  // Load the same repository modules while online so their app-shell responses can be replayed offline.
  await firstPage.evaluate(async () => {
    const viteImport = new Function('path', 'return import(path)') as (path: string) => Promise<RepositoryExports>;
    const { EntryRepository } = await viteImport('/src/db/repositories.ts');
    (window as unknown as { entryRepository: InstanceType<typeof EntryRepository> }).entryRepository = new EntryRepository();
  });
  await Promise.all(cacheTasks);
  expect(cache.size).toBeGreaterThan(3);

  let offline = false;
  await firstPage.route('**/*', async (route) => {
    if (!offline) return route.continue();
    if (route.request().url().includes('/api/')) return route.abort();
    const cached = cache.get(route.request().url());
    if (!cached) return route.abort();
    return route.fulfill(cached);
  });
  offline = true;
  await firstContext.setOffline(true);

  const inserted = await firstPage.evaluate(async () => {
    const repository = (window as unknown as { entryRepository: { save: (data: Record<string, unknown>) => Promise<unknown>; list: () => Promise<unknown[]> } }).entryRepository;
    const date = '2026-11-28';
    await repository.save({ type: 'eggs', date, quantity: 18, unit: 'eggs' });
    await repository.save({ type: 'milk', date, quantity: 6, unit: 'litres' });
    await repository.save({ type: 'feed', date, quantity: 2, unit: 'bags' });
    await repository.save({ type: 'money_in', date, amount_kes: 900 });
    await repository.save({ type: 'money_out', date, amount_kes: 250 });
    return (await repository.list()).length;
  });
  expect(inserted).toBe(5);

  await firstPage.reload({ waitUntil: 'domcontentloaded' });
  await expect(firstPage.locator('.app-shell')).toBeVisible();
  const afterReload = await firstPage.evaluate(async () => {
    const viteImport = new Function('path', 'return import(path)') as (path: string) => Promise<RepositoryExports>;
    const { EntryRepository, listPendingOutbox } = await viteImport('/src/db/repositories.ts');
    return { entries: (await new EntryRepository().list()).length, pending: (await listPendingOutbox()).length };
  });
  expect(afterReload).toEqual({ entries: 5, pending: 5 });

  offline = false;
  await firstContext.setOffline(false);
  // Force the browser's reconnect signal for consistent network-emulation behavior across headless builds.
  await firstPage.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => firstPage.evaluate(async () => {
    const viteImport = new Function('path', 'return import(path)') as (path: string) => Promise<RepositoryExports>;
    const { listPendingOutbox } = await viteImport('/src/db/repositories.ts');
    return (await listPendingOutbox()).length;
  })).toBe(0);

  // A separate browser context has a separate origin storage partition, like a different farmer's phone.
  const secondContext = await browser.newContext({ serviceWorkers: 'block' });
  await secondContext.addCookies(await firstContext.cookies());
  const secondPage = await secondContext.newPage();
  await secondPage.goto('/');
  await expect.poll(() => secondPage.evaluate(async () => {
    const viteImport = new Function('path', 'return import(path)') as (path: string) => Promise<RepositoryExports>;
    const { EntryRepository } = await viteImport('/src/db/repositories.ts');
    return (await new EntryRepository().list()).length;
  })).toBe(5);

  await secondContext.close();
  await firstContext.close();
});

test('mobile first-run setup can add an entry and undo it within ten seconds', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('.onboarding-page')).toBeVisible();
  await page.locator('#farm-name').fill('Kijani Mobile Farm');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.locator('#group-name').fill('Layers');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Skip this step' }).click();
  await expect(page.locator('.app-shell')).toBeVisible();

  await page.getByRole('button', { name: 'Eggs' }).click();
  await page.locator('#entry-quantity').fill('12');
  await page.locator('.entry-form').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toContainText('Record saved on this phone');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.undo-toast')).toHaveCount(0);
  const savedEntries = await page.evaluate(async () => {
    const viteImport = new Function('path', 'return import(path)') as (path: string) => Promise<RepositoryExports>;
    const { EntryRepository } = await viteImport('/src/db/repositories.ts');
    return (await new EntryRepository().list()).length;
  });
  expect(savedEntries).toBe(0);
  await context.close();
});

test('reports show selected periods and a downloaded backup restores on a fresh phone', async ({ browser }) => {
  const sourceContext = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const sourcePage = await sourceContext.newPage();
  await sourcePage.goto('/');
  await sourcePage.locator('#farm-name').fill('Backup Farm');
  await sourcePage.getByRole('button', { name: 'Continue' }).click();
  await sourcePage.locator('#group-name').fill('Backup Layers');
  await sourcePage.getByRole('button', { name: 'Continue' }).click();
  await sourcePage.getByRole('button', { name: 'Skip this step' }).click();
  await sourcePage.getByRole('button', { name: 'Eggs' }).click();
  await sourcePage.locator('#entry-quantity').fill('12');
  await sourcePage.locator('.entry-form').getByRole('button', { name: 'Save' }).click();
  await sourcePage.getByRole('button', { name: 'Money in' }).click();
  await sourcePage.locator('#entry-amount').fill('900');
  await sourcePage.locator('.entry-form').getByRole('button', { name: 'Save' }).click();

  await sourcePage.getByRole('button', { name: 'Reports' }).click();
  await expect(sourcePage.getByRole('heading', { name: 'Farm summary' })).toBeVisible();
  await expect(sourcePage.locator('.report-metric').first()).toContainText('12 eggs');
  await expect(sourcePage.locator('.report-money-total')).toContainText('Ksh 900');
  await sourcePage.getByRole('button', { name: 'Week' }).click();
  await expect(sourcePage.getByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'true');

  await sourcePage.getByRole('button', { name: 'Open settings' }).click();
  const downloadPromise = sourcePage.waitForEvent('download');
  await sourcePage.getByRole('button', { name: 'Download a backup' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^shamba-ledger-.*\.json$/);
  const savedPath = await download.path();
  if (!savedPath) throw new Error('The backup download did not complete.');
  const backupContents = await readFile(savedPath);
  expect(JSON.parse(backupContents.toString()).format).toBe('shamba-ledger-backup');
  await sourceContext.close();

  const restoredContext = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const restoredPage = await restoredContext.newPage();
  await restoredPage.goto('/');
  await restoredPage.locator('.backup-file-input').setInputFiles({ name: 'farm-backup.json', mimeType: 'application/json', buffer: backupContents });
  await restoredPage.getByRole('button', { name: 'Add records from backup' }).click();
  await expect(restoredPage.locator('.app-shell')).toBeVisible();
  await expect(restoredPage.locator('.brand')).toContainText('Backup Farm');
  await restoredPage.getByRole('button', { name: 'Animals' }).click();
  await expect(restoredPage.getByRole('heading', { name: 'Backup Layers' })).toBeVisible();
  await restoredContext.close();
});

test('installed app shell opens from the service worker without internet', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'allow', viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto('/');
  const manifest = await page.evaluate(async () => await (await fetch('/manifest.webmanifest')).json() as { display: string; icons: Array<{ sizes: string }> });
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.map((icon) => icon.sizes)).toContain('512x512');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect(page.locator('.onboarding-page')).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.evaluate(() => {
    const installEvent = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
    };
    installEvent.prompt = async () => undefined;
    installEvent.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'test' });
    window.dispatchEvent(installEvent);
  });
  await page.getByRole('button', { name: 'Install app' }).click();
  await expect(page.getByText('Shamba Ledger is installed on this phone.')).toBeVisible();

  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('.onboarding-page')).toBeVisible();
  await expect(page.locator('.onboarding-topline')).toContainText('Shamba Ledger');
  await context.close();
});
