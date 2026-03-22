import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { HrmsModule } from './hrms/hrms.module';
import { AttendanceModule } from './attendance/attendance.module';
import { CrmModule } from './crm/crm.module';
import { TrackingModule } from './tracking/tracking.module';
import { SalesModule } from './sales/sales.module';
import { DepartmentsModule } from './departments/departments.module';
import { PlatformModule } from './platform/platform.module';
import { Controller, Get } from '@nestjs/common';

@Controller()
class HealthController {
  @Get('health')
  health() {
    return {
      status: 'healthy',
      service: 'davandee-auth-rbac',
      timestamp: new Date().toISOString(),
    };
  }
}

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    AuthModule,
    UsersModule,
    HrmsModule,
    AttendanceModule,
    CrmModule,
    TrackingModule,
    SalesModule,
    DepartmentsModule,
    PlatformModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
