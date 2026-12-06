import bcrypt from 'bcryptjs';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import mongoose from 'mongoose';
import { User, publicUser } from '../users/user.model.js';
import { Session } from './session.model.js';
import { PhoneCode } from './phone-code.model.js';
import { tokenService, hashToken } from './token.service.js';
import { seconds } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
const denied = () => new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
export const CODE_TTL_SECONDS = 300;
export const RESEND_AFTER_SECONDS = 60;
export const MAX_CODES_PER_HOUR = 5;
export const MAX_ATTEMPTS = 5;
export function authService(config, { sms = { available: false, send: async () => ({ delivered: false }) }, verify = null } = {}) {
  // Without a code provider, codes are only shown on screen outside production (for local testing).
  const noProvider = !verify && !sms.available;
  const showCodes = noProvider && config.NODE_ENV !== 'production';
  // Demo numbers: on-screen codes for a few listed numbers only, for demonstrations.
  const demoNumbers = new Set(String(config.PHONE_DEMO_NUMBERS || '').split(',').map(v => v.replace(/[\s()-]/g, '')).filter(v => /^\+[1-9]\d{7,14}$/.test(v)));
  const demoMode = noProvider && !showCodes && demoNumbers.size > 0;
  const channels = () => verify || showCodes || demoMode ? ['sms', 'whatsapp'] : sms.available ? ['sms'] : [];
  const codeHash = (phoneNumber, code) => createHmac('sha256', config.JWT_ACCESS_SECRET).update('phone-code:' + phoneNumber + ':' + code).digest('hex');
  // Marks a code that Twilio created and checks (SkillLink never sees it).
  const EXTERNAL = 'external';
  const sameHash = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
  const tokens = tokenService(config);
  // Dummy comparison keeps unknown-email logins on the expensive hashing path.
  const dummyHash = bcrypt.hash('Dummy-password-1234', 12);
  const assertActive = user => {
    if (user.accountStatus !== 'ACTIVE') throw new ApiError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
  };
  async function createSession(user) {
    const id = new mongoose.Types.ObjectId();
    const refreshToken = tokens.issue('refresh', user, id);
    await Session.create({ _id: id, user: user._id, refreshTokenHash: hashToken(refreshToken), expiresAt: new Date(Date.now() + seconds(config.JWT_REFRESH_EXPIRES_IN) * 1000) });
    return { user: publicUser(user), accessToken: tokens.issue('access', user, id), refreshToken, tokenType: 'Bearer', expiresIn: seconds(config.JWT_ACCESS_EXPIRES_IN) };
  }
  return {
    async register(input, role) {
      if (!['CUSTOMER', 'WORKER'].includes(role)) throw new ApiError(403, 'FORBIDDEN', 'Public administrator registration is unavailable');
      // Registration creates the account only; login explicitly creates a session.
      const { firstName, lastName, email, phoneNumber, password } = input;
      const user = new User({ firstName, lastName, email, phoneNumber, password, role });
      await user.save();
      return { user: publicUser(user) };
    },
    async login({ email, password }) {
      const user = await User.findOne({ email }).select('+passwordHash +tokenVersion');
      const matches = await bcrypt.compare(password, user?.passwordHash ?? await dummyHash);
      if (!user || !matches) throw denied();
      assertActive(user);
      return createSession(user);
    },
    phoneStatus() {
      return { available: channels().length > 0, channels: channels(), demo: demoMode, codeLength: 6, expiresIn: CODE_TTL_SECONDS };
    },
    async startPhoneSignIn({ phoneNumber, channel = 'sms' }) {
      if (!channels().length) throw new ApiError(503, 'PHONE_SIGNIN_UNAVAILABLE', 'Phone sign-in is not available right now. Please use your email.');
      if (demoMode && !demoNumbers.has(phoneNumber)) throw new ApiError(403, 'NOT_A_DEMO_NUMBER', 'Phone sign-in is in demo mode and only works for the demo numbers. Please sign in with your email.');
      const now = Date.now();
      const recent = await PhoneCode.find({ phoneNumber, createdAt: mongoose.trusted({ $gt: new Date(now - 3600_000) }) }).sort({ createdAt: -1 }).select('createdAt').lean();
      const wait = recent[0] ? Math.ceil((recent[0].createdAt.getTime() + RESEND_AFTER_SECONDS * 1000 - now) / 1000) : 0;
      if (wait > 0) throw new ApiError(429, 'CODE_RECENTLY_SENT', 'Please wait ' + wait + ' seconds before asking for another code.', { retryAfter: wait });
      if (recent.length >= MAX_CODES_PER_HOUR) throw new ApiError(429, 'TOO_MANY_CODES', 'Too many codes requested for this number. Please try again in an hour.');
      if (!channels().includes(channel)) throw new ApiError(400, 'CHANNEL_UNAVAILABLE', 'WhatsApp codes are not available right now. Please choose SMS.');
      const notSent = async (record, error) => {
        console.warn('[phone-signin] ' + channel + ' code not sent: ' + String(error?.message || error).slice(0, 200));
        await PhoneCode.deleteOne({ _id: record._id });
        return new ApiError(502, 'CODE_NOT_SENT', 'We could not send the code. Please check the number and try again.');
      };
      if (verify) {
        await PhoneCode.updateMany({ phoneNumber, consumedAt: null }, { $set: { consumedAt: new Date(now) } });
        const record = await PhoneCode.create({ phoneNumber, codeHash: EXTERNAL, expiresAt: new Date(now + CODE_TTL_SECONDS * 1000) });
        let sent;
        try { sent = await verify.start(phoneNumber, channel); } catch (error) { throw await notSent(record, error); }
        return { sent: true, channel: sent.channel, expiresIn: CODE_TTL_SECONDS, resendAfter: RESEND_AFTER_SECONDS };
      }
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      // A new code replaces any earlier one.
      await PhoneCode.updateMany({ phoneNumber, consumedAt: null }, { $set: { consumedAt: new Date(now) } });
      const record = await PhoneCode.create({ phoneNumber, codeHash: codeHash(phoneNumber, code), expiresAt: new Date(now + CODE_TTL_SECONDS * 1000) });
      const onScreen = showCodes || demoMode;
      if (!onScreen) {
        try {
          await sms.send({ to: phoneNumber, message: 'Your SkillLink code is ' + code + '. It expires in 5 minutes. Never share it with anyone.' });
        } catch (error) { throw await notSent(record, error); }
      }
      return { sent: true, channel: onScreen ? channel : 'sms', expiresIn: CODE_TTL_SECONDS, resendAfter: RESEND_AFTER_SECONDS, ...(onScreen ? { devCode: code, demo: demoMode } : {}) };
    },
    async verifyPhoneSignIn({ phoneNumber, code, firstName, lastName, role }) {
      const expired = () => new ApiError(400, 'CODE_EXPIRED', 'This code has expired. Ask for a new one.');
      // Count the attempt before checking, so guesses are limited even when sent in parallel.
      const record = await PhoneCode.findOneAndUpdate(
        { phoneNumber, consumedAt: null, expiresAt: mongoose.trusted({ $gt: new Date() }) },
        { $inc: { attempts: 1 } }, { sort: { createdAt: -1 }, new: true });
      if (!record) throw expired();
      if (record.attempts > MAX_ATTEMPTS) {
        await PhoneCode.updateOne({ _id: record._id }, { $set: { consumedAt: new Date() } });
        throw new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many wrong codes. Ask for a new one.');
      }
      if (record.codeHash === EXTERNAL) {
        let result;
        try { result = await verify.check(phoneNumber, code); } catch (error) {
          console.warn('[phone-signin] check failed: ' + String(error?.message || error).slice(0, 200));
          throw new ApiError(502, 'CODE_CHECK_FAILED', 'We could not check the code. Please try again.');
        }
        if (result === 'expired') {
          await PhoneCode.updateOne({ _id: record._id }, { $set: { consumedAt: new Date() } });
          throw expired();
        }
        // Twilio approves a code once; remember it so the name step can reuse it.
        if (result === 'approved') {
          record.codeHash = codeHash(phoneNumber, code);
          await PhoneCode.updateOne({ _id: record._id }, { $set: { codeHash: record.codeHash } });
        }
      }
      if (!sameHash(record.codeHash, codeHash(phoneNumber, code))) {
        const left = MAX_ATTEMPTS - record.attempts;
        throw new ApiError(400, 'INVALID_CODE', left > 0 ? 'That code is not right. ' + left + (left === 1 ? ' try' : ' tries') + ' left.' : 'That code is not right. Ask for a new one.', { attemptsLeft: left });
      }
      let user = await User.findOne({ phoneNumber }).select('+tokenVersion');
      // A new number with a correct code: ask for a name first, keeping the code valid.
      if (!user && (!firstName || !lastName)) return { needsProfile: true };
      const consumed = await PhoneCode.findOneAndUpdate({ _id: record._id, consumedAt: null }, { $set: { consumedAt: new Date() } });
      if (!consumed) throw expired();
      if (user) {
        assertActive(user);
        if (!user.phoneVerified) { user.phoneVerified = true; await user.save(); }
      } else {
        user = new User({ firstName, lastName, phoneNumber, role: role === 'WORKER' ? 'WORKER' : 'CUSTOMER', phoneVerified: true });
        await user.save();
      }
      return createSession(user);
    },
    async refresh(refreshToken) {
      const p = tokens.verify('refresh', refreshToken);
      const user = await User.findById(p.sub).select('+tokenVersion');
      if (!user || user.tokenVersion !== p.ver) throw new ApiError(401, 'SESSION_REVOKED', 'Session is no longer valid');
      assertActive(user);
      const nextRefresh = tokens.issue('refresh', user, p.sid);
      // Atomic compare-and-swap: only one request can consume the current token.
      const session = await Session.findOneAndUpdate({ _id: p.sid, user: user._id, refreshTokenHash: hashToken(refreshToken), revokedAt: null, expiresAt: mongoose.trusted({ $gt: new Date() }) },
        { $set: { refreshTokenHash: hashToken(nextRefresh) } }, { new: true });
      if (!session) {
        // A verified stale token signals possible theft. Revoke its entire session.
        await Session.updateOne({ _id: p.sid, user: user._id }, { $set: { revokedAt: new Date() } });
        throw new ApiError(401, 'SESSION_REVOKED', 'Refresh token was already used or the session expired');
      }
      return { accessToken: tokens.issue('access', user, p.sid), refreshToken: nextRefresh, tokenType: 'Bearer', expiresIn: seconds(config.JWT_ACCESS_EXPIRES_IN) };
    },
    async logout(sessionId, userId) {
      await Session.updateOne({ _id: sessionId, user: userId }, { $set: { revokedAt: new Date() } });
    },
    async authenticate(accessToken) {
      const p = tokens.verify('access', accessToken);
      const [user, session] = await Promise.all([
        User.findById(p.sub).select('+tokenVersion'),
        Session.findOne({ _id: p.sid, user: p.sub, revokedAt: null, expiresAt: mongoose.trusted({ $gt: new Date() }) }),
      ]);
      if (!user || !session || user.tokenVersion !== p.ver) throw new ApiError(401, 'SESSION_REVOKED', 'Session is no longer valid');
      assertActive(user);
      return { user, sessionId: session.id };
    },
  };
}
