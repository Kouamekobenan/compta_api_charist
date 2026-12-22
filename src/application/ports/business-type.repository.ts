export interface BusinessTypeItem {
  id: string;
  code: string;
  label: string;
  description: string | null;
  showStockByDefault: boolean;
}

export interface BusinessTypesRepositoryPort {
  listActive(): Promise<BusinessTypeItem[]>;
}

export const BUSINESS_TYPES_REPOSITORY_PORT = Symbol(
  'BUSINESS_TYPES_REPOSITORY_PORT',
);
