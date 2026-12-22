import { Injectable } from '@nestjs/common';
import type {
  BusinessTypeItem,
  BusinessTypesRepositoryPort,
} from '../../../application/ports/business-type.repository.js';
import { DomainError } from '../../../domain/common/domain-error.js';
import { SupabaseServiceClient } from '../supabase-clients.js';

interface BusinessTypeRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  show_stock_by_default?: boolean | null;
  is_active: boolean;
}

@Injectable()
export class SupabaseBusinessTypesRepository
  implements BusinessTypesRepositoryPort
{
  constructor(private readonly serviceClient: SupabaseServiceClient) {}

  async listActive(): Promise<BusinessTypeItem[]> {
    const client = this.serviceClient.getClient();
    const { data, error } = await client
      .from('business_types')
      .select('*')
      .eq('is_active', true)
      .order('name', { ascending: true })
      .order('code', { ascending: true })
      .returns<BusinessTypeRow[]>();

    if (error) {
      throw new DomainError('EXTERNAL_SERVICE_ERROR', error.message);
    }

    return (data ?? []).map((row) => ({
      id: row.id,
      code: row.code,
      label: row.name,
      description: row.description,
      showStockByDefault:
        typeof row.show_stock_by_default === 'boolean'
          ? row.show_stock_by_default
          : row.code !== 'SERVICES',
    }));
  }
}
