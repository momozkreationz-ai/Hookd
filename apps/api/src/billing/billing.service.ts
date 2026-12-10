import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentProviderRegistry } from './payment-provider';

const ONBOARDING_STEPS = ['connect_youtube', 'run_first_research', 'review_first_opportunity', 'invite_team'] as const;
type OnboardingStep = typeof ONBOARDING_STEPS[number];

@Injectable()
export class BillingService {
  constructor(private readonly prisma: PrismaService, private readonly providers: PaymentProviderRegistry = new PaymentProviderRegistry()) {}

  private async membership(userId: string, workspaceId: string) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT m.role, w.name FROM workspace_memberships m JOIN workspaces w ON w.id=m.workspace_id
       WHERE m.user_id=$1::uuid AND m.workspace_id=$2::uuid AND w.status='ACTIVE' LIMIT 1`,
      userId, workspaceId,
    );
    if (!rows.length) throw new NotFoundException('Workspace not found');
    return rows[0];
  }

  private async manager(userId: string, workspaceId: string) {
    const member = await this.membership(userId, workspaceId);
    if (!['OWNER', 'ADMIN'].includes(member.role)) throw new ForbiddenException('Workspace administrator role required');
    return member;
  }

  private async ensureCatalog() {
    const plans = [
      { code: 'free', name: 'Free', description: 'Explore Hookd with a no-cost workspace.', price: 0, features: { dashboard: true, creatorIntelligence: true, uploadIntelligence: true }, limits: {} },
      { code: 'creator', name: 'Creator', description: 'For individual creators ready to grow.', price: null, features: { dashboard: true, creatorIntelligence: true, uploadIntelligence: true }, limits: {} },
      { code: 'agency', name: 'Agency', description: 'For teams managing multiple creator workspaces.', price: null, features: { dashboard: true, creatorIntelligence: true, uploadIntelligence: true, agencyWorkspace: true }, limits: {} },
    ];
    for (const plan of plans) {
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO billing_plans (code,name,description,price_minor,currency,interval,is_active,features,limits)
         VALUES ($1,$2,$3,$4,NULL,'MONTHLY',true,$5::jsonb,$6::jsonb) ON CONFLICT (code) DO NOTHING`,
        plan.code, plan.name, plan.description, plan.price, JSON.stringify(plan.features), JSON.stringify(plan.limits),
      );
    }
  }

  async listPlans() {
    await this.ensureCatalog();
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT code,name,description,price_minor,currency,interval,features,limits
       FROM billing_plans WHERE is_active=true ORDER BY CASE code WHEN 'free' THEN 0 WHEN 'creator' THEN 1 ELSE 2 END`,
    );
    return rows.map(p => ({ ...p, priceMinor: p.price_minor === null ? null : String(p.price_minor), price_minor: undefined }));
  }

  async getBilling(userId: string, workspaceId: string) {
    await this.membership(userId, workspaceId);
    await this.ensureCatalog();
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT s.id,s.status,s.provider,s.current_period_start,s.current_period_end,s.cancel_at_period_end,
              p.code AS plan_code,p.name AS plan_name,p.price_minor,p.currency,p.interval,p.features,p.limits
       FROM workspace_subscriptions s JOIN billing_plans p ON p.id=s.plan_id
       WHERE s.workspace_id=$1::uuid AND s.is_current=true LIMIT 1`, workspaceId,
    );
    const plans = await this.listPlans();
    if (!rows.length) return { subscription: null, plans, paymentCollectionEnabled: false };
    const s = rows[0];
    return {
      subscription: {
        id: s.id, status: s.status, provider: s.provider,
        currentPeriodStart: s.current_period_start, currentPeriodEnd: s.current_period_end,
        cancelAtPeriodEnd: s.cancel_at_period_end,
        plan: { code: s.plan_code, name: s.plan_name, priceMinor: s.price_minor === null ? null : String(s.price_minor), currency: s.currency, interval: s.interval },
        entitlements: { features: s.features, limits: s.limits },
      },
      plans, paymentCollectionEnabled: false,
    };
  }

  async assertFeature(userId: string, workspaceId: string, featureKey: string) {
    if (!/^[a-z][A-Za-z0-9]{1,79}$/.test(featureKey)) throw new BadRequestException('Invalid feature key');
    await this.membership(userId, workspaceId);
    await this.ensureCatalog();
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT COALESCE(
         (SELECT p.features FROM workspace_subscriptions s JOIN billing_plans p ON p.id=s.plan_id
          WHERE s.workspace_id=$1::uuid AND s.is_current=true AND s.status IN ('ACTIVE','TRIALING') LIMIT 1),
         (SELECT features FROM billing_plans WHERE code='free' AND is_active=true LIMIT 1),
         '{}'::jsonb
       ) AS features`, workspaceId,
    );
    const features = rows[0]?.features ?? {};
    // Missing keys remain compatible with existing workspaces; only an explicit false disables a feature.
    if (features[featureKey] === false) throw new ForbiddenException(`Your workspace plan does not include ${featureKey}.`);
    return { allowed: true, feature: featureKey };
  }

  async changePlan(userId: string, workspaceId: string, planCode: string) {
    await this.manager(userId, workspaceId);
    if (!/^[a-z0-9_-]{2,40}$/.test(planCode)) throw new BadRequestException('Invalid plan code');
    await this.ensureCatalog();
    const plans = await this.prisma.$queryRawUnsafe<any[]>(
      'SELECT * FROM billing_plans WHERE code=$1 AND is_active=true LIMIT 1', planCode,
    );
    if (!plans.length) throw new NotFoundException('Plan not found');
    const plan = plans[0];
    if (planCode !== 'free') {
      if (plan.price_minor === null || !plan.currency) throw new ConflictException('This plan is not yet priced and cannot be purchased.');
      throw new ServiceUnavailableException('No payment provider is enabled. No charge has been attempted.');
    }
    const now = new Date();
    await this.prisma.$transaction(async tx => {
      await tx.$executeRawUnsafe(
        `UPDATE workspace_subscriptions SET is_current=false,updated_at=now()
         WHERE workspace_id=$1::uuid AND is_current=true`, workspaceId,
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO workspace_subscriptions (workspace_id,plan_id,status,provider,current_period_start,is_current)
         VALUES ($1::uuid,$2::uuid,'ACTIVE','NONE',$3,true)`,
        workspaceId, plan.id, now,
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource,metadata)
         VALUES ($1::uuid,$2::uuid,'billing.plan.changed','workspace_subscription',$3::jsonb)`,
        workspaceId, userId, JSON.stringify({ planCode }),
      );
    });
    return this.getBilling(userId, workspaceId);
  }

  async receivePaymentWebhook(providerId: string, rawBody: Buffer, headers: Record<string, string | string[] | undefined>) {
    if (!rawBody?.length || rawBody.length > 1_000_000) throw new BadRequestException('A valid raw webhook body is required');
    const provider = this.providers.get(providerId);
    if (!provider) throw new ServiceUnavailableException('This payment provider is not enabled');
    // Verify the provider signature against the untouched request bytes before parsing or storing anything.
    const event = await provider.verifyWebhook(rawBody, headers);
    if (event.provider !== provider.id || !event.externalEventId || event.externalEventId.length > 180 ||
        !event.eventType || event.eventType.length > 120) {
      throw new BadRequestException('The verified webhook event is invalid');
    }
    const inserted = await this.prisma.$executeRawUnsafe(
      `INSERT INTO payment_webhook_events (provider,external_event_id,event_type,payload,signature_verified)
       VALUES ($1,$2,$3,$4::jsonb,true) ON CONFLICT (provider,external_event_id) DO NOTHING`,
      provider.id, event.externalEventId, event.eventType, JSON.stringify(event.payload),
    );
    // Event-specific subscription/invoice transitions remain disabled until a provider-specific
    // mapping and reconciliation tests exist. Receiving an event never activates paid access.
    return { accepted: true, duplicate: inserted === 0, processed: false };
  }

  async assertUsageLimit(userId: string, workspaceId: string, metric: string, requestedQuantity = 1) {
    if (!/^[a-z][a-z0-9_.-]{1,79}$/.test(metric) || !Number.isSafeInteger(requestedQuantity) || requestedQuantity <= 0) {
      throw new BadRequestException('A valid usage metric and positive quantity are required');
    }
    await this.membership(userId, workspaceId);
    await this.ensureCatalog();
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT COALESCE(
         (SELECT p.limits FROM workspace_subscriptions s JOIN billing_plans p ON p.id=s.plan_id
          WHERE s.workspace_id=$1::uuid AND s.is_current=true AND s.status IN ('ACTIVE','TRIALING') LIMIT 1),
         (SELECT limits FROM billing_plans WHERE code='free' AND is_active=true LIMIT 1),
         '{}'::jsonb
       ) AS limits`, workspaceId,
    );
    const configuredLimit = rows[0]?.limits?.[metric];
    if (configuredLimit === undefined || configuredLimit === null) return { allowed: true, limit: null, remaining: null };
    const limit = Number(configuredLimit);
    if (!Number.isSafeInteger(limit) || limit < 0) throw new BadRequestException('The configured plan usage limit is invalid');
    const now = new Date();
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const usageRows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT COALESCE(SUM(quantity),0)::bigint AS quantity FROM usage_events
       WHERE workspace_id=$1::uuid AND metric=$2 AND period_start < $4 AND period_end > $3`,
      workspaceId, metric, periodStart, periodEnd,
    );
    const used = Number(usageRows[0]?.quantity ?? 0);
    if (used + requestedQuantity > limit) {
      throw new HttpException(`Your workspace has reached its ${metric} limit for this billing period.`, HttpStatus.TOO_MANY_REQUESTS);
    }
    return { allowed: true, limit, remaining: Math.max(0, limit - used - requestedQuantity) };
  }

  async recordUsage(input: { workspaceId: string; metric: string; quantity: number; source: string; idempotencyKey: string; periodStart: Date; periodEnd: Date; metadata?: Record<string, unknown> }) {
    if (!/^[a-z][a-z0-9_.-]{1,79}$/.test(input.metric) || !Number.isSafeInteger(input.quantity) || input.quantity <= 0) {
      throw new BadRequestException('Usage metric and positive integer quantity are required');
    }
    if (!input.idempotencyKey || input.idempotencyKey.length > 180 || input.periodEnd <= input.periodStart) {
      throw new BadRequestException('A valid idempotency key and usage period are required');
    }
    await this.ensureCatalog();
    return this.prisma.$transaction(async tx => {
      // Serialize metering per workspace so simultaneous requests cannot exceed a plan cap.
      await tx.$queryRawUnsafe('SELECT id FROM workspaces WHERE id=$1::uuid FOR UPDATE', input.workspaceId);
      const existing = await tx.$queryRawUnsafe<any[]>(
        'SELECT id FROM usage_events WHERE idempotency_key=$1 LIMIT 1', input.idempotencyKey,
      );
      if (existing.length) return { recorded: false };

      const planRows = await tx.$queryRawUnsafe<any[]>(
        `SELECT COALESCE(
           (SELECT p.limits FROM workspace_subscriptions s JOIN billing_plans p ON p.id=s.plan_id
            WHERE s.workspace_id=$1::uuid AND s.is_current=true AND s.status IN ('ACTIVE','TRIALING') LIMIT 1),
           (SELECT limits FROM billing_plans WHERE code='free' AND is_active=true LIMIT 1),
           '{}'::jsonb
         ) AS limits`, input.workspaceId,
      );
      const configuredLimit = planRows[0]?.limits?.[input.metric];
      if (configuredLimit !== undefined && configuredLimit !== null) {
        const limit = Number(configuredLimit);
        if (!Number.isSafeInteger(limit) || limit < 0) throw new BadRequestException('The configured plan usage limit is invalid');
        const usageRows = await tx.$queryRawUnsafe<any[]>(
          `SELECT COALESCE(SUM(quantity),0)::bigint AS quantity FROM usage_events
           WHERE workspace_id=$1::uuid AND metric=$2 AND period_start < $4 AND period_end > $3`,
          input.workspaceId, input.metric, input.periodStart, input.periodEnd,
        );
        if (Number(usageRows[0]?.quantity ?? 0) + input.quantity > limit) {
          throw new HttpException(`Your workspace has reached its ${input.metric} limit for this billing period.`, HttpStatus.TOO_MANY_REQUESTS);
        }
      }

      const inserted = await tx.$executeRawUnsafe(
        `INSERT INTO usage_events (workspace_id,metric,quantity,period_start,period_end,idempotency_key,source,metadata)
         VALUES ($1::uuid,$2,$3,$4,$5,$6,$7,$8::jsonb) ON CONFLICT (idempotency_key) DO NOTHING`,
        input.workspaceId, input.metric, input.quantity, input.periodStart, input.periodEnd,
        input.idempotencyKey, input.source.slice(0, 80), JSON.stringify(input.metadata ?? {}),
      );
      return { recorded: inserted === 1 };
    });
  }

  async getUsage(userId: string, workspaceId: string) {
    await this.membership(userId, workspaceId);
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT metric,COALESCE(SUM(quantity),0)::bigint AS quantity
       FROM usage_events WHERE workspace_id=$1::uuid AND period_start < $3 AND period_end > $2
       GROUP BY metric ORDER BY metric`, workspaceId, start, end,
    );
    return { periodStart: start, periodEnd: end, usage: rows.map(r => ({ metric: r.metric, quantity: String(r.quantity) })) };
  }

  async getOnboarding(userId: string, workspaceId: string) {
    await this.membership(userId, workspaceId);
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      'SELECT completed_steps,completed_at FROM onboarding_states WHERE workspace_id=$1::uuid', workspaceId,
    );
    const completed = rows[0]?.completed_steps ?? [];
    return { steps: ONBOARDING_STEPS.map(key => ({ key, completed: completed.includes(key) })), completedAt: rows[0]?.completed_at ?? null };
  }

  async completeOnboardingStep(userId: string, workspaceId: string, step: string) {
    await this.manager(userId, workspaceId);
    if (!ONBOARDING_STEPS.includes(step as OnboardingStep)) throw new BadRequestException('Unknown onboarding step');
    const steps = await this.prisma.$queryRawUnsafe<any[]>(
      `INSERT INTO onboarding_states (workspace_id,completed_steps)
       VALUES ($1::uuid,jsonb_build_array($2::text))
       ON CONFLICT (workspace_id) DO UPDATE
       SET completed_steps=(SELECT COALESCE(jsonb_agg(DISTINCT value), '[]'::jsonb)
          FROM jsonb_array_elements_text(onboarding_states.completed_steps || jsonb_build_array($2::text)) AS value),
           updated_at=now()
       RETURNING completed_steps`, workspaceId, step,
    );
    const completed = steps[0]?.completed_steps ?? [];
    const completedAt = ONBOARDING_STEPS.every(s => completed.includes(s));
    if (completedAt) {
      await this.prisma.$executeRawUnsafe(
        `UPDATE onboarding_states SET completed_at=COALESCE(completed_at,now()),updated_at=now() WHERE workspace_id=$1::uuid`, workspaceId,
      );
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO workspace_notifications (workspace_id,user_id,notification_type,channel,status,subject,body,idempotency_key)
         VALUES ($1::uuid,$2::uuid,'onboarding.completed','IN_APP','SENT','Workspace setup complete','Your Hookd workspace onboarding is complete.',$3)
         ON CONFLICT (idempotency_key) DO NOTHING`,
        workspaceId, userId, `onboarding-complete:${workspaceId}`,
      );
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO workspace_notifications (workspace_id,user_id,notification_type,channel,status,subject,body,idempotency_key)
         VALUES ($1::uuid,$2::uuid,'onboarding.completed','EMAIL','PENDING','Your Hookd workspace is ready','Your workspace setup is complete. You can now explore creator intelligence and discover your next content opportunities.',$3)
         ON CONFLICT (idempotency_key) DO NOTHING`,
        workspaceId, userId, `onboarding-complete-email:${workspaceId}:${userId}`,
      );
    }
    return this.getOnboarding(userId, workspaceId);
  }

  async listNotifications(userId: string, workspaceId: string) {
    await this.membership(userId, workspaceId);
    return this.prisma.$queryRawUnsafe<any[]>(
      `SELECT id,notification_type,channel,status,subject,body,sent_at,read_at,created_at
       FROM workspace_notifications WHERE workspace_id=$1::uuid AND (user_id IS NULL OR user_id=$2::uuid)
       ORDER BY created_at DESC LIMIT 50`, workspaceId, userId,
    );
  }

  async markNotificationRead(userId: string, workspaceId: string, notificationId: string) {
    await this.membership(userId, workspaceId);
    const changed = await this.prisma.$executeRawUnsafe(
      `UPDATE workspace_notifications SET status='READ',read_at=now()
       WHERE id=$1::uuid AND workspace_id=$2::uuid AND (user_id IS NULL OR user_id=$3::uuid)`,
      notificationId, workspaceId, userId,
    );
    if (!changed) throw new NotFoundException('Notification not found');
    return { success: true };
  }
}
