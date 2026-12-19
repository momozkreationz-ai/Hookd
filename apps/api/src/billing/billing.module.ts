import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { PaymentWebhookController } from './payment-webhook.controller';
import { PaymentProviderRegistry } from './payment-provider';
import { EmailModule } from '../email/email.module';
import { NotificationDeliveryService } from './notification-delivery.service';
import { WorkerHealthService } from './worker-health.service';

@Module({
  imports: [EmailModule, AuthModule],
  controllers: [BillingController, PaymentWebhookController],
  providers: [
    BillingService,
    WorkerHealthService,
    NotificationDeliveryService,
    { provide: PaymentProviderRegistry, useFactory: () => new PaymentProviderRegistry([]) },
  ],
  exports: [BillingService, PaymentProviderRegistry, WorkerHealthService],
})
export class BillingModule {}
