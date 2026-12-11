const test = require('node:test');
const assert = require('node:assert/strict');
const { AccessTokenGuard } = require('../dist/auth/access-token.guard');

function fixture({ payload = { sub: 'user-1', email: 'creator@example.com', sid: 'session-1' }, activeSession = { id: 'session-1' }, verifyError } = {}) {
  let queriedWhere;
  const jwt = {
    verifyAsync: async () => {
      if (verifyError) throw verifyError;
      return payload;
    },
  };
  const prisma = {
    userSession: {
      findFirst: async ({ where }) => {
        queriedWhere = where;
        return activeSession;
      },
    },
  };
  const request = { headers: { authorization: 'Bearer signed-access-token' } };
  const context = { switchToHttp: () => ({ getRequest: () => request }) };
  return { guard: new AccessTokenGuard(jwt, prisma), context, request, getQueriedWhere: () => queriedWhere };
}

test('accepts an access token only when its server-side session is active', async () => {
  const f = fixture();
  assert.equal(await f.guard.canActivate(f.context), true);
  assert.deepEqual(f.request.user, { sub: 'user-1', email: 'creator@example.com' });
  assert.equal(f.getQueriedWhere().id, 'session-1');
  assert.equal(f.getQueriedWhere().userId, 'user-1');
  assert.equal(f.getQueriedWhere().revokedAt, null);
  assert.ok(f.getQueriedWhere().expiresAt.gt instanceof Date);
});

test('rejects access tokens whose session has been revoked or expired', async () => {
  const f = fixture({ activeSession: null });
  await assert.rejects(
    () => f.guard.canActivate(f.context),
    (error) => error.getStatus() === 401,
  );
  assert.equal(f.request.user, undefined);
});

test('rejects legacy or malformed access tokens without a session identifier', async () => {
  const f = fixture({ payload: { sub: 'user-1', email: 'creator@example.com' } });
  await assert.rejects(
    () => f.guard.canActivate(f.context),
    (error) => error.getStatus() === 401,
  );
  assert.equal(f.getQueriedWhere(), undefined);
});

test('rejects invalid JWTs before querying session storage', async () => {
  const f = fixture({ verifyError: new Error('invalid signature') });
  await assert.rejects(
    () => f.guard.canActivate(f.context),
    (error) => error.getStatus() === 401,
  );
  assert.equal(f.getQueriedWhere(), undefined);
});
