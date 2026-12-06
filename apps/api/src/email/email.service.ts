import { Injectable, ServiceUnavailableException } from '@nestjs/common';
@Injectable()
export class EmailService {
  async send(to: string, subject: string, html: string): Promise<void> {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM;
    if (!apiKey || !from) {
      if (process.env.NODE_ENV !== 'production') return;
      throw new ServiceUnavailableException('Email delivery is not configured');
    }
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, html }),
    });
    if (!response.ok) throw new ServiceUnavailableException('Email delivery failed');
  }
}