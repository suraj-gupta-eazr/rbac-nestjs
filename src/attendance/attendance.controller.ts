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
import { DeptScopeGuard } from '../common/guards/dept-scope.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Permissions } from '../common/decorators/permissions.decorator';
import { ROLES } from '../common/constants/roles.constants';
import { MODULES, ACTIONS } from '../common/constants/modules.constants';
import { DatabaseService } from '../database/database.service';
import { ParseUUIDPipe } from '../common/pipes/parse-uuid.pipe';

@Controller()
export class AttendanceController {
  constructor(private databaseService: DatabaseService) {}

  // GET /orgs/:orgId/attendance
  @Get('orgs/:orgId/attendance')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard, DeptScopeGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN, ROLES.ORG_MANAGER, ROLES.ORG_EMPLOYEE)
  @Permissions(MODULES.ATTENDANCE, ACTIONS.READ)
  async getAttendance(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;
      const { date, from, to } = req.query;

      let sql = `
        SELECT a.id, a.user_id, a.date, a.clock_in, a.clock_out, a.status, a.notes,
               u.name AS employee_name, u.email AS employee_email
        FROM attendance a
        JOIN users u ON u.id = a.user_id
        WHERE a.org_id = $1`;
      const params: any[] = [orgId];

      if (date) {
        sql += ` AND a.date = $${params.length + 1}`;
        params.push(date);
      }

      if (from) {
        sql += ` AND a.date >= $${params.length + 1}`;
        params.push(from);
      }
      if (to) {
        sql += ` AND a.date <= $${params.length + 1}`;
        params.push(to);
      }

      // org_manager: scoped to their departments
      if (req.scopedDepartmentIds && req.scopedDepartmentIds.length > 0) {
        sql += ` AND (u.department_id = ANY($${params.length + 1})
          OR u.id IN (SELECT ud.user_id FROM user_departments ud WHERE ud.department_id = ANY($${params.length + 1})))`;
        params.push(req.scopedDepartmentIds);
      }

      // org_employee: own records only
      if (req.user.role === ROLES.ORG_EMPLOYEE) {
        sql += ` AND a.user_id = $${params.length + 1}`;
        params.push(req.user.id);
      }

      sql += ' ORDER BY a.date DESC, a.clock_in DESC';

      const result = await this.databaseService.query(sql, params);

      return res.json({
        statusCode: 200,
        data: result.rows,
        meta: {
          count: result.rows.length,
          orgId,
          role: req.user.role,
        },
      });
    } catch (err) {
      throw err;
    }
  }

  // POST /orgs/:orgId/attendance/clock-in
  @Post('orgs/:orgId/attendance/clock-in')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN, ROLES.ORG_MANAGER, ROLES.ORG_EMPLOYEE)
  @Permissions(MODULES.ATTENDANCE, ACTIONS.WRITE)
  async clockIn(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;
      const employeeId = req.body.employeeId || req.user.id;
      const today = new Date().toISOString().split('T')[0];

      // org_employee can only clock in for themselves
      if (req.user.role === ROLES.ORG_EMPLOYEE && employeeId !== req.user.id) {
        return res.status(403).json({
          statusCode: 403,
          error: 'SELF_ONLY',
          message: 'Employees can only clock in for themselves',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      // Verify employee exists in this org
      const emp = await this.databaseService.query(
        'SELECT id, name, email FROM users WHERE id = $1 AND org_id = $2 AND is_active = true',
        [employeeId, orgId],
      );

      if (emp.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Employee not found in this organization',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      // Check if already clocked in today
      const existing = await this.databaseService.query(
        'SELECT id, clock_in, clock_out FROM attendance WHERE user_id = $1 AND date = $2',
        [employeeId, today],
      );

      if (existing.rows.length > 0) {
        if (existing.rows[0].clock_in && !existing.rows[0].clock_out) {
          return res.status(400).json({
            statusCode: 400,
            error: 'ALREADY_CLOCKED_IN',
            message: `Employee already clocked in today at ${existing.rows[0].clock_in}. Please clock out first.`,
            timestamp: new Date().toISOString(),
            path: req.originalUrl,
          });
        }
        if (existing.rows[0].clock_out) {
          return res.status(400).json({
            statusCode: 400,
            error: 'ALREADY_COMPLETED',
            message:
              'Attendance for today is already completed (clocked in and out)',
            timestamp: new Date().toISOString(),
            path: req.originalUrl,
          });
        }
      }

      const clockInTime = new Date();
      const result = await this.databaseService.query(
        `INSERT INTO attendance (user_id, org_id, date, clock_in, status)
         VALUES ($1, $2, $3, $4, 'present')
         RETURNING id, user_id, date, clock_in, status`,
        [employeeId, orgId, today, clockInTime],
      );

      return res.status(201).json({
        statusCode: 201,
        data: {
          ...result.rows[0],
          employee: emp.rows[0],
        },
        message: 'Clock-in recorded successfully',
      });
    } catch (err) {
      throw err;
    }
  }

  // POST /orgs/:orgId/attendance/clock-out
  @Post('orgs/:orgId/attendance/clock-out')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN, ROLES.ORG_MANAGER, ROLES.ORG_EMPLOYEE)
  @Permissions(MODULES.ATTENDANCE, ACTIONS.WRITE)
  async clockOut(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;
      const employeeId = req.body.employeeId || req.user.id;
      const today = new Date().toISOString().split('T')[0];

      // org_employee can only clock out for themselves
      if (req.user.role === ROLES.ORG_EMPLOYEE && employeeId !== req.user.id) {
        return res.status(403).json({
          statusCode: 403,
          error: 'SELF_ONLY',
          message: 'Employees can only clock out for themselves',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      // Find today's attendance record with clock_in but no clock_out
      const existing = await this.databaseService.query(
        `SELECT a.id, a.clock_in, u.name, u.email
         FROM attendance a
         JOIN users u ON u.id = a.user_id
         WHERE a.user_id = $1 AND a.date = $2 AND a.org_id = $3`,
        [employeeId, today, orgId],
      );

      if (existing.rows.length === 0) {
        return res.status(400).json({
          statusCode: 400,
          error: 'NOT_CLOCKED_IN',
          message: 'No clock-in found for today. Please clock in first.',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      if (existing.rows[0].clock_out) {
        return res.status(400).json({
          statusCode: 400,
          error: 'ALREADY_CLOCKED_OUT',
          message: 'Already clocked out for today',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      const clockOutTime = new Date();
      const clockInTime = new Date(existing.rows[0].clock_in);
      const hoursWorked = (
        (clockOutTime.getTime() - clockInTime.getTime()) /
        (1000 * 60 * 60)
      ).toFixed(2);

      const result = await this.databaseService.query(
        `UPDATE attendance SET clock_out = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING id, user_id, date, clock_in, clock_out, status`,
        [clockOutTime, existing.rows[0].id],
      );

      return res.status(200).json({
        statusCode: 200,
        data: {
          ...result.rows[0],
          hoursWorked: parseFloat(hoursWorked),
          employee: {
            name: existing.rows[0].name,
            email: existing.rows[0].email,
          },
        },
        message: 'Clock-out recorded successfully',
      });
    } catch (err) {
      throw err;
    }
  }
}
