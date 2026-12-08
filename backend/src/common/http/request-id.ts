import type { NextFunction, Request, Response } from 'express';
import { randomToken } from '../../security/crypto';

const REQUEST_ID = Symbol('finatrack.requestId');

type WithRequestId = Request & { [REQUEST_ID]?: string };

/**
 * Assigns every request a random correlation id (ADR-0010). A client-supplied
 * X-Request-Id is never trusted or echoed: it could be used to inject into logs.
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const id = randomToken(16);
  (req as WithRequestId)[REQUEST_ID] = id;
  res.setHeader('X-Request-Id', id);
  next();
}

export function getRequestId(req: Request): string {
  return (req as WithRequestId)[REQUEST_ID] ?? randomToken(16);
}
