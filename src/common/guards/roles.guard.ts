import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { Role } from '../constants/roles.constants';
import { ERROR_CODES } from '../constants/errors.constants';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();
    const { user } = request;

    if (!user) return false;

    if (!requiredRoles.includes(user.role)) {
      response.status(403).json({
        statusCode: 403,
        error: ERROR_CODES.ROLE_DENIED,
        message: `Route requires one of: [${requiredRoles.join(', ')}]. Your role: ${user.role}`,
        timestamp: new Date().toISOString(),
        path: request.originalUrl,
      });
      return false;
    }

    return true;
  }
}
