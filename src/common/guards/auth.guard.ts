import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import * as jwt from 'jsonwebtoken';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { ERROR_CODES } from '../constants/errors.constants';
import { DatabaseService } from '../../database/database.service';
import { Role } from '../constants/roles.constants';

const PUBLIC_KEY = fs.readFileSync(
  path.join(process.cwd(), 'keys', 'public.key'),
  'utf8',
);

interface JwtPayload {
  sub: string;
  email: string;
  role: Role;
  level: 'platform' | 'org';
  orgId: string | null;
  departmentId: string | null;
  permissions: Record<string, string[]>;
  canImpersonate: boolean;
  iat: number;
  exp: number;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private databaseService: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();
    const authHeader = request.headers.authorization;

    if (!authHeader?.startsWith('Bearer ')) {
      response.status(401).json({
        statusCode: 401,
        error: ERROR_CODES.MISSING_TOKEN,
        message: 'Authorization header required (Bearer <token>)',
        timestamp: new Date().toISOString(),
        path: request.originalUrl,
      });
      return false;
    }

    const token = authHeader.split(' ')[1];

    try {
      // Check blacklist in Postgres
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const blacklisted = await this.databaseService.query(
        'SELECT 1 FROM token_blacklist WHERE token_hash = $1 AND expires_at > NOW() LIMIT 1',
        [tokenHash],
      );

      if (blacklisted.rows.length > 0) {
        response.status(401).json({
          statusCode: 401,
          error: ERROR_CODES.REVOKED_TOKEN,
          message: 'Token has been revoked',
          timestamp: new Date().toISOString(),
          path: request.originalUrl,
        });
        return false;
      }

      const payload = jwt.verify(token, PUBLIC_KEY, {
        algorithms: ['RS256'],
        issuer: process.env.JWT_ISSUER || 'davandee-auth-service',
        audience: process.env.JWT_AUDIENCE || 'davandee-platform',
      }) as JwtPayload;

      request.user = {
        id: payload.sub,
        email: payload.email,
        role: payload.role,
        level: payload.level,
        orgId: payload.orgId ?? null,
        departmentId: payload.departmentId ?? null,
        permissions: payload.permissions,
        canImpersonate: payload.canImpersonate,
      };

      return true;
    } catch (err: any) {
      if (err.name === 'TokenExpiredError') {
        response.status(401).json({
          statusCode: 401,
          error: ERROR_CODES.EXPIRED_TOKEN,
          message: 'Token has expired',
          timestamp: new Date().toISOString(),
          path: request.originalUrl,
        });
        return false;
      }
      if (err.name === 'JsonWebTokenError' || err.name === 'NotBeforeError') {
        response.status(401).json({
          statusCode: 401,
          error: ERROR_CODES.INVALID_TOKEN,
          message: 'Token is invalid',
          timestamp: new Date().toISOString(),
          path: request.originalUrl,
        });
        return false;
      }
      // For any other error (DB connection issues, etc.), return 500 but don't crash
      console.error('AuthGuard unexpected error:', err);
      response.status(500).json({
        statusCode: 500,
        error: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred during authentication',
        timestamp: new Date().toISOString(),
        path: request.originalUrl,
      });
      return false;
    }
  }
}
