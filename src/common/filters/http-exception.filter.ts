import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Request, Response } from 'express';

export class AppError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    // Safety: if response is already sent, do nothing
    if (response.headersSent) {
      return;
    }

    try {
      // Handle our custom AppError
      if (exception instanceof AppError) {
        response.status(exception.statusCode).json({
          statusCode: exception.statusCode,
          error: exception.code,
          message: exception.message,
          timestamp: new Date().toISOString(),
          path: request.originalUrl,
        });
        return;
      }

      // Handle NestJS HttpException
      if (exception instanceof HttpException) {
        const status = exception.getStatus();
        const exceptionResponse = exception.getResponse();

        if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
          const resp = exceptionResponse as any;
          // Handle class-validator errors
          if (resp.message && Array.isArray(resp.message)) {
            response.status(status).json({
              statusCode: status,
              error: 'VALIDATION_ERROR',
              message: resp.message.join(', '),
              timestamp: new Date().toISOString(),
              path: request.originalUrl,
            });
            return;
          }
          response.status(status).json({
            statusCode: status,
            error: resp.error || 'ERROR',
            message: resp.message || exception.message,
            timestamp: new Date().toISOString(),
            path: request.originalUrl,
          });
          return;
        }

        response.status(status).json({
          statusCode: status,
          error: 'ERROR',
          message: exception.message,
          timestamp: new Date().toISOString(),
          path: request.originalUrl,
        });
        return;
      }

      // Handle PostgreSQL / database errors
      const err = exception as any;
      if (err?.code) {
        // PostgreSQL error code: invalid_text_representation (invalid UUID syntax)
        if (err.code === '22P02') {
          response.status(400).json({
            statusCode: 400,
            error: 'VALIDATION_ERROR',
            message: 'Invalid input syntax: a valid UUID was expected',
            timestamp: new Date().toISOString(),
            path: request.originalUrl,
          });
          return;
        }

        // PostgreSQL error code: unique_violation
        if (err.code === '23505') {
          response.status(409).json({
            statusCode: 409,
            error: 'DUPLICATE_ENTRY',
            message: err.detail || 'A record with this value already exists',
            timestamp: new Date().toISOString(),
            path: request.originalUrl,
          });
          return;
        }

        // PostgreSQL error code: foreign_key_violation
        if (err.code === '23503') {
          response.status(400).json({
            statusCode: 400,
            error: 'FOREIGN_KEY_VIOLATION',
            message: err.detail || 'Referenced record does not exist',
            timestamp: new Date().toISOString(),
            path: request.originalUrl,
          });
          return;
        }
      }

      // Handle unknown errors — always return JSON, never crash
      const statusCode = err?.statusCode ?? HttpStatus.INTERNAL_SERVER_ERROR;

      console.error('Unhandled error:', exception);

      response.status(statusCode).json({
        statusCode,
        error: err?.code ?? 'INTERNAL_ERROR',
        message:
          statusCode === 500
            ? 'An unexpected error occurred'
            : err?.message ?? 'An unexpected error occurred',
        timestamp: new Date().toISOString(),
        path: request.originalUrl,
      });
    } catch (filterError) {
      // Last-resort safety net: if the filter itself throws, send a minimal response
      console.error('Exception filter error:', filterError);
      console.error('Original exception:', exception);
      try {
        if (!response.headersSent) {
          response.status(500).json({
            statusCode: 500,
            error: 'INTERNAL_ERROR',
            message: 'An unexpected error occurred',
          });
        }
      } catch {
        // Truly nothing we can do at this point
      }
    }
  }
}
