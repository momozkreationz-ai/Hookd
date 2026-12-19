import { expect, test } from '@playwright/test';
const popupUrl = 'http://127.0.0.1:4179/popup.html';
const workspaceA = { id: 'workspace-a', name: 'Primary workspace', role: 'OWNER' };
const workspaceB = { id: 'workspace-b', name: 'Client workspace', role: 'EDITOR' };
const session = {
  accessToken: 'test-access-token',
  user: { email: 'extension-test@example.invalid' },
  workspaces: [workspaceA, workspaceB],
};

async function openPopup(page: import('@playwright/test').Page, initialValues: Record<string, unknown> = {}) {
  await page.addInitScript((seed: Record<string, unknown>) => {
    const prefix = 'hookd-test-storage:';
    const values: Record<string, unknown> = window.name.startsWith(prefix)
      ? JSON.parse(window.name.slice(prefix.length)) as Record<string, unknown>
      : seed;
    const persist = () => { window.name = prefix + JSON.stringify(values); };
    Object.defineProperty(window, 'chrome', {
      configurable: true,
      value: {
        storage: {
          session: {
            get: async (keys: string[]) => Object.fromEntries(keys.filter(key => key in values).map(key => [key, values[key]])),
            set: async (next: Record<string, unknown>) => { Object.assign(values, next); persist(); },
            clear: async () => { for (const key of Object.keys(values)) delete values[key]; persist(); },
          },
        },
      },
    });
  }, initialValues);
  await page.goto(popupUrl);
}

async function mockWorkspaceReads(page: import('@playwright/test').Page) {
  await page.route('http://localhost:3000/api/v1/platforms/workspaces/**', async route => {
    if (route.request().url().includes('/media?')) {
      await route.fulfill({ json: { items: [] } });
    } else {
      await route.fulfill({ json: [{ platform: 'youtube', displayName: 'YouTube', state: 'NOT_CONNECTED', explanation: 'Not connected' }] });
    }
  });
}

test('renders sign-in and completes a workspace session', async ({ page }) => {
  await mockWorkspaceReads(page);
  await page.route('http://localhost:3000/api/v1/auth/login', route => route.fulfill({ json: session }));
  await openPopup(page);

  await expect(page.getByRole('heading', { name: 'Hookd Intelligence' })).toBeVisible();
  await expect(page.getByLabel('Hookd email')).toBeVisible();
  await page.getByLabel('Hookd email').fill(session.user.email);
  await page.getByLabel('Password').fill('test-only-password');
  await page.getByRole('button', { name: 'Sign in to Hookd' }).click();

  await expect(page.getByText('Signed in as extension-test@example.invalid.')).toBeVisible();
  await expect(page.getByLabel('Workspace')).toHaveValue(workspaceA.id);
  await expect(page.getByText('YouTube:')).toBeVisible();
});

test('switches workspace and signs out', async ({ page }) => {
  await mockWorkspaceReads(page);
  await openPopup(page);
  await page.evaluate(({ saved, workspaceId }) => {
    void chrome.storage.session.set({ hookdSession: saved, hookdWorkspaceId: workspaceId });
  }, { saved: session, workspaceId: workspaceA.id });
  await page.reload();

  const workspace = page.getByLabel('Workspace');
  await expect(workspace).toHaveValue(workspaceA.id);
  await workspace.selectOption(workspaceB.id);
  await expect(workspace).toHaveValue(workspaceB.id);
  await page.getByRole('button', { name: 'Sign out' }).click();

  await expect(page.getByLabel('Hookd email')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
});

test('returns an expired restored session to sign-in', async ({ page }) => {
  let unauthorizedRequests = 0;
  await page.route('http://localhost:3000/api/v1/platforms/workspaces/**', route => {
    unauthorizedRequests += 1;
    return route.fulfill({ status: 401, json: { message: 'Unauthorized' } });
  });
  await openPopup(page, { hookdSession: session, hookdWorkspaceId: workspaceA.id });

  await expect.poll(() => unauthorizedRequests).toBeGreaterThan(0);
  await expect(page.getByText('Your Hookd session has expired. Sign in again to continue.')).toBeVisible();
  await expect(page.getByLabel('Hookd email')).toBeVisible();
});
