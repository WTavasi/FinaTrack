import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ExecutionContext } from '@nestjs/common';
import { BadRequestException, HttpException } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { AppError } from '../../src/common/errors/app-error';
import { ERROR_CATALOGUE, isErrorCode } from '../../src/common/errors/error-codes';
import { toErrorCode } from '../../src/common/errors/safe-exception.filter';
import { DefaultDenyGuard } from '../../src/security/policy/default-deny.guard';

const context = { getHandler: () => () => undefined, getClass: () => Object } as unknown as ExecutionContext;

function guardWith(getAllAndOverride: () => unknown): DefaultDenyGuard {
  return new DefaultDenyGuard({ getAllAndOverride } as unknown as Reflector);
}

describe('DefaultDenyGuard (ADR-0010)', () => {
  it('allows only an explicit true', () => {
    expect(guardWith(() => true).canActivate(context)).toBe(true);
  });

  it.each([undefined, null, false, 'true', 1, {}])('denies metadata %p', (value) => {
    expect(() => guardWith(() => value).canActivate(context)).toThrow(AppError);
  });

  it('denies when the policy check itself throws', () => {
    const guard = guardWith(() => {
      throw new Error('reflector broke');
    });
    expect(() => guard.canActivate(context)).toThrow(expect.objectContaining({ code: 'unauthenticated' }) as Error);
  });
});

describe('error mapping', () => {
  it('maps unknown exceptions to internal_error', () => {
    expect(toErrorCode(new TypeError('x'))).toBe('internal_error');
    expect(toErrorCode('string thrown')).toBe('internal_error');
    expect(toErrorCode(null)).toBe('internal_error');
    expect(toErrorCode({ status: 200 })).toBe('internal_error');
  });

  it('maps HTTP exceptions by status', () => {
    expect(toErrorCode(new BadRequestException())).toBe('validation_failed');
    expect(toErrorCode(new HttpException('x', 429))).toBe('rate_limited');
    expect(toErrorCode(new HttpException('x', 418))).toBe('internal_error');
  });

  it('keeps AppError codes', () => {
    expect(toErrorCode(new AppError('step_up_required'))).toBe('step_up_required');
  });

  it('recognises catalogue codes only', () => {
    expect(isErrorCode('not_found')).toBe(true);
    expect(isErrorCode('toString')).toBe(false);
  });

  it('matches docs/design/error-codes.md', () => {
    const doc = readFileSync(join(__dirname, '../../../docs/design/error-codes.md'), 'utf8');
    const documented = [...doc.matchAll(/^\| `([a-z_]+)` \| (\d{3}) \|/gm)].map((m) => [m[1], Number(m[2])]);
    const catalogue = Object.entries(ERROR_CATALOGUE).map(([code, { status }]) => [code, status]);
    expect(documented.sort()).toEqual(catalogue.sort());
  });
});
