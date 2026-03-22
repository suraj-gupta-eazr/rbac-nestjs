import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

// Process-level crash prevention — log and continue, never crash the server
process.on('uncaughtException', (error: Error) => {
  console.error('UNCAUGHT EXCEPTION (process kept alive):', error);
});

process.on('unhandledRejection', (reason: unknown) => {
  console.error('UNHANDLED REJECTION (process kept alive):', reason);
});

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.enableCors();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());

  const PORT = process.env.PORT || 3000;

  await app.listen(PORT);
  console.log(`\n╔══════════════════════════════════════════════════╗`);
  console.log(`║  Davandee HRMS — Auth + RBAC Server (NestJS)     ║`);
  console.log(`║  http://localhost:${PORT}                           ║`);
  console.log(`║  JWT: RS256 (asymmetric)                         ║`);
  console.log(`║  DB: PostgreSQL                                  ║`);
  console.log(`╚══════════════════════════════════════════════════╝\n`);
}

bootstrap().catch((error) => {
  console.error('Failed to start server:', error.message);
  process.exit(1);
});
