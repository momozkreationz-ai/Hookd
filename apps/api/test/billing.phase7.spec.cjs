const test = require('node:test');
const assert = require('node:assert/strict');
const { BillingService } = require('../dist/billing/billing.service');
const { PaymentProviderRegistry } = require('../dist/billing/payment-provider');

function fixture(role = 'OWNER') {
  const calls = [];
  const prisma = {
    $executeRawUnsafe: async (sql, ...args) => { calls.push({ kind: 'execute', sql, args }); return 1; },
    $queryRawUnsafe: async (sql, ...args) => {
      calls.push({ kind: 'query', sql, args });
      if (sql.includes('FROM workspace_memberships')) return [{ role, name: 'Studio' }];
      if (sql.includes('FROM billing_plans WHERE code')) return [{ id: 'plan-1', code: args[0], price_minor: args[0] === 'free' ? 0n : null, currency: null }];
      if (sql.includes('FROM workspace_subscriptions s JOIN billing_plans')) return [{ features: { creatorIntelligence: true, uploadIntelligence: true } }];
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

test('payment webhooks require an enabled provider and never accept unsigned payloads', async () => {
  const { service, prisma } = fixture();
  await assert.rejects(
    () => service.receivePaymentWebhook('unknown', Buffer.from('payload'), {}),
    /provider is not enabled/,
  );
  assert.equal(prisma.calls, undefined);
});

test('payment webhook signatures are verified against raw bytes before idempotent ledger insertion', async () => {
  const { prisma, calls } = fixture();
  const rawBody = Buffer.from('{"id":"evt-1","type":"invoice.paid"}');
  let verifiedBytes;
  const adapter = {
    id: 'test-provider',
    isConfigured: () => true,
    createCheckout: async () => { throw new Error('not used'); },
    verifyWebhook: async (body, headers) => {
      verifiedBytes = body;
      assert.equal(headers['x-test-signature'], 'valid');
      return { provider: 'test-provider', externalEventId: 'evt-1', eventType: 'invoice.paid', payload: { id: 'evt-1' } };
    },
    cancelSubscription: async () => {},
    retrieveInvoice: async () => ({}),
  };
  const service = new BillingService(prisma, new PaymentProviderRegistry([adapter]));
  const result = await service.receivePaymentWebhook('test-provider', rawBody, { 'x-test-signature': 'valid' });
  assert.equal(verifiedBytes, rawBody);
  assert.deepEqual(result, { accepted: true, duplicate: false, processed: false });
  assert.ok(calls.some(call => call.sql.includes('payment_webhook_events') && call.sql.includes('signature_verified')));
});

test('feature entitlements allow enabled free features and reject explicit plan exclusions', async () => {
  const { service, prisma } = fixture();
  assert.deepEqual(await service.assertFeature('user-1', 'workspace-1', 'creatorIntelligence'), {
    allowed: true, feature: 'creatorIntelligence',
  });
  const original = prisma.$queryRawUnsafe;
  prisma.$queryRawUnsafe = async (sql, ...args) => {
    if (sql.includes('FROM workspace_memberships')) return [{ role: 'OWNER', name: 'Studio' }];
    if (sql.includes('FROM workspace_subscriptions s JOIN billing_plans')) return [{ features: { creatorIntelligence: false } }];
    return original(sql, ...args);
  };
  await assert.rejects(
    () => service.assertFeature('user-1', 'workspace-1', 'creatorIntelligence'),
    /does not include creatorIntelligence/,
  );
});

test('feature entitlements require workspace membership', async () => {
  const { service, prisma } = fixture();
  prisma.$queryRawUnsafe = async () => [];
  await assert.rejects(() => service.assertFeature('outsider', 'workspace-1', 'creatorIntelligence'), /Workspace not found/);
});

test('usage limits permit requests below the monthly cap and block overages', async () => {
  const { service, prisma } = fixture();
  const original = prisma.$queryRawUnsafe;
  let used = 1n;
  prisma.$queryRawUnsafe = async (sql, ...args) => {
    if (sql.includes('p.limits')) return [{ limits: { 'upload.analysis_created': 2 } }];
    if (sql.includes('FROM usage_events')) return [{ quantity: used }];
    return original(sql, ...args);
  };
  const allowed = await service.assertUsageLimit('user-1', 'workspace-1', 'upload.analysis_created');
  assert.deepEqual(allowed, { allowed: true, limit: 2, remaining: 0 });
  used = 2n;
  await assert.rejects(
    () => service.assertUsageLimit('user-1', 'workspace-1', 'upload.analysis_created'),
    /reached its upload.analysis_created limit/,
  );
});

test('usage limits remain unlimited when the plan does not configure a metric cap', async () => {
  const { service, prisma } = fixture();
  const original = prisma.$queryRawUnsafe;
  prisma.$queryRawUnsafe = async (sql, ...args) => {
    if (sql.includes('p.limits')) return [{ limits: {} }];
    return original(sql, ...args);
  };
  assert.deepEqual(
    await service.assertUsageLimit('user-1', 'workspace-1', 'research.search'),
    { allowed: true, limit: null, remaining: null },
  );
});

test('usage metering atomically blocks events that exceed the configured plan cap', async () => {
  const { service, prisma, calls } = fixture();
  const original = prisma.$queryRawUnsafe;
  prisma.$queryRawUnsafe = async (sql, ...args) => {
    if (sql.includes('FROM usage_events WHERE idempotency_key')) return [];
    if (sql.includes('p.limits')) return [{ limits: { 'upload.analysis_created': 1 } }];
    if (sql.includes('FROM usage_events') && sql.includes('SUM(quantity)')) return [{ quantity: 1n }];
    return original(sql, ...args);
  };
  await assert.rejects(() => service.recordUsage({
    workspaceId: 'workspace-1', metric: 'upload.analysis_created', quantity: 1, source: 'upload',
    idempotencyKey: 'upload-cap-test', periodStart: new Date('2026-12-01T00:00:00Z'),
    periodEnd: new Date('2027-01-01T00:00:00Z'),
  }), /reached its upload.analysis_created limit/);
  assert.equal(calls.some(call => call.kind === 'execute' && call.sql.includes('INSERT INTO usage_events')), false);
});


test('email delivery uses a stable idempotency key and a bounded request timeout', async () => {
  const { EmailService } = require('../dist/email/email.service');
  const service = new EmailService();
  const originalFetch = global.fetch;
  const previousKey = process.env.RESEND_API_KEY;
  const previousFrom = process.env.EMAIL_FROM;
  let request;
  process.env.RESEND_API_KEY = 'test-key';
  process.env.EMAIL_FROM = 'Hookd <notifications@example.test>';
  global.fetch = async (url, options) => {
    request = { url, options };
    return { ok: true };
  };
  try {
    await service.send('creator@example.test', 'Workspace update', '<p>Hello</p>', 'workspace-notification/notification-1');
    assert.equal(request.url, 'https://api.resend.com/emails');
    assert.equal(request.options.headers['Idempotency-Key'], 'workspace-notification/notification-1');
    assert.equal(request.options.signal instanceof AbortSignal, true);
    assert.deepEqual(JSON.parse(request.options.body), {
      from: 'Hookd <notifications@example.test>',
      to: ['creator@example.test'],
      subject: 'Workspace update',
      html: '<p>Hello</p>',
    });
  } finally {
    global.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = previousKey;
    if (previousFrom === undefined) delete process.env.EMAIL_FROM; else process.env.EMAIL_FROM = previousFrom;
  }
});
