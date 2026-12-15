const test = require('node:test');
const assert = require('node:assert/strict');
const { AuthController } = require('../dist/auth/auth.controller');

const TRUSTED_ORIGIN = 'https://app.hookd.example';

function fixture(origin) {
  const calls = { register: 0, refresh: 0, logout: 0, verifyMfa: 0, confirmRequiredMfaSetup: 0 };
  const auth = {
    register: async () => {
      calls.register += 1;
      return { user: { id: 'user-1' }, workspaces: [], accessToken: 'access-token', refreshToken: 'refresh-token', expiresAt: new Date(Date.now() + 60_000) };
    },
    refresh: async () => {
      calls.refresh += 1;
      return { accessToken: 'new-access-token', refreshToken: 'rotated-refresh-token', expiresAt: new Date(Date.now() + 60_000) };
    },
    logout: async () => { calls.logout += 1; return { success: true }; },
    completeMfaLogin: async () => { calls.verifyMfa += 1; return { accessToken: 'mfa-access', refreshToken: 'mfa-refresh', expiresAt: new Date(Date.now() + 60_000) }; },
    completeRequiredMfaSetup: async () => { calls.confirmRequiredMfaSetup += 1; return { accessToken: 'setup-access', refreshToken: 'setup-refresh', expiresAt: new Date(Date.now() + 60_000) }; },
  };
  const controller = new AuthController(auth);
  const request = {
    get: (name) => name.toLowerCase() === 'origin' ? origin : undefined,
    cookies: { hookd_refresh: 'refresh-token' },
  };
  const response = {
    cookie: () => {},
    clearCookie: () => {},
  };
  return { controller, request, response, calls };
}

test('registration rejects an untrusted browser origin before creating an account', async () => {
  process.env.CORS_ORIGINS = TRUSTED_ORIGIN;
  const f = fixture('https://attacker.example');
  await assert.rejects(() => f.controller.register({}, f.request, f.response), (error) => error.getStatus() === 403);
  assert.equal(f.calls.register, 0);
});

test('refresh rejects an untrusted browser origin before rotating a session', async () => {
  process.env.CORS_ORIGINS = TRUSTED_ORIGIN;
  const f = fixture('https://attacker.example');
  await assert.rejects(() => f.controller.refresh(f.request, f.response), (error) => error.getStatus() === 403);
  assert.equal(f.calls.refresh, 0);
});

test('logout rejects an untrusted browser origin before revoking a session', async () => {
  process.env.CORS_ORIGINS = TRUSTED_ORIGIN;
  const f = fixture('https://attacker.example');
  await assert.rejects(() => f.controller.logout(f.request, f.response), (error) => error.getStatus() === 403);
  assert.equal(f.calls.logout, 0);
});

test('trusted origins can refresh and revoke their own cookie-backed sessions', async () => {
  process.env.CORS_ORIGINS = TRUSTED_ORIGIN;
  const refresh = fixture(TRUSTED_ORIGIN);
  await refresh.controller.refresh(refresh.request, refresh.response);
  assert.equal(refresh.calls.refresh, 1);

  const logout = fixture(TRUSTED_ORIGIN);
  await logout.controller.logout(logout.request, logout.response);
  assert.equal(logout.calls.logout, 1);
});

test('MFA login verification rejects an untrusted origin before issuing a session cookie', async () => {
  process.env.CORS_ORIGINS = TRUSTED_ORIGIN;
  const f = fixture('https://attacker.example');
  await assert.rejects(
    () => f.controller.verifyMfa({ challengeToken: 'challenge', code: '123456' }, f.request, f.response),
    (error) => error.getStatus() === 403,
  );
  assert.equal(f.calls.verifyMfa, 0);
});

test('required MFA enrollment completion rejects an untrusted origin before issuing a session cookie', async () => {
  process.env.CORS_ORIGINS = TRUSTED_ORIGIN;
  const f = fixture('https://attacker.example');
  await assert.rejects(
    () => f.controller.confirmRequiredMfaSetup({ setupToken: 'setup', code: '123456' }, f.request, f.response),
    (error) => error.getStatus() === 403,
  );
  assert.equal(f.calls.confirmRequiredMfaSetup, 0);
});

test('trusted origins can complete MFA login and required enrollment', async () => {
  process.env.CORS_ORIGINS = TRUSTED_ORIGIN;
  const login = fixture(TRUSTED_ORIGIN);
  await login.controller.verifyMfa({ challengeToken: 'challenge', code: '123456' }, login.request, login.response);
  assert.equal(login.calls.verifyMfa, 1);

  const setup = fixture(TRUSTED_ORIGIN);
  await setup.controller.confirmRequiredMfaSetup({ setupToken: 'setup', code: '123456' }, setup.request, setup.response);
  assert.equal(setup.calls.confirmRequiredMfaSetup, 1);
});

test('cookie-backed routes reject malformed and path-bearing trusted-origin lookalikes', async () => {
  process.env.CORS_ORIGINS = TRUSTED_ORIGIN;
  for (const origin of [`${TRUSTED_ORIGIN}/attacker-path`, 'not-a-url', 'null', 'https://app.hookd.example.evil.test']) {
    const f = fixture(origin);
    await assert.rejects(() => f.controller.refresh(f.request, f.response), (error) => error.getStatus() === 403, origin);
    assert.equal(f.calls.refresh, 0, origin);
  }
});
