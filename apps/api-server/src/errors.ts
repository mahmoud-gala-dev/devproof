import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import type { AppInstance } from './types.js';
import { ZodError } from 'zod';
import type { ErrorCode } from '@devproof/shared-types';

export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, 'VALIDATION_FAILED', message, details);
export const unauthenticated = (message = 'Sign in to continue') =>
  new AppError(401, 'UNAUTHENTICATED', message);
export const forbidden = (message = 'You do not have permission to perform this action') =>
  new AppError(403, 'FORBIDDEN', message);
export const notFound = (message = 'Not found') => new AppError(404, 'NOT_FOUND', message);
export const conflict = (message: string) => new AppError(409, 'CONFLICT', message);

const STATUS_FOR_CODE: Record<string, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  UNSUPPORTED_MEDIA_TYPE: 415,
  PAYLOAD_TOO_LARGE: 413,
  INTERNAL_ERROR: 500,
};

interface ErrorWithCode extends Error {
  code?: string;
  statusCode?: number;
}

/**
 * One error handler for the whole API. Internal errors never leak a stack trace or
 * a driver message to the caller; they are logged with the request id instead.
 */
export function registerErrorHandler(app: AppInstance): void {
  app.setErrorHandler((error: FastifyError | Error, request: FastifyRequest, reply: FastifyReply) => {
    const requestId = request.id;

    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Request validation failed',
          details: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
          requestId,
        },
      });
    }

    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: { code: error.code, message: error.message, details: error.details, requestId },
      });
    }

    const coded = error as ErrorWithCode;
    if (coded.code && STATUS_FOR_CODE[coded.code]) {
      return reply.status(STATUS_FOR_CODE[coded.code]!).send({
        error: { code: coded.code, message: coded.message, requestId },
      });
    }

    if ((error as FastifyError).validation) {
      const issues = (error as FastifyError).validation as Array<{
        path?: Array<string | number>;
        instancePath?: string;
        message?: string;
      }>;
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Request validation failed',
          details: issues.map((issue) => ({
            path: Array.isArray(issue.path)
              ? issue.path.join('.')
              : (issue.instancePath ?? '').replace(/^\//, '').replace(/\//g, '.'),
            message: issue.message ?? 'Invalid value',
          })),
          requestId,
        },
      });
    }

    const statusCode = (error as FastifyError).statusCode ?? 500;
    if (statusCode >= 500) {
      request.log.error({ err: error }, 'unhandled request error');
      return reply.status(500).send({
        error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on our side', requestId },
      });
    }

    return reply.status(statusCode).send({
      error: { code: 'VALIDATION_FAILED', message: error.message, requestId },
    });
  });

  app.setNotFoundHandler((request: FastifyRequest, reply: FastifyReply) => {
    reply.status(404).send({
      error: { code: 'NOT_FOUND', message: `Route ${request.method} ${request.url} not found`, requestId: request.id },
    });
  });
}
