import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Min,
} from 'class-validator';

export class CreateCheckoutDto {
  @ApiProperty({ example: 'https://app.smt.ci/billing/return' })
  @IsUrl({ require_tld: false })
  returnUrl!: string;
}

export class PaymentWebhookDto {
  @ApiProperty({ example: 'SIM-PAY-1734860000-11111111' })
  @IsString()
  providerTransactionId!: string;

  @ApiProperty()
  @IsUUID()
  organizationId!: string;

  @ApiProperty()
  @IsUUID()
  subscriptionId!: string;

  @ApiProperty({ example: 5000 })
  @IsInt()
  @Min(0)
  amountXof!: number;

  @ApiProperty({ enum: ['succeeded', 'failed', 'pending'] })
  @IsIn(['succeeded', 'failed', 'pending'])
  status!: 'succeeded' | 'failed' | 'pending';

  @ApiPropertyOptional({ example: 'orange_money' })
  @IsOptional()
  @IsString()
  paymentMethod?: string;
}
