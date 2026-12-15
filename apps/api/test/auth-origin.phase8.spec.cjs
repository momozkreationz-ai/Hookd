const test = require('node:test');
const assert = require('node:assert/strict');
const { AuthController } = require('../dist/auth/auth.controller');

const TRUSTED_ORIGIN = 'https://app.hookd.example';

function fixture(origin) {
  let loginCalls = 0;
  const auth = {
    login: async () => {
      loginCalls += 1;
      return {
        user: { id: 'user-1' },
        workspaces: [],
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        expiresAt: new Date(Date.now() + 60_000),
      };
    },
  };
  const controller = new AuthController(auth);
  const cookies = [];
  const request = {
    get: (name) => name.toLowerCase() === 'origin' ? origin : undefined,
  };
  const response = {
    cookie: (...args) => cookies.push(args),
  };
  return { controller, request, response, cookies, getLoginCalls: () => loginCalls };
}

test('login accepts a configured trusted browser origin', async () => {
  process.env.CORS_ORIGINS = TRUSTED_ORIGIN;
  const f = fixture(TRUSTED_ORIGIN);
  const result = await f.controller.login({ email: 'creator@example.com', password: 'a-secure-password' }, f.request, f.response);
  assert.equal(f.getLoginCalls(), 1);
  assert.equal(f.cookies.length, 1);
  assert.equal(f.cookies[0][0], 'hookd_refresh');
  assert.equal(result.accessToken, 'access-token');
  assert.equal(Object.hasOwn(result, 'refreshToken'), false);
});

test('login rejects an untrusted origin before creating a session', async () => {
  process.env.CORS_ORIGINS = TRUSTED_ORIGIN;
  const f = fixture('https://attacker.example');
  await assert.rejects(
    () => f.controller.login({ email: 'creator@example.com', password: 'a-secure-password' }, f.request, f.response),
    (error) => error.getStatus() === 403,
  );
  assert.equal(f.getLoginCalls(), 0);
  assert.equal(f.cookies.length, 0);
});

test('login rejects malformed and opaque browser origins', async () => {
  process.env.CORS_ORIGINS = TRUSTED_ORIGIN;
  for (const origin of ['not-a-url', 'null']) {
    const f = fixture(origin);
    await assert.rejects(
      () => f.controller.login({ email: 'creator@example.com', password: 'a-secure-password' }, f.request, f.response),
      (error) => error.getStatus() === 403,
    );
    assert.equal(f.getLoginCalls(), 0);
  }
});

test('requests without an Origin header remain available to non-browser clients', async () => {
  process.env.CORS_ORIGINS = TRUSTED_ORIGIN;
  const f = fixture(undefined);
  await f.controller.login({ email: 'creator@example.com', password: 'a-secure-password' }, f.request, f.response);
  assert.equal(f.getLoginCalls(), 1);
  assert.equal(f.cookies.length, 1);
});
