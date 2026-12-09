import { AuthService } from '../../src/apps/identity/auth.service';
import type { PrismaClient } from '../../src/common/db/prisma';
import type { Redis } from '../../src/common/redis/redis';
import { generateKeyPairSync } from 'node:crypto';
import {
  configureCrypto,
  encryptField,
  hashPassword,
  keyedHash,
  loadSuiteConfig,
  newTotpSecret,
  resetCryptoForTests,
  verifyPassword,
} from '../../src/security/crypto';
import { codeAt } from '../../src/security/crypto/totp';
import { fakeDb, fakeRedis } from '../support/fake-identity';
import { MemoryKeyProvider } from '../support/memory-key-provider';

// DESIGN.md §5.5 and ADR-0027: the recovery-code path (lost authenticator) and the email path
// (forgotten password), against an in-memory database.

const ALICE = '0b9e1c2a-4f5d-4e6a-8b7c-1d2e3f4a5b6c';
const OLD_PHONE = '11111111-1111-4111-8111-111111111111';
const EMAIL = 'alice@example.com';
const PASSWORD = 'orange tractor violet harbour';
const RECOVERY_CODE = 'abcde-fghjk';
const DAY = 24 * 60 * 60 * 1000;

let db: ReturnType<typeof fakeDb>;
let redis: Map<string, string>;
let mail: { send: jest.Mock };
let audit: { record: jest.Mock };
let service: AuthService;
let oldSecret: string;

const newDeviceKey = () =>
  generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
const enc = async (value: string, tableName: string, column: string, ownerId: string) =>
  JSON.stringify(await encryptField(value, { table: tableName, column, ownerId }));
const step = () => Math.floor(Date.now() / 30_000);
const codeFor = (secret: string, offset = 0) => codeAt(secret, step() + offset);
/** A code that is not valid for any step the verifier accepts (±1). */
const wrongFor = (secret: string) =>
  ['000000', '111111', '222222', '333333'].find((c) => ![-1, 0, 1].some((o) => codeFor(secret, o) === c)) ?? '444444';
const failures = () => Number(redis.get(`identity:sign-in-failures:${aliceLookup}`) ?? 0);
const emailedCode = (): string => {
  const sent = mail.send.mock.calls.map(([m]) => m as { template: string; code?: string }).find((m) => m.template === 'recovery-code');
  if (!sent?.code) throw new Error('no recovery code was emailed');
  return sent.code;
};
let aliceLookup: string;

beforeEach(async () => {
  configureCrypto(new MemoryKeyProvider(), loadSuiteConfig());
  db = fakeDb();
  redis = new Map();
  mail = { send: jest.fn().mockResolvedValue(undefined) };
  audit = { record: jest.fn().mockResolvedValue(undefined) };
  service = new AuthService(db as unknown as PrismaClient, fakeRedis(redis) as unknown as Redis, mail as never, audit as never);

  aliceLookup = await keyedHash(EMAIL, 'email-lookup');
  db.user.rows.push({
    id: ALICE,
    status: 'active',
    emailLookup: aliceLookup,
    email: await enc(EMAIL, 'users', 'email', ALICE),
    preferredName: await enc('Alice', 'users', 'preferred_name', ALICE),
  });
  db.passwordCredential.rows.push({ userId: ALICE, argon2idHash: await hashPassword(PASSWORD) });
  oldSecret = newTotpSecret(EMAIL).secret;
  db.totpFactor.rows.push({ userId: ALICE, secret: await enc(oldSecret, 'totp_factors', 'secret', ALICE), lastUsedStep: null });
  db.recoveryCode.rows.push({ id: 'r1', userId: ALICE, codeHash: await keyedHash(RECOVERY_CODE, 'recovery-code'), usedAt: null });
  db.device.rows.push({ id: OLD_PHONE, userId: ALICE, publicKey: newDeviceKey(), coolingOffUntil: null, revokedAt: null });
});
afterEach(() => {
  resetCryptoForTests();
});

function expectRecoveredDevice(key: string) {
  const device = db.device.rows.find((r) => r.publicKey === key);
  expect(device).toMatchObject({ userId: ALICE, revokedAt: null });
  const until = (device?.coolingOffUntil as Date).getTime() - Date.now();
  expect(until).toBeGreaterThan(DAY - 5000);
  expect(until).toBeLessThanOrEqual(DAY);
  expect(db.session.rows.filter((r) => r.deviceId === device?.id)).toHaveLength(1);
  // The older device is untouched, so it can cancel the new one.
  expect(db.device.rows.find((r) => r.id === OLD_PHONE)?.revokedAt).toBeNull();
}

describe('recovery code and password (lost authenticator)', () => {
  const start = (key: string, overrides: Partial<{ email: string; password: string; recoveryCode: string }> = {}) =>
    service.startCodeRecovery({ email: EMAIL, password: PASSWORD, recoveryCode: RECOVERY_CODE, ...overrides }, key);

  it('sets up a new authenticator, spends the code, and adds the device in cooling-off', async () => {
    const key = newDeviceKey();
    const started = await start(key);
    expect(db.recoveryCode.rows[0]?.usedAt).toBeNull();
    expect(mail.send).not.toHaveBeenCalled();

    const signedIn = await service.completeCodeRecovery(started.recoveryId, codeFor(started.secret), 'iPhone', key);

    expect(signedIn.sessionToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(db.recoveryCode.rows[0]?.usedAt).toBeInstanceOf(Date);
    expectRecoveredDevice(key);
    // The old authenticator no longer works; the new one does.
    const factor = db.totpFactor.rows[0];
    expect(factor?.secret).not.toContain(oldSecret);
    expect(factor?.lastUsedStep).toBe(BigInt(step()));
    expect(mail.send).toHaveBeenCalledWith({
      template: 'recovery-used',
      to: EMAIL,
      name: 'Alice',
      deviceName: 'iPhone',
      method: 'recovery-code',
    });
    expect(audit.record).toHaveBeenCalledWith('recovery.code_completed', 'success', ALICE);
    expect([...redis.keys()].some((k) => k.startsWith('identity:recovery:'))).toBe(false);
  });

  it.each([
    ['a wrong password', { password: 'not the password at all' }],
    ['a wrong recovery code', { recoveryCode: 'zzzzz-zzzzz' }],
    ['an unknown email', { email: 'nobody@example.com' }],
  ])('refuses %s with the one generic error, and counts it as a sign-in failure', async (_, overrides) => {
    await expect(start(newDeviceKey(), overrides)).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(db.recoveryCode.rows[0]?.usedAt).toBeNull();
    if (!('email' in overrides)) expect(failures()).toBe(1);
  });

  it('refuses a used code, a pending account and a device key already on record', async () => {
    db.recoveryCode.rows[0]!.usedAt = new Date();
    await expect(start(newDeviceKey())).rejects.toMatchObject({ code: 'unauthenticated' });

    db.recoveryCode.rows[0]!.usedAt = null;
    await expect(start(db.device.rows[0]!.publicKey as string)).rejects.toMatchObject({ code: 'unauthenticated' });

    db.user.rows[0]!.status = 'pending_verification';
    await expect(start(newDeviceKey())).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('is locked by 5 failures, even with the right details', async () => {
    for (let i = 0; i < 5; i += 1) {
      await expect(start(newDeviceKey(), { password: 'wrong wrong wrong wrong' })).rejects.toMatchObject({ code: 'unauthenticated' });
    }
    await expect(start(newDeviceKey())).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(mail.send).toHaveBeenCalledWith({ template: 'sign-in-locked', to: EMAIL, name: 'Alice' });
  });

  it('allows 3 recoveries a day per address, the same for an address with no account', async () => {
    for (let i = 0; i < 3; i += 1) await start(newDeviceKey());
    await expect(start(newDeviceKey())).rejects.toMatchObject({ code: 'rate_limited' });

    for (let i = 0; i < 3; i += 1) await service.startEmailRecovery('nobody@example.com', newDeviceKey());
    await expect(service.startEmailRecovery('nobody@example.com', newDeviceKey())).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it('binds the recovery to the device that started it, and ends it after 5 wrong codes', async () => {
    const key = newDeviceKey();
    const { recoveryId, secret } = await start(key);
    await expect(service.completeCodeRecovery(recoveryId, codeFor(secret), 'iPhone', newDeviceKey())).rejects.toMatchObject({
      code: 'validation_failed',
    });
    for (let i = 0; i < 5; i += 1) {
      await expect(service.completeCodeRecovery(recoveryId, wrongFor(secret), 'iPhone', key)).rejects.toMatchObject({
        code: 'unauthenticated',
      });
    }
    await expect(service.completeCodeRecovery(recoveryId, codeFor(secret), 'iPhone', key)).rejects.toMatchObject({
      code: 'validation_failed',
    });
    expect(db.session.rows).toHaveLength(0);
  });

  it('fails closed if the code was spent in the meantime: no device, no session, old authenticator kept', async () => {
    const key = newDeviceKey();
    const { recoveryId, secret } = await start(key);
    db.recoveryCode.rows[0]!.usedAt = new Date();

    await expect(service.completeCodeRecovery(recoveryId, codeFor(secret), 'iPhone', key)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    expect(db.device.rows).toHaveLength(1);
    expect(db.session.rows).toHaveLength(0);
    expect(db.totpFactor.rows[0]?.lastUsedStep).toBeNull();
    expect(mail.send).not.toHaveBeenCalled();
  });
});

describe('emailed code and authenticator (forgotten password)', () => {
  it('sets a new password and adds the device in cooling-off', async () => {
    const key = newDeviceKey();
    const { recoveryId } = await service.startEmailRecovery(EMAIL, key);
    expect(mail.send).toHaveBeenCalledWith(expect.objectContaining({ template: 'recovery-code', to: EMAIL, name: 'Alice' }));

    await service.verifyEmailRecovery(recoveryId, emailedCode(), codeFor(oldSecret), key);
    const signedIn = await service.completeEmailRecovery(recoveryId, 'a brand new long passphrase', 'iPhone', key);

    expect(signedIn.sessionToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const hash = db.passwordCredential.rows[0]?.argon2idHash as string;
    expect(await verifyPassword('a brand new long passphrase', hash)).toBe(true);
    expect(await verifyPassword(PASSWORD, hash)).toBe(false);
    expectRecoveredDevice(key);
    expect(mail.send).toHaveBeenCalledWith({ template: 'recovery-used', to: EMAIL, name: 'Alice', deviceName: 'iPhone', method: 'email' });
    expect(audit.record).toHaveBeenCalledWith('recovery.email_completed', 'success', ALICE);
  });

  it('looks the same for an address with no account, sends nothing, and never succeeds', async () => {
    const key = newDeviceKey();
    const started = await service.startEmailRecovery('nobody@example.com', key);
    expect(started.recoveryId).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(mail.send).not.toHaveBeenCalled();
    await expect(service.verifyEmailRecovery(started.recoveryId, '123456', codeFor(oldSecret), key)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
  });

  it('refuses a wrong email code or a wrong authenticator code with the same error', async () => {
    const key = newDeviceKey();
    const { recoveryId } = await service.startEmailRecovery(EMAIL, key);
    const right = emailedCode();
    const wrongEmailCode = right === '999999' ? '999998' : '999999';

    const a = service.verifyEmailRecovery(recoveryId, wrongEmailCode, codeFor(oldSecret), key);
    await expect(a).rejects.toMatchObject({ code: 'unauthenticated' });
    const b = service.verifyEmailRecovery(recoveryId, right, wrongFor(oldSecret), key);
    await expect(b).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(failures()).toBe(2);
  });

  it('refuses an authenticator code that was already used', async () => {
    const key = newDeviceKey();
    const { recoveryId } = await service.startEmailRecovery(EMAIL, key);
    db.totpFactor.rows[0]!.lastUsedStep = BigInt(step() + 1);
    await expect(service.verifyEmailRecovery(recoveryId, emailedCode(), codeFor(oldSecret), key)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
  });

  it('ends after 5 wrong answers', async () => {
    const key = newDeviceKey();
    const { recoveryId } = await service.startEmailRecovery(EMAIL, key);
    const right = emailedCode();
    for (let i = 0; i < 5; i += 1) {
      await expect(service.verifyEmailRecovery(recoveryId, right, wrongFor(oldSecret), key)).rejects.toMatchObject({
        code: 'unauthenticated',
      });
    }
    redis.delete(`identity:sign-in-failures:${aliceLookup}`);
    await expect(service.verifyEmailRecovery(recoveryId, right, codeFor(oldSecret), key)).rejects.toMatchObject({
      code: 'validation_failed',
    });
  });

  it('keeps the steps in order and bound to the device', async () => {
    const key = newDeviceKey();
    const { recoveryId } = await service.startEmailRecovery(EMAIL, key);
    await expect(service.completeEmailRecovery(recoveryId, 'a brand new long passphrase', 'iPhone', key)).rejects.toMatchObject({
      code: 'validation_failed',
    });
    await expect(service.verifyEmailRecovery(recoveryId, emailedCode(), codeFor(oldSecret), newDeviceKey())).rejects.toMatchObject({
      code: 'validation_failed',
    });
    // The code path's id cannot be used on the email path.
    await expect(service.completeCodeRecovery(recoveryId, codeFor(oldSecret), 'iPhone', key)).rejects.toMatchObject({
      code: 'validation_failed',
    });
  });

  it('applies the password policy without ending the recovery', async () => {
    const key = newDeviceKey();
    const { recoveryId } = await service.startEmailRecovery(EMAIL, key);
    await service.verifyEmailRecovery(recoveryId, emailedCode(), codeFor(oldSecret), key);
    await expect(service.completeEmailRecovery(recoveryId, 'short', 'iPhone', key)).rejects.toMatchObject({
      code: 'password_not_allowed',
    });
    await service.completeEmailRecovery(recoveryId, 'a brand new long passphrase', 'iPhone', key);
  });

  it('fails closed when the database fails: no device and no session', async () => {
    const key = newDeviceKey();
    const { recoveryId } = await service.startEmailRecovery(EMAIL, key);
    await service.verifyEmailRecovery(recoveryId, emailedCode(), codeFor(oldSecret), key);
    db.$transaction = () => Promise.reject(new Error('database down'));

    await expect(service.completeEmailRecovery(recoveryId, 'a brand new long passphrase', 'iPhone', key)).rejects.toThrow();
    expect(db.session.rows).toHaveLength(0);
    expect(mail.send).not.toHaveBeenCalledWith(expect.objectContaining({ template: 'recovery-used' }));
  });
});
