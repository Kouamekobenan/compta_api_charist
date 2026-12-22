import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AuthenticatedUser } from '../../application/ports/auth.port.js';
import type { UserRequestContext } from '../../application/ports/organization.repository.js';
import { AuthUseCases } from '../../application/use-cases/auth/auth.use-cases.js';
import {
  CurrentUser,
  CurrentUserContext,
} from '../../presentation/decorators/current-user.decorator.js';
import { SupabaseJwtGuard } from '../../presentation/guards/supabase-jwt.guard.js';
import {
  LoginDto,
  RefreshTokenDto,
  RegisterDto,
  RequestEmailOtpDto,
  RequestSmsOtpDto,
  VerifyEmailOtpDto,
  VerifyMfaDto,
  VerifySmsOtpDto,
} from './auth.dto.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authUseCases: AuthUseCases) {}

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Inscription par email et code PIN à 5 chiffres' })
  register(@Body() dto: RegisterDto) {
    return this.authUseCases.registerWithEmail(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Connexion par email et code PIN à 5 chiffres (limité à 5 essais/min)',
  })
  login(@Body() dto: LoginDto) {
    return this.authUseCases.loginWithPin(dto);
  }

  @Post('otp/email/request')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Demander un code OTP par email (actif)' })
  requestEmailOtp(@Body() dto: RequestEmailOtpDto) {
    return this.authUseCases.requestEmailOtp(dto.email);
  }

  @Post('otp/email/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Vérifier un code OTP reçu par email (actif)' })
  verifyEmailOtp(@Body() dto: VerifyEmailOtpDto) {
    return this.authUseCases.verifyEmailOtp(dto);
  }

  @Post('otp/sms/request')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Demander un code OTP par SMS (préparé — renvoie 503 tant que AUTH_SMS_OTP_ENABLED=false)',
  })
  requestSmsOtp(@Body() dto: RequestSmsOtpDto) {
    return this.authUseCases.requestSmsOtp(dto.phone);
  }

  @Post('otp/sms/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Vérifier un code OTP SMS (préparé — renvoie 503 tant que AUTH_SMS_OTP_ENABLED=false)',
  })
  verifySmsOtp(@Body() dto: VerifySmsOtpDto) {
    return this.authUseCases.verifySmsOtp(dto);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rafraîchir la session JWT' })
  refresh(@Body() dto: RefreshTokenDto) {
    return this.authUseCases.refreshSession(dto.refreshToken);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(SupabaseJwtGuard)
  @ApiBearerAuth('supabase-jwt')
  @ApiOperation({ summary: 'Déconnexion' })
  async logout(@CurrentUserContext() ctx: UserRequestContext): Promise<void> {
    await this.authUseCases.logout(ctx.accessToken);
  }

  @Get('me')
  @UseGuards(SupabaseJwtGuard)
  @ApiBearerAuth('supabase-jwt')
  @ApiOperation({ summary: 'Profil de l’utilisateur connecté' })
  me(@CurrentUser() user: AuthenticatedUser) {
    return { user };
  }

  @Post('mfa/enroll')
  @UseGuards(SupabaseJwtGuard)
  @ApiBearerAuth('supabase-jwt')
  @ApiOperation({
    summary: 'Enrôler la double authentification TOTP (obligatoire pour admin)',
  })
  enrollMfa(@CurrentUserContext() ctx: UserRequestContext) {
    return this.authUseCases.enrollMfa(ctx.accessToken);
  }

  @Post('mfa/verify')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SupabaseJwtGuard)
  @ApiBearerAuth('supabase-jwt')
  @ApiOperation({ summary: 'Valider un code TOTP et passer en session aal2' })
  verifyMfa(
    @CurrentUserContext() ctx: UserRequestContext,
    @Body() dto: VerifyMfaDto,
  ) {
    return this.authUseCases.verifyMfa(ctx.accessToken, dto.factorId, dto.code);
  }
}
