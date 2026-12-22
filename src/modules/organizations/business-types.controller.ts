import { Controller, Get } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import type { BusinessTypeItem } from '../../application/ports/business-type.repository.js';
import { ListBusinessTypesUseCase } from '../../application/use-cases/organizations/list-business-types.use-case.js';

export class BusinessTypeResponseDto implements BusinessTypeItem {
  @ApiProperty({ example: '9db4556f-aaeb-4192-a96a-37576b02d846' })
  id!: string;

  @ApiProperty({ example: 'BOUTIQUE' })
  code!: string;

  @ApiProperty({ example: 'Boutique' })
  label!: string;

  @ApiPropertyOptional({
    example: 'Commerce de détail, supérette, magasin, grossiste',
    nullable: true,
  })
  description!: string | null;

  @ApiProperty({ example: true })
  showStockByDefault!: boolean;
}

@ApiTags('business-types')
@Controller('business-types')
export class BusinessTypesController {
  constructor(
    private readonly listBusinessTypesUseCase: ListBusinessTypesUseCase,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'Lister les types de commerce SMT actifs (accessible sans rôle admin ni 2FA)',
  })
  @ApiOkResponse({
    description: 'Liste des types de commerce actifs triés par nom/code',
    type: [BusinessTypeResponseDto],
  })
  list(): Promise<BusinessTypeItem[]> {
    return this.listBusinessTypesUseCase.execute();
  }
}
