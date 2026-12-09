import { AuthService } from '../../src/apps/identity/auth.service';
import type { PrismaClient } from '../../src/common/db/prisma';
import type { Redis } from '../../src/common/redis/redis';
import { generateKeyPairSync } from 'node:crypto';
import { configureCrypto, encryptField, hashPassword, keyedHash, loadSuiteConfig, randomToken, resetCryptoForTests } from '../../src/security/crypto';
import { fakeDb, fakeRedis } from '../support/fake-identity';
import { MemoryKeyProvider } from '../support/memory-key-provider';

// ADR-0028: recovery by approval from another device, against an in-memory database. The new
// device proves the password; a settled device of the same account types the code it shows.

const ALICE = '0b9e1c2a-4f5d-4e6a-8b7c-1d2e3f4a5b6c';
const BOB = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
const OLD_PHONE = '11111111-1111-4111-8111-111111111111';
const NEW_PHONE = '22222222-2222-4222-8222-222222222222';
const BOBS_PHONE = '33333333-3333-4333-8333-333333333333';
const EMAIL = 'alice@example.com';
const PASSWORD = 'orange tractor violet harbour';
const DAY = 24 * 60 * 60 * 1000;

let db: ReturnType<typeof fakeDb>;
let redis: Map<string, string>;
let mail: { send: jest.Mock };
let audit: { record: jest.Mock };
let service: AuthService;
let oldPhoneToken: string;

const newDeviceKey = () =>
  generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
const enc = async (value: string, tableName: string, column: string, ownerId: string) =>
  JSON.stringify(await encryptField(value, { table: tableName, column, ownerId }));
const failures = async () => Number(redis.get(`identity:sign-in-failures:${await keyedHash(EMAIL, 'email-lookup')}`) ?? 0);
const start = (key: string, password = PASSWORD) => service.startDeviceRecovery({ email: EMAIL, password, deviceName: 'New iPhone' }, key);
/** Any 6-digit code other than `code`. */
const otherThan = (code: string) => (code === '000000' ? '111111' : '000000');

async function addDevice(id: string, userId: string, coolingOffUntil: Date | null) {
  const at = new Date(Date.now() - 30 * DAY);
  db.device.rows.push({
    id,
    userId,
    publicKey: newDeviceKey(),
    name: await enc('Phone', 'devices', 'name', userId),
    createdAt: at,
    lastSeenAt: at,
    coolingOffUntil,
    revokedAt: null,
  });
}

async function addSession(userId: string, deviceId: string): Promise<string> {
  const token = randomToken(32);
  // An hour old: not fresh. Approval does not need step-up (ADR-0028).
  const at = new Date(Date.now() - 60 * 60 * 1000);
  db.session.rows.push({
    tokenHash: await keyedHash(token, 'session-token'),
    userId,
    deviceId,
    aal: 2,
    authenticatedAt: at,
    lastUsedAt: at,
    expiresAt: new Date(Date.now() + 20 * DAY),
    revokedAt: null,
  });
  return token;
}

beforeEach(async () => {
  configureCrypto(new MemoryKeyProvider(), loadSuiteConfig());
  db = fakeDb();
  redis = new Map();
  mail = { send: jest.fn().mockResolvedValue(undefined) };
  audit = { record: jest.fn().mockResolvedValue(undefined) };
  service = new AuthService(db as unknown as PrismaClient, fakeRedis(redis) as unknown as Redis, mail as never, audit as never);

  for (const [id, email, name] of [
    [ALICE, EMAIL, 'Alice'],
    [BOB, 'bob@example.com', 'Bob'],
  ] as const) {
    db.user.rows.push({
      id,
      status: 'active',
      emailLookup: await keyedHash(email, 'email-lookup'),
      email: await enc(email, 'users', 'email', id),
      preferredName: await enc(name, 'users', 'preferred_name', id),
    });
    db.passwordCredential.rows.push({ userId: id, argon2idHash: await hashPassword(PASSWORD) });
  }
  await addDevice(OLD_PHONE, ALICE, null);
  await addDevice(BOBS_PHONE, BOB, null);
  oldPhoneToken = await addSession(ALICE, OLD_PHONE);
});
afterEach(() => {
  resetCryptoForTests();
});

describe('approval from another device (ADR-0028)', () => {
  it('signs the new device in, in cooling-off, once a settled device types its code', async () => {
    const key = newDeviceKey();
    const started = await start(key);
    expect(started.approvalCode).toMatch(/^\d{6}$/);
    expect(JSON.stringify([...redis.values()])).not.toContain(started.approvalCode);
    expect(JSON.stringify([...redis.values()])).not.toContain('New iPhone');

    // The older device sees the request; the new device is told to wait.
    const overview = await service.security(ALICE, oldPhoneToken);
    expect(overview.approvalRequest).toMatchObject({ deviceName: 'New iPhone' });
    await expect(service.completeDeviceRecovery(started.recoveryId, key)).resolves.toEqual({ approved: false });

    await service.approveDevice(ALICE, oldPhoneToken, started.approvalCode);
    const done = await service.completeDeviceRecovery(started.recoveryId, key);

    expect(done).toMatchObject({ approved: true, sessionToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
    const device = db.device.rows.find((r) => r.publicKey === key);
    expect(device).toMatchObject({ userId: ALICE, revokedAt: null });
    expect((device?.coolingOffUntil as Date).getTime() - Date.now()).toBeGreaterThan(DAY - 5000);
    expect(db.device.rows.find((r) => r.id === OLD_PHONE)?.revokedAt).toBeNull();
    expect(mail.send).toHaveBeenCalledWith({ template: 'recovery-used', to: EMAIL, name: 'Alice', deviceName: 'New iPhone', method: 'device' });
    expect(audit.record).toHaveBeenCalledWith('recovery.device_completed', 'success', ALICE);
    expect([...redis.keys()].some((k) => /^identity:recovery(-approval)?:/.test(k))).toBe(false);
    expect((await service.security(ALICE, oldPhoneToken)).approvalRequest).toBeNull();
  });

  it('refuses a wrong password or a known device key with the generic error, counted as a sign-in failure', async () => {
    await expect(start(newDeviceKey(), 'not the password at all')).rejects.toMatchObject({ code: 'unauthenticated' });
    await expect(start(db.device.rows[0]!.publicKey as string)).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(await failures()).toBe(2);
    expect([...redis.keys()].some((k) => k.startsWith('identity:recovery:'))).toBe(false);
  });

  it('refuses the right password while the account is locked out', async () => {
    redis.set(`identity:sign-in-failures:${await keyedHash(EMAIL, 'email-lookup')}`, '5');
    await expect(start(newDeviceKey())).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('ends the request after five wrong codes, and does not touch the sign-in lockout', async () => {
    const key = newDeviceKey();
    const started = await start(key);
    const wrong = otherThan(started.approvalCode);
    for (let i = 0; i < 5; i += 1) {
      await expect(service.approveDevice(ALICE, oldPhoneToken, wrong)).rejects.toMatchObject({ code: 'validation_failed' });
    }
    await expect(service.approveDevice(ALICE, oldPhoneToken, started.approvalCode)).rejects.toMatchObject({ code: 'not_found' });
    await expect(service.completeDeviceRecovery(started.recoveryId, key)).rejects.toMatchObject({ code: 'validation_failed' });
    expect(await failures()).toBe(0);
  });

  it('can be approved only by a settled device of the same account', async () => {
    const started = await start(newDeviceKey());
    await addDevice(NEW_PHONE, ALICE, new Date(Date.now() + DAY));
    const coolingOffToken = await addSession(ALICE, NEW_PHONE);
    await expect(service.approveDevice(ALICE, coolingOffToken, started.approvalCode)).rejects.toMatchObject({ code: 'cooling_off' });

    // Bob's session sees no request and cannot approve Alice's (IDOR).
    const bobsToken = await addSession(BOB, BOBS_PHONE);
    expect((await service.security(BOB, bobsToken)).approvalRequest).toBeNull();
    await expect(service.approveDevice(BOB, bobsToken, started.approvalCode)).rejects.toMatchObject({ code: 'not_found' });
    // A user id that does not match the session is refused before anything else.
    await expect(service.approveDevice(BOB, oldPhoneToken, started.approvalCode)).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('can be declined from any signed-in device, after which the new device gets nothing', async () => {
    const key = newDeviceKey();
    const started = await start(key);
    await addDevice(NEW_PHONE, ALICE, new Date(Date.now() + DAY));
    await service.declineDevice(ALICE, await addSession(ALICE, NEW_PHONE));
    await expect(service.completeDeviceRecovery(started.recoveryId, key)).rejects.toMatchObject({ code: 'validation_failed' });
    await expect(service.approveDevice(ALICE, oldPhoneToken, started.approvalCode)).rejects.toMatchObject({ code: 'not_found' });
    // Declining again is harmless.
    await expect(service.declineDevice(ALICE, oldPhoneToken)).resolves.toBeUndefined();
  });

  it('keeps one open request per account: a new one replaces the old', async () => {
    const firstKey = newDeviceKey();
    const first = await start(firstKey);
    const second = await start(newDeviceKey());
    await expect(service.completeDeviceRecovery(first.recoveryId, firstKey)).rejects.toMatchObject({ code: 'validation_failed' });
    await service.approveDevice(ALICE, oldPhoneToken, second.approvalCode);
  });

  it('is bound to the device key that started it', async () => {
    const started = await start(newDeviceKey());
    await service.approveDevice(ALICE, oldPhoneToken, started.approvalCode);
    await expect(service.completeDeviceRecovery(started.recoveryId, newDeviceKey())).rejects.toMatchObject({ code: 'validation_failed' });
  });

  it('fails closed if the approving device was removed before the new device finished', async () => {
    const key = newDeviceKey();
    const started = await start(key);
    await service.approveDevice(ALICE, oldPhoneToken, started.approvalCode);
    db.device.rows.find((r) => r.id === OLD_PHONE)!.revokedAt = new Date();
    await expect(service.completeDeviceRecovery(started.recoveryId, key)).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(db.device.rows.some((r) => r.publicKey === key)).toBe(false);
    expect(db.session.rows).toHaveLength(1);
  });

  it('counts towards the 3 recovery starts a day', async () => {
    for (let i = 0; i < 3; i += 1) await start(newDeviceKey());
    await expect(start(newDeviceKey())).rejects.toMatchObject({ code: 'rate_limited' });
  });
});
