import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES } from '../constants/roles.constants';
import { ERROR_CODES } from '../constants/errors.constants';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

export const TENANT_GUARD_KEY = 'useTenantGuard';

@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const useTenantGuard = this.reflector.getAllAndOverride<boolean>(
      TENANT_GUARD_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (useTenantGuard === false) return true;

    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();
    const { user } = request;

    if (!user) return true;

    // superadmin: full access, no restriction
    if (user.role === ROLES.SUPERADMIN) {
      return true;
    }

    // superadmin_team: platform view only — block ALL org-specific routes
    if (user.role === ROLES.SUPERADMIN_TEAM) {
      const orgId =
        request.params.orgId ||
        request.body?.orgId ||
        (request.query?.orgId as string);
      if (orgId) {
        response.status(403).json({
          statusCode: 403,
          error: ERROR_CODES.IMPERSONATION_BLOCKED,
          message:
            'Platform team members cannot access organization-specific data',
          timestamp: new Date().toISOString(),
          path: request.originalUrl,
        });
        return false;
      }
      return true;
    }

    // org-level roles: enforce org boundary
    if (user.level === 'org') {
      const requestedOrgId =
        request.params.orgId ||
        request.body?.orgId ||
        (request.query?.orgId as string);

      if (!requestedOrgId) {
        // No org in route — auto-scope to user's own org
        request.resolvedOrgId = user.orgId!;
        return true;
      }

      // THE CRITICAL CHECK — org A user cannot access org B data
      if (requestedOrgId !== user.orgId) {
        response.status(403).json({
          statusCode: 403,
          error: ERROR_CODES.TENANT_VIOLATION,
          message: 'Access denied: you do not belong to this organization',
          timestamp: new Date().toISOString(),
          path: request.originalUrl,
        });
        return false;
      }

      request.resolvedOrgId = user.orgId!;
      return true;
    }

    response.status(403).json({
      statusCode: 403,
      error: ERROR_CODES.ROLE_DENIED,
      message: 'Access denied',
      timestamp: new Date().toISOString(),
      path: request.originalUrl,
    });
    return false;
  }
}
