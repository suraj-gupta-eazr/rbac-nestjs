import {
  Controller,
  Get,
  Post,
  Param,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthGuard } from '../common/guards/auth.guard';
import { TenantGuard } from '../common/guards/tenant.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { PermissionGuard } from '../common/guards/permission.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Permissions } from '../common/decorators/permissions.decorator';
import { ROLES } from '../common/constants/roles.constants';
import { MODULES, ACTIONS } from '../common/constants/modules.constants';
import { ParseUUIDPipe } from '../common/pipes/parse-uuid.pipe';

@Controller()
export class TrackingController {
  // GET /orgs/:orgId/tracking/locations
  @Get('orgs/:orgId/tracking/locations')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN, ROLES.ORG_MANAGER)
  @Permissions(MODULES.TRACKING, ACTIONS.READ)
  async getLocations(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const orgId = req.resolvedOrgId || _orgId;

    return res.json({
      statusCode: 200,
      data: [
        {
          id: 'loc-001',
          userId: 'field-staff-001',
          orgId,
          latitude: 28.6139,
          longitude: 77.209,
          timestamp: new Date().toISOString(),
          status: 'active',
        },
        {
          id: 'loc-002',
          userId: 'field-staff-002',
          orgId,
          latitude: 28.7041,
          longitude: 77.1025,
          timestamp: new Date().toISOString(),
          status: 'idle',
        },
      ],
      meta: { orgId, role: req.user.role },
    });
  }

  // GET /orgs/:orgId/tracking/history/:userId
  @Get('orgs/:orgId/tracking/history/:userId')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN, ROLES.ORG_MANAGER)
  @Permissions(MODULES.TRACKING, ACTIONS.READ)
  async getHistory(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Param('userId', new ParseUUIDPipe('userId')) userId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const orgId = req.resolvedOrgId || _orgId;

    return res.json({
      statusCode: 200,
      data: [
        {
          latitude: 28.6139,
          longitude: 77.209,
          timestamp: '2026-03-22T09:00:00.000Z',
        },
        {
          latitude: 28.6145,
          longitude: 77.2095,
          timestamp: '2026-03-22T09:15:00.000Z',
        },
      ],
      meta: { orgId, userId, role: req.user.role },
    });
  }

  // POST /orgs/:orgId/tracking/checkin
  @Post('orgs/:orgId/tracking/checkin')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN)
  @Permissions(MODULES.TRACKING, ACTIONS.WRITE)
  async checkin(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const orgId = req.resolvedOrgId || _orgId;
    const { latitude, longitude } = req.body;

    return res.status(201).json({
      statusCode: 201,
      data: {
        userId: req.user.id,
        orgId,
        latitude: latitude || 28.6139,
        longitude: longitude || 77.209,
        timestamp: new Date().toISOString(),
        status: 'checked_in',
      },
      message: 'Location check-in recorded successfully',
    });
  }
}
