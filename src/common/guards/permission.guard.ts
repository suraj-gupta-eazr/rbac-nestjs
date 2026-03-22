import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { ERROR_CODES } from '../constants/errors.constants';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const requiredPermission = this.reflector.getAllAndOverride<{
      module: string;
      action: string;
    }>(PERMISSIONS_KEY, [context.getHandler(), context.getClass()]);

    if (!requiredPermission) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();
    const { user } = request;

    if (!user) return false;

    const allowedActions: string[] =
      user.permissions?.[requiredPermission.module] ?? [];

    if (!allowedActions.includes(requiredPermission.action)) {
      response.status(403).json({
        statusCode: 403,
        error: ERROR_CODES.PERMISSION_DENIED,
        message: `Permission denied: ${requiredPermission.action} on ${requiredPermission.module}`,
        timestamp: new Date().toISOString(),
        path: request.originalUrl,
      });
      return false;
    }

    return true;
  }
}
