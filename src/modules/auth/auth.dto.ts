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
  @ApiPropertyOptional({
    description:
      'UUID du facteur TOTP (optionnel : résolu automatiquement depuis les facteurs actifs de l’utilisateur si omis)',
  })
  @IsOptional()
  @IsString()
  factorId?: string;

  @ApiProperty({ example: '123456' })
  @IsString()
  @MinLength(6)
  code!: string;
}

export class ChangePinDto {
  @ApiProperty({ example: '12345', description: 'Code PIN actuel à 5 chiffres' })
  @IsString()
  @Matches(/^\d{5}$/, {
    message: 'Le code PIN actuel doit contenir exactement 5 chiffres.',
  })
  currentPin!: string;

  @ApiProperty({
    example: '48291',
    description: 'Nouveau code PIN fort à 5 chiffres',
  })
  @IsString()
  @Matches(/^\d{5}$/, {
    message: 'Le nouveau code PIN doit contenir exactement 5 chiffres.',
  })
  newPin!: string;
}

export class ResetPinDto {
  @ApiProperty({ example: 'kouame@entreprise.ci' })
  @IsEmail()
  email!: string;

  @ApiProperty({
    example: '123456',
    description: 'Code OTP reçu par email via POST /auth/otp/email/request',
  })
  @IsString()
  @MinLength(6)
  otpToken!: string;

  @ApiProperty({
    example: '48291',
    description: 'Nouveau code PIN fort à 5 chiffres',
  })
  @IsString()
  @Matches(/^\d{5}$/, {
    message: 'Le nouveau code PIN doit contenir exactement 5 chiffres.',
  })
  newPin!: string;
}

export class AcceptInvitationDto {
  @ApiProperty({
    description: 'Jeton d’invitation reçu dans le lien e-mail (?token=...)',
  })
  @IsString()
  @MinLength(16)
  token!: string;

  @ApiProperty({ example: 'Koné Mariam' })
  @IsString()
  @MinLength(2)
  fullName!: string;

  @ApiProperty({
    example: '48291',
    description: 'Code PIN fort à 5 chiffres choisi par le collaborateur',
  })
  @IsString()
  @Matches(/^\d{5}$/, {
    message: 'Le code PIN doit contenir exactement 5 chiffres.',
  })
  pin!: string;

  @ApiPropertyOptional({ example: '+2250701020304' })
  @IsOptional()
  @IsString()
  phone?: string;
}
