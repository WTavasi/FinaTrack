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
  randomToken,
  resetCryptoForTests,
} from '../../src/security/crypto';
import { codeAt } from '../../src/security/crypto/totp';
import { MemoryKeyProvider } from '../support/memory-key-provider';

// DESIGN.md §5.4 and §6.2: step-up, cooling-off, device removal and new recovery codes, against
// an in-memory database. The end-to-end flow (infra/scripts/auth-flow.mjs) covers the real one.

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

function matches(row: Row, where: Where): boolean {
  return Object.entries(where).every(([key, want]) => {
    if (key === 'OR') return (want as Where[]).some((w) => matches(row, w));
    const have = row[key];
    if (want !== null && typeof want === 'object' && !(want instanceof Date)) {
      const op = want as { gt?: Date | bigint; lt?: Date | bigint };
      if (op.gt !== undefined) return have !== null && (have as Date | bigint) > op.gt;
      if (op.lt !== undefined) return have !== null && (have as Date | bigint) < op.lt;
    }
    if (want instanceof Date) return have instanceof Date && have.getTime() === want.getTime();
    return have === want;
  });
}

/** Runs the fake operation now (as Prisma queues it) and reports a throw as a rejection. */
function settle<T>(work: () => T): Promise<T> {
  try {
    return Promise.resolve(work());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

function table(rows: Row[]) {
  const find = (where: Where) => rows.find((r) => matches(r, where)) ?? null;
  return {
    rows,
    findFirst: ({ where }: { where: Where }) => settle(() => find(where)),
    findUnique: ({ where }: { where: Where }) => settle(() => find(where)),
    findUniqueOrThrow: ({ where }: { where: Where }) =>
      settle(() => {
        const row = find(where);
        if (!row) throw new Error('not found');
        return row;
      }),
    findMany: ({ where }: { where: Where }) =>
      settle(() =>
        rows.filter((r) => matches(r, where)).sort((a, b) => (a.createdAt as Date).getTime() - (b.createdAt as Date).getTime()),
      ),
    count: ({ where }: { where: Where }) => settle(() => rows.filter((r) => matches(r, where)).length),
    create: ({ data }: { data: Row }) =>
      settle(() => {
        rows.push({ revokedAt: null, ...data });
        return data;
      }),
    createMany: ({ data }: { data: Row[] }) =>
      settle(() => {
        data.forEach((d) => rows.push({ usedAt: null, ...d }));
        return { count: data.length };
      }),
    deleteMany: ({ where }: { where: Where }) =>
      settle(() => {
        const keep = rows.filter((r) => !matches(r, where));
        const count = rows.length - keep.length;
        rows.splice(0, rows.length, ...keep);
        return { count };
      }),
    update: ({ where, data }: { where: Where; data: Row }) =>
      settle(() => {
        const row = find(where);
        if (!row) throw new Error('not found');
        return Object.assign(row, data);
      }),
    updateMany: ({ where, data }: { where: Where; data: Row }) =>
      settle(() => {
        const hit = rows.filter((r) => matches(r, where));
        hit.forEach((r) => Object.assign(r, data));
        return { count: hit.length };
      }),
  };
}

const ALICE = '0b9e1c2a-4f5d-4e6a-8b7c-1d2e3f4a5b6c';
const BOB = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
const OLD_PHONE = '11111111-1111-4111-8111-111111111111';
const NEW_PHONE = '22222222-2222-4222-8222-222222222222';
const BOBS_PHONE = '33333333-3333-4333-8333-333333333333';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

let db: ReturnType<typeof fakeDb>;
let redis: Map<string, number>;
let mail: { send: jest.Mock };
let audit: { record: jest.Mock };
let service: AuthService;
let totpSecret: string;

function fakeDb() {
  const tables = {
    user: table([]),
    session: table([]),
    device: table([]),
    recoveryCode: table([]),
    totpFactor: table([]),
    passwordCredential: table([]),
  };
  return {
    ...tables,
    $transaction: (work: unknown) =>
      typeof work === 'function' ? (work as (tx: unknown) => Promise<unknown>)(tables) : Promise.all(work as Promise<unknown>[]),
  };
}

function fakeRedis(store: Map<string, number>) {
  return {
    get: (key: string) => settle(() => (store.has(key) ? String(store.get(key)) : null)),
    incr: (key: string) =>
      settle(() => {
        store.set(key, (store.get(key) ?? 0) + 1);
        return store.get(key);
      }),
    expire: () => settle(() => 1),
    del: (key: string) => settle(() => (store.delete(key) ? 1 : 0)),
  };
}

const enc = async (value: string, tableName: string, column: string, ownerId: string) =>
  JSON.stringify(await encryptField(value, { table: tableName, column, ownerId }));

async function addDevice(id: string, userId: string, name: string, coolingOffUntil: Date | null, createdAt: Date) {
  db.device.rows.push({
    id,
    userId,
    name: await enc(name, 'devices', 'name', userId),
    createdAt,
    lastSeenAt: createdAt,
    coolingOffUntil,
    revokedAt: null,
  });
}

/** A session on the device; `ageMs` is how long ago it was authenticated. */
async function addSession(userId: string, deviceId: string, ageMs = 0): Promise<string> {
  const token = randomToken(32);
  const at = new Date(Date.now() - ageMs);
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

const currentStep = () => Math.floor(Date.now() / 30_000);
const totp = (offset = 0) => codeAt(totpSecret, currentStep() + offset);
/** A code that is not valid for any step the verifier accepts (±1). */
const wrongCode = () => ['000000', '111111', '222222', '333333'].find((c) => ![-1, 0, 1].some((o) => totp(o) === c)) ?? '444444';
const openSessions = (deviceId: string) => db.session.rows.filter((r) => r.deviceId === deviceId && r.revokedAt === null);
const isRevoked = (deviceId: string) => db.device.rows.find((r) => r.id === deviceId)?.revokedAt instanceof Date;

beforeEach(async () => {
  configureCrypto(new MemoryKeyProvider(), loadSuiteConfig());
  db = fakeDb();
  redis = new Map();
  mail = { send: jest.fn().mockResolvedValue(undefined) };
  audit = { record: jest.fn().mockResolvedValue(undefined) };
  service = new AuthService(db as unknown as PrismaClient, fakeRedis(redis) as unknown as Redis, mail as never, audit as never);

  totpSecret = newTotpSecret('alice@example.com').secret;
  for (const [id, email, name] of [
    [ALICE, 'alice@example.com', 'Alice'],
    [BOB, 'bob@example.com', 'Bob'],
  ] as const) {
    db.user.rows.push({
      id,
      status: 'active',
      email: await enc(email, 'users', 'email', id),
      preferredName: await enc(name, 'users', 'preferred_name', id),
    });
  }
  db.totpFactor.rows.push({ userId: ALICE, secret: await enc(totpSecret, 'totp_factors', 'secret', ALICE), lastUsedStep: null });
  await addDevice(OLD_PHONE, ALICE, 'Old phone', null, new Date(Date.now() - 30 * DAY));
  await addDevice(NEW_PHONE, ALICE, 'New phone', new Date(Date.now() + 20 * 60 * MINUTE), new Date(Date.now() - 4 * 60 * MINUTE));
  await addDevice(BOBS_PHONE, BOB, 'Bob phone', null, new Date(Date.now() - 10 * DAY));
  db.recoveryCode.rows.push({ id: 'r1', userId: ALICE, codeHash: 'old-code', usedAt: null });
});
afterEach(() => {
  resetCryptoForTests();
});

describe('step-up (§5.4, ADR-0004)', () => {
  it('rotates the session: the old token is revoked, the new one keeps the absolute expiry', async () => {
    const token = await addSession(ALICE, OLD_PHONE, 10 * MINUTE);
    const before = db.session.rows[0];
    const result = await service.stepUp(ALICE, token, totp());

    expect(result.sessionToken).not.toBe(token);
    expect(before?.revokedAt).toBeInstanceOf(Date);
    const fresh = db.session.rows.find((r) => r.tokenHash !== before?.tokenHash);
    expect(fresh).toMatchObject({ userId: ALICE, deviceId: OLD_PHONE, revokedAt: null, expiresAt: before?.expiresAt });
    expect(Date.now() - (fresh?.authenticatedAt as Date).getTime()).toBeLessThan(1000);
    expect(result.expiresAt).toBe((before?.expiresAt as Date).toISOString());
    expect(audit.record).toHaveBeenCalledWith('auth.step_up', 'success', ALICE);
  });

  it('refuses a wrong code and a replayed code', async () => {
    const token = await addSession(ALICE, OLD_PHONE);
    await expect(service.stepUp(ALICE, token, wrongCode())).rejects.toMatchObject({
      code: 'validation_failed',
    });
    const code = totp();
    const { sessionToken } = await service.stepUp(ALICE, token, code);
    await expect(service.stepUp(ALICE, sessionToken, code)).rejects.toMatchObject({ code: 'validation_failed' });
  });

  it('stops after 5 wrong codes per session, even for the right code', async () => {
    const token = await addSession(ALICE, OLD_PHONE);
    const wrong = wrongCode();
    for (let i = 0; i < 5; i += 1) {
      await expect(service.stepUp(ALICE, token, wrong)).rejects.toMatchObject({ code: 'validation_failed' });
    }
    await expect(service.stepUp(ALICE, token, totp())).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it.each([
    ['a revoked session', async () => {
      const token = await addSession(ALICE, OLD_PHONE);
      db.session.rows.forEach((r) => (r.revokedAt = new Date()));
      return { user: ALICE, token };
    }],
    ['another user\'s session', async () => ({ user: ALICE, token: await addSession(BOB, BOBS_PHONE) })],
    ['a session on a removed device', async () => {
      const token = await addSession(ALICE, OLD_PHONE);
      db.device.rows.forEach((r) => (r.revokedAt = new Date()));
      return { user: ALICE, token };
    }],
    ['an unknown token', () => Promise.resolve({ user: ALICE, token: randomToken(32) })],
  ])('fails closed for %s', async (_, setup) => {
    const { user, token } = await setup();
    await expect(service.stepUp(user, token, totp())).rejects.toMatchObject({ code: 'unauthenticated' });
    await expect(service.security(user, token)).rejects.toMatchObject({ code: 'unauthenticated' });
    await expect(service.removeDevice(user, token, NEW_PHONE)).rejects.toMatchObject({ code: 'unauthenticated' });
    await expect(service.newRecoveryCodes(user, token)).rejects.toMatchObject({ code: 'unauthenticated' });
  });
});

describe('Security Centre overview (§14.8)', () => {
  it('lists only the user\'s own devices, marks this one and the one in cooling-off', async () => {
    const token = await addSession(ALICE, OLD_PHONE);
    db.recoveryCode.rows.push({ id: 'r2', userId: ALICE, codeHash: 'used', usedAt: new Date() });
    const overview = await service.security(ALICE, token);

    expect(overview.recoveryCodesRemaining).toBe(1);
    expect(overview.devices.map((d) => [d.id, d.name, d.current, d.coolingOffUntil !== null])).toEqual([
      [OLD_PHONE, 'Old phone', true, false],
      [NEW_PHONE, 'New phone', false, true],
    ]);
  });
});

describe('removing a device (§6.2)', () => {
  it('needs a fresh session', async () => {
    const token = await addSession(ALICE, OLD_PHONE, 6 * MINUTE);
    await expect(service.removeDevice(ALICE, token, NEW_PHONE)).rejects.toMatchObject({ code: 'step_up_required' });
    expect(isRevoked(NEW_PHONE)).toBe(false);
  });

  it('lets an older device remove a new one, with all its sessions, and emails the owner', async () => {
    const token = await addSession(ALICE, OLD_PHONE);
    await addSession(ALICE, NEW_PHONE);
    await service.removeDevice(ALICE, token, NEW_PHONE);

    expect(isRevoked(NEW_PHONE)).toBe(true);
    expect(openSessions(NEW_PHONE)).toHaveLength(0);
    expect(openSessions(OLD_PHONE)).toHaveLength(1);
    expect(mail.send).toHaveBeenCalledWith({ template: 'device-removed', to: 'alice@example.com', name: 'Alice', deviceName: 'New phone' });
  });

  it('lets a device in cooling-off remove only itself', async () => {
    const token = await addSession(ALICE, NEW_PHONE);
    await expect(service.removeDevice(ALICE, token, OLD_PHONE)).rejects.toMatchObject({ code: 'cooling_off' });
    expect(isRevoked(OLD_PHONE)).toBe(false);

    await service.removeDevice(ALICE, token, NEW_PHONE);
    expect(isRevoked(NEW_PHONE)).toBe(true);
  });

  it('does not find another user\'s device (IDOR) and changes nothing', async () => {
    const token = await addSession(ALICE, OLD_PHONE);
    await expect(service.removeDevice(ALICE, token, BOBS_PHONE)).rejects.toMatchObject({ code: 'not_found' });
    expect(isRevoked(BOBS_PHONE)).toBe(false);
    expect(mail.send).not.toHaveBeenCalled();
  });
});

describe('new recovery codes (§6.2)', () => {
  it('replaces every code on a settled device with a fresh session, and emails the owner', async () => {
    const token = await addSession(ALICE, OLD_PHONE);
    const { recoveryCodes } = await service.newRecoveryCodes(ALICE, token);

    expect(recoveryCodes).toHaveLength(10);
    expect(new Set(recoveryCodes).size).toBe(10);
    expect(db.recoveryCode.rows.some((r) => r.codeHash === 'old-code')).toBe(false);
    expect(db.recoveryCode.rows).toHaveLength(10);
    expect(db.recoveryCode.rows.every((r) => !recoveryCodes.includes(r.codeHash as string))).toBe(true);
    expect(mail.send).toHaveBeenCalledWith({ template: 'recovery-codes-changed', to: 'alice@example.com', name: 'Alice' });
  });

  it('is refused during cooling-off and without a fresh session', async () => {
    const cooling = await addSession(ALICE, NEW_PHONE);
    await expect(service.newRecoveryCodes(ALICE, cooling)).rejects.toMatchObject({ code: 'cooling_off' });
    const stale = await addSession(ALICE, OLD_PHONE, 6 * MINUTE);
    await expect(service.newRecoveryCodes(ALICE, stale)).rejects.toMatchObject({ code: 'step_up_required' });
    expect(db.recoveryCode.rows).toEqual([{ id: 'r1', userId: ALICE, codeHash: 'old-code', usedAt: null }]);
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('fails closed when the database fails', async () => {
    const token = await addSession(ALICE, OLD_PHONE);
    db.recoveryCode.createMany = () => Promise.reject(new Error('db down'));
    await expect(service.newRecoveryCodes(ALICE, token)).rejects.toThrow();
    expect(mail.send).not.toHaveBeenCalled();
  });
});

describe('sign-out (§5.6)', () => {
  it('revokes the device and every session on it', async () => {
    const token = await addSession(ALICE, OLD_PHONE);
    await addSession(ALICE, OLD_PHONE);
    await service.signOut(ALICE, token);

    expect(isRevoked(OLD_PHONE)).toBe(true);
    expect(openSessions(OLD_PHONE)).toHaveLength(0);
    expect(isRevoked(NEW_PHONE)).toBe(false);
  });

  it('cannot sign out another user\'s device', async () => {
    const bobs = await addSession(BOB, BOBS_PHONE);
    await service.signOut(ALICE, bobs);
    expect(isRevoked(BOBS_PHONE)).toBe(false);
    expect(openSessions(BOBS_PHONE)).toHaveLength(1);
  });
});

describe('sign-in (ADR-0005: single-use codes)', () => {
  const newDeviceKey = () =>
    generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');

  it('lets only one of two simultaneous sign-ins use the same code', async () => {
    const password = 'orange tractor violet harbour';
    const alice = db.user.rows.find((r) => r.id === ALICE);
    if (alice) alice.emailLookup = await keyedHash('alice@example.com', 'email-lookup');
    db.passwordCredential.rows.push({ userId: ALICE, argon2idHash: await hashPassword(password) });
    // Both requests read the authenticator state before either records the code: the race.
    const read = db.totpFactor.findUnique;
    let arrived = 0;
    let release = () => {};
    const bothArrived = new Promise<void>((resolve) => (release = resolve));
    db.totpFactor.findUnique = async (args) => {
      const row = await read(args);
      arrived += 1;
      if (arrived === 2) release();
      await bothArrived;
      return row;
    };
    const code = totp();
    const attempt = (deviceName: string) =>
      service.signIn({ email: 'alice@example.com', password, totpCode: code, deviceName }, newDeviceKey());

    const results = await Promise.allSettled([attempt('Phone A'), attempt('Phone B')]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { code: 'unauthenticated' } });
    expect(db.session.rows).toHaveLength(1);
  });
});
