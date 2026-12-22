import { describe, expect, it } from 'vitest';
import { ListBusinessTypesUseCase } from '../../../src/application/use-cases/organizations/list-business-types.use-case.js';
import { BusinessTypesController } from '../../../src/modules/organizations/business-types.controller.js';

describe('BusinessTypesController — GET /api/v1/business-types', () => {
  it('retourne la liste des 5 types de commerce SMT au format attendu sans rôle admin ni 2FA', async () => {
    const sample = [
      {
        id: '11111111-1111-4111-8111-111111111111',
        code: 'ARTISANAT',
        label: 'Artisanat',
        description: 'Atelier, couture, menuiserie',
        showStockByDefault: true,
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        code: 'BOUTIQUE',
        label: 'Boutique',
        description: 'Commerce de détail',
        showStockByDefault: true,
      },
      {
        id: '33333333-3333-4333-8333-333333333333',
        code: 'RESTAURATION',
        label: 'Restauration',
        description: 'Maquis, restaurants',
        showStockByDefault: true,
      },
      {
        id: '44444444-4444-4444-8444-444444444444',
        code: 'SERVICES',
        label: 'Services',
        description: 'Prestations de services',
        showStockByDefault: false,
      },
      {
        id: '55555555-5555-4555-8555-555555555555',
        code: 'VENTE_EN_LIGNE',
        label: 'Vente en ligne',
        description: 'E-commerce',
        showStockByDefault: true,
      },
    ];

    const useCase = new ListBusinessTypesUseCase({
      listActive: async () => sample,
    });
    const controller = new BusinessTypesController(useCase);

    const res = await controller.list();
    expect(res).toHaveLength(5);
    expect(res[0]).toEqual(
      expect.objectContaining({
        id: expect.any(String),
        code: expect.any(String),
        label: expect.any(String),
        showStockByDefault: expect.any(Boolean),
      }),
    );
  });
});
