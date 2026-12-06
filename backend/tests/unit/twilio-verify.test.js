import { describe, it, expect, vi } from 'vitest';
import { TwilioVerifyProvider } from '../../src/providers/verify/twilio-verify.provider.js';

const reply = (status, body) => ({ status, json: async () => body });
const make = fetchImpl => new TwilioVerifyProvider({ accountSid: 'ACtest', authToken: 'token', serviceSid: 'VAtest', fetchImpl });

describe('TwilioVerifyProvider', () => {
  it('starts a WhatsApp verification with basic auth and form fields', async () => {
    const fetchImpl = vi.fn(async () => reply(201, { status: 'pending', channel: 'whatsapp' }));
    expect(await make(fetchImpl).start('+2207012345', 'whatsapp')).toEqual({ channel: 'whatsapp' });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://verify.twilio.com/v2/Services/VAtest/Verifications');
    expect(init.headers.Authorization).toBe('Basic ' + Buffer.from('ACtest:token').toString('base64'));
    expect(new URLSearchParams(init.body).get('Channel')).toBe('whatsapp');
    expect(new URLSearchParams(init.body).get('To')).toBe('+2207012345');
  });
  it('reports the channel Twilio actually used after a fallback', async () => {
    const fetchImpl = vi.fn(async () => reply(201, { status: 'pending', channel: 'sms' }));
    expect((await make(fetchImpl).start('+2207012345', 'whatsapp')).channel).toBe('sms');
  });
  it('throws when Twilio refuses to send', async () => {
    const fetchImpl = vi.fn(async () => reply(400, { code: 60200, message: 'Invalid parameter' }));
    await expect(make(fetchImpl).start('+2207012345', 'sms')).rejects.toThrow('60200');
  });
  it('maps check results', async () => {
    expect(await make(vi.fn(async () => reply(200, { status: 'approved' }))).check('+2207012345', '123456')).toBe('approved');
    expect(await make(vi.fn(async () => reply(200, { status: 'pending' }))).check('+2207012345', '123456')).toBe('wrong');
    expect(await make(vi.fn(async () => reply(404, { code: 20404 }))).check('+2207012345', '123456')).toBe('expired');
    expect(await make(vi.fn(async () => reply(429, { code: 60202 }))).check('+2207012345', '123456')).toBe('expired');
  });
  it('needs all three settings', () => {
    expect(() => new TwilioVerifyProvider({ accountSid: 'AC', authToken: 't' })).toThrow();
  });
});
