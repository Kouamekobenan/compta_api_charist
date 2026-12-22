import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type {
  CreateCheckoutRequest,
  CreateCheckoutResponse,
  PaymentGatewayPort,
  ProviderVerificationResult,
} from '../../application/ports/payment-and-email.ports.js';

/**
 * Simulateur d'agrégateur de paiement (remplaçable par CinetPay / PayDunya
 * via le port PaymentGatewayPort sans toucher aux cas d'usage).
 */
@Injectable()
export class PaymentSimulatorAdapter implements PaymentGatewayPort {
  public readonly providerName = 'simulator';
  private readonly webhookSecret: string;

  constructor() {
    this.webhookSecret =
      process.env['PAYMENT_WEBHOOK_SECRET'] ?? 'sim-webhook-secret-dev';
  }

  async createCheckout(
    request: CreateCheckoutRequest,
  ): Promise<CreateCheckoutResponse> {
    const providerTransactionId = `SIM-PAY-${Date.now()}-${request.organizationId.slice(0, 8)}`;
    return {
      provider: this.providerName,
      providerTransactionId,
      checkoutUrl: `${request.returnUrl}?sim_tx=${providerTransactionId}&amount=${request.amountXof}`,
    };
  }

  computeSignature(rawBody: string): string {
    return createHmac('sha256', this.webhookSecret)
      .update(rawBody)
      .digest('hex');
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean {
    if (!signatureHeader) return false;
    const expected = this.computeSignature(rawBody);
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signatureHeader.trim(), 'utf8');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }

  async verifyTransaction(
    providerTransactionId: string,
  ): Promise<ProviderVerificationResult> {
    const failed = providerTransactionId.includes('FAIL');
    return {
      providerTransactionId,
      status: failed ? 'failed' : 'succeeded',
      amountXof: 5_000,
      paymentMethod: 'orange_money',
      paidAt: failed ? null : new Date().toISOString(),
      rawResponse: {
        simulated: true,
        providerTransactionId,
        status: failed ? 'FAILED' : 'SUCCEEDED',
      },
    };
  }
}
