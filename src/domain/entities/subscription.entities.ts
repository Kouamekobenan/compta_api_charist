import type { SubscriptionStatus } from '../value-objects/enums.js';

export type PaymentStatus = 'pending' | 'succeeded' | 'failed' | 'refunded';

export interface Plan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  priceXof: number;
  billingPeriodDays: number;
  trialDays: number;
  gracePeriodDays: number;
  isActive: boolean;
}

export interface Subscription {
  id: string;
  organizationId: string;
  planId: string;
  status: SubscriptionStatus;
  startsAt: string;
  currentPeriodEnd: string;
  graceUntil: string | null;
  offlineGraceDays: number;
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export interface Payment {
  id: string;
  organizationId: string;
  subscriptionId: string;
  provider: string;
  providerTransactionId: string;
  amountXof: number;
  currency: 'XOF';
  status: PaymentStatus;
  paymentMethod: string | null;
  paidAt: string | null;
  verifiedAt: string | null;
  rawWebhookPayload: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export function isSubscriptionWritable(status: SubscriptionStatus): boolean {
  return status === 'trial' || status === 'active' || status === 'past_due';
}
