const test = require('node:test');
const assert = require('node:assert/strict');
const { BillingService } = require('../dist/billing/billing.service');

function fixture(role = 'OWNER') {
  const calls = [];
  const prisma = {
    $executeRawUnsafe: async (sql, ...args) => { calls.push({ kind: 'execute', sql, args }); return 1; },
    $queryRawUnsafe: async (sql, ...args) => {
      calls.push({ kind: 'query', sql, args });
      if (sql.includes('FROM workspace_memberships')) return [{ role, name: 'Studio' }];
      if (sql.includes('FROM billing_plans WHERE code')) return [{ id: 'plan-1', code: args[0], price_minor: args[0] === 'free' ? 0n : null, currency: null }];
      if (sql.includes('FROM workspace_subscriptions')) return [];
      if (sql.includes('FROM billing_plans WHERE is_active')) return [];
      if (sql.includes('FROM usage_events')) return [];
      if (sql.includes('FROM onboarding_states')) return [{ completed_steps: ['connect_youtube'], completed_at: null }];
      return [];
    },
    $transaction: async callback => callback(prisma),
  };
  return { service: new BillingService(prisma), prisma, calls };
}

test('paid plans fail closed when price and provider are not configured', async () => {
  const { service, calls } = fixture();
  await assert.rejects(() => service.changePlan('user-1', 'workspace-1', 'creator'), /not yet priced/);
  assert.equal(calls.some(c => c.sql.includes('INSERT INTO workspace_subscriptions')), false);
});

test('billing mutations require workspace owner or administrator', async () => {
  const { service } = fixture('EDITOR');
  await assert.rejects(() => service.changePlan('user-1', 'workspace-1', 'free'), /administrator role required/);
});

test('usage events use idempotency keys and reject invalid quantities', async () => {
  const { service, calls } = fixture();
  const result = await service.recordUsage({
    workspaceId: 'workspace-1', metric: 'research.search', quantity: 2, source: 'intelligence',
    idempotencyKey: 'research-123', periodStart: new Date('2026-12-01T00:00:00Z'),
    periodEnd: new Date('2027-01-01T00:00:00Z'),
  });
  assert.equal(result.recorded, true);
  assert.ok(calls.some(c => c.sql.includes('ON CONFLICT (idempotency_key) DO NOTHING')));
  await assert.rejects(() => service.recordUsage({
    workspaceId: 'workspace-1', metric: 'research.search', quantity: 0, source: 'intelligence',
    idempotencyKey: 'bad', periodStart: new Date('2026-12-01T00:00:00Z'),
    periodEnd: new Date('2027-01-01T00:00:00Z'),
  }), /positive integer quantity/);
});

test('onboarding exposes only the supported checklist steps', async () => {
  const { service } = fixture();
  const result = await service.getOnboarding('user-1', 'workspace-1');
  assert.equal(result.steps.length, 4);
  assert.equal(result.steps[0].key, 'connect_youtube');
  assert.equal(result.steps[0].completed, true);
  assert.equal(result.steps[1].completed, false);
});

test('workspace membership is required before reading billing data', async () => {
  const { service, prisma } = fixture();
  prisma.$queryRawUnsafe = async sql => sql.includes('FROM workspace_memberships') ? [] : [];
  await assert.rejects(() => service.getBilling('other-user', 'workspace-1'), /Workspace not found/);
});
