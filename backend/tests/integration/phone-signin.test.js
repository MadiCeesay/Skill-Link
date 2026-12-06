import { beforeAll, afterAll, beforeEach, describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from '../helpers/mongo-memory.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase, ensureIndexes } from '../../src/config/database.js';
import { User } from '../../src/modules/users/user.model.js';
import { Session } from '../../src/modules/auth/session.model.js';
import { PhoneCode } from '../../src/modules/auth/phone-code.model.js';

let mongo, raw, config, app, sms;
const phone = '+2207654321';
const lastCode = () => sms.send.mock.calls.at(-1)[0].message.match(/\d{6}/)[0];
const start = (phoneNumber = phone) => request(app).post('/api/auth/phone/start').send({ phoneNumber });
const verify = body => request(app).post('/api/auth/phone/verify').send({ phoneNumber: phone, ...body });
const wrong = code => code === '000000' ? '111111' : '000000';

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  raw = { NODE_ENV: 'test', MONGODB_URI: mongo.getUri(), JWT_ACCESS_SECRET: 'test-access-secret-only-not-for-production-123', JWT_REFRESH_SECRET: 'test-refresh-secret-only-not-for-production-456', FRONTEND_ORIGIN: 'http://localhost:5173' };
  config = loadConfig(raw);
  await connectDatabase(config.MONGODB_URI);
  await ensureIndexes();
});
beforeEach(async () => {
  await Promise.all([User.deleteMany({}), Session.deleteMany({}), PhoneCode.deleteMany({})]);
  sms = { available: true, send: vi.fn(async () => ({ delivered: true })) };
  app = createApp(config, { authLimit: 10000, globalLimit: 10000, smsProvider: sms });
});
afterAll(async () => { await disconnectDatabase(); await mongo?.stop(); });

describe('phone sign-in', () => {
  it('texts a 6-digit code and stores only its hash', async () => {
    const res = await start();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ sent: true, expiresIn: 300 });
    expect(res.body.data.devCode).toBeUndefined();
    const [{ to, message }] = sms.send.mock.calls[0];
    expect(to).toBe(phone);
    expect(message).toMatch(/Your SkillLink code is \d{6}\./);
    const stored = await PhoneCode.findOne({ phoneNumber: phone }).lean();
    expect(JSON.stringify(stored)).not.toContain(lastCode());
  });

  it('creates a customer with no email after asking for a name, then signs in', async () => {
    await start();
    const code = lastCode();
    const first = await verify({ code });
    expect(first.body.data).toEqual({ needsProfile: true });
    const second = await verify({ code, firstName: 'Awa', lastName: 'Touray' });
    expect(second.status).toBe(200);
    expect(second.body.data.user).toMatchObject({ firstName: 'Awa', role: 'CUSTOMER', phoneNumber: phone, email: null, phoneVerified: true });
    const me = await request(app).get('/api/auth/me').set('Authorization', 'Bearer ' + second.body.data.accessToken);
    expect(me.status).toBe(200);
    // The code works once only.
    expect((await verify({ code })).body.error.code).toBe('CODE_EXPIRED');
  });

  it('lets several phone-only accounts exist without emails', async () => {
    for (const number of ['+2207000011', '+2207000012']) {
      await start(number);
      const res = await request(app).post('/api/auth/phone/verify').send({ phoneNumber: number, code: lastCode(), firstName: 'A', lastName: 'B' });
      expect(res.status).toBe(200);
    }
    expect(await User.collection.countDocuments({ email: { $exists: false } })).toBe(2);
  });

  it('signs in an existing email account by its phone number', async () => {
    await User.create({ firstName: 'Musa', lastName: 'Banja', email: 'musa@example.test', phoneNumber: phone, password: 'Strong-password123', role: 'WORKER' });
    await start();
    const res = await verify({ code: lastCode() });
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ email: 'musa@example.test', role: 'WORKER', phoneVerified: true });
  });

  it('allows five wrong tries, then the code stops working', async () => {
    await start();
    const code = lastCode();
    for (let i = 4; i >= 0; i--) {
      const res = await verify({ code: wrong(code) });
      expect(res.body.error.code).toBe('INVALID_CODE');
      expect(res.body.error.details.attemptsLeft).toBe(i);
    }
    expect((await verify({ code })).body.error.code).toBe('TOO_MANY_ATTEMPTS');
  });

  it('rejects an expired code', async () => {
    await start();
    await PhoneCode.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await verify({ code: lastCode() })).body.error.code).toBe('CODE_EXPIRED');
  });

  it('limits how often codes are sent', async () => {
    await start();
    const again = await start();
    expect(again.status).toBe(429);
    expect(again.body.error.code).toBe('CODE_RECENTLY_SENT');
    // Pretend earlier codes were sent over the last hour.
    await PhoneCode.collection.updateMany({}, { $set: { createdAt: new Date(Date.now() - 120_000) } });
    const earlier = new Date(Date.now() - 120_000);
    await PhoneCode.collection.insertMany(Array.from({ length: 4 }, () => ({ phoneNumber: phone, codeHash: 'x', attempts: 0, consumedAt: earlier, expiresAt: earlier, createdAt: earlier, updatedAt: earlier })));
    expect((await start()).body.error.code).toBe('TOO_MANY_CODES');
    expect(sms.send).toHaveBeenCalledTimes(1);
  });

  it('a new code replaces the old one', async () => {
    await start();
    const old = lastCode();
    await PhoneCode.collection.updateMany({}, { $set: { createdAt: new Date(Date.now() - 120_000) } });
    await start();
    const fresh = lastCode();
    expect(sms.send).toHaveBeenCalledTimes(2);
    if (old !== fresh) expect((await verify({ code: old })).body.error.code).toBe('INVALID_CODE');
    expect((await verify({ code: fresh, firstName: 'A', lastName: 'B' })).status).toBe(200);
  });

  it('does not sign in a suspended account', async () => {
    await User.create({ firstName: 'S', lastName: 'U', email: 's@example.test', phoneNumber: phone, password: 'Strong-password123', role: 'CUSTOMER', accountStatus: 'SUSPENDED' });
    await start();
    expect((await verify({ code: lastCode() })).status).toBe(403);
  });

  it('shows the code on screen only when no SMS provider is set, outside production', async () => {
    const local = createApp(config, { authLimit: 10000, globalLimit: 10000, smsProvider: { available: false, send: vi.fn() } });
    expect((await request(local).get('/api/auth/phone/status')).body.data.available).toBe(true);
    const res = await request(local).post('/api/auth/phone/start').send({ phoneNumber: phone });
    expect(res.body.data.devCode).toMatch(/^\d{6}$/);
  });

  it('offers only SMS with an SMS provider, and refuses WhatsApp', async () => {
    expect((await request(app).get('/api/auth/phone/status')).body.data.channels).toEqual(['sms']);
    const res = await request(app).post('/api/auth/phone/start').send({ phoneNumber: phone, channel: 'whatsapp' });
    expect(res.body.error.code).toBe('CHANNEL_UNAVAILABLE');
    expect(sms.send).not.toHaveBeenCalled();
  });

  it('sends and checks WhatsApp codes through Twilio Verify', async () => {
    const verify = { start: vi.fn(async (_to, channel) => ({ channel })), check: vi.fn(async (_to, code) => code === '246810' ? 'approved' : 'wrong') };
    const twilio = createApp(config, { authLimit: 10000, globalLimit: 10000, smsProvider: sms, verifyProvider: verify });
    expect((await request(twilio).get('/api/auth/phone/status')).body.data.channels).toEqual(['sms', 'whatsapp']);
    const sent = await request(twilio).post('/api/auth/phone/start').send({ phoneNumber: phone, channel: 'whatsapp' });
    expect(sent.body.data).toMatchObject({ sent: true, channel: 'whatsapp' });
    expect(verify.start).toHaveBeenCalledWith(phone, 'whatsapp');
    expect(sms.send).not.toHaveBeenCalled();
    const v = body => request(twilio).post('/api/auth/phone/verify').send({ phoneNumber: phone, ...body });
    expect((await v({ code: '111111' })).body.error.code).toBe('INVALID_CODE');
    expect((await v({ code: '246810' })).body.data).toEqual({ needsProfile: true });
    // Twilio approves once; the name step reuses the approved code without asking Twilio again.
    const done = await v({ code: '246810', firstName: 'Fatou', lastName: 'Jobe' });
    expect(done.status).toBe(200);
    expect(done.body.data.user).toMatchObject({ firstName: 'Fatou', phoneVerified: true });
    expect(verify.check).toHaveBeenCalledTimes(2);
  });

  it('treats a code Twilio no longer knows as expired', async () => {
    const verify = { start: vi.fn(async (_to, channel) => ({ channel })), check: vi.fn(async () => 'expired') };
    const twilio = createApp(config, { authLimit: 10000, globalLimit: 10000, smsProvider: sms, verifyProvider: verify });
    await request(twilio).post('/api/auth/phone/start').send({ phoneNumber: phone, channel: 'sms' });
    const res = await request(twilio).post('/api/auth/phone/verify').send({ phoneNumber: phone, code: '123456' });
    expect(res.body.error.code).toBe('CODE_EXPIRED');
  });

  it('in production without a provider, shows codes only for listed demo numbers', async () => {
    const prod = loadConfig({ ...raw, NODE_ENV: 'production', FRONTEND_ORIGIN: 'https://skilllink.example', PHONE_DEMO_NUMBERS: '+220 765 4321, +2207000099' });
    const live = createApp(prod, { authLimit: 10000, globalLimit: 10000, smsProvider: { available: false, send: vi.fn() } });
    expect((await request(live).get('/api/auth/phone/status')).body.data).toMatchObject({ available: true, demo: true, channels: ['sms', 'whatsapp'] });
    const ok = await request(live).post('/api/auth/phone/start').send({ phoneNumber: phone, channel: 'whatsapp' });
    expect(ok.body.data).toMatchObject({ demo: true, devCode: expect.stringMatching(/^\d{6}$/) });
    const signedIn = await request(live).post('/api/auth/phone/verify').send({ phoneNumber: phone, code: ok.body.data.devCode, firstName: 'Demo', lastName: 'Customer' });
    expect(signedIn.status).toBe(200);
    const other = await request(live).post('/api/auth/phone/start').send({ phoneNumber: '+2207111111' });
    expect(other.status).toBe(403);
    expect(other.body.error.code).toBe('NOT_A_DEMO_NUMBER');
  });

  it('hides phone sign-in in production with no provider and no demo numbers', async () => {
    const prod = loadConfig({ ...raw, NODE_ENV: 'production', FRONTEND_ORIGIN: 'https://skilllink.example' });
    const live = createApp(prod, { authLimit: 10000, globalLimit: 10000, smsProvider: { available: false, send: vi.fn() } });
    expect((await request(live).get('/api/auth/phone/status')).body.data.available).toBe(false);
  });

  it('keeps no record when the SMS fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    sms.send.mockRejectedValueOnce(new Error('HTTP 500'));
    expect((await start()).status).toBe(502);
    expect(await PhoneCode.countDocuments()).toBe(0);
  });
});
