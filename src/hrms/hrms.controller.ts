import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Patch,
  Req,
  Res,
  Param,
  Body,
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
import { SetMetadata } from '@nestjs/common';
import { TENANT_GUARD_KEY } from '../common/guards/tenant.guard';
import { ParseUUIDPipe } from '../common/pipes/parse-uuid.pipe';

@Controller()
export class HrmsController {
  constructor(private databaseService: DatabaseService) {}

  // GET /orgs/employees — Superadmin only — list ALL employees across ALL orgs
  @Get('orgs/employees')
  @UseGuards(AuthGuard, RolesGuard, PermissionGuard)
  @SetMetadata(TENANT_GUARD_KEY, false)
  @Roles(ROLES.SUPERADMIN)
  @Permissions(MODULES.HRMS, ACTIONS.READ)
  async getAllEmployees(@Req() req: Request, @Res() res: Response) {
    try {
      const result = await this.databaseService.query(
        `SELECT u.id, u.name, u.email, u.role, u.created_at,
                o.id AS org_id, o.name AS org_name
         FROM users u
         LEFT JOIN orgs o ON o.id = u.org_id
         WHERE u.is_active = true
         ORDER BY o.name, u.name`,
      );

      const userIds = result.rows.map((r: any) => r.id);
      let deptMap: Record<string, { id: string; name: string }[]> = {};

      if (userIds.length > 0) {
        const depts = await this.databaseService.query(
          `SELECT ud.user_id, d.id, d.name
           FROM user_departments ud
           JOIN departments d ON d.id = ud.department_id
           WHERE ud.user_id = ANY($1)
           ORDER BY d.name`,
          [userIds],
        );
        for (const row of depts.rows) {
          if (!deptMap[row.user_id]) deptMap[row.user_id] = [];
          deptMap[row.user_id].push({ id: row.id, name: row.name });
        }
      }

      const employees = result.rows.map((row: any) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        organization: row.org_id
          ? { id: row.org_id, name: row.org_name }
          : null,
        departments: deptMap[row.id] || [],
        createdAt: row.created_at,
      }));

      return res.json({
        statusCode: 200,
        data: employees,
        meta: {
          count: employees.length,
          requestedBy: req.user.email,
        },
      });
    } catch (err) {
      throw err;
    }
  }

  // GET /orgs/:orgId/employees
  @Get('orgs/:orgId/employees')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard, DeptScopeGuard)
  @Roles(
    ROLES.SUPERADMIN,
    ROLES.ORG_ADMIN,
    ROLES.ORG_MANAGER,
    ROLES.ORG_EMPLOYEE,
  )
  @Permissions(MODULES.HRMS, ACTIONS.READ)
  async getOrgEmployees(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const orgId = req.resolvedOrgId || _orgId;

    let sql = `SELECT u.id, u.name, u.email, u.role, u.created_at
      FROM users u
      WHERE u.org_id = $1 AND u.is_active = true`;
    const params: any[] = [orgId];

    // org_manager: scoped to assigned departments (multiple)
    if (req.scopedDepartmentIds && req.scopedDepartmentIds.length > 0) {
      sql += ` AND (u.department_id = ANY($${params.length + 1})
        OR u.id IN (SELECT ud.user_id FROM user_departments ud WHERE ud.department_id = ANY($${params.length + 1})))`;
      params.push(req.scopedDepartmentIds);
    }

    // org_employee: self only
    if (req.user.role === ROLES.ORG_EMPLOYEE) {
      sql += ` AND u.id = $${params.length + 1}`;
      params.push(req.user.id);
    }

    const result = await this.databaseService.query(sql, params);

    // Fetch departments for each user from user_departments junction table
    const userIds = result.rows.map((r: any) => r.id);
    let deptMap: Record<string, { id: string; name: string }[]> = {};

    if (userIds.length > 0) {
      const depts = await this.databaseService.query(
        `SELECT ud.user_id, d.id, d.name
         FROM user_departments ud
         JOIN departments d ON d.id = ud.department_id
         WHERE ud.user_id = ANY($1)
         ORDER BY d.name`,
        [userIds],
      );

      for (const row of depts.rows) {
        if (!deptMap[row.user_id]) deptMap[row.user_id] = [];
        deptMap[row.user_id].push({ id: row.id, name: row.name });
      }
    }

    const employees = result.rows.map((row: any) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      departments: deptMap[row.id] || [],
      createdAt: row.created_at,
    }));

    return res.json({
      statusCode: 200,
      data: employees,
      meta: {
        count: employees.length,
        orgId,
        requestedBy: req.user.email,
        role: req.user.role,
        scopedDepartmentIds: req.scopedDepartmentIds || null,
      },
    });
  }

  // POST /orgs/:orgId/employees
  @Post('orgs/:orgId/employees')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  @Permissions(MODULES.HRMS, ACTIONS.WRITE)
  async createEmployee(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;
      const { name, email, role, departmentId, departmentIds } = req.body;

      if (!name || !email || !role) {
        return res.status(400).json({
          statusCode: 400,
          error: 'VALIDATION_ERROR',
          message: 'name, email, and role are required',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      const allowedRoles = ['org_admin', 'org_manager', 'org_employee'];
      if (!allowedRoles.includes(role)) {
        return res.status(400).json({
          statusCode: 400,
          error: 'VALIDATION_ERROR',
          message: `Invalid role '${role}'. Allowed: ${allowedRoles.join(', ')}`,
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      let deptIdsToAssign: string[] = [];

      if (role === 'org_manager') {
        if (
          !departmentIds ||
          !Array.isArray(departmentIds) ||
          departmentIds.length === 0
        ) {
          return res.status(400).json({
            statusCode: 400,
            error: 'VALIDATION_ERROR',
            message:
              'departmentIds (array) is required for org_manager. A manager must be assigned to at least one department.',
            timestamp: new Date().toISOString(),
            path: req.originalUrl,
          });
        }
        deptIdsToAssign = departmentIds;
      } else if (role === 'org_employee') {
        if (!departmentId) {
          return res.status(400).json({
            statusCode: 400,
            error: 'VALIDATION_ERROR',
            message: 'departmentId is required for org_employee',
            timestamp: new Date().toISOString(),
            path: req.originalUrl,
          });
        }
        deptIdsToAssign = [departmentId];
      }

      // Validate all department IDs belong to this org
      if (deptIdsToAssign.length > 0) {
        const validDepts = await this.databaseService.query(
          'SELECT id, name FROM departments WHERE id = ANY($1) AND org_id = $2',
          [deptIdsToAssign, orgId],
        );

        if (validDepts.rows.length !== deptIdsToAssign.length) {
          const validIds = validDepts.rows.map((d: any) => d.id);
          const invalidIds = deptIdsToAssign.filter(
            (id) => !validIds.includes(id),
          );
          return res.status(400).json({
            statusCode: 400,
            error: 'INVALID_DEPARTMENT',
            message: `Department(s) not found in this organization: ${invalidIds.join(', ')}`,
            timestamp: new Date().toISOString(),
            path: req.originalUrl,
          });
        }
      }

      const bcrypt = require('bcrypt');
      const passwordHash = await bcrypt.hash('TempPassword1', 12);

      const primaryDeptId =
        role === 'org_employee' ? deptIdsToAssign[0] : null;

      const result = await this.databaseService.query(
        `INSERT INTO users (name, email, password_hash, role, org_id, department_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, name, email, role, org_id, department_id, created_at`,
        [name, email, passwordHash, role, orgId, primaryDeptId],
      );

      const userId = result.rows[0].id;

      // Insert into user_departments junction table
      for (const deptId of deptIdsToAssign) {
        await this.databaseService.query(
          'INSERT INTO user_departments (user_id, department_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [userId, deptId],
        );
      }

      // Fetch assigned departments for response
      const assignedDepts = await this.databaseService.query(
        'SELECT d.id, d.name FROM user_departments ud JOIN departments d ON d.id = ud.department_id WHERE ud.user_id = $1',
        [userId],
      );

      return res.status(201).json({
        statusCode: 201,
        data: {
          ...result.rows[0],
          departments: assignedDepts.rows,
        },
        message: 'Employee created successfully',
      });
    } catch (err: any) {
      if (err.code === '23505') {
        return res.status(409).json({
          statusCode: 409,
          error: 'DUPLICATE_EMAIL',
          message: 'A user with this email already exists',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }
      throw err;
    }
  }

  // DELETE /orgs/:orgId/employees/:id
  @Delete('orgs/:orgId/employees/:id')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  @Permissions(MODULES.HRMS, ACTIONS.DELETE)
  async deleteEmployee(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Param('id', new ParseUUIDPipe('id')) id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const orgId = req.resolvedOrgId || _orgId;

    const result = await this.databaseService.query(
      'UPDATE users SET is_active = false, updated_at = NOW() WHERE id = $1 AND org_id = $2 RETURNING id',
      [id, orgId],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        statusCode: 404,
        error: 'NOT_FOUND',
        message: 'Employee not found in this organization',
        timestamp: new Date().toISOString(),
        path: req.originalUrl,
      });
    }

    return res.status(200).json({
      statusCode: 200,
      message: 'Employee deactivated successfully',
    });
  }

  // PUT /orgs/:orgId/employees/:id
  @Put('orgs/:orgId/employees/:id')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  @Permissions(MODULES.HRMS, ACTIONS.WRITE)
  async updateEmployee(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Param('id', new ParseUUIDPipe('id')) empId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;
      const { name, email, role, departmentId, departmentIds } = req.body;

      // Check employee exists in this org
      const existing = await this.databaseService.query(
        'SELECT id, role FROM users WHERE id = $1 AND org_id = $2 AND is_active = true',
        [empId, orgId],
      );

      if (existing.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Employee not found in this organization',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      // Build dynamic update
      const fields: string[] = [];
      const values: any[] = [];
      let paramIndex = 1;

      if (name) {
        fields.push(`name = $${paramIndex++}`);
        values.push(name);
      }
      if (email) {
        fields.push(`email = $${paramIndex++}`);
        values.push(email);
      }
      if (role) {
        const allowedRoles = ['org_admin', 'org_manager', 'org_employee'];
        if (!allowedRoles.includes(role)) {
          return res.status(400).json({
            statusCode: 400,
            error: 'VALIDATION_ERROR',
            message: `Invalid role '${role}'. Allowed: ${allowedRoles.join(', ')}`,
            timestamp: new Date().toISOString(),
            path: req.originalUrl,
          });
        }
        fields.push(`role = $${paramIndex++}`);
        values.push(role);
      }

      // For org_employee: single departmentId on users table
      const finalRole = role || existing.rows[0].role;
      if (finalRole === 'org_employee' && departmentId) {
        fields.push(`department_id = $${paramIndex++}`);
        values.push(departmentId);
      }

      if (fields.length === 0 && !departmentIds) {
        return res.status(400).json({
          statusCode: 400,
          error: 'VALIDATION_ERROR',
          message:
            'At least one field to update is required (name, email, role, departmentId, departmentIds)',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      fields.push(`updated_at = NOW()`);
      values.push(empId);
      values.push(orgId);

      const result = await this.databaseService.query(
        `UPDATE users SET ${fields.join(', ')} WHERE id = $${paramIndex++} AND org_id = $${paramIndex}
         RETURNING id, name, email, role, department_id, created_at, updated_at`,
        values,
      );

      // Update departments in junction table if departmentIds provided (for org_manager)
      if (departmentIds && Array.isArray(departmentIds)) {
        // Validate departments belong to this org
        if (departmentIds.length > 0) {
          const validDepts = await this.databaseService.query(
            'SELECT id FROM departments WHERE id = ANY($1) AND org_id = $2',
            [departmentIds, orgId],
          );
          if (validDepts.rows.length !== departmentIds.length) {
            const validIds = validDepts.rows.map((d: any) => d.id);
            const invalidIds = departmentIds.filter(
              (id: string) => !validIds.includes(id),
            );
            return res.status(400).json({
              statusCode: 400,
              error: 'INVALID_DEPARTMENT',
              message: `Department(s) not found in this organization: ${invalidIds.join(', ')}`,
              timestamp: new Date().toISOString(),
              path: req.originalUrl,
            });
          }
        }

        // Clear old and insert new
        await this.databaseService.query(
          'DELETE FROM user_departments WHERE user_id = $1',
          [empId],
        );
        for (const deptId of departmentIds) {
          await this.databaseService.query(
            'INSERT INTO user_departments (user_id, department_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
            [empId, deptId],
          );
        }
      } else if (departmentId && finalRole === 'org_employee') {
        // Single department for employee
        await this.databaseService.query(
          'DELETE FROM user_departments WHERE user_id = $1',
          [empId],
        );
        await this.databaseService.query(
          'INSERT INTO user_departments (user_id, department_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [empId, departmentId],
        );
      }

      // Fetch updated departments
      const assignedDepts = await this.databaseService.query(
        'SELECT d.id, d.name FROM user_departments ud JOIN departments d ON d.id = ud.department_id WHERE ud.user_id = $1',
        [empId],
      );

      return res.status(200).json({
        statusCode: 200,
        data: {
          ...result.rows[0],
          departments: assignedDepts.rows,
        },
        message: 'Employee updated successfully',
      });
    } catch (err: any) {
      if (err.code === '23505') {
        return res.status(409).json({
          statusCode: 409,
          error: 'DUPLICATE_EMAIL',
          message: 'A user with this email already exists',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }
      throw err;
    }
  }

  // PATCH /orgs/:orgId/employees/:id/activate
  @Patch('orgs/:orgId/employees/:id/activate')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  @Permissions(MODULES.HRMS, ACTIONS.WRITE)
  async activateEmployee(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Param('id', new ParseUUIDPipe('id')) id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;

      const result = await this.databaseService.query(
        `UPDATE users SET is_active = true, updated_at = NOW()
         WHERE id = $1 AND org_id = $2
         RETURNING id, name, email, role, is_active`,
        [id, orgId],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Employee not found in this organization',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      return res.status(200).json({
        statusCode: 200,
        data: result.rows[0],
        message: 'Employee activated successfully',
      });
    } catch (err) {
      throw err;
    }
  }

  // PATCH /orgs/:orgId/employees/:id/deactivate
  @Patch('orgs/:orgId/employees/:id/deactivate')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  @Permissions(MODULES.HRMS, ACTIONS.WRITE)
  async deactivateEmployee(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Param('id', new ParseUUIDPipe('id')) id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;

      const result = await this.databaseService.query(
        `UPDATE users SET is_active = false, updated_at = NOW()
         WHERE id = $1 AND org_id = $2
         RETURNING id, name, email, role, is_active`,
        [id, orgId],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Employee not found in this organization',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      return res.status(200).json({
        statusCode: 200,
        data: result.rows[0],
        message: 'Employee deactivated successfully',
      });
    } catch (err) {
      throw err;
    }
  }

  // GET /orgs/:orgId/payroll
  @Get('orgs/:orgId/payroll')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  @Permissions(MODULES.HRMS, ACTIONS.MANAGE)
  async getPayroll(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const orgId = req.resolvedOrgId || _orgId;

    return res.json({
      statusCode: 200,
      data: [],
      message: 'Payroll data — placeholder for payroll service integration',
      meta: { orgId, requestedBy: req.user.email },
    });
  }
}
