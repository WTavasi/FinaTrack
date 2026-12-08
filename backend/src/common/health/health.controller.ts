import { Controller, Get, Header, Module } from '@nestjs/common';
import { Public } from '../../security/policy/public.decorator';

/** Liveness only. Reveals no version, dependency or configuration details. */
@Controller('health')
export class HealthController {
  @Public()
  @Get()
  @Header('Cache-Control', 'no-store')
  get(): { status: 'ok' } {
    return { status: 'ok' };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
