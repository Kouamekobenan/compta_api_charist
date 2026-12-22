import type {
  AccountNature,
  MembershipRole,
  OrganizationStatus,
  PaymentSupportType,
} from '../value-objects/enums.js';

export interface Profile {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  phoneVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Organization {
  id: string;
  name: string;
  businessTypeId: string;
  accountTemplateVersion: number;
  currency: 'XOF';
  status: OrganizationStatus;
  suspendedReason: string | null;
  suspendedAt: string | null;
  archivedAt: string | null;
  taxRegime: string | null;
  rccm: string | null;
  ncc: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export interface Membership {
  id: string;
  organizationId: string;
  userId: string;
  role: MembershipRole;
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export interface PaymentSupport {
  id: string;
  organizationId: string;
  name: string;
  type: PaymentSupportType;
  allowNegative: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export interface Account {
  id: string;
  organizationId: string;
  smtCode: string;
  label: string;
  nature: AccountNature;
  templateId: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}
