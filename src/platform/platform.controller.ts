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
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { ROLES } from '../common/constants/roles.constants';
import { DatabaseService } from '../database/database.service';
import { ParseUUIDPipe } from '../common/pipes/parse-uuid.pipe';

@Controller('org')
export class PlatformController {
  constructor(private databaseService: DatabaseService) {}

  // GET /org
  @Get()
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.SUPERADMIN_TEAM)
  async listOrganizations(@Req() req: Request, @Res() res: Response) {
    try {
      const result = await this.databaseService.query(
        'SELECT id, name, slug, is_active, created_at FROM orgs ORDER BY created_at DESC',
      );

      return res.status(200).json({
        statusCode: 200,
        data: result.rows,
        meta: {
          count: result.rows.length,
          requestedBy: req.user.email,
          role: req.user.role,
        },
      });
    } catch (err) {
      throw err;
    }
  }

  // GET /org/:orgId
  @Get(':orgId')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(ROLES.SUPERADMIN, ROLES.SUPERADMIN_TEAM)
  async getOrganization(
    @Param('orgId', new ParseUUIDPipe('orgId')) orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const result = await this.databaseService.query(
        'SELECT id, name, slug, is_active, created_at FROM orgs WHERE id = $1',
        [orgId],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Organization not found',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      return res.status(200).json({
        statusCode: 200,
        data: result.rows[0],
      });
    } catch (err) {
      throw err;
    }
  }

  // POST /org
  @Post()
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(ROLES.SUPERADMIN)
  async createOrganization(@Req() req: Request, @Res() res: Response) {
    try {
      const { name, slug } = req.body;

      if (!name || !slug) {
        return res.status(400).json({
          statusCode: 400,
          error: 'VALIDATION_ERROR',
          message: 'name and slug are required',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      const existing = await this.databaseService.query(
        'SELECT id, name FROM orgs WHERE slug = $1',
        [slug],
      );
      if (existing.rows.length > 0) {
        return res.status(409).json({
          statusCode: 409,
          error: 'DUPLICATE_SLUG',
          message: `Organization with slug '${slug}' already exists. Existing org: '${existing.rows[0].name}' (id: ${existing.rows[0].id})`,
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      const result = await this.databaseService.query(
        `INSERT INTO orgs (name, slug) VALUES ($1, $2)
         RETURNING id, name, slug, is_active, created_at`,
        [name, slug],
      );

      return res.status(201).json({
        statusCode: 201,
        data: result.rows[0],
        message: 'Organization created successfully',
      });
    } catch (err) {
      throw err;
    }
  }

  // PUT /org/:orgId
  @Put(':orgId')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(ROLES.SUPERADMIN)
  async updateOrganization(
    @Param('orgId', new ParseUUIDPipe('orgId')) orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const { name, slug } = req.body;

      if (!name && !slug) {
        return res.status(400).json({
          statusCode: 400,
          error: 'VALIDATION_ERROR',
          message: 'At least one of name or slug is required',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      // Check org exists
      const existing = await this.databaseService.query(
        'SELECT id FROM orgs WHERE id = $1',
        [orgId],
      );
      if (existing.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Organization not found',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      // Check slug uniqueness if slug is being changed
      if (slug) {
        const slugCheck = await this.databaseService.query(
          'SELECT id, name FROM orgs WHERE slug = $1 AND id != $2',
          [slug, orgId],
        );
        if (slugCheck.rows.length > 0) {
          return res.status(409).json({
            statusCode: 409,
            error: 'DUPLICATE_SLUG',
            message: `Slug '${slug}' is already used by '${slugCheck.rows[0].name}'`,
            timestamp: new Date().toISOString(),
            path: req.originalUrl,
          });
        }
      }

      const fields: string[] = [];
      const values: any[] = [];
      let paramIndex = 1;

      if (name) {
        fields.push(`name = $${paramIndex++}`);
        values.push(name);
      }
      if (slug) {
        fields.push(`slug = $${paramIndex++}`);
        values.push(slug);
      }

      values.push(orgId);

      const result = await this.databaseService.query(
        `UPDATE orgs SET ${fields.join(', ')} WHERE id = $${paramIndex}
         RETURNING id, name, slug, is_active, created_at`,
        values,
      );

      return res.status(200).json({
        statusCode: 200,
        data: result.rows[0],
        message: 'Organization updated successfully',
      });
    } catch (err) {
      throw err;
    }
  }

  // PATCH /org/:orgId/activate
  @Patch(':orgId/activate')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(ROLES.SUPERADMIN)
  async activateOrganization(
    @Param('orgId', new ParseUUIDPipe('orgId')) orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const result = await this.databaseService.query(
        `UPDATE orgs SET is_active = true WHERE id = $1
         RETURNING id, name, slug, is_active, created_at`,
        [orgId],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Organization not found',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      return res.status(200).json({
        statusCode: 200,
        data: result.rows[0],
        message: 'Organization activated successfully',
      });
    } catch (err) {
      throw err;
    }
  }

  // PATCH /org/:orgId/deactivate
  @Patch(':orgId/deactivate')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(ROLES.SUPERADMIN)
  async deactivateOrganization(
    @Param('orgId', new ParseUUIDPipe('orgId')) orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const result = await this.databaseService.query(
        `UPDATE orgs SET is_active = false WHERE id = $1
         RETURNING id, name, slug, is_active, created_at`,
        [orgId],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Organization not found',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      return res.status(200).json({
        statusCode: 200,
        data: result.rows[0],
        message: 'Organization deactivated successfully',
      });
    } catch (err) {
      throw err;
    }
  }

  // DELETE /org/:orgId
  @Delete(':orgId')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(ROLES.SUPERADMIN)
  async deleteOrganization(
    @Param('orgId', new ParseUUIDPipe('orgId')) orgId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      // Check org exists
      const existing = await this.databaseService.query(
        'SELECT id, name FROM orgs WHERE id = $1',
        [orgId],
      );
      if (existing.rows.length === 0) {
        return res.status(404).json({
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Organization not found',
          timestamp: new Date().toISOString(),
          path: req.originalUrl,
        });
      }

      // Delete all refresh tokens for users in this org
      await this.databaseService.query(
        'DELETE FROM refresh_tokens WHERE user_id IN (SELECT id FROM users WHERE org_id = $1)',
        [orgId],
      );

      // Delete all login attempts for users in this org
      await this.databaseService.query(
        'DELETE FROM login_attempts WHERE email IN (SELECT email FROM users WHERE org_id = $1)',
        [orgId],
      );

      // Delete all users in this org
      const deletedUsers = await this.databaseService.query(
        'DELETE FROM users WHERE org_id = $1 RETURNING id, name, email',
        [orgId],
      );

      // Delete the organization (departments cascade via ON DELETE CASCADE)
      await this.databaseService.query('DELETE FROM orgs WHERE id = $1', [
        orgId,
      ]);

      return res.status(200).json({
        statusCode: 200,
        message: `Organization '${existing.rows[0].name}' permanently deleted.`,
        data: {
          deletedUsers: deletedUsers.rows.length,
          users: deletedUsers.rows,
        },
      });
    } catch (err) {
      throw err;
    }
  }
}
