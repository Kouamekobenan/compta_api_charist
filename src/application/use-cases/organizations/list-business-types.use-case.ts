import type {
  BusinessTypeItem,
  BusinessTypesRepositoryPort,
} from '../../ports/business-type.repository.js';

export class ListBusinessTypesUseCase {
  constructor(
    private readonly businessTypesRepo: BusinessTypesRepositoryPort,
  ) {}

  execute(): Promise<BusinessTypeItem[]> {
    return this.businessTypesRepo.listActive();
  }
}
