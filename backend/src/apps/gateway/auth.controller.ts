import { Body, Controller, Get, HttpCode, Inject, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { z } from 'zod';
import * as contract from '../../common/contracts/auth';
import { AppError } from '../../common/errors/app-error';
import type { InternalClient } from '../../common/internal-http/internal-client';
import { DeviceSigned } from '../../security/policy/device-signed.decorator';
import { DeviceSignatureGuard, IDENTITY_CLIENT, verified } from './device-signature.guard';

function parse<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body);
  if (!result.success) throw new AppError('validation_failed', 'body_invalid');
  return result.data;
}

/**
 * The app's sign-up and sign-in API (DESIGN.md §5). Every route is signed by the device key
 * (ADR-0004); bodies are validated here and again by identity. Responses carry no-store.
 */
@Controller('v1')
export class AuthController {
  constructor(@Inject(IDENTITY_CLIENT) private readonly identity: InternalClient) {}

  private forDevice<T>(req: Request, path: string, op: string, body: unknown): Promise<T> {
    return this.identity.call<T>('POST', path, op, { body, headers: { 'x-device-key': verified(req).deviceKey } });
  }

  @Post('signup/start')
  @DeviceSigned('device-key', DeviceSignatureGuard)
  start(@Req() req: Request, @Body() body: unknown): Promise<contract.SignupStarted> {
    return this.forDevice(req, '/internal/signup/start', 'signup.start', parse(contract.signupStart, body));
  }

  @Post('signup/verify-email')
  @HttpCode(204)
  @DeviceSigned('device-key', DeviceSignatureGuard)
  async verifyEmail(@Req() req: Request, @Body() body: unknown): Promise<void> {
    await this.forDevice(req, '/internal/signup/verify-email', 'signup.verify-email', parse(contract.signupVerifyEmail, body));
  }

  @Post('signup/password')
  @HttpCode(204)
  @DeviceSigned('device-key', DeviceSignatureGuard)
  async password(@Req() req: Request, @Body() body: unknown): Promise<void> {
    await this.forDevice(req, '/internal/signup/password', 'signup.password', parse(contract.signupPassword, body));
  }

  @Post('signup/totp')
  @DeviceSigned('device-key', DeviceSignatureGuard)
  totp(@Req() req: Request, @Body() body: unknown): Promise<contract.TotpSetup> {
    return this.forDevice(req, '/internal/signup/totp', 'signup.totp', parse(contract.signupTotp, body));
  }

  @Post('signup/complete')
  @DeviceSigned('device-key', DeviceSignatureGuard)
  complete(@Req() req: Request, @Body() body: unknown): Promise<contract.SignupCompleted> {
    return this.forDevice(req, '/internal/signup/complete', 'signup.complete', parse(contract.signupComplete, body));
  }

  @Post('sign-in')
  @DeviceSigned('device-key', DeviceSignatureGuard)
  signIn(@Req() req: Request, @Body() body: unknown): Promise<contract.SignedIn> {
    return this.forDevice(req, '/internal/sign-in', 'auth.sign-in', parse(contract.signIn, body));
  }

  @Post('sign-out')
  @HttpCode(204)
  @DeviceSigned('session', DeviceSignatureGuard)
  async signOut(@Req() req: Request): Promise<void> {
    const session = verified(req).session;
    if (!session) throw new AppError('unauthenticated', 'no_session');
    await this.identity.call('POST', '/internal/sign-out', 'auth.sign-out', {
      userId: session.userId,
      headers: { 'x-session-token': session.token },
    });
  }

  @Get('me')
  @DeviceSigned('session', DeviceSignatureGuard)
  me(@Req() req: Request): Promise<contract.Profile> {
    const session = verified(req).session;
    if (!session) throw new AppError('unauthenticated', 'no_session');
    return this.identity.call('GET', '/internal/me', 'profile.read', { userId: session.userId });
  }
}
