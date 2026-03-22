import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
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
import { DatabaseService } from '../database/database.service';
import { ParseUUIDPipe } from '../common/pipes/parse-uuid.pipe';

@Controller()
export class CrmController {
  constructor(private databaseService: DatabaseService) {}

  // GET /orgs/:orgId/crm/leads
  @Get('orgs/:orgId/crm/leads')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN, ROLES.ORG_MANAGER)
  @Permissions(MODULES.CRM, ACTIONS.READ)
  async getLeads(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;
      const { status } = req.query;

      let sql = `
        SELECT l.id, l.name, l.email, l.phone, l.company, l.status, l.source, l.notes,
               l.created_at, l.updated_at,
               u1.name AS assigned_to_name, u1.email AS assigned_to_email,
               u2.name AS created_by_name
        FROM crm_leads l
        LEFT JOIN users u1 ON u1.id = l.assigned_to
        LEFT JOIN users u2 ON u2.id = l.created_by
        WHERE l.org_id = $1`;
      const params: any[] = [orgId];

      if (status) {
        sql += ` AND l.status = $${params.length + 1}`;
        params.push(status);
      }

      sql += ' ORDER BY l.created_at DESC';

      const result = await this.databaseService.query(sql, params);

      return res.json({
        statusCode: 200,
        data: result.rows,
        meta: { count: result.rows.length, orgId },
      });
    } catch (err) {
      throw err;
    }
  }

  // GET /orgs/:orgId/crm/leads/:leadId
  @Get('orgs/:orgId/crm/leads/:leadId')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN, ROLES.ORG_MANAGER)
  @Permissions(MODULES.CRM, ACTIONS.READ)
  async getLead(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Param('leadId', new ParseUUIDPipe('leadId')) leadId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;

      const result = await this.databaseService.query(
        `SELECT l.*, u1.name AS assigned_to_name, u2.name AS created_by_name
         FROM crm_leads l
         LEFT JOIN users u1 ON u1.id = l.assigned_to
         LEFT JOIN users u2 ON u2.id = l.created_by
         WHERE l.id = $1 AND l.org_id = $2`,
        [leadId, orgId],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Lead not found',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      return res.json({ statusCode: 200, data: result.rows[0] });
    } catch (err) {
      throw err;
    }
  }

  // POST /orgs/:orgId/crm/leads
  @Post('orgs/:orgId/crm/leads')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  @Permissions(MODULES.CRM, ACTIONS.WRITE)
  async createLead(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;
      const { name, email, phone, company, status, source, notes, assignedTo } =
        req.body;

      if (!name) {
        return res.status(400).json({
          statusCode: 400,
          error: 'VALIDATION_ERROR',
          message: 'Lead name is required',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      const result = await this.databaseService.query(
        `INSERT INTO crm_leads (org_id, name, email, phone, company, status, source, notes, assigned_to, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          orgId,
          name,
          email || null,
          phone || null,
          company || null,
          status || 'new',
          source || null,
          notes || null,
          assignedTo || null,
          req.user.id,
        ],
      );

      return res.status(201).json({
        statusCode: 201,
        data: result.rows[0],
        message: 'Lead created successfully',
      });
    } catch (err) {
      throw err;
    }
  }

  // PUT /orgs/:orgId/crm/leads/:leadId
  @Put('orgs/:orgId/crm/leads/:leadId')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  @Permissions(MODULES.CRM, ACTIONS.WRITE)
  async updateLead(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Param('leadId', new ParseUUIDPipe('leadId')) leadId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;
      const { name, email, phone, company, status, source, notes, assignedTo } =
        req.body;

      const fields: string[] = [];
      const values: any[] = [];
      let i = 1;

      if (name) {
        fields.push(`name = $${i++}`);
        values.push(name);
      }
      if (email !== undefined) {
        fields.push(`email = $${i++}`);
        values.push(email);
      }
      if (phone !== undefined) {
        fields.push(`phone = $${i++}`);
        values.push(phone);
      }
      if (company !== undefined) {
        fields.push(`company = $${i++}`);
        values.push(company);
      }
      if (status) {
        fields.push(`status = $${i++}`);
        values.push(status);
      }
      if (source !== undefined) {
        fields.push(`source = $${i++}`);
        values.push(source);
      }
      if (notes !== undefined) {
        fields.push(`notes = $${i++}`);
        values.push(notes);
      }
      if (assignedTo !== undefined) {
        fields.push(`assigned_to = $${i++}`);
        values.push(assignedTo);
      }

      if (fields.length === 0) {
        return res.status(400).json({
          statusCode: 400,
          error: 'VALIDATION_ERROR',
          message: 'At least one field to update is required',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      fields.push('updated_at = NOW()');
      values.push(leadId, orgId);

      const result = await this.databaseService.query(
        `UPDATE crm_leads SET ${fields.join(', ')} WHERE id = $${i++} AND org_id = $${i} RETURNING *`,
        values,
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Lead not found',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      return res.json({
        statusCode: 200,
        data: result.rows[0],
        message: 'Lead updated successfully',
      });
    } catch (err) {
      throw err;
    }
  }

  // DELETE /orgs/:orgId/crm/leads/:id
  @Delete('orgs/:orgId/crm/leads/:id')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN)
  @Permissions(MODULES.CRM, ACTIONS.DELETE)
  async deleteLead(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Param('id', new ParseUUIDPipe('id')) id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;

      const result = await this.databaseService.query(
        'DELETE FROM crm_leads WHERE id = $1 AND org_id = $2 RETURNING id, name',
        [id, orgId],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Lead not found',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      return res.json({
        statusCode: 200,
        message: `Lead '${result.rows[0].name}' deleted successfully`,
      });
    } catch (err) {
      throw err;
    }
  }
}
