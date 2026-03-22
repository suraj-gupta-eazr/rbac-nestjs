import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { ROLES } from '../constants/roles.constants';
import { DatabaseService } from '../../database/database.service';

/**
 * Department Scope Guard
 *
 * For org_manager: looks up assigned departments from the user_departments
 * junction table and injects them into the request for downstream filtering.
 *
 * - req.scopedDepartmentIds — array of department IDs the manager can access
 * - req.scopedDepartmentId  — kept for backward compatibility (first dept)
 *
 * Other roles pass through unmodified.
 */
@Injectable()
export class DeptScopeGuard implements CanActivate {
  constructor(private databaseService: DatabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();

    if (!request.user) return true;

    if (request.user.role === ROLES.ORG_MANAGER) {
      try {
        // Fetch all departments assigned to this manager
        const result = await this.databaseService.query(
          'SELECT department_id FROM user_departments WHERE user_id = $1',
          [request.user.id],
        );

        const deptIds = result.rows.map((r: any) => r.department_id);

        if (deptIds.length > 0) {
          request.scopedDepartmentIds = deptIds;
          request.scopedDepartmentId = deptIds[0]; // backward compatibility
        } else if (request.user.departmentId) {
          // Fallback to JWT departmentId if junction table is empty
          request.scopedDepartmentIds = [request.user.departmentId];
          request.scopedDepartmentId = request.user.departmentId;
        }
      } catch (err) {
        console.error('DeptScopeGuard error:', err);
        // Allow request to proceed — scope won't be applied but won't crash
      }
    }

    return true;
  }
}
