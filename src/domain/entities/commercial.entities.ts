export type StockMovementType = 'in' | 'out' | 'adjustment';
export type OrderStatus = 'draft' | 'confirmed' | 'delivered' | 'cancelled';
export type InvoiceStatus = 'draft' | 'issued' | 'paid' | 'cancelled';
export type FneStatus = 'provisional' | 'certifying' | 'certified' | 'rejected';

export interface Product {
  id: string;
  organizationId: string;
  sku: string | null;
  name: string;
  unit: string;
  salePriceXof: number;
  purchasePriceXof: number;
  currentStock: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export interface StockMovement {
  id: string;
  organizationId: string;
  productId: string;
  movementDate: string;
  type: StockMovementType;
  quantity: number;
  unitCostXof: number;
  referenceType: string | null;
  referenceId: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export interface Customer {
  id: string;
  organizationId: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  taxId: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export interface Supplier {
  id: string;
  organizationId: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  taxId: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export interface OrderLine {
  id: string;
  organizationId: string;
  orderId: string;
  productId: string | null;
  label: string;
  quantity: number;
  unitPriceXof: number;
  lineTotalXof: number;
}

export interface Order {
  id: string;
  organizationId: string;
  orderNumber: string | null;
  customerId: string | null;
  orderDate: string;
  status: OrderStatus;
  totalXof: number;
  notes: string | null;
  lines?: OrderLine[];
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export interface InvoiceLine {
  id: string;
  organizationId: string;
  invoiceId: string;
  productId: string | null;
  label: string;
  quantity: number;
  unitPriceXof: number;
  lineTotalXof: number;
}

export interface Invoice {
  id: string;
  organizationId: string;
  clientTempNumber: string | null;
  invoiceNumber: string | null;
  orderId: string | null;
  customerId: string | null;
  issueDate: string;
  dueDate: string | null;
  totalXof: number;
  paidXof: number;
  status: InvoiceStatus;
  fneStatus: FneStatus;
  fneReference: string | null;
  fneQrPayload: string | null;
  fneCertifiedAt: string | null;
  fneLastError: string | null;
  fneRetryCount: number;
  fneNextRetryAt: string | null;
  lines?: InvoiceLine[];
  createdAt: string;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export interface FneExchangeLog {
  id: string;
  organizationId: string;
  invoiceId: string;
  attemptNumber: number;
  requestPayload: Record<string, unknown>;
  responsePayload: Record<string, unknown> | null;
  httpStatus: number | null;
  status: string;
  createdAt: string;
}
