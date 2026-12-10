import { Controller, Headers, Param, Post, RawBodyRequest, Req } from '@nestjs/common';
import type { Request } from 'express';
import { BillingService } from './billing.service';

/**
 * Public provider callback. Authentication is the provider's cryptographic signature,
 * verified against Nest's untouched raw request body inside BillingService.
 */
@Controller('billing/webhooks')
export class PaymentWebhookController {
  constructor(private readonly billing: BillingService) {}

  @Post(':providerId')
  receive(
    @Param('providerId') providerId: string,
    @Req() request: RawBodyRequest<Request>,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ) {
    return this.billing.receivePaymentWebhook(providerId, request.rawBody ?? Buffer.alloc(0), headers);
  }
}
