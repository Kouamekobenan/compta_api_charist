import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  AUTH_PORT,
  type AuthenticatedUser,
  type AuthPort,
} from '../../application/ports/auth.port.js';
import type { UserRequestContext } from '../../application/ports/organization.repository.js';
import { DomainError } from '../../domain/common/domain-error.js';

export interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
  accessToken: string;
  userContext: UserRequestContext;
}

@Injectable()
export class SupabaseJwtGuard implements CanActivate {
  constructor(@Inject(AUTH_PORT) private readonly authPort: AuthPort) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = request.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new DomainError(
        'UNAUTHORIZED',
        'En-tête Authorization Bearer manquant.',
      );
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new DomainError('UNAUTHORIZED', 'Jeton JWT vide.');
    }

    const user = await this.authPort.verifyAccessToken(token);
    request.user = user;
    request.accessToken = token;
    request.userContext = {
      userId: user.id,
      accessToken: token,
      email: user.email,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    };

    return true;
  }
}
