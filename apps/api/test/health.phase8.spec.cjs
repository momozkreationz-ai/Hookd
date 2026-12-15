const test = require('node:test');
const assert = require('node:assert/strict');
const { HealthController } = require('../dist/health/health.controller');

function fixture({ databaseFails = false, redisFails = false } = {}) {
  const prisma = {
    $queryRaw: async () => {
      if (databaseFails) throw new Error('database connection details must not leak');
      return [{ value: 1 }];
    },
  };
  const analysisQueue = {
    checkConnection: async () => {
      if (redisFails) throw new Error('redis connection details must not leak');
    },
  };
  return new HealthController(prisma, analysisQueue);
}

test('liveness remains independent of dependency availability', async () => {
  const controller = fixture({ databaseFails: true, redisFails: true });
  assert.deepEqual(controller.getLiveness(), { status: 'ok', service: 'hookd-api' });
});

test('readiness requires both PostgreSQL and Redis', async () => {
  const controller = fixture();
  assert.deepEqual(await controller.getReadiness(), {
    status: 'ready',
    dependencies: { database: 'connected', redis: 'connected' },
  });
});

test('readiness returns a sanitized 503 when PostgreSQL is unavailable', async () => {
  const controller = fixture({ databaseFails: true });
  await assert.rejects(
    () => controller.getReadiness(),
    error => error.getStatus() === 503
      && error.response.status === 'not_ready'
      && error.response.dependencies.database === 'unavailable'
      && !JSON.stringify(error.response).includes('connection details'),
  );
});

test('readiness returns a sanitized 503 when Redis is unavailable', async () => {
  const controller = fixture({ redisFails: true });
  await assert.rejects(
    () => controller.getReadiness(),
    error => error.getStatus() === 503
      && error.response.status === 'not_ready'
      && error.response.dependencies.database === 'connected'
      && error.response.dependencies.redis === 'unavailable'
      && !JSON.stringify(error.response).includes('connection details'),
  );
});
