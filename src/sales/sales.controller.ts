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
export class SalesController {
  constructor(private databaseService: DatabaseService) {}

  // GET /orgs/:orgId/sales/orders
  @Get('orgs/:orgId/sales/orders')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN, ROLES.ORG_MANAGER)
  @Permissions(MODULES.SALES, ACTIONS.READ)
  async getOrders(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;
      const { status } = req.query;

      let sql = `
        SELECT o.id, o.customer_name, o.amount, o.currency, o.status, o.notes,
               o.created_at, o.updated_at,
               u.name AS created_by_name
        FROM sales_orders o
        LEFT JOIN users u ON u.id = o.created_by
        WHERE o.org_id = $1`;
      const params: any[] = [orgId];

      if (status) {
        sql += ` AND o.status = $${params.length + 1}`;
        params.push(status);
      }

      sql += ' ORDER BY o.created_at DESC';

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

  // GET /orgs/:orgId/sales/orders/:orderId
  @Get('orgs/:orgId/sales/orders/:orderId')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN, ROLES.ORG_MANAGER)
  @Permissions(MODULES.SALES, ACTIONS.READ)
  async getOrder(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Param('orderId', new ParseUUIDPipe('orderId')) orderId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;

      const result = await this.databaseService.query(
        `SELECT o.*, u.name AS created_by_name FROM sales_orders o
         LEFT JOIN users u ON u.id = o.created_by
         WHERE o.id = $1 AND o.org_id = $2`,
        [orderId, orgId],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Order not found',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      return res.json({ statusCode: 200, data: result.rows[0] });
    } catch (err) {
      throw err;
    }
  }

  // POST /orgs/:orgId/sales/orders
  @Post('orgs/:orgId/sales/orders')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  @Permissions(MODULES.SALES, ACTIONS.WRITE)
  async createOrder(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;
      const { customerName, amount, currency, status, notes } = req.body;

      if (!customerName || amount === undefined) {
        return res.status(400).json({
          statusCode: 400,
          error: 'VALIDATION_ERROR',
          message: 'customerName and amount are required',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      const result = await this.databaseService.query(
        `INSERT INTO sales_orders (org_id, customer_name, amount, currency, status, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          orgId,
          customerName,
          amount,
          currency || 'INR',
          status || 'pending',
          notes || null,
          req.user.id,
        ],
      );

      return res.status(201).json({
        statusCode: 201,
        data: result.rows[0],
        message: 'Sales order created successfully',
      });
    } catch (err) {
      throw err;
    }
  }

  // PUT /orgs/:orgId/sales/orders/:orderId
  @Put('orgs/:orgId/sales/orders/:orderId')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  @Permissions(MODULES.SALES, ACTIONS.WRITE)
  async updateOrder(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Param('orderId', new ParseUUIDPipe('orderId')) orderId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;
      const { customerName, amount, currency, status, notes } = req.body;

      const fields: string[] = [];
      const values: any[] = [];
      let i = 1;

      if (customerName) {
        fields.push(`customer_name = $${i++}`);
        values.push(customerName);
      }
      if (amount !== undefined) {
        fields.push(`amount = $${i++}`);
        values.push(amount);
      }
      if (currency) {
        fields.push(`currency = $${i++}`);
        values.push(currency);
      }
      if (status) {
        fields.push(`status = $${i++}`);
        values.push(status);
      }
      if (notes !== undefined) {
        fields.push(`notes = $${i++}`);
        values.push(notes);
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
      values.push(orderId, orgId);

      const result = await this.databaseService.query(
        `UPDATE sales_orders SET ${fields.join(', ')} WHERE id = $${i++} AND org_id = $${i} RETURNING *`,
        values,
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Order not found',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      return res.json({
        statusCode: 200,
        data: result.rows[0],
        message: 'Order updated successfully',
      });
    } catch (err) {
      throw err;
    }
  }

  // DELETE /orgs/:orgId/sales/orders/:id
  @Delete('orgs/:orgId/sales/orders/:id')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN)
  @Permissions(MODULES.SALES, ACTIONS.DELETE)
  async deleteOrder(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Param('id', new ParseUUIDPipe('id')) id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;

      const result = await this.databaseService.query(
        'DELETE FROM sales_orders WHERE id = $1 AND org_id = $2 RETURNING id, customer_name',
        [id, orgId],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Order not found',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      return res.json({
        statusCode: 200,
        message: `Order for '${result.rows[0].customer_name}' deleted successfully`,
      });
    } catch (err) {
      throw err;
    }
  }

  // GET /orgs/:orgId/sales/targets
  @Get('orgs/:orgId/sales/targets')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN, ROLES.ORG_MANAGER)
  @Permissions(MODULES.SALES, ACTIONS.READ)
  async getTargets(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;

      const result = await this.databaseService.query(
        'SELECT * FROM sales_targets WHERE org_id = $1 ORDER BY start_date DESC',
        [orgId],
      );

      return res.json({
        statusCode: 200,
        data: result.rows,
        meta: { count: result.rows.length, orgId },
      });
    } catch (err) {
      throw err;
    }
  }

  // POST /orgs/:orgId/sales/targets
  @Post('orgs/:orgId/sales/targets')
  @UseGuards(AuthGuard, TenantGuard, RolesGuard, PermissionGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.ORG_ADMIN)
  @Permissions(MODULES.SALES, ACTIONS.WRITE)
  async createTarget(
    @Param('orgId', new ParseUUIDPipe('orgId')) _orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const orgId = req.resolvedOrgId || _orgId;
      const { name, target, achieved, currency, startDate, endDate } = req.body;

      if (!name || target === undefined) {
        return res.status(400).json({
          statusCode: 400,
          error: 'VALIDATION_ERROR',
          message: 'name and target are required',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      const result = await this.databaseService.query(
        `INSERT INTO sales_targets (org_id, name, target, achieved, currency, start_date, end_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          orgId,
          name,
          target,
          achieved || 0,
          currency || 'INR',
          startDate || null,
          endDate || null,
        ],
      );

      return res.status(201).json({
        statusCode: 201,
        data: result.rows[0],
        message: 'Sales target created successfully',
      });
    } catch (err) {
      throw err;
    }
  }
}
