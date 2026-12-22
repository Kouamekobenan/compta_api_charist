export const MEMBERSHIP_ROLES = ['owner', 'employee', 'accountant'] as const;
export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];

export const ORGANIZATION_STATUSES = [
  'active',
  'suspended',
  'archived',
] as const;
export type OrganizationStatus = (typeof ORGANIZATION_STATUSES)[number];

export const PAYMENT_SUPPORT_TYPES = [
  'cash',
  'bank',
  'orange_money',
  'mtn_momo',
  'moov_money',
  'wave',
  'other',
] as const;
export type PaymentSupportType = (typeof PAYMENT_SUPPORT_TYPES)[number];

export const SUBSCRIPTION_STATUSES = [
  'trial',
  'active',
  'past_due',
  'expired',
  'suspended',
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const ACCOUNT_NATURES = [
  'revenue',
  'expense',
  'interest',
  'equity_in',
  'equity_out',
  'loan_in',
  'loan_repayment',
  'equipment',
  'transfer',
] as const;
export type AccountNature = (typeof ACCOUNT_NATURES)[number];
