import { Module } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { PaymentWebhookController } from './payment-webhook.controller';
import { PaymentProviderRegistry } from './payment-provider';
import { EmailModule } from '../email/email.module';
import { NotificationDeliveryService } from './notification-delivery.service';

@Module({
  imports: [EmailModule],
  controllers: [BillingController, PaymentWebhookController],
  providers: [
    BillingService,
    NotificationDeliveryService,
    AccessTokenGuard,
    { provide: PaymentProviderRegistry, useFactory: () => new PaymentProviderRegistry([]) },
  ],
  exports: [BillingService, PaymentProviderRegistry],
})
export class BillingModule {}
