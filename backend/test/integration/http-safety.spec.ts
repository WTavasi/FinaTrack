import { Body, Controller, Get, type INestApplication, Module, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../../src/common/bootstrap';
import { HealthModule } from '../../src/common/health/health.controller';
import { JsonLogger } from '../../src/common/logging/json-logger';
import { Public } from '../../src/security/policy/public.decorator';

// DESIGN.md §16 mandatory cases that apply in Phase 0: authentication bypass (default deny),
// fail-closed error handling, injection-shaped input and logging.

@Controller('probe')
class ProbeController {
  @Get('private')
  private(): string {
    return 'should never be reached';
  }

  @Public()
  @Get('explode')
  explode(): never {
    throw new Error("SELECT * FROM users WHERE email='amina@example.com' at /srv/app/dist/x.js:1:1");
  }

  @Public()
  @Post('echo')
  echo(@Body() body: unknown): { ok: true; type: string } {
    return { ok: true, type: typeof body };
  }
}

@Module({ imports: [HealthModule], controllers: [ProbeController] })
class ProbeModule {}

const SAFE_SHAPE = {
  error: { code: expect.any(String) as string, message: expect.any(String) as string, requestId: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/) as string },
};

function assertNoLeak(text: string): void {
  expect(text).not.toMatch(/SELECT|amina@example\.com|\/srv\/|\.js:\d|at \w+ \(|stack/i);
}

describe('HTTP safety', () => {
  let app: INestApplication;
  const logLines: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [ProbeModule] }).compile();
    app = moduleRef.createNestApplication({ bodyParser: false, logger: false });
    configureApp(app, new JsonLogger('test', (l) => logLines.push(l)));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves health without authentication', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('denies any route that is not explicitly public (default deny)', async () => {
    const res = await request(app.getHttpServer()).get('/probe/private').expect(401);
    expect(res.body).toEqual(SAFE_SHAPE);
    expect(res.body.error.code).toBe('unauthenticated');
  });

  it('ignores role and owner headers: still denied', async () => {
    await request(app.getHttpServer())
      .get('/probe/private')
      .set('X-Role', 'admin')
      .set('X-User-Id', '00000000-0000-0000-0000-000000000001')
      .set('Authorization', 'Bearer forged')
      .expect(401);
  });

  it('returns the safe shape for unknown routes', async () => {
    const res = await request(app.getHttpServer()).get('/does-not-exist').expect(404);
    expect(res.body.error.code).toBe('not_found');
  });

  it('never leaks exception details, SQL, PII or stack frames', async () => {
    const res = await request(app.getHttpServer()).get('/probe/explode').expect(500);
    expect(res.body).toEqual(SAFE_SHAPE);
    expect(res.body.error.code).toBe('internal_error');
    assertNoLeak(res.text);
    assertNoLeak(logLines.join('\n'));
  });

  it('rejects malformed JSON with the safe shape', async () => {
    const res = await request(app.getHttpServer())
      .post('/probe/echo')
      .set('Content-Type', 'application/json')
      .send("{\"a\": '; DROP TABLE users; --")
      .expect(400);
    expect(res.body).toEqual(SAFE_SHAPE);
    expect(res.body.error.code).toBe('validation_failed');
    assertNoLeak(res.text);
  });

  it('rejects oversized bodies', async () => {
    const res = await request(app.getHttpServer())
      .post('/probe/echo')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ a: 'x'.repeat(70 * 1024) }))
      .expect(413);
    expect(res.body.error.code).toBe('payload_too_large');
  });

  it('rejects non-object JSON bodies (strict mode)', async () => {
    await request(app.getHttpServer()).post('/probe/echo').set('Content-Type', 'application/json').send('"just a string"').expect(400);
  });

  it('generates its own request id and never echoes a client-supplied one', async () => {
    const res = await request(app.getHttpServer()).get('/probe/private').set('X-Request-Id', 'attacker-chosen-id');
    expect(res.headers['x-request-id']).not.toBe('attacker-chosen-id');
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });
});
