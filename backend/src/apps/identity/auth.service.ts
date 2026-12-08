import type {
  DeviceSummary,
  Profile,
  RecoveryCodes,
  ResolvedSession,
  SecurityOverview,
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
// DESIGN.md §5.4 and §9.4.
const STEP_UP_FRESH_MS = 5 * 60 * 1000;
const COOLING_OFF_MS = 24 * 60 * 60 * 1000;
const MAX_STEP_UP_FAILURES = 5;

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
const stepUpFailuresKey = (tokenHash: string) => `identity:step-up-failures:${tokenHash}`;
const field = (table: string, column: string, ownerId: string) => ({ table, column, ownerId });
/** A conditional update that records `step` only if it is newer than the last used one. */
const unusedStep = (userId: string, step: number) => ({
  where: { userId, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: BigInt(step) } }] },
  data: { lastUsedStep: BigInt(step) },
});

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
    // Claim the code before anything else happens: of two sign-ins racing with one code, only
    // one gets past here (ADR-0005: TOTP codes are single-use).
    const claimed = active && step !== null && deviceOk ? await this.claimTotpStep(active.id, step) : false;

    if (!active || step === null || !deviceOk || !claimed) {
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
          // §5.4: every device that joins an existing account starts in cooling-off.
          coolingOffUntil: new Date(Date.now() + COOLING_OFF_MS),
        },
      });
      const name = await decryptField(JSON.parse(active.preferredName) as never, field('users', 'preferred_name', active.id));
      await this.mail.send({ template: 'new-device', to: input.email, name, deviceName: input.deviceName });
    }
    await this.db.$transaction([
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
      // The device list's "last active" follows the session, at the same one-minute granularity.
      await this.db.$transaction([
        this.db.session.update({ where: { tokenHash }, data: { lastUsedAt: new Date(now) } }),
        this.db.device.update({ where: { id: session.deviceId }, data: { lastSeenAt: new Date(now) } }),
      ]);
    }
    return { userId: session.userId, deviceId: session.deviceId, devicePublicKey: device.publicKey };
  }

  /** Signing out removes the device too: its key can never sign in again (§5.6). */
  async signOut(userId: string, token: string): Promise<void> {
    const tokenHash = await keyedHash(token, 'session-token');
    const session = await this.db.session.findFirst({ where: { tokenHash, userId }, select: { deviceId: true } });
    if (session) await this.revokeDevice(userId, session.deviceId);
    await this.audit.record('auth.sign_out', 'success', userId);
  }

  // ------------------------------------------------------------------ step-up and Security Centre

  /**
   * §5.4: a TOTP check makes the session fresh for 5 minutes. The session token rotates
   * (ADR-0004): the old one is revoked and a new one with the same absolute expiry is issued.
   * At most 5 wrong codes per 15 minutes per session (§9.4).
   */
  async stepUp(userId: string, token: string, totpCode: string): Promise<SignedIn> {
    const session = await this.currentSession(userId, token);
    const key = stepUpFailuresKey(session.tokenHash);
    const failures = Number((await redisCall(() => this.redis.get(key))) ?? 0);
    if (failures >= MAX_STEP_UP_FAILURES) {
      await this.audit.record('auth.step_up', 'denied', userId);
      throw new AppError('rate_limited', 'step_up_limit');
    }
    const step = await this.checkTotp(userId, totpCode);
    if (step === null) {
      await redisCall(async () => {
        await this.redis.incr(key);
        await this.redis.expire(key, FAILURE_WINDOW_S, 'NX');
      });
      await this.audit.record('auth.step_up', 'failure', userId);
      throw new AppError('validation_failed', 'step_up_wrong');
    }

    const next = await this.newSession();
    const now = new Date();
    await this.db.$transaction(async (tx) => {
      // Both updates are conditional, so two requests racing with one code or one token
      // cannot both succeed.
      const used = await tx.totpFactor.updateMany(unusedStep(userId, step));
      const revoked = await tx.session.updateMany({
        where: { tokenHash: session.tokenHash, userId, revokedAt: null },
        data: { revokedAt: now },
      });
      if (used.count !== 1 || revoked.count !== 1) throw new AppError('validation_failed', 'step_up_race');
      await tx.session.create({
        data: { ...next.row, userId, deviceId: session.deviceId, expiresAt: session.expiresAt },
      });
    });
    await redisCall(() => this.redis.del(key));
    await this.audit.record('auth.step_up', 'success', userId);
    return { sessionToken: next.token, expiresAt: session.expiresAt.toISOString() };
  }

  /** §14.8: the signed-in user's own devices and how many recovery codes are left. */
  async security(userId: string, token: string): Promise<SecurityOverview> {
    const session = await this.currentSession(userId, token);
    const [devices, recoveryCodesRemaining] = await Promise.all([
      this.db.device.findMany({ where: { userId, revokedAt: null }, orderBy: { createdAt: 'asc' } }),
      this.db.recoveryCode.count({ where: { userId, usedAt: null } }),
    ]);
    const now = Date.now();
    const summaries: DeviceSummary[] = await Promise.all(
      devices.map(async (device) => ({
        id: device.id,
        name: await decryptField(JSON.parse(device.name) as never, field('devices', 'name', userId)),
        addedAt: device.createdAt.toISOString(),
        lastSeenAt: device.lastSeenAt.toISOString(),
        current: device.id === session.deviceId,
        coolingOffUntil:
          device.coolingOffUntil && device.coolingOffUntil.getTime() > now ? device.coolingOffUntil.toISOString() : null,
      })),
    );
    return { devices: summaries, recoveryCodesRemaining };
  }

  /**
   * §6.2: needs a fresh session. A device in cooling-off may remove only itself; a settled
   * device may remove any of the user's devices. Another user's device is simply not found.
   */
  async removeDevice(userId: string, token: string, deviceId: string): Promise<void> {
    const session = await this.currentSession(userId, token);
    this.requireFresh(session);
    if (deviceId !== session.deviceId) this.requireSettled(session);
    const target = await this.db.device.findFirst({ where: { id: deviceId, userId, revokedAt: null }, select: { name: true } });
    if (!target) {
      await this.audit.record('device.removed', 'denied', userId);
      throw new AppError('not_found', 'device_not_found');
    }
    await this.revokeDevice(userId, deviceId);
    const deviceName = await decryptField(JSON.parse(target.name) as never, field('devices', 'name', userId));
    await this.mail.send({ template: 'device-removed', ...(await this.owner(userId)), deviceName });
    await this.audit.record('device.removed', 'success', userId);
  }

  /** §6.2: needs a fresh session on a settled device. The old codes stop working at once. */
  async newRecoveryCodes(userId: string, token: string): Promise<RecoveryCodes> {
    const session = await this.currentSession(userId, token);
    this.requireFresh(session);
    this.requireSettled(session);
    const recoveryCodes = Array.from({ length: RECOVERY_CODES }, () => newRecoveryCode());
    const codeRows = await Promise.all(
      recoveryCodes.map(async (code) => ({ id: randomId(), userId, codeHash: await keyedHash(code, 'recovery-code') })),
    );
    await this.db.$transaction([
      this.db.recoveryCode.deleteMany({ where: { userId } }),
      this.db.recoveryCode.createMany({ data: codeRows }),
    ]);
    await this.mail.send({ template: 'recovery-codes-changed', ...(await this.owner(userId)) });
    await this.audit.record('recovery_codes.regenerated', 'success', userId);
    return { recoveryCodes };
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

  /**
   * The caller's session and device, read again from the database (the gateway resolved it
   * moments ago; this re-checks ownership and validity rather than trusting that).
   */
  private async currentSession(userId: string, token: string): Promise<CurrentSession> {
    const tokenHash = await keyedHash(token, 'session-token');
    const session = await this.db.session.findFirst({
      where: { tokenHash, userId, revokedAt: null, expiresAt: { gt: new Date() } },
    });
    const device = session
      ? await this.db.device.findFirst({
          where: { id: session.deviceId, userId, revokedAt: null },
          select: { coolingOffUntil: true },
        })
      : null;
    if (!session || !device) throw new AppError('unauthenticated', 'session_invalid');
    return {
      tokenHash,
      deviceId: session.deviceId,
      authenticatedAt: session.authenticatedAt,
      expiresAt: session.expiresAt,
      coolingOffUntil: device.coolingOffUntil,
    };
  }

  private requireFresh(session: CurrentSession): void {
    if (Date.now() - session.authenticatedAt.getTime() > STEP_UP_FRESH_MS) {
      throw new AppError('step_up_required', 'session_not_fresh');
    }
  }

  private requireSettled(session: CurrentSession): void {
    if (session.coolingOffUntil !== null && session.coolingOffUntil.getTime() > Date.now()) {
      throw new AppError('cooling_off', 'device_cooling_off');
    }
  }

  /** Revokes the device and every session on it, in one transaction. */
  private async revokeDevice(userId: string, deviceId: string): Promise<void> {
    const now = new Date();
    await this.db.$transaction([
      this.db.device.updateMany({ where: { id: deviceId, userId, revokedAt: null }, data: { revokedAt: now } }),
      this.db.session.updateMany({ where: { deviceId, userId, revokedAt: null }, data: { revokedAt: now } }),
    ]);
  }

  /** Where security emails for the account go. */
  private async owner(userId: string): Promise<{ to: string; name: string }> {
    const user = await this.db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, preferredName: true } });
    const [to, name] = await Promise.all([
      decryptField(JSON.parse(user.email) as never, field('users', 'email', userId)),
      decryptField(JSON.parse(user.preferredName) as never, field('users', 'preferred_name', userId)),
    ]);
    return { to, name };
  }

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

  /** Marks the step used if no later or equal step was used first; false if another request won. */
  private async claimTotpStep(userId: string, step: number): Promise<boolean> {
    return (await this.db.totpFactor.updateMany(unusedStep(userId, step))).count === 1;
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

interface CurrentSession {
  readonly tokenHash: string;
  readonly deviceId: string;
  readonly authenticatedAt: Date;
  readonly expiresAt: Date;
  readonly coolingOffUntil: Date | null;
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
