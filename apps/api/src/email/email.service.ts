import { Injectable, ServiceUnavailableException } from '@nestjs/common';

@Injectable()
export class EmailService {
  async send(to: string, subject: string, html: string, idempotencyKey: string): Promise<void> {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM;
    if (!apiKey || !from) {
      throw new ServiceUnavailableException('Email delivery is not configured');
    }
    if (!idempotencyKey || idempotencyKey.length > 256) {
      throw new ServiceUnavailableException('A valid email idempotency key is required');
    }

    let response: Response;
    try {
      response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({ from, to: [to], subject, html }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new ServiceUnavailableException('Email delivery request failed or timed out');
    }
    if (!response.ok) throw new ServiceUnavailableException('Email delivery failed');
  }
}
