import { Module } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { PaymentWebhookController } from './payment-webhook.controller';
import { PaymentProviderRegistry } from './payment-provider';

@Module({
  controllers: [BillingController, PaymentWebhookController],
  providers: [
    BillingService,
    AccessTokenGuard,
    { provide: PaymentProviderRegistry, useFactory: () => new PaymentProviderRegistry([]) },
  ],
  exports: [BillingService, PaymentProviderRegistry],
})
export class BillingModule {}
