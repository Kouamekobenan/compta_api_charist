import type { PaymentStatus } from '../../domain/entities/subscription.entities.js';

export interface CreateCheckoutRequest {
  organizationId: string;
  subscriptionId: string;
  amountXof: number;
  customerEmail: string;
  returnUrl: string;
  description: string;
}

export interface CreateCheckoutResponse {
  provider: string;
  providerTransactionId: string;
  checkoutUrl: string;
}

export interface ProviderVerificationResult {
  providerTransactionId: string;
  status: PaymentStatus;
  amountXof: number;
  paymentMethod: string | null;
  paidAt: string | null;
  rawResponse: Record<string, unknown>;
}

export interface PaymentGatewayPort {
  readonly providerName: string;
  createCheckout(request: CreateCheckoutRequest): Promise<CreateCheckoutResponse>;
  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean;
  verifyTransaction(
    providerTransactionId: string,
  ): Promise<ProviderVerificationResult>;
}

export const PAYMENT_GATEWAY_PORT = Symbol('PAYMENT_GATEWAY_PORT');

export interface SendEmailRequest {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface EmailSenderPort {
  send(request: SendEmailRequest): Promise<{ messageId: string }>;
}

export const EMAIL_SENDER_PORT = Symbol('EMAIL_SENDER_PORT');
