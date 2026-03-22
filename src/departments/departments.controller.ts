import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Patch,
  Param,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthGuard } from '../common/guards/auth.guard';
import { TenantGuard } from '../common/guards/tenant.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { ROLES } from '../common/constants/roles.constants';
import { DatabaseService } from '../database/database.service';
import { ParseUUIDPipe } from '../common/pipes/parse-uuid.pipe';

@Controller()
export class DepartmentsController {
  constructor(private databaseService: DatabaseService) {}

  // GET /orgs/:orgId/departments
  @Get('orgs/:orgId/departments')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  async getDepartments(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;

      const result = await this.databaseService.query(
        `SELECT d.id, d.name, d.org_id, d.created_at,
                COUNT(u.id)::int AS employee_count
         FROM departments d
         LEFT JOIN users u ON u.department_id = d.id AND u.is_active = true
         WHERE d.org_id = $1
         GROUP BY d.id
         ORDER BY d.name`,
        [orgId],
      );

      return res.status(200).json({
        statusCode: 200,
        data: result.rows,
        meta: {
          count: result.rows.length,
          orgId,
          requestedBy: req.user.email,
        },
      });
    } catch (err) {
      throw err;
    }
  }

  // GET /orgs/:orgId/departments/:deptId
  @Get('orgs/:orgId/departments/:deptId')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  async getDepartment(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Param('deptId', new ParseUUIDPipe('deptId')) deptId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;

      const dept = await this.databaseService.query(
        'SELECT id, name, org_id, created_at FROM departments WHERE id = $1 AND org_id = $2',
        [deptId, orgId],
      );

      if (dept.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Department not found in this organization',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      const employees = await this.databaseService.query(
        'SELECT id, name, email, role FROM users WHERE department_id = $1 AND org_id = $2 AND is_active = true',
        [deptId, orgId],
      );

      return res.status(200).json({
        statusCode: 200,
        data: {
          ...dept.rows[0],
          employees: employees.rows,
          employee_count: employees.rows.length,
        },
      });
    } catch (err) {
      throw err;
    }
  }

  // POST /orgs/:orgId/departments
  @Post('orgs/:orgId/departments')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  async createDepartment(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;
      const { name } = req.body;

      if (!name) {
        return res.status(400).json({
          statusCode: 400,
          error: 'VALIDATION_ERROR',
          message: 'Department name is required',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      // Check duplicate name within same org
      const existing = await this.databaseService.query(
        'SELECT id FROM departments WHERE name = $1 AND org_id = $2',
        [name, orgId],
      );

      if (existing.rows.length > 0) {
        return res.status(409).json({
          statusCode: 409,
          error: 'DUPLICATE_DEPARTMENT',
          message: `Department '${name}' already exists in this organization`,
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      const result = await this.databaseService.query(
        'INSERT INTO departments (name, org_id) VALUES ($1, $2) RETURNING id, name, org_id, created_at',
        [name, orgId],
      );

      return res.status(201).json({
        statusCode: 201,
        data: result.rows[0],
        message: 'Department created successfully',
      });
    } catch (err) {
      throw err;
    }
  }

  // PUT /orgs/:orgId/departments/:deptId
  @Put('orgs/:orgId/departments/:deptId')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  async updateDepartment(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Param('deptId', new ParseUUIDPipe('deptId')) deptId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;
      const { name } = req.body;

      if (!name) {
        return res.status(400).json({
          statusCode: 400,
          error: 'VALIDATION_ERROR',
          message: 'Department name is required',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      // Check duplicate name (exclude self)
      const duplicate = await this.databaseService.query(
        'SELECT id FROM departments WHERE name = $1 AND org_id = $2 AND id != $3',
        [name, orgId, deptId],
      );

      if (duplicate.rows.length > 0) {
        return res.status(409).json({
          statusCode: 409,
          error: 'DUPLICATE_DEPARTMENT',
          message: `Department '${name}' already exists in this organization`,
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      const result = await this.databaseService.query(
        'UPDATE departments SET name = $1 WHERE id = $2 AND org_id = $3 RETURNING id, name, org_id, created_at',
        [name, deptId, orgId],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Department not found in this organization',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      return res.status(200).json({
        statusCode: 200,
        data: result.rows[0],
        message: 'Department updated successfully',
      });
    } catch (err) {
      throw err;
    }
  }

  // DELETE /orgs/:orgId/departments/:deptId
  @Delete('orgs/:orgId/departments/:deptId')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  async deleteDepartment(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Param('deptId', new ParseUUIDPipe('deptId')) deptId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;

      // Check department exists
      const dept = await this.databaseService.query(
        'SELECT id, name FROM departments WHERE id = $1 AND org_id = $2',
        [deptId, orgId],
      );

      if (dept.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Department not found in this organization',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      // Check if any active employees are mapped
      const mappedEmployees = await this.databaseService.query(
        `SELECT DISTINCT u.id, u.name, u.email, u.role FROM users u
         LEFT JOIN user_departments ud ON ud.user_id = u.id
         WHERE (u.department_id = $1 OR ud.department_id = $1)
         AND u.org_id = $2 AND u.is_active = true`,
        [deptId, orgId],
      );

      if (mappedEmployees.rows.length > 0) {
        return res.status(400).json({
          statusCode: 400,
          error: 'DEPARTMENT_HAS_EMPLOYEES',
          message: `Cannot delete department '${dept.rows[0].name}'. ${mappedEmployees.rows.length} employee(s) are still assigned to this department. Please reassign them to another department first.`,
          data: {
            department: dept.rows[0].name,
            employeeCount: mappedEmployees.rows.length,
            employees: mappedEmployees.rows.map((e: any) => ({
              id: e.id,
              name: e.name,
              email: e.email,
              role: e.role,
            })),
          },
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      // Safe to delete — no employees mapped
      await this.databaseService.query(
        'DELETE FROM user_departments WHERE department_id = $1',
        [deptId],
      );
      await this.databaseService.query(
        'DELETE FROM departments WHERE id = $1',
        [deptId],
      );

      return res.status(200).json({
        statusCode: 200,
        message: `Department '${dept.rows[0].name}' deleted successfully`,
      });
    } catch (err) {
      throw err;
    }
  }

  // PATCH /orgs/:orgId/employees/:empId/department
  @Patch('orgs/:orgId/employees/:empId/department')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  async reassignDepartment(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Param('empId', new ParseUUIDPipe('empId')) empId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;
      const { departmentId } = req.body;

      if (!departmentId) {
        return res.status(400).json({
          statusCode: 400,
          error: 'VALIDATION_ERROR',
          message: 'departmentId is required',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      // Verify department exists in same org
      const dept = await this.databaseService.query(
        'SELECT id, name FROM departments WHERE id = $1 AND org_id = $2',
        [departmentId, orgId],
      );

      if (dept.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Target department not found in this organization',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      // Update employee's department
      const result = await this.databaseService.query(
        `UPDATE users SET department_id = $1, updated_at = NOW()
         WHERE id = $2 AND org_id = $3 AND is_active = true
         RETURNING id, name, email, role, department_id`,
        [departmentId, empId, orgId],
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
        message: `Employee reassigned to '${dept.rows[0].name}' department successfully`,
      });
    } catch (err) {
      throw err;
    }
  }
}
