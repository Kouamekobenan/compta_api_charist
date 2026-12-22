import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MinLength,
} from 'class-validator';

export class RegisterDto {
  @ApiProperty({ example: 'kouame@entreprise.ci' })
  @IsEmail()
  email!: string;

  @ApiProperty({
    example: '48291',
    description:
      'Code PIN fort à 5 chiffres (interdit les suites comme 12345 et les répétitions comme 00000)',
  })
  @IsString()
  @Matches(/^\d{5}$/, {
    message: 'Le code PIN doit contenir exactement 5 chiffres.',
  })
  pin!: string;

  @ApiProperty({ example: 'Kouamé Jean' })
  @IsString()
  @MinLength(2)
  fullName!: string;

  @ApiPropertyOptional({
    example: '+2250701020304',
    description: 'Optionnel tant que le fournisseur SMS n’est pas activé',
  })
  @IsOptional()
  @IsString()
  phone?: string;
}

export class LoginDto {
  @ApiProperty({ example: 'kouame@entreprise.ci' })
  @IsEmail()
  email!: string;

  @ApiProperty({
    example: '12345',
    description: 'Code PIN à 5 chiffres',
  })
  @IsString()
  @Matches(/^\d{5}$/, {
    message: 'Le code PIN doit contenir exactement 5 chiffres.',
  })
  pin!: string;
}

export class RequestEmailOtpDto {
  @ApiProperty({ example: 'kouame@entreprise.ci' })
  @IsEmail()
  email!: string;
}

export class VerifyEmailOtpDto {
  @ApiProperty({ example: 'kouame@entreprise.ci' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: '123456' })
  @IsString()
  @MinLength(6)
  token!: string;
}

export class RequestSmsOtpDto {
  @ApiProperty({ example: '+2250701020304' })
  @IsString()
  phone!: string;
}

export class VerifySmsOtpDto {
  @ApiProperty({ example: '+2250701020304' })
  @IsString()
  phone!: string;

  @ApiProperty({ example: '123456' })
  @IsString()
  @MinLength(6)
  token!: string;
}

export class RefreshTokenDto {
  @ApiProperty()
  @IsString()
  refreshToken!: string;
}

export class VerifyMfaDto {
  @ApiProperty()
  @IsString()
  factorId!: string;

  @ApiProperty({ example: '123456' })
  @IsString()
  @MinLength(6)
  code!: string;
}
