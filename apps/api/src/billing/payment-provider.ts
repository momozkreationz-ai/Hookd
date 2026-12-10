export interface CheckoutRequest {
  workspaceId: string;
  planCode: string;
  amountMinor: number;
  currency: string;
  successUrl: string;
  cancelUrl: string;
  customerEmail?: string;
  idempotencyKey: string;
}

export interface CheckoutSession {
  provider: string;
  checkoutUrl: string;
  externalSessionId: string;
  expiresAt?: Date;
}

export interface VerifiedPaymentWebhook {
  provider: string;
  externalEventId: string;
  eventType: string;
  payload: Record<string, unknown>;
}

export interface PaymentProviderAdapter {
  readonly id: string;
  isConfigured(): boolean;
  createCheckout(request: CheckoutRequest): Promise<CheckoutSession>;
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): Promise<VerifiedPaymentWebhook>;
  cancelSubscription(externalSubscriptionId: string): Promise<void>;
  retrieveInvoice(externalInvoiceId: string): Promise<Record<string, unknown>>;
}

/**
 * Provider registry deliberately starts empty. A provider must be explicitly
 * implemented, configured, and acceptance-tested before it can be registered.
 * Never add a mock or fallback adapter to production configuration.
 */
export class PaymentProviderRegistry {
  constructor(private readonly adapters: PaymentProviderAdapter[] = []) {}

  enabled(): PaymentProviderAdapter[] {
    return this.adapters.filter(adapter => adapter.isConfigured());
  }

  get(providerId: string): PaymentProviderAdapter | undefined {
    return this.enabled().find(adapter => adapter.id === providerId);
  }

  hasEnabledProvider(): boolean {
    return this.enabled().length > 0;
  }
}
