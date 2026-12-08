import type {
  Profile,
  ResolvedSession,
  SignedIn,
  SignIn,
  SignupCompleted,
  SignupStart,
  SignupStarted,
  TotpSetup,
} from '../../common/contracts/auth';
import type { PrismaClient } from '../../common/db/prisma';
import { AppError } from '../../common/errors/app-error';
import { type Redis, redisCall } from '../../common/redis/redis';
import {
  checkNewPassword,
  decryptField,
  encryptField,
  hashPassword,
  isDevicePublicKey,
  keyedHash,
  newRecoveryCode,
  newTotpSecret,
  randomDigits,
  randomId,
  randomToken,
  verifyPassword,
  verifyTotp,
} from '../../security/crypto';
import type { AuditClient } from './audit-client';
import type { MailOutbox } from './mail-outbox';

// DESIGN.md §5: sign-up, sign-in and sessions. Rules that apply throughout:
// - every failure a client sees is one generic error (§5.7); the reason goes to the audit log;
// - an email address that already has an account behaves exactly like a new one (no
//   enumeration): the owner gets an "account exists" email instead of a code;
// - sign-up progress lives in identity's Redis for at most 30 minutes, bound to the device key
//   that started it.

const SIGNUP_TTL_S = 30 * 60;
const MAX_ATTEMPTS = 5;
const FAILURE_WINDOW_S = 15 * 60;
const MAX_SIGN_IN_FAILURES = 5;
const RECOVERY_CODES = 10;
const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;
const LAST_USED_GRANULARITY_MS = 60 * 1000;

type Stage = 'email' | 'password' | 'totp' | 'confirm';

interface SignupState {
  /** Null when the email already had an account: every later step fails. */
  readonly userId: string | null;
  readonly deviceKey: string;
  readonly stage: Stage;
  readonly codeHash: string;
  readonly attempts: number;
}

const signupKey = (id: string) => `identity:signup:${id}`;
const failuresKey = (emailLookup: string) => `identity:sign-in-failures:${emailLookup}`;
const field = (table: string, column: string, ownerId: string) => ({ table, column, ownerId });

export class AuthService {
  constructor(
    private readonly db: PrismaClient,
    private readonly redis: Redis,
    private readonly mail: MailOutbox,
    private readonly audit: AuditClient,
  ) {}

  // ------------------------------------------------------------------ sign-up

  private async pendingUserData(userId: string, input: SignupStart) {
    return {
      email: JSON.stringify(await encryptField(input.email, field('users', 'email', userId))),
      preferredName: JSON.stringify(await encryptField(input.preferredName, field('users', 'preferred_name', userId))),
      country: input.country,
      locale: input.locale,
      displayCurrency: input.displayCurrency,
    };
  }

  private async createPendingUser(emailLookup: string, input: SignupStart): Promise<string> {
    const userId = randomId();
    await this.db.user.create({
      data: { id: userId, emailLookup, status: 'pending_verification', ...(await this.pendingUserData(userId, input)) },
    });
    return userId;
  }

  /**
   * A restarted sign-up starts from nothing, on the same pending account. For a pending account
   * `created_at` is when its latest sign-up started, which is what the purge goes by. The update
   * matches only a row that is still pending: if the purge removed it (and shredded its key)
   * first, this returns null and a new account with a new key is created instead, so nothing
   * is ever left encrypted under a shredded key.
   */
  private async restartPendingSignup(userId: string, input: SignupStart): Promise<string | null> {
    const data = await this.pendingUserData(userId, input);
    return this.db.$transaction(async (tx) => {
      // Update (and so lock) the row first: credentials are cleared only while it is pending,
      // never for an account whose sign-up completed in the meantime.
      const updated = await tx.user.updateMany({
        where: { id: userId, status: 'pending_verification' },
        data: { ...data, createdAt: new Date() },
      });
      if (updated.count !== 1) return null;
      await tx.passwordCredential.deleteMany({ where: { userId } });
      await tx.totpFactor.deleteMany({ where: { userId } });
      return userId;
    });
  }

  async startSignup(input: SignupStart, deviceKey: string): Promise<SignupStarted> {
    if (!isDevicePublicKey(deviceKey)) throw new AppError('unauthenticated', 'device_key_invalid');
    const signupId = randomToken(32);
    const code = randomDigits(6);
    const emailLookup = await keyedHash(input.email, 'email-lookup');
    const existing = await this.db.user.findUnique({ where: { emailLookup }, select: { id: true, status: true } });

    let userId: string | null;
    if (existing && existing.status !== 'pending_verification') {
      userId = null;
      await this.mail.send({ template: 'account-exists', to: input.email });
    } else {
      userId = (existing && (await this.restartPendingSignup(existing.id, input))) ?? (await this.createPendingUser(emailLookup, input));
      await this.mail.send({ template: 'signup-code', to: input.email, name: input.preferredName, code });
    }

    const codeHash = await keyedHash(`${signupId}:${code}`, 'email-code');
    await this.saveSignup(signupId, { userId, deviceKey, stage: 'email', codeHash, attempts: 0 }, false);
    return { signupId };
  }

  async verifySignupEmail(signupId: string, code: string, deviceKey: string): Promise<void> {
    const state = await this.signupAt(signupId, 'email', deviceKey);
    const matches = (await keyedHash(`${signupId}:${code}`, 'email-code')) === state.codeHash;
    if (!matches || state.userId === null) return this.failSignupAttempt(signupId, state, 'signup.email_code');
    await this.saveSignup(signupId, { ...state, stage: 'password', attempts: 0 });
  }

  async setSignupPassword(signupId: string, password: string, deviceKey: string): Promise<void> {
    const state = await this.signupAt(signupId, 'password', deviceKey);
    const userId = this.realUser(state);
    if (checkNewPassword(password) !== null) throw new AppError('password_not_allowed', 'password_policy');
    const argon2idHash = await hashPassword(password);
    await this.db.passwordCredential.upsert({
      where: { userId },
      create: { userId, argon2idHash, updatedAt: new Date() },
      update: { argon2idHash, updatedAt: new Date() },
    });
    await this.saveSignup(signupId, { ...state, stage: 'totp' });
  }

  async startSignupTotp(signupId: string, deviceKey: string): Promise<TotpSetup> {
    const state = await this.signupAt(signupId, ['totp', 'confirm'], deviceKey);
    const userId = this.realUser(state);
    const user = await this.db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
    const email = await decryptField(JSON.parse(user.email) as never, field('users', 'email', userId));
    const setup = newTotpSecret(email);
    const secret = JSON.stringify(await encryptField(setup.secret, field('totp_factors', 'secret', userId)));
    await this.db.totpFactor.upsert({
      where: { userId },
      create: { userId, secret },
      update: { secret, lastUsedStep: null, confirmedAt: null },
    });
    await this.saveSignup(signupId, { ...state, stage: 'confirm', attempts: 0 });
    return setup;
  }

  async completeSignup(signupId: string, totpCode: string, deviceName: string, deviceKey: string): Promise<SignupCompleted> {
    const state = await this.signupAt(signupId, 'confirm', deviceKey);
    const userId = this.realUser(state);
    const step = await this.checkTotp(userId, totpCode);
    if (step === null) return this.failSignupAttempt(signupId, state, 'signup.totp');

    const recoveryCodes = Array.from({ length: RECOVERY_CODES }, () => newRecoveryCode());
    const codeRows = await Promise.all(
      recoveryCodes.map(async (code) => ({ id: randomId(), userId, codeHash: await keyedHash(code, 'recovery-code') })),
    );
    const deviceId = randomId();
    const session = await this.newSession();
    const now = new Date();
    await this.db.$transaction([
      this.db.totpFactor.update({ where: { userId }, data: { lastUsedStep: BigInt(step), confirmedAt: now } }),
      this.db.recoveryCode.deleteMany({ where: { userId } }),
      this.db.recoveryCode.createMany({ data: codeRows }),
      this.db.device.create({
        data: {
          id: deviceId,
          userId,
          publicKey: deviceKey,
          name: JSON.stringify(await encryptField(deviceName, field('devices', 'name', userId))),
        },
      }),
      this.db.session.create({ data: { ...session.row, userId, deviceId } }),
      this.db.user.update({ where: { id: userId }, data: { status: 'active' } }),
    ]);
    await redisCall(() => this.redis.del(signupKey(signupId)));
    await this.audit.record('account.created', 'success', userId);
    return { sessionToken: session.token, expiresAt: session.row.expiresAt.toISOString(), recoveryCodes };
  }

  // ------------------------------------------------------------------ sign-in

  async signIn(input: SignIn, deviceKey: string): Promise<SignedIn> {
    if (!isDevicePublicKey(deviceKey)) throw new AppError('unauthenticated', 'device_key_invalid');
    const emailLookup = await keyedHash(input.email, 'email-lookup');
    const key = failuresKey(emailLookup);
    const failures = Number((await redisCall(() => this.redis.get(key))) ?? 0);
    const user = await this.db.user.findUnique({
      where: { emailLookup },
      select: { id: true, status: true, preferredName: true },
    });
    const active = user?.status === 'active' ? user : null;
    const credential = active
      ? await this.db.passwordCredential.findUnique({ where: { userId: active.id }, select: { argon2idHash: true } })
      : null;

    // Always pay for one Argon2id verification, so timing does not reveal accounts (ADR-0006).
    const passwordOk = await verifyPassword(input.password, credential?.argon2idHash ?? null);
    const locked = failures >= MAX_SIGN_IN_FAILURES;
    const step = active && passwordOk && !locked ? await this.checkTotp(active.id, input.totpCode) : null;
    const device = active && step !== null ? await this.db.device.findUnique({ where: { publicKey: deviceKey } }) : null;
    const deviceOk = device === null || (device.userId === active?.id && device.revokedAt === null);

    if (!active || step === null || !deviceOk) {
      await this.recordSignInFailure(key, failures, active, input.email);
      throw new AppError('unauthenticated', locked ? 'sign_in_locked' : 'sign_in_failed');
    }

    await redisCall(() => this.redis.del(key));
    const session = await this.newSession();
    let deviceId = device?.id;
    if (!deviceId) {
      deviceId = randomId();
      await this.db.device.create({
        data: {
          id: deviceId,
          userId: active.id,
          publicKey: deviceKey,
          name: JSON.stringify(await encryptField(input.deviceName, field('devices', 'name', active.id))),
        },
      });
      const name = await decryptField(JSON.parse(active.preferredName) as never, field('users', 'preferred_name', active.id));
      await this.mail.send({ template: 'new-device', to: input.email, name, deviceName: input.deviceName });
    }
    await this.db.$transaction([
      this.db.totpFactor.update({ where: { userId: active.id }, data: { lastUsedStep: BigInt(step) } }),
      this.db.device.update({ where: { id: deviceId }, data: { lastSeenAt: new Date() } }),
      this.db.session.create({ data: { ...session.row, userId: active.id, deviceId } }),
    ]);
    await this.audit.record('auth.sign_in', 'success', active.id);
    return { sessionToken: session.token, expiresAt: session.row.expiresAt.toISOString() };
  }

  // ------------------------------------------------------------------ sessions

  /** ADR-0004: the session behind a token, or `unauthenticated` for anything not valid. */
  async resolveSession(token: string): Promise<ResolvedSession> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new AppError('unauthenticated', 'session_token_malformed');
    const tokenHash = await keyedHash(token, 'session-token');
    const session = await this.db.session.findUnique({ where: { tokenHash } });
    const now = Date.now();
    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= now ||
      session.lastUsedAt.getTime() + SESSION_IDLE_MS <= now
    ) {
      throw new AppError('unauthenticated', 'session_invalid');
    }
    const [device, user] = await Promise.all([
      this.db.device.findUnique({ where: { id: session.deviceId }, select: { publicKey: true, revokedAt: true } }),
      this.db.user.findUnique({ where: { id: session.userId }, select: { status: true } }),
    ]);
    if (!device || device.revokedAt !== null || user?.status !== 'active') {
      throw new AppError('unauthenticated', 'session_device_or_user_invalid');
    }
    if (now - session.lastUsedAt.getTime() > LAST_USED_GRANULARITY_MS) {
      await this.db.session.update({ where: { tokenHash }, data: { lastUsedAt: new Date(now) } });
    }
    return { userId: session.userId, deviceId: session.deviceId, devicePublicKey: device.publicKey };
  }

  async signOut(userId: string, token: string): Promise<void> {
    const tokenHash = await keyedHash(token, 'session-token');
    await this.db.session.updateMany({ where: { tokenHash, userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.audit.record('auth.sign_out', 'success', userId);
  }

  async profile(userId: string): Promise<Profile> {
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (user?.status !== 'active') throw new AppError('unauthenticated', 'user_not_active');
    return {
      preferredName: await decryptField(JSON.parse(user.preferredName) as never, field('users', 'preferred_name', userId)),
      country: user.country,
      locale: user.locale,
      displayCurrency: user.displayCurrency,
    };
  }

  // ------------------------------------------------------------------ helpers

  private async newSession(): Promise<{ token: string; row: Omit<SessionRow, 'userId' | 'deviceId'> }> {
    const token = randomToken(32);
    const now = new Date();
    return {
      token,
      row: {
        tokenHash: await keyedHash(token, 'session-token'),
        aal: 2,
        authenticatedAt: now,
        lastUsedAt: now,
        expiresAt: new Date(now.getTime() + SESSION_ABSOLUTE_MS),
      },
    };
  }

  private async checkTotp(userId: string, code: string): Promise<number | null> {
    const factor = await this.db.totpFactor.findUnique({ where: { userId } });
    if (!factor) return null;
    const secret = await decryptField(JSON.parse(factor.secret) as never, field('totp_factors', 'secret', userId));
    const last = factor.lastUsedStep === null ? null : Number(factor.lastUsedStep);
    return verifyTotp(secret, code, last);
  }

  private async recordSignInFailure(
    key: string,
    failures: number,
    user: { id: string; preferredName: string } | null,
    email: string,
  ): Promise<void> {
    const count = await redisCall(async () => {
      const value = await this.redis.incr(key);
      // NX on every failure: a crash between the two commands can never leave a counter
      // without an expiry (which would lock the account for good).
      await this.redis.expire(key, FAILURE_WINDOW_S, 'NX');
      return value;
    });
    if (user && failures < MAX_SIGN_IN_FAILURES && count >= MAX_SIGN_IN_FAILURES) {
      const name = await decryptField(JSON.parse(user.preferredName) as never, field('users', 'preferred_name', user.id));
      await this.mail.send({ template: 'sign-in-locked', to: email, name });
    }
    await this.audit.record('auth.sign_in', 'failure', user?.id);
  }

  private realUser(state: SignupState): string {
    if (state.userId === null) throw new AppError('validation_failed', 'signup_not_found');
    return state.userId;
  }

  private async signupAt(signupId: string, stages: Stage | Stage[], deviceKey: string): Promise<SignupState> {
    const raw = await redisCall(() => this.redis.get(signupKey(signupId)));
    const state = raw === null ? null : (JSON.parse(raw) as SignupState);
    const allowed = Array.isArray(stages) ? stages : [stages];
    if (!state || state.deviceKey !== deviceKey || !allowed.includes(state.stage)) {
      throw new AppError('validation_failed', 'signup_not_found');
    }
    return state;
  }

  private async saveSignup(signupId: string, state: SignupState, keepTtl = true): Promise<void> {
    const value = JSON.stringify(state);
    await redisCall(() =>
      keepTtl
        ? this.redis.set(signupKey(signupId), value, { condition: 'XX', expiration: 'KEEPTTL' })
        : this.redis.set(signupKey(signupId), value, { expiration: { type: 'EX', value: SIGNUP_TTL_S } }),
    );
  }

  private async failSignupAttempt(signupId: string, state: SignupState, step: string): Promise<never> {
    const attempts = state.attempts + 1;
    if (attempts >= MAX_ATTEMPTS) await redisCall(() => this.redis.del(signupKey(signupId)));
    else await this.saveSignup(signupId, { ...state, attempts });
    await this.audit.record(step, 'failure', state.userId ?? undefined);
    throw new AppError('validation_failed', `${step}_wrong`);
  }
}

interface SessionRow {
  tokenHash: string;
  userId: string;
  deviceId: string;
  aal: number;
  authenticatedAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
}
